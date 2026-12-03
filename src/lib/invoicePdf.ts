import { jsPDF } from 'jspdf';
import type { Magasin, Vente } from './types';
import { formatDateTime, formatFCFA, formatPaymentLabel } from './utils';

export function sanitizePdfText(text: string | null | undefined): string {
  if (!text) return '';
  return String(text)
    .replace(/[\u00a0\u202f]/g, ' ')
    .replace(/[’‘]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[—–]/g, '-')
    .replace(/…/g, '...')
    .replace(/œ/g, 'oe')
    .replace(/Œ/g, 'OE');
}

export function formatInvoiceNumber(vente: Pick<Vente, 'id' | 'date'>): string {
  const match = String(vente.date || '').match(/^(\d{4})/);
  const year = match ? match[1] : String(new Date().getFullYear());
  const padded = String(vente.id).padStart(5, '0');
  return `FAC-${year}-${padded}`;
}

export function formatPdfMoney(value: number | null | undefined, devise?: string | null): string {
  const formatted = sanitizePdfText(formatFCFA(value));
  const cleanDevise = sanitizePdfText(devise?.trim());
  if (cleanDevise && cleanDevise !== 'FCFA' && cleanDevise !== 'XAF') {
    return formatted.replace(/FCFA$/, cleanDevise);
  }
  return formatted;
}

export function getInvoiceFilename(venteId: number): string {
  return `facture-vente-${venteId}.pdf`;
}

