// Repo variable RUNNER flips CI to a self-hosted runner (docs/SELF-HOSTED-RUNNER.md) without
// editing the workflows. Parses the real YAML, like workflows.test.ts.
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { join, resolve } from 'path';
import { parse } from 'yaml';

const WF_DIR = resolve(__dirname, '../../.github/workflows');
const RUNS_ON = '${{ fromJSON(vars.RUNNER || \'"ubuntu-latest"\') }}';
const WITH_DEPS = "${{ runner.environment == 'github-hosted' && '--with-deps ' || '' }}";

interface Job {
  'runs-on'?: string;
  steps: { name?: string; run?: string }[];
}
const load = (f: string) => parse(readFileSync(join(WF_DIR, f), 'utf8')) as { jobs: Record<string, Job> };
const raw = (f: string) => readFileSync(join(WF_DIR, f), 'utf8');

const SWITCHABLE = ['ci.yml', 'security.yml', 'keycloak-flow.yml'];
const DEPLOYS = ['deploy-frontend.yml', 'deploy-backend.yml'];

describe('runner switch', () => {
  it.each(SWITCHABLE)('%s: every job takes runs-on from vars.RUNNER, default GitHub-hosted', (file) => {
    const jobs = Object.entries(load(file).jobs);
    expect(jobs.length).toBeGreaterThan(0);
    for (const [name, job] of jobs) expect(job['runs-on'], `${file}:${name}`).toBe(RUNS_ON);
  });

  it.each(DEPLOYS)('%s: deploys stay on GitHub-hosted runners (Pages publish, secrets)', (file) => {
    for (const [name, job] of Object.entries(load(file).jobs)) {
      expect(job['runs-on'], `${file}:${name}`).toBe('ubuntu-latest');
    }
  });

  it.each(SWITCHABLE)('%s: playwright --with-deps (needs root) only on GitHub-hosted runners', (file) => {
    const lines = raw(file).split('\n').filter((l) => l.includes('playwright install'));
    for (const line of lines) {
      expect(line).toContain(WITH_DEPS);
      expect(line.replace(WITH_DEPS, '')).not.toContain('--with-deps');
    }
  });

  it('no workflow uses pull_request_target or sudo (the self-hosted runner is unprivileged)', () => {
    for (const file of readdirSync(WF_DIR).filter((f) => f.endsWith('.yml'))) {
      expect(raw(file), file).not.toMatch(/pull_request_target/);
      expect(raw(file), file).not.toMatch(/\bsudo\b/);
    }
  });

  it('ci test-scripts fails early when shellcheck or docker is missing on the runner', () => {
    const step = load('ci.yml').jobs['test-scripts']!.steps.find((s) => s.name?.startsWith('Require shellcheck'));
    expect(step?.run).toMatch(/shellcheck docker/);
  });
});
