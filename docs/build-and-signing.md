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

### Windows (x64) — `.exe` Portable + `.msi` Installer

Run on a Windows host **or** in a Windows container / GitHub Actions runner:

```bash
npm run dist:win
```

Produces files in `dist/`:
- `Mailcow Client <version>.exe` — standalone portable executable
- `Mailcow Client <version>.msi` — Windows Installer package

### Linux (x64) — AppImage

Run on a Linux host:

```bash
npm run dist:linux
```

Produces `dist/Mailcow Client-<version>.AppImage`.

Make it executable and run it directly — no installation required:

```bash
chmod +x "dist/Mailcow Client-<version>.AppImage"
./"dist/Mailcow Client-<version>.AppImage"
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
- **Windows**: SmartScreen shows *"Windows protected your PC"*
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
       "target": ["portable", "msi"],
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

AppImage does not use OS-level signatures. For distribution via package repositories (`.deb`, `.rpm`), sign with **GPG**:

```bash
# Sign an AppImage
gpg --detach-sign --armor "dist/Mailcow Client-<version>.AppImage"
```

Provide the `.asc` signature alongside the AppImage for users to verify.

---

## Cost Summary

| Platform | Certificate / Programme | Approximate Annual Cost |
|----------|------------------------|------------------------|
| Windows OV | Code-signing CA (DigiCert, Sectigo…) | ~$200–$500 USD |
| Windows EV | Same CAs, hardware token required | ~$300–$700 USD |
| macOS | Apple Developer Program | $99 USD |
| Linux AppImage | GPG (free) | **Free** |
| Linux .deb/.rpm repos | Distro-specific GPG key | **Free** |

> **Note:** Open-source projects may qualify for **free or discounted** code-signing certificates from some CAs (e.g. SignPath Foundation offers free signing for OSS projects).

---

## What is packaged

Only `dist-electron/`, `dist-react/`, `package.json` and production dependencies. `electron-builder.json` is the single configuration: a `build` key in `package.json` would silently replace it, and once caused sources and local `.env` files to be packaged. `tests/packaging-policy.test.ts` guards this. The configuration also switches off Electron's `RunAsNode`, `NODE_OPTIONS` and `--inspect` entry points and makes the app verify and load only its own `app.asar`.

## Builds with GitHub Actions

Run **Actions → Desktop Build → Run workflow** and choose a platform. The version comes from `version` in `package.json` on the selected branch; there is nothing to type. It names the installers, the run's jobs and the download (`mailcowclient-<version>-<platform>`). The workflow uploads unsigned files with `SHA256SUMS.txt` for one day. It does not publish, and pushing a `v*` tag does not start anything.

To release, a maintainer downloads and tests the files, verifies the checksums, signs them where certificates are available, and creates the GitHub Release by hand. The in-app update check reads published GitHub Releases.
