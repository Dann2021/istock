import { BrandLogo } from "@/src/components/BrandLogo";
import { EditorCreateStoreDialog } from "@/src/components/EditorCreateStoreDialog";
import { EditorDeleteStoreDialog } from "@/src/components/EditorDeleteStoreDialog";
import { EditorStoreDetailDialog } from "@/src/components/EditorStoreDetailDialog";
import { Button } from "@/src/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/src/components/ui/card";
import { Input } from "@/src/components/ui/input";
import { NativeSelect } from "@/src/components/ui/select";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/src/components/ui/tabs";
import {
  api,
  ApiError,
  getStoredEditorRefreshToken,
  getStoredEditorToken,
  refreshEditorAccessToken,
  setStoredEditorRefreshToken,
  setStoredEditorToken,
} from "@/src/lib/api";
import type {
  EditorMagasinSummary,
  EditorPlatformResume,
  LicenceRecord,
} from "@/src/lib/types";
import { formatDate, formatFCFA } from "@/src/lib/utils";
import {
  ArrowLeft,
  Ban,
  CalendarPlus,
  Copy,
  KeyRound,
  PauseCircle,
  PlayCircle,
  Plus,
  Search,
  Settings2,
  Shield,
  Store,
  Trash2,
} from "lucide-react";
import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

type StoreFilter = "tous" | "actifs" | "expires" | "suspendus";
type LicenceFilter = "toutes" | "disponibles" | "activees" | "revoquees";

