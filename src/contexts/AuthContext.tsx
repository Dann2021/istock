import {
  api,
  getStoredRefreshToken,
  getStoredToken,
  refreshStoreAccessToken,
  setStoredRefreshToken,
  setStoredToken,
} from "@/src/lib/api";
import type { AuthUser, LicenceStatus, Magasin } from "@/src/lib/types";
import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";

interface AuthContextValue {
  user: AuthUser | null;
  magasin: Magasin | null;
  licence: LicenceStatus | null;
  loading: boolean;
  setSession: (payload: {
    token: string;
    refresh_token?: string;
    utilisateur: AuthUser;
    magasin: Magasin;
    licence: LicenceStatus;
  }) => void;
  refreshSession: () => Promise<void>;
  refreshLicence: () => Promise<void>;
  logout: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [magasin, setMagasin] = useState<Magasin | null>(null);
  const [licence, setLicence] = useState<LicenceStatus | null>(null);
  const [loading, setLoading] = useState<boolean>(
    Boolean(getStoredToken() || getStoredRefreshToken()),
  );

  const logout = useCallback(() => {
    const accessTok = getStoredToken();
    const refreshTok = getStoredRefreshToken();
    if (accessTok || refreshTok) {
      void api.deconnexion(refreshTok).catch(() => {
        // Ignorer les erreurs réseau lors de la révocation
      });
    }
    setStoredToken(null);
    setStoredRefreshToken(null);
    setUser(null);
    setMagasin(null);
    setLicence(null);
  }, []);

  const refreshSession = useCallback(async () => {
    let token = getStoredToken();
    if (!token && getStoredRefreshToken()) {
      token = await refreshStoreAccessToken();
    }
    if (!token) {
      setLoading(false);
      return;
    }
    try {
      const res = await api.moi();
      setUser(res.utilisateur);
      setMagasin(res.magasin);
      setLicence(res.licence);
    } catch {
      logout();
    } finally {
      setLoading(false);
    }
  }, [logout]);

  const refreshLicence = useCallback(async () => {
    if (!getStoredToken()) return;
    try {
      const status = await api.licenceStatut();
      setLicence(status);
    } catch {
      // Ignore silent polling errors
    }
  }, []);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  // Vérification périodique de la licence toutes les 60 secondes
  useEffect(() => {
    if (!user) return;
    const id = window.setInterval(() => {
      void refreshLicence();
    }, 60000);
    return () => window.clearInterval(id);
  }, [user, refreshLicence]);

  const setSession = useCallback(
    (payload: {
      token: string;
      refresh_token?: string;
      utilisateur: AuthUser;
      magasin: Magasin;
      licence: LicenceStatus;
    }) => {
      setStoredToken(payload.token);
      if (payload.refresh_token) {
        setStoredRefreshToken(payload.refresh_token);
      }
      setUser(payload.utilisateur);
      setMagasin(payload.magasin);
      setLicence(payload.licence);
      setLoading(false);
    },
    [],
  );

  return (
    <AuthContext.Provider
      value={{
        user,
        magasin,
        licence,
        loading,
        setSession,
        refreshSession,
        refreshLicence,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth doit être utilisé dans AuthProvider");
  return ctx;
}
