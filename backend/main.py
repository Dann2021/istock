"""Application FastAPI REST API (/api/*) — Valmont Gestion (SQLModel + JWT/Refresh + Redis)."""

from __future__ import annotations

import os
from contextlib import asynccontextmanager
from typing import Any
from urllib.parse import urlparse

import uvicorn
from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from sqlalchemy.exc import IntegrityError
from sqlmodel import Session
from starlette.exceptions import HTTPException as StarletteHTTPException

from backend.cache import CacheManager
from backend.config import (
    BACKEND_PORT,
    DATABASE_URL,
    DEVISE_DEFAUT,
    REDIS_ENABLED,
    REDIS_URL,
)
from backend.database import create_db_engine, init_schema
from backend.models import SanteResponse
from backend.routers import auth, commerce, editeur, magasin

# from backend.seed import migrate_demo_store_to_gabon, seed_demo_data
from backend.services import BusinessError
from backend.validators import ValidationError


def _resolve_allowed_origin(request: Request) -> str | None:
    origin = request.headers.get("origin")
    if not origin:
        return None
    parsed = urlparse(origin)
    origin_host = (parsed.hostname or "").lower()
    if not origin_host:
        return None
    if origin_host in ("localhost", "127.0.0.1"):
        return origin

    allowed_hosts: set[str] = set()
    for raw_header in (
        request.headers.get("x-forwarded-host") or "",
        request.headers.get("host") or "",
    ):
        for part in raw_header.split(","):
            host = part.strip().split(":")[0].lower()
            if host:
                allowed_hosts.add(host)

    app_url = os.environ.get("APP_URL", "").strip()
    if app_url:
        app_host = (urlparse(app_url).hostname or "").lower()
        if app_host:
            allowed_hosts.add(app_host)

    if origin_host in allowed_hosts:
        return origin
    return None


def create_app(
    database_url: str | None = None,
    redis_url: str | None = None,
    redis_enabled: bool | None = None,
    seed: bool = True,
) -> FastAPI:
    """Construit et initialise l'application FastAPI avec SQLModel + Redis."""
    resolved_db_url = database_url or DATABASE_URL
    resolved_redis_url = redis_url if redis_url is not None else REDIS_URL
    resolved_redis_enabled = REDIS_ENABLED if redis_enabled is None else redis_enabled

    engine = create_db_engine(resolved_db_url)
    init_schema(engine)
    """if seed:
        with Session(engine) as session:
            seed_demo_data(session)
            migrate_demo_store_to_gabon(session)"""

    cache = CacheManager(redis_url=resolved_redis_url, enabled=resolved_redis_enabled)

    @asynccontextmanager
    async def lifespan(app_instance: FastAPI):
        app_instance.state.cache.ping()
        yield
        app_instance.state.cache.close()
        app_instance.state.engine.dispose()

    application = FastAPI(
        title="Valmont Gestion API",
        description="API SaaS multi-secteur pour commerces (FastAPI, SQLModel, JWT + Refresh Token, Redis Cache)",
        version="2.0.0",
        docs_url="/api/docs",
        redoc_url="/api/redoc",
        openapi_url="/api/openapi.json",
        lifespan=lifespan,
    )
    application.state.engine = engine
    application.state.cache = cache

    # Middleware CORS dynamique & protection d'origine pour requêtes mutantes
    @application.middleware("http")
    async def security_cors_middleware(request: Request, call_next: Any):
        cors_origin = _resolve_allowed_origin(request)
        if request.method == "OPTIONS":
            headers = {}
            if cors_origin:
                headers = {
                    "Access-Control-Allow-Origin": cors_origin,
                    "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
                    "Access-Control-Allow-Headers": "Content-Type, Authorization",
                    "Vary": "Origin",
                }
            return JSONResponse(status_code=204, content=None, headers=headers)

        origin = request.headers.get("origin")
        if (
            request.method in ("POST", "PUT", "PATCH", "DELETE")
            and origin
            and not cors_origin
        ):
            return JSONResponse(
                status_code=403, content={"erreur": "Origine HTTP non autorisée."}
            )

        response = await call_next(request)
        if cors_origin:
            response.headers["Access-Control-Allow-Origin"] = cors_origin
            response.headers["Vary"] = "Origin"
        if request.url.path.startswith("/api/"):
            response.headers.setdefault("Cache-Control", "no-store")
        return response

    # Gestionnaires d'erreurs uniformes en français
    @application.exception_handler(ValidationError)
    async def validation_err_handler(_req: Request, exc: ValidationError):
        return JSONResponse(
            status_code=400, content={"erreur": exc.message, "erreurs": exc.erreurs}
        )

    @application.exception_handler(BusinessError)
    async def business_err_handler(_req: Request, exc: BusinessError):
        payload: dict[str, Any] = {"erreur": exc.message}
        if exc.code:
            payload["code"] = exc.code
        return JSONResponse(status_code=exc.status, content=payload)

    @application.exception_handler(RequestValidationError)
    async def pydantic_err_handler(_req: Request, exc: RequestValidationError):
        erreurs: dict[str, str] = {}
        first_msg = "Données invalides."
        for err in exc.errors():
            loc = ".".join(str(x) for x in err.get("loc", []) if x != "body") or "champ"
            msg = str(err.get("msg") or "Valeur invalide.")
            erreurs[loc] = msg
            if first_msg == "Données invalides.":
                first_msg = msg
        return JSONResponse(
            status_code=400, content={"erreur": first_msg, "erreurs": erreurs}
        )

    @application.exception_handler(IntegrityError)
    async def integrity_err_handler(_req: Request, exc: IntegrityError):
        return JSONResponse(
            status_code=409,
            content={"erreur": f"Contrainte d'intégrité violée : {exc.orig}"},
        )

    @application.exception_handler(StarletteHTTPException)
    async def http_err_handler(_req: Request, exc: StarletteHTTPException):
        if exc.status_code in (404, 405):
            return JSONResponse(
                status_code=404, content={"erreur": "Route API introuvable."}
            )
        return JSONResponse(
            status_code=exc.status_code, content={"erreur": str(exc.detail)}
        )

    @application.get("/api/sante", response_model=SanteResponse, tags=["Santé"])
    def sante(request: Request) -> SanteResponse:
        cache_mgr: CacheManager = request.app.state.cache
        return SanteResponse(
            statut="ok",
            service="valmont-fastapi",
            framework="fastapi",
            orm="sqlmodel",
            devise_defaut=DEVISE_DEFAUT,
            redis=cache_mgr.status_label(),
        )

    application.include_router(auth.router)
    application.include_router(editeur.router)
    application.include_router(magasin.router)
    application.include_router(commerce.router)
    return application


app = create_app()

if __name__ == "__main__":
    uvicorn.run("backend.main:app", host="0.0.0.0", port=BACKEND_PORT, log_level="info")