export const EditorAdminPage: React.FC = () => {
  const [editorToken, setEditorToken] = useState<string | null>(() =>
    getStoredEditorToken(),
  );
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [envManaged, setEnvManaged] = useState(false);
  const [passcode, setPasscode] = useState("");
  const [authError, setAuthError] = useState<string | null>(null);

  const [resume, setResume] = useState<EditorPlatformResume | null>(null);
  const [magasins, setMagasins] = useState<EditorMagasinSummary[]>([]);
  const [licences, setLicences] = useState<LicenceRecord[]>([]);
  const [loading, setLoading] = useState(false);

  const [storeSearch, setStoreSearch] = useState("");
  const [storeFilter, setStoreFilter] = useState<StoreFilter>("tous");
  const [licenceFilter, setLicenceFilter] = useState<LicenceFilter>("toutes");

  const [createStoreOpen, setCreateStoreOpen] = useState(false);
  const [detailMagasinId, setDetailMagasinId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EditorMagasinSummary | null>(
    null,
  );

  const [newType, setNewType] = useState<"vie" | "limitee">("limitee");
  const [newDuree, setNewDuree] = useState(12);
  const [extendTarget, setExtendTarget] = useState<{
    id: number;
    mois: number;
  } | null>(null);

  const loadAll = useCallback(async () => {
    try {
      const etat = await api.editeurEtat();
      setConfigured(etat.configured);
      setEnvManaged(etat.env_managed);
    } catch {
      setConfigured(true);
      setEnvManaged(false);
    }

    let activeTok = editorToken;
    if (!activeTok && getStoredEditorRefreshToken()) {
      activeTok = await refreshEditorAccessToken();
      if (activeTok) {
        setEditorToken(activeTok);
      }
    }

    if (activeTok) {
      setLoading(true);
      try {
        const [magRes, licRes] = await Promise.all([
          api.editeurListMagasins(activeTok),
          api.editeurListLicences(activeTok),
        ]);
        const latestTok = getStoredEditorToken();
        if (latestTok && latestTok !== activeTok) {
          setEditorToken(latestTok);
        }
        if (
          !Array.isArray(magRes?.magasins) ||
          !Array.isArray(licRes?.licences)
        ) {
          throw new Error("Réponse API éditeur invalide.");
        }
        setResume(magRes.resume ?? null);
        setMagasins(magRes.magasins);
        setLicences(licRes.licences);
      } catch {
        setStoredEditorToken(null);
        setStoredEditorRefreshToken(null);
        setEditorToken(null);
        setResume(null);
        setMagasins([]);
        setLicences([]);
      } finally {
        setLoading(false);
      }
    }
  }, [editorToken]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleAuth = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      if (configured === false) {
        const res = await api.editeurInitialiser(passcode);
        setStoredEditorToken(res.token);
        if (res.refresh_token) setStoredEditorRefreshToken(res.refresh_token);
        setEditorToken(res.token);
        setConfigured(true);
        toast.success("Code secret éditeur configuré.");
      } else {
        const res = await api.editeurConnexion(passcode);
        setStoredEditorToken(res.token);
        if (res.refresh_token) setStoredEditorRefreshToken(res.refresh_token);
        setEditorToken(res.token);
        toast.success("Connecté à la console admin principal.");
      }
      setPasscode("");
    } catch (err) {
      setAuthError(
        err instanceof ApiError ? err.message : "Authentification refusée.",
      );
    }
  };

  const filteredMagasins = useMemo(() => {
    const list = Array.isArray(magasins) ? magasins : [];
    const q = storeSearch.trim().toLowerCase();
    return list.filter((m) => {
      const lectureSeule = Boolean(m.licence_statut?.lecture_seule);
      if (storeFilter === "actifs" && (m.suspendu || lectureSeule))
        return false;
      if (storeFilter === "suspendus" && !m.suspendu) return false;
      if (storeFilter === "expires" && (m.suspendu || !lectureSeule))
        return false;
      if (!q) return true;
      return (
        (m.nom ?? "").toLowerCase().includes(q) ||
        (m.patron_nom ?? "").toLowerCase().includes(q) ||
        (m.patron_email ?? "").toLowerCase().includes(q) ||
        (m.telephone ?? "").toLowerCase().includes(q) ||
        (m.adresse ?? "").toLowerCase().includes(q)
      );
    });
  }, [magasins, storeSearch, storeFilter]);

  const filteredLicences = useMemo(() => {
    const list = Array.isArray(licences) ? licences : [];
    return list.filter((l) => {
      if (licenceFilter === "disponibles")
        return Boolean(l.active) && l.magasin_id === null;
      if (licenceFilter === "activees")
        return Boolean(l.active) && l.magasin_id !== null;
      if (licenceFilter === "revoquees") return !l.active;
      return true;
    });
  }, [licences, licenceFilter]);

  const handleQuickSuspend = async (mag: EditorMagasinSummary) => {
    if (!editorToken) return;
    try {
      await api.editeurBasculerSuspensionMagasin(
        editorToken,
        mag.id,
        !mag.suspendu,
      );
      toast.success(
        !mag.suspendu
          ? `Magasin "${mag.nom}" suspendu.`
          : `Magasin "${mag.nom}" réactivé.`,
      );
      await loadAll();
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Action impossible.");
    }
  };

  const handleGenerate = async () => {
    if (!editorToken) return;
    try {
      const res = await api.editeurGenererLicence(editorToken, {
        type: newType,
        duree_mois: newType === "limitee" ? newDuree : undefined,
      });
      toast.success(`Clé générée : ${res.licence.cle}`);
      await loadAll();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Erreur de génération.",
      );
    }
  };

  const handleRevoke = async (id: number) => {
    if (!editorToken) return;
    try {
      await api.editeurRevoquerLicence(editorToken, id);
      toast.success("Licence révoquée.");
      await loadAll();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Erreur lors de la révocation.",
      );
    }
  };

  const handleExtend = async (id: number, mois: number) => {
    if (!editorToken) return;
    try {
      await api.editeurProlongerLicence(editorToken, id, mois);
      toast.success(`Licence prolongée de ${mois} mois.`);
      setExtendTarget(null);
      await loadAll();
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : "Erreur lors de la prolongation.",
      );
    }
  };

  const handleDeleteLicence = async (id: number) => {
    if (!editorToken) return;
    try {
      await api.editeurSupprimerLicence(editorToken, id);
      toast.success("Clé supprimée du registre.");
      await loadAll();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Suppression impossible.",
      );
    }
  };

  const copyKey = async (cle: string) => {
    try {
      await navigator.clipboard.writeText(cle);
      toast.success(`Clé copiée : ${cle}`);
    } catch {
      toast.info(cle);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-main)]">
      <header className="flex h-16 items-center justify-between px-6 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
        <div className="flex items-center gap-3">
          <BrandLogo />
          <span className="text-slate-400">/</span>
          <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
            Console Admin Principal
          </span>
        </div>
        <div className="flex items-center gap-3">
          {editorToken && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void api
                  .editeurDeconnexion(
                    editorToken,
                    getStoredEditorRefreshToken(),
                  )
                  .catch(() => {});
                setStoredEditorToken(null);
                setStoredEditorRefreshToken(null);
                setEditorToken(null);
              }}
            >
              Verrouiller
            </Button>
          )}
          <Button variant="outline" size="sm" asChild>
            <Link to="/connexion">
              <ArrowLeft className="h-3.5 w-3.5" />
              Espace magasin
            </Link>
          </Button>
        </div>
      </header>

      <main className="flex-1 max-w-7xl w-full mx-auto p-6">
        {!editorToken ? (
          <Card className="max-w-md mx-auto mt-10">
            <CardHeader>
              <div className="flex items-center gap-2 text-[#4f6bff] text-xs font-medium">
                <Shield className="h-4 w-4" />
                Accès admin principal séparé
              </div>
              <CardTitle>
                {configured === false
                  ? "Initialiser le code secret éditeur"
                  : "Connexion console éditeur"}
              </CardTitle>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {configured === false
                  ? "Première ouverture : définissez votre code secret d'administration globale (min. 8 caractères)."
                  : envManaged
                    ? "Le code est actuellement défini via le secret EDITOR_ADMIN_PASSCODE (Settings → Secrets)."
                    : "Saisissez votre code secret éditeur pour gérer les magasins et les licences."}
              </p>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleAuth} className="space-y-4">
                {authError && (
                  <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-sm text-rose-500">
                    {authError}
                  </div>
                )}
                <div className="space-y-1.5">
                  <label
                    htmlFor="editeur-passcode"
                    className="text-sm font-medium"
                  >
                    Code secret éditeur
                  </label>
                  <Input
                    id="editeur-passcode"
                    type="password"
                    value={passcode}
                    onChange={(e) => setPasscode(e.target.value)}
                    placeholder="Minimum 8 caractères"
                  />
                </div>
                <Button type="submit" className="w-full">
                  <KeyRound className="h-4 w-4" />
                  {configured === false
                    ? "Enregistrer et ouvrir"
                    : "Déverrouiller la console"}
                </Button>
              </form>
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-6">
            {/* KPIs globaux plateforme */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <Card>
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Magasins créés
                  </p>
                  <p className="mt-2 font-display text-2xl font-bold tabular-nums">
                    {resume?.nb_magasins ?? magasins.length}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {resume?.nb_magasins_actifs ?? 0} actifs ·{" "}
                    {resume?.nb_magasins_suspendus ?? 0} suspendus
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Comptes utilisateurs
                  </p>
                  <p className="mt-2 font-display text-2xl font-bold tabular-nums">
                    {resume?.nb_utilisateurs ?? 0}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    Patrons, gérants &amp; caissiers
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Volume des ventes global
                  </p>
                  <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#4f6bff]">
                    {formatFCFA(resume?.ca_total ?? 0)}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {resume?.nb_ventes_validees ?? 0} ventes validées
                  </p>
                </CardContent>
              </Card>
              <Card>
                <CardContent className="p-5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Licences actives
                  </p>
                  <p className="mt-2 font-display text-2xl font-bold tabular-nums text-emerald-500">
                    {resume?.nb_licences_actives ?? 0}
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {
                      (Array.isArray(licences) ? licences : []).filter(
                        (l) => l.active && l.magasin_id === null,
                      ).length
                    }{" "}
                    clés disponibles
                  </p>
                </CardContent>
              </Card>
            </div>

            <Tabs defaultValue="magasins">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <TabsList>
                  <TabsTrigger value="magasins">
                    <Store className="h-4 w-4" />
                    Magasins ({magasins.length})
                  </TabsTrigger>
                  <TabsTrigger value="licences">
                    <KeyRound className="h-4 w-4" />
                    Licences ({licences.length})
                  </TabsTrigger>
                </TabsList>

                <Button onClick={() => setCreateStoreOpen(true)}>
                  <Plus className="h-4 w-4" />
                  Nouveau magasin
                </Button>
              </div>

              {/* Onglet Magasins */}
              <TabsContent value="magasins" className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="relative flex-1 min-w-[240px] max-w-md">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <Input
                      value={storeSearch}
                      onChange={(e) => setStoreSearch(e.target.value)}
                      placeholder="Rechercher un magasin, patron, e-mail ou téléphone…"
                      className="pl-9"
                    />
                  </div>
                  <div className="w-52">
                    <NativeSelect
                      aria-label="Filtrer les magasins"
                      value={storeFilter}
                      onChange={(e) =>
                        setStoreFilter(e.target.value as StoreFilter)
                      }
                    >
                      <option value="tous">
                        Tous les magasins ({magasins.length})
                      </option>
                      <option value="actifs">Actifs uniquement</option>
                      <option value="expires">Expirés / Sans licence</option>
                      <option value="suspendus">Suspendus</option>
                    </NativeSelect>
                  </div>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-950/60 text-xs font-semibold text-slate-500">
                          <th className="h-10 px-4">Magasin</th>
                          <th className="h-10 px-4">Patron</th>
                          <th className="h-10 px-4">Licence</th>
                          <th className="h-10 px-4 text-right">Activité</th>
                          <th className="h-10 px-4">Statut</th>
                          <th className="h-10 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {loading ? (
                          <tr>
                            <td
                              colSpan={6}
                              className="p-8 text-center text-slate-500"
                            >
                              Chargement des magasins…
                            </td>
                          </tr>
                        ) : filteredMagasins.length === 0 ? (
                          <tr>
                            <td
                              colSpan={6}
                              className="p-8 text-center text-slate-500"
                            >
                              Aucun magasin ne correspond à votre recherche.
                            </td>
                          </tr>
                        ) : (
                          filteredMagasins.map((mag) => {
                            const lic = mag.licence_statut;
                            return (
                              <tr
                                key={mag.id}
                                className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                              >
                                <td className="px-4 py-3">
                                  <p className="font-semibold">{mag.nom}</p>
                                  <p className="text-xs text-slate-500">
                                    {mag.adresse || "Adresse non renseignée"}
                                    {mag.telephone ? ` · ${mag.telephone}` : ""}
                                  </p>
                                </td>
                                <td className="px-4 py-3">
                                  <p className="font-medium">
                                    {mag.patron_nom}
                                  </p>
                                  <p className="text-xs text-slate-500">
                                    {mag.patron_email}
                                  </p>
                                </td>
                                <td className="px-4 py-3">
                                  {lic.licence ? (
                                    <div>
                                      <p className="font-mono text-xs font-semibold">
                                        {lic.licence.cle}
                                      </p>
                                      <p className="text-xs text-slate-500">
                                        {lic.licence.type === "vie"
                                          ? "À vie"
                                          : `Expire ${formatDate(lic.licence.date_expiration)}`}
                                      </p>
                                    </div>
                                  ) : (
                                    <span className="text-xs text-slate-400">
                                      Aucune licence
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <p className="font-semibold tabular-nums whitespace-nowrap">
                                    {formatFCFA(mag.ca_total)}
                                  </p>
                                  <p className="text-xs text-slate-500 whitespace-nowrap tabular-nums">
                                    {mag.nb_employes} comptes ·{" "}
                                    {mag.nb_articles} art. · {mag.nb_ventes}{" "}
                                    ventes
                                  </p>
                                </td>
                                <td className="px-4 py-3 whitespace-nowrap">
                                  {mag.suspendu ? (
                                    <span className="text-rose-500 font-medium">
                                      Suspendu
                                    </span>
                                  ) : lic.lecture_seule ? (
                                    <span className="text-amber-500 font-medium">
                                      Lecture seule
                                    </span>
                                  ) : (
                                    <span className="text-emerald-500 font-medium">
                                      Actif
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <div className="inline-flex items-center gap-1.5">
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      aria-label={`Gérer ${mag.nom}`}
                                      onClick={() => setDetailMagasinId(mag.id)}
                                    >
                                      <Settings2 className="h-3.5 w-3.5" />
                                      Gérer
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      aria-label={
                                        mag.suspendu
                                          ? `Réactiver ${mag.nom}`
                                          : `Suspendre ${mag.nom}`
                                      }
                                      onClick={() => handleQuickSuspend(mag)}
                                    >
                                      {mag.suspendu ? (
                                        <PlayCircle className="h-3.5 w-3.5 text-emerald-500" />
                                      ) : (
                                        <PauseCircle className="h-3.5 w-3.5 text-amber-500" />
                                      )}
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="destructive"
                                      aria-label={`Supprimer ${mag.nom}`}
                                      onClick={() => setDeleteTarget(mag)}
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </Button>
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </TabsContent>

              {/* Onglet Licences */}
              <TabsContent value="licences" className="space-y-4">
                <Card>
                  <CardHeader>
                    <CardTitle>Générer une nouvelle clé de licence</CardTitle>
                  </CardHeader>
                  <CardContent className="flex flex-wrap items-end gap-4">
                    <div className="space-y-1.5 w-48">
                      <label
                        htmlFor="ed-lic-type"
                        className="text-sm font-medium"
                      >
                        Type de licence
                      </label>
                      <NativeSelect
                        id="ed-lic-type"
                        value={newType}
                        onChange={(e) =>
                          setNewType(e.target.value as "vie" | "limitee")
                        }
                      >
                        <option value="limitee">Durée limitée</option>
                        <option value="vie">Licence à vie</option>
                      </NativeSelect>
                    </div>

                    {newType === "limitee" && (
                      <div className="space-y-1.5 w-48">
                        <label
                          htmlFor="ed-lic-duree"
                          className="text-sm font-medium"
                        >
                          Durée
                        </label>
                        <NativeSelect
                          id="ed-lic-duree"
                          value={String(newDuree)}
                          onChange={(e) => setNewDuree(Number(e.target.value))}
                        >
                          <option value="1">1 mois</option>
                          <option value="3">3 mois</option>
                          <option value="6">6 mois</option>
                          <option value="12">12 mois</option>
                          <option value="24">24 mois</option>
                        </NativeSelect>
                      </div>
                    )}

                    <Button onClick={handleGenerate}>
                      <Plus className="h-4 w-4" />
                      Générer la clé
                    </Button>
                  </CardContent>
                </Card>

                <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                    <h2 className="font-display font-semibold">
                      Registre des licences ({filteredLicences.length})
                    </h2>
                    <div className="w-52">
                      <NativeSelect
                        aria-label="Filtrer les licences"
                        value={licenceFilter}
                        onChange={(e) =>
                          setLicenceFilter(e.target.value as LicenceFilter)
                        }
                      >
                        <option value="toutes">
                          Toutes les clés ({licences.length})
                        </option>
                        <option value="disponibles">
                          Disponibles (non activées)
                        </option>
                        <option value="activees">
                          Activées sur un magasin
                        </option>
                        <option value="revoquees">Révoquées</option>
                      </NativeSelect>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-950/60 text-xs font-semibold text-slate-500">
                          <th className="h-10 px-4">Clé d&apos;activation</th>
                          <th className="h-10 px-4">Type</th>
                          <th className="h-10 px-4">Magasin lié</th>
                          <th className="h-10 px-4">Expiration</th>
                          <th className="h-10 px-4">État</th>
                          <th className="h-10 px-4 text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {loading ? (
                          <tr>
                            <td
                              colSpan={6}
                              className="p-6 text-center text-slate-500"
                            >
                              Chargement des licences…
                            </td>
                          </tr>
                        ) : filteredLicences.length === 0 ? (
                          <tr>
                            <td
                              colSpan={6}
                              className="p-6 text-center text-slate-500"
                            >
                              Aucune clé dans cette catégorie.
                            </td>
                          </tr>
                        ) : (
                          filteredLicences.map((lic) => {
                            const canDelete =
                              !lic.active || lic.magasin_id === null;
                            return (
                              <tr
                                key={lic.id}
                                className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                              >
                                <td className="px-4 py-3 font-mono text-xs font-semibold">
                                  <button
                                    type="button"
                                    onClick={() => copyKey(lic.cle)}
                                    className="inline-flex items-center gap-1.5 hover:text-[#4f6bff] cursor-pointer"
                                  >
                                    {lic.cle}
                                    <Copy className="h-3.5 w-3.5 opacity-60" />
                                  </button>
                                </td>
                                <td className="px-4 py-3 whitespace-nowrap">
                                  {lic.type === "vie"
                                    ? "À vie"
                                    : `Limitée (${lic.duree_mois ?? 0} mois)`}
                                </td>
                                <td className="px-4 py-3">
                                  {lic.magasin_nom ? (
                                    <span className="font-medium">
                                      {lic.magasin_nom}
                                    </span>
                                  ) : (
                                    <span className="text-slate-400">
                                      Non activée
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3 tabular-nums whitespace-nowrap">
                                  {lic.type === "vie"
                                    ? "Illimitée"
                                    : lic.date_expiration
                                      ? formatDate(lic.date_expiration)
                                      : "À activation"}
                                </td>
                                <td className="px-4 py-3 whitespace-nowrap">
                                  {lic.active ? (
                                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                                      Active
                                    </span>
                                  ) : (
                                    <span className="text-rose-600 dark:text-rose-400 font-medium">
                                      Révoquée
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-3 text-right">
                                  <div className="inline-flex items-center gap-2">
                                    {lic.type === "limitee" &&
                                      (extendTarget?.id === lic.id ? (
                                        <div className="inline-flex items-center gap-1.5">
                                          <Input
                                            type="number"
                                            min={1}
                                            max={60}
                                            value={extendTarget.mois}
                                            onChange={(e) =>
                                              setExtendTarget({
                                                id: lic.id,
                                                mois: Number(e.target.value),
                                              })
                                            }
                                            className="h-8 w-16 text-xs"
                                          />
                                          <Button
                                            size="sm"
                                            onClick={() =>
                                              handleExtend(
                                                lic.id,
                                                extendTarget.mois,
                                              )
                                            }
                                          >
                                            OK
                                          </Button>
                                          <Button
                                            size="sm"
                                            variant="ghost"
                                            onClick={() =>
                                              setExtendTarget(null)
                                            }
                                          >
                                            Annuler
                                          </Button>
                                        </div>
                                      ) : (
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          onClick={() =>
                                            setExtendTarget({
                                              id: lic.id,
                                              mois: 3,
                                            })
                                          }
                                        >
                                          <CalendarPlus className="h-3.5 w-3.5" />
                                          Prolonger
                                        </Button>
                                      ))}
                                    {Boolean(lic.active) && (
                                      <Button
                                        size="sm"
                                        variant="destructive"
                                        onClick={() => handleRevoke(lic.id)}
                                      >
                                        <Ban className="h-3.5 w-3.5" />
                                        Révoquer
                                      </Button>
                                    )}
                                    {canDelete && (
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        aria-label={`Supprimer la clé ${lic.cle}`}
                                        onClick={() =>
                                          handleDeleteLicence(lic.id)
                                        }
                                      >
                                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                                      </Button>
                                    )}
                                  </div>
                                </td>
                              </tr>
                            );
                          })
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </TabsContent>
            </Tabs>
          </div>
        )}
      </main>

      {editorToken && (
        <>
          <EditorCreateStoreDialog
            open={createStoreOpen}
            onOpenChange={setCreateStoreOpen}
            editorToken={editorToken}
            onCreated={() => {
              void loadAll();
            }}
          />
          <EditorStoreDetailDialog
            magasinId={detailMagasinId}
            onOpenChange={(o) => !o && setDetailMagasinId(null)}
            editorToken={editorToken}
            onUpdated={() => {
              void loadAll();
            }}
            onRequestDelete={(mag) => setDeleteTarget(mag)}
          />
          <EditorDeleteStoreDialog
            target={deleteTarget}
            onOpenChange={(o) => !o && setDeleteTarget(null)}
            editorToken={editorToken}
            onDeleted={() => {
              void loadAll();
            }}
          />
        </>
      )}
    </div>
  );
};
