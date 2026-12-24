# Build & Code-Signing Guide

This document explains how to build **Mailcow Client** for Windows and Linux, and how to code-sign the resulting binaries.

---

## Prerequisites

| Tool | Version | Notes |
|------|---------|-------|
| Node.js | 22 (≥ 22.12) | `node --version` |
| npm | bundled with Node 22 | `npm --version` |
| Git | any | for cloning / tagging |

Install dependencies once:

```bash
npm ci
```

---

## Build Commands

### Windows (x64) — `.exe` Installer + Portable

Run on a Windows host **or** in a Windows container / GitHub Actions runner:

```bash
npm run dist:win
```

Produces files in `dist/`:
- `Mailcow Client <version>.exe` — standalone portable executable
- `Mailcow Client Setup <version>.exe` — installer: choose the folder, and whether to install for you or for everyone. Its images and welcome page are in `installer/`.

### Linux (x64) — DEB

Run on a Linux host:

```bash
npm run dist:linux
```

Produces `dist/mailcowclient_<version>_amd64.deb` for Debian, Ubuntu and derivatives. Install it with its dependencies:

```bash
sudo apt install ./dist/mailcowclient_<version>_amd64.deb
```

### macOS (Apple Silicon) — DMG

Run on a macOS host:

```bash
npm run dist:mac
```

Produces `dist/Mailcow Client-<version>.dmg`.

---

## Cross-Compilation Notes

electron-builder can cross-compile in many cases, but native Node modules (like `keytar`) need to be re-compiled for the target platform. The recommended approach is to build on the target OS or use the official CI matrix (see `.github/workflows/`).

---

## Code-Signing

### Why sign?

Unsigned builds trigger security warnings on all three platforms:
- **Windows**: SmartScreen shows *"Windows protected your PC"* and an unknown publisher; the `JAWS Developers SNC` name in the file properties is not a signature
- **macOS**: Gatekeeper blocks launch unless bypassed manually
- **Linux**: Signatures are optional but recommended for package repositories

### Windows Code-Signing

1. **Obtain a certificate**
   - Purchase an **OV (Organization Validation)** or **EV (Extended Validation)** code-signing certificate from a Microsoft-trusted CA, e.g. DigiCert, Sectigo, GlobalSign.
   - **Cost**: OV certs typically cost **$200–$500 USD/year**. EV certs are **$300–$700 USD/year** and remove SmartScreen warnings immediately.

2. **Export your certificate** as a `.pfx` (PKCS #12) file and set the environment variables:

   ```bash
   set CSC_LINK=path\to\certificate.pfx
   set CSC_KEY_PASSWORD=your_pfx_password
   ```

3. **Build with signing**:

   ```bash
   npm run dist:win
   ```

   electron-builder detects `CSC_LINK` and automatically signs the executable and installer.

4. **Timestamp server** (recommended — ensures the signature stays valid after cert expiry):

   Add to `electron-builder.json`:

   ```json
   "win": {
       "target": ["portable", "nsis"],
       "certificateFile": "${env.CSC_LINK}",
       "certificatePassword": "${env.CSC_KEY_PASSWORD}",
       "timeStampServer": "http://timestamp.digicert.com"
   }
   ```

### macOS Code-Signing & Notarization

1. Enrol in the **Apple Developer Program** — **$99 USD/year**.
2. Export a *Developer ID Application* certificate from Xcode / Keychain.
3. Set environment variables:

   ```bash
   export CSC_LINK="Developer ID Application: Your Name (TEAMID)"
   export APPLE_ID="your@apple.id"
   export APPLE_APP_SPECIFIC_PASSWORD="xxxx-xxxx-xxxx-xxxx"
   export APPLE_TEAM_ID="YOURTEAMID"
   ```

4. Enable notarization in `electron-builder.json`:

   ```json
   "mac": {
       "target": "dmg",
       "notarize": true
   }
   ```

5. Build:

   ```bash
   npm run dist:mac
   ```

### Linux Code-Signing

The `.deb` is not signed. Provide a detached **GPG** signature with it:

```bash
gpg --detach-sign --armor dist/mailcowclient_<version>_amd64.deb
```

Provide the `.asc` signature alongside the package for users to verify.

---

## Cost Summary

| Platform | Certificate / Programme | Approximate Annual Cost |
|----------|------------------------|------------------------|
| Windows OV | Code-signing CA (DigiCert, Sectigo…) | ~$200–$500 USD |
| Windows EV | Same CAs, hardware token required | ~$300–$700 USD |
| macOS | Apple Developer Program | $99 USD |
| Linux `.deb` | GPG key | **Free** |

> **Note:** Open-source projects may qualify for **free or discounted** code-signing certificates from some CAs (e.g. SignPath Foundation offers free signing for OSS projects).

---

## What is packaged

Only `dist-electron/`, `dist-react/`, `package.json` and production dependencies. `electron-builder.json` is the single configuration: a `build` key in `package.json` would silently replace it, and once caused sources and local `.env` files to be packaged. `tests/packaging-policy.test.ts` guards this. The configuration also switches off Electron's `RunAsNode`, `NODE_OPTIONS` and `--inspect` entry points and makes the app verify and load only its own `app.asar`.

## Builds with GitHub Actions

Run **Actions → Desktop Build → Run workflow** and choose a platform. The version comes from `version` in `package.json` on the selected branch; there is nothing to type. It names the installers, the run's jobs and the download (`mailcowclient-<version>-<platform>`). The workflow uploads unsigned files with `SHA256SUMS.txt` for one day, and pushing a `v*` tag does not start anything.

Platforms build independently. Choosing **all** on the default branch also creates a **draft** pre-release `v<version>` with every installer and one `SHA256SUMS.txt`. If only macOS fails, the draft is created without it and says so; if Windows or Linux fails, there is no draft. A version that already has a release or draft is refused.

To release, a maintainer downloads and tests the draft's files, verifies the checksums, signs them where certificates are available, and publishes the draft by hand.

## Automatic updates

`src/electron/updater.ts` compares the running version with GitHub's latest release at startup and every six hours. Drafts and pre-releases are ignored: the workflow marks its draft as a pre-release, so **untick "Set as a pre-release" when publishing**, or nobody is offered the update.

A newer version is downloaded in the background and checked against the SHA-256 digest GitHub reports for the file. The user then chooses when to install:

| Installed from | What **Install now** does |
|---|---|
| Windows installer | Closes the app and opens the new installer in update mode |
| Linux DEB | Installs with `apt-get` after the system password prompt, then restarts the app |
| macOS DMG | Closes the app and opens the DMG, to drag into Applications |
| Windows portable EXE | Not available; the dialog links to the release page |

The file names must stay the ones electron-builder and the workflow produce now. If a file or its digest is missing, or the download fails, the dialog only links to the release page.

The digest detects a damaged or altered download. It does not prove who built the release: anyone able to publish releases in this repository can update every installation. Only code signing, with the app checking the signature, would close that gap.
