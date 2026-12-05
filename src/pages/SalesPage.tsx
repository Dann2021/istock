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
import { Input, Textarea } from "@/src/components/ui/input";
import { NativeSelect } from "@/src/components/ui/select";
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@/src/components/ui/tabs";
import { useAuth } from "@/src/contexts/AuthContext";
import { api, ApiError } from "@/src/lib/api";
import { downloadSaleInvoicePdf } from "@/src/lib/invoicePdf";
import type { Article, ModePaiement, Vente } from "@/src/lib/types";
import {
  computeCartTotals,
  formatDateTime,
  formatFCFA,
  formatPaymentLabel,
} from "@/src/lib/utils";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Eye,
  FileDown,
  Lock,
  Minus,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  UserPlus,
  XCircle,
} from "lucide-react";
import React, { useMemo, useState } from "react";
import { toast } from "sonner";

interface CartItem {
  article: Article;
  quantite: number;
  prix_unitaire: number;
}

export const SalesPage: React.FC = () => {
  const { user, licence, magasin } = useAuth();
  const queryClient = useQueryClient();
  const isManager = user?.role === "patron" || user?.role === "gerant";
  const readOnly = Boolean(licence?.lecture_seule);

  const [tab, setTab] = useState<"pos" | "historique">("pos");
  const [searchTerm, setSearchTerm] = useState("");
  const [cart, setCart] = useState<CartItem[]>([]);
  const [clientId, setClientId] = useState<string>("");
  const [modePaiement, setModePaiement] = useState<ModePaiement>("especes");
  const [remise, setRemise] = useState<number>(0);
  const [montantRecuInput, setMontantRecuInput] = useState<string>("");
  const [saleNote, setSaleNote] = useState<string>("");

  const [quickClientOpen, setQuickClientOpen] = useState(false);
  const [qcNom, setQcNom] = useState("");
  const [qcTel, setQcTel] = useState("");
  const [qcEmail, setQcEmail] = useState("");
  const [qcAdresse, setQcAdresse] = useState("");

  const [statusFilter, setStatusFilter] = useState<string>("");
  const [selectedVenteId, setSelectedVenteId] = useState<number | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Vente | null>(null);
  const [cancelMotif, setCancelMotif] = useState("");
  const [downloadingId, setDownloadingId] = useState<number | null>(null);

  const { data: articlesRes } = useQuery({
    queryKey: ["articles", "pos"],
    queryFn: () => api.listArticles(),
  });
  const { data: clientsRes } = useQuery({
    queryKey: ["clients"],
    queryFn: api.listClients,
  });
  const { data: ventesRes, isLoading: loadingVentes } = useQuery({
    queryKey: ["ventes", statusFilter],
    queryFn: () =>
      api.listVentes(statusFilter ? { statut: statusFilter } : undefined),
  });
  const { data: detailRes, isLoading: loadingDetail } = useQuery({
    queryKey: ["vente-detail", selectedVenteId],
    queryFn: () => api.getVente(selectedVenteId!),
    enabled: selectedVenteId !== null,
  });

  const createSaleMutation = useMutation({
    mutationFn: api.createVente,
    onSuccess: (res) => {
      toast.success(
        `Vente #${res.vente.id} enregistrée (${formatFCFA(res.vente.total)}).`,
      );
      setCart([]);
      setRemise(0);
      setClientId("");
      setMontantRecuInput("");
      setSaleNote("");
      void queryClient.invalidateQueries({ queryKey: ["ventes"] });
      void queryClient.invalidateQueries({ queryKey: ["articles"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({ queryKey: ["clients"] });
      setSelectedVenteId(res.vente.id);
    },
    onError: (err) => {
      toast.error(
        err instanceof ApiError ? err.message : "Erreur lors de la vente.",
      );
    },
  });

  const quickClientMutation = useMutation({
    mutationFn: api.createClient,
    onSuccess: (res) => {
      toast.success(`Client « ${res.client.nom} » créé et sélectionné.`);
      void queryClient.invalidateQueries({ queryKey: ["clients"] });
      setClientId(String(res.client.id));
      setQuickClientOpen(false);
      setQcNom("");
      setQcTel("");
      setQcEmail("");
      setQcAdresse("");
    },
    onError: (err) => {
      toast.error(
        err instanceof ApiError
          ? err.message
          : "Impossible de créer le client.",
      );
    },
  });

  const cancelSaleMutation = useMutation({
    mutationFn: ({ id, motif }: { id: number; motif: string }) =>
      api.annulerVente(id, motif),
    onSuccess: (res) => {
      toast.success(`Vente #${res.vente.id} annulée et stock rétabli.`);
      setCancelTarget(null);
      setCancelMotif("");
      void queryClient.invalidateQueries({ queryKey: ["ventes"] });
      void queryClient.invalidateQueries({ queryKey: ["articles"] });
      void queryClient.invalidateQueries({ queryKey: ["dashboard"] });
      void queryClient.invalidateQueries({
        queryKey: ["vente-detail", res.vente.id],
      });
    },
    onError: (err) => {
      toast.error(
        err instanceof ApiError
          ? err.message
          : "Impossible d'annuler la vente.",
      );
    },
  });

  const filteredArticles = useMemo(() => {
    const list = articlesRes?.articles ?? [];
    const q = searchTerm.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (a) =>
        a.nom.toLowerCase().includes(q) ||
        a.reference.toLowerCase().includes(q) ||
        a.code_barres.toLowerCase().includes(q) ||
        a.imei_ou_serie.toLowerCase().includes(q),
    );
  }, [articlesRes, searchTerm]);

  const addToCart = (article: Article) => {
    if (readOnly) {
      toast.error("Mode lecture seule actif : nouvelle vente impossible.");
      return;
    }
    if (article.quantite <= 0) {
      toast.error(`Rupture de stock pour ${article.nom}.`);
      return;
    }
    setCart((prev) => {
      const existing = prev.find((c) => c.article.id === article.id);
      if (existing) {
        if (existing.quantite + 1 > article.quantite) {
          toast.error(
            `Stock maximum atteint (${article.quantite} disponible(s)).`,
          );
          return prev;
        }
        return prev.map((c) =>
          c.article.id === article.id ? { ...c, quantite: c.quantite + 1 } : c,
        );
      }
      return [
        ...prev,
        { article, quantite: 1, prix_unitaire: article.prix_vente },
      ];
    });
  };

  const updateCartQty = (articleId: number, delta: number) => {
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.article.id !== articleId) return c;
          const next = c.quantite + delta;
          if (next > c.article.quantite) {
            toast.error(`Stock insuffisant (max ${c.article.quantite}).`);
            return c;
          }
          return { ...c, quantite: next };
        })
        .filter((c) => c.quantite > 0),
    );
  };

  const totals = useMemo(() => computeCartTotals(cart, remise), [cart, remise]);

  const parsedRecu =
    montantRecuInput.trim() !== "" ? Number(montantRecuInput) : null;
  const monnaiePreview =
    parsedRecu !== null &&
    !Number.isNaN(parsedRecu) &&
    parsedRecu >= totals.total
      ? parsedRecu - totals.total
      : null;

  const handleDownloadInvoice = async (vente: Vente) => {
    try {
      setDownloadingId(vente.id);
      const fullSale =
        vente.lignes && vente.lignes.length > 0
          ? vente
          : (await api.getVente(vente.id)).vente;
      downloadSaleInvoicePdf(fullSale, magasin);
      toast.success(`Facture PDF générée pour la vente #${vente.id}.`);
    } catch (err) {
      toast.error(
        err instanceof ApiError
          ? err.message
          : "Impossible de générer la facture PDF.",
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const handleCheckout = () => {
    if (cart.length === 0) return;
    if (
      parsedRecu !== null &&
      (Number.isNaN(parsedRecu) || parsedRecu < totals.total)
    ) {
      toast.error(
        `Le montant reçu doit être au moins égal à ${formatFCFA(totals.total)}.`,
      );
      return;
    }
    createSaleMutation.mutate({
      client_id: clientId ? Number(clientId) : null,
      remise: totals.remiseAppliquee,
      montant_recu: parsedRecu !== null ? Math.round(parsedRecu) : null,
      note: saleNote.trim() || undefined,
      mode_paiement: modePaiement,
      lignes: cart.map((c) => ({
        article_id: c.article.id,
        quantite: c.quantite,
        ...(isManager ? { prix_unitaire: c.prix_unitaire } : {}),
      })),
    });
  };

  const columns: AppColumnDef<Vente>[] = [
    {
      accessorKey: "id",
      header: "N°",
      cell: ({ row }) => (
        <span className="font-mono font-medium">#{row.original.id}</span>
      ),
    },
    {
      accessorKey: "date",
      header: "Date & Heure",
      cell: ({ row }) => (
        <span className="tabular-nums whitespace-nowrap">
          {formatDateTime(row.original.date)}
        </span>
      ),
    },
    {
      accessorKey: "employe_nom",
      header: "Vendeur",
    },
    {
      accessorKey: "client_nom",
      header: "Client",
      cell: ({ row }) => row.original.client_nom || "Client comptoir",
    },
    {
      accessorKey: "mode_paiement",
      header: "Paiement",
      cell: ({ row }) => formatPaymentLabel(row.original.mode_paiement),
    },
    {
      accessorKey: "total",
      header: "Total",
      meta: { align: "right" },
      cell: ({ row }) => (
        <span className="font-semibold tabular-nums whitespace-nowrap">
          {formatFCFA(row.original.total)}
        </span>
      ),
    },
    {
      accessorKey: "statut",
      header: "Statut",
      cell: ({ row }) =>
        row.original.statut === "annulee" ? (
          <span className="text-rose-500 font-medium">Annulée</span>
        ) : (
          <span className="text-emerald-600 dark:text-emerald-400 font-medium">
            Validée
          </span>
        ),
    },
    {
      id: "actions",
      header: "",
      meta: { align: "right" },
      cell: ({ row }) => (
        <div
          className="inline-flex items-center gap-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          <Button
            size="sm"
            variant="outline"
            aria-label={`Télécharger facture vente #${row.original.id}`}
            disabled={downloadingId === row.original.id}
            onClick={() => void handleDownloadInvoice(row.original)}
          >
            <FileDown className="h-3.5 w-3.5" />
            {downloadingId === row.original.id ? "PDF…" : "Facture"}
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setSelectedVenteId(row.original.id)}
          >
            <Eye className="h-3.5 w-3.5" />
            Détail
          </Button>
          {isManager && row.original.statut === "validee" && !readOnly && (
            <Button
              size="sm"
              variant="destructive"
              onClick={() => setCancelTarget(row.original)}
            >
              <XCircle className="h-3.5 w-3.5" />
              Annuler
            </Button>
          )}
        </div>
      ),
    },
  ];

  const tauxTva = magasin?.taux_tva ?? 0;

  return (
    <div className="space-y-6">
      <Tabs
        value={tab}
        onValueChange={(v) => setTab(v as "pos" | "historique")}
      >
        <TabsList>
          <TabsTrigger value="pos">Caisse / Nouvelle vente</TabsTrigger>
          <TabsTrigger value="historique">
            {isManager ? "Toutes les ventes" : "Mes ventes"}
          </TabsTrigger>
        </TabsList>

        <TabsContent value="pos">
          {readOnly && (
            <div className="mb-4 flex items-center gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-600 dark:text-rose-300">
              <Lock className="h-4 w-4 shrink-0" />
              Licence expirée : la saisie de nouvelles ventes est verrouillée
              (consultation et exports autorisés).
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Catalogue sélectionnable */}
            <div className="lg:col-span-7 space-y-4">
              <div className="relative">
                <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
                <Input
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Rechercher par nom, référence, code-barres ou n° série…"
                  className="pl-9"
                />
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                {filteredArticles.map((art) => (
                  <button
                    key={art.id}
                    type="button"
                    disabled={art.quantite <= 0 || readOnly}
                    onClick={() => addToCart(art)}
                    className="text-left rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-[#4f6bff] disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-[#4f6bff] cursor-pointer"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-medium text-sm text-slate-900 dark:text-slate-100">
                        {art.nom}
                      </p>
                      <span className="font-display text-sm font-bold text-[#4f6bff] tabular-nums whitespace-nowrap">
                        {formatFCFA(art.prix_vente)}
                      </span>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                      <span className="font-mono">{art.reference}</span>
                      <span
                        className={
                          art.quantite <= art.seuil_alerte
                            ? "text-amber-600 dark:text-amber-400 font-medium tabular-nums"
                            : "tabular-nums"
                        }
                      >
                        Stock : {art.quantite}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Ticket / Panier */}
            <Card className="lg:col-span-5 sticky top-20">
              <CardHeader>
                <CardTitle className="flex items-center justify-between">
                  <span>Ticket de caisse</span>
                  <span className="text-xs font-normal text-slate-500">
                    {cart.length} ligne(s)
                  </span>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                {cart.length === 0 ? (
                  <div className="py-8 text-center text-sm text-slate-500">
                    Sélectionnez un article à gauche pour démarrer la vente.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 max-h-64 overflow-y-auto">
                    {cart.map((item) => (
                      <div
                        key={item.article.id}
                        className="py-2.5 flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-medium truncate">
                            {item.article.nom}
                          </p>
                          <p className="text-xs text-slate-500 tabular-nums">
                            {formatFCFA(item.prix_unitaire)} / unité
                          </p>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            aria-label="Diminuer quantité"
                            onClick={() => updateCartQty(item.article.id, -1)}
                            className="h-7 w-7 rounded border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Minus className="h-3 w-3" />
                          </button>
                          <span className="w-7 text-center text-sm font-semibold tabular-nums">
                            {item.quantite}
                          </span>
                          <button
                            type="button"
                            aria-label="Augmenter quantité"
                            onClick={() => updateCartQty(item.article.id, 1)}
                            className="h-7 w-7 rounded border border-slate-200 dark:border-slate-700 inline-flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Plus className="h-3 w-3" />
                          </button>
                          <button
                            type="button"
                            aria-label="Retirer ligne"
                            onClick={() =>
                              setCart((prev) =>
                                prev.filter(
                                  (c) => c.article.id !== item.article.id,
                                ),
                              )
                            }
                            className="h-7 w-7 rounded text-rose-500 inline-flex items-center justify-center hover:bg-rose-500/10 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-500">
                        Client (optionnel)
                      </label>
                      {!readOnly && (
                        <button
                          type="button"
                          onClick={() => setQuickClientOpen(true)}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4f6bff] hover:underline cursor-pointer"
                        >
                          <UserPlus className="h-3 w-3" />
                          Nouveau
                        </button>
                      )}
                    </div>
                    <NativeSelect
                      value={clientId}
                      onChange={(e) => setClientId(e.target.value)}
                    >
                      <option value="">Client comptoir</option>
                      {clientsRes?.clients.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.nom}
                        </option>
                      ))}
                    </NativeSelect>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-500">
                      Paiement
                    </label>
                    <NativeSelect
                      value={modePaiement}
                      onChange={(e) =>
                        setModePaiement(e.target.value as ModePaiement)
                      }
                    >
                      <option value="especes">Espèces</option>
                      <option value="mobile_money">Mobile Money</option>
                      <option value="carte">Carte bancaire</option>
                      <option value="virement">Virement</option>
                    </NativeSelect>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-500">
                      Remise (FCFA)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      step={500}
                      value={remise}
                      onChange={(e) =>
                        setRemise(Math.max(0, Number(e.target.value)))
                      }
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-medium text-slate-500">
                      Montant reçu (optionnel)
                    </label>
                    <Input
                      type="number"
                      min={0}
                      step={500}
                      value={montantRecuInput}
                      onChange={(e) => setMontantRecuInput(e.target.value)}
                      placeholder={
                        totals.total > 0 ? String(totals.total) : "Ex. 100000"
                      }
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-medium text-slate-500">
                    Observation / garantie sur facture (optionnel)
                  </label>
                  <Input
                    value={saleNote}
                    onChange={(e) => setSaleNote(e.target.value)}
                    placeholder="Ex. Garantie 12 mois, accessoires complets"
                  />
                </div>

                <div className="rounded-lg bg-slate-100 dark:bg-slate-950 p-3.5 space-y-1.5 text-sm">
                  <div className="flex justify-between text-slate-500">
                    <span>Sous-total</span>
                    <span className="tabular-nums">
                      {formatFCFA(totals.sousTotal)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-500">
                    <span>Remise</span>
                    <span className="tabular-nums">
                      - {formatFCFA(totals.remiseAppliquee)}
                    </span>
                  </div>
                  {tauxTva > 0 && totals.total > 0 && (
                    <div className="flex justify-between text-xs text-slate-500">
                      <span>Dont TVA ({tauxTva}% incluse)</span>
                      <span className="tabular-nums">
                        {formatFCFA(
                          totals.total -
                            Math.round(totals.total / (1 + tauxTva / 100)),
                        )}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between font-display text-base font-bold pt-1.5 border-t border-slate-200 dark:border-slate-800">
                    <span>Net à payer</span>
                    <span className="tabular-nums text-[#4f6bff]">
                      {formatFCFA(totals.total)}
                    </span>
                  </div>
                  {monnaiePreview !== null && (
                    <div className="flex justify-between text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      <span>Monnaie à rendre</span>
                      <span className="tabular-nums">
                        {formatFCFA(monnaiePreview)}
                      </span>
                    </div>
                  )}
                </div>

                <Button
                  className="w-full"
                  disabled={
                    cart.length === 0 ||
                    readOnly ||
                    createSaleMutation.isPending
                  }
                  onClick={handleCheckout}
                >
                  <ShoppingCart className="h-4 w-4" />
                  {createSaleMutation.isPending
                    ? "Validation…"
                    : "Valider la vente"}
                </Button>
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        <TabsContent value="historique" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <NativeSelect
                className="w-44"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
              >
                <option value="">Tous les statuts</option>
                <option value="validee">Validées</option>
                <option value="annulee">Annulées</option>
              </NativeSelect>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Aucune vente ne peut être supprimée définitivement ; seule
              l&apos;annulation avec motif est autorisée.
            </p>
          </div>

          <DataTable
            columns={columns}
            data={ventesRes?.ventes ?? []}
            loading={loadingVentes}
            onRowClick={(v) => setSelectedVenteId(v.id)}
            emptyTitle="Aucune vente enregistrée"
            emptyDescription="Les ventes effectuées apparaîtront ici avec leur statut et le nom du vendeur."
          />
        </TabsContent>
      </Tabs>

      {/* Modal Création rapide client depuis la caisse */}
      <Dialog open={quickClientOpen} onOpenChange={setQuickClientOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nouveau client rapide</DialogTitle>
            <DialogDescription>
              Ajoutez ce client pour l&apos;associer immédiatement à la facture
              en cours.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium">
                Nom complet / Entreprise *
              </label>
              <Input
                value={qcNom}
                onChange={(e) => setQcNom(e.target.value)}
                placeholder="Ex. Ndong Paul"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Téléphone</label>
                <Input
                  value={qcTel}
                  onChange={(e) => setQcTel(e.target.value)}
                  placeholder="+241 06 XX XX XX"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">E-mail</label>
                <Input
                  type="email"
                  value={qcEmail}
                  onChange={(e) => setQcEmail(e.target.value)}
                  placeholder="client@exemple.ga"
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">
                Adresse (quartier / ville)
              </label>
              <Input
                value={qcAdresse}
                onChange={(e) => setQcAdresse(e.target.value)}
                placeholder="Libreville, Akanda"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="outline"
                onClick={() => setQuickClientOpen(false)}
              >
                Annuler
              </Button>
              <Button
                disabled={
                  qcNom.trim().length < 2 || quickClientMutation.isPending
                }
                onClick={() =>
                  quickClientMutation.mutate({
                    nom: qcNom.trim(),
                    telephone: qcTel.trim(),
                    email: qcEmail.trim(),
                    adresse: qcAdresse.trim(),
                  })
                }
              >
                Créer &amp; sélectionner
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Modal Détail Vente */}
      <Dialog
        open={selectedVenteId !== null}
        onOpenChange={(o) => !o && setSelectedVenteId(null)}
      >
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>Détail de la vente #{selectedVenteId}</DialogTitle>
            <DialogDescription>
              Reçu détaillé et traçabilité de l&apos;opération.
            </DialogDescription>
          </DialogHeader>
          {loadingDetail || !detailRes?.vente ? (
            <p className="py-6 text-sm text-slate-500">Chargement…</p>
          ) : (
            <div className="space-y-4 text-sm">
              <div className="grid grid-cols-2 gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3">
                <div>
                  <span className="text-xs text-slate-500">Date</span>
                  <p className="font-medium">
                    {formatDateTime(detailRes.vente.date)}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-slate-500">
                    Caissier / Vendeur
                  </span>
                  <p className="font-medium">
                    {detailRes.vente.employe_nom}
                    {detailRes.vente.employe_poste
                      ? ` (${detailRes.vente.employe_poste})`
                      : ""}
                  </p>
                </div>
                <div>
                  <span className="text-xs text-slate-500">Client</span>
                  <p className="font-medium">
                    {detailRes.vente.client_nom || "Client comptoir"}
                  </p>
                  {detailRes.vente.client_telephone && (
                    <p className="text-xs text-slate-500">
                      {detailRes.vente.client_telephone}
                    </p>
                  )}
                  {detailRes.vente.client_adresse && (
                    <p className="text-xs text-slate-500">
                      {detailRes.vente.client_adresse}
                    </p>
                  )}
                </div>
                <div>
                  <span className="text-xs text-slate-500">
                    Mode de paiement
                  </span>
                  <p className="font-medium">
                    {formatPaymentLabel(detailRes.vente.mode_paiement)}
                  </p>
                </div>
              </div>

              {detailRes.vente.statut === "annulee" && (
                <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-rose-600 dark:text-rose-300">
                  <p className="font-semibold">
                    Vente annulée par {detailRes.vente.annulee_par_nom}
                  </p>
                  <p className="text-xs mt-1">
                    Motif : {detailRes.vente.motif_annulation}
                  </p>
                </div>
              )}

              {detailRes.vente.note && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-3 text-xs text-slate-600 dark:text-slate-300">
                  <span className="font-semibold">Observation : </span>
                  {detailRes.vente.note}
                </div>
              )}

              <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-lg">
                {detailRes.vente.lignes?.map((l) => (
                  <div
                    key={l.id}
                    className="p-3 flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="font-medium">{l.article_nom}</p>
                      <p className="text-xs font-mono text-slate-500">
                        {l.article_reference} · {l.quantite} ×{" "}
                        {formatFCFA(l.prix_unitaire)}
                      </p>
                      {l.article_imei && (
                        <p className="text-[11px] font-mono text-slate-400">
                          Série / IMEI : {l.article_imei}
                        </p>
                      )}
                    </div>
                    <span className="font-semibold tabular-nums">
                      {formatFCFA(l.quantite * l.prix_unitaire)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="flex flex-col gap-1 text-right">
                <span className="text-xs text-slate-500 tabular-nums">
                  Remise : {formatFCFA(detailRes.vente.remise)}
                </span>
                <span className="font-display text-lg font-bold tabular-nums">
                  Total : {formatFCFA(detailRes.vente.total)}
                </span>
                {detailRes.vente.montant_recu !== null &&
                  detailRes.vente.montant_recu !== undefined && (
                    <span className="text-xs text-slate-500 tabular-nums">
                      Reçu : {formatFCFA(detailRes.vente.montant_recu)} ·
                      Monnaie rendue :{" "}
                      {formatFCFA(detailRes.vente.monnaie_rendue ?? 0)}
                    </span>
                  )}
                {isManager && detailRes.vente.benefice !== undefined && (
                  <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400 tabular-nums">
                    Bénéfice net : {formatFCFA(detailRes.vente.benefice)}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <Button
                  variant="outline"
                  onClick={() => setSelectedVenteId(null)}
                >
                  Fermer
                </Button>
                <Button
                  disabled={downloadingId === detailRes.vente.id}
                  onClick={() => void handleDownloadInvoice(detailRes.vente)}
                >
                  <FileDown className="h-4 w-4" />
                  {downloadingId === detailRes.vente.id
                    ? "Génération…"
                    : "Télécharger la facture (PDF)"}
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Modal Annulation (Patron / Gérant) */}
      <Dialog
        open={cancelTarget !== null}
        onOpenChange={(o) => !o && setCancelTarget(null)}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Annuler la vente #{cancelTarget?.id}</DialogTitle>
            <DialogDescription>
              Le stock des articles vendus sera automatiquement rétabli et
              l&apos;annulation sera tracée dans le journal d&apos;audit.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">
                Motif obligatoire (min. 5 caractères)
              </label>
              <Textarea
                value={cancelMotif}
                onChange={(e) => setCancelMotif(e.target.value)}
                placeholder="Ex. Client a changé pour le modèle 256Go"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCancelTarget(null)}>
                Fermer
              </Button>
              <Button
                variant="destructive"
                disabled={
                  cancelMotif.trim().length < 5 || cancelSaleMutation.isPending
                }
                onClick={() =>
                  cancelTarget &&
                  cancelSaleMutation.mutate({
                    id: cancelTarget.id,
                    motif: cancelMotif,
                  })
                }
              >
                Confirmer l&apos;annulation
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
