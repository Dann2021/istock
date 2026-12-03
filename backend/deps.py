"""Dépendances FastAPI : Session SQLModel, Cache Redis, authentification JWT et contrôle d'accès."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Callable, Iterator

from fastapi import Depends, Header, Request
from sqlmodel import Session, select

from backend.cache import CacheManager
from backend.models import Employe, User
from backend.security import decode_jwt
from backend.services import BusinessError, evaluer_licence


@dataclass
class AuthContext:
    user_id: int
    employe_id: int
    magasin_id: int
    role: str
    nom: str
    email: str
    poste: str
    actif: int
    jti: str
    exp: int
    claims: dict[str, Any]


def get_session(request: Request) -> Iterator[Session]:
    engine = request.app.state.engine
    with Session(engine) as session:
        yield session


def get_cache(request: Request) -> CacheManager:
    return request.app.state.cache


def _extract_bearer_token(authorization: str | None) -> str | None:
    if not authorization or not authorization.startswith("Bearer "):
        return None
    token = authorization[7:].strip()
    return token or None


def get_current_auth(
    authorization: str | None = Header(default=None),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> AuthContext:
    token = _extract_bearer_token(authorization)
    if not token:
        raise BusinessError("Authentification requise.", status=401, code="NON_AUTHENTIFIE")

    claims = decode_jwt(token, expected_type="access")
    if not claims or claims.get("scope") != "magasin":
        raise BusinessError("Jeton invalide ou expiré.", status=401, code="TOKEN_INVALIDE")

    jti = str(claims.get("jti") or "")
    if jti and cache.is_access_blacklisted(jti):
        raise BusinessError("Session révoquée. Veuillez vous reconnecter.", status=401, code="TOKEN_REVOQUE")

    user_id = int(claims["sub"])
    magasin_id = int(claims["magasin_id"])
    pair = session.exec(
        select(User, Employe)
        .join(Employe, Employe.user_id == User.id)
        .where(User.id == user_id, Employe.magasin_id == magasin_id)
    ).first()
    if pair is None:
        raise BusinessError("Compte désactivé ou introuvable.", status=401, code="COMPTE_INACTIF")
    user, emp = pair
    if not user.actif:
        raise BusinessError("Compte désactivé ou introuvable.", status=401, code="COMPTE_INACTIF")

    return AuthContext(
        user_id=int(user.id or 0),
        employe_id=int(emp.id or 0),
        magasin_id=magasin_id,
        role=user.role,
        nom=user.nom,
        email=user.email,
        poste=emp.poste,
        actif=int(user.actif),
        jti=jti,
        exp=int(claims.get("exp") or 0),
        claims=claims,
    )


def require_roles(*allowed: str) -> Callable[[AuthContext], AuthContext]:
    def _checker(auth: AuthContext = Depends(get_current_auth)) -> AuthContext:
        if auth.role not in allowed:
            raise BusinessError(
                "Action non autorisée pour votre rôle.",
                status=403,
                code="ROLE_INTERDIT",
            )
        return auth

    return _checker


def require_active_license(
    auth: AuthContext = Depends(get_current_auth),
    session: Session = Depends(get_session),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    lic = evaluer_licence(session, auth.magasin_id, cache=cache)
    if lic["lecture_seule"]:
        raise BusinessError(lic["message"], status=403, code="LICENCE_EXPIREE")
    return lic


def get_current_editeur(
    authorization: str | None = Header(default=None),
    cache: CacheManager = Depends(get_cache),
) -> dict[str, Any]:
    token = _extract_bearer_token(authorization)
    if not token:
        raise BusinessError("Authentification éditeur requise.", status=401)
    claims = decode_jwt(token, expected_type="access")
    if not claims or claims.get("scope") != "editeur" or claims.get("role") != "editeur":
        raise BusinessError("Accès réservé à l'éditeur.", status=403)
    jti = str(claims.get("jti") or "")
    if jti and cache.is_access_blacklisted(jti):
        raise BusinessError("Session éditeur révoquée.", status=401)
    return claims
