import Dexie, { type EntityTable } from 'dexie';
import type { CartStatus } from '../audit/score';
import type { Verdict } from '../rules/types';
import type { Arm } from '../pilot/assign';

export interface AuditItem {
  itemId: string;
  verdict: Verdict;
  manual: boolean;
}

export interface AuditRecord {
  id?: number;
  createdAt: number;
  city: string;
  route: string;
  cartId: string;
  arm: Arm | null;
  status: CartStatus;
  contaminants: number;
  accepted: number;
  itemShare: number;
  areaShare: number;
  items: AuditItem[];
  /** Downscaled JPEG re-encoded through a canvas (no EXIF). Absent for synthetic records. */
  photo?: Blob;
  synthetic: boolean;
}

export interface PilotCart {
  cartId: string;
  route: string;
  arm: Arm;
  /** Created by the synthetic demo data loader; removed with it. */
  synthetic?: boolean;
}

export const db = new Dexie('cartcheck') as Dexie & {
  audits: EntityTable<AuditRecord, 'id'>;
  pilot: EntityTable<PilotCart, 'cartId'>;
};

db.version(1).stores({
  audits: '++id, createdAt, route, cartId',
  pilot: 'cartId, route, arm',
});
