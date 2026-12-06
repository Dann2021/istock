import { Button } from "@/src/components/ui/button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/src/components/ui/card";
import { useAuth } from "@/src/contexts/AuthContext";
import { api, ApiError } from "@/src/lib/api";
import { downloadSaleInvoicePdf } from "@/src/lib/invoicePdf";
import {
  formatDateTime,
  formatFCFA,
  formatPaymentLabel,
  formatRoleLabel,
  pluralizeFr,
} from "@/src/lib/utils";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  CreditCard,
  FileDown,
  Package2,
  ShoppingCart,
  TrendingUp,
} from "lucide-react";
import React from "react";
import { useNavigate } from "react-router-dom";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { toast } from "sonner";

// fonction pour afficher un message en fonction de l'heure de la journée
const getGreetingMessage = () => {
  const currentHour = new Date().getHours();

  if (currentHour >= 5 && currentHour < 12) return "Bonjour";
  if (currentHour >= 12 && currentHour < 18) return "Bon après-midi";
  return "Bonsoir";
};

export const DashboardPage: React.FC = () => {
  const { user, magasin } = useAuth();
  const navigate = useNavigate();
  const isManager = user?.role === "patron" || user?.role === "gerant";
  const [downloadingId, setDownloadingId] = React.useState<number | null>(null);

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
          : "Impossible de générer la facture PDF.",
      );
    } finally {
      setDownloadingId(null);
    }
  };

  const { data, isLoading, error } = useQuery({
    queryKey: ["dashboard"],
    queryFn: api.dashboard,
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-28 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 animate-pulse"
            />
          ))}
        </div>
        <div className="h-72 rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 animate-pulse" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <Card>
        <CardContent className="p-6 text-rose-500">
          Impossible de charger les indicateurs du tableau de bord.
        </CardContent>
      </Card>
    );
  }

  const totalPaiements =
    data.repartition_paiements?.reduce((acc, item) => acc + item.total, 0) ?? 0;

  return (
    <div className="space-y-6">
      <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight">
        {getGreetingMessage()} {user?.nom}
      </h2>
      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {isManager ? "Chiffre d'affaires du jour" : "Mes ventes du jour"}
            </p>
            <p className="mt-2 font-display text-2xl font-bold tabular-nums">
              {formatFCFA(data.ca_jour)}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
              Semaine : {formatFCFA(data.ca_semaine)}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {isManager ? "Chiffre d'affaires du mois" : "Mes ventes du mois"}
            </p>
            <p className="mt-2 font-display text-2xl font-bold tabular-nums">
              {formatFCFA(data.ca_mois)}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Ventes validées uniquement
            </p>
          </CardContent>
        </Card>

        {isManager ? (
          <Card>
            <CardContent className="p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Bénéfice brut cumulé
              </p>
              <p className="mt-2 font-display text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
                {formatFCFA(data.benefice_total ?? 0)}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                Net mois : {formatFCFA(data.benefice_net_mois ?? 0)} (Dépenses :{" "}
                {formatFCFA(data.depenses_mois ?? 0)})
              </p>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardContent className="p-5">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Accès rapide caisse
              </p>
              <p className="mt-2 text-sm text-slate-600 dark:text-slate-300">
                Enregistrez une vente comptoir ou consultez le stock disponible.
              </p>
              <Button
                size="sm"
                className="mt-3"
                onClick={() => navigate("/ventes")}
              >
                <ShoppingCart className="h-3.5 w-3.5" />
                Ouvrir la caisse
              </Button>
            </CardContent>
          </Card>
        )}

        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Alertes de stock bas
            </p>
            <p className="mt-2 font-display text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
              {pluralizeFr(data.articles_stock_bas.length, "article")}
            </p>
            <button
              type="button"
              onClick={() => navigate("/articles")}
              className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#4f6bff] hover:underline cursor-pointer"
            >
              Consulter le stock <ArrowRight className="h-3 w-3" />
            </button>
          </CardContent>
        </Card>
      </div>

      {/* Valorisation du stock & Modes de paiement (patron/gérant) */}
      {isManager && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Valorisation du stock</CardTitle>
              <Package2 className="h-4 w-4 text-[#4f6bff]" />
            </CardHeader>
            <CardContent className="grid sm:grid-cols-3 gap-3">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Coût d&apos;achat
                </p>
                <p className="mt-1 font-display text-sm xl:text-base font-bold tabular-nums whitespace-nowrap">
                  {formatFCFA(data.valeur_stock_achat ?? 0)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Valeur de vente
                </p>
                <p className="mt-1 font-display text-sm xl:text-base font-bold text-[#4f6bff] tabular-nums whitespace-nowrap">
                  {formatFCFA(data.valeur_stock_vente ?? 0)}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 min-w-0">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Marge potentielle
                </p>
                <p className="mt-1 font-display text-sm xl:text-base font-bold text-emerald-600 dark:text-emerald-400 tabular-nums whitespace-nowrap">
                  {formatFCFA(
                    (data.valeur_stock_vente ?? 0) -
                      (data.valeur_stock_achat ?? 0),
                  )}
                </p>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Répartition des encaissements</CardTitle>
              <CreditCard className="h-4 w-4 text-[#4f6bff]" />
            </CardHeader>
            <CardContent className="space-y-3">
              {!data.repartition_paiements ||
              data.repartition_paiements.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Aucun encaissement validé.
                </p>
              ) : (
                data.repartition_paiements.map((pm) => {
                  const pct =
                    totalPaiements > 0
                      ? Math.round((pm.total / totalPaiements) * 100)
                      : 0;
                  return (
                    <div key={pm.mode} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium">
                          {formatPaymentLabel(pm.mode)} (
                          {pluralizeFr(pm.nb_ventes, "vente")})
                        </span>
                        <span className="font-semibold tabular-nums">
                          {formatFCFA(pm.total)} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-[#4f6bff]"
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Graphique & Top vendeurs (patron/gérant) */}
      {isManager && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <Card className="lg:col-span-2">
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Évolution des ventes</CardTitle>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Recettes journalières validées en FCFA
                </p>
              </div>
              <TrendingUp className="h-4 w-4 text-[#4f6bff]" />
            </CardHeader>
            <CardContent>
              {data.graphique_ventes && data.graphique_ventes.length > 0 ? (
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={data.graphique_ventes}
                      margin={{ top: 8, right: 4, left: -8, bottom: 0 }}
                    >
                      <CartesianGrid
                        vertical={false}
                        stroke="var(--border-hairline)"
                      />
                      <XAxis
                        dataKey="jour"
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 12, fill: "var(--text-muted)" }}
                        tickFormatter={(d) =>
                          String(d).slice(5).split("-").reverse().join("/")
                        }
                      />
                      <YAxis
                        width={44}
                        tickLine={false}
                        axisLine={false}
                        tick={{ fontSize: 11, fill: "var(--text-muted)" }}
                        tickFormatter={(v) =>
                          `${Math.round(Number(v) / 1000)}k`
                        }
                      />
                      <Tooltip
                        cursor={{
                          fill: "color-mix(in srgb, var(--primary) 10%, transparent)",
                        }}
                        labelFormatter={(d) =>
                          String(d).split("-").reverse().join("/")
                        }
                        formatter={(value: unknown) => [
                          formatFCFA(Number(value)),
                          "CA",
                        ]}
                        contentStyle={{
                          backgroundColor: "var(--bg-surface)",
                          border: "1px solid var(--border-hairline)",
                          borderRadius: "8px",
                          color: "var(--text-main)",
                          fontSize: "12px",
                        }}
                      />
                      <Bar
                        dataKey="ca"
                        fill="var(--primary)"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={48}
                        isAnimationActive={false}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <p className="py-16 text-center text-sm text-slate-500">
                  Aucune vente enregistrée sur la période.
                </p>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Classement des vendeurs</CardTitle>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Cliquez pour ouvrir la traçabilité employé
              </p>
            </CardHeader>
            <CardContent className="space-y-3">
              {data.classement_employes?.map((emp) => (
                <button
                  key={emp.id}
                  type="button"
                  onClick={() => navigate(`/tracabilite?employe=${emp.id}`)}
                  className="w-full flex items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 text-left hover:border-[#4f6bff] transition-colors dark:border-slate-800 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{emp.nom}</p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {formatRoleLabel(emp.role)} ·{" "}
                      {pluralizeFr(emp.nb_ventes, "vente")}
                    </p>
                  </div>
                  <span className="text-sm font-semibold tabular-nums whitespace-nowrap">
                    {formatFCFA(emp.ca)}
                  </span>
                </button>
              ))}
            </CardContent>
          </Card>
        </div>
      )}

      {/* Ventes récentes & Alertes */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>
              {isManager
                ? "Dernières opérations de vente"
                : "Mes dernières ventes"}
            </CardTitle>
            <Button
              variant="outline"
              size="sm"
              onClick={() => navigate("/ventes")}
            >
              Voir tout
            </Button>
          </CardHeader>
          <CardContent>
            {data.ventes_recentes.length === 0 ? (
              <p className="text-sm text-slate-500 py-4">
                Aucune vente enregistrée.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {data.ventes_recentes.map((v) => (
                  <div
                    key={v.id}
                    className="py-2.5 flex items-center justify-between gap-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="font-medium truncate">
                        Vente #{v.id} · {v.employe_nom}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {formatDateTime(v.date)} ·{" "}
                        {formatPaymentLabel(v.mode_paiement)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2.5 shrink-0">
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
                        aria-label={`Télécharger facture vente #${v.id}`}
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
          </CardContent>
        </Card>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Stock critique sous seuil d&apos;alerte</CardTitle>
            </CardHeader>
            <CardContent>
              {data.articles_stock_bas.length === 0 ? (
                <p className="text-sm text-slate-500">
                  Tous les niveaux de stock sont confortables.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-slate-800">
                  {data.articles_stock_bas.map((art) => (
                    <div
                      key={art.id}
                      className="py-2.5 flex items-center justify-between text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-medium truncate">{art.nom}</p>
                        <p className="text-xs font-mono text-slate-500">
                          {art.reference}
                        </p>
                      </div>
                      <span className="tabular-nums font-semibold text-amber-600 dark:text-amber-400">
                        {art.quantite} / {art.seuil_alerte} min
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {isManager &&
            data.alertes_anomalies &&
            data.alertes_anomalies.length > 0 && (
              <Card>
                <CardHeader className="flex flex-row items-center gap-2">
                  <AlertTriangle className="h-4 w-4 text-amber-500" />
                  <CardTitle>
                    Ventes annulées &amp; remises importantes
                  </CardTitle>
                </CardHeader>
                <CardContent className="divide-y divide-slate-200 dark:divide-slate-800">
                  {data.alertes_anomalies.map((al) => (
                    <div
                      key={al.id}
                      className="py-2.5 flex items-center justify-between gap-3 text-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-medium">
                          Vente #{al.id} · {al.employe_nom}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                          {al.statut === "annulee"
                            ? `Annulée : ${al.motif_annulation}`
                            : `Remise accordée : ${formatFCFA(al.remise)}`}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => navigate(`/tracabilite?vente=${al.id}`)}
                      >
                        Inspecter
                      </Button>
                    </div>
                  ))}
                </CardContent>
              </Card>
            )}
        </div>
      </div>
    </div>
  );
};
