# Reporting a security issue

Please do **not** put a vulnerability, real mailbox data, tokens, app passwords, message headers, diagnostic bundles, or private server addresses in a public issue or pull request.

1. In this repository, open **Security → Advisories → Report a vulnerability** if available. This sends a private report to maintainers. The repository reported private vulnerability reporting **disabled on 2026-12-10**; the presence of this document does not enable it.
2. If the private form is unavailable, contact a verified repository maintainer through a private channel they have publicly designated. If no such channel is available, open a public issue **only to request a private reporting channel**, without disclosing the issue, an affected installation, or evidence. Wait for a private channel before sending details. No security email address is asserted here.
3. In private, include the app version or commit, operating system, affected feature, expected/observed behavior, and impact. Use the smallest **fictional** example that shows the problem. Coordinate disclosure with maintainers.

If a credential may have been exposed, revoke/rotate it with your Mailcow administrator or service provider immediately. Removing it from a screenshot or Git history does not invalidate it.

This is a development project. There is no published supported-version window, independent security audit, or response-time guarantee. Automated checks on every commit are described in [CI and previews](docs/ci-and-previews.md). Owners should enable free private reporting and verify the private contact path before wider distribution; see [repository settings](docs/repository-rules.md).
