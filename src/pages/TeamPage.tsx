import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Pencil, Plus, Power } from 'lucide-react';
import { toast } from 'sonner';
import { DataTable, type AppColumnDef } from '@/src/components/DataTable';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent } from '@/src/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { Input } from '@/src/components/ui/input';
import { useAuth } from '@/src/contexts/AuthContext';
import { api, ApiError } from '@/src/lib/api';
import type { Employe } from '@/src/lib/types';
import { cn, formatDate, formatFCFA, formatRoleLabel } from '@/src/lib/utils';

const empSchema = z.object({
  nom: z.string().trim().min(2, 'Nom complet requis.'),
  email: z.string().trim().email('Adresse e-mail invalide.'),
  motdepasse: z.string().min(6, 'Minimum 6 caractères.'),
  role: z.enum(['gerant', 'vendeur']),
  poste: z.string().trim().min(2, 'Intitulé du poste requis.'),
  salaire: z.string().optional(),
});

type EmpFormValues = z.infer<typeof empSchema>;

export const TeamPage: React.FC = () => {
  const { licence } = useAuth();
  const queryClient = useQueryClient();
  const readOnly = Boolean(licence?.lecture_seule);
  const [open, setOpen] = useState(false);

  const [editTarget, setEditTarget] = useState<Employe | null>(null);
  const [editRole, setEditRole] = useState<'gerant' | 'vendeur'>('vendeur');
  const [editPoste, setEditPoste] = useState('');
  const [editSalaire, setEditSalaire] = useState('');
  const [editPassword, setEditPassword] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['employes'],
    queryFn: api.listEmployes,
  });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<EmpFormValues>({
    resolver: zodResolver(empSchema),
    defaultValues: {
      nom: '',
      email: '',
      motdepasse: '',
      role: 'vendeur',
      poste: 'Caissier / Caisse',
      salaire: '',
    },
  });

  const selectedRole = watch('role');

  const stats = useMemo(() => {
    const list = data?.employes ?? [];
    return {
      actifs: list.filter((e) => e.actif).length,
      gerants: list.filter((e) => e.role === 'gerant' && e.actif).length,
      caissiers: list.filter((e) => e.role === 'vendeur' && e.actif).length,
    };
  }, [data]);

  const createMutation = useMutation({
    mutationFn: api.createEmploye,
    onSuccess: (res) => {
      const label = res.employe.role === 'gerant' ? 'Gérant' : 'Caisse';
      toast.success(`Compte ${label} créé pour ${res.employe.nom}.`);
      setOpen(false);
      reset({
        nom: '',
        email: '',
        motdepasse: '',
        role: 'vendeur',
        poste: 'Caissier / Caisse',
        salaire: '',
      });
      void queryClient.invalidateQueries({ queryKey: ['employes'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Création impossible.');
    },
  });

  const updateMutation = useMutation({
    mutationFn: ({
      id,
      payload,
    }: {
      id: number;
      payload: {
        role?: 'gerant' | 'vendeur';
        poste?: string;
        salaire?: number | null;
        actif?: boolean;
        motdepasse?: string;
      };
    }) => api.updateEmploye(id, payload),
    onSuccess: () => {
      toast.success('Compte employé mis à jour.');
      setEditTarget(null);
      setEditPassword('');
      void queryClient.invalidateQueries({ queryKey: ['employes'] });
    },
    onError: (err) => {
      toast.error(err instanceof ApiError ? err.message : 'Modification refusée.');
    },
  });

  const openCreateForRole = (role: 'gerant' | 'vendeur') => {
    reset({
      nom: '',
      email: '',
      motdepasse: '',
      role,
      poste: role === 'gerant' ? 'Gérant de magasin' : 'Caissier / Caisse',
      salaire: '',
    });
    setOpen(true);
  };

  const openEditModal = (emp: Employe) => {
    setEditTarget(emp);
    setEditRole(emp.role === 'gerant' ? 'gerant' : 'vendeur');
    setEditPoste(emp.poste);
    setEditSalaire(emp.salaire !== null ? String(emp.salaire) : '');
    setEditPassword('');
  };

  const columns: AppColumnDef<Employe>[] = [
    {
      accessorKey: 'nom',
      header: 'Collaborateur',
      cell: ({ row }) => (
        <div>
          <p className="font-medium">{row.original.nom}</p>
          <p className="text-xs text-slate-500">{row.original.email}</p>
        </div>
      ),
    },
    {
      accessorKey: 'role',
      header: 'Rôle',
      cell: ({ row }) => (
        <span className="whitespace-nowrap font-medium text-slate-700 dark:text-slate-200">
          {formatRoleLabel(row.original.role)}
        </span>
      ),
    },
    { accessorKey: 'poste', header: 'Poste' },
    {
      accessorKey: 'salaire',
      header: 'Salaire',
      meta: { align: 'right' },
      cell: ({ row }) => (
        <span className="whitespace-nowrap tabular-nums">
          {row.original.salaire !== null ? formatFCFA(row.original.salaire) : '—'}
        </span>
      ),
    },
    {
      accessorKey: 'date_embauche',
      header: 'Embauche',
      cell: ({ row }) => (
        <span className="whitespace-nowrap tabular-nums">
          {formatDate(row.original.date_embauche)}
        </span>
      ),
    },
    {
      accessorKey: 'actif',
      header: 'Statut',
      cell: ({ row }) =>
        row.original.actif ? (
          <span className="whitespace-nowrap text-emerald-600 dark:text-emerald-400 font-medium">
            Actif
          </span>
        ) : (
          <span className="whitespace-nowrap text-rose-500 font-medium">Désactivé</span>
        ),
    },
    {
      id: 'actions',
      header: '',
      meta: { align: 'right' },
      cell: ({ row }) =>
        row.original.role !== 'patron' && !readOnly ? (
          <div className="inline-flex items-center gap-1.5">
            <Button size="sm" variant="outline" onClick={() => openEditModal(row.original)}>
              <Pencil className="h-3.5 w-3.5" />
              Modifier
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() =>
                updateMutation.mutate({
                  id: row.original.id,
                  payload: { actif: !row.original.actif },
                })
              }
            >
              <Power className="h-3.5 w-3.5" />
              {row.original.actif ? 'Désactiver' : 'Réactiver'}
            </Button>
          </div>
        ) : null,
    },
  ];

  const onSubmit = (vals: EmpFormValues) => {
    const sal = vals.salaire && vals.salaire.trim() !== '' ? Number(vals.salaire) : null;
    createMutation.mutate({
      nom: vals.nom,
      email: vals.email,
      motdepasse: vals.motdepasse,
      role: vals.role,
      poste: vals.poste,
      salaire: sal,
    });
  };

  const handleSaveEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget || editPoste.trim().length < 2) {
      toast.error("L'intitulé du poste est requis.");
      return;
    }
    if (editPassword && editPassword.length < 6) {
      toast.error('Le nouveau mot de passe doit contenir au moins 6 caractères.');
      return;
    }
    updateMutation.mutate({
      id: editTarget.id,
      payload: {
        role: editRole,
        poste: editPoste.trim(),
        salaire: editSalaire.trim() !== '' ? Number(editSalaire) : null,
        ...(editPassword ? { motdepasse: editPassword } : {}),
      },
    });
  };

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Comptes actifs
            </p>
            <p className="mt-2 font-display text-2xl font-bold tabular-nums">{stats.actifs}</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Gérants actifs
            </p>
            <p className="mt-2 font-display text-2xl font-bold tabular-nums text-[#4f6bff]">
              {stats.gerants}
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-5">
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Comptes Caisse / Vendeur
            </p>
            <p className="mt-2 font-display text-2xl font-bold tabular-nums">{stats.caissiers}</p>
          </CardContent>
        </Card>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Créez des accès distincts pour vos gérants et vos caissiers avec traçabilité individuelle.
        </p>
        {!readOnly && (
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => openCreateForRole('gerant')}>
              <Plus className="h-4 w-4" />
              Compte Gérant
            </Button>
            <Button onClick={() => openCreateForRole('vendeur')}>
              <Plus className="h-4 w-4" />
              Compte Caisse
            </Button>
          </div>
        )}
      </div>

      <DataTable
        columns={columns}
        data={data?.employes ?? []}
        loading={isLoading}
        emptyTitle="Aucun employé"
      />

      {/* Modal création compte Gérant / Caisse */}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Créer un compte gérant ou caisse</DialogTitle>
            <DialogDescription>
              Chaque compte dispose de ses identifiants propres et d&apos;un périmètre contrôlé côté serveur.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Type de compte
              </label>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setValue('role', 'vendeur');
                    setValue('poste', 'Caissier / Caisse');
                  }}
                  className={cn(
                    'rounded-lg border p-3 text-left transition-colors cursor-pointer',
                    selectedRole === 'vendeur'
                      ? 'border-[#4f6bff] bg-[#4f6bff]/10'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-400'
                  )}
                >
                  <p className="text-sm font-semibold">Caisse / Vendeur</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Encaissement &amp; ses ventes
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setValue('role', 'gerant');
                    setValue('poste', 'Gérant de magasin');
                  }}
                  className={cn(
                    'rounded-lg border p-3 text-left transition-colors cursor-pointer',
                    selectedRole === 'gerant'
                      ? 'border-[#4f6bff] bg-[#4f6bff]/10'
                      : 'border-slate-200 dark:border-slate-800 hover:border-slate-400'
                  )}
                >
                  <p className="text-sm font-semibold">Gérant</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Stock, achats, dépenses &amp; audit
                  </p>
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium">Nom complet</label>
              <Input placeholder="Ex. Loïc Bongo-Mba" {...register('nom')} />
              {errors.nom && <p className="text-xs text-rose-500">{errors.nom.message}</p>}
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium">Adresse e-mail de connexion</label>
              <Input type="email" placeholder="prenom@boutique.ga" {...register('email')} />
              {errors.email && <p className="text-xs text-rose-500">{errors.email.message}</p>}
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Intitulé du poste</label>
                <Input placeholder="Caissier / Caisse" {...register('poste')} />
                {errors.poste && <p className="text-xs text-rose-500">{errors.poste.message}</p>}
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Salaire mensuel (FCFA)</label>
                <Input type="number" min={0} placeholder="Optionnel" {...register('salaire')} />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium">Mot de passe initial</label>
              <Input type="password" placeholder="Minimum 6 caractères" {...register('motdepasse')} />
              {errors.motdepasse && (
                <p className="text-xs text-rose-500">{errors.motdepasse.message}</p>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>
                Annuler
              </Button>
              <Button type="submit" disabled={isSubmitting || createMutation.isPending}>
                Créer le compte
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      {/* Modal modification employé */}
      <Dialog open={editTarget !== null} onOpenChange={(o) => !o && setEditTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Modifier {editTarget?.nom}</DialogTitle>
            <DialogDescription>
              Ajustez le rôle (Gérant ou Caisse), le poste, le salaire ou réinitialisez le mot de passe.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSaveEdit} className="space-y-4">
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setEditRole('vendeur')}
                className={cn(
                  'rounded-lg border p-3 text-left transition-colors cursor-pointer',
                  editRole === 'vendeur'
                    ? 'border-[#4f6bff] bg-[#4f6bff]/10'
                    : 'border-slate-200 dark:border-slate-800'
                )}
              >
                <p className="text-sm font-semibold">Caisse / Vendeur</p>
              </button>
              <button
                type="button"
                onClick={() => setEditRole('gerant')}
                className={cn(
                  'rounded-lg border p-3 text-left transition-colors cursor-pointer',
                  editRole === 'gerant'
                    ? 'border-[#4f6bff] bg-[#4f6bff]/10'
                    : 'border-slate-200 dark:border-slate-800'
                )}
              >
                <p className="text-sm font-semibold">Gérant</p>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-medium">Poste</label>
                <Input value={editPoste} onChange={(e) => setEditPoste(e.target.value)} />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-medium">Salaire (FCFA)</label>
                <Input
                  type="number"
                  min={0}
                  value={editSalaire}
                  onChange={(e) => setEditSalaire(e.target.value)}
                  placeholder="Optionnel"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium">Nouveau mot de passe (optionnel)</label>
              <Input
                type="password"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                placeholder="Laisser vide pour conserver l'actuel"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setEditTarget(null)}>
                Annuler
              </Button>
              <Button type="submit" disabled={updateMutation.isPending}>
                Enregistrer
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
};
