import { readdirSync, readFileSync } from 'node:fs';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

type EventSpec = string | string[] | Record<string, unknown>;
type Step = { uses?: string; run?: string; with?: Record<string, unknown> };
type Job = { uses?: string; steps?: Step[]; permissions?: Record<string, string>; needs?: string | string[]; if?: string; 'continue-on-error'?: string; outputs?: Record<string, string>; name?: string; environment?: string };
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
    it('never packages from a push, tag or pull request and only Desktop Build may draft a release', () => {
        const violations: string[] = [];
        for (const { name, workflow, text } of workflows) {
            const triggers = events(workflow.on);
            if (/\bdist:(?:win|mac|linux)\b|electron-builder\s+--(?:win|mac|linux)\b/.test(text)
                && !(triggers.length === 1 && triggers[0] === 'workflow_dispatch')) {
                violations.push(`${name}: installer jobs reachable from ${triggers.join(', ')}`);
            }
            const drafts = name === 'desktop-build.yml';
            if (/(?:softprops\/action-gh-release|ncipollo\/release-action|actions\/create-release)@|\bgh release (?:upload|edit)\b/.test(text)
                || (!drafts && /\bgh release create\b/.test(text))) {
                violations.push(`${name}: release publication`);
            }
            if ([workflow.permissions, ...Object.entries(workflow.jobs)
                .filter(([id]) => !(drafts && id === 'release')).map(([, job]) => job.permissions)]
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
        // The version is never typed by hand: package.json is the only source.
        expect(Object.keys(dispatch.inputs)).toEqual(['platform']);
        expect(build.text).toContain('jq -r .version package.json');
        const uploads = Object.values(build.workflow.jobs).flatMap(job => job.steps ?? [])
            .filter(step => step.uses?.startsWith('actions/upload-artifact@'));
        expect(uploads.length).toBeGreaterThan(0);
        for (const step of uploads) {
            expect(step.with?.['if-no-files-found']).toBe('error');
            expect(step.with?.name).toContain('needs.select.outputs.version');
            const days = Number(step.with?.['retention-days']);
            expect(days).toBeGreaterThan(0);
            expect(days).toBeLessThanOrEqual(3);
        }
    });

    it('drafts a release of all platforms when at most macOS failed', () => {
        const { build, release } = workflows.find(({ name }) => name === 'desktop-build.yml')!.workflow.jobs;
        expect(build['continue-on-error']).toBe("${{ matrix.platform == 'macos' && inputs.platform == 'all' }}");
        expect(Object.keys(build.outputs ?? {}).sort()).toEqual(['linux', 'windows']);
        expect(release.if).toContain('!cancelled()');
        expect(release.if).toContain("inputs.platform == 'all'");
        expect(release.if).toContain('github.ref_name == github.event.repository.default_branch');
        for (const platform of ['windows', 'linux']) expect(release.if).toContain(`needs.build.outputs.${platform} == 'true'`);
        expect(release.if).not.toContain('macos');
        // The only job with a write token must not execute repository code, and people publish the draft.
        const steps = release.steps ?? [];
        expect(steps.map(step => step.uses?.split('@')[0]).filter(Boolean)).toEqual(['actions/download-artifact']);
        const commands = steps.map(step => step.run ?? '').join('\n');
        expect(commands.match(/gh release create/g)).toHaveLength(1);
        expect(commands).toMatch(/gh release create .*--draft\b/);
        expect(commands).not.toMatch(/\bnpm\b/);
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
        expect([gate.needs ?? []].flat().sort()).toEqual(Object.keys(ci.jobs).filter(id => id !== 'ci-required').sort());
    });

    it('starts the full tests only after the essential checks pass and a maintainer approves', () => {
        const jobs = workflows.find(({ name }) => name === 'ci.yml')!.workflow.jobs;
        const essential = ['dependencies', 'quality', 'repository'];
        for (const id of essential) expect(jobs[id].needs, id).toBeUndefined();
        expect([jobs.approval.needs ?? []].flat().sort()).toEqual(essential);
        expect(jobs.approval.environment).toContain("github.event_name == 'pull_request' && 'full-tests'");
        // A job-level "if" could start a job although the checks it needs failed.
        for (const id of Object.keys(jobs).filter(id => ![...essential, 'ci-required'].includes(id))) {
            expect(jobs[id].if, id).toBeUndefined();
            if (id !== 'approval') expect([jobs[id].needs ?? []].flat(), id).toContain('approval');
        }
    });

    it('names every check "Area - Topic - Detail"', () => {
        for (const { name, workflow } of workflows) {
            for (const [id, job] of Object.entries(workflow.jobs)) expect(job.name, `${name}/${id}`).toMatch(/^[^-]+ - [^-]+ - [^-]+$/);
        }
    });
});
