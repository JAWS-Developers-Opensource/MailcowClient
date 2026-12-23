# CI, review reports and fictional browser previews

## What runs automatically

`.github/workflows/ci.yml` runs for every pull request, forks included, and for every push to `master`. Pushing a branch without a pull request starts nothing. Contributor code gets a read-only token and no secrets.

**1. Essential checks** start by themselves:

| Check | What passing demonstrates |
| --- | --- |
| Code - Quality - Check | oxlint passes, including the security rules in `.oxlintrc.json` and `oxlint-security.js`; both TypeScript projects type-check; Vitest meets the thresholds in `vitest.config.ts`, which measure `src/electron/` (the renderer is tested, but not measured). |
| Code - Security - Check | gitleaks over the whole Git history, actionlint, and zizmor. |
| Dependencies - Security - Check | `npm audit` reports nothing for shipped packages and nothing high or critical for tooling; registry signatures verify; on pull requests, GitHub reviews the changed dependencies. A new advisory can turn this red without a code change: update the package, don't silence the check. |
| Code - Security - TypeScript / Workflows | CodeQL, in `codeql.yml`: pull requests to `master`, pushes to `master` and weekly. Its result doesn't hold back the full tests. |

**2. Full Tests - Maintainer - Approval** is reached only if the first three pass. On a pull request it waits for a maintainer: open the run, then **Review deployments → full-tests → Approve and deploy** (nothing is deployed). Each new push needs a new approval, so approve when the change is ready. This needs the `full-tests` environment described in [repository settings](repository-rules.md); without its reviewers, the full tests start unapproved. After a merge to `master` they always start by themselves.

**3. Full tests** never start if an essential check failed:

| Check | What passing demonstrates |
| --- | --- |
| App - Desktop - Linux / Windows / macOS | The renderer and Electron compile, unit tests pass on each system (Linux runs them in step 1), and Playwright drives the real app. `tests/e2e/electron-security.spec.ts` checks isolation, content security policy, navigation, permissions and rejected IPC in the running app. No installer is built. |
| App - Browser - Check | The fictional preview builds and runs in Chromium, with axe and screenshot comparison. An automated scan isn't full accessibility certification. Never auto-accept changed baselines. |

**CI - Required - Check** fails unless every `ci.yml` job above succeeded, and stays pending until the full tests are approved. This is the one check to require in the branch rules.

The approval saves runner time; it is not a security boundary, because a pull request can edit the workflow it runs. Fork safety comes from the read-only token, the absence of secrets, and GitHub's own approval for outside contributors.

Run the main checks locally with `npm run verify`, `npm run audit:deps`, `npm run test:preview` and, after `npm run transpile:electron && npm run build`, `npm run test:electron`. See [the prerequisites](../CONTRIBUTING.md).

Screenshot baselines are Linux-only. After an intended visual change run `npm run test:preview -- --update-snapshots` on Linux and review the images in the pull request.

Installers are only built by the manual **Desktop Build** workflow, which at most creates a draft release. `tests/workflow-policy.test.ts` enforces these boundaries: no packaging from pushes, tags or pull requests, no release publication, no write access to contents except for the job that drafts the release, actions pinned to full commits, no `pull_request_target`/`workflow_run`, an aggregate that includes every CI job, full tests only after the essential checks and approval, and check names of the form `Area - Topic - Detail`. OpenSSF Scorecard and CodeRabbit are not installed.

For version updates: review upstream release notes and commits, resolve the release to a full commit SHA (including peeled annotated tags), and pin action references to that SHA with a human-readable tag comment. For example `gh api repos/actions/checkout/commits/v7.0.1 --jq .sha` resolved to `3d3c42e5aac5ba805825da76410c181273ba90b1` on 2026-12-10. Dependabot proposes these updates weekly. actionlint and gitleaks are pinned by version and verified by Go's checksum database; update their versions, and zizmor's, by hand in `ci.yml`.

## Cost, permissions and artifacts

