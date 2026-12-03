"""Routes d'authentification magasin, onboarding, JWT Access + Refresh Token & déconnexion."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, Depends, Header, status
from sqlmodel import Session, select

from backend.cache import CacheManager
from backend.deps import AuthContext, get_cache, get_current_auth, get_session
from backend.models import (
    ChangePasswordRequest,
    ConnexionRequest,
    Employe,
    LogoutRequest,
    Magasin,
    OnboardingRequest,
    RefreshTokenRequest,
    User,
    VerifierCleRequest,
)
from backend.security import decode_jwt, verify_password
from backend.services import (
    BusinessError,
    changer_mot_de_passe,
    emettre_paire_tokens_magasin,
    enregistrer_journal,
    evaluer_licence,
    model_dict,
    onboarding_avec_licence,
    rafraichir_session_magasin,
    revoquer_tokens_deconnexion,
    verifier_cle_disponible,
)
from backend.validators import ValidationError

router = APIRouter(prefix="/api/auth", tags=["Authentification"])


@router.post("/verifier-cle")
def verifier_cle(
    payload: VerifierCleRequest,
    session: Session = Depends(get_session),
) -> dict[str, Any]:
    lic = verifier_cle_disponible(session, payload.cle)
    return {
        "valide": True,
        "type": lic.type,
        "duree_mois": lic.duree_mois,
        "cle": lic.cle,
    }


@router.post("/onboarding", status_code=status.HTTP_201_CREATED)
def onboarding(
    payload: OnboardingRequest,
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    res = onboarding_avec_licence(session, payload.model_dump(), cache=cache)
    tokens = emettre_paire_tokens_magasin(
        session,
        cache,
        user_id=res["user_id"],
        employe_id=res["employe_id"],
        magasin_id=res["magasin_id"],
        role=res["role"],
    )
    mag = session.get(Magasin, res["magasin_id"])
    lic = evaluer_licence(session, res["magasin_id"], cache=cache)
    return {
        **tokens,
        "utilisateur": res,
        "magasin": model_dict(mag) if mag else {},
        "licence": lic,
    }


@router.post("/connexion")
def connexion(
    payload: ConnexionRequest,
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    email = payload.email.strip().lower()
    password = payload.motdepasse
    if not email or not password:
        raise ValidationError("E-mail et mot de passe requis.")

    pair = session.exec(
        select(User, Employe)
        .join(Employe, Employe.user_id == User.id)
        .where(User.email == email)
    ).first()
    if pair is None or not verify_password(password, pair[0].motdepasse):
        raise BusinessError("Identifiants incorrects.", status=401)
    user, emp = pair
    if not user.actif:
        raise BusinessError("Ce compte employé est désactivé.", status=403)

    magasin_id = int(emp.magasin_id)
    employe_id = int(emp.id or 0)
    enregistrer_journal(
        session,
        magasin_id=magasin_id,
        employe_id=employe_id,
        action="connexion",
        entite="utilisateur",
        entite_id=user.id,
        nouvelles_valeurs={"email": email, "role": user.role},
    )
    session.commit()

    tokens = emettre_paire_tokens_magasin(
        session,
        cache,
        user_id=int(user.id or 0),
        employe_id=employe_id,
        magasin_id=magasin_id,
        role=user.role,
    )
    mag = session.get(Magasin, magasin_id)
    lic = evaluer_licence(session, magasin_id, cache=cache)
    return {
        **tokens,
        "utilisateur": {
            "user_id": int(user.id or 0),
            "employe_id": employe_id,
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


@router.post("/refresh")
def refresh_token_endpoint(
    payload: RefreshTokenRequest,
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    return rafraichir_session_magasin(session, cache, payload.refresh_token)


@router.post("/deconnexion")
def deconnexion(
    payload: LogoutRequest | None = None,
    authorization: str | None = Header(default=None),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, bool]:
    access_claims = None
    if authorization and authorization.startswith("Bearer "):
        access_claims = decode_jwt(authorization[7:].strip(), expected_type="access")
    revoquer_tokens_deconnexion(
        session,
        cache,
        access_claims=access_claims,
        refresh_token=payload.refresh_token if payload else None,
    )
    return {"deconnecte": True}


@router.get("/moi")
def moi(
    auth: AuthContext = Depends(get_current_auth),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    mag = session.get(Magasin, auth.magasin_id)
    lic = evaluer_licence(session, auth.magasin_id, cache=cache)
    return {
        "utilisateur": {
            "user_id": auth.user_id,
            "employe_id": auth.employe_id,
            "magasin_id": auth.magasin_id,
            "nom": auth.nom,
            "email": auth.email,
            "role": auth.role,
            "poste": auth.poste,
            "actif": auth.actif,
        },
        "magasin": model_dict(mag) if mag else {},
        "licence": lic,
    }


@router.post("/changer-mot-de-passe")
def changer_mdp_endpoint(
    payload: ChangePasswordRequest,
    auth: AuthContext = Depends(get_current_auth),
    session: Session = Depends(get_session),
) -> dict[str, bool]:
    changer_mot_de_passe(
        session,
        magasin_id=auth.magasin_id,
        employe_id=auth.employe_id,
        user_id=auth.user_id,
        ancien_mdp=payload.ancien_motdepasse,
        nouveau_mdp=payload.nouveau_motdepasse,
    )
    return {"modifie": True}
