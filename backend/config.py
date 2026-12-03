"""Configuration centrale du backend FastAPI / SQLModel / Redis."""

from __future__ import annotations

import os
import secrets
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = BASE_DIR / "data" / "electrostock.db"


def _is_malformed_sqlite_target(url: str) -> bool:
    if not url.startswith("sqlite:///") or url == "sqlite:///:memory:":
        return False
    raw_path = url[len("sqlite:///") :].split("?", 1)[0]
    db_path = Path(raw_path)
    if not db_path.is_absolute():
        db_path = BASE_DIR / db_path
    if not db_path.exists():
        return False
    try:
        import sqlite3

        conn = sqlite3.connect(str(db_path))
        try:
            row = conn.execute("PRAGMA quick_check;").fetchone()
            return not row or row[0] != "ok"
        finally:
            conn.close()
    except Exception:
        return True


def normalize_database_url(raw_url: str | None = None) -> str:
    url = (
        raw_url
        or os.environ.get("VALMONT_DATABASE_URL")
        or os.environ.get("DATABASE_URL")
        or f"sqlite:///{DEFAULT_DB_PATH}"
    ).strip()
    if url.startswith("postgres://"):
        return "postgresql+psycopg://" + url[len("postgres://") :]
    if url.startswith("postgresql://") and "+psycopg" not in url:
        return "postgresql+psycopg://" + url[len("postgresql://") :]
    if not raw_url and _is_malformed_sqlite_target(url):
        return f"sqlite:///{DEFAULT_DB_PATH}"
    return url


DATABASE_URL = normalize_database_url()
BACKEND_PORT = int(os.environ.get("BACKEND_PORT", "8015"))

# Redis (mise en cache & gestion des refresh tokens / révocation)
REDIS_URL = os.environ.get("REDIS_URL", "redis://127.0.0.1:6379/0").strip()
REDIS_ENABLED = os.environ.get("REDIS_ENABLED", "true").strip().lower() not in ("0", "false", "no")


def _load_or_create_jwt_secret() -> str:
    env_secret = os.environ.get("JWT_SECRET", "").strip()
    if env_secret:
        return env_secret
    secret_path = BASE_DIR / "data" / ".jwt_secret"
    try:
        if secret_path.exists():
            stored = secret_path.read_text(encoding="utf-8").strip()
            if len(stored) >= 32:
                return stored
        secret_path.parent.mkdir(parents=True, exist_ok=True)
        generated = secrets.token_hex(32)
        secret_path.write_text(generated, encoding="utf-8")
        try:
            os.chmod(secret_path, 0o600)
        except OSError:
            pass
        return generated
    except OSError:
        return secrets.token_hex(32)


# Clé JWT : lue depuis l'environnement ou persistée localement en dev.
JWT_SECRET = _load_or_create_jwt_secret()
JWT_ALGORITHM = "HS256"
JWT_ACCESS_EXPIRATION_SECONDS = int(
    os.environ.get("JWT_ACCESS_EXPIRATION_SECONDS", os.environ.get("JWT_EXPIRATION_SECONDS", "900"))
)
JWT_REFRESH_EXPIRATION_SECONDS = int(
    os.environ.get("JWT_REFRESH_EXPIRATION_SECONDS", str(7 * 24 * 3600))
)

# Passcode optionnel du panneau admin éditeur (prioritaire sur le hash initialisé en base).
EDITOR_ADMIN_PASSCODE = os.environ.get("EDITOR_ADMIN_PASSCODE", "").strip()

DEVISE_DEFAUT = "XAF"
LICENCE_ALERTE_JOURS = 7

ROLES_MAGASIN = ("patron", "gerant", "vendeur")
TYPES_LICENCE = ("vie", "limitee")
MODES_PAIEMENT = ("especes", "mobile_money", "carte", "virement")
STATUTS_VENTE = ("validee", "annulee")
TYPES_MOUVEMENT = ("entree", "sortie", "ajustement", "retour", "annulation")
ACTIONS_JOURNAL = ("creation", "modification", "annulation", "suppression", "connexion")
