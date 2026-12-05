import { useAuth } from "@/src/contexts/AuthContext";
import { useTheme } from "@/src/contexts/ThemeContext";
import { api, ApiError } from "@/src/lib/api";
import type { UserRole } from "@/src/lib/types";
import { cn, formatRoleLabel } from "@/src/lib/utils";
import {
  AlertTriangle,
  BadgeCheck,
  FileSpreadsheet,
  History,
  KeyRound,
  LayoutDashboard,
  Lock,
  LogOut,
  Menu,
  Moon,
  Package,
  Receipt,
  Settings,
  ShoppingCart,
  Sun,
  Truck,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import React, { useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { BrandLogo } from "./BrandLogo";
import { PWAInstallButton } from "./PWAInstallButton";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog";
import { Input } from "./ui/input";

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  {
    to: "/",
    label: "Tableau de bord",
    icon: LayoutDashboard,
    roles: ["patron", "gerant", "vendeur"],
  },
  {
    to: "/ventes",
    label: "Caisse & Ventes",
    icon: ShoppingCart,
    roles: ["patron", "gerant", "vendeur"],
  },
  {
    to: "/articles",
    label: "Articles & Stock",
    icon: Package,
    roles: ["patron", "gerant", "vendeur"],
  },
  {
    to: "/achats",
    label: "Achats & Fournisseurs",
    icon: Truck,
    roles: ["patron", "gerant"],
  },
  {
    to: "/depenses",
    label: "Dépenses",
    icon: Receipt,
    roles: ["patron", "gerant"],
  },
  {
    to: "/clients",
    label: "Clients",
    icon: UserCheck,
    roles: ["patron", "gerant", "vendeur"],
  },
  {
    to: "/tracabilite",
    label: "Traçabilité & Audit",
    icon: History,
    roles: ["patron", "gerant"],
  },
  {
    to: "/rapports",
    label: "Rapports CSV",
    icon: FileSpreadsheet,
    roles: ["patron", "gerant"],
  },
  { to: "/equipe", label: "Équipe & Rôles", icon: Users, roles: ["patron"] },
  {
    to: "/parametres",
    label: "Magasin & Licence",
    icon: Settings,
    roles: ["patron"],
  },
];

export const AppLayout: React.FC = () => {
  const { user, magasin, licence, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pwModalOpen, setPwModalOpen] = useState(false);
  const [oldPw, setOldPw] = useState("");
  const [newPw, setNewPw] = useState("");
  const [savingPw, setSavingPw] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  if (!user || !magasin) return null;

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(user.role));
  const currentItem =
    visibleNav.find((item) =>
      item.to === "/"
        ? location.pathname === "/"
        : location.pathname.startsWith(item.to),
    ) ?? visibleNav[0];

  const handleLogout = () => {
    logout();
    navigate("/connexion");
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPw(true);
    try {
      await api.changerMotDePasse({
        ancien_motdepasse: oldPw,
        nouveau_motdepasse: newPw,
      });
      toast.success("Votre mot de passe a été modifié.");
      setPwModalOpen(false);
      setOldPw("");
      setNewPw("");
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : "Impossible de modifier le mot de passe.",
      );
    } finally {
      setSavingPw(false);
    }
  };

  return (
    <div className="min-h-screen flex bg-[var(--bg-canvas)] text-[var(--text-main)]">
      {/* Sidebar Desktop */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 border-r border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 no-print">
        <div className="flex h-16 items-center px-5 border-b border-slate-200 dark:border-slate-800">
          <BrandLogo storeName={magasin.nom} />
        </div>
        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {visibleNav.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap",
                    isActive
                      ? "bg-[#4f6bff]/12 text-[#4f6bff] dark:bg-[#4f6bff]/20 dark:text-[#8ea1ff]"
                      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-slate-100",
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
        <div className="border-t border-slate-200 p-4 dark:border-slate-800">
          <div className="flex flex-col gap-0.5 min-w-0">
            <div className="flex items-center gap-2.5 min-w-0 justify-between ">
              <span className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                {user.nom}
              </span>
              <Badge className="bg-blue-50 text-blue-700 dark:bg-blue-950 dark:text-blue-300">
                <BadgeCheck data-icon="inline-start" />
                Vérifié
              </Badge>
            </div>

            <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {formatRoleLabel(user.role)} · {magasin.devise}
            </span>
          </div>
          <div className="mt-3 flex flex-col gap-1.5">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setPwModalOpen(true)}
              className="w-full justify-start"
            >
              <KeyRound className="h-3.5 w-3.5" />
              Mon mot de passe
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={handleLogout}
              className="w-full justify-start text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/30"
            >
              <LogOut className="h-3.5 w-3.5" />
              Déconnexion
            </Button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden no-print">
          <div
            className="fixed inset-0 bg-slate-950/60"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="fixed inset-y-0 left-0 w-72 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col">
            <div className="flex h-16 items-center justify-between px-4 border-b border-slate-200 dark:border-slate-800">
              <BrandLogo storeName={magasin.nom} />
              <button
                type="button"
                aria-label="Fermer le menu"
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
              {visibleNav.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    end={item.to === "/"}
                    onClick={() => setMobileOpen(false)}
                    className={({ isActive }) =>
                      cn(
                        "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap",
                        isActive
                          ? "bg-[#4f6bff]/12 text-[#4f6bff] dark:bg-[#4f6bff]/20 dark:text-[#8ea1ff]"
                          : "text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800",
                      )
                    }
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
            <div className="border-t border-slate-200 p-4 dark:border-slate-800 space-y-1.5">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setMobileOpen(false);
                  setPwModalOpen(true);
                }}
                className="w-full justify-start"
              >
                <KeyRound className="h-3.5 w-3.5" />
                Mon mot de passe
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={handleLogout}
                className="w-full justify-start text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-900/30"
              >
                <LogOut className="h-3.5 w-3.5" />
                Déconnexion
              </Button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0 lg:pl-64">
        <header className="sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 sm:px-6 backdrop-blur-sm dark:border-slate-800 dark:bg-slate-900/95 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Ouvrir le menu"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-500 dark:text-slate-400 hidden sm:inline truncate">
                {magasin.nom}
              </span>
              <span className="text-slate-400 hidden sm:inline">/</span>
              <h1 className="font-display font-semibold text-slate-900 dark:text-slate-100 truncate">
                {currentItem?.label ?? "Espace de travail"}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            <PWAInstallButton compact />
            <Button
              variant="outline"
              size="icon"
              onClick={toggleTheme}
              title={
                theme === "dark"
                  ? "Passer au thème clair"
                  : "Passer au thème sombre"
              }
              aria-label={
                theme === "dark"
                  ? "Passer au thème clair"
                  : "Passer au thème sombre"
              }
            >
              {theme === "dark" ? (
                <Sun className="h-4 w-4" />
              ) : (
                <Moon className="h-4 w-4" />
              )}
            </Button>
            {user.role !== "vendeur" && (
              <Button
                size="sm"
                onClick={() => navigate("/ventes")}
                className="hidden sm:inline-flex"
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                Nouvelle vente
              </Button>
            )}
          </div>
        </header>

        {/* Bandeau d'alerte ou lecture seule de la licence */}
        {licence && (licence.alerte_expiration || licence.lecture_seule) && (
          <div
            role="status"
            className={cn(
              "border-b px-4 sm:px-6 py-2.5 text-sm flex flex-wrap items-center justify-between gap-3 no-print",
              licence.lecture_seule
                ? "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                : "border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300",
            )}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              {licence.lecture_seule ? (
                <Lock className="h-4 w-4 shrink-0" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0" />
              )}
              <span className="font-medium">{licence.message}</span>
            </div>
            {user.role === "patron" && (
              <Button
                size="sm"
                variant={licence.lecture_seule ? "destructive" : "outline"}
                onClick={() => navigate("/parametres")}
              >
                Saisir une nouvelle clé
              </Button>
            )}
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>

      <Dialog open={pwModalOpen} onOpenChange={setPwModalOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Modifier mon mot de passe</DialogTitle>
            <DialogDescription>
              Compte connecté : {user.email}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleChangePassword} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Mot de passe actuel</label>
              <Input
                type="password"
                required
                value={oldPw}
                onChange={(e) => setOldPw(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">
                Nouveau mot de passe (min. 6 caractères)
              </label>
              <Input
                type="password"
                required
                minLength={6}
                value={newPw}
                onChange={(e) => setNewPw(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPwModalOpen(false)}
              >
                Annuler
              </Button>
              <Button type="submit" disabled={savingPw || newPw.length < 6}>
                {savingPw ? "Mise à jour…" : "Enregistrer"}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
