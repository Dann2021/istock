import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { ModePaiement, UserRole } from './types';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatFCFA(value: number | null | undefined): string {
  const num = Math.round(Number(value ?? 0));
  if (!Number.isFinite(num)) return '0 FCFA';
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(num)} FCFA`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z';
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const raw = iso.slice(0, 10);
  const date = new Date(`${raw}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return raw;
  return new Intl.DateTimeFormat('fr-FR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatRoleLabel(role: UserRole | string): string {
  switch (role) {
    case 'patron':
      return 'Patron';
    case 'gerant':
      return 'Gérant';
    case 'vendeur':
      return 'Caisse / Vendeur';
    default:
      return role;
  }
}

export function pluralizeFr(count: number, singular: string, plural?: string): string {
  const n = Math.abs(count);
  const word = n <= 1 ? singular : (plural ?? `${singular}s`);
  return `${count} ${word}`;
}

export function formatPaymentLabel(mode: ModePaiement | string): string {
  switch (mode) {
    case 'especes':
      return 'Espèces';
    case 'mobile_money':
      return 'Mobile Money';
    case 'carte':
      return 'Carte bancaire';
    case 'virement':
      return 'Virement';
    default:
      return mode;
  }
}

export function formatActionLabel(action: string): string {
  switch (action) {
    case 'creation':
      return 'Création';
    case 'modification':
      return 'Modification';
    case 'annulation':
      return 'Annulation';
    case 'suppression':
      return 'Suppression';
    case 'connexion':
      return 'Connexion';
    default:
      return action;
  }
}

export function computeCartTotals(
  items: Array<{ quantite: number; prix_unitaire: number }>,
  remise: number
): { sousTotal: number; remiseAppliquee: number; total: number } {
  const sousTotal = items.reduce(
    (acc, item) => acc + Math.max(0, Math.round(item.quantite)) * Math.max(0, Math.round(item.prix_unitaire)),
    0
  );
  const remiseAppliquee = Math.min(sousTotal, Math.max(0, Math.round(remise || 0)));
  return {
    sousTotal,
    remiseAppliquee,
    total: Math.max(0, sousTotal - remiseAppliquee),
  };
}

export const STORE_SECTORS = [
  { value: 'general', label: 'Commerce général' },
  { value: 'alimentation', label: 'Alimentation & Supérette' },
  { value: 'mode', label: 'Mode & Prêt-à-porter' },
  { value: 'cosmetique', label: 'Cosmétiques & Beauté' },
  { value: 'electronique', label: 'Électronique & Tech' },
  { value: 'quincaillerie', label: 'Quincaillerie & Travaux' },
  { value: 'pharmacie', label: 'Pharmacie & Santé' },
  { value: 'librairie', label: 'Librairie & Papeterie' },
] as const;