export function buildInvoicePdfDocument(vente: Vente, magasin?: Magasin | null): jsPDF {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: false,
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 15;
  const contentWidth = pageWidth - margin * 2;
  const devise = magasin?.devise || 'FCFA';
  const deviseLabel =
    devise.toUpperCase() === 'XAF' || devise.toUpperCase() === 'FCFA'
      ? 'FCFA (XAF)'
      : sanitizePdfText(devise);
  const storeName = sanitizePdfText(magasin?.nom || 'Valmont Gestion');
  const storeAddress = sanitizePdfText(magasin?.adresse || 'Libreville, Gabon');
  const storePhone = sanitizePdfText(magasin?.telephone || '');
  const storeEmail = sanitizePdfText(magasin?.email || '');
  const storeNif = sanitizePdfText(magasin?.nif_rccm || '');
  const storeFooter = sanitizePdfText(magasin?.pied_facture || '');
  const tauxTva = Math.max(0, Math.min(30, Math.round(Number(magasin?.taux_tva || 0))));

  const invoiceNumber = formatInvoiceNumber(vente);
  const saleDate = sanitizePdfText(formatDateTime(vente.date));
  const isCanceled = vente.statut === 'annulee';

  // Barre d'accent supérieure
  doc.setFillColor(79, 107, 255);
  doc.rect(0, 0, pageWidth, 4, 'F');

  // En-tête gauche : Informations complètes du magasin
  let y = 15;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.setTextColor(15, 23, 42);
  doc.text(storeName, margin, y);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  y += 5.5;
  const addressLines = doc.splitTextToSize(storeAddress, 98) as string[];
  doc.text(addressLines, margin, y);
  y += addressLines.length * 4.2;

  if (storePhone) {
    doc.text(sanitizePdfText(`Tél. : ${storePhone}`), margin, y);
    y += 4.2;
  }
  if (storeEmail) {
    doc.text(sanitizePdfText(`E-mail : ${storeEmail}`), margin, y);
    y += 4.2;
  }
  if (storeNif) {
    doc.setFont('helvetica', 'bold');
    doc.text(sanitizePdfText(`NIF / RCCM : ${storeNif}`), margin, y);
    doc.setFont('helvetica', 'normal');
    y += 4.2;
  }
  doc.text(sanitizePdfText(`Devise : ${deviseLabel}`), margin, y);

  // En-tête droite : Métadonnées facture
  let rightY = 15;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(79, 107, 255);
  doc.text('FACTURE', pageWidth - margin, rightY, { align: 'right' });

  rightY += 6.5;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(invoiceNumber, pageWidth - margin, rightY, { align: 'right' });

  rightY += 5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text(`Vente #${vente.id}`, pageWidth - margin, rightY, { align: 'right' });

  rightY += 4.5;
  doc.text(`Date : ${saleDate}`, pageWidth - margin, rightY, { align: 'right' });

  rightY += 5;
  doc.setFont('helvetica', 'bold');
  if (isCanceled) {
    doc.setTextColor(225, 29, 72);
    doc.text('STATUT : ANNULÉE', pageWidth - margin, rightY, { align: 'right' });
  } else {
    doc.setTextColor(5, 150, 105);
    doc.text('STATUT : VALIDÉE', pageWidth - margin, rightY, { align: 'right' });
  }

  y = Math.max(y, rightY) + 7;

  // Séparateur
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.3);
  doc.line(margin, y, pageWidth - margin, y);
  y += 6;

  // Bandeau d'annulation
  if (isCanceled) {
    const motif = sanitizePdfText(vente.motif_annulation || 'Non précisé');
    const canceledBy = sanitizePdfText(vente.annulee_par_nom || 'Responsable');
    const cancelLines = doc.splitTextToSize(
      `Motif : ${motif}`,
      contentWidth - 8
    ) as string[];
    const boxHeight = 12 + cancelLines.length * 4.5;
    doc.setFillColor(255, 241, 242);
    doc.setDrawColor(253, 164, 175);
    doc.roundedRect(margin, y, contentWidth, boxHeight, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(190, 18, 60);
    doc.text(`FACTURE ANNULÉE (${canceledBy})`, margin + 4, y + 6);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.text(cancelLines, margin + 4, y + 11);
    y += boxHeight + 6;
  }

  // Bloc Client & Détails de caisse (hauteur dynamique)
  const clientLinesLeft: string[] = [];
  if (vente.client_telephone) {
    clientLinesLeft.push(sanitizePdfText(`Tél. : ${vente.client_telephone}`));
  }
  if (vente.client_email) {
    clientLinesLeft.push(sanitizePdfText(`E-mail : ${vente.client_email}`));
  }
  if (vente.client_adresse) {
    const adrWrap = doc.splitTextToSize(
      sanitizePdfText(`Adresse : ${vente.client_adresse}`),
      contentWidth / 2 - 10
    ) as string[];
    clientLinesLeft.push(...adrWrap);
  }
  if (clientLinesLeft.length === 0) {
    clientLinesLeft.push(sanitizePdfText(`Règlement : ${formatPaymentLabel(vente.mode_paiement)}`));
  }

  const lignes = vente.lignes ?? [];
  const totalUnites = lignes.reduce((sum, l) => sum + Number(l.quantite || 0), 0);
  const sellerLabel = vente.employe_poste
    ? `${vente.employe_nom || '-'} (${vente.employe_poste})`
    : vente.employe_nom || '-';

  const rightDetailsLines = [
    sanitizePdfText(`Caissier : ${sellerLabel}`),
    sanitizePdfText(`Règlement : ${formatPaymentLabel(vente.mode_paiement)}`),
    sanitizePdfText(`Référence : ${invoiceNumber}`),
    sanitizePdfText(`Articles : ${totalUnites || lignes.length} unité(s)`),
  ];

  const leftHeight = 14 + clientLinesLeft.length * 4.2;
  const rightHeight = 9 + rightDetailsLines.length * 4.3;
  const infoBoxHeight = Math.max(22, leftHeight, rightHeight) + 2;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, y, contentWidth, infoBoxHeight, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text('FACTURÉ À', margin + 4, y + 5.5);
  doc.text('DÉTAILS DE CAISSE', margin + contentWidth / 2 + 4, y + 5.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text(
    sanitizePdfText(vente.client_nom || 'Client comptoir'),
    margin + 4,
    y + 11
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.3);
  doc.setTextColor(71, 85, 105);
  clientLinesLeft.forEach((line, idx) => {
    doc.text(line, margin + 4, y + 15.8 + idx * 4.2);
  });

  rightDetailsLines.forEach((line, idx) => {
    doc.text(line, margin + contentWidth / 2 + 4, y + 11 + idx * 4.3);
  });

  y += infoBoxHeight + 7;

  // Colonnes du tableau (largeur totale 180mm)
  const colArticleX = margin + 3;
  const colRefX = margin + 84;
  const colQtyX = margin + 120;
  const colUnitX = margin + 150;
  const colTotalX = pageWidth - margin - 3;

  const drawTableHeader = (topY: number) => {
    doc.setFillColor(15, 23, 42);
    doc.rect(margin, topY, contentWidth, 8.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(255, 255, 255);
    doc.text('Article / Désignation', colArticleX, topY + 5.7);
    doc.text('Réf.', colRefX, topY + 5.7);
    doc.text('Qté', colQtyX, topY + 5.7, { align: 'right' });
    doc.text('P.U.', colUnitX, topY + 5.7, { align: 'right' });
    doc.text('Total', colTotalX, topY + 5.7, { align: 'right' });
  };

  drawTableHeader(y);
  y += 8.5;

  let computedSubtotal = 0;

  if (lignes.length === 0) {
    doc.setDrawColor(226, 232, 240);
    doc.rect(margin, y, contentWidth, 10, 'D');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(71, 85, 105);
    doc.text('Détail des articles non disponible', colArticleX, y + 6.5);
    y += 10;
    computedSubtotal = Math.max(0, (vente.total || 0) + (vente.remise || 0));
  } else {
    lignes.forEach((ligne, idx) => {
      const nameText = sanitizePdfText(ligne.article_nom || `Article #${ligne.article_id}`);
      const refText = sanitizePdfText(ligne.article_reference || '-');
      const serialText = sanitizePdfText(ligne.article_imei || ligne.article_code_barres || '');
      const nameLines = doc.splitTextToSize(nameText, 76) as string[];
      const hasSerial = Boolean(serialText);
      const rowHeight = Math.max(8.5, nameLines.length * 4.3 + (hasSerial ? 4.2 : 0) + 3.8);

      if (y + rowHeight > 250) {
        doc.addPage();
        y = 18;
        drawTableHeader(y);
        y += 8.5;
      }

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, y, contentWidth, rowHeight, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, y + rowHeight, pageWidth - margin, y + rowHeight);

      const lineTotal = Math.round(ligne.quantite * ligne.prix_unitaire);
      computedSubtotal += lineTotal;

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(nameLines, colArticleX, y + 5.3);

      if (hasSerial) {
        const serialY = y + 5.3 + nameLines.length * 4.2;
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(sanitizePdfText(`N° série / Code : ${serialText}`).slice(0, 44), colArticleX, serialY);
      }

      doc.setFontSize(8);
      doc.setTextColor(100, 116, 139);
      doc.text(refText.slice(0, 16), colRefX, y + 5.3);

      doc.setFontSize(9);
      doc.setTextColor(15, 23, 42);
      doc.text(String(ligne.quantite), colQtyX, y + 5.3, { align: 'right' });
      doc.text(formatPdfMoney(ligne.prix_unitaire, devise), colUnitX, y + 5.3, {
        align: 'right',
      });

      doc.setFont('helvetica', 'bold');
      doc.text(formatPdfMoney(lineTotal, devise), colTotalX, y + 5.3, { align: 'right' });

      y += rowHeight;
    });
  }

  y += 8;
  const remise = Math.max(0, Math.round(vente.remise || 0));
  const netTotal = Math.max(0, Math.round(vente.total || 0));
  const hasMontantRecu = vente.montant_recu !== undefined && vente.montant_recu !== null;
  const montantRecu = hasMontantRecu ? Math.max(0, Math.round(Number(vente.montant_recu))) : 0;
  const monnaieRendue = hasMontantRecu
    ? Math.max(0, Math.round(Number(vente.monnaie_rendue ?? montantRecu - netTotal)))
    : 0;
  const hasTva = tauxTva > 0;
  const totalHt = hasTva ? Math.round(netTotal / (1 + tauxTva / 100)) : netTotal;
  const montantTva = hasTva ? Math.max(0, netTotal - totalHt) : 0;

  // Hauteur dynamique du bloc récapitulatif
  let summaryRows = 2; // Sous-total + Remise
  if (hasTva) summaryRows += 2; // Total HT + TVA
  summaryRows += 1; // NET A PAYER
  if (hasMontantRecu) summaryRows += 2; // Montant reçu + Monnaie rendue
  const summaryHeight = 14 + summaryRows * 5.6;

  if (y + summaryHeight > 268) {
    doc.addPage();
    y = 20;
  }

  // Bloc gauche : Observations / note de vente si présente
  const noteText = sanitizePdfText(vente.note || '');
  if (noteText) {
    const noteWidth = contentWidth - 86;
    const noteLines = doc.splitTextToSize(noteText, noteWidth - 8) as string[];
    const noteBoxH = Math.max(24, 11 + noteLines.length * 4.3);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, y, noteWidth, noteBoxH, 2, 2, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('OBSERVATIONS / GARANTIE', margin + 4, y + 5.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(51, 65, 85);
    doc.text(noteLines, margin + 4, y + 10.5);
  }

  // Bloc droite : Récapitulatif financier
  const summaryWidth = 80;
  const summaryX = pageWidth - margin - summaryWidth;

  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(summaryX, y, summaryWidth, summaryHeight, 2, 2, 'FD');

  let sy = y + 6.5;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.8);
  doc.setTextColor(71, 85, 105);

  doc.text('Sous-total', summaryX + 4, sy);
  doc.text(formatPdfMoney(computedSubtotal, devise), summaryX + summaryWidth - 4, sy, {
    align: 'right',
  });
  sy += 5.5;

  doc.text('Remise', summaryX + 4, sy);
  doc.text(`- ${formatPdfMoney(remise, devise)}`, summaryX + summaryWidth - 4, sy, {
    align: 'right',
  });
  sy += 5.5;

  if (hasTva) {
    doc.text('Total HT', summaryX + 4, sy);
    doc.text(formatPdfMoney(totalHt, devise), summaryX + summaryWidth - 4, sy, {
      align: 'right',
    });
    sy += 5.5;

    doc.text(`TVA (${tauxTva}%)`, summaryX + 4, sy);
    doc.text(formatPdfMoney(montantTva, devise), summaryX + summaryWidth - 4, sy, {
      align: 'right',
    });
    sy += 5.5;
  }

  doc.setDrawColor(203, 213, 225);
  doc.line(summaryX + 4, sy - 2, summaryX + summaryWidth - 4, sy - 2);
  sy += 3;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(79, 107, 255);
  doc.text(hasTva ? 'NET À PAYER (TTC)' : 'NET À PAYER', summaryX + 4, sy);
  doc.text(formatPdfMoney(netTotal, devise), summaryX + summaryWidth - 4, sy, {
    align: 'right',
  });
  sy += 6;

  if (hasMontantRecu) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(71, 85, 105);
    doc.text('Montant reçu', summaryX + 4, sy);
    doc.text(formatPdfMoney(montantRecu, devise), summaryX + summaryWidth - 4, sy, {
      align: 'right',
    });
    sy += 5;

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(5, 150, 105);
    doc.text('Monnaie rendue', summaryX + 4, sy);
    doc.text(formatPdfMoney(monnaieRendue, devise), summaryX + summaryWidth - 4, sy, {
      align: 'right',
    });
  }

  // Pied de page avec conditions personnalisées du magasin
  const footerBaseY = storeFooter ? 276 : 282;
  doc.setDrawColor(226, 232, 240);
  doc.line(margin, footerBaseY - 4.5, pageWidth - margin, footerBaseY - 4.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(71, 85, 105);
  let fy = footerBaseY;
  if (storeFooter) {
    const fLines = doc.splitTextToSize(storeFooter, contentWidth) as string[];
    doc.text(fLines.slice(0, 2), pageWidth / 2, fy, { align: 'center' });
    fy += Math.min(2, fLines.length) * 3.8 + 1;
  }

  doc.setTextColor(100, 116, 139);
  doc.text(
    sanitizePdfText(`Merci pour votre confiance - ${storeName}`),
    pageWidth / 2,
    fy,
    { align: 'center' }
  );
  doc.text(
    sanitizePdfText(
      `Facture ${invoiceNumber} générée électroniquement · Montants en ${deviseLabel}`
    ),
    pageWidth / 2,
    fy + 3.8,
    { align: 'center' }
  );

  return doc;
}

export function generateInvoicePdfBytes(vente: Vente, magasin?: Magasin | null): Uint8Array {
  const doc = buildInvoicePdfDocument(vente, magasin);
  return new Uint8Array(doc.output('arraybuffer'));
}

export function downloadSaleInvoicePdf(vente: Vente, magasin?: Magasin | null): string {
  const filename = getInvoiceFilename(vente.id);
  const doc = buildInvoicePdfDocument(vente, magasin);
  doc.save(filename);
  return filename;
}
