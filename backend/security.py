"""Utilitaires de sécurité : hashage scrypt, JWT Access/Refresh (PyJWT) et assainissement CSV."""

from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import time
from typing import Any

import jwt

from backend.config import (
    JWT_ACCESS_EXPIRATION_SECONDS,
    JWT_ALGORITHM,
    JWT_REFRESH_EXPIRATION_SECONDS,
    JWT_SECRET,
)


def hash_password(password: str) -> str:
    """Hash un mot de passe avec scrypt et un sel aléatoire de 16 octets."""
    salt = secrets.token_bytes(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=16384,
        r=8,
        p=1,
        dklen=32,
    )
    return f"scrypt${base64.b64encode(salt).decode('ascii')}${base64.b64encode(derived).decode('ascii')}"


def verify_password(password: str, stored_hash: str) -> bool:
    """Vérifie un mot de passe en temps constant contre un hash scrypt."""
    try:
        scheme, salt_b64, hash_b64 = stored_hash.split("$", 2)
        if scheme != "scrypt":
            return False
        salt = base64.b64decode(salt_b64.encode("ascii"))
        expected = base64.b64decode(hash_b64.encode("ascii"))
        candidate = hashlib.scrypt(
            password.encode("utf-8"),
            salt=salt,
            n=16384,
            r=8,
            p=1,
            dklen=len(expected),
        )
        return hmac.compare_digest(candidate, expected)
    except Exception:
        return False


def create_access_token(
    payload: dict[str, Any],
    expires_in: int = JWT_ACCESS_EXPIRATION_SECONDS,
) -> str:
    """Génère un JWT Access Token signé HS256 avec jti unique."""
    now = int(time.time())
    exp = now + max(1, int(expires_in))
    claims = {
        **payload,
        "sub": str(payload["sub"]),
        "type": "access",
        "jti": secrets.token_hex(16),
        "iat": now,
        "exp": exp,
    }
    return jwt.encode(claims, JWT_SECRET, algorithm=JWT_ALGORITHM)


def create_refresh_token(
    payload: dict[str, Any],
    expires_in: int = JWT_REFRESH_EXPIRATION_SECONDS,
) -> tuple[str, str, int]:
    """Génère un JWT Refresh Token signé HS256 et retourne (token, jti, exp_timestamp)."""
    now = int(time.time())
    exp = now + max(1, int(expires_in))
    jti = secrets.token_hex(24)
    claims = {
        **payload,
        "sub": str(payload["sub"]),
        "type": "refresh",
        "jti": jti,
        "iat": now,
        "exp": exp,
    }
    token = jwt.encode(claims, JWT_SECRET, algorithm=JWT_ALGORITHM)
    return token, jti, exp


def create_jwt(payload: dict[str, Any], expires_in: int = JWT_ACCESS_EXPIRATION_SECONDS) -> str:
    """Alias rétrocompatible pour générer un access token."""
    return create_access_token(payload, expires_in=expires_in)


def decode_jwt(token: str, expected_type: str | None = "access") -> dict[str, Any] | None:
    """Valide la signature, l'expiration et le type d'un jeton JWT HS256."""
    try:
        claims = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        if expected_type and claims.get("type") != expected_type:
            return None
        return claims
    except jwt.PyJWTError:
        return None
    except Exception:
        return None


def generate_license_key(prefix: str = "ELTC") -> str:
    """Génère une clé d'activation lisible et difficile à deviner."""
    blocks = [secrets.token_hex(2).upper() for _ in range(3)]
    return f"{prefix}-{'-'.join(blocks)}"


def escape_csv_cell(value: Any) -> str:
    """Protège les cellules CSV contre l'injection de formules tableur."""
    raw = "" if value is None else str(value)
    if raw and raw[0] in ("=", "+", "-", "@", "\t", "\r"):
        raw = "'" + raw
    if any(ch in raw for ch in (",", ";", '"', "\n", "\r")):
        return '"' + raw.replace('"', '""') + '"'
    return raw
