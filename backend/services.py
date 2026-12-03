"""Services métier magasin (SQLModel + Redis Cache + JWT/Refresh Tokens)."""

from __future__ import annotations

import calendar
import json
import time
from datetime import datetime, timedelta, timezone
from typing import Any

from sqlalchemy import func, literal_column
from sqlmodel import Session, select

from backend.cache import CacheManager
from backend.config import (
    DEVISE_DEFAUT,
    JWT_ACCESS_EXPIRATION_SECONDS,
    JWT_REFRESH_EXPIRATION_SECONDS,
    LICENCE_ALERTE_JOURS,
)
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
from backend.security import (
    create_access_token,
    create_refresh_token,
    decode_jwt,
    escape_csv_cell,
    hash_password,
    verify_password,
)
from backend.validators import (
    ValidationError,
    valider_achat,
    valider_ajustement_stock,
    valider_article,
    valider_depense,
    valider_employe,
    valider_onboarding,
    valider_vente,
)


class BusinessError(Exception):
    def __init__(self, message: str, status: int = 400, code: str | None = None):
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code


SECTEURS_CATEGORIES: dict[str, tuple[str, ...]] = {
    "general": ("Articles courants", "Nouveautés", "Promotions", "Divers"),
    "alimentation": ("Épicerie", "Boissons", "Produits frais", "Hygiène & Entretien"),
    "mode": ("Vêtements", "Chaussures", "Accessoires", "Nouveautés"),
    "cosmetique": ("Soins visage & corps", "Parfums", "Capillaire", "Maquillage"),
    "electronique": ("Téléphones", "Ordinateurs", "Accessoires", "Pièces détachées"),
    "quincaillerie": (
        "Outillage",
        "Électricité & Plomberie",
        "Peinture & Finitions",
        "Matériaux",
    ),
    "pharmacie": ("Médicaments", "Parapharmacie", "Hygiène & Bébé", "Matériel médical"),
    "librairie": (
        "Fournitures scolaires",
        "Bureautique",
        "Livres & Presse",
        "Impression",
    ),
}


def categories_par_secteur(secteur: Any) -> tuple[str, ...]:
    key = str(secteur or "general").strip().lower()
    return SECTEURS_CATEGORIES.get(key, SECTEURS_CATEGORIES["general"])


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def today_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%d")


def add_months(dt: datetime, months: int) -> datetime:
    month_idx = dt.month - 1 + months
    year = dt.year + month_idx // 12
    month = month_idx % 12 + 1
    last_day = calendar.monthrange(year, month)[1]
    return dt.replace(year=year, month=month, day=min(dt.day, last_day))


def model_dict(obj: Any) -> dict[str, Any]:
    return obj.model_dump()


def enregistrer_journal(
    session: Session,
    *,
    magasin_id: int,
    employe_id: int | None,
    action: str,
    entite: str,
    entite_id: int | None = None,
    anciennes_valeurs: dict[str, Any] | None = None,
    nouvelles_valeurs: dict[str, Any] | None = None,
) -> None:
    session.add(
        Journal(
            date_heure=now_iso(),
            employe_id=employe_id,
            action=action,
            entite=entite,
            entite_id=entite_id,
            anciennes_valeurs=(
                json.dumps(anciennes_valeurs, ensure_ascii=False)
                if anciennes_valeurs is not None
                else None
            ),
            nouvelles_valeurs=(
                json.dumps(nouvelles_valeurs, ensure_ascii=False)
                if nouvelles_valeurs is not None
                else None
            ),
            magasin_id=magasin_id,
        )
    )


# ---------------------------------------------------------------------------
# JWT Access Token & Refresh Token (avec rotation & révocation Redis/DB)
# ---------------------------------------------------------------------------


def emettre_paire_tokens_magasin(
    session: Session,
    cache: CacheManager | None,
    *,
    user_id: int,
    employe_id: int,
    magasin_id: int,
    role: str,
) -> dict[str, Any]:
    access_claims = {
        "sub": str(user_id),
        "employe_id": employe_id,
        "magasin_id": magasin_id,
        "role": role,
        "scope": "magasin",
    }
    access_token = create_access_token(
        access_claims, expires_in=JWT_ACCESS_EXPIRATION_SECONDS
    )
    refresh_token, jti, exp = create_refresh_token(
        {
            "sub": str(user_id),
            "employe_id": employe_id,
            "magasin_id": magasin_id,
            "role": role,
            "scope": "magasin",
        },
        expires_in=JWT_REFRESH_EXPIRATION_SECONDS,
    )
    record = RefreshTokenRecord(
        jti=jti,
        sub=str(user_id),
        scope="magasin",
        user_id=user_id,
        magasin_id=magasin_id,
        expires_at=exp,
        revoked=0,
    )
    session.add(record)
    session.commit()

    if cache:
        cache.store_refresh_jti(
            jti,
            {
                "sub": str(user_id),
                "user_id": user_id,
                "employe_id": employe_id,
                "magasin_id": magasin_id,
                "scope": "magasin",
                "exp": exp,
            },
            ttl=JWT_REFRESH_EXPIRATION_SECONDS,
        )
    return {
        "token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "expires_in": JWT_ACCESS_EXPIRATION_SECONDS,
    }


def emettre_paire_tokens_editeur(
    session: Session,
    cache: CacheManager | None,
) -> dict[str, Any]:
    access_token = create_access_token(
        {"sub": "editeur", "role": "editeur", "scope": "editeur"},
        expires_in=JWT_ACCESS_EXPIRATION_SECONDS,
    )
    refresh_token, jti, exp = create_refresh_token(
        {"sub": "editeur", "role": "editeur", "scope": "editeur"},
        expires_in=JWT_REFRESH_EXPIRATION_SECONDS,
    )
    session.add(
        RefreshTokenRecord(
            jti=jti,
            sub="editeur",
            scope="editeur",
            user_id=None,
            magasin_id=None,
            expires_at=exp,
            revoked=0,
        )
    )
    session.commit()
    if cache:
        cache.store_refresh_jti(
            jti,
            {"sub": "editeur", "scope": "editeur", "exp": exp},
            ttl=JWT_REFRESH_EXPIRATION_SECONDS,
        )
    return {
        "token": access_token,
        "refresh_token": refresh_token,
        "token_type": "bearer",
        "expires_in": JWT_ACCESS_EXPIRATION_SECONDS,
    }


def rafraichir_session_magasin(
    session: Session,
    cache: CacheManager | None,
    refresh_token: str,
) -> dict[str, Any]:
    claims = decode_jwt(refresh_token, expected_type="refresh")
    if not claims or claims.get("scope") != "magasin":
        raise BusinessError(
            "Refresh token invalide ou expiré.", status=401, code="REFRESH_INVALIDE"
        )

    jti = str(claims.get("jti") or "")
    if not jti or (cache and cache.is_refresh_revoked(jti)):
        raise BusinessError(
            "Refresh token révoqué.", status=401, code="REFRESH_REVOQUE"
        )

    rec = session.exec(
        select(RefreshTokenRecord).where(RefreshTokenRecord.jti == jti)
    ).first()
    if rec is None or rec.revoked:
        raise BusinessError(
            "Refresh token révoqué ou déjà utilisé.", status=401, code="REFRESH_REVOQUE"
        )
    if rec.expires_at < int(time.time()):
        raise BusinessError("Refresh token expiré.", status=401, code="REFRESH_EXPIRE")

    user_id = int(claims["sub"])
    magasin_id = int(claims["magasin_id"])
    pair = session.exec(
        select(User, Employe)
        .join(Employe, Employe.user_id == User.id)
        .where(User.id == user_id, Employe.magasin_id == magasin_id)
    ).first()
    if pair is None:
        raise BusinessError("Compte introuvable.", status=401, code="COMPTE_INACTIF")
    user, emp = pair
    if not user.actif:
        raise BusinessError(
            "Compte employé désactivé.", status=403, code="COMPTE_INACTIF"
        )

    new_tokens = emettre_paire_tokens_magasin(
        session,
        cache,
        user_id=int(user.id or 0),
        employe_id=int(emp.id or 0),
        magasin_id=magasin_id,
        role=user.role,
    )
    new_claims = decode_jwt(new_tokens["refresh_token"], expected_type="refresh") or {}
    rec.revoked = 1
    rec.replaced_by = str(new_claims.get("jti") or "")
    session.add(rec)
    session.commit()
    if cache:
        ttl_rem = max(60, rec.expires_at - int(time.time()))
        cache.revoke_refresh_jti(jti, ttl=ttl_rem, replaced_by=rec.replaced_by)

    mag = session.get(Magasin, magasin_id)
    lic = evaluer_licence(session, magasin_id, cache=cache)
    return {
        **new_tokens,
        "utilisateur": {
            "user_id": int(user.id or 0),
            "employe_id": int(emp.id or 0),
            "magasin_id": magasin_id,
            "nom": user.nom,
            "email": user.email,
            "role": user.role,
            "poste": emp.poste,
            "actif": user.actif,
        },
        "magasin": model_dict(mag) if mag else {},
        "licence": lic,
    }


