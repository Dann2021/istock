"""Routes commerce : articles, mouvements, ventes, achats, dépenses, dashboard, traçabilité, journal & CSV."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy import func
from sqlmodel import Session, select

from backend.cache import CacheManager
from backend.deps import (
    AuthContext,
    get_cache,
    get_current_auth,
    get_session,
    require_active_license,
    require_roles,
)
from backend.models import (
    Achat,
    AchatCreateRequest,
    AchatLigne,
    AjustementStockRequest,
    Article,
    ArticlePayloadRequest,
    Categorie,
    Client,
    Depense,
    DepenseCreateRequest,
    Employe,
    Fournisseur,
    Mouvement,
    User,
    Vente,
    VenteAnnulerRequest,
    VenteCreateRequest,
)
from backend.services import (
    BusinessError,
    ajuster_stock,
    annuler_achat,
    annuler_vente,
    calculer_dashboard,
    creer_achat,
    creer_article,
    creer_depense,
    creer_vente,
    enregistrer_journal,
    exporter_rapport_csv,
    lister_journal,
    model_dict,
    modifier_article,
    obtenir_vente_detail,
    recevoir_achat,
    supprimer_article,
    tracabilite_article,
    tracabilite_employe,
    tracabilite_vente,
)
from backend.validators import ValidationError

router = APIRouter(prefix="/api", tags=["Commerce & Stock"])


def _strip_article_secret(article: dict[str, Any], role: str) -> dict[str, Any]:
    if role == "vendeur":
        copy = dict(article)
        copy.pop("prix_achat", None)
        return copy
    return article


# ---------------------------------------------------------------------------
# Articles
# ---------------------------------------------------------------------------

@router.get("/articles")
def list_articles(
    q: str | None = Query(default=None),
    categorie_id: int | None = Query(default=None),
    stock_bas: str | None = Query(default=None),
    auth: AuthContext = Depends(get_current_auth),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    ver = cache.get_store_version(auth.magasin_id)
    q_hash = cache.hash_params({"q": q, "categorie_id": categorie_id, "stock_bas": stock_bas})
    cache_key = f"vg:articles:{auth.magasin_id}:v{ver}:{q_hash}"
    cached = cache.get_json(cache_key)
    if isinstance(cached, list):
        return {"articles": [_strip_article_secret(a, auth.role) for a in cached]}

    filters: list[Any] = [Article.magasin_id == auth.magasin_id]
    if q and q.strip():
        like = f"%{q.strip()}%"
        filters.append(
            (Article.nom.ilike(like))  # type: ignore[attr-defined]
            | (Article.reference.ilike(like))  # type: ignore[attr-defined]
            | (Article.code_barres.ilike(like))  # type: ignore[attr-defined]
            | (Article.imei_ou_serie.ilike(like))  # type: ignore[attr-defined]
        )
    if categorie_id is not None:
        filters.append(Article.categorie_id == categorie_id)
    if stock_bas == "1":
        filters.append(Article.quantite <= Article.seuil_alerte)

    rows = session.exec(
        select(Article, Categorie.nom)
        .outerjoin(Categorie, Categorie.id == Article.categorie_id)
        .where(*filters)
        .order_by(Article.nom.asc())  # type: ignore[union-attr]
    ).all()
    full_list = [{**model_dict(art), "categorie_nom": cat_nom} for art, cat_nom in rows]
    cache.set_json(cache_key, full_list, ttl=120)
    return {"articles": [_strip_article_secret(a, auth.role) for a in full_list]}


@router.post("/articles", status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_active_license)])
def create_article_route(
    payload: ArticlePayloadRequest,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    art = creer_article(session, auth.magasin_id, auth.employe_id, payload.model_dump(), cache=cache)
    return {"article": art}


@router.get("/articles/{aid}")
def get_article_route(
    aid: int,
    auth: AuthContext = Depends(get_current_auth),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    row = session.exec(
        select(Article, Categorie.nom)
        .outerjoin(Categorie, Categorie.id == Article.categorie_id)
        .where(Article.id == aid, Article.magasin_id == auth.magasin_id)
    ).first()
    if row is None:
        raise BusinessError("Article introuvable.", status=404)
    art, cat_nom = row
    return {"article": _strip_article_secret({**model_dict(art), "categorie_nom": cat_nom}, auth.role)}


@router.put("/articles/{aid}", dependencies=[Depends(require_active_license)])
def update_article_route(
    aid: int,
    payload: ArticlePayloadRequest,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    art = modifier_article(session, auth.magasin_id, auth.employe_id, aid, payload.model_dump(), cache=cache)
    return {"article": art}


@router.delete("/articles/{aid}", dependencies=[Depends(require_active_license)])
def delete_article_route(
    aid: int,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, bool]:
    supprimer_article(session, auth.magasin_id, auth.employe_id, aid, cache=cache)
    return {"supprime": True}


# ---------------------------------------------------------------------------
# Mouvements de stock
# ---------------------------------------------------------------------------

@router.get("/mouvements")
def list_mouvements(
    article_id: int | None = Query(default=None),
    type: str | None = Query(default=None),
    debut: str | None = Query(default=None),
    fin: str | None = Query(default=None),
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    filters: list[Any] = [Mouvement.magasin_id == auth.magasin_id]
    if article_id is not None:
        filters.append(Mouvement.article_id == article_id)
    if type:
        filters.append(Mouvement.type == type)
    if debut:
        filters.append(func.substr(Mouvement.date, 1, 10) >= debut[:10])
    if fin:
        filters.append(func.substr(Mouvement.date, 1, 10) <= fin[:10])

    rows = session.exec(
        select(Mouvement, Article.nom, Article.reference, User.nom)
        .join(Article, Article.id == Mouvement.article_id)
        .join(Employe, Employe.id == Mouvement.employe_id)
        .join(User, User.id == Employe.user_id)
        .where(*filters)
        .order_by(Mouvement.date.desc(), Mouvement.id.desc())  # type: ignore[union-attr]
        .limit(200)
    ).all()
    return {
        "mouvements": [
            {
                **model_dict(m),
                "article_nom": art_nom,
                "article_reference": art_ref,
                "employe_nom": u_nom,
            }
            for m, art_nom, art_ref, u_nom in rows
        ]
    }


@router.post("/mouvements/ajustement", dependencies=[Depends(require_active_license)])
def ajuster_stock_route(
    payload: AjustementStockRequest,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    art = ajuster_stock(session, auth.magasin_id, auth.employe_id, payload.model_dump(), cache=cache)
    return {"article": art}


# ---------------------------------------------------------------------------
# Ventes
# ---------------------------------------------------------------------------

@router.get("/ventes")
def list_ventes(
    employe_id: int | None = Query(default=None),
    statut: str | None = Query(default=None),
    debut: str | None = Query(default=None),
    fin: str | None = Query(default=None),
    auth: AuthContext = Depends(get_current_auth),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    filters: list[Any] = [Vente.magasin_id == auth.magasin_id]
    if auth.role == "vendeur":
        filters.append(Vente.employe_id == auth.employe_id)
    elif employe_id is not None:
        filters.append(Vente.employe_id == employe_id)
    if statut:
        filters.append(Vente.statut == statut)
    if debut:
        filters.append(func.substr(Vente.date, 1, 10) >= debut[:10])
    if fin:
        filters.append(func.substr(Vente.date, 1, 10) <= fin[:10])

    ventes = session.exec(
        select(Vente)
        .where(*filters)
        .order_by(Vente.date.desc(), Vente.id.desc())  # type: ignore[union-attr]
    ).all()

    emp_noms: dict[int, str] = {
        int(e.id or 0): u.nom
        for e, u in session.exec(
            select(Employe, User).join(User, User.id == Employe.user_id).where(Employe.magasin_id == auth.magasin_id)
        ).all()
    }
    client_noms: dict[int, str] = {
        int(c.id or 0): c.nom
        for c in session.exec(select(Client).where(Client.magasin_id == auth.magasin_id)).all()
    }

    return {
        "ventes": [
            {
                **model_dict(v),
                "employe_nom": emp_noms.get(v.employe_id, "—"),
                "client_nom": client_noms.get(v.client_id) if v.client_id else None,
                "annulee_par_nom": emp_noms.get(v.annulee_par) if v.annulee_par else None,
            }
            for v in ventes
        ]
    }


@router.post("/ventes", status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_active_license)])
def create_vente_route(
    payload: VenteCreateRequest,
    auth: AuthContext = Depends(get_current_auth),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    vente = creer_vente(
        session, auth.magasin_id, auth.employe_id, auth.role, payload.model_dump(), cache=cache
    )
    return {"vente": vente}


@router.post("/ventes/{vid}/annuler", dependencies=[Depends(require_active_license)])
def annuler_vente_route(
    vid: int,
    payload: VenteAnnulerRequest,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    vente = annuler_vente(session, auth.magasin_id, auth.employe_id, vid, payload.motif, cache=cache)
    return {"vente": vente}


@router.get("/ventes/{vid}")
def get_vente_route(
    vid: int,
    auth: AuthContext = Depends(get_current_auth),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    vente = obtenir_vente_detail(
        session, auth.magasin_id, vid, inclure_benefice=(auth.role in ("patron", "gerant"))
    )
    if auth.role == "vendeur" and int(vente["employe_id"]) != auth.employe_id:
        raise BusinessError("Vous ne pouvez consulter que vos propres ventes.", status=403)
    return {"vente": vente}


# ---------------------------------------------------------------------------
# Achats & Dépenses
# ---------------------------------------------------------------------------

@router.get("/achats")
def list_achats(
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    rows = session.exec(
        select(Achat, Fournisseur.nom, User.nom)
        .outerjoin(Fournisseur, Fournisseur.id == Achat.fournisseur_id)
        .join(Employe, Employe.id == Achat.employe_id)
        .join(User, User.id == Employe.user_id)
        .where(Achat.magasin_id == auth.magasin_id)
        .order_by(Achat.date.desc(), Achat.id.desc())  # type: ignore[union-attr]
    ).all()
    achats = []
    for achat, f_nom, emp_nom in rows:
        ad = model_dict(achat)
        ad["fournisseur_nom"] = f_nom
        ad["employe_nom"] = emp_nom
        l_rows = session.exec(
            select(AchatLigne, Article.nom, Article.reference)
            .join(Article, Article.id == AchatLigne.article_id)
            .where(AchatLigne.achat_id == achat.id)
        ).all()
        ad["lignes"] = [
            {**model_dict(al), "article_nom": a_nom, "article_reference": a_ref}
            for al, a_nom, a_ref in l_rows
        ]
        achats.append(ad)
    return {"achats": achats}


@router.post("/achats", status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_active_license)])
def create_achat_route(
    payload: AchatCreateRequest,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    achat = creer_achat(session, auth.magasin_id, auth.employe_id, payload.model_dump(), cache=cache)
    return {"achat": achat}


@router.patch("/achats/{aid}/recevoir", dependencies=[Depends(require_active_license)])
def recevoir_achat_route(
    aid: int,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    achat = recevoir_achat(session, auth.magasin_id, auth.employe_id, aid, cache=cache)
    return {"achat": achat}


@router.patch("/achats/{aid}/annuler", dependencies=[Depends(require_active_license)])
def annuler_achat_route(
    aid: int,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    achat = annuler_achat(session, auth.magasin_id, auth.employe_id, aid, cache=cache)
    return {"achat": achat}


@router.get("/depenses")
def list_depenses(
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    rows = session.exec(
        select(Depense, User.nom)
        .join(Employe, Employe.id == Depense.employe_id)
        .join(User, User.id == Employe.user_id)
        .where(Depense.magasin_id == auth.magasin_id)
        .order_by(Depense.date.desc(), Depense.id.desc())  # type: ignore[union-attr]
    ).all()
    return {"depenses": [{**model_dict(d), "employe_nom": u_nom} for d, u_nom in rows]}


@router.post("/depenses", status_code=status.HTTP_201_CREATED, dependencies=[Depends(require_active_license)])
def create_depense_route(
    payload: DepenseCreateRequest,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    dep = creer_depense(session, auth.magasin_id, auth.employe_id, payload.model_dump(), cache=cache)
    return {"depense": dep}


@router.delete("/depenses/{did}", dependencies=[Depends(require_active_license)])
def delete_depense_route(
    did: int,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, bool]:
    dep = session.exec(select(Depense).where(Depense.id == did, Depense.magasin_id == auth.magasin_id)).first()
    if dep is None:
        raise BusinessError("Dépense introuvable.", status=404)
    old_vals = {"libelle": dep.libelle, "montant": dep.montant}
    session.delete(dep)
    enregistrer_journal(
        session,
        magasin_id=auth.magasin_id,
        employe_id=auth.employe_id,
        action="suppression",
        entite="depense",
        entite_id=did,
        anciennes_valeurs=old_vals,
    )
    session.commit()
    cache.invalidate_store(auth.magasin_id)
    return {"supprime": True}


# ---------------------------------------------------------------------------
# Dashboard (caché Redis), Traçabilité, Journal & Export CSV
# ---------------------------------------------------------------------------

@router.get("/dashboard")
def get_dashboard(
    auth: AuthContext = Depends(get_current_auth),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    return calculer_dashboard(session, auth.magasin_id, auth.employe_id, auth.role, cache=cache)


@router.get("/tracabilite/articles/{aid}")
def get_tracabilite_article(
    aid: int,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return tracabilite_article(session, auth.magasin_id, aid)


@router.get("/tracabilite/employes/{eid}")
def get_tracabilite_employe(
    eid: int,
    debut: str | None = Query(default=None),
    fin: str | None = Query(default=None),
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return tracabilite_employe(session, auth.magasin_id, eid, debut=debut, fin=fin)


@router.get("/tracabilite/ventes/{vid}")
def get_tracabilite_vente(
    vid: int,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return tracabilite_vente(session, auth.magasin_id, vid)


@router.get("/journal")
def get_journal(
    employe_id: int | None = Query(default=None),
    action: str | None = Query(default=None),
    entite: str | None = Query(default=None),
    debut: str | None = Query(default=None),
    fin: str | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    limite: int = Query(default=30, ge=1, le=100),
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    return lister_journal(
        session,
        auth.magasin_id,
        employe_id=employe_id,
        action=action,
        entite=entite,
        debut=debut,
        fin=fin,
        page=page,
        limite=limite,
    )


@router.get("/rapports/export.csv")
def export_csv(
    type: str = Query(default="ventes"),
    debut: str | None = Query(default=None),
    fin: str | None = Query(default=None),
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
) -> Response:
    if type not in ("ventes", "depenses", "stock", "journal", "clients"):
        raise ValidationError("Type de rapport invalide (ventes, depenses, stock, journal, clients).")
    filename, content = exporter_rapport_csv(session, auth.magasin_id, type, debut=debut, fin=fin)
    return Response(
        content=content.encode("utf-8"),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
