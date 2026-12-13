import { ARMS, diffInDiff, type Arm, type ArmSummary } from '../pilot/assign';
import type { AuditRecord } from './db';

const WEEK = 7 * 24 * 3600 * 1000;

/** Monday 00:00 (local) of the week containing t; used as the x-axis bucket. */
export function weekStart(t: number): number {
  const d = new Date(t);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
  return d.getTime();
}

/** Share of audited carts with at least one contaminant, per route per week. */
export function weeklyRouteShare(audits: AuditRecord[]) {
  const weeks = [...new Set(audits.map((a) => weekStart(a.createdAt)))].sort((a, b) => a - b);
  const routes = [...new Set(audits.map((a) => a.route))].sort();
  const series = routes.map((route) => ({
    route,
    values: weeks.map((w) => {
      const rows = audits.filter((a) => a.route === route && weekStart(a.createdAt) === w);
      return rows.length ? rows.filter((a) => a.contaminants > 0).length / rows.length : null;
    }),
  }));
  return { weeks, series };
}

export function contaminantCounts(audits: AuditRecord[]): [string, number][] {
  const counts = new Map<string, number>();
  for (const a of audits) for (const i of a.items) if (i.verdict === 'reject') counts.set(i.itemId, (counts.get(i.itemId) ?? 0) + 1);
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

/** Before/after contaminated-cart share per pilot arm around an intervention date. */
export function pilotSummary(audits: AuditRecord[], interventionAt: number) {
  const rows: ArmSummary[] = ARMS.map((arm: Arm) => {
    const inArm = audits.filter((a) => a.arm === arm);
    const before = inArm.filter((a) => a.createdAt < interventionAt);
    const after = inArm.filter((a) => a.createdAt >= interventionAt);
    const share = (xs: AuditRecord[]) => (xs.length ? xs.filter((a) => a.contaminants > 0).length / xs.length : NaN);
    return { arm, before: share(before), after: share(after), nBefore: before.length, nAfter: after.length };
  });
  return { rows, did: diffInDiff(rows) };
}

export function toCsv(audits: AuditRecord[]): string {
  const head = ['date', 'route', 'cart_id', 'city', 'pilot_arm', 'status', 'contaminants', 'accepted', 'item_share', 'area_share', 'items', 'synthetic'];
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const lines = audits.map((a) =>
    [
      new Date(a.createdAt).toISOString(),
      a.route,
      a.cartId,
      a.city,
      a.arm ?? '',
      a.status,
      String(a.contaminants),
      String(a.accepted),
      a.itemShare.toFixed(3),
      a.areaShare.toFixed(3),
      a.items.map((i) => `${i.itemId}:${i.verdict}`).join(' '),
      String(a.synthetic),
    ]
      .map(esc)
      .join(','),
  );
  return [head.join(','), ...lines].join('\n');
}

export function download(name: string, text: string, type = 'text/csv') {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export { WEEK };