def rafraichir_session_editeur(
    session: Session,
    cache: CacheManager | None,
    refresh_token: str,
) -> dict[str, Any]:
    claims = decode_jwt(refresh_token, expected_type="refresh")
    if (
        not claims
        or claims.get("scope") != "editeur"
        or claims.get("role") != "editeur"
    ):
        raise BusinessError(
            "Refresh token éditeur invalide.", status=401, code="REFRESH_INVALIDE"
        )

    jti = str(claims.get("jti") or "")
    if not jti or (cache and cache.is_refresh_revoked(jti)):
        raise BusinessError(
            "Refresh token éditeur révoqué.", status=401, code="REFRESH_REVOQUE"
        )

    rec = session.exec(
        select(RefreshTokenRecord).where(RefreshTokenRecord.jti == jti)
    ).first()
    if rec is None or rec.revoked or rec.expires_at < int(time.time()):
        raise BusinessError(
            "Refresh token éditeur expiré ou révoqué.",
            status=401,
            code="REFRESH_REVOQUE",
        )

    new_tokens = emettre_paire_tokens_editeur(session, cache)
    new_claims = decode_jwt(new_tokens["refresh_token"], expected_type="refresh") or {}
    rec.revoked = 1
    rec.replaced_by = str(new_claims.get("jti") or "")
    session.add(rec)
    session.commit()
    if cache:
        cache.revoke_refresh_jti(
            jti,
            ttl=max(60, rec.expires_at - int(time.time())),
            replaced_by=rec.replaced_by,
        )

    return {**new_tokens, "role": "editeur"}


def revoquer_tokens_deconnexion(
    session: Session,
    cache: CacheManager | None,
    *,
    access_claims: dict[str, Any] | None = None,
    refresh_token: str | None = None,
) -> None:
    now_ts = int(time.time())
    if access_claims and access_claims.get("jti") and cache:
        exp = int(access_claims.get("exp") or now_ts)
        cache.blacklist_access_jti(str(access_claims["jti"]), max(1, exp - now_ts))

    if refresh_token:
        r_claims = decode_jwt(refresh_token, expected_type="refresh")
        if r_claims and r_claims.get("jti"):
            jti = str(r_claims["jti"])
            rec = session.exec(
                select(RefreshTokenRecord).where(RefreshTokenRecord.jti == jti)
            ).first()
            if rec:
                rec.revoked = 1
                session.add(rec)
                session.commit()
            if cache:
                exp = int(r_claims.get("exp") or now_ts)
                cache.revoke_refresh_jti(jti, ttl=max(60, exp - now_ts))


def revoquer_tous_tokens_magasin(
    session: Session,
    cache: CacheManager | None,
    magasin_id: int,
) -> None:
    recs = session.exec(
        select(RefreshTokenRecord).where(
            RefreshTokenRecord.magasin_id == magasin_id,
            RefreshTokenRecord.revoked == 0,
        )
    ).all()
    now_ts = int(time.time())
    for rec in recs:
        rec.revoked = 1
        session.add(rec)
        if cache:
            cache.revoke_refresh_jti(rec.jti, ttl=max(60, rec.expires_at - now_ts))
    session.commit()


# ---------------------------------------------------------------------------
# Licences & Onboarding
# ---------------------------------------------------------------------------


