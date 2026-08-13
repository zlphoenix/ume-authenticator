# Local Authenticator Implementation Plan

> For agentic workers: REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox syntax.

**Goal:** Build a local-only Vue + TypeScript authenticator with a Node/TypeScript backend, macOS Keychain-backed encrypted storage, import, naming, current-code lookup, locking, and local encrypted backup/restore.

**Architecture:** A single repository contains a Vite Vue frontend and a Node HTTP backend. The backend serves the built frontend on loopback, owns TOTP secrets and encryption, and exposes authenticated local APIs. Keychain stores only an application-level random data-encryption key.

**Tech Stack:** Vue 3, Vite, TypeScript, Node built-in http/crypto/child_process, Vitest, Playwright smoke tests, macOS security CLI.

---

### Task 1: Initialize the project and security defaults

Files:
- Create package.json, tsconfig.json, vite.config.ts, index.html, .gitignore
- Create src/shared/types.ts, server/main.ts, src/main.ts
- Test tests/smoke/project.test.ts

- [ ] Write a failing contract test that imports package.json and asserts dev/server/build/test scripts.
- [ ] Run npm test -- --run tests/smoke/project.test.ts and verify failure because the manifest is absent.
- [ ] Add a strict TypeScript Vite/Node skeleton with dev, server, build, start, test, and test:e2e scripts; add Vue, Vite, tsx, Vitest, TypeScript, and Node types.
- [ ] Run the contract test and verify PASS.
- [ ] Commit: git add package.json tsconfig.json vite.config.ts index.html .gitignore src server tests && git commit -m "chore: initialize local authenticator project"

### Task 2: Implement OTP URI and Google migration parsing

Files:
- Create server/otp/types.ts, server/otp/parse.ts, server/otp/migration.ts
- Test tests/otp/parse.test.ts and tests/otp/migration.test.ts

- [ ] Write tests for RFC TOTP/HOTP URIs, SHA variants, 6/8 digits, counters, lowercase Base32, malformed secrets, unsupported algorithms, length bounds, and stable IDs.
- [ ] Run npm test -- --run tests/otp and verify failure.
- [ ] Implement parseOtpAuthUri with strict URL decoding, allowlists, bounds, Base32/hex validation, and no execution of input.
- [ ] Implement parseMigrationUri for Google Authenticator otpauth-migration payloads, validating every decoded entry through the same validator and never logging or persisting the source URI.
- [ ] Run npm test -- --run tests/otp and commit with message feat: parse otpauth and migration imports locally.

### Task 3: Implement encrypted storage and Keychain adapter

Files:
- Create server/security/keychain.ts, server/security/crypto-store.ts, server/security/permissions.ts, server/store/file-store.ts
- Test tests/security/crypto-store.test.ts and tests/security/keychain.test.ts

- [ ] Write tests for AES-GCM round trips, unique nonces, tamper rejection, no plaintext secret in envelope, 0700/0600 modes, and Keychain failure without plaintext fallback.
- [ ] Run npm test -- --run tests/security and verify failure.
- [ ] Implement KeychainStore with spawnFile argument arrays calling /usr/bin/security; fixed service/account; no shell interpolation; typed failures.
- [ ] Implement AES-256-GCM versioned JSON envelopes, random 12-byte nonce, atomic temp-file/fsync/rename writes, 0700 directory and 0600 file modes.
- [ ] Run tests and commit with message feat: add keychain-backed encrypted local storage.

### Task 4: Implement TOTP/HOTP service and lock lifecycle

Files:
- Create server/authenticator/service.ts and server/authenticator/session.ts
- Modify src/shared/types.ts
- Test tests/authenticator/service.test.ts and tests/authenticator/session.test.ts

- [ ] Write RFC 6238 SHA1/SHA256/SHA512 vector tests and locked/unlocked/explicit-lock/idle-timeout tests.
- [ ] Run npm test -- --run tests/authenticator and verify failure.
- [ ] Implement importEntries, listEntries, renameEntry, deleteEntry, and getCurrentCodes. DTOs must never contain secret.
- [ ] Implement random session tokens, constant-time comparison, 10-minute idle timeout, explicit lock, and memory cleanup.
- [ ] Run tests and commit with message feat: add local OTP service and lock lifecycle.

### Task 5: Implement loopback HTTP API and local-only controls

Files:
- Create server/http/api.ts, server/http/security.ts, server/http/start.ts
- Test tests/http/api.test.ts and tests/http/security.test.ts

- [ ] Write tests for health without token, rejected non-loopback Host/Origin, missing/expired/wrong tokens, body-size limits, stable errors, and redacted responses/logs.
- [ ] Run npm test -- --run tests/http and verify failure.
- [ ] Implement exact API routes for health, unlock, lock, entries, import, rename, delete, backup export, and backup import using Node http.createServer.
- [ ] Set CSP default-src self, connect-src self, nosniff, no-store, strict same-origin checks, random loopback port, and no external bind.
- [ ] Add redacted logs and SIGINT/SIGTERM cleanup that locks before closing.
- [ ] Run tests and commit with message feat: expose authenticated loopback API.

### Task 6: Build the Vue interface

Files:
- Create src/App.vue, src/styles.css, src/api/client.ts
- Create src/components/UnlockView.vue, EntryList.vue, ImportDialog.vue, BackupDialog.vue
- Modify src/main.ts
- Test tests/ui/app.test.ts

- [ ] Write UI tests for locked view, unlock errors, import confirmation, naming, search, code display, manual lock, backup, restore, and absence of secret/migration URI in DOM.
- [ ] Run npm test -- --run tests/ui/app.test.ts and verify failure.
- [ ] Implement locked-first UI with searchable entries, current code/countdown, explicit import confirmation, naming/delete, lock, and encrypted backup/restore.
- [ ] Use Vue interpolation only; no v-html, clipboard, camera, autofill, service worker, or remote scripts.
- [ ] Run tests and commit with message feat: add locked-first Vue authenticator UI.

### Task 7: Add production build, launcher, and macOS integration checks

Files:
- Create scripts/start-local.ts, scripts/check-security.ts, tests/e2e/local-flow.spec.ts
- Modify package.json, README.md, .gitignore

- [ ] Write an end-to-end test that starts the server, unlocks, imports a known vector, renames/searches, verifies the current code, locks, verifies code denial, exports an encrypted file, and restores it.
- [ ] Run npm run test:e2e and verify failure until wiring is complete.
- [ ] Implement production serving, loopback URL output, and no automatic browser opening.
- [ ] Implement static checks that fail on non-loopback binds, external URLs, remote scripts, v-html, clipboard/camera APIs, secret logs, and missing mode checks.
- [ ] Run npm run build, npm test -- --run, npm run test:e2e, and npm run security:check; require all exit 0.
- [ ] Commit with message feat: deliver local macOS authenticator baseline.

## Self-review

The plan covers storage, Keychain, API, session, import, UI, backup, testing, and security acceptance. It introduces no cloud sync, browser extension permissions, remote scripts, autofill, or plaintext backup. Every sensitive path has tests for lock state, tampering, redacted output, and loopback-only access.
