import React, { useState } from 'react';
import { Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/src/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/src/components/ui/card';
import { Input } from '@/src/components/ui/input';
import { api, ApiError } from '@/src/lib/api';

const EXPORTS = [
  {
    type: 'ventes' as const,
    title: 'Journal des ventes',
    description: 'Toutes les ventes (validées et annulées), vendeurs, clients, remises et totaux en FCFA.',
  },
  {
    type: 'depenses' as const,
    title: 'Registre des dépenses',
    description: 'Frais généraux, loyers, factures et salaires saisis sur la période.',
  },
  {
    type: 'stock' as const,
    title: 'État du stock actuel',
    description: 'Inventaire complet avec références, prix d’achat, prix de vente et seuils d’alerte.',
  },
  {
    type: 'clients' as const,
    title: 'Fichier clients & fidélité',
    description: 'Liste des clients avec coordonnées, nombre d’achats validés et montant total dépensé.',
  },
  {
    type: 'journal' as const,
    title: "Journal d'audit immuable",
    description: 'Historique complet des créations, modifications de prix, annulations et connexions.',
  },
];

export const ReportsPage: React.FC = () => {
  const [debut, setDebut] = useState('');
  const [fin, setFin] = useState('');
  const [busyType, setBusyType] = useState<string | null>(null);

  const handleDownload = async (type: 'ventes' | 'depenses' | 'stock' | 'journal' | 'clients') => {
    setBusyType(type);
    try {
      await api.downloadCsvExport(type, debut || undefined, fin || undefined);
      toast.success(`Export ${type} téléchargé.`);
    } catch (err) {
      toast.error(err instanceof ApiError ? err.message : "Erreur lors de l'export.");
    } finally {
      setBusyType(null);
    }
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Période d&apos;exportation (optionnelle)</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-4 items-end">
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-500">Date de début</label>
            <Input type="date" value={debut} onChange={(e) => setDebut(e.target.value)} />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-500">Date de fin</label>
            <Input type="date" value={fin} onChange={(e) => setFin(e.target.value)} />
          </div>
          {(debut || fin) && (
            <Button
              variant="outline"
              onClick={() => {
                setDebut('');
                setFin('');
              }}
            >
              Réinitialiser
            </Button>
          )}
        </CardContent>
      </Card>

      <div className="grid sm:grid-cols-2 gap-4">
        {EXPORTS.map((exp) => (
          <Card key={exp.type}>
            <CardContent className="p-5 flex flex-col justify-between gap-4 h-full">
              <div>
                <h3 className="font-display font-semibold text-base">{exp.title}</h3>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{exp.description}</p>
              </div>
              <div>
                <Button
                  variant="outline"
                  disabled={busyType === exp.type}
                  onClick={() => handleDownload(exp.type)}
                >
                  <Download className="h-4 w-4" />
                  {busyType === exp.type ? 'Génération…' : 'Télécharger CSV'}
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
};
