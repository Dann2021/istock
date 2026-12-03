"""Routes Super-Admin Éditeur : authentification, licences & gestion globale des magasins."""

from __future__ import annotations

import hmac
from typing import Any

from fastapi import APIRouter, Depends, Header, status
from sqlmodel import Session, select

from backend.cache import CacheManager
from backend.config import EDITOR_ADMIN_PASSCODE
from backend.deps import get_cache, get_current_editeur, get_session
from backend.editeur_services import (
    attribuer_licence_magasin_editeur,
    basculer_suspension_magasin_editeur,
    creer_magasin_editeur,
    detail_magasin_editeur,
    generer_licence_editeur,
    lister_magasins_editeur,
    modifier_magasin_editeur,
    prolonger_licence_editeur,
    reinitialiser_mdp_patron_editeur,
    revoquer_licence_editeur,
    supprimer_licence_editeur,
    supprimer_magasin_editeur,
)
from backend.models import (
    EditeurConfig,
    EditeurCreateMagasinRequest,
    EditeurInitRequest,
    EditeurLoginRequest,
    EditeurResetPasswordRequest,
    EditeurSuspensionRequest,
    EditeurUpdateMagasinRequest,
    GenererLicenceRequest,
    Licence,
    LogoutRequest,
    Magasin,
    ProlongerLicenceRequest,
    RefreshTokenRequest,
)
from backend.security import decode_jwt, hash_password, verify_password
from backend.services import (
    BusinessError,
    emettre_paire_tokens_editeur,
    model_dict,
    rafraichir_session_editeur,
    revoquer_tokens_deconnexion,
)
from backend.validators import ValidationError

router = APIRouter(prefix="/api/editeur", tags=["Console Éditeur"])


def _editor_is_configured(session: Session) -> tuple[bool, bool]:
    if EDITOR_ADMIN_PASSCODE:
        return True, True
    cfg = session.get(EditeurConfig, 1)
    return (cfg is not None), False


@router.get("/etat")
def editeur_etat(session: Session = Depends(get_session)) -> dict[str, bool]:
    configured, env_managed = _editor_is_configured(session)
    return {"configured": configured, "env_managed": env_managed}


