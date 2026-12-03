import React, { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Lock, Search } from 'lucide-react';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Input } from '@/src/components/ui/input';
import { NativeSelect } from '@/src/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/src/components/ui/tabs';
import { api } from '@/src/lib/api';
import { formatActionLabel, formatDateTime, formatFCFA, formatPaymentLabel } from '@/src/lib/utils';

export const TraceabilityPage: React.FC = () => {
  const [searchParams] = useSearchParams();
  const initialEmp = searchParams.get('employe') || '';
  const initialArt = searchParams.get('article') || '';
  const initialVente = searchParams.get('vente') || '';

  const [tab, setTab] = useState<'article' | 'employe' | 'vente' | 'journal'>(
    initialEmp ? 'employe' : initialVente ? 'vente' : initialArt ? 'article' : 'article'
  );

  const [selectedArticleId, setSelectedArticleId] = useState<string>(initialArt);
  const [selectedEmployeId, setSelectedEmployeId] = useState<string>(initialEmp);
  const [empDebut, setEmpDebut] = useState('');
  const [empFin, setEmpFin] = useState('');
  const [selectedVenteId, setSelectedVenteId] = useState<string>(initialVente);

  const [journalAction, setJournalAction] = useState('');
  const [journalEntite, setJournalEntite] = useState('');
  const [journalPage, setJournalPage] = useState(1);

  const { data: articlesRes } = useQuery({
    queryKey: ['articles', 'trace'],
    queryFn: () => api.listArticles(),
  });
  const { data: dashRes } = useQuery({
    queryKey: ['dashboard', 'trace-emps'],
    queryFn: api.dashboard,
  });

  useEffect(() => {
    if (!selectedArticleId && articlesRes?.articles[0]) {
      setSelectedArticleId(String(articlesRes.articles[0].id));
    }
  }, [articlesRes, selectedArticleId]);

  useEffect(() => {
    if (!selectedEmployeId && dashRes?.classement_employes?.[0]) {
      setSelectedEmployeId(String(dashRes.classement_employes[0].id));
    }
  }, [dashRes, selectedEmployeId]);

  const { data: traceArt, isLoading: loadingArt } = useQuery({
    queryKey: ['trace-article', selectedArticleId],
    queryFn: () => api.tracabiliteArticle(Number(selectedArticleId)),
    enabled: Boolean(selectedArticleId) && tab === 'article',
  });

  const { data: traceEmp, isLoading: loadingEmp } = useQuery({
    queryKey: ['trace-employe', selectedEmployeId, empDebut, empFin],
    queryFn: () =>
      api.tracabiliteEmploye(Number(selectedEmployeId), {
        debut: empDebut || undefined,
        fin: empFin || undefined,
      }),
    enabled: Boolean(selectedEmployeId) && tab === 'employe',
  });

  const { data: traceVente, isLoading: loadingVente } = useQuery({
    queryKey: ['trace-vente', selectedVenteId],
    queryFn: () => api.tracabiliteVente(Number(selectedVenteId)),
    enabled: Boolean(selectedVenteId) && Number(selectedVenteId) > 0 && tab === 'vente',
  });

  const { data: journalRes, isLoading: loadingJournal } = useQuery({
    queryKey: ['journal', journalAction, journalEntite, journalPage],
    queryFn: () =>
      api.listJournal({
        action: journalAction || undefined,
        entite: journalEntite || undefined,
        page: journalPage,
        limite: 25,
      }),
    enabled: tab === 'journal',
  });

  return (
    <div className="space-y-6">
      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <TabsList className="flex-wrap">
          <TabsTrigger value="article">Par Article</TabsTrigger>
          <TabsTrigger value="employe">Par Employé</TabsTrigger>
          <TabsTrigger value="vente">Par Vente</TabsTrigger>
          <TabsTrigger value="journal">Journal d&apos;audit immuable</TabsTrigger>
        </TabsList>

        {/* TAB 1: PAR ARTICLE */}
        <TabsContent value="article" className="space-y-4">
          <div className="max-w-md space-y-1">
            <label className="text-xs font-medium text-slate-500">
              Quel employé a vendu cet article ?
            </label>
            <NativeSelect
              value={selectedArticleId}
              onChange={(e) => setSelectedArticleId(e.target.value)}
            >
              {articlesRes?.articles.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.nom} ({a.reference})
                </option>
              ))}
            </NativeSelect>
          </div>

          {loadingArt || !traceArt ? (
            <p className="text-sm text-slate-500">Chargement de l&apos;historique article…</p>
          ) : (
            <div className="grid lg:grid-cols-2 gap-6">
              <Card>
                <CardHeader>
                  <CardTitle>Ventes liées ({traceArt.ventes.length})</CardTitle>
                </CardHeader>
                <CardContent className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {traceArt.ventes.length === 0 ? (
                    <p className="text-slate-500 py-4">Cet article n&apos;a jamais été vendu.</p>
                  ) : (
                    traceArt.ventes.map((v, idx) => (
                      <div key={idx} className="py-2.5 flex items-center justify-between gap-3">
                        <div>
                          <p className="font-medium">
                            Vente #{v.vente_id} · Vendu par {v.employe_nom}
                          </p>
                          <p className="text-xs text-slate-500">
                            {formatDateTime(v.date)} · Client : {v.client_nom || 'Comptoir'} ·{' '}
                            {formatPaymentLabel(v.mode_paiement)}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold tabular-nums">
                            {v.quantite} × {formatFCFA(v.prix_unitaire)}
                          </p>
                          <p
                            className={
                              v.statut === 'annulee' ? 'text-xs text-rose-500' : 'text-xs text-emerald-500'
                            }
                          >
                            {v.statut === 'annulee' ? 'Annulée' : 'Validée'}
                          </p>
                        </div>
                      </div>
                    ))
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Mouvements de stock ({traceArt.mouvements.length})</CardTitle>
                </CardHeader>
                <CardContent className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {traceArt.mouvements.map((m) => (
                    <div key={m.id} className="py-2.5 flex items-center justify-between gap-3">
                      <div>
                        <p className="font-medium capitalize">
                          {m.type} · {m.employe_nom}
                        </p>
                        <p className="text-xs text-slate-500">
                          {formatDateTime(m.date)} · {m.motif}
                        </p>
                      </div>
                      <span
                        className={
                          m.quantite >= 0
                            ? 'font-semibold tabular-nums text-emerald-500'
                            : 'font-semibold tabular-nums text-rose-500'
                        }
                      >
                        {m.quantite > 0 ? `+${m.quantite}` : m.quantite}
                      </span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          )}
        </TabsContent>

        {/* TAB 2: PAR EMPLOYÉ */}
        <TabsContent value="employe" className="space-y-4">
          <div className="flex flex-wrap gap-3 items-end">
            <div className="w-64 space-y-1">
              <label className="text-xs font-medium text-slate-500">
                Qu&apos;a vendu cet employé ?
              </label>
              <NativeSelect
                value={selectedEmployeId}
                onChange={(e) => setSelectedEmployeId(e.target.value)}
              >
                {dashRes?.classement_employes?.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.nom} ({e.role})
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-500">Du</label>
              <Input type="date" value={empDebut} onChange={(e) => setEmpDebut(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-500">Au</label>
              <Input type="date" value={empFin} onChange={(e) => setEmpFin(e.target.value)} />
            </div>
          </div>

          {loadingEmp || !traceEmp ? (
            <p className="text-sm text-slate-500">Chargement de la fiche employé…</p>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <Card>
                  <CardContent className="p-4">
                    <p className="text-xs text-slate-500">Ventes validées</p>
                    <p className="font-display text-xl font-bold tabular-nums mt-1">
                      {traceEmp.resume.nb_ventes_validees}
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-4">
                    <p className="text-xs text-slate-500">Chiffre d&apos;affaires</p>
                    <p className="font-display text-xl font-bold tabular-nums mt-1">
                      {formatFCFA(traceEmp.resume.chiffre_affaires)}
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-4">
                    <p className="text-xs text-slate-500">Remises accordées</p>
                    <p className="font-display text-xl font-bold tabular-nums mt-1">
                      {formatFCFA(traceEmp.resume.total_remises)}
                    </p>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-4">
                    <p className="text-xs text-slate-500">Annulations effectuées</p>
                    <p className="font-display text-xl font-bold tabular-nums mt-1 text-rose-500">
                      {traceEmp.annulations_effectuees.length}
                    </p>
                  </CardContent>
                </Card>
              </div>

              <div className="grid lg:grid-cols-2 gap-6">
                <Card>
                  <CardHeader>
                    <CardTitle>Articles vendus par {traceEmp.employe.nom}</CardTitle>
                  </CardHeader>
                  <CardContent className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                    {traceEmp.articles_vendus.length === 0 ? (
                      <p className="text-slate-500 py-4">Aucune vente sur cette période.</p>
                    ) : (
                      traceEmp.articles_vendus.map((a) => (
                        <div key={a.id} className="py-2.5 flex justify-between">
                          <span>
                            {a.nom} <span className="font-mono text-xs text-slate-500">({a.reference})</span>
                          </span>
                          <span className="font-semibold tabular-nums">
                            {a.total_quantite} u. · {formatFCFA(a.total_ca)}
                          </span>
                        </div>
                      ))
                    )}
                  </CardContent>
                </Card>

                <Card>
                  <CardHeader>
                    <CardTitle>Articles jamais vendus par cet employé</CardTitle>
                  </CardHeader>
                  <CardContent className="divide-y divide-slate-200 dark:divide-slate-800 text-sm max-h-80 overflow-y-auto">
                    {traceEmp.articles_jamais_vendus.map((a) => (
                      <div key={a.id} className="py-2 flex justify-between">
                        <span>{a.nom}</span>
                        <span className="text-xs font-mono text-slate-500">Stock : {a.quantite}</span>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </div>
            </div>
          )}
        </TabsContent>

        {/* TAB 3: PAR VENTE */}
        <TabsContent value="vente" className="space-y-4">
          <div className="flex gap-2 max-w-xs items-center">
            <Search className="h-4 w-4 text-slate-400" />
            <Input
              type="number"
              min={1}
              value={selectedVenteId}
              onChange={(e) => setSelectedVenteId(e.target.value)}
              placeholder="N° de vente (ex. 1, 2, 3)"
            />
          </div>

          {loadingVente ? (
            <p className="text-sm text-slate-500">Recherche…</p>
          ) : !traceVente ? (
            <p className="text-sm text-slate-500">
              Saisissez un numéro de vente pour consulter ses mouvements de stock et son historique d&apos;audit.
            </p>
          ) : (
            <div className="grid lg:grid-cols-2 gap-6">
              <Card>
                <CardHeader>
                  <CardTitle>
                    Vente #{traceVente.vente.id} · {traceVente.vente.employe_nom}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <p>Date : {formatDateTime(traceVente.vente.date)}</p>
                  <p>Total : {formatFCFA(traceVente.vente.total)}</p>
                  <p>Statut : {traceVente.vente.statut}</p>
                  {traceVente.vente.motif_annulation && (
                    <p className="text-rose-500">
                      Motif annulation : {traceVente.vente.motif_annulation}
                    </p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader>
                  <CardTitle>Mouvements associés</CardTitle>
                </CardHeader>
                <CardContent className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
                  {traceVente.mouvements.map((m) => (
                    <div key={m.id} className="py-2 flex justify-between">
                      <span>
                        {m.article_nom} ({m.type}) · {m.motif}
                      </span>
                      <span className="font-semibold tabular-nums">
                        {m.quantite > 0 ? `+${m.quantite}` : m.quantite}
                      </span>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          )}
        </TabsContent>

        {/* TAB 4: JOURNAL IMMUABLE */}
        <TabsContent value="journal" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2">
              <NativeSelect
                className="w-40"
                value={journalAction}
                onChange={(e) => {
                  setJournalAction(e.target.value);
                  setJournalPage(1);
                }}
              >
                <option value="">Toutes actions</option>
                <option value="creation">Création</option>
                <option value="modification">Modification</option>
                <option value="annulation">Annulation</option>
                <option value="suppression">Suppression</option>
                <option value="connexion">Connexion</option>
              </NativeSelect>
              <NativeSelect
                className="w-40"
                value={journalEntite}
                onChange={(e) => {
                  setJournalEntite(e.target.value);
                  setJournalPage(1);
                }}
              >
                <option value="">Toutes entités</option>
                <option value="vente">Vente</option>
                <option value="article">Article</option>
                <option value="achat">Achat</option>
                <option value="depense">Dépense</option>
                <option value="employe">Employé</option>
                <option value="licence">Licence</option>
                <option value="utilisateur">Connexion</option>
              </NativeSelect>
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs text-slate-500">
              <Lock className="h-3.5 w-3.5" />
              Journal en lecture seule — modification et suppression impossibles
            </span>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800">
            {loadingJournal ? (
              <p className="p-6 text-sm text-slate-500">Chargement du journal…</p>
            ) : (journalRes?.items.length ?? 0) === 0 ? (
              <p className="p-6 text-sm text-slate-500">Aucune entrée correspondante.</p>
            ) : (
              journalRes?.items.map((item) => (
                <div key={item.id} className="p-4 space-y-1.5 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">
                      {formatActionLabel(item.action)} · {item.entite}
                      {item.entite_id ? ` #${item.entite_id}` : ''}
                    </span>
                    <span className="text-xs text-slate-500 tabular-nums">
                      {formatDateTime(item.date_heure)} · {item.employe_nom || 'Système'}
                    </span>
                  </div>
                  {(item.anciennes_valeurs || item.nouvelles_valeurs) && (
                    <div className="grid sm:grid-cols-2 gap-2 text-xs font-mono">
                      {item.anciennes_valeurs && (
                        <div className="rounded bg-slate-100 dark:bg-slate-950 p-2 text-slate-600 dark:text-slate-400 overflow-x-auto">
                          Avant : {JSON.stringify(item.anciennes_valeurs)}
                        </div>
                      )}
                      {item.nouvelles_valeurs && (
                        <div className="rounded bg-slate-100 dark:bg-slate-950 p-2 text-slate-700 dark:text-slate-300 overflow-x-auto">
                          Après : {JSON.stringify(item.nouvelles_valeurs)}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          {journalRes && journalRes.total > journalRes.limite && (
            <div className="flex items-center justify-end gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={journalPage <= 1}
                onClick={() => setJournalPage((p) => p - 1)}
              >
                Précédent
              </Button>
              <span className="text-xs text-slate-500 tabular-nums">
                Page {journalPage} / {Math.ceil(journalRes.total / journalRes.limite)}
              </span>
              <Button
                size="sm"
                variant="outline"
                disabled={journalPage * journalRes.limite >= journalRes.total}
                onClick={() => setJournalPage((p) => p + 1)}
              >
                Suivant
              </Button>
            </div>
          )}
        </TabsContent>
      </Tabs>
    </div>
  );
};
