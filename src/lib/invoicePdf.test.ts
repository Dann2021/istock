import assert from 'node:assert/strict';
import test from 'node:test';
import {
  formatInvoiceNumber,
  formatPdfMoney,
  generateInvoicePdfBytes,
  getInvoiceFilename,
  sanitizePdfText,
} from './invoicePdf.ts';
import type { Magasin, Vente } from './types.ts';

const sampleStore: Magasin = {
  id: 1,
  nom: 'ÉlectroTech Libreville',
  adresse: 'Boulevard Triomphal, Libreville, Gabon',
  telephone: '+241 07 12 34 56',
  email: 'facturation@electrotech.ga',
  nif_rccm: 'NIF 789456-G / RCCM LBV-2026-B-10',
  pied_facture: 'Garantie atelier 12 mois avec présentation de cette facture.',
  taux_tva: 18,
  logo: '',
  devise: 'FCFA',
  patron_id: 1,
};

const sampleSale: Vente = {
  id: 42,
  date: '2026-04-15 14:35:00',
  client_id: 5,
  client_nom: 'Mba Ndong Jean',
  client_telephone: '+241 06 44 22 11',
  client_adresse: 'Quartier Batterie IV, Libreville',
  client_email: 'jean.mba@example.ga',
  employe_id: 2,
  employe_nom: 'Koumba Grace',
  employe_poste: 'Caissière principale',
  total: 745000,
  remise: 5000,
  montant_recu: 750000,
  monnaie_rendue: 5000,
  note: 'Livraison avec boîte scellée et housse offerte.',
  mode_paiement: 'mobile_money',
  statut: 'validee',
  annulee_par: null,
  annulee_par_nom: null,
  date_annulation: null,
  motif_annulation: null,
  magasin_id: 1,
  benefice: 185432,
  lignes: [
    {
      id: 101,
      vente_id: 42,
      article_id: 10,
      article_nom: 'Samsung Galaxy A55 5G 256Go',
      article_reference: 'SAM-A55-256',
      article_imei: 'IMEI3589100023412',
      quantite: 2,
      prix_unitaire: 375000,
      prix_achat_unitaire: 282284,
    },
  ],
};

test('sanitizePdfText replaces NBSP and typographic punctuation cleanly', () => {
  assert.equal(sanitizePdfText('745\u202f000\u00a0FCFA'), '745 000 FCFA');
  assert.equal(sanitizePdfText('L’article — “Pro”…'), 'L\'article - "Pro"...');
  assert.equal(formatPdfMoney(745000, 'FCFA'), '745 000 FCFA');
  assert.equal(formatPdfMoney(745000, 'XAF'), '745 000 FCFA');
  assert.equal(formatInvoiceNumber(sampleSale), 'FAC-2026-00042');
  assert.equal(getInvoiceFilename(42), 'facture-vente-42.pdf');
});

test('generateInvoicePdfBytes outputs enriched PDF with store fiscal info, TVA, client contact, IMEI, change, and zero purchase cost', () => {
  const bytes = generateInvoicePdfBytes(sampleSale, sampleStore);
  assert.ok(bytes.length > 500, 'PDF should have non-trivial size');

  const rawText = new TextDecoder('latin1').decode(bytes);
  assert.ok(rawText.startsWith('%PDF-'), 'Must start with PDF magic header');
  assert.ok(rawText.trimEnd().endsWith('%%EOF'), 'Must end with EOF marker');

  assert.ok(rawText.includes('FACTURE'));
  assert.ok(rawText.includes('FAC-2026-00042'));
  assert.ok(rawText.includes('NIF 789456-G / RCCM LBV-2026-B-10'));
  assert.ok(rawText.includes('facturation@electrotech.ga'));
  assert.ok(rawText.includes('Mba Ndong Jean'));
  assert.ok(rawText.includes('+241 06 44 22 11'));
  assert.ok(rawText.includes('Quartier Batterie IV, Libreville'));
  assert.ok(rawText.includes('Koumba Grace'));
  assert.ok(rawText.includes('Samsung Galaxy A55 5G 256Go'));
  assert.ok(rawText.includes('IMEI3589100023412'));
  assert.ok(rawText.includes('745 000 FCFA'));
  assert.ok(rawText.includes('750 000 FCFA'));
  assert.ok(rawText.includes('TVA \\(18%\\)') || rawText.includes('TVA (18%)'));
  assert.ok(rawText.includes('Garantie atelier 12 mois'));
  assert.ok(rawText.includes('Livraison avec'));
  assert.ok(rawText.includes('Mobile Money'));

  // Never expose profit or unit purchase price on customer invoice
  assert.equal(rawText.includes('185 432'), false);
  assert.equal(rawText.includes('185432'), false);
  assert.equal(rawText.includes('282 284'), false);
  assert.equal(rawText.includes('282284'), false);
  assert.equal(rawText.includes('Bénéfice'), false);
});

test('generateInvoicePdfBytes marks canceled sales and includes cancellation reason', () => {
  const canceledSale: Vente = {
    ...sampleSale,
    id: 43,
    client_nom: null,
    client_telephone: '',
    client_adresse: '',
    client_email: '',
    statut: 'annulee',
    annulee_par: 1,
    annulee_par_nom: 'Biyoghe Alain',
    motif_annulation: 'Erreur de saisie caisse',
  };
  const bytes = generateInvoicePdfBytes(canceledSale, sampleStore);
  const rawText = new TextDecoder('latin1').decode(bytes);

  assert.ok(rawText.includes('FAC-2026-00043'));
  assert.ok(rawText.includes('Client comptoir'));
  assert.ok(rawText.includes('ANNUL'));
  assert.ok(rawText.includes('Biyoghe Alain'));
  assert.ok(rawText.includes('Erreur de saisie caisse'));
});