@router.post("/initialiser", status_code=status.HTTP_201_CREATED)
def editeur_initialiser(
    payload: EditeurInitRequest,
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    configured, env_managed = _editor_is_configured(session)
    if env_managed or configured:
        raise BusinessError("Le code secret éditeur est déjà configuré.", status=409)
    if len(payload.passcode) < 8:
        raise ValidationError(
            "Le code secret éditeur doit contenir au moins 8 caractères.",
            {"passcode": "Minimum 8 caractères requis."},
        )
    session.add(EditeurConfig(id=1, passcode_hash=hash_password(payload.passcode)))
    session.commit()
    tokens = emettre_paire_tokens_editeur(session, cache)
    return {"configured": True, "role": "editeur", **tokens}


@router.post("/connexion")
def editeur_connexion(
    payload: EditeurLoginRequest,
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    if not payload.passcode:
        raise ValidationError("Code secret requis.")
    configured, env_managed = _editor_is_configured(session)
    if not configured:
        raise BusinessError("Panneau éditeur non initialisé.", status=400, code="EDITEUR_NON_CONFIGURE")
    if env_managed:
        valid = hmac.compare_digest(payload.passcode, EDITOR_ADMIN_PASSCODE)
    else:
        cfg = session.get(EditeurConfig, 1)
        valid = cfg is not None and verify_password(payload.passcode, cfg.passcode_hash)
    if not valid:
        raise BusinessError("Code secret éditeur invalide.", status=401)
    tokens = emettre_paire_tokens_editeur(session, cache)
    return {**tokens, "role": "editeur"}


@router.post("/refresh")
def editeur_refresh(
    payload: RefreshTokenRequest,
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    return rafraichir_session_editeur(session, cache, payload.refresh_token)


@router.post("/deconnexion")
def editeur_deconnexion(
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


@router.get("/licences", dependencies=[Depends(get_current_editeur)])
def editeur_lister_licences(
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    cached = cache.get_json("vg:editeur:licences")
    if isinstance(cached, dict) and isinstance(cached.get("licences"), list):
        return cached
    rows = session.exec(
        select(Licence, Magasin.nom, Magasin.devise)
        .outerjoin(Magasin, Magasin.id == Licence.magasin_id)
        .order_by(Licence.id.desc())  # type: ignore[union-attr]
    ).all()
    res = {
        "licences": [
            {**model_dict(l), "magasin_nom": mag_nom, "magasin_devise": mag_dev}
            for l, mag_nom, mag_dev in rows
        ]
    }
    cache.set_json("vg:editeur:licences", res, ttl=30)
    return res


@router.post("/licences", status_code=status.HTTP_201_CREATED, dependencies=[Depends(get_current_editeur)])
def editeur_generer_licence(
    payload: GenererLicenceRequest,
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    return {"licence": generer_licence_editeur(session, payload.model_dump(), cache=cache)}


@router.patch("/licences/{licence_id}/revoquer", dependencies=[Depends(get_current_editeur)])
def editeur_revoquer_licence(
    licence_id: int,
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    return {"licence": revoquer_licence_editeur(session, licence_id, cache=cache)}


@router.patch("/licences/{licence_id}/prolonger", dependencies=[Depends(get_current_editeur)])
def editeur_prolonger_licence(
    licence_id: int,
    payload: ProlongerLicenceRequest,
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    return {"licence": prolonger_licence_editeur(session, licence_id, int(payload.mois or 0), cache=cache)}


@router.delete("/licences/{licence_id}", dependencies=[Depends(get_current_editeur)])
def editeur_supprimer_licence(
    licence_id: int,
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, bool]:
    supprimer_licence_editeur(session, licence_id, cache=cache)
    return {"supprime": True}


@router.get("/magasins", dependencies=[Depends(get_current_editeur)])
def editeur_lister_magasins(
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    return lister_magasins_editeur(session, cache=cache)


@router.post("/magasins", status_code=status.HTTP_201_CREATED, dependencies=[Depends(get_current_editeur)])
def editeur_creer_magasin(
    payload: EditeurCreateMagasinRequest,
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    return creer_magasin_editeur(session, payload.model_dump(), cache=cache)


@router.get("/magasins/{magasin_id}", dependencies=[Depends(get_current_editeur)])
def editeur_detail_magasin(
    magasin_id: int,
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    return detail_magasin_editeur(session, magasin_id, cache=cache)


@router.patch("/magasins/{magasin_id}", dependencies=[Depends(get_current_editeur)])
def editeur_modifier_magasin(
    magasin_id: int,
    payload: EditeurUpdateMagasinRequest,
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    return modifier_magasin_editeur(session, magasin_id, payload.model_dump(), cache=cache)


@router.patch("/magasins/{magasin_id}/suspension", dependencies=[Depends(get_current_editeur)])
def editeur_suspendre_magasin(
    magasin_id: int,
    payload: EditeurSuspensionRequest,
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    return basculer_suspension_magasin_editeur(session, magasin_id, bool(payload.suspendu), cache=cache)


@router.patch("/magasins/{magasin_id}/patron-motdepasse", dependencies=[Depends(get_current_editeur)])
def editeur_reset_mdp_patron(
    magasin_id: int,
    payload: EditeurResetPasswordRequest,
    session: Session = Depends(get_session),
) -> dict[str, bool]:
    return reinitialiser_mdp_patron_editeur(session, magasin_id, payload.motdepasse)


@router.post("/magasins/{magasin_id}/licence", status_code=status.HTTP_201_CREATED, dependencies=[Depends(get_current_editeur)])
def editeur_attribuer_licence(
    magasin_id: int,
    payload: GenererLicenceRequest,
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    return attribuer_licence_magasin_editeur(session, magasin_id, payload.model_dump(), cache=cache)


@router.delete("/magasins/{magasin_id}", dependencies=[Depends(get_current_editeur)])
def editeur_supprimer_magasin(
    magasin_id: int,
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    return supprimer_magasin_editeur(session, magasin_id, cache=cache)
