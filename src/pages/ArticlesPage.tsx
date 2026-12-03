import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowLeftRight, Edit2, Plus, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { DataTable, type AppColumnDef } from '@/src/components/DataTable';
import { Button } from '@/src/components/ui/button';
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
import type { Article, Mouvement } from '@/src/lib/types';
import { formatDateTime, formatFCFA } from '@/src/lib/utils';

const articleSchema = z.object({
  nom: z.string().min(2, 'Nom requis.'),
  reference: z.string().min(2, 'Référence requise.'),
  code_barres: z.string().optional(),
  categorie_id: z.string().optional(),
  prix_achat: z.number().int().min(0, 'Prix achat >= 0'),
  prix_vente: z.number().int().min(1, 'Prix vente > 0'),
  quantite: z.number().int().min(0, 'Quantité >= 0'),
  seuil_alerte: z.number().int().min(0, 'Seuil >= 0'),
  imei_ou_serie: z.string().optional(),
});

type ArticleFormValues = z.infer<typeof articleSchema>;

export const ArticlesPage: React.FC = () => {
  const { user, licence } = useAuth();
  const queryClient = useQueryClient();
  const isManager = user?.role === 'patron' || user?.role === 'gerant';
  const readOnly = Boolean(licence?.lecture_seule);

  const [tab, setTab] = useState<'catalogue' | 'mouvements' | 'categories'>('catalogue');
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('');
  const [lowOnly, setLowOnly] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Article | null>(null);
  const [adjustTarget, setAdjustTarget] = useState<Article | null>(null);
  const [adjType, setAdjType] = useState<'entree' | 'sortie' | 'ajustement' | 'retour'>('entree');
  const [adjDelta, setAdjDelta] = useState<number>(1);
  const [adjMotif, setAdjMotif] = useState('');
  const [newCatName, setNewCatName] = useState('');

  const { data: articlesRes, isLoading } = useQuery({
    queryKey: ['articles', search, catFilter, lowOnly],
    queryFn: () =>
      api.listArticles({
        q: search || undefined,
        categorie_id: catFilter || undefined,
        stock_bas: lowOnly,
      }),
  });

  const { data: catRes } = useQuery({
    queryKey: ['categories'],
    queryFn: api.listCategories,
  });

  const { data: mvtRes, isLoading: loadingMvt } = useQuery({
    queryKey: ['mouvements'],
    queryFn: () => api.listMouvements(),
    enabled: isManager,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ArticleFormValues>({
    resolver: zodResolver(articleSchema),
    defaultValues: {
      nom: '',
      reference: '',
      code_barres: '',
      categorie_id: '',
      prix_achat: 0,
      prix_vente: 0,
      quantite: 0,
      seuil_alerte: 3,
      imei_ou_serie: '',
    },
  });

  const openCreate = () => {
    setEditing(null);
    reset({
      nom: '',
      reference: '',
      code_barres: '',
      categorie_id: catRes?.categories[0]?.id ? String(catRes.categories[0].id) : '',
      prix_achat: 0,
      prix_vente: 0,
      quantite: 0,
      seuil_alerte: 3,
      imei_ou_serie: '',
    });
    setModalOpen(true);
  };

  const openEdit = (art: Article) => {
    setEditing(art);
    reset({
      nom: art.nom,
      reference: art.reference,
      code_barres: art.code_barres,
      categorie_id: art.categorie_id ? String(art.categorie_id) : '',
      prix_achat: art.prix_achat ?? 0,
      prix_vente: art.prix_vente,
      quantite: art.quantite,
      seuil_alerte: art.seuil_alerte,
      imei_ou_serie: art.imei_ou_serie,
    });
    setModalOpen(true);
  };

  const saveArticle = async (values: ArticleFormValues) => {
    const payload = {
      ...values,
      categorie_id: values.categorie_id ? Number(values.categorie_id) : null,
    };
    try {
      if (editing) {
        await api.updateArticle(editing.id, payload);
        toast.success('Article mis à jour et tracé dans le journal.');
      } else {
        await api.createArticle(payload);
        toast.success('Nouvel article ajouté au catalogue.');
      }
      setModalOpen(false);
      void queryClient.invalidateQueries({ queryKey: ['articles'] });
      void queryClient.invalidateQueries({ queryKey: ['mouvements'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Erreur lors de la sauvegarde.');
    }
  };

  const adjustMutation = useMutation({
    mutationFn: api.ajusterStock,
    onSuccess: () => {
      toast.success('Mouvement de stock enregistré.');
      setAdjustTarget(null);
      setAdjMotif('');
      void queryClient.invalidateQueries({ queryKey: ['articles'] });
      void queryClient.invalidateQueries({ queryKey: ['mouvements'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : "Erreur lors de l'ajustement.");
    },
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteArticle,
    onSuccess: () => {
      toast.success('Article supprimé.');
      void queryClient.invalidateQueries({ queryKey: ['articles'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Suppression impossible.');
    },
  });

  const columns = useMemo<AppColumnDef<Article>[]>(() => {
    const cols: AppColumnDef<Article>[] = [
      {
        accessorKey: 'nom',
        header: 'Article',
        cell: ({ row }) => (
          <div>
            <p className="font-medium text-slate-900 dark:text-slate-100">{row.original.nom}</p>
            <p className="text-xs font-mono text-slate-500">
              {row.original.reference}
              {row.original.imei_ou_serie ? ` · ${row.original.imei_ou_serie}` : ''}
            </p>
          </div>
        ),
      },
      {
        accessorKey: 'categorie_nom',
        header: 'Catégorie',
        cell: ({ row }) => row.original.categorie_nom || '—',
      },
    ];

    if (isManager) {
      cols.push({
        accessorKey: 'prix_achat',
        header: 'Prix achat',
        meta: { align: 'right' },
        cell: ({ row }) => formatFCFA(row.original.prix_achat ?? 0),
      });
    }

    cols.push(
      {
        accessorKey: 'prix_vente',
        header: 'Prix vente',
        meta: { align: 'right' },
        cell: ({ row }) => (
          <span className="font-semibold">{formatFCFA(row.original.prix_vente)}</span>
        ),
      },
      {
        accessorKey: 'quantite',
        header: 'Stock',
        meta: { align: 'right' },
        cell: ({ row }) => {
          const low = row.original.quantite <= row.original.seuil_alerte;
          return (
            <span
              className={
                low
                  ? 'font-semibold text-amber-600 dark:text-amber-400'
                  : 'font-medium'
              }
            >
              {row.original.quantite}
              {low ? ` (≤ ${row.original.seuil_alerte})` : ''}
            </span>
          );
        },
      }
    );

    if (isManager && !readOnly) {
      cols.push({
        id: 'actions',
        header: '',
        meta: { align: 'right' },
        cell: ({ row }) => (
          <div className="inline-flex items-center gap-1.5">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setAdjustTarget(row.original);
                setAdjDelta(1);
                setAdjType('entree');
              }}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Stock
            </Button>
            <Button size="sm" variant="outline" onClick={() => openEdit(row.original)}>
              <Edit2 className="h-3.5 w-3.5" />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => deleteMutation.mutate(row.original.id)}
              aria-label="Supprimer article"
            >
              <Trash2 className="h-3.5 w-3.5 text-rose-500" />
            </Button>
          </div>
        ),
      });
    }

    return cols;
  }, [isManager, readOnly, deleteMutation]);

  const mvtColumns: AppColumnDef<Mouvement>[] = [
    {
      accessorKey: 'date',
      header: 'Date',
      cell: ({ row }) => <span className="tabular-nums">{formatDateTime(row.original.date)}</span>,
    },
    {
      accessorKey: 'article_nom',
      header: 'Article',
      cell: ({ row }) => (
        <div>
          <p className="font-medium">{row.original.article_nom}</p>
          <p className="text-xs font-mono text-slate-500">{row.original.article_reference}</p>
        </div>
      ),
    },
    {
      accessorKey: 'type',
      header: 'Type',
      cell: ({ row }) => <span className="capitalize">{row.original.type}</span>,
    },
    {
      accessorKey: 'quantite',
      header: 'Variation',
      meta: { align: 'right' },
      cell: ({ row }) => (
        <span
          className={
            row.original.quantite >= 0
              ? 'font-semibold text-emerald-600 dark:text-emerald-400'
              : 'font-semibold text-rose-500'
          }
        >
          {row.original.quantite > 0 ? `+${row.original.quantite}` : row.original.quantite}
        </span>
      ),
    },
    { accessorKey: 'motif', header: 'Motif' },
    { accessorKey: 'employe_nom', header: 'Auteur' },
  ];

  return (
    <div className="space-y-6">
      <Tabs value={tab} onValueChange={(v) => setTab(v as typeof tab)}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList>
            <TabsTrigger value="catalogue">Catalogue &amp; Stock</TabsTrigger>
            {isManager && <TabsTrigger value="mouvements">Mouvements de stock</TabsTrigger>}
            {isManager && <TabsTrigger value="categories">Catégories</TabsTrigger>}
          </TabsList>

          {isManager && !readOnly && tab === 'catalogue' && (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Nouvel article
            </Button>
          )}
        </div>

        <TabsContent value="catalogue" className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="h-4 w-4 text-slate-400 absolute left-3 top-3" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher article, référence, code-barres, n° série…"
                className="pl-9"
              />
            </div>
            <NativeSelect
              className="w-48"
              value={catFilter}
              onChange={(e) => setCatFilter(e.target.value)}
            >
              <option value="">Toutes catégories</option>
              {catRes?.categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nom}
                </option>
              ))}
            </NativeSelect>
            <Button
              variant={lowOnly ? 'default' : 'outline'}
              onClick={() => setLowOnly((v) => !v)}
            >
              Stock bas uniquement
            </Button>
          </div>

          <DataTable
            columns={columns}
            data={articlesRes?.articles ?? []}
            loading={isLoading}
            emptyTitle="Aucun article trouvé"
            emptyDescription="Modifiez vos filtres ou ajoutez un premier article au catalogue."
          />
        </TabsContent>

        {isManager && (
          <TabsContent value="mouvements">
            <DataTable
              columns={mvtColumns}
              data={mvtRes?.mouvements ?? []}
              loading={loadingMvt}
              emptyTitle="Aucun mouvement enregistré"
            />
          </TabsContent>
        )}

        {isManager && (
          <TabsContent value="categories" className="space-y-4">
            <div className="flex gap-2 max-w-md">
              <Input
                value={newCatName}
                onChange={(e) => setNewCatName(e.target.value)}
                placeholder="Nouvelle catégorie (ex. Boissons, Accessoires)"
              />
              <Button
                disabled={readOnly || newCatName.trim().length < 2}
                onClick={async () => {
                  try {
                    await api.createCategorie(newCatName.trim());
                    setNewCatName('');
                    toast.success('Catégorie ajoutée.');
                    void queryClient.invalidateQueries({ queryKey: ['categories'] });
                  } catch (err) {
                    toast.error(err instanceof ApiError ? err.message : 'Erreur.');
                  }
                }}
              >
                Ajouter
              </Button>
            </div>
            <div className="grid sm:grid-cols-2 md:grid-cols-3 gap-3">
              {catRes?.categories.map((cat) => (
                <div
                  key={cat.id}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3 dark:border-slate-800 dark:bg-slate-900"
                >
                  <span className="font-medium text-sm">{cat.nom}</span>
                  {!readOnly && (
                    <button
                      type="button"
                      onClick={async () => {
                        await api.deleteCategorie(cat.id);
                        toast.success('Catégorie supprimée.');
                        void queryClient.invalidateQueries({ queryKey: ['categories'] });
                      }}
                      className="text-rose-500 hover:text-rose-400 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </TabsContent>
        )}
      </Tabs>

      {/* Modal Création / Édition Article */}
      <Dialog open={modalOpen} onOpenChange={setModalOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>{editing ? "Modifier l'article" : 'Nouvel article'}</DialogTitle>
            <DialogDescription>
              Toute modification de prix ou de stock est tracée dans le journal d&apos;audit.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit(saveArticle)} className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Nom du produit</label>
                <Input {...register('nom')} />
                {errors.nom && <p className="text-xs text-rose-500">{errors.nom.message}</p>}
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Référence</label>
                <Input className="font-mono uppercase" {...register('reference')} />
                {errors.reference && (
                  <p className="text-xs text-rose-500">{errors.reference.message}</p>
                )}
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Catégorie</label>
                <NativeSelect {...register('categorie_id')}>
                  <option value="">Aucune</option>
                  {catRes?.categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nom}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Code-barres / EAN</label>
                <Input className="font-mono" {...register('code_barres')} />
              </div>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Prix d&apos;achat (FCFA)</label>
                <Input type="number" {...register('prix_achat', { valueAsNumber: true })} />
                {errors.prix_achat && (
                  <p className="text-xs text-rose-500">{errors.prix_achat.message}</p>
                )}
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Prix de vente (FCFA)</label>
                <Input type="number" {...register('prix_vente', { valueAsNumber: true })} />
                {errors.prix_vente && (
                  <p className="text-xs text-rose-500">{errors.prix_vente.message}</p>
                )}
              </div>
            </div>

            <div className="grid sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Quantité en stock</label>
                <Input type="number" {...register('quantite', { valueAsNumber: true })} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Seuil d&apos;alerte</label>
                <Input type="number" {...register('seuil_alerte', { valueAsNumber: true })} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">N° Série / Lot / IMEI (opt.)</label>
                <Input className="font-mono" {...register('imei_ou_serie')} />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3">
              <Button type="button" variant="outline" onClick={() => setModalOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={isSubmitting}>
                {isSubmitting ? 'Enregistrement…' : 'Enregistrer'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal Ajustement Stock */}
      <Dialog open={adjustTarget !== null} onOpenChange={(o) => !o && setAdjustTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Ajuster le stock — {adjustTarget?.nom}</DialogTitle>
            <DialogDescription>
              Stock actuel : {adjustTarget?.quantite} unité(s).
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Type de mouvement</label>
                <NativeSelect
                  value={adjType}
                  onChange={(e) => setAdjType(e.target.value as typeof adjType)}
                >
                  <option value="entree">Entrée (+)</option>
                  <option value="retour">Retour client (+)</option>
                  <option value="ajustement">Ajustement inventaire (+/-)</option>
                  <option value="sortie">Sortie / Casse (-)</option>
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Variation</label>
                <Input
                  type="number"
                  value={adjDelta}
                  onChange={(e) => setAdjDelta(Number(e.target.value))}
                />
              </div>
            </div>
            <div className="space-y-1">
              <label className="text-xs font-medium">Motif obligatoire</label>
              <Input
                value={adjMotif}
                onChange={(e) => setAdjMotif(e.target.value)}
                placeholder="Ex. Inventaire physique du mois"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => setAdjustTarget(null)}>
                Annuler
              </Button>
              <Button
                disabled={adjDelta === 0 || adjMotif.trim().length < 3 || adjustMutation.isPending}
                onClick={() => {
                  if (!adjustTarget) return;
                  const signed =
                    adjType === 'sortie' && adjDelta > 0 ? -adjDelta : adjDelta;
                  adjustMutation.mutate({
                    article_id: adjustTarget.id,
                    type: adjType,
                    quantite: signed,
                    motif: adjMotif.trim(),
                  });
                }}
              >
                Appliquer
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};
