// Pure helpers ported from the Power App formulas.

export interface AgentNote {
  has: boolean;
  v1: string;
  conf: string;
  math: string;
  factors: string;
  v2: string;
  finding: string;
  evidence: string;
  extra: string;
}

const until = (s: string, marker: string, from = 0) => {
  const i = s.indexOf(marker, from);
  return i < 0 ? s.length : i;
};

/** Parses agent_note: "agent1:<verdict> conf=<x> mathcheck=<y> - f1, f2 | agent2:<verdict> - <finding> evidence=<url> | parent=… | basis=…" */
export function parseAgentNote(note?: string): AgentNote {
  const n = note ?? '';
  const parts = n.split(' | ');
  const a1 = parts.find((p) => p.startsWith('agent1:')) ?? '';
  const a2 = parts.find((p) => p.startsWith('agent2:')) ?? '';
  const ex = parts.filter((p) => p && !p.startsWith('agent1:') && !p.startsWith('agent2:')).join('\n');

  const pc = a1.indexOf('conf=');
  const pm = a1.indexOf('mathcheck=');
  const pd = a1.indexOf(' - ');
  const p2 = a2.indexOf(' - ');
  const pe = a2.indexOf('evidence=');

  return {
    has: n.trim() !== '',
    v1: a1 ? a1.slice(7, until(a1, ' conf=')).trim() : '',
    conf: pc < 0 ? '' : a1.slice(pc + 5, until(a1, ' ', pc)).trim(),
    math: pm < 0 ? '' : a1.slice(pm + 10, until(a1, ' ', pm)).trim(),
    factors: pd < 0 ? '' : '•  ' + a1.slice(pd + 3).split(', ').join('\n•  '),
    v2: a2 ? a2.slice(7, p2 < 0 ? a2.length : p2).trim() : '',
    finding: p2 < 0 ? '' : a2.slice(p2 + 3, pe < 0 ? a2.length : pe).trim(),
    evidence: pe < 0 ? '' : a2.slice(pe + 9).trim(),
    extra: ex.replaceAll('parent=', 'Suggested parent: ').replaceAll('basis=', 'Basis: '),
  };
}

const REASONS: Record<string, string> = {
  token_check_failed: 'Token mismatch',
  margin_below_threshold: 'Close runner-up',
  rejected_no_replacement: 'No replacement',
  parent_conflict: 'Parent conflict',
  agent_uncertain: 'Agent unsure',
  new_company_candidate: 'New entity?',
};

export function reasonLabel(reason?: string): string {
  const code = (reason ?? '').split(':')[0];
  return REASONS[code] ?? code;
}

/** Reason codes counted as "Agent flag" in the queue filter (anything not token_ or margin_). */
export const AGENT_REASON_PREFIXES = ['rejected_no_replacement', 'parent_conflict', 'agent_uncertain', 'new_company_candidate'];

export function tokens(s?: string): string[] {
  return (s ?? '')
    .toLowerCase()
    .replace(/[,.&'()\-/;+]/g, ' ')
    .split(' ')
    .filter((w) => w !== '');
}

export interface CompareRow { sw: string; cw: string; m: boolean }

/** Word-by-word comparison of the source name and the chosen clean name (galCompare). */
export function compareNames(source?: string, chosen?: string): { rows: CompareRow[]; summary: string } {
  const s = tokens(source);
  const c = tokens(chosen);
  const extras = c.filter((w) => !s.includes(w));
  const rows: CompareRow[] = [];
  let unmatched = 0;
  for (const w of s) {
    if (c.includes(w)) rows.push({ sw: w, cw: w, m: true });
    else {
      rows.push({ sw: w, cw: extras[unmatched] ?? '', m: false });
      unmatched++;
    }
  }
  for (let k = unmatched; k < extras.length; k++) rows.push({ sw: '', cw: extras[k], m: false });
  const found = s.filter((w) => c.includes(w)).length;
  return {
    rows: rows.filter((r) => r.sw || r.cw),
    summary: `${found} of ${s.length} source words found in the chosen name  •  ${extras.length} chosen-name words with no counterpart`,
  };
}

const UPPER_WORDS = new Set(['llc', 'inc', 'lp', 'llp', 'ltd', 'co', 'corp', 'pc', 'pllc', 'lllp', 'usa', 'us']);
export const displayWord = (w: string) =>
  UPPER_WORDS.has(w) ? w.toUpperCase() : w.replace(/\b\w/g, (ch) => ch.toUpperCase());

export const pct = (x?: number) => `${Math.round((x ?? 0) * 100)}%`;

export function fmtDate(d?: Date, withTime = false): string {
  if (!d || isNaN(d.getTime())) return '';
  return d.toLocaleString('en-US', withTime
    ? { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }
    : { month: 'short', day: 'numeric', year: 'numeric' });
}

export const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;
