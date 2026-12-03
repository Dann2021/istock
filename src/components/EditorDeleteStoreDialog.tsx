import React, { useEffect, useState } from 'react';
import { AlertTriangle, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/src/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/src/components/ui/dialog';
import { Input } from '@/src/components/ui/input';
import { api, ApiError } from '@/src/lib/api';
import type { EditorMagasinSummary } from '@/src/lib/types';

interface EditorDeleteStoreDialogProps {
  target: EditorMagasinSummary | null;
  onOpenChange: (open: boolean) => void;
  editorToken: string;
  onDeleted: (deletedId: number) => void;
}

export const EditorDeleteStoreDialog: React.FC<EditorDeleteStoreDialogProps> = ({
  target,
  onOpenChange,
  editorToken,
  onDeleted,
}) => {
  const [confirmation, setConfirmation] = useState('');
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    setConfirmation('');
  }, [target?.id]);

  const matches = target !== null && confirmation.trim() === target.nom.trim();

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!target || !matches) return;
    setDeleting(true);
    try {
      await api.editeurSupprimerMagasin(editorToken, target.id);
      toast.success(`Magasin "${target.nom}" supprimé définitivement.`);
      const deletedId = target.id;
      onOpenChange(false);
      onDeleted(deletedId);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Suppression impossible.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={target !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-rose-500">
            <AlertTriangle className="h-5 w-5" />
            Supprimer définitivement ce magasin
          </DialogTitle>
          <DialogDescription>
            Cette action est irréversible. Le magasin{' '}
            <strong className="text-slate-900 dark:text-slate-100">{target?.nom}</strong>, son
            patron, ses employés ({target?.nb_employes ?? 0}), ses articles (
            {target?.nb_articles ?? 0}), ses ventes ({target?.nb_ventes ?? 0}), ses licences et son
            historique seront définitivement effacés.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleConfirm} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="ed-delete-confirm" className="text-xs font-medium">
              Recopiez le nom exact du magasin pour confirmer :{' '}
              <span className="font-semibold select-all">{target?.nom}</span>
            </label>
            <Input
              id="ed-delete-confirm"
              value={confirmation}
              onChange={(e) => setConfirmation(e.target.value)}
              placeholder={target?.nom ?? ''}
              autoComplete="off"
            />
          </div>

          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Annuler
            </Button>
            <Button type="submit" variant="destructive" disabled={!matches || deleting}>
              <Trash2 className="h-4 w-4" />
              {deleting ? 'Suppression…' : 'Supprimer le magasin'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
