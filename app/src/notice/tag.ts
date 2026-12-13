import { jsPDF } from 'jspdf';
import qrcode from 'qrcode-generator';
import type { CartScore } from '../audit/score';
import { drawAnnotated } from '../audit/annotate';
import type { Arm } from '../pilot/assign';
import type { ItemVerdict, RulePack } from '../rules/types';

export interface TagInput {
  pack: RulePack;
  verdicts: ItemVerdict[];
  score: CartScore;
  photo: ImageBitmap;
  route: string;
  cartId: string;
  arm: Arm | null;
  /** Share of audited carts on this route with no contaminants, if enough audits exist. */
  routeCleanShare: number | null;
  date: Date;
}

const HEADLINE: Record<string, string> = {
  ok: 'Thank you - your recycling is sorted right',
  tag: 'Oops! Some items in this cart are not recyclable here',
  reject: 'Not collected today - please remove these items',
};

/** Items listed on one A5 tag; the rest are summarised so the page never overflows. */
const MAX_LISTED = 5;

/**
 * Feedback message by pilot arm. Control carts get the plain checklist only. The
 * community-norm wording is used only when it is true (at least half of the audited
 * carts on the route were clean); otherwise a neutral line is printed.
 */
export function armMessage(arm: Arm | null, routeCleanShare: number | null): string {
  if (arm === 'community') {
    if (routeCleanShare !== null && routeCleanShare >= 0.5) {
      return `Most of your neighbors get it right: ${Math.round(routeCleanShare * 100)}% of carts checked on your route had nothing that needed to come out. You can join them next week.`;
    }
    return 'Your neighbors are working to keep recycling clean. A quick check before you roll the cart out keeps the whole route on track.';
  }
  if (arm === 'educational') {
    return 'Why it matters: items that are not accepted have to be pulled off the sorting line by hand or end up mixed into bales, which can send good recyclables to landfill.';
  }
  return '';
}

/** Local calendar date (YYYY-MM-DD) of the audit. */
export function localDate(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function photoDataUrl(photo: ImageBitmap, verdicts: ItemVerdict[], numbers: number[], maxW = 1000): string {
  const scale = Math.min(1, maxW / photo.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(photo.width * scale);
  canvas.height = Math.round(photo.height * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  drawAnnotated(ctx, photo, verdicts, scale, null, numbers);
  return canvas.toDataURL('image/jpeg', 0.85);
}

/** Not-accepted items grouped by item type, in order of first appearance. */
function groupByItem(verdicts: ItemVerdict[]): ItemVerdict[][] {
  const groups = new Map<string, ItemVerdict[]>();
  for (const v of verdicts) {
    const g = groups.get(v.item.id);
    if (g) g.push(v);
    else groups.set(v.item.id, [v]);
  }
  return [...groups.values()];
}

export function buildTag(input: TagInput): jsPDF {
  const { pack, score, photo, route, cartId, arm, routeCleanShare, date } = input;
  const flagged = groupByItem(input.verdicts.filter((v) => !v.needsReview && v.rule.verdict === 'reject'));
  const listed = flagged.slice(0, MAX_LISTED);
  const doc = new jsPDF({ unit: 'mm', format: 'a5' });
  const W = 148;
  const H = 210;
  const M = 10;
  const textW = W - 2 * M;

  // Header band sized to the wrapped headline and subtitle.
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  const headline = doc.splitTextToSize(HEADLINE[score.status], textW);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  const subtitle = doc.splitTextToSize(`${pack.agency} recycling cart check  |  Route ${route || '-'}  |  Cart ${cartId || '-'}  |  ${localDate(date)}`, textW);
  const bandH = 6 + headline.length * 5.5 + subtitle.length * 3.8 + 3;
  const color = score.status === 'ok' ? [21, 128, 61] : score.status === 'tag' ? [180, 83, 9] : [185, 28, 28];
  doc.setFillColor(color[0], color[1], color[2]);
  doc.rect(0, 0, W, bandH, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text(headline, M, 10);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(subtitle, M, 10 + headline.length * 5.5 + 1);
  let y = bandH + 5;

  // Photo with the listed items numbered; height shrinks when many items must fit.
  const img = photoDataUrl(
    photo,
    listed.flat(),
    listed.flatMap((g, i) => g.map(() => i + 1)),
  );
  const maxImgH = listed.length > 3 ? 62 : 78;
  const imgH = Math.min(maxImgH, (textW * photo.height) / photo.width);
  const drawW = (imgH * photo.width) / photo.height;
  doc.addImage(img, 'JPEG', M + (textW - drawW) / 2, y, drawW, imgH);
  y += imgH + 6;

  doc.setTextColor(15, 23, 42);
  if (flagged.length === 0) {
    doc.setFontSize(10);
    doc.text(doc.splitTextToSize('Nothing in this cart needs to come out. Thank you for recycling right.', textW), M, y);
    y += 8;
  } else {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('Please keep these out of the recycling cart:', M, y);
    y += 5.5;
    listed.forEach((group, i) => {
      const v = group[0];
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      const count = group.length > 1 ? ` (${group.length})` : '';
      const head = doc.splitTextToSize(`${i + 1}. ${v.item.label}${count}: ${v.rule.where}`, textW);
      doc.text(head, M, y);
      y += head.length * 4.2 + 0.5;
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.5);
      const quote = doc.splitTextToSize(`"${v.rule.quote}" (${v.source.title})`, textW - 4);
      doc.text(quote, M + 4, y);
      y += quote.length * 3.3 + 2;
    });
    if (flagged.length > listed.length) {
      const more = flagged.slice(listed.length).reduce((n, g) => n + g.length, 0);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      doc.text(`+ ${more} more item(s) not accepted - ask your hauler or see the guide below.`, M, y);
      y += 5;
    }
  }

  const message = armMessage(arm, routeCleanShare);
  const qrSize = 24;
  const footerTop = H - M - qrSize;
  if (message) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const lines = doc.splitTextToSize(message, textW);
    // Start a second page rather than overlap the footer.
    if (y + lines.length * 4 + 2 > footerTop) {
      doc.addPage();
      y = M + 5;
    }
    doc.text(lines, M, y + 2);
  }

  const guide = pack.sources[pack.guide];
  const qr = qrcode(0, 'M');
  qr.addData(guide.url);
  qr.make();
  doc.setPage(1);
  doc.addImage(qr.createDataURL(4, 0), 'GIF', W - M - qrSize, footerTop, qrSize, qrSize);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    doc.splitTextToSize(`Full ${pack.name} sorting guide: scan the code or visit ${guide.url}\nRules checked ${pack.checked}. Generated by CartCheck.`, textW - qrSize - 4),
    M,
    footerTop + 8,
  );
  return doc;
}
