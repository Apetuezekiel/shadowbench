import { describe, expect, it } from 'vitest';
import { checkDecision, mentionedIndexes } from '../src/guard.js';
import type { Candidate } from '../src/types.js';

const team: Candidate[] = [
  { id: 'a', name: 'Ada Okafor', aliases: ['Ada'] },
  { id: 't', name: 'Tunde Bakare', aliases: ['Tunde'] },
  { id: 'm', name: 'Maria Silva', aliases: ['Maria'] },
];

describe('checkDecision', () => {
  it('accepts a pick whose reason names the person picked', () => {
    const r = checkDecision({ pick: 2, reason: 'Tunde Bakare has the most free time.' }, team);
    expect(r).toEqual({ ok: true, code: 'ok', mentioned: ['t'] });
  });

  it('accepts a first-name alias', () => {
    expect(checkDecision({ pick: 3, reason: 'maria knows this client.' }, team).ok).toBe(true);
  });

  it('rejects a pick whose reason describes someone else (the id mix-up)', () => {
    const r = checkDecision({ pick: 1, reason: 'Tunde rates 5/5 and has 0 hours booked.' }, team);
    expect(r).toEqual({ ok: false, code: 'reason_names_other', mentioned: ['t'] });
  });

  it('allows a comparison as long as the pick is named', () => {
    const r = checkDecision({ pick: 1, reason: 'Ada over Tunde: Tunde is fully booked.' }, team);
    expect(r.ok).toBe(true);
    expect(r.mentioned).toEqual(['a', 't']);
  });

  it('rejects a reason that names nobody, unless told not to', () => {
    const d = { pick: 1, reason: 'Best skills and lowest workload.' };
    expect(checkDecision(d, team).code).toBe('reason_names_nobody');
    expect(checkDecision(d, team, { requireNamedPick: false })).toEqual({ ok: true, code: 'ok', mentioned: [] });
  });

  it.each([0, 4, -1, 1.5, Number.NaN])('rejects pick %s as out of range', (pick) => {
    expect(checkDecision({ pick, reason: 'Ada Okafor' }, team).code).toBe('pick_out_of_range');
  });

  it('rejects an empty or whitespace reason', () => {
    expect(checkDecision({ pick: 1, reason: '   ' }, team).code).toBe('empty_reason');
  });

  it('accepts "candidate 2" and "#2" as naming candidate 2, and can be told not to', () => {
    expect(checkDecision({ pick: 2, reason: 'Candidate #2 is free all week.' }, team).ok).toBe(true);
    expect(checkDecision({ pick: 2, reason: 'Going with #2.' }, team).ok).toBe(true);
    expect(checkDecision({ pick: 2, reason: 'Candidate 2 is free.' }, team, { matchNumbers: false }).code).toBe(
      'reason_names_nobody',
    );
    // A number that is not a candidate names nobody.
    expect(checkDecision({ pick: 2, reason: 'Candidate 9 is free.' }, team).code).toBe('reason_names_nobody');
  });
});

describe('name matching', () => {
  it('respects word boundaries', () => {
    expect(mentionedIndexes('Adam and Mariah are not on this list', team)).toEqual([]);
    expect(mentionedIndexes("Ada's portfolio fits", team)).toEqual([0]);
  });

  it('ignores accents and case', () => {
    const c: Candidate[] = [{ id: 'c', name: 'Chloé Dubois' }];
    expect(mentionedIndexes('CHLOE DUBOIS fits best', c)).toEqual([0]);
  });

  it('gives an overlapping match to the longest name', () => {
    const c: Candidate[] = [
      { id: 'o', name: 'Ada Obi', aliases: ['Ada'] },
      { id: 'l', name: 'Ada Lin' },
    ];
    // "Ada Lin" must not also count as a mention of Ada Obi via the alias.
    expect(mentionedIndexes('Ada Lin is free', c)).toEqual([1]);
    expect(checkDecision({ pick: 1, reason: 'Ada Lin is free' }, c).code).toBe('reason_names_other');
  });

  it('drops an alias two candidates share, so it names neither', () => {
    const c: Candidate[] = [
      { id: 'o', name: 'Ada Obi', aliases: ['Ada'] },
      { id: 'l', name: 'Ada Lin', aliases: ['Ada'] },
    ];
    expect(mentionedIndexes('Ada is the best fit', c)).toEqual([]);
  });

  it('treats regex characters in names literally', () => {
    const c: Candidate[] = [
      { id: 'x', name: 'J. R. (Jr) Smith' },
      { id: 'y', name: 'JX RX Jr Smith' },
    ];
    expect(mentionedIndexes('J. R. (Jr) Smith it is', c)).toEqual([0]);
    // Unescaped, "J. R. (Jr) Smith" would be a pattern that also matches this name.
    expect(mentionedIndexes('JX RX Jr Smith it is', c)).toEqual([1]);
  });

  it('returns mentions in order of first appearance', () => {
    expect(mentionedIndexes('Maria, then Ada, then Maria again', team)).toEqual([2, 0]);
  });
});
