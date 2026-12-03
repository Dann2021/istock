"""Services Super-Admin Éditeur (gestion multi-magasins & licences via SQLModel + Redis)."""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from sqlalchemy import delete, func, text
from sqlmodel import Session, select

from backend.cache import CacheManager
from backend.config import DEVISE_DEFAUT
from backend.models import (
    Achat,
    AchatLigne,
    Article,
    Categorie,
    Client,
    Depense,
    Employe,
    Fournisseur,
    Journal,
    Licence,
    Ligne,
    Magasin,
    Mouvement,
    RefreshTokenRecord,
    User,
    Vente,
)
from backend.security import generate_license_key, hash_password
from backend.services import (
    BusinessError,
    add_months,
    categories_par_secteur,
    enregistrer_journal,
    evaluer_licence,
    model_dict,
    revoquer_tous_tokens_magasin,
    today_iso,
)
from backend.validators import (
    ValidationError,
    valider_creation_magasin_editeur,
    valider_generation_licence,
    valider_modification_magasin_editeur,
)


def generer_licence_editeur(
    session: Session,
    data: dict[str, Any],
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    valider_generation_licence(data)
    ltype = str(data["type"])
    duree = int(data["duree_mois"]) if ltype == "limitee" else None
    cle = generate_license_key("ELTC")
    lic = Licence(cle=cle, type=ltype, duree_mois=duree, active=1)
    session.add(lic)
    session.commit()
    session.refresh(lic)
    if cache:
        cache.invalidate_editeur()
    return model_dict(lic)


def revoquer_licence_editeur(
    session: Session,
    licence_id: int,
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    lic = session.get(Licence, licence_id)
    if lic is None:
        raise BusinessError("Licence introuvable.", status=404)
    lic.active = 0
    session.add(lic)
    session.commit()
    session.refresh(lic)
    if cache:
        if lic.magasin_id:
            cache.invalidate_store(int(lic.magasin_id), include_licence=True)
        cache.invalidate_editeur()
    return model_dict(lic)


def prolonger_licence_editeur(
    session: Session,
    licence_id: int,
    mois_supplementaires: int,
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    if mois_supplementaires < 1 or mois_supplementaires > 120:
        raise ValidationError("Nombre de mois invalide.", {"mois": "Entre 1 et 120 mois."})
    lic = session.get(Licence, licence_id)
    if lic is None:
        raise BusinessError("Licence introuvable.", status=404)
    if lic.type == "vie":
        raise BusinessError("Une licence à vie n'a pas de date d'expiration à prolonger.", status=400)

    now = datetime.now(timezone.utc)
    if lic.date_expiration:
        base_dt = datetime.fromisoformat(str(lic.date_expiration))
        if base_dt.tzinfo is None:
            base_dt = base_dt.replace(tzinfo=timezone.utc)
        if base_dt < now:
            base_dt = now
        lic.date_expiration = add_months(base_dt, mois_supplementaires).strftime("%Y-%m-%d %H:%M:%S")
        lic.active = 1
    else:
        lic.duree_mois = int(lic.duree_mois or 0) + mois_supplementaires
        lic.active = 1
    session.add(lic)
    session.commit()
    session.refresh(lic)
    if cache:
        if lic.magasin_id:
            cache.invalidate_store(int(lic.magasin_id), include_licence=True)
        cache.invalidate_editeur()
    return model_dict(lic)


def supprimer_licence_editeur(
    session: Session,
    licence_id: int,
    cache: CacheManager | None = None,
) -> None:
    lic = session.get(Licence, licence_id)
    if lic is None:
        raise BusinessError("Licence introuvable.", status=404)
    if lic.magasin_id is not None and lic.active:
        raise BusinessError(
            "Révoquez d'abord cette licence active avant de la supprimer.", status=409
        )
    mag_id = lic.magasin_id
    session.delete(lic)
    session.commit()
    if cache:
        if mag_id:
            cache.invalidate_store(int(mag_id), include_licence=True)
        cache.invalidate_editeur()


def _construire_resume_magasin(
    session: Session,
    mag: Magasin,
    patron: User,
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    mid = int(mag.id or 0)
    total_emp = int(session.exec(select(func.count()).select_from(Employe).where(Employe.magasin_id == mid)).one())
    actifs_emp = int(
        session.exec(
            select(func.count())
            .select_from(Employe)
            .join(User, User.id == Employe.user_id)
            .where(Employe.magasin_id == mid, User.actif == 1)
        ).one()
    )
    nb_articles = int(session.exec(select(func.count()).select_from(Article).where(Article.magasin_id == mid)).one())
    v_stats = session.exec(
        select(
            func.count(Vente.id),
            func.coalesce(func.sum(Vente.total), 0),
            func.max(Vente.date),
        ).where(Vente.magasin_id == mid, Vente.statut == "validee")
    ).one()
    journal_last = session.exec(select(func.max(Journal.date_heure)).where(Journal.magasin_id == mid)).one()

    lic_eval = evaluer_licence(session, mid, cache=cache)
    patron_actif = int(patron.actif or 0)

    res = model_dict(mag)
    res.update(
        {
            "patron_nom": patron.nom,
            "patron_email": patron.email,
            "patron_actif": patron_actif,
            "nb_employes": total_emp,
            "nb_employes_actifs": actifs_emp,
            "nb_articles": nb_articles,
            "nb_ventes": int(v_stats[0] or 0),
            "ca_total": int(v_stats[1] or 0),
            "derniere_activite": journal_last or v_stats[2] or mag.created_at,
            "suspendu": patron_actif == 0 and actifs_emp == 0,
            "licence_statut": lic_eval,
        }
    )
    return res


def lister_magasins_editeur(session: Session, cache: CacheManager | None = None) -> dict[str, Any]:
    if cache is not None:
        cached = cache.get_json("vg:editeur:magasins")
        if (
            isinstance(cached, dict)
            and isinstance(cached.get("magasins"), list)
            and isinstance(cached.get("resume"), dict)
        ):
            return cached

    rows = session.exec(
        select(Magasin, User).join(User, User.id == Magasin.patron_id).order_by(Magasin.id.desc())  # type: ignore[union-attr]
    ).all()
    magasins = [_construire_resume_magasin(session, m, u, cache=cache) for m, u in rows]
    total_users = int(session.exec(select(func.count()).select_from(User)).one())
    total_lic_actives = int(
        session.exec(select(func.count()).select_from(Licence).where(Licence.active == 1)).one()
    )

    res = {
        "resume": {
            "nb_magasins": len(magasins),
            "nb_magasins_actifs": sum(
                1 for m in magasins if not m["suspendu"] and not m["licence_statut"]["lecture_seule"]
            ),
            "nb_magasins_suspendus": sum(1 for m in magasins if m["suspendu"]),
            "nb_utilisateurs": total_users,
            "nb_ventes_validees": sum(int(m["nb_ventes"]) for m in magasins),
            "ca_total": sum(int(m["ca_total"]) for m in magasins),
            "nb_licences_actives": total_lic_actives,
        },
        "magasins": magasins,
    }
    if cache is not None:
        cache.set_json("vg:editeur:magasins", res, ttl=30)
    return res


def detail_magasin_editeur(
    session: Session,
    magasin_id: int,
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    pair = session.exec(
        select(Magasin, User).join(User, User.id == Magasin.patron_id).where(Magasin.id == magasin_id)
    ).first()
    if pair is None:
        raise BusinessError("Magasin introuvable.", status=404)
    mag, patron = pair
    magasin = _construire_resume_magasin(session, mag, patron, cache=cache)

    emp_rows = session.exec(
        select(Employe, User)
        .join(User, User.id == Employe.user_id)
        .where(Employe.magasin_id == magasin_id)
    ).all()
    role_order = {"patron": 0, "gerant": 1, "vendeur": 2}
    employes = [
        {
            **model_dict(e),
            "nom": u.nom,
            "email": u.email,
            "role": u.role,
            "actif": u.actif,
        }
        for e, u in sorted(emp_rows, key=lambda pair_eu: (role_order.get(pair_eu[1].role, 9), pair_eu[1].nom))
    ]

    licences = [
        model_dict(l)
        for l in session.exec(
            select(Licence).where(Licence.magasin_id == magasin_id).order_by(Licence.id.desc())  # type: ignore[union-attr]
        ).all()
    ]

    ventes_rows = session.exec(
        select(Vente, User.nom, Client.nom)
        .join(Employe, Employe.id == Vente.employe_id)
        .join(User, User.id == Employe.user_id)
        .outerjoin(Client, Client.id == Vente.client_id)
        .where(Vente.magasin_id == magasin_id)
        .order_by(Vente.date.desc(), Vente.id.desc())  # type: ignore[union-attr]
        .limit(10)
    ).all()
    ventes_recentes = [
        {
            "id": v.id,
            "date": v.date,
            "total": v.total,
            "remise": v.remise,
            "mode_paiement": v.mode_paiement,
            "statut": v.statut,
            "employe_nom": u_nom,
            "client_nom": c_nom,
        }
        for v, u_nom, c_nom in ventes_rows
    ]

    stock_bas = session.exec(
        select(Article)
        .where(Article.magasin_id == magasin_id, Article.quantite <= Article.seuil_alerte)
        .order_by(Article.quantite.asc())  # type: ignore[union-attr]
        .limit(10)
    ).all()

    return {
        "magasin": magasin,
        "employes": employes,
        "licences": licences,
        "ventes_recentes": ventes_recentes,
        "articles_stock_bas": [
            {"id": a.id, "nom": a.nom, "reference": a.reference, "quantite": a.quantite, "seuil_alerte": a.seuil_alerte}
            for a in stock_bas
        ],
    }


def creer_magasin_editeur(
    session: Session,
    data: dict[str, Any],
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    valider_creation_magasin_editeur(data)
    email = str(data["email"]).strip().lower()
    ltype = str(data.get("type_licence") or "limitee")
    duree = int(data.get("duree_mois") or 12) if ltype == "limitee" else None
    now = datetime.now(timezone.utc)

    try:
        if session.exec(select(User).where(User.email == email)).first():
            raise BusinessError("Un compte existe déjà avec cette adresse e-mail.", status=409)

        patron = User(
            nom=str(data["nom"]).strip(),
            email=email,
            motdepasse=hash_password(str(data["motdepasse"])),
            role="patron",
            actif=1,
        )
        session.add(patron)
        session.flush()

        devise = str(data.get("devise") or DEVISE_DEFAUT).strip().upper()[:6] or DEVISE_DEFAUT
        mag = Magasin(
            nom=str(data["magasin_nom"]).strip(),
            adresse=str(data.get("adresse") or "").strip(),
            telephone=str(data.get("telephone") or "").strip(),
            logo="",
            devise=devise,
            patron_id=int(patron.id or 0),
        )
        session.add(mag)
        session.flush()
        magasin_id = int(mag.id or 0)

        emp = Employe(
            user_id=int(patron.id or 0),
            magasin_id=magasin_id,
            poste="Patron / Gérant principal",
            salaire=None,
            date_embauche=today_iso(),
        )
        session.add(emp)
        session.flush()

        cle = generate_license_key("ELTC")
        date_act = now.strftime("%Y-%m-%d %H:%M:%S")
        date_exp = add_months(now, duree).strftime("%Y-%m-%d %H:%M:%S") if (ltype == "limitee" and duree) else None
        session.add(
            Licence(
                cle=cle,
                magasin_id=magasin_id,
                type=ltype,
                duree_mois=duree,
                date_activation=date_act,
                date_expiration=date_exp,
                active=1,
            )
        )
        for cat_nom in categories_par_secteur(data.get("secteur")):
            session.add(Categorie(nom=cat_nom, magasin_id=magasin_id))

        enregistrer_journal(
            session,
            magasin_id=magasin_id,
            employe_id=int(emp.id or 0),
            action="creation",
            entite="magasin",
            entite_id=magasin_id,
            nouvelles_valeurs={"magasin": mag.nom, "cle": cle, "par": "editeur"},
        )
        session.commit()
    except Exception:
        session.rollback()
        raise

    if cache:
        cache.invalidate_store(magasin_id, include_licence=True)
        cache.invalidate_editeur()
    return detail_magasin_editeur(session, magasin_id, cache=cache)


def modifier_magasin_editeur(
    session: Session,
    magasin_id: int,
    data: dict[str, Any],
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    valider_modification_magasin_editeur(data)
    mag = session.get(Magasin, magasin_id)
    if mag is None:
        raise BusinessError("Magasin introuvable.", status=404)

    mag.nom = str(data["nom"]).strip()
    mag.adresse = str(data.get("adresse") or "").strip()
    mag.telephone = str(data.get("telephone") or "").strip()
    mag.devise = str(data.get("devise") or DEVISE_DEFAUT).strip().upper()[:6] or DEVISE_DEFAUT
    session.add(mag)
    session.commit()

    if cache:
        cache.invalidate_store(magasin_id)
        cache.invalidate_editeur()
    return detail_magasin_editeur(session, magasin_id, cache=cache)


def basculer_suspension_magasin_editeur(
    session: Session,
    magasin_id: int,
    suspendu: bool,
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    mag = session.get(Magasin, magasin_id)
    if mag is None:
        raise BusinessError("Magasin introuvable.", status=404)

    new_actif = 0 if suspendu else 1
    user_ids = {int(mag.patron_id)}
    for emp in session.exec(select(Employe).where(Employe.magasin_id == magasin_id)).all():
        user_ids.add(int(emp.user_id))

    for uid in user_ids:
        u = session.get(User, uid)
        if u:
            u.actif = new_actif
            session.add(u)
    session.commit()

    if suspendu:
        revoquer_tous_tokens_magasin(session, cache, magasin_id)
    if cache:
        cache.invalidate_store(magasin_id)
        cache.invalidate_editeur()
    return detail_magasin_editeur(session, magasin_id, cache=cache)


def reinitialiser_mdp_patron_editeur(
    session: Session,
    magasin_id: int,
    nouveau_motdepasse: str,
) -> dict[str, Any]:
    if len(nouveau_motdepasse) < 6:
        raise ValidationError(
            "Le mot de passe doit contenir au moins 6 caractères.",
            {"motdepasse": "Minimum 6 caractères requis."},
        )
    mag = session.get(Magasin, magasin_id)
    if mag is None:
        raise BusinessError("Magasin introuvable.", status=404)
    patron = session.get(User, mag.patron_id)
    if patron is None:
        raise BusinessError("Compte patron introuvable.", status=404)
    patron.motdepasse = hash_password(nouveau_motdepasse)
    session.add(patron)
    session.commit()
    return {"ok": True}


def attribuer_licence_magasin_editeur(
    session: Session,
    magasin_id: int,
    data: dict[str, Any],
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    valider_generation_licence(data)
    if session.get(Magasin, magasin_id) is None:
        raise BusinessError("Magasin introuvable.", status=404)

    ltype = str(data["type"])
    duree = int(data["duree_mois"]) if ltype == "limitee" else None
    cle = generate_license_key("ELTC")
    now = datetime.now(timezone.utc)
    date_act = now.strftime("%Y-%m-%d %H:%M:%S")
    date_exp = add_months(now, duree).strftime("%Y-%m-%d %H:%M:%S") if (ltype == "limitee" and duree) else None

    session.add(
        Licence(
            cle=cle,
            magasin_id=magasin_id,
            type=ltype,
            duree_mois=duree,
            date_activation=date_act,
            date_expiration=date_exp,
            active=1,
        )
    )
    session.commit()
    if cache:
        cache.invalidate_store(magasin_id, include_licence=True)
        cache.invalidate_editeur()
    return detail_magasin_editeur(session, magasin_id, cache=cache)


def supprimer_magasin_editeur(
    session: Session,
    magasin_id: int,
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    mag = session.get(Magasin, magasin_id)
    if mag is None:
        raise BusinessError("Magasin introuvable.", status=404)

    mag_nom = mag.nom
    user_ids = {int(mag.patron_id)}
    for emp in session.exec(select(Employe).where(Employe.magasin_id == magasin_id)).all():
        user_ids.add(int(emp.user_id))

    bind = session.get_bind()
    is_sqlite = bind.dialect.name == "sqlite"

    try:
        if is_sqlite:
            session.exec(text("DROP TRIGGER IF EXISTS trg_journal_no_delete"))  # type: ignore[arg-type]
        session.exec(delete(Journal).where(Journal.magasin_id == magasin_id))
        if is_sqlite:
            session.exec(
                text(
                    """
                    CREATE TRIGGER IF NOT EXISTS trg_journal_no_delete
                    BEFORE DELETE ON journal
                    BEGIN
                        SELECT RAISE(ABORT, 'Suppression interdite dans le journal d''audit.');
                    END;
                    """
                )  # type: ignore[arg-type]
            )

        session.exec(delete(Mouvement).where(Mouvement.magasin_id == magasin_id))
        vente_ids_sub = select(Vente.id).where(Vente.magasin_id == magasin_id)
        session.exec(delete(Ligne).where(Ligne.vente_id.in_(vente_ids_sub)))  # type: ignore[union-attr]
        session.exec(delete(Vente).where(Vente.magasin_id == magasin_id))
        achat_ids_sub = select(Achat.id).where(Achat.magasin_id == magasin_id)
        session.exec(delete(AchatLigne).where(AchatLigne.achat_id.in_(achat_ids_sub)))  # type: ignore[union-attr]
        session.exec(delete(Achat).where(Achat.magasin_id == magasin_id))
        session.exec(delete(Depense).where(Depense.magasin_id == magasin_id))
        session.exec(delete(Article).where(Article.magasin_id == magasin_id))
        session.exec(delete(Categorie).where(Categorie.magasin_id == magasin_id))
        session.exec(delete(Client).where(Client.magasin_id == magasin_id))
        session.exec(delete(Fournisseur).where(Fournisseur.magasin_id == magasin_id))
        session.exec(delete(Licence).where(Licence.magasin_id == magasin_id))
        session.exec(delete(RefreshTokenRecord).where(RefreshTokenRecord.magasin_id == magasin_id))
        session.exec(delete(Employe).where(Employe.magasin_id == magasin_id))
        session.exec(delete(Magasin).where(Magasin.id == magasin_id))

        for uid in user_ids:
            used_as_patron = session.exec(select(Magasin.id).where(Magasin.patron_id == uid)).first()
            used_as_emp = session.exec(select(Employe.id).where(Employe.user_id == uid)).first()
            if used_as_patron is None and used_as_emp is None:
                u = session.get(User, uid)
                if u:
                    session.delete(u)

        session.commit()
    except Exception:
        session.rollback()
        raise

    if cache:
        cache.invalidate_store(magasin_id, include_licence=True)
        cache.invalidate_editeur()
    return {"supprime": True, "id": magasin_id, "nom": mag_nom}
