# Contributing

Thank you for helping improve this unofficial Mailcow client. Reports about usability, tests, translations and documentation are welcome alongside code changes. Follow the [code of conduct](CODE_OF_CONDUCT.md). Use English for issues, commits, pull requests, code comments and review summaries. For security concerns, use [private reporting guidance](SECURITY.md), not a public issue.

**License decision outstanding:** [LICENSE.md](LICENSE.md) contains only a newline; it specifies no project license or contribution terms. Public visibility and GitHub's fork/PR mechanism do not establish an open-source license. Maintainers must clarify rights before accepting or redistributing contributions. Do not copy third-party code or send material you cannot authorize; ask maintainers about proposed substantial contributions first.

## Set up a checkout

Use Node.js **22** (see `.nvmrc`) and its bundled npm. Use `npm ci` with the checked-in lockfile. Do not use `sudo npm`, disable TLS, or skip lifecycle scripts in a desktop install.

| Host | Before `npm ci` |
| --- | --- |
| Debian/Ubuntu | `sudo apt-get update && sudo apt-get install -y build-essential pkg-config libsecret-1-dev xvfb xauth dbus`. `keytar` links to libsecret; Xvfb provides a display for Electron checks. |
| Windows x64 | Use a supported Python and Visual Studio 2022 Build Tools with **Desktop development with C++** (MSVC and Windows SDK). A matching keytar N-API prebuild may be available; don't rely on it for all architectures. |
| macOS | Install the Xcode Command Line Tools (`xcode-select --install`), Python and Node 22. Use an Apple Silicon host for the configured DMG target. |

```shell
npm ci
npm exec -- electron-builder install-app-deps
npm run dev
```

The rebuild aligns native modules with Electron on the **current OS and architecture**. Never reuse another platform's `node_modules`. If installation fails, read the first build error; check Python/MSVC or libsecret and network access to npm and the Electron/prebuild hosts before reinstalling.

## Where a change belongs

- `src/electron/`: native services, Mailcow protocols, credential vault, notifications and IPC handlers. Keep passwords and tokens out of renderer payloads, logs and PRs.
- `src/electron/preload.cts` and shared types: narrow the API crossing the renderer/main boundary; validate untrusted input at the main-process boundary.
- `src/ui/`: React screens, components, accessibility, translations, and local presentation state. Desktop behavior should not depend on fictional preview fixtures.
- `tests/`: fixture-backed behavior and policy tests; keep real mailboxes, real credentials and production network access out of CI.

Use an authorized Mailcow test deployment only for **separate** manual acceptance. Record which IMAP/SMTP/DAV or optional capabilities the actual instance advertises and which you tested. A successful browser login alone does not demonstrate protocol authentication. Never ask for a global administrator key to diagnose a normal mailbox.

## Checks and review

Every pull request runs the essential [checks](docs/ci-and-previews.md) automatically: lint, types, unit tests and security. Once they pass, a maintainer approves the full tests on Linux, Windows and macOS, so a check that is waiting for approval is normal. Run them first locally:

```shell
npm run verify            # lint, types, unit tests with coverage thresholds
npm run audit:deps
npm run build
npm run transpile:electron
npm exec -- playwright install chromium
npm run test:preview
npm run test:electron
```

**Security rules a change must keep.** Tests and lint rules enforce most of them; ask in review rather than disabling one.

- The renderer has no Node.js access. New native features go through a narrow function in `preload.cts` and a handler registered with `trustedHandle()`, which validates its input.
- Mail, invitations, contacts, file names and server responses are hostile input. HTML is sanitized and shown only in the sandboxed reader frame.
- TLS verification is never optional, and credentials are only sent to the origin the user approved.
- Links leave the app only through `externalUrl()`.

On Linux, use `npm exec -- playwright install --with-deps chromium` and run Electron tests with `dbus-run-session -- xvfb-run -a npm exec -- playwright test --project=electron`. On Windows/macOS, install Chromium as above and use `npm exec -- playwright test --project=electron` after compilation and native dependency rebuild: that project also checks a built page without its native bridge. See [CI and previews](docs/ci-and-previews.md) for what these checks do and do not establish.

1. Discuss broad changes first. Work from current `master` in a fork/feature branch, keeping each change reviewable. Contributor access does not imply write access to this repository.
2. Add focused tests for new behavior and errors. Use synthetic MIME/ICS/vCard examples, `.test` domains and fictitious identities. Test keyboard operation, names/labels, focus, contrast and zoom when changing UI. Update English, Italian and German text together when applicable.
3. Describe the change in English, with commands and **actual** outcomes, compatibility implications, risk, and unverified environments. Include fictional-only screenshots/diffs for UI changes; review visual baseline changes yourself.
4. Request independent human review. CI outages, skipped checks and rate-limited AI reviews are not passing evidence. Do not generate installers for a PR, push a release tag, or publish from a contributor checkout. See the [build guide](docs/build-and-signing.md).
