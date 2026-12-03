import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { DataTable, type AppColumnDef } from '@/src/components/DataTable';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Input } from '@/src/components/ui/input';
import { NativeSelect } from '@/src/components/ui/select';
import { useAuth } from '@/src/contexts/AuthContext';
import { api, ApiError } from '@/src/lib/api';
import type { Depense } from '@/src/lib/types';
import { formatDate, formatFCFA } from '@/src/lib/utils';

const expenseSchema = z.object({
  libelle: z.string().min(2, 'Libellé requis.'),
  categorie: z.string().min(2, 'Catégorie requise.'),
  montant: z.number().int().min(1, 'Montant strictement positif.'),
  date: z.string().optional(),
});

type ExpenseValues = z.infer<typeof expenseSchema>;

export const ExpensesPage: React.FC = () => {
  const { licence } = useAuth();
  const queryClient = useQueryClient();
  const readOnly = Boolean(licence?.lecture_seule);

  const { data, isLoading } = useQuery({
    queryKey: ['depenses'],
    queryFn: api.listDepenses,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ExpenseValues>({
    resolver: zodResolver(expenseSchema),
    defaultValues: {
      libelle: '',
      categorie: 'Loyer',
      montant: 0,
      date: new Date().toISOString().slice(0, 10),
    },
  });

  const createMutation = useMutation({
    mutationFn: api.createDepense,
    onSuccess: () => {
      toast.success('Dépense enregistrée.');
      reset({
        libelle: '',
        categorie: 'Loyer',
        montant: 0,
        date: new Date().toISOString().slice(0, 10),
      });
      void queryClient.invalidateQueries({ queryKey: ['depenses'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Erreur lors de la création.');
    },
  });

  const deleteMutation = useMutation({
    mutationFn: api.deleteDepense,
    onSuccess: () => {
      toast.success('Dépense supprimée.');
      void queryClient.invalidateQueries({ queryKey: ['depenses'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
    },
  });

  const totalDepenses = (data?.depenses ?? []).reduce((acc, d) => acc + d.montant, 0);

  const columns: AppColumnDef<Depense>[] = [
    {
      accessorKey: 'date',
      header: 'Date',
      cell: ({ row }) => <span className="tabular-nums">{formatDate(row.original.date)}</span>,
    },
    { accessorKey: 'categorie', header: 'Catégorie' },
    { accessorKey: 'libelle', header: 'Libellé' },
    { accessorKey: 'employe_nom', header: 'Saisi par' },
    {
      accessorKey: 'montant',
      header: 'Montant',
      meta: { align: 'right' },
      cell: ({ row }) => <span className="font-semibold">{formatFCFA(row.original.montant)}</span>,
    },
    {
      id: 'actions',
      header: '',
      meta: { align: 'right' },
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
    },
  ];

  return (
    <div className="space-y-6">
      {!readOnly && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <CardTitle>Enregistrer une dépense</CardTitle>
            <span className="text-sm font-semibold tabular-nums text-slate-600 dark:text-slate-300">
              Total cumulé : {formatFCFA(totalDepenses)}
            </span>
          </CardHeader>
          <CardContent>
            <form
              onSubmit={handleSubmit((vals) => createMutation.mutate(vals))}
              className="grid sm:grid-cols-5 gap-3 items-start"
            >
              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs font-medium">Libellé</label>
                <Input placeholder="Ex. Facture électricité SEEG" {...register('libelle')} />
                {errors.libelle && <p className="text-xs text-rose-500">{errors.libelle.message}</p>}
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Catégorie</label>
                <NativeSelect {...register('categorie')}>
                  <option value="Loyer">Loyer</option>
                  <option value="Énergie">Énergie</option>
                  <option value="Télécoms">Télécoms</option>
                  <option value="Transport">Transport</option>
                  <option value="Salaires">Salaires</option>
                  <option value="Entretien">Entretien</option>
                  <option value="Autre">Autre</option>
                </NativeSelect>
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Montant (FCFA)</label>
                <Input type="number" min={1} {...register('montant', { valueAsNumber: true })} />
                {errors.montant && <p className="text-xs text-rose-500">{errors.montant.message}</p>}
              </div>
              <div className="space-y-1 pt-5">
                <Button type="submit" className="w-full" disabled={isSubmitting}>
                  <Plus className="h-4 w-4" />
                  Ajouter
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <DataTable
        columns={columns}
        data={data?.depenses ?? []}
        loading={isLoading}
        emptyTitle="Aucune dépense enregistrée"
      />
    </div>
  );
};
