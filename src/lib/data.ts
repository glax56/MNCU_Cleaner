// Every read and write against the MNCU SQL database goes through this file.
// If a Rayfin API name or filter operator differs in your installed version,
// this is the only file to change.
//
// Filters use the Rayfin / GraphQL filter shape: { field: { op: value } }, with
// `and` / `or` arrays for combinations. Operators used: eq, neq, gte, lt, lte,
// startsWith, isNull, in.
import { rayfinClient } from '../services/rayfinClient';

// ---------- row types (plain objects, property names as in the entity classes) ----------

export interface QueueRow {
  pairKey: string;
  nameKey?: string;
  runId?: string;
  nameRaw?: string;
  nameTrimmed?: string;
  proposedClean?: string;
  matchedKey?: string;
  score?: number;
  runnerUp?: string;
  runnerUpScore?: number;
  margin?: number;
  mlRecommended?: number;
  reviewReason?: string;
  queuedAt?: Date;
  agentNote?: string;
  suggestedParent?: string;
  decisionId?: number;
  humanDecision?: string;
  matchChoice?: string;
  finalClean?: string;
  finalParent?: string;
  finalIndustry?: string;
  finalClientType?: string;
  reviewerNote?: string;
  reviewedBy?: string;
  reviewedAt?: Date;
  processedAt?: Date;
  sourceCount?: number;
}

export interface EntityRow {
  nameClean: string;
  effectiveParent?: string;
  mappedParent?: string;
  industry?: string;
  clientType?: string;
  rawCount?: number;
  hasOverride?: number;
}

export interface ParentRow { parent: string; entityCount?: number }

export interface StatsRow {
  pending: number;
  decided: number;
  entities: number;
  activeOverrides: number;
  overrideRows: number;
}

export interface RemappedRow {
  nameRaw: string;
  nameClean?: string;
  nameCleanEffective?: string;
}

export interface DecisionRow {
  decisionId: number;
  pairKey?: string;
  nameRaw?: string;
  humanDecision?: string;
  matchChoice?: string;
  finalClean?: string;
  finalParent?: string;
  reviewerNote?: string;
  reviewedBy?: string;
  reviewedAt?: Date;
  processedAt?: Date;
  isActive?: number;
}

export interface ParentOverrideRow {
  overrideId: number;
  batchId?: string;
  nameClean?: string;
  newParent?: string;
  previousParent?: string;
  comment?: string;
  appliedBy?: string;
  appliedAt?: Date;
  undoneBy?: string;
  undoneAt?: Date;
  isActive?: number;
}

export interface NameOverrideRow {
  overrideId: number;
  nameRaw?: string;
  previousClean?: string;
  newClean?: string;
  comment?: string;
  appliedBy?: string;
  appliedAt?: Date;
  undoneBy?: string;
  undoneAt?: Date;
  isActive?: number;
}

export interface DimRow {
  dimId: number;
  dimType: string;
  dimValue: string;
  sortOrder: number;
  isActive: boolean;
}

export type Filter = Record<string, unknown>;
export type Order = Record<string, 'asc' | 'desc'>;
export interface Page<T> { items: T[]; cursor?: string; hasMore: boolean }

// ---------- low-level helpers ----------

// The typed connector client is generated from the entity classes. It is used through
// a loose handle here so that one small API difference between Rayfin versions does
// not break the whole build; the row interfaces above give the screens their types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const mncu = (): any => (rayfinClient as any).connectors.mncu;

const DATE_FIELDS = new Set(['queuedAt', 'reviewedAt', 'processedAt', 'appliedAt', 'undoneAt', 'loadedAt']);

// Selected dates can come back as strings and booleans as 'true'/'false' (Rayfin 2.0).
function normalize<T>(row: Record<string, unknown>): T {
  const out: Record<string, unknown> = { ...row };
  for (const [k, v] of Object.entries(out)) {
    if (DATE_FIELDS.has(k) && typeof v === 'string') out[k] = new Date(v);
    else if (v === 'true') out[k] = true;
    else if (v === 'false') out[k] = false;
    else if (v === null) out[k] = undefined;
  }
  return out as T;
}

function rowsOf(result: unknown): Record<string, unknown>[] {
  if (Array.isArray(result)) return result;
  const r = result as Record<string, unknown> | null;
  const list = r?.items ?? r?.nodes ?? r?.data ?? r?.rows ?? [];
  return Array.isArray(list) ? (list as Record<string, unknown>[]) : [];
}

