# Personal mailbox settings

Open **Settings** with the intended mailbox selected. The email address **and server** identify the account. Service checks describe the last sign-in, not continuous availability. Use **Open Mailcow portal** or **Open SOGo webmail** for options provided by that server. These links open the current account’s HTTPS host in your browser; the desktop app does not pass your password to the browser.

Signatures, new-mail and sync-error alerts, calendar reminders, preview visibility, reminder lead time and pausing background alerts are account preferences. Select **Save preferences** after changing them. Theme (system, light or dark) and language apply to this installation. OS notification permissions and quiet hours still apply. The desktop client cannot deliver alerts while quit or powered off.

## Filters and automatic replies

1. Select **Load filters**. This connects only to the signed-in mailbox’s host on TCP 4190. It requires verified STARTTLS (TLS 1.2 or newer) and SASL PLAIN inside TLS. Use a mailbox/app password; OAuth-only, implicit TLS and custom Sieve endpoints are not supported.
2. Add and reorder **From**, **To** or **Subject** header-contains rules. The first matching rule keeps the message or files it into an existing folder. Use the exact server folder name. Filing requires `fileinto`; automatic replies require `vacation`. For replies, enter the message and the minimum interval per sender. The server may enforce its own minimum or maximum and suppress replies to lists or automated senders. Replies stay enabled until you turn them off and apply.
3. If another editor (including SOGo) owns the active script, **Export active script** before proceeding. Its rules are **not imported**. Only explicit confirmation allows another script to take its place. An edited app script also counts as external.
4. **Apply to mailbox** runs `CHECKSCRIPT`, stages a separate script, checks the active script again, then activates and verifies the replacement. Previous scripts are never overwritten or deleted. Identical versions reuse their stored script. Each distinct version consumes server script quota. To restore an older version or clear unused scripts, use a ManageSieve client that supports selecting/removing scripts. Never delete your only backup.

ManageSieve has no atomic compare-and-swap. Avoid editing in multiple clients at the same time. If the connection drops during activation, reload before retrying to see what the server actually activated. Missing services, missing capabilities, rejected commands, oversized scripts (256 KiB limit), and certificate/authentication failures are reported; there is no plaintext or administrative fallback.

## Migrating from older releases

Global aliases, ACL mutation and administrator app-password management are no longer part of the client. Never enter an administrator API key. **Forget legacy API key** deletes a previously stored key from this device without reading or displaying it; it does not revoke the server-side credential. Ask your server operator to revoke an obsolete key if necessary.
