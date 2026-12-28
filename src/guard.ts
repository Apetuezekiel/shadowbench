import type { AgentDecision, Candidate, GuardResult } from './types.js';

export interface GuardOptions {
  /**
   * Reject a reason that names no candidate at all. Default true: a reason that
   * cannot be tied to the pick is not evidence for it.
   */
  requireNamedPick?: boolean;
  /** Treat "candidate 2", "candidate #2" and "#2" as naming candidate 2. Default true. */
  matchNumbers?: boolean;
}

interface Term {
  /** Index into the candidate list. */
  index: number;
  pattern: RegExp;
  length: number;
}

const fold = (s: string): string =>
  s
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Build the match terms once per candidate list. A term shared by two
 * candidates (two people both called "Ada") is ambiguous and dropped, so it
 * can never count as naming either of them.
 */
export function buildTerms(candidates: readonly Candidate[]): Term[] {
  const owners = new Map<string, Set<number>>();
  candidates.forEach((c, index) => {
    for (const raw of [c.name, ...(c.aliases ?? [])]) {
      const t = fold(raw);
      if (!t) continue;
      let set = owners.get(t);
      if (!set) owners.set(t, (set = new Set()));
      set.add(index);
    }
  });
  const terms: Term[] = [];
  for (const [t, set] of owners) {
    if (set.size !== 1) continue;
    const index = set.values().next().value as number;
    terms.push({
      index,
      length: t.length,
      pattern: new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegExp(t).replace(/ /g, '\\s+')}(?![\\p{L}\\p{N}])`, 'gu'),
    });
  }
  // Longest first, so "Ada Obi" claims its span before a bare "Ada" alias can.
  terms.sort((a, b) => b.length - a.length);
  return terms;
}

const NUMBER_REF = /(?:\bcandidate\s*#?\s*|(?<![\p{L}\p{N}])#)(\d{1,4})(?!\d)/giu;

/**
 * Which candidates does a piece of text name? Returns candidate indexes in
 * order of first mention. Overlapping matches go to the longest term.
 */
export function mentionedIndexes(
  text: string,
  candidates: readonly Candidate[],
  opts: Pick<GuardOptions, 'matchNumbers'> = {},
  terms: Term[] = buildTerms(candidates),
): number[] {
  const folded = fold(text);
  const claimed: Array<[number, number]> = [];
  const hits: Array<{ at: number; index: number }> = [];
  const overlaps = (s: number, e: number) => claimed.some(([cs, ce]) => s < ce && e > cs);

  for (const term of terms) {
    term.pattern.lastIndex = 0;
    for (const m of folded.matchAll(term.pattern)) {
      const s = m.index ?? 0;
      const e = s + m[0].length;
      if (overlaps(s, e)) continue;
      claimed.push([s, e]);
      hits.push({ at: s, index: term.index });
    }
  }
  if (opts.matchNumbers ?? true) {
    for (const m of folded.matchAll(NUMBER_REF)) {
      const n = Number(m[1]);
      if (n >= 1 && n <= candidates.length) hits.push({ at: m.index ?? 0, index: n - 1 });
    }
  }
  hits.sort((a, b) => a.at - b.at);
  const seen = new Set<number>();
  const out: number[] = [];
  for (const h of hits) {
    if (!seen.has(h.index)) {
      seen.add(h.index);
      out.push(h.index);
    }
  }
  return out;
}

/**
 * The reason/choice check. The agent's pick stands only if its own reason
 * names the candidate it picked. A reason that describes someone else is the
 * failure this exists for: the model's id and its explanation disagree, so
 * neither can be trusted.
 */
export function checkDecision(
  decision: AgentDecision,
  candidates: readonly Candidate[],
  opts: GuardOptions = {},
): GuardResult {
  const pickIdx = decision.pick - 1;
  const reason = typeof decision.reason === 'string' ? decision.reason : '';
  const idx = reason.trim() ? mentionedIndexes(reason, candidates, opts) : [];
  const mentioned = idx.map((i) => (candidates[i] as Candidate).id);

  if (!Number.isInteger(decision.pick) || pickIdx < 0 || pickIdx >= candidates.length) {
    return { ok: false, code: 'pick_out_of_range', mentioned };
  }
  if (!reason.trim()) return { ok: false, code: 'empty_reason', mentioned };
  if (idx.includes(pickIdx)) return { ok: true, code: 'ok', mentioned };
  if (idx.length > 0) return { ok: false, code: 'reason_names_other', mentioned };
  if (opts.requireNamedPick ?? true) return { ok: false, code: 'reason_names_nobody', mentioned };
  return { ok: true, code: 'ok', mentioned };
}