function build(entity: string, fields: readonly string[], where?: Filter, orderBy?: Order) {
  let q = mncu()[entity].select([...fields]);
  if (where && Object.keys(where).length) q = q.where(where);
  if (orderBy) q = q.orderBy(orderBy);
  return q;
}

/** Bounded list read. */
export async function list<T>(entity: string, fields: readonly string[], opts: { where?: Filter; orderBy?: Order; top?: number } = {}): Promise<T[]> {
  const res = await build(entity, fields, opts.where, opts.orderBy).first(opts.top ?? 500).execute();
  return rowsOf(res).map((r) => normalize<T>(r));
}

/** Cursor-paginated read for the big lists (queue, entities, raw names, logs). */
export async function page<T>(entity: string, fields: readonly string[], opts: { where?: Filter; orderBy?: Order; size?: number; after?: string } = {}): Promise<Page<T>> {
  let q = build(entity, fields, opts.where, opts.orderBy).first(opts.size ?? 200);
  if (opts.after) q = q.after(opts.after);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res: any = await q.executePaginated();
  const info = res?.pageInfo ?? res ?? {};
  return {
    items: rowsOf(res).map((r) => normalize<T>(r)),
    cursor: info.endCursor ?? undefined,
    hasMore: Boolean(info.hasNextPage),
  };
}

export async function one<T>(entity: string, fields: readonly string[], where: Filter): Promise<T | undefined> {
  return (await list<T>(entity, fields, { where, top: 1 }))[0];
}

async function create(entity: string, values: Record<string, unknown>) {
  return mncu()[entity].create(stripUndefined(values));
}

async function update(entity: string, key: Record<string, unknown>, values: Record<string, unknown>) {
  return mncu()[entity].update(key, stripUndefined(values));
}

function stripUndefined(v: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined));
}

// Filter helpers
export const eq = (field: string, value: unknown): Filter => ({ [field]: { eq: value } });
export const startsWith = (field: string, value: string): Filter => ({ [field]: { startsWith: value } });
export const isNull = (field: string, yes = true): Filter => ({ [field]: { isNull: yes } });
export const and = (...f: (Filter | undefined | false)[]): Filter => {
  const parts = f.filter(Boolean) as Filter[];
  return parts.length === 0 ? {} : parts.length === 1 ? parts[0] : { and: parts };
};
export const or = (...f: Filter[]): Filter => (f.length === 1 ? f[0] : { or: f });

// ---------- field lists ----------

export const QUEUE_LIST_FIELDS = ['pairKey', 'nameRaw', 'proposedClean', 'score', 'reviewReason', 'runId', 'queuedAt', 'mlRecommended', 'sourceCount'] as const;
export const QUEUE_FIELDS = [
  'pairKey', 'runId', 'nameRaw', 'nameTrimmed', 'proposedClean', 'matchedKey', 'score', 'runnerUp', 'runnerUpScore', 'margin',
  'mlRecommended', 'reviewReason', 'queuedAt', 'agentNote', 'suggestedParent', 'decisionId', 'humanDecision', 'matchChoice',
  'finalClean', 'finalParent', 'finalIndustry', 'finalClientType', 'reviewerNote', 'reviewedBy', 'reviewedAt', 'processedAt', 'sourceCount',
] as const;
export const ENTITY_FIELDS = ['nameClean', 'effectiveParent', 'industry', 'clientType', 'rawCount', 'hasOverride'] as const;
const DECISION_FIELDS = ['decisionId', 'pairKey', 'nameRaw', 'humanDecision', 'matchChoice', 'finalClean', 'finalParent', 'reviewerNote', 'reviewedBy', 'reviewedAt', 'processedAt', 'isActive'] as const;
const POV_FIELDS = ['overrideId', 'batchId', 'nameClean', 'newParent', 'previousParent', 'comment', 'appliedBy', 'appliedAt', 'undoneBy', 'undoneAt', 'isActive'] as const;
const NOV_FIELDS = ['overrideId', 'nameRaw', 'previousClean', 'newClean', 'comment', 'appliedBy', 'appliedAt', 'undoneBy', 'undoneAt', 'isActive'] as const;

// ---------- reads used by the screens ----------

export async function getStats(): Promise<StatsRow> {
  const r = await one<StatsRow>('ReviewStats', ['statsId', 'pending', 'decided', 'entities', 'activeOverrides', 'overrideRows'], {});
  return { pending: r?.pending ?? 0, decided: r?.decided ?? 0, entities: r?.entities ?? 0, activeOverrides: r?.activeOverrides ?? 0, overrideRows: r?.overrideRows ?? 0 };
}