Standard GitHub-hosted compute is free for this **public** repository; this does not authorize unlimited storage or larger runners. [GitHub's billing table](https://docs.github.com/en/billing/concepts/product-billing/github-actions) lists **500 MB** shared artifact/Packages storage for GitHub Free organizations; the organization's actual plan, usage, budgets and enforcement are not verified. Cache, artifact and runner quotas are different. In Billing and licensing inspect usage and set enforceable zero-paid-spend controls before activation. Stop if caps cannot be enforced. Recheck after visibility/plan changes.

Keep logs/LCOV and failing fixture-only screenshots/trace files small (suggested retention: three days); avoid uploading entire workspaces, credentials, actual mail, or production artifacts. Do not cache native modules. Budget installer uploads separately (one day, one platform by default); delete unneeded artifacts from the run, noting metering may lag. If storage is exhausted, stop uploads and prune expired or unneeded outputs. Do not purchase more quota.

Source execution should have only `contents: read` with non-persisted checkout credentials; start workflows with no implicit writes. Grant `security-events: write` only to scanners that upload SARIF. No PR write token for routine summaries. Isolate any manual public provenance job with OIDC/attestation permissions from checkout, npm scripts and unreviewed branches. A public Sigstore entry discloses build identity; this does not sign a Windows or macOS app.

## CodeRabbit: blocked until license and free eligibility are resolved

[LICENSE.md](../LICENSE.md) contains only a newline. **Do not assume OSS eligibility or install the app on that basis.** [CodeRabbit's plans](https://docs.coderabbit.ai/management/plans) distinguish ordinary Free (including summaries), open-source access (potentially richer, rate-limited PR reviews) and paid/trial plans. Repository visibility alone proves none of the richer entitlements. No installation, account, permission, plan or paid feature was verified.

Owner checklist **only after** resolving rights and confirming no subscription, credit card, metered review or paid overage is needed: approve the GitHub App for this repository only, review permissions and data handling, validate repository settings against the [current configuration reference](https://docs.coderabbit.ai/reference/configuration), and try one synthetic PR. Request English walkthroughs/changed-file summaries, useful sequence diagrams, inline suggestions and **estimated review effort (1–5)**. No automatic approvals, merge, external model keys, premium scans, or paid agents. Keep results advisory. If unavailable, state “AI review not performed” and use human review and deterministic checks. Scorecard's **0–10 repository-practice score** is not a PR safety probability. Neither score certifies code.

## Browser-only preview: local first; Vercel off

Use the preview build with fictional data, not a live webmail backend:

```shell
npm run build:preview
npm exec -- vite preview --mode preview --host 127.0.0.1 --port 4174 --strictPort
```

Open the loopback address printed by Vite. `dist-preview/` is separate from the desktop renderer; the Electron packaging allowlist includes `dist-react` and `dist-electron`, not the preview. Do not enter real credentials. Check the demo label, lack of credential collection and lack of live network requests. Desktop tray, real notifications, IMAP/SMTP/DAV and credential-vault behavior are out of scope. Use fixture-only screenshots when hosting isn't available.

`vercel.json` disables Git deployments. The repository is organization-owned; [Vercel's published limits](https://vercel.com/docs/limits) say Hobby does **not** support connecting projects to Git repositories owned by organizations. Keep hosting off unless Vercel explicitly confirms eligibility for **this repository and account** under the current no-cost terms. Public status, a temporary Pro trial, a personal mirror, or a token-based CI deployment is not an acceptable workaround.

If eligibility changes, an authorized owner must:

1. Check [Hobby terms and quotas](https://vercel.com/docs/plans/hobby), non-commercial-use restrictions, account/committer eligibility, build limits, bandwidth, retention, and safeguards against spending. Do not enable Pro, paid analytics, metered services or automatic upgrades.
2. Review [the Git integration](https://vercel.com/docs/git) and organization policy; scope any GitHub App approval to this repository. Leave fork authorization on. Do **not** expose tokens, mailboxes, OAuth configuration or production environment variables to previews.
3. Verify a static-only, Node 22 install/build using the commands/settings in `vercel.json`: `npm ci --include=dev --ignore-scripts`, `npm run build:preview`, output `dist-preview`. `--ignore-scripts` is specific to this browser-only path; never use it for the desktop build. No functions, proxy, database, or native Electron runtime.
4. Only after an independently reviewed opt-in, test a fictional preview and its isolation on a fork PR before sharing a link. Do not deploy the desktop client or create public production mail access. Keep the external check optional; disable it if terms/quotas change.

**Still requiring real acceptance:** hosted workflows and scanners, installer outputs on the target OS, installed Windows toast display/click, keychain/vault behavior, and authorized real-server integration. A successful compilation, CI fixture, or static preview cannot establish these.
