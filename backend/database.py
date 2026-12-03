"""Couche base de données SQLModel / SQLAlchemy (SQLite en dev, PostgreSQL en prod)."""

from __future__ import annotations

from pathlib import Path
from typing import Iterator

from sqlalchemy import Engine, event, text
from sqlmodel import Session, SQLModel, create_engine

from backend.config import DATABASE_URL, normalize_database_url
from backend import models as _models  # noqa: F401 - enregistre toutes les tables SQLModel


def resolve_sqlite_path(database_url: str | None = None) -> str:
    url = normalize_database_url(database_url or DATABASE_URL)
    if url == ":memory:" or url == "sqlite:///:memory:":
        return ":memory:"
    if url.startswith("sqlite:///"):
        return url[len("sqlite:///") :]
    if url.startswith("sqlite://"):
        return url[len("sqlite://") :]
    return url


def create_db_engine(database_url: str | None = None) -> Engine:
    """Instancie un Engine SQLAlchemy/SQLModel configuré pour SQLite ou PostgreSQL."""
    url = normalize_database_url(database_url or DATABASE_URL)
    if url.startswith("sqlite"):
        sqlite_target = resolve_sqlite_path(url)
        if sqlite_target != ":memory:":
            Path(sqlite_target).parent.mkdir(parents=True, exist_ok=True)
        engine = create_engine(
            url,
            connect_args={"check_same_thread": False},
        )

        @event.listens_for(engine, "connect")
        def _set_sqlite_pragmas(dbapi_connection, _connection_record) -> None:
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys = ON;")
            if sqlite_target != ":memory:":
                cursor.execute("PRAGMA journal_mode = WAL;")
            cursor.close()

        return engine

    return create_engine(url, pool_pre_ping=True)


def _existing_columns(engine: Engine, table_name: str) -> set[str]:
    with engine.connect() as conn:
        if engine.dialect.name == "sqlite":
            rows = conn.execute(text(f"PRAGMA table_info({table_name})")).fetchall()
            return {str(r[1]) for r in rows}
        rows = conn.execute(
            text(
                "SELECT column_name FROM information_schema.columns WHERE table_name = :tname"
            ),
            {"tname": table_name},
        ).fetchall()
        return {str(r[0]) for r in rows}


def _apply_schema_migrations(engine: Engine) -> None:
    migrations: list[tuple[str, str, str]] = [
        ("magasin", "email", "TEXT NOT NULL DEFAULT ''"),
        ("magasin", "nif_rccm", "TEXT NOT NULL DEFAULT ''"),
        ("magasin", "pied_facture", "TEXT NOT NULL DEFAULT ''"),
        ("magasin", "taux_tva", "INTEGER NOT NULL DEFAULT 0"),
        ("client", "email", "TEXT NOT NULL DEFAULT ''"),
        ("client", "adresse", "TEXT NOT NULL DEFAULT ''"),
        ("vente", "montant_recu", "INTEGER"),
        ("vente", "monnaie_rendue", "INTEGER NOT NULL DEFAULT 0"),
        ("vente", "note", "TEXT NOT NULL DEFAULT ''"),
    ]
    col_cache: dict[str, set[str]] = {}
    with engine.begin() as conn:
        for table_name, col_name, ddl in migrations:
            if table_name not in col_cache:
                col_cache[table_name] = _existing_columns(engine, table_name)
            if col_name not in col_cache[table_name]:
                conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {ddl}"))
                col_cache[table_name].add(col_name)


def init_schema(engine: Engine) -> None:
    """Crée toutes les tables SQLModel + migrations douces + triggers immuables (SQLite)."""
    SQLModel.metadata.create_all(engine)
    _apply_schema_migrations(engine)
    if engine.dialect.name == "sqlite":
        with engine.begin() as conn:
            conn.execute(
                text(
                    """
                    CREATE TRIGGER IF NOT EXISTS trg_journal_no_update
                    BEFORE UPDATE ON journal
                    BEGIN
                        SELECT RAISE(ABORT, 'Le journal d''audit est immuable.');
                    END;
                    """
                )
            )
            conn.execute(
                text(
                    """
                    CREATE TRIGGER IF NOT EXISTS trg_journal_no_delete
                    BEFORE DELETE ON journal
                    BEGIN
                        SELECT RAISE(ABORT, 'Suppression interdite dans le journal d''audit.');
                    END;
                    """
                )
            )


def get_session_for_engine(engine: Engine) -> Iterator[Session]:
    with Session(engine) as session:
        yield session
