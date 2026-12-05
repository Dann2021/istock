"""Routes magasin : licence, profil magasin, employés, catégories, fournisseurs, clients."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, status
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
    Categorie,
    CategorieCreateRequest,
    Client,
    ClientPayloadRequest,
    Employe,
    EmployeCreateRequest,
    EmployeUpdateRequest,
    Fournisseur,
    FournisseurPayloadRequest,
    Magasin,
    MagasinUpdateRequest,
    RenouvelerLicenceRequest,
    User,
    Vente,
)
from backend.security import hash_password
from backend.services import (
    BusinessError,
    creer_employe,
    enregistrer_journal,
    evaluer_licence,
    model_dict,
    renouveler_licence,
)
from backend.validators import ValidationError, valider_client, valider_magasin_update

router = APIRouter(prefix="/api", tags=["Magasin & Équipe"])


@router.get("/licence/statut")
def licence_statut(
    auth: AuthContext = Depends(get_current_auth),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    return evaluer_licence(session, auth.magasin_id, cache=cache)


@router.post("/licences/renouveler")
def renouveler_ma_licence(
    payload: RenouvelerLicenceRequest,
    auth: AuthContext = Depends(require_roles("patron")),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    lic = renouveler_licence(
        session, auth.magasin_id, auth.employe_id, payload.cle, cache=cache
    )
    return {"licence": lic}


@router.get("/magasin")
def get_magasin(
    auth: AuthContext = Depends(get_current_auth),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    key = f"vg:magasin:{auth.magasin_id}"
    cached = cache.get_json(key)
    if isinstance(cached, dict):
        return {"magasin": cached}
    mag = session.get(Magasin, auth.magasin_id)
    data = model_dict(mag) if mag else {}
    cache.set_json(key, data, ttl=300)
    return {"magasin": data}


@router.put("/magasin", dependencies=[Depends(require_active_license)])
def update_magasin(
    payload: MagasinUpdateRequest,
    auth: AuthContext = Depends(require_roles("patron")),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    valider_magasin_update(payload.model_dump())
    nom = payload.nom.strip()
    mag = session.get(Magasin, auth.magasin_id)
    if mag is None:
        raise BusinessError("Magasin introuvable.", status=404)

    ancien_nom = mag.nom
    ancien_adr = mag.adresse
    mag.nom = nom
    mag.adresse = payload.adresse.strip()
    mag.telephone = payload.telephone.strip()
    mag.email = payload.email.strip()
    mag.nif_rccm = payload.nif_rccm.strip()
    mag.pied_facture = payload.pied_facture.strip()[:500]
    try:
        mag.taux_tva = max(0, min(30, int(payload.taux_tva or 0)))
    except (TypeError, ValueError):
        mag.taux_tva = 0
    mag.logo = payload.logo.strip()
    if payload.devise:
        mag.devise = payload.devise.strip().upper()[:6]
    session.add(mag)

    enregistrer_journal(
        session,
        magasin_id=auth.magasin_id,
        employe_id=auth.employe_id,
        action="modification",
        entite="magasin",
        entite_id=auth.magasin_id,
        anciennes_valeurs={"nom": ancien_nom, "adresse": ancien_adr},
        nouvelles_valeurs={
            "nom": nom,
            "adresse": mag.adresse,
            "nif_rccm": mag.nif_rccm,
            "taux_tva": mag.taux_tva,
        },
    )
    session.commit()
    session.refresh(mag)
    cache.invalidate_store(auth.magasin_id)
    cache.invalidate_editeur()
    return {"magasin": model_dict(mag)}


# ---------------------------------------------------------------------------
# Employés
# ---------------------------------------------------------------------------


@router.get("/employes")
def list_employes(
    auth: AuthContext = Depends(require_roles("patron")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    rows = session.exec(
        select(Employe, User)
        .join(User, User.id == Employe.user_id)
        .where(Employe.magasin_id == auth.magasin_id)
        .order_by(Employe.id.asc())  # type: ignore[union-attr]
    ).all()
    return {
        "employes": [
            {
                **model_dict(e),
                "nom": u.nom,
                "email": u.email,
                "role": u.role,
                "actif": u.actif,
            }
            for e, u in rows
        ]
    }


@router.post(
    "/employes",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_active_license)],
)
def create_employe_route(
    payload: EmployeCreateRequest,
    auth: AuthContext = Depends(require_roles("patron")),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    emp = creer_employe(
        session, auth.magasin_id, auth.employe_id, payload.model_dump(), cache=cache
    )
    return {"employe": emp}


@router.patch(
    "/employes/{target_emp_id}", dependencies=[Depends(require_active_license)]
)
def update_employe_route(
    target_emp_id: int,
    payload: EmployeUpdateRequest,
    auth: AuthContext = Depends(require_roles("patron")),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    pair = session.exec(
        select(Employe, User)
        .join(User, User.id == Employe.user_id)
        .where(Employe.id == target_emp_id, Employe.magasin_id == auth.magasin_id)
    ).first()
    if pair is None:
        raise BusinessError("Employé introuvable.", status=404)
    emp, user = pair
    if user.role == "patron":
        raise BusinessError(
            "Le compte patron ne peut pas être modifié via cette route.", status=400
        )

    old_vals = {"role": user.role, "actif": bool(user.actif), "poste": emp.poste}
    new_actif = int(payload.actif) if payload.actif is not None else int(user.actif)
    raw_new_role = (payload.role or user.role).strip().lower()
    new_role = (
        "vendeur"
        if raw_new_role in ("caisse", "caissier", "caissière")
        else raw_new_role
    )
    if new_role not in ("gerant", "vendeur"):
        raise ValidationError("Rôle invalide (gerant ou vendeur / caisse).")
    new_poste = (payload.poste or emp.poste).strip()
    new_salaire = payload.salaire if payload.salaire is not None else emp.salaire
    if new_salaire is not None:
        new_salaire = max(0, int(new_salaire))

    user.role = new_role
    user.actif = new_actif
    if payload.motdepasse:
        if len(payload.motdepasse) < 6:
            raise ValidationError(
                "Le mot de passe doit contenir au moins 6 caractères."
            )
        user.motdepasse = hash_password(payload.motdepasse)
    emp.poste = new_poste
    emp.salaire = new_salaire
    session.add(user)
    session.add(emp)

    enregistrer_journal(
        session,
        magasin_id=auth.magasin_id,
        employe_id=auth.employe_id,
        action="modification",
        entite="employe",
        entite_id=target_emp_id,
        anciennes_valeurs=old_vals,
        nouvelles_valeurs={
            "role": new_role,
            "actif": bool(new_actif),
            "poste": new_poste,
        },
    )
    session.commit()
    session.refresh(emp)
    session.refresh(user)
    cache.invalidate_store(auth.magasin_id)
    cache.invalidate_editeur()
    return {
        "employe": {
            **model_dict(emp),
            "nom": user.nom,
            "email": user.email,
            "role": user.role,
            "actif": user.actif,
        }
    }


# ---------------------------------------------------------------------------
# Catégories (avec cache Redis)
# ---------------------------------------------------------------------------


@router.get("/categories")
def list_categories(
    auth: AuthContext = Depends(get_current_auth),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    key = f"vg:categories:{auth.magasin_id}"
    cached = cache.get_json(key)
    if isinstance(cached, list):
        return {"categories": cached}
    rows = session.exec(
        select(Categorie)
        .where(Categorie.magasin_id == auth.magasin_id)
        .order_by(Categorie.nom.asc())  # type: ignore[union-attr]
    ).all()
    data = [model_dict(c) for c in rows]
    cache.set_json(key, data, ttl=300)
    return {"categories": data}


@router.post(
    "/categories",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_active_license)],
)
def create_categorie(
    payload: CategorieCreateRequest,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    nom = payload.nom.strip()
    if len(nom) < 2:
        raise ValidationError("Le nom de la catégorie est requis.")
    cat = Categorie(nom=nom, magasin_id=auth.magasin_id)
    session.add(cat)
    session.flush()
    enregistrer_journal(
        session,
        magasin_id=auth.magasin_id,
        employe_id=auth.employe_id,
        action="creation",
        entite="categorie",
        entite_id=cat.id,
        nouvelles_valeurs={"nom": nom},
    )
    session.commit()
    session.refresh(cat)
    cache.invalidate_store(auth.magasin_id)
    return {"categorie": model_dict(cat)}


@router.delete("/categories/{cid}", dependencies=[Depends(require_active_license)])
def delete_categorie(
    cid: int,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, bool]:
    cat = session.exec(
        select(Categorie).where(
            Categorie.id == cid, Categorie.magasin_id == auth.magasin_id
        )
    ).first()
    if cat is None:
        raise BusinessError("Catégorie introuvable.", status=404)
    old_nom = cat.nom
    session.delete(cat)
    enregistrer_journal(
        session,
        magasin_id=auth.magasin_id,
        employe_id=auth.employe_id,
        action="suppression",
        entite="categorie",
        entite_id=cid,
        anciennes_valeurs={"nom": old_nom},
    )
    session.commit()
    cache.invalidate_store(auth.magasin_id)
    return {"supprime": True}


# ---------------------------------------------------------------------------
# Fournisseurs
# ---------------------------------------------------------------------------


@router.get("/fournisseurs")
def list_fournisseurs(
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    rows = session.exec(
        select(Fournisseur)
        .where(Fournisseur.magasin_id == auth.magasin_id)
        .order_by(Fournisseur.nom.asc())  # type: ignore[union-attr]
    ).all()
    return {"fournisseurs": [model_dict(f) for f in rows]}


@router.post(
    "/fournisseurs",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_active_license)],
)
def create_fournisseur(
    payload: FournisseurPayloadRequest,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    nom = payload.nom.strip()
    if len(nom) < 2:
        raise ValidationError("Le nom du fournisseur est requis.")
    f = Fournisseur(
        nom=nom,
        telephone=payload.telephone.strip(),
        adresse=payload.adresse.strip(),
        magasin_id=auth.magasin_id,
    )
    session.add(f)
    session.flush()
    enregistrer_journal(
        session,
        magasin_id=auth.magasin_id,
        employe_id=auth.employe_id,
        action="creation",
        entite="fournisseur",
        entite_id=f.id,
        nouvelles_valeurs={"nom": nom},
    )
    session.commit()
    session.refresh(f)
    return {"fournisseur": model_dict(f)}


@router.put("/fournisseurs/{fid}", dependencies=[Depends(require_active_license)])
def update_fournisseur(
    fid: int,
    payload: FournisseurPayloadRequest,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    f = session.exec(
        select(Fournisseur).where(
            Fournisseur.id == fid, Fournisseur.magasin_id == auth.magasin_id
        )
    ).first()
    if f is None:
        raise BusinessError("Fournisseur introuvable.", status=404)
    nom = payload.nom.strip()
    if len(nom) < 2:
        raise ValidationError("Le nom du fournisseur est requis.")
    f.nom = nom
    f.telephone = payload.telephone.strip()
    f.adresse = payload.adresse.strip()
    session.add(f)
    session.commit()
    session.refresh(f)
    return {"fournisseur": model_dict(f)}


@router.delete("/fournisseurs/{fid}", dependencies=[Depends(require_active_license)])
def delete_fournisseur(
    fid: int,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
) -> dict[str, bool]:
    f = session.exec(
        select(Fournisseur).where(
            Fournisseur.id == fid, Fournisseur.magasin_id == auth.magasin_id
        )
    ).first()
    if f is None:
        raise BusinessError("Fournisseur introuvable.", status=404)
    session.delete(f)
    session.commit()
    return {"supprime": True}


# ---------------------------------------------------------------------------
# Clients
# ---------------------------------------------------------------------------


@router.get("/clients")
def list_clients(
    auth: AuthContext = Depends(get_current_auth),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    rows = session.exec(
        select(Client)
        .where(Client.magasin_id == auth.magasin_id)
        .order_by(Client.nom.asc())  # type: ignore[union-attr]
    ).all()
    stats_rows = session.exec(
        select(
            Vente.client_id,
            func.count(Vente.id),
            func.coalesce(func.sum(Vente.total), 0),
        )
        .where(
            Vente.magasin_id == auth.magasin_id,
            Vente.statut == "validee",
            Vente.client_id.is_not(None),  # type: ignore[union-attr]
        )
        .group_by(Vente.client_id)
    ).all()
    stats_map = {
        int(r[0]): (int(r[1] or 0), int(r[2] or 0))
        for r in stats_rows
        if r[0] is not None
    }
    clients_list = []
    for c in rows:
        nb_achats, total_depense = stats_map.get(int(c.id or 0), (0, 0))
        clients_list.append(
            {
                **model_dict(c),
                "nb_achats": nb_achats,
                "total_depense": total_depense,
            }
        )
    return {"clients": clients_list}


@router.get("/clients/{cid}/ventes")
def list_client_ventes(
    cid: int,
    auth: AuthContext = Depends(get_current_auth),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    cl = session.exec(
        select(Client).where(Client.id == cid, Client.magasin_id == auth.magasin_id)
    ).first()
    if cl is None:
        raise BusinessError("Client introuvable.", status=404)

    filters: list[Any] = [Vente.magasin_id == auth.magasin_id, Vente.client_id == cid]
    if auth.role == "vendeur":
        filters.append(Vente.employe_id == auth.employe_id)

    rows = session.exec(
        select(Vente, User.nom)
        .join(Employe, Employe.id == Vente.employe_id)
        .join(User, User.id == Employe.user_id)
        .where(*filters)
        .order_by(Vente.date.desc(), Vente.id.desc())  # type: ignore[union-attr]
    ).all()
    ventes_list = [
        {**model_dict(v), "employe_nom": u_nom, "client_nom": cl.nom}
        for v, u_nom in rows
    ]
    valides = [v for v in ventes_list if v["statut"] == "validee"]
    return {
        "client": {
            **model_dict(cl),
            "nb_achats": len(valides),
            "total_depense": sum(int(v["total"]) for v in valides),
        },
        "ventes": ventes_list,
    }


@router.post(
    "/clients",
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(require_active_license)],
)
def create_client(
    payload: ClientPayloadRequest,
    auth: AuthContext = Depends(get_current_auth),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    valider_client(payload.model_dump())
    nom = payload.nom.strip()
    c = Client(
        nom=nom,
        telephone=payload.telephone.strip(),
        email=payload.email.strip(),
        adresse=payload.adresse.strip(),
        magasin_id=auth.magasin_id,
    )
    session.add(c)
    session.flush()
    enregistrer_journal(
        session,
        magasin_id=auth.magasin_id,
        employe_id=auth.employe_id,
        action="creation",
        entite="client",
        entite_id=c.id,
        nouvelles_valeurs={"nom": nom},
    )
    session.commit()
    session.refresh(c)
    return {"client": {**model_dict(c), "nb_achats": 0, "total_depense": 0}}


@router.put("/clients/{cid}", dependencies=[Depends(require_active_license)])
def update_client(
    cid: int,
    payload: ClientPayloadRequest,
    auth: AuthContext = Depends(get_current_auth),
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    valider_client(payload.model_dump())
    c = session.exec(
        select(Client).where(Client.id == cid, Client.magasin_id == auth.magasin_id)
    ).first()
    if c is None:
        raise BusinessError("Client introuvable.", status=404)
    c.nom = payload.nom.strip()
    c.telephone = payload.telephone.strip()
    c.email = payload.email.strip()
    c.adresse = payload.adresse.strip()
    session.add(c)
    enregistrer_journal(
        session,
        magasin_id=auth.magasin_id,
        employe_id=auth.employe_id,
        action="modification",
        entite="client",
        entite_id=cid,
        nouvelles_valeurs={"nom": c.nom, "telephone": c.telephone},
    )
    session.commit()
    session.refresh(c)
    return {"client": model_dict(c)}


@router.delete("/clients/{cid}", dependencies=[Depends(require_active_license)])
def delete_client(
    cid: int,
    auth: AuthContext = Depends(require_roles("patron", "gerant")),
    session: Session = Depends(get_session),
) -> dict[str, bool]:
    f = session.exec(
        select(Client).where(Client.id == cid, Client.magasin_id == auth.magasin_id)
    ).first()

    if f is None:
        raise BusinessError("Client introuvable.", status=404)
    session.delete(f)
    session.commit()
    return {"supprime": True}
