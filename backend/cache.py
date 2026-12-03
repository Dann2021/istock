"""Gestionnaire de cache Redis avec repli automatique en mémoire locale si Redis est indisponible."""

from __future__ import annotations

import hashlib
import json
import threading
import time
from typing import Any

import redis

from backend.config import REDIS_ENABLED, REDIS_URL


class CacheManager:
    """Abstraction cache Redis + fallback TTL thread-safe pour garantir la disponibilité."""

    def __init__(self, redis_url: str = REDIS_URL, enabled: bool = REDIS_ENABLED):
        self.redis_url = redis_url
        self.enabled = enabled
        self._lock = threading.RLock()
        self._mem: dict[str, tuple[float | None, str]] = {}
        self._versions: dict[int, int] = {}
        self._client: redis.Redis | None = None
        self._redis_connected = False
        if self.enabled and self.redis_url:
            self._connect()

    def _connect(self) -> None:
        try:
            client = redis.Redis.from_url(
                self.redis_url,
                decode_responses=True,
                socket_connect_timeout=1.0,
                socket_timeout=1.0,
            )
            if client.ping():
                self._client = client
                self._redis_connected = True
                return
        except Exception:
            pass
        self._client = None
        self._redis_connected = False

    def ping(self) -> bool:
        if not self.enabled or not self.redis_url:
            self._redis_connected = False
            return False
        if self._client is None:
            self._connect()
        if self._client is None:
            return False
        try:
            ok = bool(self._client.ping())
            self._redis_connected = ok
            return ok
        except Exception:
            self._redis_connected = False
            return False

    def status_label(self) -> str:
        if not self.enabled:
            return "disabled"
        return "connected" if self.ping() else "fallback"

    def close(self) -> None:
        if self._client is not None:
            try:
                self._client.close()
            except Exception:
                pass
            self._client = None

    # ------------------------------------------------------------------
    # Primitives clé/valeur JSON
    # ------------------------------------------------------------------

    def get_raw(self, key: str) -> str | None:
        if self._client is not None and self._redis_connected:
            try:
                return self._client.get(key)
            except Exception:
                self._redis_connected = False
        with self._lock:
            entry = self._mem.get(key)
            if entry is None:
                return None
            exp, raw = entry
            if exp is not None and exp < time.time():
                self._mem.pop(key, None)
                return None
            return raw

    def set_raw(self, key: str, value: str, ttl: int | None = 60) -> None:
        if self._client is not None and self._redis_connected:
            try:
                if ttl and ttl > 0:
                    self._client.setex(key, int(ttl), value)
                else:
                    self._client.set(key, value)
                return
            except Exception:
                self._redis_connected = False
        with self._lock:
            exp = (time.time() + ttl) if (ttl and ttl > 0) else None
            self._mem[key] = (exp, value)

    def delete(self, *keys: str) -> None:
        clean_keys = [k for k in keys if k]
        if not clean_keys:
            return
        if self._client is not None and self._redis_connected:
            try:
                self._client.delete(*clean_keys)
            except Exception:
                self._redis_connected = False
        with self._lock:
            for k in clean_keys:
                self._mem.pop(k, None)

    def get_json(self, key: str) -> Any | None:
        raw = self.get_raw(key)
        if raw is None:
            return None
        try:
            return json.loads(raw)
        except Exception:
            return None

    def set_json(self, key: str, value: Any, ttl: int = 60) -> None:
        payload = json.dumps(value, ensure_ascii=False, default=str)
        self.set_raw(key, payload, ttl=ttl)

    # ------------------------------------------------------------------
    # Versioning & invalidation de cache par magasin / éditeur
    # ------------------------------------------------------------------

    def get_store_version(self, magasin_id: int) -> int:
        v_key = f"vg:ver:magasin:{magasin_id}"
        if self._client is not None and self._redis_connected:
            try:
                val = self._client.get(v_key)
                if val is None:
                    self._client.set(v_key, "1")
                    return 1
                return int(val)
            except Exception:
                self._redis_connected = False
        with self._lock:
            return self._versions.setdefault(magasin_id, 1)

    def invalidate_store(self, magasin_id: int, include_licence: bool = False) -> int:
        v_key = f"vg:ver:magasin:{magasin_id}"
        if include_licence:
            self.delete(f"vg:licence:eval:{magasin_id}")
        self.delete(
            f"vg:magasin:{magasin_id}",
            f"vg:categories:{magasin_id}",
            "vg:editeur:magasins",
        )
        if self._client is not None and self._redis_connected:
            try:
                new_ver = int(self._client.incr(v_key))
                return new_ver
            except Exception:
                self._redis_connected = False
        with self._lock:
            new_ver = self._versions.get(magasin_id, 1) + 1
            self._versions[magasin_id] = new_ver
            return new_ver

    def invalidate_editeur(self) -> None:
        self.delete("vg:editeur:magasins", "vg:editeur:licences")

    @staticmethod
    def hash_params(params: dict[str, Any]) -> str:
        encoded = json.dumps(params, sort_keys=True, ensure_ascii=False).encode("utf-8")
        return hashlib.sha1(encoded).hexdigest()[:12]

    # ------------------------------------------------------------------
    # Gestion Redis des Refresh Tokens & liste noire Access JWT
    # ------------------------------------------------------------------

    def store_refresh_jti(self, jti: str, metadata: dict[str, Any], ttl: int) -> None:
        self.set_json(f"vg:rt:active:{jti}", metadata, ttl=max(1, ttl))

    def get_active_refresh_jti(self, jti: str) -> dict[str, Any] | None:
        val = self.get_json(f"vg:rt:active:{jti}")
        return val if isinstance(val, dict) else None

    def revoke_refresh_jti(self, jti: str, ttl: int, replaced_by: str | None = None) -> None:
        self.delete(f"vg:rt:active:{jti}")
        self.set_json(
            f"vg:rt:revoked:{jti}",
            {"revoked_at": int(time.time()), "replaced_by": replaced_by},
            ttl=max(60, ttl),
        )

    def is_refresh_revoked(self, jti: str) -> bool:
        return self.get_raw(f"vg:rt:revoked:{jti}") is not None

    def blacklist_access_jti(self, jti: str, ttl: int) -> None:
        if ttl <= 0:
            return
        self.set_raw(f"vg:jwt:blacklist:{jti}", "1", ttl=ttl)

    def is_access_blacklisted(self, jti: str) -> bool:
        return self.get_raw(f"vg:jwt:blacklist:{jti}") is not None
