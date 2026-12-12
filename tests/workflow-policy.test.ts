import { readdirSync, readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

type EventSpec = string | string[] | Record<string, unknown>;
type Step = { uses?: string; run?: string; with?: Record<string, unknown> };
type Job = { uses?: string; steps?: Step[]; permissions?: Record<string, string>; needs?: string[]; if?: string };
type Workflow = { on: EventSpec; permissions?: Record<string, string>; jobs: Record<string, Job> };

const directory = new URL('../.github/workflows/', import.meta.url);
const workflows = readdirSync(directory).filter(name => /\.ya?ml$/.test(name)).map(name => {
    const text = readFileSync(new URL(name, directory), 'utf8');
    return { name, workflow: load(text) as Workflow, text };
});

function events(spec: EventSpec): string[] {
    return typeof spec === 'string' ? [spec] : Array.isArray(spec) ? spec : Object.keys(spec);
}

describe('repository automation boundaries', () => {
    it('never packages from a push, tag or pull request and never publishes a release', () => {
        const violations: string[] = [];
        for (const { name, workflow, text } of workflows) {
            const triggers = events(workflow.on);
            if (/\bdist:(?:win|mac|linux)\b|electron-builder\s+--(?:win|mac|linux)\b/.test(text)
                && !(triggers.length === 1 && triggers[0] === 'workflow_dispatch')) {
                violations.push(`${name}: installer jobs reachable from ${triggers.join(', ')}`);
            }
            if (/(?:softprops\/action-gh-release|ncipollo\/release-action|actions\/create-release)@|\bgh release (?:create|upload)\b/.test(text)) {
                violations.push(`${name}: release publication`);
            }
            if ([workflow.permissions, ...Object.values(workflow.jobs).map(job => job.permissions)]
                .some(permissions => permissions?.contents === 'write')) {
                violations.push(`${name}: repository contents write permission`);
            }
        }
        expect(violations).toEqual([]);
    });

    it('pins external actions to commits and does not leave checkout credentials for subsequent commands', () => {
        const violations: string[] = [];
        for (const { name, workflow } of workflows) {
            for (const [id, job] of Object.entries(workflow.jobs)) {
                const calls: Step[] = [...(job.steps ?? []), ...(job.uses ? [{ uses: job.uses }] : [])];
                for (const { uses, with: inputs } of calls) {
                    if (!uses || uses.startsWith('./')) continue;
                    if (!/^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/i.test(uses)) {
                        violations.push(`${name}/${id}: unpinned ${uses}`);
                    }
                    if (uses.startsWith('actions/checkout@') && String(inputs?.['persist-credentials']) !== 'false') {
                        violations.push(`${name}/${id}: checkout credentials persist`);
                    }
                }
            }
            for (const trigger of events(workflow.on)) {
                if (['workflow_run', 'pull_request_target'].includes(trigger)) {
                    violations.push(`${name}: unexpected privileged event ${trigger}`);
                }
            }
        }
        expect(violations).toEqual([]);
    });

    it('offers only manual Windows/Linux/macOS/all builds, with checksums, short retention and publishing disabled', () => {
        const build = workflows.find(({ name }) => name === 'desktop-build.yml');
        expect(build, 'Missing the independent artifact-only Desktop Build workflow').toBeDefined();
        if (!build) return;
        expect(events(build.workflow.on)).toEqual(['workflow_dispatch']);
        const dispatch = (build.workflow.on as Record<string, {
            inputs: Record<string, { type: string; default?: string; options?: string[] }>;
        }>).workflow_dispatch;
        const target = Object.values(dispatch.inputs).find(input => input.type === 'choice');
        expect(target?.default?.toLowerCase()).toBe('windows');
        expect(target?.options?.map(value => value.toLowerCase()).sort()).toEqual(['all', 'linux', 'macos', 'windows']);
        expect(build.text).toMatch(/--publish(?:=|\s+)never\b/);
        expect(build.text).toMatch(/sha-?256/i);
        const uploads = Object.values(build.workflow.jobs).flatMap(job => job.steps ?? [])
            .filter(step => step.uses?.startsWith('actions/upload-artifact@'));
        expect(uploads.length).toBeGreaterThan(0);
        for (const step of uploads) {
            expect(step.with?.['if-no-files-found']).toBe('error');
            const days = Number(step.with?.['retention-days']);
            expect(days).toBeGreaterThan(0);
            expect(days).toBeLessThanOrEqual(3);
        }
    });

    it('runs the required CI aggregate on unfiltered PRs and includes every CI job', () => {
        const ci = workflows.find(({ name }) => name === 'ci.yml')?.workflow;
        expect(ci, 'Missing automatic CI; do not make a nonexistent check mandatory').toBeDefined();
        if (!ci) return;
        expect(events(ci.on)).toContain('pull_request');
        const pr = (ci.on as Record<string, unknown>).pull_request ?? {};
        for (const filter of ['paths', 'paths-ignore', 'branches-ignore']) expect(pr).not.toHaveProperty(filter);
        const gate = ci.jobs['ci-required'];
        expect(gate?.if).toContain('always()');
        expect([...(gate.needs ?? [])].sort()).toEqual(Object.keys(ci.jobs).filter(id => id !== 'ci-required').sort());
    });

    it('fails the CI aggregate for failures, cancellations and skipped jobs', () => {
        const gate = workflows.find(({ name }) => name === 'ci.yml')?.workflow.jobs['ci-required'];
        const command = gate?.steps?.find(step => step.run?.includes('JOB_RESULTS'))?.run;
        const script = command?.match(/^node -e '(.+)'$/m)?.[1];
        expect(script).toBeDefined();
        if (!script) return;
        const run = (result: string) => spawnSync(process.execPath, ['-e', script], {
            env: { ...process.env, JOB_RESULTS: JSON.stringify({ quality: { result } }) },
        }).status;
        expect(run('success')).toBe(0);
        for (const result of ['failure', 'cancelled', 'skipped']) expect(run(result)).not.toBe(0);
    });
});
