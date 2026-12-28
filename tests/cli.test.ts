import { execFile } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { beforeAll, describe, expect, it } from 'vitest';

// Runs the built CLI, so `pnpm test` builds first (see package.json).
const CLI = resolve('dist/cli.js');
const run = async (args: string[]) => {
  try {
    const { stdout, stderr } = await promisify(execFile)('node', [CLI, ...args], { env: { ...process.env, NO_COLOR: '1' } });
    return { code: 0, out: stdout + stderr };
  } catch (e) {
    const err = e as { code: number; stdout: string; stderr: string };
    return { code: err.code, out: err.stdout + err.stderr };
  }
};

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'shadowbench-'));
  const r = await run(['demo', '--out', dir]);
  expect(r.code).toBe(0);
}, 30_000);

describe('cli', () => {
  it('demo writes cases, both run logs and the report', async () => {
    const html = await readFile(join(dir, 'report.html'), 'utf8');
    expect(html).toContain('Simulated data');
    const v2 = (await readFile(join(dir, 'v2.jsonl'), 'utf8')).trim().split('\n');
    expect(v2.length).toBeGreaterThan(200);
  });

  it('gate passes the better version against its baseline', async () => {
    const r = await run(['gate', join(dir, 'v2.jsonl'), '--baseline', join(dir, 'v1.jsonl'), '--min-agreement', '0.6']);
    expect(r.out).toContain('PASS');
    expect(r.code).toBe(0);
  });

  it('gate fails, with exit code 1, when a version regresses', async () => {
    const r = await run(['gate', join(dir, 'v1.jsonl'), '--baseline', join(dir, 'v2.jsonl')]);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/FAIL: agreement fell/);
  });

  it('gate fails on a threshold', async () => {
    const r = await run(['gate', join(dir, 'v2.jsonl'), '--min-agreement', '0.9']);
    expect(r.code).toBe(1);
    expect(r.out).toMatch(/below the minimum 90.0%/);
  });

  it('run loads an agent module and writes a log', async () => {
    const out = join(dir, 'first.jsonl');
    const r = await run([
      'run', '--cases', join(dir, 'cases.jsonl'), '--agent', resolve('tests/fixtures/always-first.mjs'),
      '--label', 'rules only', '--out', out,
    ]);
    expect(r.code).toBe(0);
    const recs = (await readFile(out, 'utf8')).trim().split('\n').map((l) => JSON.parse(l));
    expect(recs.every((x: { source: string }) => x.source === 'agent')).toBe(true);
  });

  it('report compares two logs', async () => {
    const out = join(dir, 'r.html');
    const r = await run(['report', join(dir, 'v1.jsonl'), join(dir, 'v2.jsonl'), '--out', out]);
    expect(r.code).toBe(0);
    expect(await readFile(out, 'utf8')).toContain('Cases that changed');
  });

  it('rejects an unknown command with exit code 2', async () => {
    expect((await run(['nope'])).code).toBe(2);
  });
});
