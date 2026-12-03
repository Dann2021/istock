import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeCartTotals,
  formatActionLabel,
  formatFCFA,
  formatPaymentLabel,
  formatRoleLabel,
  pluralizeFr,
} from './utils.ts';

test('formatFCFA formats integer amounts with FCFA and no decimals', () => {
  const formatted = formatFCFA(745000);
  assert.ok(formatted.includes('745'));
  assert.ok(formatted.endsWith('FCFA'));
  assert.equal(formatted.includes(','), false);
});

test('computeCartTotals computes gross, clamped discount, and net total', () => {
  const res = computeCartTotals(
    [
      { quantite: 2, prix_unitaire: 165000 },
      { quantite: 1, prix_unitaire: 29000 },
    ],
    9000
  );
  assert.equal(res.sousTotal, 359000);
  assert.equal(res.remiseAppliquee, 9000);
  assert.equal(res.total, 350000);

  const clamped = computeCartTotals([{ quantite: 1, prix_unitaire: 20000 }], 50000);
  assert.equal(clamped.remiseAppliquee, 20000);
  assert.equal(clamped.total, 0);
});

test('French role, payment, action labels and pluralization', () => {
  assert.equal(formatRoleLabel('patron'), 'Patron');
  assert.equal(formatRoleLabel('gerant'), 'Gérant');
  assert.equal(formatRoleLabel('vendeur'), 'Caisse / Vendeur');
  assert.equal(formatPaymentLabel('mobile_money'), 'Mobile Money');
  assert.equal(formatActionLabel('annulation'), 'Annulation');
  assert.equal(pluralizeFr(0, 'vente'), '0 vente');
  assert.equal(pluralizeFr(1, 'article'), '1 article');
  assert.equal(pluralizeFr(3, 'article'), '3 articles');
});
