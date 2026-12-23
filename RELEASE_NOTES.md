# MailcowClient development notes — unreleased

This is an unofficial development project, not a Mailcow release announcement. No installer, signed release, hosted preview or live-server compatibility claim accompanies these notes.

## Changes for developers and maintainers

- Use Node 22, the lockfile, and target-OS native dependencies. The [build guide](docs/build-and-signing.md) lists the actual packaging targets and shows how to verify artifact hashes without bypassing OS protections.
- Local fixture-based tests and a separate fictional preview build provide development feedback. See [CI and previews](docs/ci-and-previews.md) for commands, isolation and external-service limits.
- Added [contribution guidance](CONTRIBUTING.md), [security reporting instructions](SECURITY.md), verified code owners and a [repository activation checklist](docs/repository-rules.md). Files in a checkout do not enable settings, install apps, or satisfy merge rules.

## Before any release

Nothing is published automatically: a manual build of all platforms creates a draft release, which a maintainer publishes by hand. Resolve the missing project license grant, verify dependencies and signing status, test the actual target binaries, exercise a dedicated authorized Mailcow server and an interactive Windows installation, and document real outcomes before inviting end-user use. An unsigned portable EXE is not an NSIS installer; do not dismiss platform warnings on the authority of these notes.
