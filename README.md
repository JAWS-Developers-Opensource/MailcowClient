# Mailcow Client

An unofficial desktop mail, calendar and contacts client for [Mailcow](https://mailcow.email), built with Electron, React and TypeScript. This project is not affiliated with Mailcow or the mailcow-dockerized project. It is under development; do not treat a successful build or browser demo as a production-readiness guarantee.

## ⚠️ Severe Security Issues

I'm **not a security** expert, so I may not know how to properly identify or fix every security vulnerability.

If you find any severe security issues, vulnerabilities, or potential security risks in this project, please let me know.

Any security-related contribution, report, or suggestion is greatly appreciated.

I'm always open to feedback and help to make this project more secure.

## Develop locally

Use Node.js **22** and the [OS prerequisites](CONTRIBUTING.md#set-up-a-checkout), especially libsecret on Linux or the native build tools on Windows.

```shell
npm ci
npm run dev
```

For a fictional browser-only preview, run `npm run build:preview` and `npm exec -- vite preview --mode preview --host 127.0.0.1`. Do not enter real credentials. See [CI and previews](docs/ci-and-previews.md) for the distinction between local tests, native desktop acceptance and optional external hosting.

## Builds and updates

The configured native targets are Windows x64 **installer and portable EXE**, Linux x64 **DEB**, and Apple Silicon **DMG**. See [building and verifying artifacts](docs/build-and-signing.md) for local commands with publication disabled. The manual **Desktop Build** workflow produces unsigned test files; building all platforms also drafts a release, but nothing is published automatically.

The app checks GitHub for the latest **stable** release at startup and every six hours. If it is newer, the app downloads the matching installer, verifies its SHA-256 and offers to install it; the portable EXE only links to the release. See [automatic updates](docs/build-and-signing.md#automatic-updates). A workflow artifact is **not** an update, release, signature or endorsement.

## Project information

- [Contribution guide](CONTRIBUTING.md), [code of conduct](CODE_OF_CONDUCT.md) and [private security reporting](SECURITY.md)
- [Repository rules and owner setup](docs/repository-rules.md)
- [Release notes and verification limits](RELEASE_NOTES.md)

[LICENSE.md](LICENSE.md) currently contains no license text. Public source visibility is not an open-source license grant or evidence of eligibility for third-party OSS plans.
