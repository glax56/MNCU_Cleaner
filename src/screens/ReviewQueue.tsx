import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  and, or, startsWith, isNull, page, list, errorText,
  getQueueRow, getEntity, getDims, searchParents, parentExists, getDecision, undoDecision, createDecision, addDim, decisionsPage,
  QUEUE_LIST_FIELDS, ENTITY_FIELDS,
  type QueueRow, type EntityRow, type DimRow, type ParentRow, type DecisionRow, type StatsRow, type Filter, type Order,
} from '../lib/data';
import { parseAgentNote, reasonLabel, compareNames, displayWord, pct, fmtDate, AGENT_REASON_PREFIXES } from '../lib/logic';
import { Chip, SearchBox, Card, LoadMore, Busy, useNotify } from '../components/ui';

type Status = 'all' | 'token' | 'margin' | 'agent';
type Band = 'all' | '90' | '85' | 'lt85';
type Sort = 'mentions' | 'score_desc' | 'score_asc' | 'name';
type Pick = 1 | 2 | 3 | 4;
type Picker = '' | 'parent' | 'industry' | 'client_type';

const SORTS: Record<Sort, Order> = {
  mentions: { sourceCount: 'desc' },
  score_desc: { score: 'desc' },
  score_asc: { score: 'asc' },
  name: { nameRaw: 'asc' },
};

/** Same rules as the Power App gallery: starts-with on name or proposal, ">85" / "<85" on score, "78" = 78–79%. */
function queueFilter(search: string, status: Status, band: Band): Filter {
  const s = search.replaceAll('%', '').trim();
  const op = s.charAt(0);
  const numText = op === '>' || op === '<' ? s.slice(1) : s;
  const n = numText.trim() === '' ? NaN : Number(numText);
  const hasN = !Number.isNaN(n);

  let searchF: Filter | undefined;
  if (s) {
    if (op === '>') searchF = hasN ? { score: { gte: n / 100 } } : { pairKey: { eq: '~none~' } };
    else if (op === '<') searchF = hasN ? { score: { lte: n / 100 } } : { pairKey: { eq: '~none~' } };
    else {
      const alts: Filter[] = [startsWith('nameRaw', s), startsWith('proposedClean', s)];
      if (hasN) alts.push(and({ score: { gte: n / 100 } }, { score: { lt: (n + 1) / 100 } }));
      searchF = or(...alts);
    }
  }

  const statusF: Filter | undefined =
    status === 'token' ? startsWith('reviewReason', 'token')
      : status === 'margin' ? startsWith('reviewReason', 'margin')
        : status === 'agent' ? or(...AGENT_REASON_PREFIXES.map((p) => startsWith('reviewReason', p)))
          : undefined;

  const bandF: Filter | undefined =
    band === '90' ? { score: { gte: 0.9 } }
      : band === '85' ? and({ score: { gte: 0.85 } }, { score: { lt: 0.9 } })
        : band === 'lt85' ? { score: { lt: 0.85 } }
          : undefined;

  return and(isNull('humanDecision'), searchF, statusF, bandF);
}

