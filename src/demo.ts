/**
 * A simulated assignment desk, used by `shadowbench demo` and the tests.
 *
 * Nothing here is real data. Project managers assign a design project to one
 * of several freelancers. They mostly pick on skill and free time, but for a
 * client who has worked with someone before they usually keep that person.
 * Agent v1 sees skill and workload only. Agent v2 also sees client history.
 * Both agents occasionally return one candidate's number with a reason written
 * about another, the id mix-up the guard exists to catch.
 */
import type { Agent, AgentDecision, Candidate, DecisionCase } from './types.js';

/** Small, fast, seedable PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** FNV-1a: a stable seed from a string, so each case's noise is fixed. */
export function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

const SKILLS = ['brand', 'web', 'motion', 'illustration', 'product UI'] as const;
type Skill = (typeof SKILLS)[number];

const NAMES = [
  'Ada Okafor', 'Tunde Bakare', 'Maria Silva', 'Chen Wei', 'Priya Nair', 'Lars Berg', 'Amara Eze',
  'Sofia Rossi', 'Kwame Mensah', 'Hannah Kim', 'Diego Torres', 'Fatima Bello', 'Noah Fischer',
  'Yuki Tanaka', 'Leila Haddad', 'Omar Farouk',
];

interface Freelancer {
  id: string;
  name: string;
  skills: Partial<Record<Skill, number>>;
}

export interface CandidateInfo {
  skillLevel: number;
  bookedHours: number;
  /** Past projects with this client. */
  clientProjects: number;
}

export interface DemoContext extends Record<string, unknown> {
  client: string;
  skill: Skill;
  info: Record<string, CandidateInfo>;
}

function buildPool(r: () => number): Freelancer[] {
  return NAMES.map((name, i) => {
    const skills: Partial<Record<Skill, number>> = {};
    for (const s of SKILLS) if (r() < 0.55) skills[s] = 1 + Math.floor(r() * 5);
    if (Object.keys(skills).length === 0) skills[SKILLS[i % SKILLS.length] as Skill] = 3;
    return { id: `fl_${(i + 1).toString().padStart(2, '0')}`, name, skills };
  });
}

/** Score used by the plain-code rules: skill first, free time second. */
const ruleScore = (i: CandidateInfo) => i.skillLevel * 2 - i.bookedHours / 10;

export interface DemoOptions {
  cases?: number;
  seed?: number;
}

/**
 * Generate the simulated cases. The person's pick is drawn from a policy that
 * keeps a client's previous freelancer most of the time.
 */
export function generateDemoCases(opts: DemoOptions = {}): DecisionCase[] {
  const n = opts.cases ?? 240;
  const r = rng(opts.seed ?? 7);
  const pool = buildPool(r);
  const clients = Array.from({ length: 30 }, (_, i) => `Client ${String.fromCharCode(65 + (i % 26))}${i >= 26 ? i - 25 : ''}`);
  const history = new Map<string, Map<string, number>>();
  const out: DecisionCase[] = [];

  for (let k = 0; k < n; k++) {
    const client = clients[Math.floor(r() * clients.length)] as string;
    const skill = SKILLS[Math.floor(r() * SKILLS.length)] as Skill;
    const able = pool.filter((f) => f.skills[skill] !== undefined);
    // Shuffle, then take 4 to 6 who have the skill.
    for (let i = able.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [able[i], able[j]] = [able[j] as Freelancer, able[i] as Freelancer];
    }
    const hist = history.get(client) ?? new Map<string, number>();
    // A returning client's usual freelancer is usually in the running.
    const usual = [...hist.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    let chosen = able.slice(0, 4 + Math.floor(r() * 3));
    const usualF = usual ? able.find((f) => f.id === usual) : undefined;
    if (usualF && !chosen.includes(usualF) && r() < 0.8) chosen = [...chosen.slice(1), usualF];
    if (chosen.length < 2) continue;

    const info: Record<string, CandidateInfo> = {};
    for (const f of chosen) {
      info[f.id] = {
        skillLevel: f.skills[skill] as number,
        bookedHours: Math.floor(r() * 9) * 5,
        clientProjects: hist.get(f.id) ?? 0,
      };
    }
    // Candidates in rule order: this is also the fallback order.
    chosen.sort((a, b) => ruleScore(info[b.id] as CandidateInfo) - ruleScore(info[a.id] as CandidateInfo));
    const candidates: Candidate[] = chosen.map((f) => ({ id: f.id, name: f.name, aliases: [f.name.split(' ')[0] as string] }));

    // The person: keep the client's freelancer most of the time, else skill
    // and free time, with judgment the data does not capture.
    const returning = chosen.filter((f) => (info[f.id] as CandidateInfo).clientProjects > 0);
    let humanPick: string;
    if (returning.length > 0 && r() < 0.7) {
      returning.sort((a, b) => (info[b.id] as CandidateInfo).clientProjects - (info[a.id] as CandidateInfo).clientProjects);
      humanPick = (returning[0] as Freelancer).id;
    } else {
      let best = chosen[0] as Freelancer;
      let bestScore = -Infinity;
      for (const f of chosen) {
        const s = ruleScore(info[f.id] as CandidateInfo) + (r() - 0.5) * 5.5;
        if (s > bestScore) [best, bestScore] = [f, s];
      }
      humanPick = best.id;
    }
    hist.set(humanPick, (hist.get(humanPick) ?? 0) + 1);
    history.set(client, hist);

    const context: DemoContext = { client, skill, info };
    out.push({
      id: `case_${(k + 1).toString().padStart(4, '0')}`,
      candidates,
      humanPick,
      segment: returning.length > 0 ? 'returning client' : 'new client',
      context,
    });
  }
  return out;
}

const MIXUP_RATE = 0.02;

function makeDemoAgent(useHistory: boolean, label: string): Agent {
  return (c: DecisionCase): AgentDecision => {
    const ctx = c.context as DemoContext;
    const r = rng(hash(`${label}:${c.id}`));
    const scored = c.candidates.map((cand, i) => {
      const inf = ctx.info[cand.id] as CandidateInfo;
      let s = ruleScore(inf) + (r() - 0.5) * 3;
      if (useHistory && inf.clientProjects > 0) s += 4 + Math.min(inf.clientProjects, 3);
      return { i, cand, inf, s };
    });
    scored.sort((a, b) => b.s - a.s);
    const top = scored[0] as (typeof scored)[number];
    const ranking = scored.map((x) => x.i + 1);

    const why = (x: typeof top) =>
      useHistory && x.inf.clientProjects > 0
        ? `${x.cand.name} has already delivered ${x.inf.clientProjects} project${x.inf.clientProjects > 1 ? 's' : ''} for ${ctx.client}, rates ${x.inf.skillLevel}/5 on ${ctx.skill}, and has ${x.inf.bookedHours} hours booked.`
        : `${x.cand.name} rates ${x.inf.skillLevel}/5 on ${ctx.skill} and has ${x.inf.bookedHours} hours booked this week, the best balance on this shortlist.`;

    // The failure mode under test: the number points at one person while the
    // reason was written about another.
    const second = scored[1];
    if (second && r() < MIXUP_RATE) {
      return { pick: second.i + 1, reason: why(top), ranking };
    }
    return { pick: top.i + 1, reason: why(top), ranking };
  };
}

/** Sees skill and workload only. */
export const demoAgentV1: Agent = makeDemoAgent(false, 'v1');
/** Also sees how often each freelancer has worked with this client. */
export const demoAgentV2: Agent = makeDemoAgent(true, 'v2');
