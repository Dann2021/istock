import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Pencil, Plus, Trash2, Truck, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/src/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { Input } from '@/src/components/ui/input';
import { NativeSelect } from '@/src/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/src/components/ui/tabs';
import { useAuth } from '@/src/contexts/AuthContext';
import { api, ApiError } from '@/src/lib/api';
import type { Fournisseur } from '@/src/lib/types';
import { formatDateTime, formatFCFA } from '@/src/lib/utils';

interface PurchaseDraftLine {
  article_id: number;
  quantite: number;
  prix_achat: number;
}

export const PurchasesPage: React.FC = () => {
  const { licence } = useAuth();
  const queryClient = useQueryClient();
  const readOnly = Boolean(licence?.lecture_seule);

  const [tab, setTab] = useState<'achats' | 'fournisseurs'>('achats');
  const [purchaseOpen, setPurchaseOpen] = useState(false);
  const [fournisseurId, setFournisseurId] = useState('');
  const [purchaseStatut, setPurchaseStatut] = useState<'recu' | 'en_attente'>('recu');
  const [lines, setLines] = useState<PurchaseDraftLine[]>([]);

  const [supNom, setSupNom] = useState('');
  const [supTel, setSupTel] = useState('');
  const [supAdr, setSupAdr] = useState('');

  const [editSup, setEditSup] = useState<Fournisseur | null>(null);
  const [editSupNom, setEditSupNom] = useState('');
  const [editSupTel, setEditSupTel] = useState('');
  const [editSupAdr, setEditSupAdr] = useState('');

  const { data: achatsRes, isLoading } = useQuery({
    queryKey: ['achats'],
    queryFn: api.listAchats,
  });
  const { data: fournisseursRes } = useQuery({
    queryKey: ['fournisseurs'],
    queryFn: api.listFournisseurs,
  });
  const { data: articlesRes } = useQuery({
    queryKey: ['articles'],
    queryFn: () => api.listArticles(),
  });

  const createPurchase = useMutation({
    mutationFn: api.createAchat,
    onSuccess: (res) => {
      toast.success(
        res.achat.statut === 'recu'
          ? 'Achat réceptionné et stock mis à jour.'
          : 'Commande fournisseur enregistrée en attente de livraison.'
      );
      setPurchaseOpen(false);
      setLines([]);
      setPurchaseStatut('recu');
      void queryClient.invalidateQueries({ queryKey: ['achats'] });
      void queryClient.invalidateQueries({ queryKey: ['articles'] });
      void queryClient.invalidateQueries({ queryKey: ['mouvements'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Erreur lors de l'achat.");
    },
  });

  const receivePurchase = useMutation({
    mutationFn: api.recevoirAchat,
    onSuccess: () => {
      toast.success('Livraison réceptionnée et ajoutée au stock.');
      void queryClient.invalidateQueries({ queryKey: ['achats'] });
      void queryClient.invalidateQueries({ queryKey: ['articles'] });
      void queryClient.invalidateQueries({ queryKey: ['mouvements'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Erreur lors de la réception.');
    },
  });

  const cancelPurchase = useMutation({
    mutationFn: api.annulerAchat,
    onSuccess: () => {
      toast.success('Commande en attente annulée.');
      void queryClient.invalidateQueries({ queryKey: ['achats'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Erreur lors de l'annulation.");
    },
  });

  const createSupplier = useMutation({
    mutationFn: api.createFournisseur,
    onSuccess: () => {
      toast.success('Fournisseur enregistré.');
      setSupNom('');
      setSupTel('');
      setSupAdr('');
      void queryClient.invalidateQueries({ queryKey: ['fournisseurs'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Erreur fournisseur.');
    },
  });

  const updateSupplier = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload: { nom: string; telephone?: string; adresse?: string };
    }) => api.updateFournisseur(id, payload),
    onSuccess: () => {
      toast.success('Fournisseur mis à jour.');
      setEditSup(null);
      void queryClient.invalidateQueries({ queryKey: ['fournisseurs'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Erreur modification fournisseur.');
    },
  });

  const openPurchaseModal = () => {
    const firstArt = articlesRes?.articles[0];
    setPurchaseStatut('recu');
    setLines(
      firstArt
        ? [{ article_id: firstArt.id, quantite: 1, prix_achat: firstArt.prix_achat ?? 0 }]
        : []
    );
    setPurchaseOpen(true);
  };

  const totalDraft = lines.reduce((acc, l) => acc + l.quantite * l.prix_achat, 0);

  const formatAchatStatut = (statut: string) => {
    if (statut === 'recu') return { label: 'Reçu', cls: 'text-emerald-600 dark:text-emerald-400' };
    if (statut === 'en_attente') return { label: 'En attente', cls: 'text-amber-600 dark:text-amber-400' };
    return { label: 'Annulé', cls: 'text-rose-500' };
  };

  return (
    <div className="space-y-6">
      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="achats">Approvisionnements</TabsTrigger>
            <TabsTrigger value="fournisseurs">Fournisseurs</TabsTrigger>
          </TabsList>

          {!readOnly && tab === 'achats' && (
            <Button onClick={openPurchaseModal}>
              <Plus className="h-4 w-4" />
              Nouvel achat stock
            </Button>
          )}
        </div>

        <TabsContent value="achats" className="space-y-4">
          {isLoading ? (
            <p className="text-sm text-slate-500">Chargement des achats…</p>
          ) : (achatsRes?.achats.length ?? 0) === 0 ? (
            <Card>
              <CardContent className="p-8 text-center text-sm text-slate-500">
                Aucun achat fournisseur enregistré.
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-3">
              {achatsRes?.achats.map((ach) => {
                const stInfo = formatAchatStatut(ach.statut);
                return (
                  <Card key={ach.id}>
                    <CardContent className="p-5 flex flex-col gap-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div>
                          <p className="font-display font-semibold">
                            Achat #{ach.id} · {ach.fournisseur_nom || 'Fournisseur libre'}
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            {formatDateTime(ach.date)} · Enregistré par {ach.employe_nom}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          <div className="text-right">
                            <p className="font-display text-lg font-bold tabular-nums">
                              {formatFCFA(ach.total)}
                            </p>
                            <p className={`text-xs font-medium uppercase ${stInfo.cls}`}>
                              {stInfo.label}
                            </p>
                          </div>
                          {ach.statut === 'en_attente' && !readOnly && (
                            <div className="flex items-center gap-1.5">
                              <Button
                                size="sm"
                                disabled={receivePurchase.isPending}
                                onClick={() => receivePurchase.mutate(ach.id)}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Réceptionner
                              </Button>
                              <Button
                                size="sm"
                                variant="destructive"
                                disabled={cancelPurchase.isPending}
                                onClick={() => cancelPurchase.mutate(ach.id)}
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Annuler
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                      {ach.lignes && ach.lignes.length > 0 && (
                        <div className="border-t border-slate-200 dark:border-slate-800 pt-2.5 grid sm:grid-cols-2 gap-2 text-xs">
                          {ach.lignes.map((l) => (
                            <div
                              key={l.id}
                              className="flex items-center justify-between rounded-md bg-slate-50 dark:bg-slate-950 px-3 py-2"
                            >
                              <span className="truncate font-medium">{l.article_nom}</span>
                              <span className="tabular-nums text-slate-500">
                                {l.quantite} × {formatFCFA(l.prix_achat)}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                    </CardContent>
                  </Card>
                );
              })}
            </div>
          )}
        </TabsContent>

        <TabsContent value="fournisseurs" className="space-y-6">
          {!readOnly && (
            <Card>
              <CardHeader>
                <CardTitle>Ajouter un fournisseur</CardTitle>
              </CardHeader>
              <CardContent className="grid sm:grid-cols-4 gap-3 items-end">
                <div className="space-y-1">
                  <label className="text-xs font-medium">Nom</label>
                  <Input
                    value={supNom}
                    onChange={(e) => setSupNom(e.target.value)}
                    placeholder="Gabon Mobile Import"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Téléphone</label>
                  <Input
                    value={supTel}
                    onChange={(e) => setSupTel(e.target.value)}
                    placeholder="+241 01 74 22 33"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-medium">Adresse</label>
                  <Input
                    value={supAdr}
                    onChange={(e) => setSupAdr(e.target.value)}
                    placeholder="Libreville / Port-Gentil"
                  />
                </div>
                <Button
                  disabled={supNom.trim().length < 2 || createSupplier.isPending}
                  onClick={() =>
                    createSupplier.mutate({
                      nom: supNom.trim(),
                      telephone: supTel.trim(),
                      adresse: supAdr.trim(),
                    })
                  }
                >
                  <Truck className="h-4 w-4" />
                  Ajouter
                </Button>
              </CardContent>
            </Card>
          )}

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {fournisseursRes?.fournisseurs.map((f) => (
              <Card key={f.id}>
                <CardContent className="p-4 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-sm truncate">{f.nom}</p>
                    <p className="text-xs text-slate-500 mt-1">{f.telephone || 'Sans téléphone'}</p>
                    <p className="text-xs text-slate-500">{f.adresse || 'Sans adresse'}</p>
                  </div>
                  {!readOnly && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        aria-label={`Modifier ${f.nom}`}
                        onClick={() => {
                          setEditSup(f);
                          setEditSupNom(f.nom);
                          setEditSupTel(f.telephone ?? '');
                          setEditSupAdr(f.adresse ?? '');
                        }}
                        className="text-slate-500 hover:text-[#4f6bff] cursor-pointer"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        aria-label={`Supprimer ${f.nom}`}
                        onClick={async () => {
                          await api.deleteFournisseur(f.id);
                          toast.success('Fournisseur supprimé.');
                          void queryClient.invalidateQueries({ queryKey: ['fournisseurs'] });
                        }}
                        className="text-rose-500 hover:text-rose-400 cursor-pointer"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </TabsContent>
      </Tabs>

      <Dialog open={purchaseOpen} onOpenChange={setPurchaseOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Nouvel approvisionnement fournisseur</DialogTitle>
            <DialogDescription>
              Enregistrez une réception immédiate (stock mis à jour) ou une commande en attente de livraison.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Fournisseur</label>
                <NativeSelect
                  value={fournisseurId}
                  onChange={(e) => setFournisseurId(e.target.value)}
                >
                  <option value="">Fournisseur comptoir / non spécifié</option>
                  {fournisseursRes?.fournisseurs.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.nom}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Statut de la livraison</label>
                <NativeSelect
                  value={purchaseStatut}
                  onChange={(e) => setPurchaseStatut(e.target.value as 'recu' | 'en_attente')}
                >
                  <option value="recu">Reçu immédiatement (entrée en stock)</option>
                  <option value="en_attente">Commande en attente de livraison</option>
                </NativeSelect>
              </div>
            </div>

            <div className="space-y-2">
              {lines.map((line, idx) => (
                <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                  <div className="col-span-6">
                    <NativeSelect
                      value={line.article_id}
                      onChange={(e) => {
                        const aid = Number(e.target.value);
                        const art = articlesRes?.articles.find((a) => a.id === aid);
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx
                              ? { ...l, article_id: aid, prix_achat: art?.prix_achat ?? l.prix_achat }
                              : l
                          )
                        );
                      }}
                    >
                      {articlesRes?.articles.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.nom} ({a.reference})
                        </option>
                      ))}
                    </NativeSelect>
                  </div>
                  <div className="col-span-2">
                    <Input
                      type="number"
                      min={1}
                      value={line.quantite}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, quantite: Math.max(1, Number(e.target.value)) } : l
                          )
                        )
                      }
                    />
                  </div>
                  <div className="col-span-3">
                    <Input
                      type="number"
                      min={0}
                      value={line.prix_achat}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((l, i) =>
                            i === idx ? { ...l, prix_achat: Math.max(0, Number(e.target.value)) } : l
                          )
                        )
                      }
                    />
                  </div>
                  <div className="col-span-1 text-right">
                    <button
                      type="button"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                      className="text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  const first = articlesRes?.articles[0];
                  if (first) {
                    setLines((prev) => [
                      ...prev,
                      { article_id: first.id, quantite: 1, prix_achat: first.prix_achat ?? 0 },
                    ]);
                  }
                }}
              >
                <Plus className="h-3.5 w-3.5" />
                Ajouter une ligne
              </Button>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-slate-200 dark:border-slate-800">
              <span className="font-display text-base font-bold tabular-nums">
                Total achat : {formatFCFA(totalDraft)}
              </span>
              <div className="flex gap-2">
                <Button variant="outline" onClick={() => setPurchaseOpen(false)}>
                  Annuler
                </Button>
                <Button
                  disabled={lines.length === 0 || createPurchase.isPending}
                  onClick={() =>
                    createPurchase.mutate({
                      fournisseur_id: fournisseurId ? Number(fournisseurId) : null,
                      statut: purchaseStatut,
                      lignes: lines,
                    })
                  }
                >
                  {purchaseStatut === 'recu' ? 'Valider la réception' : 'Enregistrer la commande'}
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={editSup !== null} onOpenChange={(o) => !o && setEditSup(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Modifier le fournisseur</DialogTitle>
            <DialogDescription>Mettez à jour ses coordonnées de contact.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1">
              <label className="text-xs font-medium">Nom</label>
              <Input value={editSupNom} onChange={(e) => setEditSupNom(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Téléphone</label>
              <Input value={editSupTel} onChange={(e) => setEditSupTel(e.target.value)} />
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Adresse</label>
              <Input value={editSupAdr} onChange={(e) => setEditSupAdr(e.target.value)} />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setEditSup(null)}>
                Annuler
              </Button>
              <Button
                disabled={editSupNom.trim().length < 2 || updateSupplier.isPending}
                onClick={() =>
                  editSup &&
                  updateSupplier.mutate({
                    id: editSup.id,
                    payload: {
                      nom: editSupNom.trim(),
                      telephone: editSupTel.trim(),
                      adresse: editSupAdr.trim(),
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
    </div>
  );
};