def evaluer_licence(
    session: Session,
    magasin_id: int,
    now: datetime | None = None,
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    if cache is not None and now is None:
        cached = cache.get_json(f"vg:licence:eval:{magasin_id}")
        if isinstance(cached, dict):
            return cached

    cur_now = now or datetime.now(timezone.utc)
    lic_obj = session.exec(
        select(Licence).where(Licence.magasin_id == magasin_id).order_by(Licence.id.desc())  # type: ignore[union-attr]
    ).first()

    if lic_obj is None:
        res = {
            "statut": "absente",
            "lecture_seule": True,
            "alerte_expiration": False,
            "jours_restants": 0,
            "message": "Aucune licence active trouvée pour ce magasin.",
            "licence": None,
        }
    else:
        lic = model_dict(lic_obj)
        if not lic.get("active"):
            res = {
                "statut": "revoquee",
                "lecture_seule": True,
                "alerte_expiration": False,
                "jours_restants": 0,
                "message": "Licence révoquée. Mode lecture seule actif jusqu'à saisie d'une nouvelle clé.",
                "licence": lic,
            }
        elif lic["type"] == "vie":
            res = {
                "statut": "valide",
                "lecture_seule": False,
                "alerte_expiration": False,
                "jours_restants": None,
                "message": "Licence à vie active.",
                "licence": lic,
            }
        else:
            exp_raw = str(lic.get("date_expiration") or "")
            try:
                exp_dt = datetime.fromisoformat(exp_raw.replace("Z", "+00:00"))
                if exp_dt.tzinfo is None:
                    exp_dt = exp_dt.replace(tzinfo=timezone.utc)
            except ValueError:
                exp_dt = cur_now - timedelta(days=1)

            delta_seconds = (exp_dt - cur_now).total_seconds()
            jours_restants = int(delta_seconds // 86400) if delta_seconds >= 0 else -1

            if delta_seconds <= 0:
                res = {
                    "statut": "expiree",
                    "lecture_seule": True,
                    "alerte_expiration": False,
                    "jours_restants": 0,
                    "message": "Votre licence a expiré. L'application est en lecture seule ; veuillez saisir une nouvelle clé.",
                    "licence": lic,
                }
            else:
                bientot = jours_restants <= LICENCE_ALERTE_JOURS
                res = {
                    "statut": "bientot_expiree" if bientot else "valide",
                    "lecture_seule": False,
                    "alerte_expiration": bientot,
                    "jours_restants": max(
                        1, jours_restants + (1 if delta_seconds % 86400 > 0 else 0)
                    ),
                    "message": (
                        f"Attention : votre licence expire dans {max(1, jours_restants)} jour(s)."
                        if bientot
                        else "Licence active."
                    ),
                    "licence": lic,
                }

    if cache is not None and now is None:
        cache.set_json(f"vg:licence:eval:{magasin_id}", res, ttl=45)
    return res


def verifier_cle_disponible(session: Session, cle: str) -> Licence:
    normalized = cle.strip().upper()
    lic = session.exec(select(Licence).where(Licence.cle == normalized)).first()
    if lic is None:
        raise BusinessError(
            "Clé d'activation introuvable.", status=404, code="CLE_INVALIDE"
        )
    if not lic.active:
        raise BusinessError(
            "Cette clé a été révoquée.", status=400, code="CLE_REVOQUEE"
        )
    if lic.magasin_id is not None:
        raise BusinessError(
            "Cette clé a déjà été utilisée par un magasin.",
            status=409,
            code="CLE_DEJA_UTILISEE",
        )
    return lic


def onboarding_avec_licence(
    session: Session,
    data: dict[str, Any],
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    valider_onboarding(data)
    cle = str(data["cle"]).strip().upper()
    email = str(data["email"]).strip().lower()
    now = datetime.now(timezone.utc)

    try:
        lic = verifier_cle_disponible(session, cle)
        if session.exec(select(User).where(User.email == email)).first():
            raise BusinessError(
                "Un compte existe déjà avec cette adresse e-mail.", status=409
            )

        user = User(
            nom=str(data["nom"]).strip(),
            email=email,
            motdepasse=hash_password(str(data["motdepasse"])),
            role="patron",
            actif=1,
        )
        session.add(user)
        session.flush()

        devise = (
            str(data.get("devise") or DEVISE_DEFAUT).strip().upper()[:6]
            or DEVISE_DEFAUT
        )
        mag = Magasin(
            nom=str(data["magasin_nom"]).strip(),
            adresse=str(data.get("magasin_adresse") or "").strip(),
            telephone=str(data.get("magasin_telephone") or "").strip(),
            logo=str(data.get("magasin_logo") or "").strip(),
            devise=devise,
            patron_id=int(user.id or 0),
        )
        session.add(mag)
        session.flush()
        mag_id = int(mag.id or 0)

        emp = Employe(
            user_id=int(user.id or 0),
            magasin_id=mag_id,
            poste="Patron / Gérant principal",
            salaire=None,
            date_embauche=today_iso(),
        )
        session.add(emp)
        session.flush()

        date_act = now.strftime("%Y-%m-%d %H:%M:%S")
        date_exp = (
            add_months(now, int(lic.duree_mois or 1)).strftime("%Y-%m-%d %H:%M:%S")
            if lic.type == "limitee"
            else None
        )
        lic.magasin_id = mag_id
        lic.date_activation = date_act
        lic.date_expiration = date_exp
        session.add(lic)

        for cat_nom in categories_par_secteur(data.get("secteur")):
            session.add(Categorie(nom=cat_nom, magasin_id=mag_id))

        enregistrer_journal(
            session,
            magasin_id=mag_id,
            employe_id=int(emp.id or 0),
            action="creation",
            entite="magasin",
            entite_id=mag_id,
            nouvelles_valeurs={
                "magasin": mag.nom,
                "cle": cle,
                "type_licence": lic.type,
            },
        )
        session.commit()
    except Exception:
        session.rollback()
        raise

    if cache:
        cache.invalidate_store(mag_id, include_licence=True)
        cache.invalidate_editeur()

    return {
        "user_id": int(user.id or 0),
        "employe_id": int(emp.id or 0),
        "magasin_id": mag_id,
        "role": "patron",
        "nom": user.nom,
        "email": user.email,
        "poste": emp.poste,
    }


def renouveler_licence(
    session: Session,
    magasin_id: int,
    employe_id: int,
    cle: str,
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    normalized = cle.strip().upper()
    now = datetime.now(timezone.utc)
    try:
        lic = verifier_cle_disponible(session, normalized)
        date_act = now.strftime("%Y-%m-%d %H:%M:%S")
        date_exp = (
            add_months(now, int(lic.duree_mois or 1)).strftime("%Y-%m-%d %H:%M:%S")
            if lic.type == "limitee"
            else None
        )
        lic.magasin_id = magasin_id
        lic.date_activation = date_act
        lic.date_expiration = date_exp
        session.add(lic)
        enregistrer_journal(
            session,
            magasin_id=magasin_id,
            employe_id=employe_id,
            action="modification",
            entite="licence",
            entite_id=lic.id,
            nouvelles_valeurs={
                "cle": normalized,
                "type": lic.type,
                "date_expiration": date_exp,
            },
        )
        session.commit()
    except Exception:
        session.rollback()
        raise

    if cache:
        cache.invalidate_store(magasin_id, include_licence=True)
        cache.invalidate_editeur()
    return evaluer_licence(session, magasin_id, cache=cache)


# ---------------------------------------------------------------------------
# Employés, Articles, Stock, Ventes, Achats, Dépenses
# ---------------------------------------------------------------------------


def creer_employe(
    session: Session,
    magasin_id: int,
    auteur_employe_id: int,
    data: dict[str, Any],
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    valider_employe(data)
    email = str(data["email"]).strip().lower()
    if session.exec(select(User).where(User.email == email)).first():
        raise BusinessError("Cet e-mail est déjà utilisé.", status=409)

    try:
        user = User(
            nom=str(data["nom"]).strip(),
            email=email,
            motdepasse=hash_password(str(data["motdepasse"])),
            role=str(data["role"]),
            actif=1,
        )
        session.add(user)
        session.flush()

        salaire = int(data["salaire"]) if data.get("salaire") is not None else None
        emp = Employe(
            user_id=int(user.id or 0),
            magasin_id=magasin_id,
            poste=str(data["poste"]).strip(),
            salaire=salaire,
            date_embauche=str(data.get("date_embauche") or today_iso()),
        )
        session.add(emp)
        session.flush()

        enregistrer_journal(
            session,
            magasin_id=magasin_id,
            employe_id=auteur_employe_id,
            action="creation",
            entite="employe",
            entite_id=emp.id,
            nouvelles_valeurs={"nom": user.nom, "role": user.role, "poste": emp.poste},
        )
        session.commit()
    except Exception:
        session.rollback()
        raise

    if cache:
        cache.invalidate_store(magasin_id)
        cache.invalidate_editeur()

    return {
        **model_dict(emp),
        "nom": user.nom,
        "email": user.email,
        "role": user.role,
        "actif": user.actif,
    }


def _article_with_category(session: Session, art: Article) -> dict[str, Any]:
    d = model_dict(art)
    if art.categorie_id:
        cat = session.get(Categorie, art.categorie_id)
        d["categorie_nom"] = cat.nom if cat else None
    else:
        d["categorie_nom"] = None
    return d


def creer_article(
    session: Session,
    magasin_id: int,
    employe_id: int,
    data: dict[str, Any],
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    valider_article(data)
    ref = str(data["reference"]).strip().upper()
    if session.exec(
        select(Article).where(
            Article.reference == ref, Article.magasin_id == magasin_id
        )
    ).first():
        raise BusinessError(
            "Cette référence article existe déjà dans ce magasin.", status=409
        )

    cat_id = int(data["categorie_id"]) if data.get("categorie_id") else None
    if cat_id is not None:
        cat = session.exec(
            select(Categorie).where(
                Categorie.id == cat_id, Categorie.magasin_id == magasin_id
            )
        ).first()
        if cat is None:
            raise BusinessError("Catégorie introuvable dans ce magasin.", status=404)

    qty = int(data.get("quantite") or 0)
    try:
        art = Article(
            nom=str(data["nom"]).strip(),
            reference=ref,
            code_barres=str(data.get("code_barres") or "").strip(),
            categorie_id=cat_id,
            prix_achat=int(data["prix_achat"]),
            prix_vente=int(data["prix_vente"]),
            quantite=qty,
            seuil_alerte=int(data.get("seuil_alerte") or 3),
            imei_ou_serie=str(data.get("imei_ou_serie") or "").strip(),
            photo=str(data.get("photo") or "").strip(),
            magasin_id=magasin_id,
        )
        session.add(art)
        session.flush()

        if qty > 0:
            session.add(
                Mouvement(
                    article_id=int(art.id or 0),
                    type="entree",
                    quantite=qty,
                    motif="Stock initial à la création",
                    date=now_iso(),
                    employe_id=employe_id,
                    magasin_id=magasin_id,
                )
            )
        enregistrer_journal(
            session,
            magasin_id=magasin_id,
            employe_id=employe_id,
            action="creation",
            entite="article",
            entite_id=art.id,
            nouvelles_valeurs={
                "nom": art.nom,
                "reference": art.reference,
                "prix_achat": art.prix_achat,
                "prix_vente": art.prix_vente,
                "quantite": art.quantite,
            },
        )
        session.commit()
        session.refresh(art)
    except Exception:
        session.rollback()
        raise

    if cache:
        cache.invalidate_store(magasin_id)
    return _article_with_category(session, art)


def modifier_article(
    session: Session,
    magasin_id: int,
    employe_id: int,
    article_id: int,
    data: dict[str, Any],
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    valider_article(data)
    art = session.exec(
        select(Article).where(
            Article.id == article_id, Article.magasin_id == magasin_id
        )
    ).first()
    if art is None:
        raise BusinessError("Article introuvable.", status=404)

    ancien_nom = art.nom
    ancien_pa = art.prix_achat
    ancien_pv = art.prix_vente
    ancien_qty = art.quantite

    ref = str(data["reference"]).strip().upper()
    dup = session.exec(
        select(Article).where(
            Article.reference == ref,
            Article.magasin_id == magasin_id,
            Article.id != article_id,
        )
    ).first()
    if dup is not None:
        raise BusinessError("Une autre fiche utilise déjà cette référence.", status=409)

    cat_id = int(data["categorie_id"]) if data.get("categorie_id") else None
    new_qty = int(data["quantite"])

    try:
        art.nom = str(data["nom"]).strip()
        art.reference = ref
        art.code_barres = str(data.get("code_barres") or "").strip()
        art.categorie_id = cat_id
        art.prix_achat = int(data["prix_achat"])
        art.prix_vente = int(data["prix_vente"])
        art.quantite = new_qty
        art.seuil_alerte = int(data.get("seuil_alerte") or 3)
        art.imei_ou_serie = str(data.get("imei_ou_serie") or "").strip()
        art.photo = str(data.get("photo") or "").strip()
        session.add(art)

        diff_qty = new_qty - int(ancien_qty)
        if diff_qty != 0:
            session.add(
                Mouvement(
                    article_id=article_id,
                    type="ajustement",
                    quantite=diff_qty,
                    motif="Modification manuelle fiche article",
                    date=now_iso(),
                    employe_id=employe_id,
                    magasin_id=magasin_id,
                )
            )
        enregistrer_journal(
            session,
            magasin_id=magasin_id,
            employe_id=employe_id,
            action="modification",
            entite="article",
            entite_id=article_id,
            anciennes_valeurs={
                "nom": ancien_nom,
                "prix_achat": ancien_pa,
                "prix_vente": ancien_pv,
                "quantite": ancien_qty,
            },
            nouvelles_valeurs={
                "nom": art.nom,
                "prix_achat": art.prix_achat,
                "prix_vente": art.prix_vente,
                "quantite": art.quantite,
            },
        )
        session.commit()
        session.refresh(art)
    except Exception:
        session.rollback()
        raise

    if cache:
        cache.invalidate_store(magasin_id)
    return _article_with_category(session, art)


def supprimer_article(
    session: Session,
    magasin_id: int,
    employe_id: int,
    article_id: int,
    cache: CacheManager | None = None,
) -> None:
    art = session.exec(
        select(Article).where(
            Article.id == article_id, Article.magasin_id == magasin_id
        )
    ).first()
    if art is None:
        raise BusinessError("Article introuvable.", status=404)

    if session.exec(select(Ligne).where(Ligne.article_id == article_id)).first():
        raise BusinessError(
            "Impossible de supprimer un article déjà présent dans des ventes.",
            status=409,
        )

    ancien = {"nom": art.nom, "reference": art.reference, "prix_vente": art.prix_vente}
    try:
        session.delete(art)
        enregistrer_journal(
            session,
            magasin_id=magasin_id,
            employe_id=employe_id,
            action="suppression",
            entite="article",
            entite_id=article_id,
            anciennes_valeurs=ancien,
        )
        session.commit()
    except Exception:
        session.rollback()
        raise

    if cache:
        cache.invalidate_store(magasin_id)


def ajuster_stock(
    session: Session,
    magasin_id: int,
    employe_id: int,
    data: dict[str, Any],
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    valider_ajustement_stock(data)
    article_id = int(data["article_id"])
    delta = int(data["quantite"])
    mtype = str(data["type"])
    motif = str(data["motif"]).strip()

    try:
        art = session.exec(
            select(Article).where(
                Article.id == article_id, Article.magasin_id == magasin_id
            )
        ).first()
        if art is None:
            raise BusinessError("Article introuvable.", status=404)
        ancien_qty = int(art.quantite)
        nouveau_qty = ancien_qty + delta
        if nouveau_qty < 0:
            raise BusinessError(
                f"Stock insuffisant pour {art.nom} (disponible : {ancien_qty}).",
                status=400,
            )
        art.quantite = nouveau_qty
        session.add(art)
        session.add(
            Mouvement(
                article_id=article_id,
                type=mtype,
                quantite=delta,
                motif=motif,
                date=now_iso(),
                employe_id=employe_id,
                magasin_id=magasin_id,
            )
        )
        enregistrer_journal(
            session,
            magasin_id=magasin_id,
            employe_id=employe_id,
            action="modification",
            entite="article",
            entite_id=article_id,
            anciennes_valeurs={"quantite": ancien_qty},
            nouvelles_valeurs={"quantite": nouveau_qty, "motif": motif, "type": mtype},
        )
        session.commit()
        session.refresh(art)
    except Exception:
        session.rollback()
        raise

    if cache:
        cache.invalidate_store(magasin_id)
    return _article_with_category(session, art)


def creer_vente(
    session: Session,
    magasin_id: int,
    employe_id: int,
    role: str,
    data: dict[str, Any],
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    valider_vente(data)
    remise = int(data.get("remise") or 0)
    mode_paiement = str(data.get("mode_paiement") or "especes")
    client_id = int(data["client_id"]) if data.get("client_id") else None

    try:
        if client_id is not None:
            cl = session.exec(
                select(Client).where(
                    Client.id == client_id, Client.magasin_id == magasin_id
                )
            ).first()
            if cl is None:
                raise BusinessError("Client introuvable dans ce magasin.", status=404)

        lignes_preparees: list[dict[str, Any]] = []
        sous_total = 0
        for item in data["lignes"]:
            aid = int(item["article_id"])
            qty = int(item["quantite"])
            art = session.exec(
                select(Article).where(
                    Article.id == aid, Article.magasin_id == magasin_id
                )
            ).first()
            if art is None:
                raise BusinessError(
                    f"Article #{aid} introuvable dans ce magasin.", status=404
                )
            if int(art.quantite) < qty:
                raise BusinessError(
                    f"Stock insuffisant pour {art.nom} (disponible : {art.quantite}, demandé : {qty}).",
                    status=400,
                    code="STOCK_INSUFFISANT",
                )
            prix_unitaire = int(art.prix_vente)
            if role in ("patron", "gerant") and item.get("prix_unitaire") is not None:
                prix_unitaire = max(0, int(item["prix_unitaire"]))

            sous_total += prix_unitaire * qty
            lignes_preparees.append(
                {
                    "article": art,
                    "article_id": aid,
                    "nom": art.nom,
                    "quantite": qty,
                    "prix_unitaire": prix_unitaire,
                    "prix_achat_unitaire": int(art.prix_achat),
                }
            )

        if remise > sous_total:
            raise BusinessError(
                "La remise ne peut pas dépasser le montant brut de la vente.",
                status=400,
            )
        total = sous_total - remise
        raw_recu = data.get("montant_recu")
        montant_recu: int | None = None
        monnaie_rendue = 0
        if raw_recu is not None and str(raw_recu).strip() != "":
            montant_recu = int(raw_recu)
            if montant_recu < total:
                raise ValidationError(
                    "Le montant reçu ne peut pas être inférieur au net à payer.",
                    {"montant_recu": f"Minimum requis : {total} FCFA."},
                )
            monnaie_rendue = max(0, montant_recu - total)
        note_clean = str(data.get("note") or "").strip()[:400]
        date_vente = now_iso()

        vente = Vente(
            date=date_vente,
            client_id=client_id,
            employe_id=employe_id,
            total=total,
            remise=remise,
            montant_recu=montant_recu,
            monnaie_rendue=monnaie_rendue,
            note=note_clean,
            mode_paiement=mode_paiement,
            statut="validee",
            magasin_id=magasin_id,
        )
        session.add(vente)
        session.flush()
        vente_id = int(vente.id or 0)

        for lp in lignes_preparees:
            art: Article = lp["article"]
            session.add(
                Ligne(
                    vente_id=vente_id,
                    article_id=lp["article_id"],
                    quantite=lp["quantite"],
                    prix_unitaire=lp["prix_unitaire"],
                    prix_achat_unitaire=lp["prix_achat_unitaire"],
                )
            )
            art.quantite = int(art.quantite) - int(lp["quantite"])
            session.add(art)
            session.add(
                Mouvement(
                    article_id=lp["article_id"],
                    type="sortie",
                    quantite=-int(lp["quantite"]),
                    motif=f"Vente #{vente_id}",
                    date=date_vente,
                    employe_id=employe_id,
                    vente_id=vente_id,
                    magasin_id=magasin_id,
                )
            )

        enregistrer_journal(
            session,
            magasin_id=magasin_id,
            employe_id=employe_id,
            action="creation",
            entite="vente",
            entite_id=vente_id,
            nouvelles_valeurs={
                "total": total,
                "remise": remise,
                "mode_paiement": mode_paiement,
                "articles": [
                    {"nom": l["nom"], "quantite": l["quantite"]}
                    for l in lignes_preparees
                ],
            },
        )
        session.commit()
    except Exception:
        session.rollback()
        raise

    if cache:
        cache.invalidate_store(magasin_id)
    return obtenir_vente_detail(
        session, magasin_id, vente_id, inclure_benefice=(role in ("patron", "gerant"))
    )


def annuler_vente(
    session: Session,
    magasin_id: int,
    employe_id: int,
    vente_id: int,
    motif: str,
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    motif_clean = motif.strip()
    if len(motif_clean) < 5:
        raise ValidationError(
            "Le motif d'annulation est obligatoire (5 caractères minimum).",
            {"motif": "Motif obligatoire (min. 5 caractères)."},
        )

    try:
        vente = session.exec(
            select(Vente).where(Vente.id == vente_id, Vente.magasin_id == magasin_id)
        ).first()
        if vente is None:
            raise BusinessError("Vente introuvable.", status=404)
        if vente.statut == "annulee":
            raise BusinessError("Cette vente est déjà annulée.", status=409)

        lignes = session.exec(select(Ligne).where(Ligne.vente_id == vente_id)).all()
        now_str = now_iso()

        vente.statut = "annulee"
        vente.annulee_par = employe_id
        vente.date_annulation = now_str
        vente.motif_annulation = motif_clean
        session.add(vente)

        for ligne in lignes:
            art = session.exec(
                select(Article).where(
                    Article.id == ligne.article_id, Article.magasin_id == magasin_id
                )
            ).first()
            if art:
                art.quantite = int(art.quantite) + int(ligne.quantite)
                session.add(art)
            session.add(
                Mouvement(
                    article_id=ligne.article_id,
                    type="annulation",
                    quantite=int(ligne.quantite),
                    motif=f"Annulation vente #{vente_id} : {motif_clean}",
                    date=now_str,
                    employe_id=employe_id,
                    vente_id=vente_id,
                    magasin_id=magasin_id,
                )
            )

        enregistrer_journal(
            session,
            magasin_id=magasin_id,
            employe_id=employe_id,
            action="annulation",
            entite="vente",
            entite_id=vente_id,
            anciennes_valeurs={"statut": "validee", "total": int(vente.total)},
            nouvelles_valeurs={"statut": "annulee", "motif_annulation": motif_clean},
        )
        session.commit()
    except Exception:
        session.rollback()
        raise

    if cache:
        cache.invalidate_store(magasin_id)
    return obtenir_vente_detail(session, magasin_id, vente_id, inclure_benefice=True)


def obtenir_vente_detail(
    session: Session, magasin_id: int, vente_id: int, inclure_benefice: bool = True
) -> dict[str, Any]:
    vente = session.exec(
        select(Vente).where(Vente.id == vente_id, Vente.magasin_id == magasin_id)
    ).first()
    if vente is None:
        raise BusinessError("Vente introuvable.", status=404)

    vd = model_dict(vente)
    emp_pair = session.exec(
        select(User.nom, Employe.poste)
        .join(Employe, Employe.user_id == User.id)
        .where(Employe.id == vente.employe_id)
    ).first()
    vd["employe_nom"] = emp_pair[0] if emp_pair else "—"
    vd["employe_poste"] = emp_pair[1] if emp_pair else ""

    if vente.client_id:
        cl = session.get(Client, vente.client_id)
        vd["client_nom"] = cl.nom if cl else None
        vd["client_telephone"] = cl.telephone if cl else ""
        vd["client_adresse"] = cl.adresse if cl else ""
        vd["client_email"] = cl.email if cl else ""
    else:
        vd["client_nom"] = None
        vd["client_telephone"] = ""
        vd["client_adresse"] = ""
        vd["client_email"] = ""

    if vente.annulee_par:
        ann_nom = session.exec(
            select(User.nom)
            .join(Employe, Employe.user_id == User.id)
            .where(Employe.id == vente.annulee_par)
        ).first()
        vd["annulee_par_nom"] = ann_nom
    else:
        vd["annulee_par_nom"] = None

    ligne_rows = session.exec(
        select(
            Ligne,
            Article.nom,
            Article.reference,
            Article.imei_ou_serie,
            Article.code_barres,
        )
        .join(Article, Article.id == Ligne.article_id)
        .where(Ligne.vente_id == vente_id)
        .order_by(Ligne.id.asc())  # type: ignore[union-attr]
    ).all()

    lignes: list[dict[str, Any]] = []
    benefice = -int(vente.remise)
    for l_obj, art_nom, art_ref, art_imei, art_cb in ligne_rows:
        ld = model_dict(l_obj)
        ld["article_nom"] = art_nom
        ld["article_reference"] = art_ref
        ld["article_imei"] = art_imei or ""
        ld["article_code_barres"] = art_cb or ""
        if inclure_benefice:
            benefice += (
                int(l_obj.prix_unitaire) - int(l_obj.prix_achat_unitaire)
            ) * int(l_obj.quantite)
        else:
            ld.pop("prix_achat_unitaire", None)
        lignes.append(ld)

    vd["lignes"] = lignes
    if inclure_benefice:
        vd["benefice"] = benefice if vente.statut == "validee" else 0
    return vd


def creer_achat(
    session: Session,
    magasin_id: int,
    employe_id: int,
    data: dict[str, Any],
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    valider_achat(data)
    fournisseur_id = int(data["fournisseur_id"]) if data.get("fournisseur_id") else None
    statut = str(data.get("statut") or "recu")
    if statut not in ("recu", "en_attente"):
        statut = "recu"

    try:
        if fournisseur_id is not None:
            f = session.exec(
                select(Fournisseur).where(
                    Fournisseur.id == fournisseur_id,
                    Fournisseur.magasin_id == magasin_id,
                )
            ).first()
            if f is None:
                raise BusinessError(
                    "Fournisseur introuvable dans ce magasin.", status=404
                )

        total = 0
        lignes_ok: list[dict[str, Any]] = []
        for item in data["lignes"]:
            aid = int(item["article_id"])
            qty = int(item["quantite"])
            pa = int(item["prix_achat"])
            art = session.exec(
                select(Article).where(
                    Article.id == aid, Article.magasin_id == magasin_id
                )
            ).first()
            if art is None:
                raise BusinessError(f"Article #{aid} introuvable.", status=404)
            total += qty * pa
            lignes_ok.append({"article": art, "qty": qty, "prix_achat": pa})

        date_achat = now_iso()
        achat = Achat(
            date=date_achat,
            fournisseur_id=fournisseur_id,
            employe_id=employe_id,
            total=total,
            statut=statut,
            magasin_id=magasin_id,
        )
        session.add(achat)
        session.flush()
        achat_id = int(achat.id or 0)

        for lo in lignes_ok:
            art = lo["article"]
            qty = int(lo["qty"])
            pa = int(lo["prix_achat"])
            session.add(
                AchatLigne(
                    achat_id=achat_id,
                    article_id=int(art.id or 0),
                    quantite=qty,
                    prix_achat=pa,
                )
            )
            if statut == "recu":
                old_pa = int(art.prix_achat)
                art.quantite = int(art.quantite) + qty
                art.prix_achat = pa
                session.add(art)
                session.add(
                    Mouvement(
                        article_id=int(art.id or 0),
                        type="entree",
                        quantite=qty,
                        motif=f"Achat fournisseur #{achat_id}",
                        date=date_achat,
                        employe_id=employe_id,
                        achat_id=achat_id,
                        magasin_id=magasin_id,
                    )
                )
                if old_pa != pa:
                    enregistrer_journal(
                        session,
                        magasin_id=magasin_id,
                        employe_id=employe_id,
                        action="modification",
                        entite="article",
                        entite_id=art.id,
                        anciennes_valeurs={"prix_achat": old_pa},
                        nouvelles_valeurs={
                            "prix_achat": pa,
                            "source": f"Achat #{achat_id}",
                        },
                    )

        enregistrer_journal(
            session,
            magasin_id=magasin_id,
            employe_id=employe_id,
            action="creation",
            entite="achat",
            entite_id=achat_id,
            nouvelles_valeurs={
                "total": total,
                "statut": statut,
                "nb_lignes": len(lignes_ok),
            },
        )
        session.commit()
        session.refresh(achat)
    except Exception:
        session.rollback()
        raise

    if cache:
        cache.invalidate_store(magasin_id)
    return model_dict(achat)


def recevoir_achat(
    session: Session,
    magasin_id: int,
    employe_id: int,
    achat_id: int,
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    try:
        achat = session.exec(
            select(Achat).where(Achat.id == achat_id, Achat.magasin_id == magasin_id)
        ).first()
        if achat is None:
            raise BusinessError("Achat introuvable.", status=404)
        if achat.statut == "recu":
            raise BusinessError(
                "Cet approvisionnement a déjà été réceptionné.", status=409
            )
        if achat.statut == "annule":
            raise BusinessError(
                "Impossible de réceptionner une commande annulée.", status=409
            )

        lignes = session.exec(
            select(AchatLigne).where(AchatLigne.achat_id == achat_id)
        ).all()
        now_str = now_iso()
        for al in lignes:
            art = session.exec(
                select(Article).where(
                    Article.id == al.article_id, Article.magasin_id == magasin_id
                )
            ).first()
            if art is None:
                continue
            old_pa = int(art.prix_achat)
            art.quantite = int(art.quantite) + int(al.quantite)
            art.prix_achat = int(al.prix_achat)
            session.add(art)
            session.add(
                Mouvement(
                    article_id=int(art.id or 0),
                    type="entree",
                    quantite=int(al.quantite),
                    motif=f"Réception commande fournisseur #{achat_id}",
                    date=now_str,
                    employe_id=employe_id,
                    achat_id=achat_id,
                    magasin_id=magasin_id,
                )
            )
            if old_pa != int(al.prix_achat):
                enregistrer_journal(
                    session,
                    magasin_id=magasin_id,
                    employe_id=employe_id,
                    action="modification",
                    entite="article",
                    entite_id=art.id,
                    anciennes_valeurs={"prix_achat": old_pa},
                    nouvelles_valeurs={
                        "prix_achat": int(al.prix_achat),
                        "source": f"Achat #{achat_id}",
                    },
                )

        achat.statut = "recu"
        session.add(achat)
        enregistrer_journal(
            session,
            magasin_id=magasin_id,
            employe_id=employe_id,
            action="modification",
            entite="achat",
            entite_id=achat_id,
            anciennes_valeurs={"statut": "en_attente"},
            nouvelles_valeurs={"statut": "recu"},
        )
        session.commit()
        session.refresh(achat)
    except Exception:
        session.rollback()
        raise

    if cache:
        cache.invalidate_store(magasin_id)
    return model_dict(achat)


def annuler_achat(
    session: Session,
    magasin_id: int,
    employe_id: int,
    achat_id: int,
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    achat = session.exec(
        select(Achat).where(Achat.id == achat_id, Achat.magasin_id == magasin_id)
    ).first()
    if achat is None:
        raise BusinessError("Achat introuvable.", status=404)
    if achat.statut != "en_attente":
        raise BusinessError(
            "Seule une commande en attente de livraison peut être annulée.",
            status=409,
        )
    achat.statut = "annule"
    session.add(achat)
    enregistrer_journal(
        session,
        magasin_id=magasin_id,
        employe_id=employe_id,
        action="annulation",
        entite="achat",
        entite_id=achat_id,
        anciennes_valeurs={"statut": "en_attente"},
        nouvelles_valeurs={"statut": "annule"},
    )
    session.commit()
    session.refresh(achat)
    if cache:
        cache.invalidate_store(magasin_id)
    return model_dict(achat)


def changer_mot_de_passe(
    session: Session,
    *,
    magasin_id: int,
    employe_id: int,
    user_id: int,
    ancien_mdp: str,
    nouveau_mdp: str,
) -> None:
    if len(nouveau_mdp) < 6:
        raise ValidationError(
            "Le nouveau mot de passe doit contenir au moins 6 caractères.",
            {"nouveau_motdepasse": "Minimum 6 caractères."},
        )
    user = session.get(User, user_id)
    if user is None:
        raise BusinessError("Compte utilisateur introuvable.", status=404)
    if not verify_password(ancien_mdp, user.motdepasse):
        raise BusinessError("L'ancien mot de passe est incorrect.", status=400)
    user.motdepasse = hash_password(nouveau_mdp)
    session.add(user)
    enregistrer_journal(
        session,
        magasin_id=magasin_id,
        employe_id=employe_id,
        action="modification",
        entite="utilisateur",
        entite_id=user_id,
        nouvelles_valeurs={"action": "changement_mot_de_passe"},
    )
    session.commit()


def creer_depense(
    session: Session,
    magasin_id: int,
    employe_id: int,
    data: dict[str, Any],
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    valider_depense(data)
    date_dep = str(data.get("date") or today_iso())[:10]
    try:
        dep = Depense(
            libelle=str(data["libelle"]).strip(),
            montant=int(data["montant"]),
            categorie=str(data["categorie"]).strip(),
            date=date_dep,
            employe_id=employe_id,
            magasin_id=magasin_id,
        )
        session.add(dep)
        session.flush()
        enregistrer_journal(
            session,
            magasin_id=magasin_id,
            employe_id=employe_id,
            action="creation",
            entite="depense",
            entite_id=dep.id,
            nouvelles_valeurs={"libelle": dep.libelle, "montant": dep.montant},
        )
        session.commit()
        session.refresh(dep)
    except Exception:
        session.rollback()
        raise

    if cache:
        cache.invalidate_store(magasin_id)
    return model_dict(dep)


# ---------------------------------------------------------------------------
# Traçabilité, Journal, Dashboard (avec Cache Redis) & Exports CSV
# ---------------------------------------------------------------------------


def tracabilite_article(
    session: Session, magasin_id: int, article_id: int
) -> dict[str, Any]:
    art = session.exec(
        select(Article).where(
            Article.id == article_id, Article.magasin_id == magasin_id
        )
    ).first()
    if art is None:
        raise BusinessError("Article introuvable.", status=404)

    vente_rows = session.exec(
        select(Vente, Ligne, User.nom, Client.nom)
        .join(Ligne, Ligne.vente_id == Vente.id)
        .join(Employe, Employe.id == Vente.employe_id)
        .join(User, User.id == Employe.user_id)
        .outerjoin(Client, Client.id == Vente.client_id)
        .where(Ligne.article_id == article_id, Vente.magasin_id == magasin_id)
        .order_by(Vente.date.desc(), Vente.id.desc())  # type: ignore[union-attr]
    ).all()

    ventes_list = [
        {
            "vente_id": v.id,
            "date": v.date,
            "statut": v.statut,
            "mode_paiement": v.mode_paiement,
            "remise": v.remise,
            "quantite": l.quantite,
            "prix_unitaire": l.prix_unitaire,
            "prix_achat_unitaire": l.prix_achat_unitaire,
            "employe_id": v.employe_id,
            "employe_nom": emp_nom,
            "client_id": v.client_id,
            "client_nom": cl_nom,
        }
        for v, l, emp_nom, cl_nom in vente_rows
    ]

    mvt_rows = session.exec(
        select(Mouvement, User.nom)
        .join(Employe, Employe.id == Mouvement.employe_id)
        .join(User, User.id == Employe.user_id)
        .where(Mouvement.article_id == article_id, Mouvement.magasin_id == magasin_id)
        .order_by(Mouvement.date.desc(), Mouvement.id.desc())  # type: ignore[union-attr]
    ).all()

    mouvements_list = [{**model_dict(m), "employe_nom": u_nom} for m, u_nom in mvt_rows]
    return {
        "article": model_dict(art),
        "ventes": ventes_list,
        "mouvements": mouvements_list,
    }


def tracabilite_employe(
    session: Session,
    magasin_id: int,
    employe_id: int,
    debut: str | None = None,
    fin: str | None = None,
) -> dict[str, Any]:
    emp_pair = session.exec(
        select(Employe, User)
        .join(User, User.id == Employe.user_id)
        .where(Employe.id == employe_id, Employe.magasin_id == magasin_id)
    ).first()
    if emp_pair is None:
        raise BusinessError("Employé introuvable.", status=404)
    emp, user = emp_pair

    stmt = (
        select(Vente, Client.nom)
        .outerjoin(Client, Client.id == Vente.client_id)
        .where(Vente.employe_id == employe_id, Vente.magasin_id == magasin_id)
    )
    if debut:
        stmt = stmt.where(func.substr(Vente.date, 1, 10) >= debut[:10])
    if fin:
        stmt = stmt.where(func.substr(Vente.date, 1, 10) <= fin[:10])
    stmt = stmt.order_by(Vente.date.desc(), Vente.id.desc())  # type: ignore[union-attr]

    ventes_rows = session.exec(stmt).all()
    ventes_list = [{**model_dict(v), "client_nom": cl_nom} for v, cl_nom in ventes_rows]

    annulations = session.exec(
        select(Vente)
        .where(
            Vente.annulee_par == employe_id,
            Vente.magasin_id == magasin_id,
            Vente.statut == "annulee",
        )
        .order_by(Vente.date_annulation.desc())  # type: ignore[union-attr]
    ).all()

    sold_stmt = (
        select(
            Article.id,
            Article.nom,
            Article.reference,
            func.sum(Ligne.quantite).label("total_quantite"),
            func.sum(Ligne.quantite * Ligne.prix_unitaire).label("total_ca"),
        )
        .join(Vente, Vente.id == Ligne.vente_id)
        .join(Article, Article.id == Ligne.article_id)
        .where(
            Vente.employe_id == employe_id,
            Vente.magasin_id == magasin_id,
            Vente.statut == "validee",
        )
    )
    if debut:
        sold_stmt = sold_stmt.where(func.substr(Vente.date, 1, 10) >= debut[:10])
    if fin:
        sold_stmt = sold_stmt.where(func.substr(Vente.date, 1, 10) <= fin[:10])
    sold_stmt = sold_stmt.group_by(Article.id, Article.nom, Article.reference).order_by(
        func.sum(Ligne.quantite).desc()
    )
    sold_rows = session.exec(sold_stmt).all()
    articles_vendus = [
        {
            "id": int(r[0]),
            "nom": r[1],
            "reference": r[2],
            "total_quantite": int(r[3] or 0),
            "total_ca": int(r[4] or 0),
        }
        for r in sold_rows
    ]
    sold_ids = {a["id"] for a in articles_vendus}

    all_articles = session.exec(
        select(Article).where(Article.magasin_id == magasin_id).order_by(Article.nom.asc())  # type: ignore[union-attr]
    ).all()
    articles_jamais_vendus = [
        {"id": a.id, "nom": a.nom, "reference": a.reference, "quantite": a.quantite}
        for a in all_articles
        if int(a.id or 0) not in sold_ids
    ]

    valides = [v for v in ventes_list if v["statut"] == "validee"]
    return {
        "employe": {
            **model_dict(emp),
            "nom": user.nom,
            "email": user.email,
            "role": user.role,
            "actif": user.actif,
        },
        "resume": {
            "nb_ventes_validees": len(valides),
            "nb_ventes_annulees": len(
                [v for v in ventes_list if v["statut"] == "annulee"]
            ),
            "chiffre_affaires": sum(int(v["total"]) for v in valides),
            "total_remises": sum(int(v["remise"]) for v in valides),
        },
        "ventes": ventes_list,
        "annulations_effectuees": [
            {
                "id": a.id,
                "date": a.date,
                "date_annulation": a.date_annulation,
                "motif_annulation": a.motif_annulation,
                "total": a.total,
            }
            for a in annulations
        ],
        "articles_vendus": articles_vendus,
        "articles_jamais_vendus": articles_jamais_vendus,
    }


def tracabilite_vente(
    session: Session, magasin_id: int, vente_id: int
) -> dict[str, Any]:
    vente = obtenir_vente_detail(session, magasin_id, vente_id, inclure_benefice=True)
    mvt_rows = session.exec(
        select(Mouvement, Article.nom, User.nom)
        .join(Article, Article.id == Mouvement.article_id)
        .join(Employe, Employe.id == Mouvement.employe_id)
        .join(User, User.id == Employe.user_id)
        .where(Mouvement.vente_id == vente_id, Mouvement.magasin_id == magasin_id)
        .order_by(Mouvement.date.asc(), Mouvement.id.asc())  # type: ignore[union-attr]
    ).all()
    journal_rows = session.exec(
        select(Journal, User.nom)
        .outerjoin(Employe, Employe.id == Journal.employe_id)
        .outerjoin(User, User.id == Employe.user_id)
        .where(
            Journal.entite == "vente",
            Journal.entite_id == vente_id,
            Journal.magasin_id == magasin_id,
        )
        .order_by(Journal.date_heure.asc(), Journal.id.asc())  # type: ignore[union-attr]
    ).all()
    return {
        "vente": vente,
        "mouvements": [
            {**model_dict(m), "article_nom": art_nom, "employe_nom": u_nom}
            for m, art_nom, u_nom in mvt_rows
        ],
        "journal": [
            {**model_dict(j), "employe_nom": u_nom} for j, u_nom in journal_rows
        ],
    }


def lister_journal(
    session: Session,
    magasin_id: int,
    *,
    employe_id: int | None = None,
    action: str | None = None,
    entite: str | None = None,
    debut: str | None = None,
    fin: str | None = None,
    page: int = 1,
    limite: int = 30,
) -> dict[str, Any]:
    filters: list[Any] = [Journal.magasin_id == magasin_id]
    if employe_id:
        filters.append(Journal.employe_id == employe_id)
    if action:
        filters.append(Journal.action == action)
    if entite:
        filters.append(Journal.entite == entite)
    if debut:
        filters.append(func.substr(Journal.date_heure, 1, 10) >= debut[:10])
    if fin:
        filters.append(func.substr(Journal.date_heure, 1, 10) <= fin[:10])

    total = int(
        session.exec(select(func.count()).select_from(Journal).where(*filters)).one()
    )
    offset = max(0, (page - 1) * limite)
    rows = session.exec(
        select(Journal, User.nom, User.role)
        .outerjoin(Employe, Employe.id == Journal.employe_id)
        .outerjoin(User, User.id == Employe.user_id)
        .where(*filters)
        .order_by(Journal.id.desc())  # type: ignore[union-attr]
        .offset(offset)
        .limit(limite)
    ).all()

    items: list[dict[str, Any]] = []
    for j, emp_nom, emp_role in rows:
        d = model_dict(j)
        d["employe_nom"] = emp_nom
        d["employe_role"] = emp_role
        if d.get("anciennes_valeurs"):
            try:
                d["anciennes_valeurs"] = json.loads(d["anciennes_valeurs"])
            except Exception:
                pass
        if d.get("nouvelles_valeurs"):
            try:
                d["nouvelles_valeurs"] = json.loads(d["nouvelles_valeurs"])
            except Exception:
                pass
        items.append(d)

    return {"total": total, "page": page, "limite": limite, "items": items}


def calculer_dashboard(
    session: Session,
    magasin_id: int,
    employe_id: int,
    role: str,
    cache: CacheManager | None = None,
) -> dict[str, Any]:
    if cache is not None:
        ver = cache.get_store_version(magasin_id)
        emp_scope = "all" if role in ("patron", "gerant") else f"emp{employe_id}"
        cache_key = f"vg:dashboard:{magasin_id}:v{ver}:{role}:{emp_scope}"
        cached = cache.get_json(cache_key)
        if isinstance(cached, dict):
            return cached
    else:
        cache_key = ""

    now = datetime.now(timezone.utc)
    today_str = now.strftime("%Y-%m-%d")
    week_ago_str = (now - timedelta(days=7)).strftime("%Y-%m-%d")
    month_prefix = now.strftime("%Y-%m")

    vente_filters: list[Any] = [Vente.magasin_id == magasin_id]
    if role not in ("patron", "gerant"):
        vente_filters.append(Vente.employe_id == employe_id)

    ventes_rows = session.exec(
        select(Vente, User.nom)
        .join(Employe, Employe.id == Vente.employe_id)
        .join(User, User.id == Employe.user_id)
        .where(*vente_filters)
        .order_by(Vente.date.desc(), Vente.id.desc())  # type: ignore[union-attr]
    ).all()

    ca_jour = 0
    ca_semaine = 0
    ca_mois = 0
    ventes_recentes: list[dict[str, Any]] = []
    for idx, (vr, emp_nom) in enumerate(ventes_rows):
        if idx < 8:
            ventes_recentes.append({**model_dict(vr), "employe_nom": emp_nom})
        if vr.statut != "validee":
            continue
        d_str = str(vr.date)[:10]
        tot = int(vr.total)
        if d_str == today_str:
            ca_jour += tot
        if d_str >= week_ago_str:
            ca_semaine += tot
        if d_str.startswith(month_prefix):
            ca_mois += tot

    stock_bas = session.exec(
        select(Article)
        .where(
            Article.magasin_id == magasin_id, Article.quantite <= Article.seuil_alerte
        )
        .order_by(Article.quantite.asc())  # type: ignore[union-attr]
    ).all()

    result: dict[str, Any] = {
        "ca_jour": ca_jour,
        "ca_semaine": ca_semaine,
        "ca_mois": ca_mois,
        "ventes_recentes": ventes_recentes,
        "articles_stock_bas": [
            {
                "id": a.id,
                "nom": a.nom,
                "reference": a.reference,
                "quantite": a.quantite,
                "seuil_alerte": a.seuil_alerte,
            }
            for a in stock_bas
        ],
    }

    if role in ("patron", "gerant"):
        marge_lignes = session.exec(
            select(
                func.coalesce(
                    func.sum(
                        (Ligne.prix_unitaire - Ligne.prix_achat_unitaire)
                        * Ligne.quantite
                    ),
                    0,
                )
            )
            .join(Vente, Vente.id == Ligne.vente_id)
            .where(Vente.magasin_id == magasin_id, Vente.statut == "validee")
        ).one()
        remises_tot = session.exec(
            select(func.coalesce(func.sum(Vente.remise), 0)).where(
                Vente.magasin_id == magasin_id, Vente.statut == "validee"
            )
        ).one()
        benefice_total = int(marge_lignes or 0) - int(remises_tot or 0)

        dep_mois = int(
            session.exec(
                select(func.coalesce(func.sum(Depense.montant), 0)).where(
                    Depense.magasin_id == magasin_id,
                    func.substr(Depense.date, 1, 7) == month_prefix,
                )
            ).one()
            or 0
        )

        top_rows = session.exec(
            select(
                Article.id,
                Article.nom,
                Article.reference,
                func.sum(Ligne.quantite).label("quantite_vendue"),
                func.sum(Ligne.quantite * Ligne.prix_unitaire).label("ca"),
            )
            .join(Vente, Vente.id == Ligne.vente_id)
            .join(Article, Article.id == Ligne.article_id)
            .where(Vente.magasin_id == magasin_id, Vente.statut == "validee")
            .group_by(Article.id, Article.nom, Article.reference)
            .order_by(func.sum(Ligne.quantite * Ligne.prix_unitaire).desc())
            .limit(5)
        ).all()

        emp_rows = session.exec(
            select(Employe, User)
            .join(User, User.id == Employe.user_id)
            .where(Employe.magasin_id == magasin_id)
        ).all()
        classement_employes: list[dict[str, Any]] = []
        for emp_obj, user_obj in emp_rows:
            v_stats = session.exec(
                select(
                    func.count(Vente.id), func.coalesce(func.sum(Vente.total), 0)
                ).where(Vente.employe_id == emp_obj.id, Vente.statut == "validee")
            ).one()
            classement_employes.append(
                {
                    "id": emp_obj.id,
                    "nom": user_obj.nom,
                    "role": user_obj.role,
                    "nb_ventes": int(v_stats[0] or 0),
                    "ca": int(v_stats[1] or 0),
                }
            )
        classement_employes.sort(key=lambda x: x["ca"], reverse=True)

        anom_rows = session.exec(
            select(Vente, User.nom)
            .join(Employe, Employe.id == Vente.employe_id)
            .join(User, User.id == Employe.user_id)
            .where(
                Vente.magasin_id == magasin_id,
                (
                    (Vente.statut == "annulee")
                    | (Vente.remise >= 10000)
                    | (
                        ((Vente.total + Vente.remise) > 0)
                        & (Vente.remise * 10 >= (Vente.total + Vente.remise))
                    )
                ),
            )
            .order_by(Vente.date.desc())  # type: ignore[union-attr]
            .limit(6)
        ).all()

        # Même expression dans SELECT / GROUP BY / ORDER BY, avec des littéraux SQL
        # (et non des paramètres liés) pour que PostgreSQL les reconnaisse comme identiques.
        jour = func.substr(Vente.date, literal_column("1"), literal_column("10"))
        serie_rows = session.exec(
            select(
                jour.label("jour"),
                func.sum(Vente.total).label("ca"),
                func.count(Vente.id).label("nb_ventes"),
            )
            .where(Vente.magasin_id == magasin_id, Vente.statut == "validee")
            .group_by(jour)
            .order_by(jour.desc())
            .limit(14)
        ).all()
        serie_rows = list(reversed(serie_rows))  # ordre chronologique pour le graphique

        marge_mois = session.exec(
            select(
                func.coalesce(
                    func.sum(
                        (Ligne.prix_unitaire - Ligne.prix_achat_unitaire)
                        * Ligne.quantite
                    ),
                    0,
                )
            )
            .join(Vente, Vente.id == Ligne.vente_id)
            .where(
                Vente.magasin_id == magasin_id,
                Vente.statut == "validee",
                func.substr(Vente.date, 1, 7) == month_prefix,
            )
        ).one()
        remises_mois = session.exec(
            select(func.coalesce(func.sum(Vente.remise), 0)).where(
                Vente.magasin_id == magasin_id,
                Vente.statut == "validee",
                func.substr(Vente.date, 1, 7) == month_prefix,
            )
        ).one()
        benefice_net_mois = int(marge_mois or 0) - int(remises_mois or 0) - dep_mois

        stock_val_row = session.exec(
            select(
                func.coalesce(func.sum(Article.quantite * Article.prix_achat), 0),
                func.coalesce(func.sum(Article.quantite * Article.prix_vente), 0),
            ).where(Article.magasin_id == magasin_id)
        ).one()

        paiement_rows = session.exec(
            select(
                Vente.mode_paiement,
                func.count(Vente.id),
                func.coalesce(func.sum(Vente.total), 0),
            )
            .where(Vente.magasin_id == magasin_id, Vente.statut == "validee")
            .group_by(Vente.mode_paiement)
            .order_by(func.coalesce(func.sum(Vente.total), 0).desc())
        ).all()

        result.update(
            {
                "benefice_total": benefice_total,
                "benefice_net_mois": benefice_net_mois,
                "depenses_mois": dep_mois,
                "valeur_stock_achat": int(stock_val_row[0] or 0),
                "valeur_stock_vente": int(stock_val_row[1] or 0),
                "repartition_paiements": [
                    {
                        "mode": str(r[0]),
                        "nb_ventes": int(r[1] or 0),
                        "total": int(r[2] or 0),
                    }
                    for r in paiement_rows
                ],
                "top_articles": [
                    {
                        "id": int(r[0]),
                        "nom": r[1],
                        "reference": r[2],
                        "quantite_vendue": int(r[3] or 0),
                        "ca": int(r[4] or 0),
                    }
                    for r in top_rows
                ],
                "classement_employes": classement_employes,
                "alertes_anomalies": [
                    {
                        "id": v.id,
                        "date": v.date,
                        "total": v.total,
                        "remise": v.remise,
                        "statut": v.statut,
                        "motif_annulation": v.motif_annulation,
                        "employe_nom": u_nom,
                    }
                    for v, u_nom in anom_rows
                ],
                "graphique_ventes": [
                    {"jour": r[0], "ca": int(r[1] or 0), "nb_ventes": int(r[2] or 0)}
                    for r in serie_rows
                ],
            }
        )

    if cache is not None and cache_key:
        cache.set_json(cache_key, result, ttl=60)
    return result


def exporter_rapport_csv(
    session: Session,
    magasin_id: int,
    type_rapport: str,
    debut: str | None = None,
    fin: str | None = None,
) -> tuple[str, str]:
    lines: list[list[Any]] = []
    if type_rapport == "ventes":
        lines.append(
            [
                "ID",
                "Date",
                "Vendeur",
                "Client",
                "Paiement",
                "Remise (FCFA)",
                "Total (FCFA)",
                "Statut",
                "Motif annulation",
            ]
        )
        stmt = (
            select(Vente, User.nom, Client.nom)
            .join(Employe, Employe.id == Vente.employe_id)
            .join(User, User.id == Employe.user_id)
            .outerjoin(Client, Client.id == Vente.client_id)
            .where(Vente.magasin_id == magasin_id)
        )
        if debut:
            stmt = stmt.where(func.substr(Vente.date, 1, 10) >= debut[:10])
        if fin:
            stmt = stmt.where(func.substr(Vente.date, 1, 10) <= fin[:10])
        stmt = stmt.order_by(Vente.date.desc())  # type: ignore[union-attr]
        for v, emp_nom, cl_nom in session.exec(stmt).all():
            lines.append(
                [
                    v.id,
                    v.date,
                    emp_nom,
                    cl_nom or "Comptoir",
                    v.mode_paiement,
                    v.remise,
                    v.total,
                    v.statut,
                    v.motif_annulation or "",
                ]
            )
        filename = "rapport-ventes.csv"
    elif type_rapport == "depenses":
        lines.append(
            ["ID", "Date", "Catégorie", "Libellé", "Montant (FCFA)", "Enregistré par"]
        )
        rows = session.exec(
            select(Depense, User.nom)
            .join(Employe, Employe.id == Depense.employe_id)
            .join(User, User.id == Employe.user_id)
            .where(Depense.magasin_id == magasin_id)
            .order_by(Depense.date.desc())  # type: ignore[union-attr]
        ).all()
        for d, emp_nom in rows:
            lines.append([d.id, d.date, d.categorie, d.libelle, d.montant, emp_nom])
        filename = "rapport-depenses.csv"
    elif type_rapport == "stock":
        lines.append(
            [
                "Référence",
                "Article",
                "Prix Achat (FCFA)",
                "Prix Vente (FCFA)",
                "Quantité",
                "Seuil Alerte",
            ]
        )
        rows = session.exec(
            select(Article).where(Article.magasin_id == magasin_id).order_by(Article.nom.asc())  # type: ignore[union-attr]
        ).all()
        for a in rows:
            lines.append(
                [
                    a.reference,
                    a.nom,
                    a.prix_achat,
                    a.prix_vente,
                    a.quantite,
                    a.seuil_alerte,
                ]
            )
        filename = "etat-stock.csv"
    elif type_rapport == "clients":
        lines.append(
            [
                "ID",
                "Nom",
                "Téléphone",
                "E-mail",
                "Adresse",
                "Nb achats validés",
                "Total dépensé (FCFA)",
            ]
        )
        clients = session.exec(
            select(Client).where(Client.magasin_id == magasin_id).order_by(Client.nom.asc())  # type: ignore[union-attr]
        ).all()
        stats_rows = session.exec(
            select(
                Vente.client_id,
                func.count(Vente.id),
                func.coalesce(func.sum(Vente.total), 0),
            )
            .where(Vente.magasin_id == magasin_id, Vente.statut == "validee", Vente.client_id.is_not(None))  # type: ignore[union-attr]
            .group_by(Vente.client_id)
        ).all()
        stats_map = {
            int(r[0]): (int(r[1] or 0), int(r[2] or 0))
            for r in stats_rows
            if r[0] is not None
        }
        for c in clients:
            nb_a, tot_d = stats_map.get(int(c.id or 0), (0, 0))
            lines.append([c.id, c.nom, c.telephone, c.email, c.adresse, nb_a, tot_d])
        filename = "fichier-clients.csv"
    else:
        lines.append(
            [
                "ID",
                "Date/Heure",
                "Employé",
                "Action",
                "Entité",
                "ID Entité",
                "Anciennes valeurs",
                "Nouvelles valeurs",
            ]
        )
        journal_data = lister_journal(
            session, magasin_id, debut=debut, fin=fin, page=1, limite=500
        )
        for item in journal_data["items"]:
            lines.append(
                [
                    item["id"],
                    item["date_heure"],
                    item.get("employe_nom") or "Système",
                    item["action"],
                    item["entite"],
                    item.get("entite_id") or "",
                    (
                        json.dumps(item.get("anciennes_valeurs"), ensure_ascii=False)
                        if item.get("anciennes_valeurs")
                        else ""
                    ),
                    (
                        json.dumps(item.get("nouvelles_valeurs"), ensure_ascii=False)
                        if item.get("nouvelles_valeurs")
                        else ""
                    ),
                ]
            )
        filename = "journal-audit.csv"

    csv_body = "\r\n".join(
        ";".join(escape_csv_cell(cell) for cell in row) for row in lines
    )
    return filename, "\ufeff" + csv_body
