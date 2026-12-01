import { useCallback, useEffect, useState } from 'react';
import {
  or, startsWith, page, list, errorText, getEntity, countActiveRemaps, createNameOverride, undoNameOverride, nameOverridesPage,
  ENTITY_FIELDS, type RemappedRow, type EntityRow, type NameOverrideRow,
} from '../lib/data';
import { fmtDate, plural } from '../lib/logic';
import { SearchBox, Card, LoadMore, Busy, useNotify } from '../components/ui';

interface RawSel { nameRaw: string; curClean: string }

export function NameRemapScreen({ me, refreshStats }: { me: string; refreshStats: () => Promise<void> }) {
  const notify = useNotify();
  const [showLog, setShowLog] = useState(false);
  const [msg, setMsg] = useState('');
  const [activeCount, setActiveCount] = useState<number>();
  const refreshCount = useCallback(() => countActiveRemaps().then(setActiveCount).catch(() => setActiveCount(undefined)), []);
  useEffect(() => { void refreshCount(); }, [refreshCount]);

  // ----- raw names -----
  const [rawSearch, setRawSearch] = useState('');
  const [raws, setRaws] = useState<RemappedRow[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [hasMore, setHasMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const loadRaws = useCallback(async (after?: string) => {
    setBusy(true);
    try {
      const t = rawSearch.trim();
      const p = await page<RemappedRow>('MasterRemapped', ['nameRaw', 'nameClean', 'nameCleanEffective'], {
        where: t ? or(startsWith('nameRaw', t), startsWith('nameCleanEffective', t)) : undefined,
        orderBy: { nameRaw: 'asc' }, size: 300, after,
      });
      setRaws((old) => (after ? [...old, ...p.items] : p.items));
      setCursor(p.cursor); setHasMore(p.hasMore);
    } catch (e) {
      notify(`Could not load raw names: ${errorText(e)}`, 'error');
    } finally {
      setBusy(false);
    }
  }, [rawSearch, notify]);
  useEffect(() => { void loadRaws(); }, [loadRaws]);

  const [sel, setSel] = useState<RawSel[]>([]);
  const isSel = (n: string) => sel.some((s) => s.nameRaw === n);
  const toggle = (r: RemappedRow) =>
    setSel((o) => (o.some((s) => s.nameRaw === r.nameRaw) ? o.filter((s) => s.nameRaw !== r.nameRaw) : [...o, { nameRaw: r.nameRaw, curClean: r.nameCleanEffective ?? '' }]));

  // ----- target -----
  const [targetSearch, setTargetSearch] = useState('');
  const [targets, setTargets] = useState<EntityRow[]>([]);
  const [target, setTarget] = useState('');
  const [newClean, setNewClean] = useState('');
  const [comment, setComment] = useState('');
  const [newIsNew, setNewIsNew] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    const t = targetSearch.trim();
    list<EntityRow>('Entity', ENTITY_FIELDS, { where: t ? startsWith('nameClean', t) : undefined, orderBy: { nameClean: 'asc' }, top: 300 })
      .then(setTargets).catch(() => setTargets([]));
  }, [targetSearch]);
  useEffect(() => {
    const t = newClean.trim();
    if (!t) { setNewIsNew(false); return; }
    const h = setTimeout(() => getEntity(t).then((x) => setNewIsNew(!x)).catch(() => setNewIsNew(false)), 300);
    return () => clearTimeout(h);
  }, [newClean]);
  const t = newClean.trim() || target;

  const clearForm = () => { setSel([]); setTarget(''); setNewClean(''); setTargetSearch(''); setComment(''); };

  const apply = async () => {
    const cm = comment.trim();
    if (sel.length === 0) return notify('Select at least one raw name on the left', 'warning');
    if (!t) return notify('Pick an existing clean name or type a new one', 'warning');
    if (!cm) return notify('Add a reason for this remap', 'warning');
    // Skip raw names that already sit on the target clean name.
    const work = sel.filter((s) => s.curClean !== t);
    if (work.length === 0) return notify(`Every selected raw name already maps to “${t}”`, 'info');
    setSaving(true);
    let done = 0;
    try {
      // One row per raw name. vw_master_remapped applies the latest active row, so the change shows everywhere at once.
      for (const a of work) {
        await createNameOverride({ nameRaw: a.nameRaw, previousClean: a.curClean, newClean: t, comment: cm, appliedBy: me });
        done++;
      }
      setMsg(`Remapped ${plural(work.length, 'raw name')}   →   “${t}”`);
      notify(`Remapped ${plural(work.length, 'raw name')}`, 'success');
      clearForm();
    } catch (e) {
      setMsg(`Save failed after ${done} of ${work.length}: ${errorText(e)}`);
      notify(`Save failed: ${errorText(e)}`, 'error');
    } finally {
      setSaving(false);
      await Promise.all([loadRaws(), refreshCount(), refreshStats()]);
    }
  };

  // ----- log -----
  const [log, setLog] = useState<NameOverrideRow[]>([]);
  const [logCursor, setLogCursor] = useState<string>();
  const [logMore, setLogMore] = useState(false);
  const [logBusy, setLogBusy] = useState(false);
  const loadLog = useCallback(async (after?: string) => {
    setLogBusy(true);
    try {
      const p = await nameOverridesPage(after);
      setLog((old) => (after ? [...old, ...p.items] : p.items));
      setLogCursor(p.cursor); setLogMore(p.hasMore);
    } catch (e) {
      notify(`Could not load the remap log: ${errorText(e)}`, 'error');
    } finally {
      setLogBusy(false);
    }
  }, [notify]);
  useEffect(() => { if (showLog) void loadLog(); }, [showLog, loadLog]);

  const undo = async (o: NameOverrideRow) => {
    try {
      // The raw name falls back to its previous active remap, else its original clean name.
      await undoNameOverride(o.overrideId, me);
      setMsg(`Undone: ${o.nameRaw}`);
      notify(`Undone: ${o.nameRaw}`, 'info');
    } catch (e) {
      setMsg(`Undo failed: ${errorText(e)}`);
      notify(`Undo failed: ${errorText(e)}`, 'error');
    } finally {
      await Promise.all([loadLog(), loadRaws(), refreshCount()]);
    }
  };

  return (
    <div className="page">
      <div className="page-bar">
        <span className="muted">FABRIC SQL  •  {activeCount ?? '…'} active remaps</span>
        <button type="button" className="btn btn-ghost" onClick={() => setShowLog(!showLog)}>{showLog ? '←  Back to remap' : '⟲  Remap log'}</button>
      </div>

      {showLog ? (
        <Card title="REMAP LOG — newest first. Undo puts the raw name back on its previous active remap, else its original clean name.">
          <table className="grid">
            <tbody>
              {log.map((o) => (
                <tr key={o.overrideId}>
                  <td>
                    <div><span className="strong">{o.nameRaw}</span>     {o.previousClean || '—'}   →   {o.newClean}</div>
                    <div className="muted">
                      {o.appliedBy}  •  {fmtDate(o.appliedAt, true)}  •  “{o.comment}”{o.isActive === 1 ? '' : `   •   undone by ${o.undoneBy} ${fmtDate(o.undoneAt, true)}`}
                    </div>
                  </td>
                  <td className="nowrap">{o.isActive === 1 && <button type="button" className="btn btn-ghost btn-sm" onClick={() => undo(o)}>↺  Undo</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!logBusy && log.length === 0 && <p className="muted">No remaps yet.</p>}
          <LoadMore hasMore={logMore} loading={logBusy} onClick={() => loadLog(logCursor)} />
        </Card>
      ) : (
        <div className="two-col">
          <Card step="1" title="SELECT RAW NAMES — click rows to select one or many">
            <SearchBox value={rawSearch} onChange={setRawSearch} placeholder="Search raw name or current clean name (starts with)" />
            <div className="list-bar">
              <span className="muted">{sel.length} selected   •   {raws.length}{hasMore ? '+' : ''} shown</span>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setSel([])}>Clear selection</button>
            </div>
            <table className="grid selectable">
              <thead><tr><th>RAW NAME</th><th>CURRENT CLEAN NAME   (● = remapped)</th></tr></thead>
              <tbody>
                {raws.map((r) => (
                  <tr key={r.nameRaw} className={isSel(r.nameRaw) ? 'on' : ''} onClick={() => toggle(r)} aria-selected={isSel(r.nameRaw)}>
                    <td>{isSel(r.nameRaw) ? '☑' : '☐'}   {r.nameRaw}</td>
                    <td>{r.nameCleanEffective || '—'}{r.nameCleanEffective !== r.nameClean ? '   ●' : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Busy on={busy && raws.length === 0} />
            <LoadMore hasMore={hasMore} loading={busy} onClick={() => loadRaws(cursor)} />
          </Card>

          <Card step="2" title="CHOOSE THE CLEAN NAME TO MAP TO">
            <div className="cap">{sel.length === 0 ? 'No raw names selected yet' : `${plural(sel.length, 'raw name')} selected`}</div>
            <ul className="mini-list">
              {sel.map((s) => (
                <li key={s.nameRaw} className="sel-row">
                  <span>{s.nameRaw}     <span className="muted">(now: {s.curClean || '—'})</span></span>
                  <button type="button" className="btn btn-link" aria-label={`Remove ${s.nameRaw}`} onClick={() => setSel((o) => o.filter((x) => x.nameRaw !== s.nameRaw))}>✕</button>
                </li>
              ))}
            </ul>
            <div className="cap">Pick an existing clean name</div>
            <SearchBox value={targetSearch} onChange={setTargetSearch} placeholder="Search clean names (starts with)" />
            <ul className="mini-list">
              {targets.map((x) => (
                <li key={x.nameClean}>
                  <button type="button" className={x.nameClean === target && !newClean.trim() ? 'on' : ''} onClick={() => { setTarget(x.nameClean); setNewClean(''); }}>
                    {x.nameClean === target && !newClean.trim() ? '◉' : '○'}   {x.nameClean}     ({x.rawCount ?? 0} raw)
                  </button>
                </li>
              ))}
            </ul>
            <label className="field">
              <span className="cap">…or type a NEW clean name   (overrides the pick above)</span>
              <input className="input" value={newClean} placeholder="New clean name" onChange={(e) => setNewClean(e.target.value)} />
            </label>
            <p className="preview">{t ? `Will map to:   “${t}”${newClean.trim() && newIsNew ? '   (new)' : ''}` : 'Will map to:   —'}</p>
            <label className="field">
              <span className="cap">Reason   (required)</span>
              <input className="input" value={comment} placeholder="Reason for this remap (required)" onChange={(e) => setComment(e.target.value)} />
            </label>
            <div className="actions">
              <button type="button" className="btn btn-primary" disabled={saving} onClick={apply}>
                {sel.length === 0 ? '✓  Apply remap' : `✓  Remap ${plural(sel.length, 'raw name')}`}
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => { clearForm(); setMsg(''); }}>Clear form</button>
            </div>
            {msg && <p className="muted">{msg}</p>}
          </Card>
        </div>
      )}
    </div>
  );
}
