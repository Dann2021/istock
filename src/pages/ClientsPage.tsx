import React, { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileDown, History, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { DataTable, type AppColumnDef } from "@/src/components/DataTable";
import { Button } from "@/src/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/src/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";
import { Input } from "@/src/components/ui/input";
import { useAuth } from "@/src/contexts/AuthContext";
import { api, ApiError } from "@/src/lib/api";
import { downloadSaleInvoicePdf } from "@/src/lib/invoicePdf";
import type { Client } from "@/src/lib/types";
import {
  formatDateTime,
  formatFCFA,
  formatPaymentLabel,
} from "@/src/lib/utils";

export const ClientsPage: React.FC = () => {
  const { licence, magasin } = useAuth();
  const queryClient = useQueryClient();
  const readOnly = Boolean(licence?.lecture_seule);

  const [nom, setNom] = useState("");
  const [telephone, setTelephone] = useState("");
  const [email, setEmail] = useState("");
  const [adresse, setAdresse] = useState("");
  const [search, setSearch] = useState("");

  const [editTarget, setEditTarget] = useState<Client | null>(null);
  const [editNom, setEditNom] = useState("");
  const [editTel, setEditTel] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editAdresse, setEditAdresse] = useState("");

  const [historyClientId, setHistoryClientId] = useState<number | null>(null);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["clients"],
    queryFn: api.listClients,
  });

  const { data: historyRes, isLoading: loadingHistory } = useQuery({
    queryKey: ["client-ventes", historyClientId],
    queryFn: () => api.listClientVentes(historyClientId!),
    enabled: historyClientId !== null,
  });

  const createMutation = useMutation({
    mutationFn: api.createClient,
    onSuccess: () => {
      toast.success("Client ajouté.");
      setNom("");
      setTelephone("");
      setEmail("");
      setAdresse("");
      void queryClient.invalidateQueries({ queryKey: ["clients"] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Erreur client.");
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload: {
        nom: string;
        telephone?: string;
        email?: string;
        adresse?: string;
      };
    }) => api.updateClient(id, payload),
    onSuccess: () => {
      toast.success("Fiche client mise à jour.");
      setEditTarget(null);
      void queryClient.invalidateQueries({ queryKey: ["clients"] });
    },
    onError: (err) => {
      toast.error(
        err instanceof ApiError
          ? err.message
          : "Impossible de modifier le client.",
      );
    },
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteClient,
    onSuccess: () => {
      toast.success("Client supprimé.");
    },
  });

  const openEditModal = (client: Client) => {
    setEditTarget(client);
    setEditNom(client.nom);
    setEditTel(client.telephone ?? "");
    setEditEmail(client.email ?? "");
    setEditAdresse(client.adresse ?? "");
  };

  const handleDownloadInvoice = async (venteId: number) => {
    try {
      setDownloadingId(venteId);
      const res = await api.getVente(venteId);
      downloadSaleInvoicePdf(res.vente, magasin);
      toast.success(`Facture PDF générée pour la vente #${venteId}.`);
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : "Erreur génération facture PDF.",
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const filtered = (data?.clients ?? []).filter((c) => {
    const q = search.toLowerCase();
    return (
      c.nom.toLowerCase().includes(q) ||
      c.telephone.toLowerCase().includes(q) ||
      (c.email ?? "").toLowerCase().includes(q) ||
      (c.adresse ?? "").toLowerCase().includes(q)
    );
  });

  const columns: AppColumnDef<Client>[] = [
    {
      accessorKey: "id",
      header: "ID",
      cell: ({ row }) => `#${row.original.id}`,
    },
    {
      accessorKey: "nom",
      header: "Client",
      cell: ({ row }) => (
        <div>
          <p className="font-medium">{row.original.nom}</p>
          {row.original.adresse && (
            <p className="text-xs text-slate-500">{row.original.adresse}</p>
          )}
        </div>
      ),
    },
    {
      accessorKey: "telephone",
      header: "Contact",
      cell: ({ row }) => (
        <div className="text-xs space-y-0.5">
          <p>{row.original.telephone || "—"}</p>
          {row.original.email && (
            <p className="text-slate-500">{row.original.email}</p>
          )}
        </div>
      ),
    },
    {
      accessorKey: "nb_achats",
      header: "Achats",
      meta: { align: "right" },
      cell: ({ row }) => (
        <span className="tabular-nums">{row.original.nb_achats ?? 0}</span>
      ),
    },
    {
      accessorKey: "total_depense",
      header: "Total dépensé",
      meta: { align: "right" },
      cell: ({ row }) => (
        <span className="font-semibold tabular-nums whitespace-nowrap">
          {formatFCFA(row.original.total_depense ?? 0)}
        </span>
      ),
    },
    {
      id: "actions",
      header: "",
      meta: { align: "right" },
      cell: ({ row }) => (
        <div className="inline-flex items-center gap-1.5">
          <Button
            size="sm"
            variant="outline"
            onClick={() => setHistoryClientId(row.original.id)}
          >
            <History className="h-3.5 w-3.5" />
            Historique
          </Button>
          {!readOnly && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => openEditModal(row.original)}
            >
              <Pencil className="h-3.5 w-3.5" />
              Modifier
            </Button>
          )}
        </div>
      ),
    },

    /*{
      id: "actions_delete",
      header: "",
      meta: { align: "right" },
      cell: ({ row }) =>
        !readOnly ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => deleteMutation.mutate(row.original.id)}
          >
            <Trash2 className="h-3.5 w-3.5 text-rose-500" />
          </Button>
        ) : null,
    },*/
  ];

  return (
    <div className="space-y-6">
      {!readOnly && (
        <Card>
          <CardHeader>
            <CardTitle>Nouveau client</CardTitle>
          </CardHeader>
          <CardContent className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 items-end">
            <div className="space-y-1">
              <label className="text-xs font-medium">
                Nom complet / Entreprise
              </label>
              <Input
                value={nom}
                onChange={(e) => setNom(e.target.value)}
                placeholder="Ex. Estuaire Services SARL"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Téléphone</label>
              <Input
                value={telephone}
                onChange={(e) => setTelephone(e.target.value)}
                placeholder="+241 06 XX XX XX"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">E-mail (optionnel)</label>
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="client@exemple.ga"
              />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Adresse (optionnel)</label>
              <Input
                value={adresse}
                onChange={(e) => setAdresse(e.target.value)}
                placeholder="Quartier, ville"
              />
            </div>
            <Button
              disabled={nom.trim().length < 2 || createMutation.isPending}
              onClick={() =>
                createMutation.mutate({
                  nom: nom.trim(),
                  telephone: telephone.trim(),
                  email: email.trim(),
                  adresse: adresse.trim(),
                })
              }
            >
              <Plus className="h-4 w-4" />
              Enregistrer
            </Button>
          </CardContent>
        </Card>
      )}

      <div className="relative max-w-sm">
        <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
        <Input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Rechercher par nom, tél., e-mail ou adresse…"
          className="pl-9"
        />
      </div>

      <DataTable
        columns={columns}
        data={filtered}
        loading={isLoading}
        emptyTitle="Aucun client enregistré"
      />

      {/* Modal Modification Client */}
      <Dialog
        open={editTarget !== null}
        onOpenChange={(o) => !o && setEditTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Modifier la fiche client</DialogTitle>
            <DialogDescription>
              Ces coordonnées apparaîtront sur ses prochaines factures PDF.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium">
                Nom complet / Entreprise
              </label>
              <Input
                value={editNom}
                onChange={(e) => setEditNom(e.target.value)}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Téléphone</label>
                <Input
                  value={editTel}
                  onChange={(e) => setEditTel(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">E-mail</label>
                <Input
                  type="email"
                  value={editEmail}
                  onChange={(e) => setEditEmail(e.target.value)}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Adresse</label>
              <Input
                value={editAdresse}
                onChange={(e) => setEditAdresse(e.target.value)}
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setEditTarget(null)}>
                Annuler
              </Button>
              <Button
                disabled={editNom.trim().length < 2 || updateMutation.isPending}
                onClick={() =>
                  editTarget &&
                  updateMutation.mutate({
                    id: editTarget.id,
                    payload: {
                      nom: editNom.trim(),
                      telephone: editTel.trim(),
                      email: editEmail.trim(),
                      adresse: editAdresse.trim(),
                    },
                  })
                }
              >
                Enregistrer
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal Historique Achats Client */}
      <Dialog
        open={historyClientId !== null}
        onOpenChange={(o) => !o && setHistoryClientId(null)}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>
              Historique client : {historyRes?.client.nom ?? "…"}
            </DialogTitle>
            <DialogDescription>
              {historyRes
                ? `${historyRes.client.nb_achats ?? 0} achat(s) validé(s) · Total : ${formatFCFA(
                    historyRes.client.total_depense ?? 0,
                  )}`
                : "Chargement des opérations…"}
            </DialogDescription>
          </DialogHeader>
          {loadingHistory ? (
            <p className="py-6 text-sm text-slate-500">Chargement…</p>
          ) : (historyRes?.ventes.length ?? 0) === 0 ? (
            <p className="py-6 text-sm text-slate-500">
              Aucune vente associée à ce client.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-80 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-lg">
              {historyRes?.ventes.map((v) => (
                <div
                  key={v.id}
                  className="p-3 flex items-center justify-between gap-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="font-medium">
                      Vente #{v.id} · {formatPaymentLabel(v.mode_paiement)}
                    </p>
                    <p className="text-xs text-slate-500">
                      {formatDateTime(v.date)} · Vendeur : {v.employe_nom}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="text-right">
                      <p className="font-semibold tabular-nums">
                        {formatFCFA(v.total)}
                      </p>
                      <p
                        className={
                          v.statut === "annulee"
                            ? "text-xs text-rose-500"
                            : "text-xs text-emerald-600 dark:text-emerald-400"
                        }
                      >
                        {v.statut === "annulee" ? "Annulée" : "Validée"}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={downloadingId === v.id}
                      onClick={() => void handleDownloadInvoice(v.id)}
                    >
                      <FileDown className="h-3.5 w-3.5" />
                      PDF
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};