export function ReviewQueueScreen({ me, stats, refreshStats }: { me: string; stats: StatsRow; refreshStats: () => Promise<void> }) {
  const notify = useNotify();

  // ----- queue list -----
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<Status>('all');
  const [band, setBand] = useState<Band>('all');
  const [sort, setSort] = useState<Sort>('mentions');
  const [items, setItems] = useState<QueueRow[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [hasMore, setHasMore] = useState(false);
  const [listBusy, setListBusy] = useState(false);
  const [listErr, setListErr] = useState('');
  const listReq = useRef(0);

  const loadQueue = useCallback(async (append = false, after?: string) => {
    const req = ++listReq.current;
    setListBusy(true);
    try {
      const p = await page<QueueRow>('ReviewQueue', QUEUE_LIST_FIELDS, { where: queueFilter(search, status, band), orderBy: SORTS[sort], size: 200, after });
      if (req !== listReq.current) return p.items;
      setItems((old) => (append ? [...old, ...p.items] : p.items));
      setCursor(p.cursor);
      setHasMore(p.hasMore);
      setListErr('');
      return p.items;
    } catch (e) {
      if (req === listReq.current) setListErr(errorText(e));
      return [];
    } finally {
      if (req === listReq.current) setListBusy(false);
    }
  }, [search, status, band, sort]);

  // ----- open record -----
  const [selId, setSelId] = useState('');
  const [rec, setRec] = useState<QueueRow>();
  const [pick, setPick] = useState<Pick>(1);
  const [altId, setAltId] = useState('');
  const [tried, setTried] = useState<'' | 'reject' | 'manual'>('');
  const [picker, setPicker] = useState<Picker>('');
  const [parent, setParent] = useState('');
  const [industry, setIndustry] = useState('');
  const [clientType, setClientType] = useState('');
  const [finalClean, setFinalClean] = useState('');
  const [comment, setComment] = useState('');
  const [lastMsg, setLastMsg] = useState('');
  const [saving, setSaving] = useState(false);
  const [showAudit, setShowAudit] = useState(false);
  const [showAgents, setShowAgents] = useState(false);
  const [proposedEnt, setProposedEnt] = useState<EntityRow>();
  const [runnerEnt, setRunnerEnt] = useState<EntityRow>();
  const [finalEnt, setFinalEnt] = useState<EntityRow>();

  const decided = !!rec?.humanDecision;
  const agent = useMemo(() => parseAgentNote(rec?.agentNote), [rec]);

  /** Sets the final name, parent, industry and client type for the chosen option (the Power App's With({src…}) block). */
  const applyPick = useCallback(async (r: QueueRow, p: Pick, alt: string) => {
    if (r.humanDecision) {
      setFinalClean(r.finalClean ?? '');
      setParent(r.finalParent ?? '');
      setIndustry(r.finalIndustry ?? '');
      setClientType(r.finalClientType ?? '');
      return;
    }
    const name = p === 2 ? r.runnerUp : p === 3 ? alt : p === 4 ? undefined : r.proposedClean;
    if (p === 4) {
      const t = (r.nameRaw ?? '').trim();
      setFinalClean(t.endsWith(',') ? t.slice(0, -1).trim() : t);
    } else setFinalClean(name ?? '');
    const src = p === 4 ? undefined : await getEntity(name).catch(() => undefined);
    setParent(p === 4 ? '' : p === 1 ? (src?.effectiveParent || r.suggestedParent || '') : (src?.effectiveParent ?? ''));
    setIndustry(src?.industry ?? '');
    setClientType(src?.clientType ?? '');
  }, []);

  const openRecord = useCallback(async (pairKey: string) => {
    setSelId(pairKey);
    setShowAudit(false);
    setShowAgents(false);
    setPick(1); setAltId(''); setTried(''); setPicker('');
    if (!pairKey) { setRec(undefined); return; }
    try {
      const r = await getQueueRow(pairKey);
      setRec(r);
      setComment(r?.reviewerNote ?? '');
      if (r) {
        await applyPick(r, 1, '');
        const [pe, re] = await Promise.all([getEntity(r.proposedClean), getEntity(r.runnerUp)]);
        setProposedEnt(pe); setRunnerEnt(re);
      }
    } catch (e) {
      notify(`Could not open the record: ${errorText(e)}`, 'error');
    }
  }, [applyPick, notify]);

  // first load + whenever filters change
  const firstLoad = useRef(true);
  useEffect(() => {
    void loadQueue().then((rows) => {
      if (firstLoad.current) {
        firstLoad.current = false;
        if (rows[0]) void openRecord(rows[0].pairKey);
      }
    });
  }, [loadQueue]); // eslint-disable-line react-hooks/exhaustive-deps

  // entity behind the final name (for the parent-override lock)
  useEffect(() => {
    const t = finalClean.trim();
    if (!t) { setFinalEnt(undefined); return; }
    const h = setTimeout(() => { getEntity(t).then(setFinalEnt).catch(() => setFinalEnt(undefined)); }, 300);
    return () => clearTimeout(h);
  }, [finalClean]);
  const parentLocked = finalEnt?.hasOverride === 1;

  const choose = (p: Pick, alt = '') => {
    if (!rec || decided) return;
    setPick(p); setAltId(alt); setTried(''); setPicker('');
    void applyPick(rec, p, alt);
  };

  // ----- prev / next (over the loaded list, like galReviewQueue.AllItems) -----
  const neighbour = (dir: 1 | -1, wrap: boolean): string | undefined => {
    const n = items.length;
    if (n === 0) return undefined;
    const pos = items.findIndex((i) => i.pairKey === selId);
    if (pos < 0) return items[0].pairKey;
    if (dir === 1) return pos < n - 1 ? items[pos + 1].pairKey : wrap ? items[0].pairKey : n > 1 ? items[pos - 1].pairKey : undefined;
    return pos > 0 ? items[pos - 1].pairKey : items[n - 1].pairKey;
  };

  // ----- master pick (option 3) -----
  const [altSearch, setAltSearch] = useState('');
  const [masters, setMasters] = useState<EntityRow[]>([]);
  useEffect(() => {
    const t = altSearch.trim();
    list<EntityRow>('Entity', ENTITY_FIELDS, t
      ? { where: startsWith('nameClean', t), orderBy: { nameClean: 'asc' }, top: 500 }
      : { orderBy: { rawCount: 'desc' }, top: 500 })
      .then(setMasters).catch(() => setMasters([]));
  }, [altSearch]);

  // ----- pick lists -----
  const [dims, setDims] = useState<DimRow[]>([]);
  const reloadDims = useCallback(() => getDims().then(setDims).catch((e) => notify(`Could not load the industry / client type lists: ${errorText(e)}`, 'error')), [notify]);
  useEffect(() => { void reloadDims(); }, [reloadDims]);
  const [pickSearch, setPickSearch] = useState('');
  const [parents, setParents] = useState<ParentRow[]>([]);
  const [typedIsNew, setTypedIsNew] = useState(false);
  useEffect(() => {
    if (picker !== 'parent') return;
    const t = pickSearch.trim();
    searchParents(t).then(setParents).catch(() => setParents([]));
    if (t) parentExists(t).then((x) => setTypedIsNew(!x)).catch(() => setTypedIsNew(false));
    else setTypedIsNew(false);
  }, [picker, pickSearch]);

  const dimType = picker === 'industry' ? 'Industry' : 'Client_Type';
  const dimOptions = useMemo(() => {
    const t = pickSearch.trim().toLowerCase();
    return dims
      .filter((d) => d.dimType === dimType && (d.isActive === true || (d.isActive as unknown) === 1) && (!t || d.dimValue.toLowerCase().includes(t)))
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((d) => d.dimValue);
  }, [dims, dimType, pickSearch]);
  const dimExact = dims.some((d) => d.dimType === dimType && d.dimValue.toLowerCase() === pickSearch.trim().toLowerCase());

  const openPicker = (p: Picker) => { setPicker(picker === p ? '' : p); setPickSearch(''); };
  const setPicked = (v: string) => {
    if (picker === 'parent') setParent(v); else if (picker === 'industry') setIndustry(v); else setClientType(v);
    setPicker(''); setPickSearch('');
  };
  const addDimValue = async () => {
    const v = pickSearch.trim();
    try {
      await addDim(dims, dimType, v);
      await reloadDims();
      if (dimType === 'Industry') setIndustry(v); else setClientType(v);
      setPicker(''); setPickSearch('');
      notify(`Added “${v}” to the ${dimType === 'Industry' ? 'industry' : 'client type'} list`, 'success');
    } catch (e) {
      notify(`Could not add to the list: ${errorText(e)}`, 'error');
    }
  };

  // ----- decide -----
  const afterSave = async (nextKey?: string) => {
    await Promise.all([refreshStats(), loadQueue()]);
    await openRecord(nextKey ?? '');
  };

  const approve = async () => {
    const fresh = selId ? await getQueueRow(selId).catch(() => undefined) : undefined;
    const fc = finalClean.trim();
    const nt = comment.trim();
    const dec = pick === 4 ? 'new_company' : 'approve';
    const choice = ({ 1: 'proposed', 2: 'runner_up', 3: 'master_pick', 4: 'new_entity' } as const)[pick];
    if (!fresh) return notify('Select a record first', 'warning');
    if (fresh.humanDecision) return notify(`This record was already reviewed (by ${fresh.reviewedBy}). Use Undo to change it.`, 'warning');
    if (pick === 3 && !altId) return notify('Pick a record from the master list in option 3 first', 'warning');
    if (!fc) return notify('Enter a name for the new entity', 'warning');
    if (pick !== 1 && !nt) { setTried('manual'); return notify('Add a comment explaining this choice', 'warning'); }
    const nx = neighbour(1, false);
    setSaving(true);
    try {
      // One write: the decision row. The notebook applies it to Master_Name_Cleanup on its next run.
      // An active manual override always wins over the parent chosen here.
      const ovr = await getEntity(fc);
      await createDecision({
        pairKey: fresh.pairKey, nameRaw: fresh.nameRaw, proposedClean: fresh.proposedClean, runId: fresh.runId,
        humanDecision: dec, matchChoice: choice, finalClean: fc,
        finalParent: ovr?.hasOverride === 1 ? ovr.effectiveParent : parent.trim() || undefined,
        finalIndustry: industry.trim() || undefined, finalClientType: clientType.trim() || undefined,
        reviewerNote: nt || undefined, reviewedBy: me,
      });
      setLastMsg(`Saved ${dec} (${choice}): ${fresh.nameRaw}  →  ${fc}`);
      notify(`Saved: ${fc}`, 'success');
      await afterSave(nx);
    } catch (e) {
      setLastMsg(`Save failed: ${errorText(e)}`);
      notify(`Save failed: ${errorText(e)}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const reject = async () => {
    const fresh = selId ? await getQueueRow(selId).catch(() => undefined) : undefined;
    const nt = comment.trim();
    if (!fresh) return notify('Select a record first', 'warning');
    if (fresh.humanDecision) return notify(`This record was already reviewed (by ${fresh.reviewedBy}). Use Undo to change it.`, 'warning');
    if (!nt) { setTried('reject'); return notify('Add a comment explaining the rejection', 'warning'); }
    const nx = neighbour(1, false);
    setSaving(true);
    try {
      await createDecision({
        pairKey: fresh.pairKey, nameRaw: fresh.nameRaw, proposedClean: fresh.proposedClean, runId: fresh.runId,
        humanDecision: 'reject', matchChoice: 'rejected', reviewerNote: nt, reviewedBy: me,
      });
      setLastMsg(`Rejected: ${fresh.nameRaw}`);
      notify('Rejected', 'info');
      await afterSave(nx);
    } catch (e) {
      setLastMsg(`Save failed: ${errorText(e)}`);
      notify(`Save failed: ${errorText(e)}`, 'error');
    } finally {
      setSaving(false);
    }
  };

  const undo = async (decisionId?: number) => {
    if (!decisionId) return notify('Nothing to undo', 'warning');
    const d = await getDecision(decisionId).catch(() => undefined);
    if (!d || d.isActive !== 1) return notify('Nothing to undo', 'warning');
    if (d.processedAt) {
      return notify(`The pipeline already applied this decision on ${fmtDate(d.processedAt)}, so it can't be undone here. Correct the parent on the Parent rollup page instead.`, 'warning');
    }
    try {
      await undoDecision(d.decisionId, me);
      setLastMsg(`Undid ${d.humanDecision}: ${d.nameRaw} is back in the queue`);
      notify(`Undone: ${d.nameRaw} is back in the queue`, 'info');
      await Promise.all([refreshStats(), loadQueue(), reloadAudit()]);
      await openRecord(d.pairKey ?? '');
    } catch (e) {
      setLastMsg(`Undo failed: ${errorText(e)}`);
      notify(`Undo failed: ${errorText(e)}`, 'error');
    }
  };

  // ----- audit log -----
  const [audit, setAudit] = useState<DecisionRow[]>([]);
  const [auditCursor, setAuditCursor] = useState<string>();
  const [auditMore, setAuditMore] = useState(false);
  const [auditBusy, setAuditBusy] = useState(false);
  const reloadAudit = useCallback(async (after?: string) => {
    setAuditBusy(true);
    try {
      const p = await decisionsPage(after);
      setAudit((old) => (after ? [...old, ...p.items] : p.items));
      setAuditCursor(p.cursor); setAuditMore(p.hasMore);
    } catch (e) {
      notify(`Could not load the audit log: ${errorText(e)}`, 'error');
    } finally {
      setAuditBusy(false);
    }
  }, [notify]);
  useEffect(() => { if (showAudit) void reloadAudit(); }, [showAudit, reloadAudit]);

  const compare = useMemo(() => compareNames(rec?.nameTrimmed ?? rec?.nameRaw, finalClean), [rec, finalClean]);

  // ===================== render =====================
  return (
    <div className="review">
      {/* ---------- left: queue ---------- */}
      <aside className="side">
        <div className="side-head">
          <div className="side-title">REVIEW QUEUE  ({items.length}{hasMore ? '+' : ''} of {stats.pending})</div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setShowAgents(false); setShowAudit(!showAudit); }}>
            {showAudit ? '←  Back to review' : `⟲  Audit log (${stats.decided})`}
          </button>
        </div>
        <SearchBox value={search} onChange={setSearch} placeholder="Search name (starts with) or %  (e.g. peach, 78, >85)" />
        <div className="cap">Match status</div>
        <div className="chips">
          <Chip on={status === 'all'} onClick={() => setStatus('all')}>All</Chip>
          <Chip on={status === 'token'} onClick={() => setStatus('token')}>Token mismatch</Chip>
          <Chip on={status === 'margin'} onClick={() => setStatus('margin')}>Close runner-up</Chip>
          <Chip on={status === 'agent'} onClick={() => setStatus('agent')}>Agent flag</Chip>
        </div>
        <div className="cap">Match likelihood</div>
        <div className="chips">
          <Chip on={band === 'all'} onClick={() => setBand('all')}>All %</Chip>
          <Chip on={band === '90'} onClick={() => setBand('90')}>90%+</Chip>
          <Chip on={band === '85'} onClick={() => setBand('85')}>85–89%</Chip>
          <Chip on={band === 'lt85'} onClick={() => setBand('lt85')}>Under 85%</Chip>
        </div>
        <div className="cap">Sort by</div>
        <div className="chips">
          <Chip on={sort === 'mentions'} onClick={() => setSort('mentions')} title="Most-mentioned source names first: Source_Count = how many rows across all source systems carry this exact name">Mentions  ↓</Chip>
          <Chip on={sort === 'score_desc'} onClick={() => setSort('score_desc')}>Score  ↓</Chip>
          <Chip on={sort === 'score_asc'} onClick={() => setSort('score_asc')}>Score  ↑</Chip>
          <Chip on={sort === 'name'} onClick={() => setSort('name')}>Name  A–Z</Chip>
        </div>
        {listErr && <p className="error">Could not load the queue: {listErr}</p>}
        <ul className="qlist" aria-busy={listBusy}>
          {items.map((it) => (
            <li key={it.pairKey}>
              <button type="button" className={`qrow${it.pairKey === selId ? ' on' : ''}`} onClick={() => openRecord(it.pairKey)}>
                <span className="qrow-top">
                  <span className="qrow-name">{it.nameRaw}</span>
                  <span className="qrow-pct">{pct(it.score)}</span>
                </span>
                <span className="bar"><span style={{ width: `${Math.round((it.score ?? 0) * 100)}%` }} /></span>
                <span className="qrow-mid">
                  <span className="badge">{reasonLabel(it.reviewReason)}</span>
                  <span className="qrow-prop">→  {it.proposedClean || '(no proposal)'}</span>
                </span>
                <span className="qrow-meta">
                  run {it.runId}   •   queued {fmtDate(it.queuedAt)}{it.mlRecommended === 1 ? '   •   ML recommended' : ''}   •   {it.sourceCount ?? 0} mentions
                </span>
              </button>
            </li>
          ))}
        </ul>
        <Busy on={listBusy && items.length === 0} />
        <LoadMore hasMore={hasMore} loading={listBusy} onClick={() => loadQueue(true, cursor)} />
      </aside>

      {/* ---------- right: audit log ---------- */}
      {showAudit && (
        <section className="content">
          <Card title="Audit log">
            <p className="muted">Every decision, newest first. Click a row to open it. Undo puts it back in the queue, and is available until the pipeline picks the decision up.</p>
            <table className="grid">
              <thead><tr><th>DECISION</th><th>SOURCE  →  FINAL NAME</th><th>WHO  •  WHEN</th><th /></tr></thead>
              <tbody>
                {audit.map((d) => (
                  <tr key={d.decisionId} className="clickable" onClick={() => openRecord(d.pairKey ?? '')}>
                    <td><span className={`badge badge-${d.humanDecision}`}>{d.humanDecision === 'approve' ? 'APPROVED' : d.humanDecision === 'new_company' ? 'NEW ENTITY' : 'REJECTED'}</span></td>
                    <td>
                      <div className="strong">{d.nameRaw}</div>
                      <div className="muted">{d.finalClean ? `→  ${d.finalClean}${d.finalParent ? `   •   parent: ${d.finalParent}` : ''}` : '(no match recorded)'}</div>
                    </td>
                    <td>
                      <div>{d.reviewedBy}</div>
                      <div className="muted">{fmtDate(d.reviewedAt, true)}{d.reviewerNote ? `   •   “${d.reviewerNote}”` : ''}</div>
                    </td>
                    <td>{!d.processedAt && <button type="button" className="btn btn-ghost btn-sm" onClick={(e) => { e.stopPropagation(); void undo(d.decisionId); }}>↺  Undo</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!auditBusy && audit.length === 0 && <p className="muted">No decisions yet.</p>}
            <LoadMore hasMore={auditMore} loading={auditBusy} onClick={() => reloadAudit(auditCursor)} />
          </Card>
        </section>
      )}

      {/* ---------- right: record ---------- */}
      {!showAudit && !rec && (
        <section className="content empty">
          {listBusy ? 'Loading from Fabric SQL…' : 'All caught up — select a record, or clear the filters on the left.'}
        </section>
      )}

      {!showAudit && rec && (
        <section className="content">
          <div className="rec-head">
            <div>
              <span className="badge">{reasonLabel(rec.reviewReason)}</span>
              <h1 className="rec-name">{rec.nameRaw}</h1>
              <div className="muted">
                RUN {rec.runId}   •   queued {fmtDate(rec.queuedAt)}{rec.mlRecommended === 1 ? '   •   ML ✓' : ''}{decided ? `   •   ${rec.humanDecision!.toUpperCase()}` : ''}   •   Mentions: {rec.sourceCount ?? 0}
              </div>
            </div>
            <div className="rec-nav">
              <button type="button" className="btn btn-ghost" onClick={() => openRecord(neighbour(-1, true) ?? '')}>‹  Previous</button>
              <button type="button" className="btn btn-ghost" onClick={() => openRecord(neighbour(1, true) ?? '')}>Next  ›</button>
            </div>
          </div>

          <div className="rec-grid">
            <div className="rec-main">
              {/* 1 choose the match */}
              <Card step="1" title="CHOOSE THE MATCH — option 1 is pre-selected; click another card to change it">
                <div className="cap strong">
                  {pick === 1 ? 'Using option 1: proposed' : pick === 2 ? 'Using option 2: runner-up' : pick === 3 ? (altId ? `Using option 3: master record ${altId}` : 'Option 3: pick a master record') : 'Using: new entity from source name'}
                </div>
                <div className="opts">
                  <button type="button" className={`opt${pick === 1 ? ' on' : ''}`} disabled={decided} onClick={() => choose(1)}
                    title="How sure the model is that the source name and the MATCH KEY are the same company. The match key is the closest spelling found in the master (lowercased, punctuation removed); it rolls up to the clean name shown on this card.">
                    <span className="opt-head"><span>OPTION 1  •  PROPOSED</span><span>{pick === 1 ? '●  Selected' : '○  Use this'}</span></span>
                    <span className="opt-pct">{pct(rec.score)}</span>
                    <span className="bar"><span style={{ width: pct(rec.score) }} /></span>
                    <span className="opt-name">{rec.proposedClean || 'No proposal'}</span>
                    <span className="opt-info">
                      % = source name scored against match key:{'\n'}“{(rec.matchedKey ?? '—').length > 38 ? `${rec.matchedKey!.slice(0, 37)}…` : rec.matchedKey ?? '—'}”{'\n'}
                      → rolls up to this name  •  {proposedEnt ? `parent: ${proposedEnt.effectiveParent || 'none'}` : 'not in master yet'}
                    </span>
                  </button>
                  <button type="button" className={`opt${pick === 2 ? ' on' : ''}`} disabled={decided || !rec.runnerUp} onClick={() => choose(2)}
                    title="Second-best clean name. Its % is the source name scored against that name's closest master spelling (the runner-up's match key is not saved by the matcher, so it is not shown).">
                    <span className="opt-head"><span>OPTION 2  •  RUNNER-UP</span><span>{pick === 2 ? '●  Selected' : '○  Use this'}</span></span>
                    <span className="opt-pct">{pct(rec.runnerUpScore)}</span>
                    <span className="bar"><span style={{ width: pct(rec.runnerUpScore) }} /></span>
                    <span className="opt-name">{rec.runnerUp || 'No runner-up'}</span>
                    <span className="opt-info">
                      % = scored against this name's closest master spelling{'\n'}Trails option 1 by {Math.round((rec.margin ?? 0) * 100)} points{'\n'}
                      {runnerEnt ? `In master  •  parent: ${runnerEnt.effectiveParent || 'none'}` : 'Not in master yet'}
                    </span>
                  </button>
                  <div className={`opt opt3${pick === 3 && altId ? ' on' : ''}`}>
                    <span className="opt-head"><span>OPTION 3  •  PICK FROM MASTER</span><span>{pick === 3 && altId ? '●  Selected' : '○  Pick below'}</span></span>
                    <SearchBox value={altSearch} onChange={setAltSearch} placeholder="Search master names or parent (starts with)" />
                    <ul className="mini-list">
                      {masters.map((m) => (
                        <li key={m.nameClean}>
                          <button type="button" disabled={decided} className={altId === m.nameClean && pick === 3 ? 'on' : ''} onClick={() => choose(3, m.nameClean)}>
                            <span className="strong">{m.nameClean}</span>
                            <span className="muted">{m.effectiveParent || `${m.rawCount ?? 0} raw names`}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
                <button type="button" className={`btn btn-ghost new-entity${pick === 4 ? ' on' : ''}`} disabled={decided} onClick={() => choose(4)}>
                  ＋  No match — create new entity from source name
                </button>

                <div className="compare">
                  <div className="cap">NAME COMPARISON</div>
                  <div className="muted">{compare.summary}</div>
                  <div className="cmp-grid">
                    <div className="cap">SOURCE</div><div /><div className="cap">CHOSEN</div>
                    {compare.rows.map((r, i) => (
                      <div key={i} className="cmp-row">
                        <span>{r.sw ? displayWord(r.sw) : ''}</span>
                        <span className={r.m ? 'cmp-link ok' : r.sw && r.cw ? 'cmp-link miss' : 'cmp-link'} />
                        <span>{r.cw ? displayWord(r.cw) : ''}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </Card>

              {/* 2 confirm details */}
              <Card step="2" title="CONFIRM ENTITY DETAILS">
                <label className="field">
                  <span className="cap">{decided ? 'Final clean name' : pick === 4 ? 'New entity name   (from the source; edit if needed)' : 'Final clean name   (locked: set by the selected option)'}</span>
                  <input className="input" value={finalClean} readOnly={decided || pick !== 4} placeholder="Entity name" onChange={(e) => setFinalClean(e.target.value)} />
                </label>
                <div className="field">
                  <span className="cap">{parentLocked ? 'Parent company   (locked: manual override on the Parent rollup page)' : 'Parent company   (pick from master, or type a new one)'}</span>
                  <button type="button" className="select" disabled={parentLocked || decided} onClick={() => openPicker('parent')}>
                    {parentLocked ? `${finalEnt?.effectiveParent || '(no parent)'}     (manual override)` : `${parent || 'Select or type a parent…'}     ▾`}
                  </button>
                </div>
                <div className="field-row">
                  <div className="field">
                    <span className="cap">Industry</span>
                    <button type="button" className="select" disabled={decided} onClick={() => openPicker('industry')}>{industry || 'Select industry…'}     ▾</button>
                  </div>
                  <div className="field">
                    <span className="cap">Client type</span>
                    <button type="button" className="select" disabled={decided} onClick={() => openPicker('client_type')}>{clientType || 'Select client type…'}     ▾</button>
                  </div>
                </div>
                <p className="preview">
                  {decided
                    ? `Decided: ${rec.humanDecision}${rec.processedAt ? '. Already applied by the pipeline.' : '. Undo is available in the audit history until the pipeline picks it up.'}`
                    : pick === 1 ? 'Approve will record: approve  (proposed name kept)'
                      : pick === 4 ? 'Will record: new_company  •  a comment is required'
                        : 'Will record: approve with a different match  •  a comment is required'}
                </p>
              </Card>

              {/* 3 comment and decide */}
              <Card step="3" title="COMMENT & DECIDE">
                <label className="field">
                  <span className="cap">Reviewer comment</span>
                  <textarea className="input" rows={3} value={comment} readOnly={decided} placeholder="Required for option 2 or 3, a new entity, or a rejection" onChange={(e) => setComment(e.target.value)} />
                </label>
                {tried && !comment.trim() && (
                  <p className="error">{tried === 'reject' ? 'Add a comment explaining why this suggestion is rejected.' : 'Add a comment explaining why you chose this match.'}</p>
                )}
                <div className="actions">
                  <button type="button" className="btn btn-primary" disabled={saving || decided} onClick={approve}>
                    {pick === 2 ? '✓  Approve option 2 (runner-up)' : pick === 3 ? '✓  Approve option 3 (master pick)' : pick === 4 ? '✓  Save as new entity' : '✓  Approve option 1 (proposed)'}
                  </button>
                  <button type="button" className="btn btn-danger" disabled={saving || decided} onClick={reject}>✕  Reject — no valid match</button>
                </div>
                {lastMsg && <p className="muted">{lastMsg}</p>}
              </Card>
            </div>

            {/* ---------- right rail: agent findings + history, or a pick list ---------- */}
            <aside className="rail card">
              {picker === '' ? (
                <>
                  <h2 className="card-title">AGENT FINDINGS  &amp;  AUDIT HISTORY</h2>
                  <p>{agent.has ? `Agent 1  •  score check:   ${agent.v1.toUpperCase()}   (confidence ${agent.conf},  math check ${agent.math})` : 'No agent findings: this record was queued by the matching model alone.'}</p>
                  {agent.has && <p>Agent 2  •  web research:   {agent.v2.toUpperCase()}</p>}
                  {agent.has && <p className="muted">{agent.finding ? agent.finding.slice(0, 170) + (agent.finding.length > 170 ? '…' : '') : 'No written finding. Open the full view to see the source.'}</p>}
                  <button type="button" className="btn btn-ghost" onClick={() => setShowAgents(true)}>
                    {agent.has ? 'View full agent findings   ⤢' : 'View what the matcher saw   ⤢'}
                  </button>
                  <hr />
                  <div className="cap">AUDIT HISTORY</div>
                  <p className="pre">
                    {decided
                      ? `${rec.humanDecision!.toUpperCase()}  by ${rec.reviewedBy}  •  ${fmtDate(rec.reviewedAt, true)}${rec.finalClean ? `  →  ${rec.finalClean}` : ''}${rec.reviewerNote ? `\n“${rec.reviewerNote}”` : ''}`
                      : 'No actions recorded for this record yet.'}
                  </p>
                  {decided && <button type="button" className="btn btn-ghost" onClick={() => undo(rec.decisionId)}>↺  Undo</button>}
                </>
              ) : (
                <>
                  <div className="rail-head">
                    <h2 className="card-title">{picker === 'parent' ? 'SELECT PARENT COMPANY' : picker === 'industry' ? 'SELECT INDUSTRY' : 'SELECT CLIENT TYPE'}</h2>
                    <button type="button" className="btn btn-link" aria-label="Close" onClick={() => { setPicker(''); setPickSearch(''); }}>✕</button>
                  </div>
                  <SearchBox value={pickSearch} onChange={setPickSearch} delay={250} placeholder={picker === 'parent' ? 'Search parents, or type a new one' : 'Filter the list'} />
                  <div className="pick-actions">
                    {picker === 'parent' && pickSearch.trim() && typedIsNew && (
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => setPicked(pickSearch.trim())}>Use “{pickSearch.trim()}”</button>
                    )}
                    {picker === 'parent' && !pickSearch.trim() && rec.suggestedParent && (
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicked(rec.suggestedParent!)}>Agent says: {rec.suggestedParent}</button>
                    )}
                    {picker !== 'parent' && pickSearch.trim() && !dimExact && (
                      <button type="button" className="btn btn-primary btn-sm" onClick={addDimValue}>Use “{pickSearch.trim()}”</button>
                    )}
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPicked('')}>Clear</button>
                  </div>
                  <ul className="mini-list tall">
                    {(picker === 'parent' ? parents.map((p) => p.parent) : dimOptions).map((v) => {
                      const current = picker === 'parent' ? parent : picker === 'industry' ? industry : clientType;
                      return (
                        <li key={v}>
                          <button type="button" className={v === current ? 'on' : ''} onClick={() => setPicked(v)}>
                            <span>{v}</span><span>{v === current ? '✓' : ''}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </aside>
          </div>
        </section>
      )}

      {/* ---------- agent findings modal ---------- */}
      {showAgents && rec && (
        <div className="scrim" onClick={() => setShowAgents(false)}>
          <div className="modal" role="dialog" aria-modal="true" aria-labelledby="md-title" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <div>
                <h2 id="md-title" className="card-title">WHAT THE AGENTS FOUND</h2>
                <div className="strong">{rec.nameRaw}</div>
              </div>
              <button type="button" className="btn btn-link" aria-label="Close" onClick={() => setShowAgents(false)}>✕</button>
            </div>
            <div className="modal-cols">
              <div className="panel">
                <div className="cap">AGENT 1   •   SCORE CHECK</div>
                <div className="verdict">{agent.has ? agent.v1.toUpperCase() : 'NO AGENT'}</div>
                {agent.has && <div className="muted">Confidence  {agent.conf}        Math check  {agent.math}</div>}
                <div className="cap">HOW THE CONFIDENCE WAS BUILT</div>
                <p className="pre">{agent.has ? (agent.factors || 'No scoring breakdown recorded.') : 'No agent findings for this record.\n\nIt was queued by the matching model alone; the agents only reviewed a subset of the queue.'}</p>
              </div>
              <div className="panel">
                <div className="cap">AGENT 2   •   WEB RESEARCH</div>
                <div className="verdict">{agent.has ? agent.v2.toUpperCase() : 'NO AGENT'}</div>
                <div className="muted">Verdict on the proposed name</div>
                <div className="cap">WHAT IT FOUND</div>
                <p>{agent.has ? (agent.finding || 'The agent gave a verdict but no written finding.') : 'No agent findings for this record.'}</p>
                <div className="cap">SOURCE</div>
                <p className="break">{agent.evidence || 'No source recorded.'}</p>
                {agent.evidence.startsWith('http') && (
                  <a className="btn btn-ghost btn-sm" href={agent.evidence} target="_blank" rel="noreferrer">Open source   ↗</a>
                )}
                <div className="cap">ADDITIONAL FINDINGS</div>
                <p className="pre">{agent.extra || 'None.'}</p>
              </div>
            </div>
            <div className="panel matcher pre">
              {`WHAT THE MATCHER SAW:   score ${pct(rec.score)}   •   margin ${Math.round((rec.margin ?? 0) * 100)} points   •   runner-up ${rec.runnerUp || 'none'} (${pct(rec.runnerUpScore)})\nQueued because:   ${reasonLabel(rec.reviewReason)}`}
            </div>
            <div className="modal-foot"><button type="button" className="btn btn-primary" onClick={() => setShowAgents(false)}>Close</button></div>
          </div>
        </div>
      )}
    </div>
  );
}
