# CI, review reports and fictional browser previews

## Automated checks and limits

`tests/workflow-policy.test.ts` checks the workflows in `.github/workflows/`. CI runs on pull requests and pushes to `master`; a separate manual Desktop Build produces artifacts without publishing. Dependabot is configured for weekly npm and Actions updates. Configuration alone is not evidence that a hosted run succeeded.

The existing lint baseline has four errors in the Electron OAuth and SMTP files. In a local Node 24 run, browser tests also failed on fictional message content, dark-mode color contrast and a missing visual baseline. The visual tests lack committed screenshot baselines. These checks can therefore fail until the existing issues are fixed and Linux screenshots are deliberately reviewed and committed; do not treat failures as passing or automatically approve baseline images.

The separate `tests/protected/` suites exercise authentication network boundaries, attachment isolation, calendar/contact handling and untrusted message presentation. They run as part of the coverage suite; run them alone with `npm exec -- vitest run tests/protected`. The directory name does **not** prevent changes. On 2026-12-12, the master ruleset was updated to require code-owner approval and its bypass was removed. The new CODEOWNERS file must first be merged to the base branch and verified on GitHub before that protection applies to these paths. Forks can always change their own copies; administrators may be able to change repository rules.

Run the local baseline with Node 22 and [native prerequisites](../CONTRIBUTING.md). Use a clean checkout, `npm ci`, `npm run lint`, `npm run test:coverage`, `npm run build`, `npm run transpile:electron`, and `npm exec -- electron-builder install-app-deps`. `npm exec -- vitest run tests/workflow-policy.test.ts` isolates the repository-policy checks.

| Configured automatic check | What passing should demonstrate |
| --- | --- |
| Linux lint, coverage and compilation | ESLint passes; Vitest completes and enforces the thresholds in `vitest.config.ts`; TypeScript/Vite compile the renderer and Electron compiles separately. Review the actual coverage scope, not a project-wide percentage inferred from a selected module set. No installer is built. |
| Browser + accessibility | `npm exec -- playwright install --with-deps chromium` on Linux, then `npm exec -- playwright test --project=preview`. Review axe findings and fixture screenshots/diffs; an automated scan isn't full accessibility certification. Never auto-accept changed visual baselines. |
| Workflow policy and dependencies | The unit suite includes workflow policy tests. GitHub dependency review runs on PRs and fails on newly introduced high/critical advisories, including development dependencies. Dependency graph availability must be confirmed by an owner. |

Native Electron smoke tests, actionlint, zizmor, CodeQL and Scorecard are **not configured in CI**. Run the native smoke tests separately as described in the contribution guide. CI does not build installers.

The `ci-required` job aggregates the configured CI jobs and fails on failure, cancellation or a skipped job. Dependency review itself is PR-only; its job succeeds without running the review on a push. Verify actual check names and outcomes on GitHub before changing branch rules. No privileged `pull_request_target`/`workflow_run` execution of contributor code, signing secrets, release token, or deployments are configured in CI.

For version updates: review upstream release notes and commits, resolve the release to a full commit SHA (including peeled annotated tags), and pin action references to that SHA with a human-readable tag comment. For example `gh api repos/actions/checkout/commits/v7.0.1 --jq .sha` resolved to `3d3c42e5aac5ba805825da76410c181273ba90b1` on 2026-12-10. Verify a downloaded tool **before** extracting/executing it: the upstream Linux x64 archive SHA-256 for actionlint `v1.7.12` was `8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8`; for zizmor `v1.33.1` it was `3e6a301c7a820a2501915f5a9de8c0486da82bdec7965f068477538a98743d43`. These are verification examples, not evidence that a scanner ran in CI.

## Cost, permissions and artifacts

Standard GitHub-hosted compute is free for this **public** repository; this does not authorize unlimited storage or larger runners. [GitHub's billing table](https://docs.github.com/en/billing/concepts/product-billing/github-actions) lists **500 MB** shared artifact/Packages storage for GitHub Free organizations; the organization's actual plan, usage, budgets and enforcement are not verified. Cache, artifact and runner quotas are different. In Billing and licensing inspect usage and set enforceable zero-paid-spend controls before activation. Stop if caps cannot be enforced. Recheck after visibility/plan changes.

Keep logs/LCOV and failing fixture-only screenshots/trace files small (suggested retention: three days); avoid uploading entire workspaces, credentials, actual mail, or production artifacts. Do not cache native modules. Budget installer uploads separately (one day, one platform by default); delete unneeded artifacts from the run, noting metering may lag. If storage is exhausted, stop uploads and prune expired or unneeded outputs. Do not purchase more quota.

Source execution should have only `contents: read` with non-persisted checkout credentials; start workflows with no implicit writes. Grant `security-events: write` only to scanners that upload SARIF. No PR write token for routine summaries. Isolate any manual public provenance job with OIDC/attestation permissions from checkout, npm scripts and unreviewed branches. A public Sigstore entry discloses build identity; this does not sign a Windows or macOS app.

## CodeRabbit: optional free PR summaries

[CodeRabbit's plans](https://docs.coderabbit.ai/management/plans) include PR summaries on Free, with rate limits; fuller OSS reviews have separate eligibility and limits. [LICENSE.md](../LICENSE.md) contains only a newline, so **do not assume OSS eligibility**. No installation, account, permission, plan or paid feature was verified.

Owner checklist **only after** resolving rights and confirming no subscription, credit card, metered review or paid overage is needed: approve the GitHub App for this repository only, review permissions and data handling, validate repository settings against the [current configuration reference](https://docs.coderabbit.ai/reference/configuration), and try one synthetic PR. Request English walkthroughs/changed-file summaries, useful sequence diagrams, inline suggestions and **estimated review effort (1–5)**. No automatic approvals, merge, external model keys, premium scans, or paid agents. Keep results advisory. If unavailable, state “AI review not performed” and use human review and deterministic checks. Scorecard's **0–10 repository-practice score** is not a PR safety probability. Neither score certifies code.

## Browser-only preview: local first; Vercel off

[Vercel Agent Code Review](https://vercel.com/kb/guide/vercel-agent-code-review#pricing) is usage-priced, not a guaranteed free PR analysis. It requires an authorized account and a connected project. It is not enabled here. The downloadable CI coverage HTML report provides a local coverage visualization; it covers only the modules selected in `vitest.config.ts`, not a probability that a PR is safe or ready to merge.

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