export const getQueueRow = (pairKey: string) => one<QueueRow>('ReviewQueue', QUEUE_FIELDS, eq('pairKey', pairKey));
export const getEntity = (nameClean?: string) =>
  nameClean ? one<EntityRow>('Entity', ENTITY_FIELDS, eq('nameClean', nameClean)) : Promise.resolve(undefined);

export const getDims = () =>
  list<DimRow>('DimClientAttribute', ['dimId', 'dimType', 'dimValue', 'sortOrder', 'isActive'], { orderBy: { sortOrder: 'asc' }, top: 2000 });

export const searchParents = (prefix: string, top = 300) =>
  list<ParentRow>('Parent', ['parent', 'entityCount'], { where: prefix ? startsWith('parent', prefix) : undefined, orderBy: { entityCount: 'desc' }, top });

export const parentExists = async (name: string) => !!(await one<ParentRow>('Parent', ['parent'], eq('parent', name)));

export const decisionsPage = (after?: string) =>
  page<DecisionRow>('ReviewDecision', DECISION_FIELDS, { where: eq('isActive', 1), orderBy: { reviewedAt: 'desc' }, after });

export const getDecision = (decisionId: number) => one<DecisionRow>('ReviewDecision', DECISION_FIELDS, eq('decisionId', decisionId));

export const parentOverridesPage = (after?: string) =>
  page<ParentOverrideRow>('ParentOverride', POV_FIELDS, { orderBy: { overrideId: 'desc' }, after });

export const activeOverridesInBatch = (batchId: string) =>
  list<ParentOverrideRow>('ParentOverride', ['overrideId', 'batchId', 'nameClean'], { where: and(eq('batchId', batchId), eq('isActive', 1)), top: 5000 });

export const nameOverridesPage = (after?: string) =>
  page<NameOverrideRow>('NameOverride', NOV_FIELDS, { orderBy: { overrideId: 'desc' }, after });

export async function countActiveRemaps(): Promise<number> {
  return (await list<{ overrideId: number }>('NameOverride', ['overrideId'], { where: eq('isActive', 1), top: 10000 })).length;
}

export const entitiesWithParent = (parent: string) =>
  list<EntityRow>('Entity', ENTITY_FIELDS, { where: eq('effectiveParent', parent), top: 5000 });

// ---------- writes ----------

export async function createDecision(v: {
  pairKey: string; nameRaw?: string; proposedClean?: string; runId?: string;
  humanDecision: string; matchChoice: string; finalClean?: string; finalParent?: string;
  finalIndustry?: string; finalClientType?: string; reviewerNote?: string; reviewedBy: string;
}) {
  return create('ReviewDecision', { ...v, isActive: 1, reviewedAt: new Date() });
}

export const undoDecision = (decisionId: number, by: string) =>
  update('ReviewDecision', { decisionId }, { isActive: 0, undoneBy: by, undoneAt: new Date() });

export const createParentOverride = (v: { batchId: string; nameClean: string; newParent: string; previousParent: string; comment: string; appliedBy: string }) =>
  create('ParentOverride', { ...v, appliedAt: new Date(), isActive: 1 });

export const undoParentOverride = (overrideId: number, by: string) =>
  update('ParentOverride', { overrideId }, { isActive: 0, undoneBy: by, undoneAt: new Date() });

export const createNameOverride = (v: { nameRaw: string; previousClean: string; newClean: string; comment: string; appliedBy: string }) =>
  create('NameOverride', { ...v, appliedAt: new Date(), isActive: 1 });

export const undoNameOverride = (overrideId: number, by: string) =>
  update('NameOverride', { overrideId }, { isActive: 0, undoneBy: by, undoneAt: new Date() });

/** Adds an Industry / Client_Type value. dim_id may or may not be an identity column, so try both ways (as the Power App did). */
export async function addDim(dims: DimRow[], dimType: string, dimValue: string) {
  const nextId = Math.max(0, ...dims.map((d) => d.dimId)) + 1;
  const sortOrder = Math.max(0, ...dims.filter((d) => d.dimType === dimType).map((d) => d.sortOrder)) + 10;
  try {
    await create('DimClientAttribute', { dimId: nextId, dimType, dimValue, sortOrder, isActive: true });
  } catch {
    await create('DimClientAttribute', { dimType, dimValue, sortOrder, isActive: true });
  }
}

export function errorText(e: unknown): string {
  if (e instanceof Error) return e.message;
  try { return JSON.stringify(e); } catch { return String(e); }
}
