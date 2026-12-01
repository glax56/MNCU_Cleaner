import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  and, or, eq, startsWith, isNull, page, errorText, getEntity, searchParents, entitiesWithParent,
  createParentOverride, undoParentOverride, activeOverridesInBatch, parentOverridesPage, ENTITY_FIELDS,
  type EntityRow, type ParentRow, type ParentOverrideRow, type StatsRow, type Filter,
} from '../lib/data';
import { fmtDate, plural } from '../lib/logic';
import { Chip, SearchBox, Card, LoadMore, Busy, useNotify } from '../components/ui';

type RollFilter = 'all' | 'override' | 'noparent';
interface Sel { nameClean: string; parent: string }
interface Sib { nameClean: string; parent: string; action: 'move' | 'keep' | 'remove' }

function entityFilter(f: RollFilter, s: string): Filter {
  const t = s;
  if (f === 'override') return and(eq('hasOverride', 1), t ? or(startsWith('nameClean', t), startsWith('effectiveParent', t)) : undefined);
  if (f === 'noparent') return and(isNull('effectiveParent'), t ? startsWith('nameClean', t) : undefined);
  return t ? or(startsWith('nameClean', t), startsWith('effectiveParent', t)) : {};
}

const batchId = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `B${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

export function ParentRollupScreen({ me, stats, refreshStats }: { me: string; stats: StatsRow; refreshStats: () => Promise<void> }) {
  const notify = useNotify();
  const [showLog, setShowLog] = useState(false);
  const [prompt, setPrompt] = useState(false);
  const [msg, setMsg] = useState('');

  // ----- entity list -----
  const [filter, setFilter] = useState<RollFilter>('all');
  const [search, setSearch] = useState('');
  const [ents, setEnts] = useState<EntityRow[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const loadEnts = useCallback(async (after?: string) => {
    setBusy(true);
    try {
      const p = await page<EntityRow>('Entity', ENTITY_FIELDS, { where: entityFilter(filter, search.trim()), orderBy: { nameClean: 'asc' }, size: 300, after });
      setEnts((old) => (after ? [...old, ...p.items] : p.items));
      setCursor(p.cursor); setHasMore(p.hasMore);
    } catch (e) {
      notify(`Could not load entities: ${errorText(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  }, [filter, search, notify]);
  useEffect(() => { void loadEnts(); }, [loadEnts]);

  // ----- selection -----
  const [sel, setSel] = useState<Sel[]>([]);
  const isSel = (n: string) => sel.some((s) => s.nameClean === n);
  const toggle = (e: EntityRow) =>
    setSel((old) => (old.some((s) => s.nameClean === e.nameClean) ? old.filter((s) => s.nameClean !== e.nameClean) : [...old, { nameClean: e.nameClean, parent: e.effectiveParent ?? '' }]));
  const selectAllShown = () =>
    setSel((old) => [...old, ...ents.filter((e) => !old.some((s) => s.nameClean === e.nameClean)).map((e) => ({ nameClean: e.nameClean, parent: e.effectiveParent ?? '' }))]);

  // ----- target parent -----
  const [newParent, setNewParent] = useState('');
  const [reason, setReason] = useState('');
  const [parents, setParents] = useState<ParentRow[]>([]);
  useEffect(() => {
    const h = setTimeout(() => searchParents(newParent.trim()).then(setParents).catch(() => setParents([])), 300);
    return () => clearTimeout(h);
  }, [newParent]);

  // raw-name total for the preview
  const [rawTotal, setRawTotal] = useState(0);
  const rawCounts = useMemo(() => new Map(ents.map((e) => [e.nameClean, e.rawCount ?? 0])), [ents]);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let total = 0;
      for (const s of sel) total += rawCounts.get(s.nameClean) ?? (await getEntity(s.nameClean).catch(() => undefined))?.rawCount ?? 0;
      if (!cancelled) setRawTotal(total);
    })();
    return () => { cancelled = true; };
  }, [sel, rawCounts]);

  // ----- siblings prompt -----
  const [sibs, setSibs] = useState<Sib[]>([]);
  const [saving, setSaving] = useState(false);
  const p = newParent.trim();
  const cm = reason.trim();

  const apply = async () => {
    if (sel.length === 0) return notify('Select at least one entity on the left', 'warning');
    if (!p) return notify('Enter or pick a parent name', 'warning');
    if (!cm) return notify('Add a reason for this override', 'warning');
    // Other entities that currently share a parent with the selection (one query per parent).
    setSaving(true);
    try {
      const curParents = [...new Set(sel.map((s) => s.parent).filter(Boolean))];
      const found: Sib[] = [];
      for (const cp of curParents) {
        for (const x of await entitiesWithParent(cp)) {
          const par = x.effectiveParent ?? '';
          if (!isSel(x.nameClean) && par !== p && !found.some((f) => f.nameClean === x.nameClean)) found.push({ nameClean: x.nameClean, parent: par, action: 'move' });
        }
      }
      setSibs(found);
      if (found.length === 0) await write([]);
      else setPrompt(true);
    } catch (e) {
      notify(`Could not check other entities on that parent: ${errorText(e)}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const write = async (siblings: Sib[]) => {
    const batch = batchId();
    const nMove = siblings.filter((s) => s.action === 'move').length;
    const nKeep = siblings.filter((s) => s.action === 'keep').length;
    const nRemove = siblings.filter((s) => s.action === 'remove').length;
    const set = [
      ...sel.map((a) => ({ nameClean: a.nameClean, newParent: p, role: 'selected' })),
      ...siblings.filter((b) => b.action !== 'keep').map((b) => ({
        nameClean: b.nameClean,
        newParent: b.action === 'move' ? p : '',
        role: b.action === 'move' ? `moved with selection from ${b.parent}` : `parent removed, was ${b.parent}`,
      })),
    ];
    setSaving(true);
    let done = 0;
    try {
      // One override row per entity, same batch. The view shows it immediately; the notebook applies it to Master_Name_Cleanup.
      for (const e of set) {
        const prev = (await getEntity(e.nameClean))?.effectiveParent ?? '';
        await createParentOverride({
          batchId: batch, nameClean: e.nameClean, newParent: e.newParent, previousParent: prev,
          comment: cm + (e.role === 'selected' ? '' : `   [${e.role}]`), appliedBy: me,
        });
        done++;
      }
      setMsg(`Override applied (batch ${batch}): ${sel.length} selected${nMove ? `,  ${nMove} moved with them` : ''}${nRemove ? `,  ${nRemove} parent removed` : ''}${nKeep ? `,  ${nKeep} kept on their old parent` : ''}   →   “${p}”`);
      notify(`Override applied to ${plural(set.length, 'entity', 'entities')}`, 'success');
      setSel([]); setSibs([]); setPrompt(false); setNewParent(''); setReason('');
    } catch (e) {
      setMsg(`Save failed after ${done} of ${set.length} rows (batch ${batch}): ${errorText(e)}`);
      notify(`Save failed: ${errorText(e)}`, 'error');
    } finally {
      setSaving(false);
      await Promise.all([loadEnts(), refreshStats()]);
    }
  };

  // ----- override log -----
  const [log, setLog] = useState<ParentOverrideRow[]>([]);
  const [logCursor, setLogCursor] = useState<string>();
  const [logMore, setLogMore] = useState(false);
  const [logBusy, setLogBusy] = useState(false);
  const [batchCounts, setBatchCounts] = useState<Record<string, number>>({});
  const loadLog = useCallback(async (after?: string) => {
    setLogBusy(true);
    try {
      const pg = await parentOverridesPage(after);
      const rows = after ? [...log, ...pg.items] : pg.items;
      setLog(rows); setLogCursor(pg.cursor); setLogMore(pg.hasMore);
      const counts: Record<string, number> = {};
      for (const b of new Set(rows.filter((r) => r.isActive === 1 && r.batchId).map((r) => r.batchId!))) {
        counts[b] = (await activeOverridesInBatch(b)).length;
      }
      setBatchCounts(counts);
    } catch (e) {
      notify(`Could not load the override log: ${errorText(e)}`, 'error');
    } finally {
      setLogBusy(false);
    }
  }, [log, notify]);
  useEffect(() => { if (showLog) void loadLog(); }, [showLog]); // eslint-disable-line react-hooks/exhaustive-deps

  const undoRows = async (ids: number[], label: string) => {
    if (ids.length === 0) return notify('Nothing to undo', 'warning');
    try {
      // Mark rows undone; the view falls back to the previous active override, else the parent before any override.
      for (const id of ids) await undoParentOverride(id, me);
      setMsg(`${label}: ${plural(ids.length, 'override')} reversed`);
      notify(`Undone: ${plural(ids.length, 'override')} reversed`, 'info');
    } catch (e) {
      setMsg(`Undo failed: ${errorText(e)}`);
      notify(`Undo failed: ${errorText(e)}`, 'error');
    } finally {
      await Promise.all([loadLog(), loadEnts(), refreshStats()]);
    }
  };

  // ===================== render =====================
  return (
    <div className="page">
      <div className="page-bar">
        <button type="button" className="btn btn-ghost" onClick={() => { setPrompt(false); setShowLog(!showLog); }}>
          {showLog ? '←  Back to rollup' : `⟲  Override log (${stats.overrideRows})`}
        </button>
      </div>

      {showLog && (
        <Card title="OVERRIDE LOG — newest first; undo a single entity or a whole batch">
          <table className="grid">
            <thead><tr><th>STATUS</th><th>ENTITY  /  PARENT CHANGE</th><th>APPLIED BY  /  REASON</th><th>UNDO</th></tr></thead>
            <tbody>
              {log.map((o) => (
                <tr key={o.overrideId}>
                  <td><span className={`badge ${o.isActive === 1 ? 'badge-approve' : ''}`}>{o.isActive === 1 ? 'ACTIVE' : 'UNDONE'}</span></td>
                  <td>
                    <div className="strong">{o.nameClean}</div>
                    <div className="muted">{o.previousParent || '(no parent)'}   →   {o.newParent || '(no parent)'}</div>
                  </td>
                  <td>
                    <div>{o.appliedBy}   •   {fmtDate(o.appliedAt, true)}   •   batch {o.batchId}</div>
                    <div className="muted">“{o.comment}”{o.isActive === 1 ? '' : `   •   undone by ${o.undoneBy} ${fmtDate(o.undoneAt, true)}`}</div>
                  </td>
                  <td className="nowrap">
                    {o.isActive === 1 && (
                      <>
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => undoRows([o.overrideId], 'Undid 1 entity')}>↺  Undo</button>
                        {(batchCounts[o.batchId ?? ''] ?? 0) > 1 && (
                          <button type="button" className="btn btn-ghost btn-sm" onClick={async () => undoRows((await activeOverridesInBatch(o.batchId!)).map((r) => r.overrideId), 'Undid batch')}>
                            ↺  Undo batch ({batchCounts[o.batchId!]})
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {!logBusy && log.length === 0 && <p className="muted">No overrides yet.</p>}
          <LoadMore hasMore={logMore} loading={logBusy} onClick={() => loadLog(logCursor)} />
        </Card>
      )}

      {!showLog && prompt && (
        <Card title="⚠   OTHER ENTITIES ROLL UP TO THE SAME PARENT">
          <p>
            You are moving {plural(sel.length, 'entity', 'entities')} to “{p}”.   {sibs.length} other {sibs.length === 1 ? 'entity currently rolls' : 'entities currently roll'} up
            to the same parent ({[...new Set(sibs.map((s) => s.parent))].join(',  ')}). Choose what happens to each one. By default they all move, so every entity under that parent agrees.
          </p>
          <div className="chips">
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSibs((s) => s.map((x) => ({ ...x, action: 'move' })))}>Move all</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSibs((s) => s.map((x) => ({ ...x, action: 'keep' })))}>Keep all</button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSibs((s) => s.map((x) => ({ ...x, action: 'remove' })))}>Remove parent from all</button>
          </div>
          <table className="grid">
            <thead><tr><th>ENTITY</th><th>CURRENT PARENT</th><th>WHAT HAPPENS</th></tr></thead>
            <tbody>
              {[...sibs].sort((a, b) => a.nameClean.localeCompare(b.nameClean)).map((s) => (
                <tr key={s.nameClean}>
                  <td>{s.nameClean}</td>
                  <td>{s.parent}</td>
                  <td className="chips">
                    {(['move', 'keep', 'remove'] as const).map((a) => (
                      <Chip key={a} on={s.action === a} onClick={() => setSibs((all) => all.map((x) => (x.nameClean === s.nameClean ? { ...x, action: a } : x)))}>
                        {a === 'move' ? `Move to “${p}”` : a === 'keep' ? 'Keep current' : 'Remove parent'}
                      </Chip>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">
            {sibs.some((s) => s.action !== 'move')
              ? 'Heads up: kept entities stay on their current parent, so it will still have entities that disagree with this override. Entities with the parent removed will have no parent until someone sets one. To give one a different parent, keep it here and override it separately.'
              : 'All of them will move, so every entity under that parent will agree.'}
          </p>
          <p className="strong">
            Your {sel.length} selected   +   move {sibs.filter((s) => s.action === 'move').length}   •   keep {sibs.filter((s) => s.action === 'keep').length}   •   remove parent {sibs.filter((s) => s.action === 'remove').length}
          </p>
          <div className="actions">
            <button type="button" className="btn btn-primary" disabled={saving} onClick={() => write(sibs)}>
              ✓  Apply to {sel.length + sibs.filter((s) => s.action !== 'keep').length} entities
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => setPrompt(false)}>Back</button>
          </div>
        </Card>
      )}

      {!showLog && !prompt && (
        <div className="two-col">
          <Card step="1" title="SELECT ENTITIES — click rows to select one or many">
            <SearchBox value={search} onChange={setSearch} placeholder="Search entity or parent (starts with)" />
            <div className="chips">
              <Chip on={filter === 'all'} onClick={() => setFilter('all')}>All</Chip>
              <Chip on={filter === 'override'} onClick={() => setFilter('override')}>Overridden</Chip>
              <Chip on={filter === 'noparent'} onClick={() => setFilter('noparent')}>No parent</Chip>
            </div>
            <div className="list-bar">
              <span className="muted">{sel.length} selected   •   {ents.length}{hasMore ? '+' : ''} shown</span>
              <span>
                <button type="button" className="btn btn-ghost btn-sm" onClick={selectAllShown}>Select all shown</button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSel([])}>Clear selection</button>
              </span>
            </div>
            <table className="grid selectable">
              <thead><tr><th>ENTITY  (Name_Clean)</th><th>CURRENT PARENT  ( ● = override )</th><th className="num">RAW</th></tr></thead>
              <tbody>
                {ents.map((e) => (
                  <tr key={e.nameClean} className={isSel(e.nameClean) ? 'on' : ''} onClick={() => toggle(e)} aria-selected={isSel(e.nameClean)}>
                    <td>{isSel(e.nameClean) ? '☑' : '☐'}   {e.nameClean}</td>
                    <td>{e.effectiveParent || '—'}{e.hasOverride === 1 ? '   ●' : ''}</td>
                    <td className="num">{e.rawCount ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Busy on={busy && ents.length === 0} />
            <LoadMore hasMore={hasMore} loading={busy} onClick={() => loadEnts(cursor)} />
          </Card>

          <Card step="2" title="SET THE PARENT">
            <div className="cap">Selected entities ({sel.length})</div>
            {sel.length === 0 ? (
              <p className="muted">Nothing selected yet. Click entities on the left to add them.</p>
            ) : (
              <ul className="mini-list">
                {sel.map((s) => (
                  <li key={s.nameClean} className="sel-row">
                    <span><span className="strong">{s.nameClean}</span>  <span className="muted">{s.parent || 'no parent'}</span></span>
                    <button type="button" className="btn btn-link" aria-label={`Remove ${s.nameClean}`} onClick={() => setSel((o) => o.filter((x) => x.nameClean !== s.nameClean))}>✕</button>
                  </li>
                ))}
              </ul>
            )}
            <label className="field">
              <span className="cap">New parent name</span>
              <input className="input" value={newParent} placeholder="Type a parent, or pick an existing one below" onChange={(e) => setNewParent(e.target.value)} />
            </label>
            <div className="cap">EXISTING PARENTS   (click to use)</div>
            <ul className="mini-list">
              {parents.map((x) => (
                <li key={x.parent}>
                  <button type="button" className={x.parent === p ? 'on' : ''} onClick={() => setNewParent(x.parent)}>
                    {x.parent}     ({plural(x.entityCount ?? 0, 'entity', 'entities')})
                  </button>
                </li>
              ))}
            </ul>
            <label className="field">
              <span className="cap">Reason for the override   (required)</span>
              <input className="input" value={reason} placeholder="Why these entities roll up to this parent" onChange={(e) => setReason(e.target.value)} />
            </label>
            <p className="preview">
              {sel.length === 0 || !p
                ? 'Select entities and a parent to preview the change.'
                : `Will set the parent of ${plural(sel.length, 'entity', 'entities')} (${rawTotal} raw names) to “${p}”.${sel.some((s) => s.parent) ? '  If other entities share the current parent, you will choose what happens to them next.' : ''}`}
            </p>
            <div className="actions">
              <button type="button" className="btn btn-primary" disabled={saving} onClick={apply}>
                {sel.length === 0 ? '✓  Apply override' : `✓  Apply override to ${plural(sel.length, 'entity', 'entities')}`}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => { setSel([]); setNewParent(''); setReason(''); }}>Clear form</button>
            </div>
            {msg && <p className="muted">{msg}</p>}
          </Card>
        </div>
      )}
    </div>
  );
}
