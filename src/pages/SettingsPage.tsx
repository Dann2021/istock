import React, { useEffect, useState } from 'react';
import { FileText, KeyRound, Save, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Input, Textarea } from '@/src/components/ui/input';
import { useAuth } from '@/src/contexts/AuthContext';
import { api, ApiError } from '@/src/lib/api';
import { formatDate } from '@/src/lib/utils';

export const SettingsPage: React.FC = () => {
  const { magasin, licence, refreshSession } = useAuth();
  const readOnly = Boolean(licence?.lecture_seule);

  const [nom, setNom] = useState(magasin?.nom ?? '');
  const [adresse, setAdresse] = useState(magasin?.adresse ?? '');
  const [telephone, setTelephone] = useState(magasin?.telephone ?? '');
  const [email, setEmail] = useState(magasin?.email ?? '');
  const [nifRccm, setNifRccm] = useState(magasin?.nif_rccm ?? '');
  const [tauxTva, setTauxTva] = useState<number>(magasin?.taux_tva ?? 0);
  const [piedFacture, setPiedFacture] = useState(magasin?.pied_facture ?? '');
  const [devise, setDevise] = useState(magasin?.devise ?? 'XAF');
  const [savingStore, setSavingStore] = useState(false);

  const [newKey, setNewKey] = useState('');
  const [renewing, setRenewing] = useState(false);

  useEffect(() => {
    if (magasin) {
      setNom(magasin.nom);
      setAdresse(magasin.adresse);
      setTelephone(magasin.telephone);
      setEmail(magasin.email ?? '');
      setNifRccm(magasin.nif_rccm ?? '');
      setTauxTva(magasin.taux_tva ?? 0);
      setPiedFacture(magasin.pied_facture ?? '');
      setDevise(magasin.devise);
    }
  }, [magasin]);

  const handleSaveStore = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingStore(true);
    try {
      await api.updateMagasin({
        nom,
        adresse,
        telephone,
        email,
        nif_rccm: nifRccm,
        taux_tva: tauxTva,
        pied_facture: piedFacture,
        devise,
      });
      await refreshSession();
      toast.success('Paramètres et mentions de facturation mis à jour.');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Erreur de mise à jour.');
    } finally {
      setSavingStore(false);
    }
  };

  const handleRenew = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newKey.trim().length < 6) return;
    setRenewing(true);
    try {
      await api.renouvelerLicence(newKey.trim());
      await refreshSession();
      setNewKey('');
      toast.success('Nouvelle licence activée avec succès.');
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : 'Clé invalide ou déjà utilisée.');
    } finally {
      setRenewing(false);
    }
  };

  return (
    <div className="grid lg:grid-cols-2 gap-6 items-start">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#4f6bff]" />
            Informations du magasin &amp; facturation PDF
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSaveStore} className="space-y-4">
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Nom du magasin</label>
              <Input value={nom} onChange={(e) => setNom(e.target.value)} disabled={readOnly} />
            </div>
            <div className="space-y-1.5">
              <label className="text-sm font-medium">Adresse complète</label>
              <Input
                value={adresse}
                onChange={(e) => setAdresse(e.target.value)}
                disabled={readOnly}
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Téléphone</label>
                <Input
                  value={telephone}
                  onChange={(e) => setTelephone(e.target.value)}
                  placeholder="+241 06 XX XX XX"
                  disabled={readOnly}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">E-mail professionnel</label>
                <Input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="contact@magasin.ga"
                  disabled={readOnly}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2 space-y-1.5">
                <label className="text-sm font-medium">NIF / RCCM (affiché sur facture)</label>
                <Input
                  value={nifRccm}
                  onChange={(e) => setNifRccm(e.target.value)}
                  placeholder="NIF 12345-G / RCCM LBV-2026-B"
                  disabled={readOnly}
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-sm font-medium">Devise</label>
                <Input
                  value={devise}
                  onChange={(e) => setDevise(e.target.value.toUpperCase())}
                  disabled={readOnly}
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3 items-start">
              <div className="space-y-1.5">
                <label className="text-sm font-medium">TVA incluse (%)</label>
                <Input
                  type="number"
                  min={0}
                  max={30}
                  value={tauxTva}
                  onChange={(e) =>
                    setTauxTva(Math.max(0, Math.min(30, Number(e.target.value) || 0)))
                  }
                  disabled={readOnly}
                />
                <p className="text-[11px] text-slate-500">0 = sans ventilation TVA</p>
              </div>
              <div className="col-span-2 space-y-1.5">
                <label className="text-sm font-medium">
                  Pied de facture (garantie, mentions légales)
                </label>
                <Textarea
                  rows={2}
                  value={piedFacture}
                  onChange={(e) => setPiedFacture(e.target.value)}
                  placeholder="Ex. Garantie 12 mois avec facture. Aucun remboursement sans emballage d'origine."
                  disabled={readOnly}
                />
              </div>
            </div>

            <Button type="submit" disabled={savingStore || readOnly}>
              <Save className="h-4 w-4" />
              {savingStore ? 'Enregistrement…' : 'Enregistrer les paramètres'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#4f6bff]" />
            Licence logicielle
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-5">
          {licence && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-slate-500">Clé active</span>
                <span className="font-mono font-semibold">{licence.licence?.cle ?? '—'}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Type</span>
                <span className="font-medium">
                  {licence.licence?.type === 'vie'
                    ? 'Licence à vie'
                    : `Limitée (${licence.licence?.duree_mois ?? 0} mois)`}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Expiration</span>
                <span className="tabular-nums">
                  {licence.licence?.type === 'vie'
                    ? 'Aucune (illimitée)'
                    : formatDate(licence.licence?.date_expiration)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">État</span>
                <span
                  className={
                    licence.lecture_seule
                      ? 'font-semibold text-rose-500'
                      : licence.alerte_expiration
                      ? 'font-semibold text-amber-500'
                      : 'font-semibold text-emerald-500'
                  }
                >
                  {licence.message}
                </span>
              </div>
            </div>
          )}

          <form
            onSubmit={handleRenew}
            className="space-y-3 border-t border-slate-200 dark:border-slate-800 pt-4"
          >
            <label className="text-sm font-medium block">
              Activer ou renouveler avec une nouvelle clé
            </label>
            <div className="flex gap-2">
              <Input
                value={newKey}
                onChange={(e) => setNewKey(e.target.value.toUpperCase())}
                placeholder="VLMG-XXXX-XXXX-XXXX"
                className="font-mono uppercase"
              />
              <Button type="submit" disabled={renewing || newKey.trim().length < 6}>
                <KeyRound className="h-4 w-4" />
                Activer
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    </div>
  );
};
