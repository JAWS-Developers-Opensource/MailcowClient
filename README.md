# Mailcow Client

An unofficial desktop mail, calendar and contacts client for [Mailcow](https://mailcow.email), built with Electron, React and TypeScript. This project is not affiliated with Mailcow or the mailcow-dockerized project. It is under development; do not treat a successful build or browser demo as a production-readiness guarantee.

## Develop locally

Use Node.js **22** and the [OS prerequisites](CONTRIBUTING.md#set-up-a-checkout), especially libsecret on Linux or the native build tools on Windows.

```shell
npm ci
npm exec -- electron-builder install-app-deps
npm run dev
```

For a fictional browser-only preview, run `npm run build:preview` and `npm exec -- vite preview --mode preview --host 127.0.0.1`. Do not enter real credentials. See [CI and previews](docs/ci-and-previews.md) for the distinction between local tests, native desktop acceptance and optional external hosting.

## Builds and updates

The configured native targets are Windows x64 **MSI and portable EXE**, Linux x64 **AppImage**, and Apple Silicon **DMG**. See [building and verifying artifacts](docs/build-and-signing.md) for local commands with publication disabled. **Do not push a `v*` tag or run the legacy release workflow:** it still packages and attempts to publish. The intended manual-only replacement has not been activated.

The desktop update check reads published GitHub Releases. A workflow artifact is **not** an update, release, signature or endorsement.

## Project information

- [Contribution guide](CONTRIBUTING.md) and [private security reporting](SECURITY.md)
- [Repository rules and owner setup](docs/repository-rules.md)
- [Release notes and verification limits](RELEASE_NOTES.md)

[LICENSE.md](LICENSE.md) currently contains no license text. Public source visibility is not an open-source license grant or evidence of eligibility for third-party OSS plans.
