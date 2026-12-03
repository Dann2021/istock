import React, { useState } from 'react';
import { Store } from 'lucide-react';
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
import { NativeSelect } from '@/src/components/ui/select';
import { api, ApiError } from '@/src/lib/api';
import type { EditorMagasinDetail } from '@/src/lib/types';
import { STORE_SECTORS } from '@/src/lib/utils';

interface EditorCreateStoreDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editorToken: string;
  onCreated: (detail: EditorMagasinDetail) => void;
}

export const EditorCreateStoreDialog: React.FC<EditorCreateStoreDialogProps> = ({
  open,
  onOpenChange,
  editorToken,
  onCreated,
}) => {
  const [magasinNom, setMagasinNom] = useState('');
  const [adresse, setAdresse] = useState('');
  const [telephone, setTelephone] = useState('');
  const [devise, setDevise] = useState('XAF');
  const [secteur, setSecteur] = useState('general');
  const [patronNom, setPatronNom] = useState('');
  const [email, setEmail] = useState('');
  const [motdepasse, setMotdepasse] = useState('');
  const [typeLicence, setTypeLicence] = useState<'vie' | 'limitee'>('limitee');
  const [dureeMois, setDureeMois] = useState(12);
  const [submitting, setSubmitting] = useState(false);

  const resetForm = () => {
    setMagasinNom('');
    setAdresse('');
    setTelephone('');
    setDevise('XAF');
    setSecteur('general');
    setPatronNom('');
    setEmail('');
    setMotdepasse('');
    setTypeLicence('limitee');
    setDureeMois(12);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (magasinNom.trim().length < 2) {
      toast.error('Le nom du magasin est requis (min. 2 caractères).');
      return;
    }
    if (patronNom.trim().length < 2) {
      toast.error('Le nom complet du patron est requis.');
      return;
    }
    if (!email.includes('@')) {
      toast.error('Adresse e-mail invalide.');
      return;
    }
    if (motdepasse.length < 6) {
      toast.error('Le mot de passe doit contenir au moins 6 caractères.');
      return;
    }

    setSubmitting(true);
    try {
      const detail = await api.editeurCreerMagasin(editorToken, {
        magasin_nom: magasinNom.trim(),
        adresse: adresse.trim(),
        telephone: telephone.trim(),
        devise: devise.trim().toUpperCase() || 'XAF',
        secteur,
        nom: patronNom.trim(),
        email: email.trim().toLowerCase(),
        motdepasse,
        type_licence: typeLicence,
        duree_mois: typeLicence === 'limitee' ? dureeMois : undefined,
      });
      toast.success(`Magasin "${detail.magasin.nom}" créé et licence activée.`);
      resetForm();
      onOpenChange(false);
      onCreated(detail);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Création du magasin impossible.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Store className="h-5 w-5 text-[#4f6bff]" />
            Déployer un nouveau magasin
          </DialogTitle>
          <DialogDescription>
            Créez en une étape le magasin, son compte patron et activez sa licence initiale.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="ed-new-mag-nom" className="text-xs font-medium">
                Nom du magasin
              </label>
              <Input
                id="ed-new-mag-nom"
                value={magasinNom}
                onChange={(e) => setMagasinNom(e.target.value)}
                placeholder="Ex. Boutique Ogooué"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="ed-new-mag-secteur" className="text-xs font-medium">
                Secteur d&apos;activité
              </label>
              <NativeSelect
                id="ed-new-mag-secteur"
                value={secteur}
                onChange={(e) => setSecteur(e.target.value)}
              >
                {STORE_SECTORS.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
            <div className="space-y-1 sm:col-span-2">
              <label htmlFor="ed-new-mag-addr" className="text-xs font-medium">
                Adresse
              </label>
              <Input
                id="ed-new-mag-addr"
                value={adresse}
                onChange={(e) => setAdresse(e.target.value)}
                placeholder="Quartier Louis, Libreville"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="ed-new-mag-tel" className="text-xs font-medium">
                Téléphone
              </label>
              <Input
                id="ed-new-mag-tel"
                value={telephone}
                onChange={(e) => setTelephone(e.target.value)}
                placeholder="+241 06 12 34 56"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="ed-new-mag-devise" className="text-xs font-medium">
                Devise
              </label>
              <Input
                id="ed-new-mag-devise"
                value={devise}
                onChange={(e) => setDevise(e.target.value)}
                placeholder="XAF"
              />
            </div>
          </div>

          <div className="border-t border-slate-200 dark:border-slate-800 pt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1">
              <label htmlFor="ed-new-patron-nom" className="text-xs font-medium">
                Nom du patron
              </label>
              <Input
                id="ed-new-patron-nom"
                value={patronNom}
                onChange={(e) => setPatronNom(e.target.value)}
                placeholder="Ex. Fabrice Ntoutoume"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="ed-new-patron-email" className="text-xs font-medium">
                E-mail de connexion
              </label>
              <Input
                id="ed-new-patron-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="patron@boutique.ga"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label htmlFor="ed-new-patron-mdp" className="text-xs font-medium">
                Mot de passe initial
              </label>
              <Input
                id="ed-new-patron-mdp"
                type="password"
                value={motdepasse}
                onChange={(e) => setMotdepasse(e.target.value)}
                placeholder="Min. 6 caractères"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="ed-new-lic-type" className="text-xs font-medium">
                Licence initiale
              </label>
              <NativeSelect
                id="ed-new-lic-type"
                value={typeLicence}
                onChange={(e) => setTypeLicence(e.target.value as 'vie' | 'limitee')}
              >
                <option value="limitee">Durée limitée</option>
                <option value="vie">Licence à vie</option>
              </NativeSelect>
            </div>
            {typeLicence === 'limitee' && (
              <div className="space-y-1">
                <label htmlFor="ed-new-lic-duree" className="text-xs font-medium">
                  Durée
                </label>
                <NativeSelect
                  id="ed-new-lic-duree"
                  value={String(dureeMois)}
                  onChange={(e) => setDureeMois(Number(e.target.value))}
                >
                  <option value="1">1 mois</option>
                  <option value="3">3 mois</option>
                  <option value="6">6 mois</option>
                  <option value="12">12 mois</option>
                  <option value="24">24 mois</option>
                </NativeSelect>
              </div>
            )}
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Annuler
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Création…' : 'Créer et activer'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
