import { Button } from "@/src/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";
import { Input } from "@/src/components/ui/input";
import { NativeSelect } from "@/src/components/ui/select";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/src/components/ui/tabs";
import { api, ApiError } from "@/src/lib/api";
import type {
  EditorMagasinDetail,
  EditorMagasinSummary,
} from "@/src/lib/types";
import {
  formatDate,
  formatDateTime,
  formatFCFA,
  formatRoleLabel,
} from "@/src/lib/utils";
import {
  AlertTriangle,
  Copy,
  KeyRound,
  PauseCircle,
  PlayCircle,
  Plus,
  Save,
  Trash2,
} from "lucide-react";
import React, { useEffect, useState } from "react";
import { toast } from "sonner";

interface EditorStoreDetailDialogProps {
  magasinId: number | null;
  onOpenChange: (open: boolean) => void;
  editorToken: string;
  onUpdated: () => void;
  onRequestDelete: (mag: EditorMagasinSummary) => void;
}

export const EditorStoreDetailDialog: React.FC<
  EditorStoreDetailDialogProps
> = ({ magasinId, onOpenChange, editorToken, onUpdated, onRequestDelete }) => {
  const [detail, setDetail] = useState<EditorMagasinDetail | null>(null);
  const [loading, setLoading] = useState(false);

  const [editNom, setEditNom] = useState("");
  const [editAdresse, setEditAdresse] = useState("");
  const [editTelephone, setEditTelephone] = useState("");
  const [editDevise, setEditDevise] = useState("XAF");

  const [newPatronPassword, setNewPatronPassword] = useState("");
  const [assignType, setAssignType] = useState<"vie" | "limitee">("limitee");
  const [assignDuree, setAssignDuree] = useState(12);
  const [busyAction, setBusyAction] = useState(false);

  const syncForm = (d: EditorMagasinDetail) => {
    setDetail(d);
    setEditNom(d.magasin.nom);
    setEditAdresse(d.magasin.adresse);
    setEditTelephone(d.magasin.telephone);
    setEditDevise(d.magasin.devise || "XAF");
  };

  useEffect(() => {
    if (!magasinId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    api
      .editeurDetailMagasin(editorToken, magasinId)
      .then((res) => {
        if (!cancelled) syncForm(res);
      })
      .catch((err) => {
        if (!cancelled) {
          toast.error(
            err instanceof ApiError ? err.message : "Chargement impossible.",
          );
          onOpenChange(false);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [magasinId, editorToken, onOpenChange]);

  const handleSaveInfo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setBusyAction(true);
    try {
      const res = await api.editeurModifierMagasin(
        editorToken,
        detail.magasin.id,
        {
          nom: editNom.trim(),
          adresse: editAdresse.trim(),
          telephone: editTelephone.trim(),
          devise: editDevise.trim().toUpperCase() || "XAF",
        },
      );
      syncForm(res);
      toast.success("Informations du magasin enregistrées.");
      onUpdated();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Modification refusée.",
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleToggleSuspension = async () => {
    if (!detail) return;
    const nextState = !detail.magasin.suspendu;
    setBusyAction(true);
    try {
      const res = await api.editeurBasculerSuspensionMagasin(
        editorToken,
        detail.magasin.id,
        nextState,
      );
      syncForm(res);
      toast.success(
        nextState
          ? `Magasin "${res.magasin.nom}" suspendu (connexions bloquées).`
          : `Magasin "${res.magasin.nom}" réactivé.`,
      );
      onUpdated();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Opération impossible.",
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleResetPatronPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    if (newPatronPassword.length < 6) {
      toast.error("Minimum 6 caractères requis.");
      return;
    }
    setBusyAction(true);
    try {
      await api.editeurResetMdpPatron(
        editorToken,
        detail.magasin.id,
        newPatronPassword,
      );
      setNewPatronPassword("");
      toast.success("Mot de passe du patron réinitialisé.");
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Réinitialisation impossible.",
      );
    } finally {
      setBusyAction(false);
    }
  };

  const handleAssignLicence = async () => {
    if (!detail) return;
    setBusyAction(true);
    try {
      const res = await api.editeurAttribuerLicenceMagasin(
        editorToken,
        detail.magasin.id,
        {
          type: assignType,
          duree_mois: assignType === "limitee" ? assignDuree : undefined,
        },
      );
      syncForm(res);
      toast.success("Nouvelle licence générée et activée sur ce magasin.");
      onUpdated();
    } catch (err) {
      toast.error(
        err instanceof ApiError ? err.message : "Attribution impossible.",
      );
    } finally {
      setBusyAction(false);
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
    <Dialog open={magasinId !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>
            {detail ? detail.magasin.nom : "Chargement du magasin…"}
          </DialogTitle>
          <DialogDescription>
            {detail
              ? `Patron : ${detail.magasin.patron_nom} (${detail.magasin.patron_email}) · ${
                  detail.magasin.suspendu
                    ? "Magasin suspendu"
                    : detail.magasin.licence_statut.message
                }`
              : "Récupération des données en cours."}
          </DialogDescription>
        </DialogHeader>

        {loading || !detail ? (
          <div className="py-12 text-center text-sm text-slate-500">
            Chargement…
          </div>
        ) : (
          <div className="space-y-4">
            {/* Résumé chiffré */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-xs text-slate-500">
                  Chiffre d&apos;affaires
                </p>
                <p className="mt-1 font-display text-base font-bold tabular-nums">
                  {formatFCFA(detail.magasin.ca_total)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-xs text-slate-500">Ventes validées</p>
                <p className="mt-1 font-display text-base font-bold tabular-nums">
                  {detail.magasin.nb_ventes}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-xs text-slate-500">Articles en catalogue</p>
                <p className="mt-1 font-display text-base font-bold tabular-nums">
                  {detail.magasin.nb_articles}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <p className="text-xs text-slate-500">Équipe</p>
                <p className="mt-1 font-display text-base font-bold tabular-nums">
                  {detail.magasin.nb_employes_actifs} /{" "}
                  {detail.magasin.nb_employes} actifs
                </p>
              </div>
            </div>

            <Tabs defaultValue="actions">
              <TabsList className="w-full justify-start overflow-x-auto">
                <TabsTrigger value="actions">Administration</TabsTrigger>
                <TabsTrigger value="equipe">
                  Équipe ({detail.employes.length})
                </TabsTrigger>
                <TabsTrigger value="ventes">
                  Ventes ({detail.ventes_recentes.length})
                </TabsTrigger>
                <TabsTrigger value="licences">
                  Licences ({detail.licences.length})
                </TabsTrigger>
              </TabsList>

              <TabsContent value="actions" className="space-y-4">
                <form
                  onSubmit={handleSaveInfo}
                  className="space-y-3 rounded-lg border border-slate-200 dark:border-slate-800 p-4"
                >
                  <h3 className="text-sm font-semibold">
                    Coordonnées du magasin
                  </h3>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-medium">Nom</label>
                      <Input
                        value={editNom}
                        onChange={(e) => setEditNom(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium">Téléphone</label>
                      <Input
                        value={editTelephone}
                        onChange={(e) => setEditTelephone(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium">Adresse</label>
                      <Input
                        value={editAdresse}
                        onChange={(e) => setEditAdresse(e.target.value)}
                      />
                    </div>
                    <div className="space-y-1">
                      <label className="text-xs font-medium">Devise</label>
                      <Input
                        value={editDevise}
                        onChange={(e) => setEditDevise(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <Button type="submit" size="sm" disabled={busyAction}>
                      <Save className="h-3.5 w-3.5" />
                      Enregistrer les modifications
                    </Button>
                  </div>
                </form>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <form
                    onSubmit={handleResetPatronPassword}
                    className="space-y-2.5 rounded-lg border border-slate-200 dark:border-slate-800 p-4"
                  >
                    <h3 className="text-sm font-semibold">Accès du patron</h3>
                    <p className="text-xs text-slate-500">
                      Réinitialisez le mot de passe de{" "}
                      {detail.magasin.patron_nom}.
                    </p>
                    <div className="flex gap-2">
                      <Input
                        type="password"
                        value={newPatronPassword}
                        onChange={(e) => setNewPatronPassword(e.target.value)}
                        placeholder="Min. 6 caractères"
                        className="min-w-0 flex-1"
                      />
                      <Button
                        type="submit"
                        size="sm"
                        variant="outline"
                        className="shrink-0"
                        disabled={busyAction}
                      >
                        <KeyRound className="h-3.5 w-3.5" />
                        Changer
                      </Button>
                    </div>
                  </form>

                  <div className="space-y-2.5 rounded-lg border border-slate-200 dark:border-slate-800 p-4">
                    <h3 className="text-sm font-semibold">
                      Attribuer une nouvelle licence
                    </h3>
                    <div className="flex flex-wrap items-center gap-2">
                      <NativeSelect
                        value={assignType}
                        onChange={(e) =>
                          setAssignType(e.target.value as "vie" | "limitee")
                        }
                        className="w-36"
                      >
                        <option value="limitee">Limitée</option>
                        <option value="vie">À vie</option>
                      </NativeSelect>
                      {assignType === "limitee" && (
                        <NativeSelect
                          value={String(assignDuree)}
                          onChange={(e) =>
                            setAssignDuree(Number(e.target.value))
                          }
                          className="w-28"
                        >
                          <option value="1">1 mois</option>
                          <option value="3">3 mois</option>
                          <option value="6">6 mois</option>
                          <option value="12">12 mois</option>
                          <option value="24">24 mois</option>
                        </NativeSelect>
                      )}
                      <Button
                        size="sm"
                        onClick={handleAssignLicence}
                        disabled={busyAction}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Activer
                      </Button>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-500/25 bg-rose-500/5 p-4">
                  <div>
                    <p className="text-sm font-semibold flex items-center gap-1.5">
                      <AlertTriangle className="h-4 w-4 text-rose-500" />
                      Contrôle d&apos;accès &amp; suppression
                    </p>
                    <p className="text-xs text-slate-500 mt-0.5">
                      Suspendez temporairement le magasin ou supprimez-le
                      définitivement.
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={handleToggleSuspension}
                      disabled={busyAction}
                    >
                      {detail.magasin.suspendu ? (
                        <>
                          <PlayCircle className="h-3.5 w-3.5 text-emerald-500" />
                          Réactiver le magasin
                        </>
                      ) : (
                        <>
                          <PauseCircle className="h-3.5 w-3.5 text-amber-500" />
                          Suspendre le magasin
                        </>
                      )}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      onClick={() => {
                        const mag = detail.magasin;
                        onOpenChange(false);
                        onRequestDelete(mag);
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Supprimer
                    </Button>
                  </div>
                </div>
              </TabsContent>

              <TabsContent value="equipe">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="p-3">Nom</th>
                        <th className="p-3">Rôle</th>
                        <th className="p-3">Poste</th>
                        <th className="p-3">Statut</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {detail.employes.map((emp) => (
                        <tr key={emp.id}>
                          <td className="p-3">
                            <p className="font-medium text-sm">{emp.nom}</p>
                            <p className="text-slate-500">{emp.email}</p>
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            {formatRoleLabel(emp.role)}
                          </td>
                          <td className="p-3">{emp.poste}</td>
                          <td className="p-3 whitespace-nowrap">
                            {emp.actif ? (
                              <span className="text-emerald-500 font-medium">
                                Actif
                              </span>
                            ) : (
                              <span className="text-rose-500 font-medium">
                                Désactivé
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </TabsContent>

              <TabsContent value="ventes" className="space-y-3">
                {detail.ventes_recentes.length === 0 ? (
                  <p className="py-6 text-center text-sm text-slate-500">
                    Aucune vente enregistrée pour ce magasin.
                  </p>
                ) : (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto">
                    <table className="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                          <th className="p-3">Date</th>
                          <th className="p-3">Caissier / Auteur</th>
                          <th className="p-3">Client</th>
                          <th className="p-3 text-right">Montant</th>
                          <th className="p-3">Statut</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {detail.ventes_recentes.map((v) => (
                          <tr key={v.id}>
                            <td className="p-3 whitespace-nowrap tabular-nums">
                              {formatDateTime(v.date)}
                            </td>
                            <td className="p-3">{v.employe_nom}</td>
                            <td className="p-3">
                              {v.client_nom ?? "Comptoir"}
                            </td>
                            <td className="p-3 text-right font-medium tabular-nums whitespace-nowrap">
                              {formatFCFA(v.total)}
                            </td>
                            <td className="p-3 whitespace-nowrap">
                              {v.statut === "validee" ? (
                                <span className="text-emerald-500 font-medium">
                                  Validée
                                </span>
                              ) : (
                                <span className="text-rose-500 font-medium">
                                  Annulée
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                {detail.articles_stock_bas.length > 0 && (
                  <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-3">
                    <p className="text-xs font-semibold text-amber-500 mb-1.5">
                      Articles sous seuil d&apos;alerte (
                      {detail.articles_stock_bas.length})
                    </p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-300">
                      {detail.articles_stock_bas.map((a) => (
                        <span key={a.id}>
                          {a.nom} :{" "}
                          <strong className="tabular-nums">{a.quantite}</strong>{" "}
                          / {a.seuil_alerte}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </TabsContent>

              <TabsContent value="licences">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 overflow-x-auto">
                  <table className="w-full text-left text-xs border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                        <th className="p-3">Clé</th>
                        <th className="p-3">Type</th>
                        <th className="p-3">Activation</th>
                        <th className="p-3">Expiration</th>
                        <th className="p-3">État</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                      {detail.licences.map((l) => (
                        <tr key={l.id}>
                          <td className="p-3 font-mono font-semibold">
                            <button
                              type="button"
                              onClick={() => copyKey(l.cle)}
                              className="inline-flex items-center gap-1 hover:text-[#4f6bff] cursor-pointer"
                            >
                              {l.cle}
                              <Copy className="h-3 w-3 opacity-60" />
                            </button>
                          </td>
                          <td className="p-3">
                            {l.type === "vie"
                              ? "À vie"
                              : `${l.duree_mois ?? 0} mois`}
                          </td>
                          <td className="p-3 tabular-nums whitespace-nowrap">
                            {formatDate(l.date_activation)}
                          </td>
                          <td className="p-3 tabular-nums whitespace-nowrap">
                            {l.type === "vie"
                              ? "Illimitée"
                              : formatDate(l.date_expiration)}
                          </td>
                          <td className="p-3 whitespace-nowrap">
                            {l.active ? (
                              <span className="text-emerald-500 font-medium">
                                Active
                              </span>
                            ) : (
                              <span className="text-rose-500 font-medium">
                                Révoquée
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </TabsContent>
            </Tabs>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
};
