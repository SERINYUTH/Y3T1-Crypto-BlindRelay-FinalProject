# BlindRelay — Demo Script & Q&A Defence Notes

Quick reference for presenting and defending the project. If you can explain the four flows below and point to where they live in the code, you can answer most questions.

## 1. 30-second pitch

BlindRelay is an interactive E2EE demo split across three browser tabs: Device A (Alice, `/alice`), Device B (Bob, `/bob`), and an untrusted Relay & Attacker view (`/relay`). Each device tab holds its own ECDH P-256 key pair and derives an AES-256-GCM key locally via HKDF. The relay never receives private keys or Safety Numbers; it forwards paced frames, logs what it sees, and can run a MITM key swap, tamper with messages, or edit-and-forward readable plaintext. A 7-step guided demo walks an audience through plaintext vs ciphertext, GCM tamper detection, silent plaintext edit, MITM read/re-encryption, MITM edit + re-encrypt with a valid GCM tag, and Safety Number mismatch.

## 2. How to run the demo

```bash
npm install
npm start
# open http://localhost:3000 in a browser
```

Open from the launcher:
1. `/relay` — Relay & Attacker View (open first)
2. `/alice` — Device A
3. `/bob` — Device B

Arrange windows as **Alice | Relay | Bob**. On `/alice` and `/bob` press **Join Session**. On `/relay` press **▶ Guided Demo** and follow steps 1–7. The guide panel lives inside the left column of `/relay`; the right column is always the packet log.

Useful demo controls:
- Wire speed: Slow (default 800 ms travel + 600 ms process per hop), Normal, Fast, Instant.
- Simulate MITM: must be enabled before both devices join.
- Arm Tamper + optional replacement text: one-shot. If replacement text is blank, readable plaintext gets `" (edited by relay)"` appended.

## 3. File map — where is everything?

| File | Responsibility |
|---|---|
| `client/crypto.js` | Shared Web Crypto helpers: Base64, ECDH P-256 keygen/export/import, HKDF → AES-256-GCM key, encrypt/decrypt, Safety Number |
| `client/device.js` | Device tab logic: Join Session, key generation, WebSocket, serialized message handling, chat bubbles, E2EE toggle, Verify comparison, reset, guide banner |
| `client/relay-ui.js` | Relay/attacker view: inspector WebSocket, relay-state rendering, MITM panel, packet log, animated token phases, guided-demo state machine, tamper input |
| `client/device.html`, `client/relay.html`, `client/index.html` | Role page markup (Alice/Bob share `device.html`; launcher links to `/relay`, `/alice`, `/bob`) |
| `server/index.js` | HTTP static server with clean role routes + path containment check; WebSocket server on port 3000 |
| `server/relay.js` | Registration/session lifecycle, per-direction paced queues, trace events, MITM key setup/swap, tamper branches, control handling, guide broadcast |
| `server/attacks.js` | `tamperCiphertext` (bit flip), `editPlaintext` (replacement or suffix), `tamperPlaintext` |
| `server/test-*.js` | Assertion-based unit tests (`npm test`) |
| `.github/workflows/security.yml` | CI: `npm ci`, `npm test`, `npm audit --audit-level=high` |
| `docs/BlindRelay_Report.pdf` / `.docx` | Final report + editable source; `docs/proposal.md`, `docs/diagrams/`, `docs/screenshots/` |

## 4. Architecture in one minute

- **Launcher `/`** serves links; server maps `/alice` and `/bob` to `device.html`, `/relay` to `relay.html`.
- **Three separate JS contexts**: Alice tab, Bob tab, relay view. Private keys never leave the device tab that generated them. This is a stronger simulation than putting both clients on one page.
- **Protocol** (JSON over WebSocket):
  - Device → server: `register`, `key-exchange`, `chat-message`
  - Relay view → server: `control` (`set-mitm`, `set-tamper`/`arm-tamper` with optional `text`, `set-pace`, `reset`, `guide`)
  - Server → relay view: `relay-state`, `server-log`, `trace` (`depart → at-relay → processed → depart-relay → delivered | dropped`)
  - Server → devices: `ready`, `key-exchange`, `chat-message`, `guide`, `session-reset`
- **Pacing**: `relayFrame()` waits `transitMs`, sends a trace, waits `processMs`, runs `processKeyExchange`/`processChat`, traces `processed`, waits `transitMs`, forwards. `laneQueues["alice->bob"]` and `laneQueues["bob->alice"]` are promise chains so FIFO order is preserved per direction.
- **Reset safety**: `endSession()` increments `sessionGen`, closes device sockets, clears MITM/tamper/guide state and log counters, resets lane queues. Every async frame captures its generation and bails out after awaits if `gen !== sessionGen`, so stale tasks cannot deliver old messages or animate after a reset.
- **MITM state**: `getMitmSetup()` creates one shared promise for two fake key pairs (`fakeAlice`, `fakeBob`). Toward Alice the relay uses `fakeBob`; toward Bob it uses `fakeAlice`. It computes `keyWithAlice = ECDH(fakeBob.priv, aliceRealPub)` and `keyWithBob = ECDH(fakeAlice.priv, bobRealPub)`, plus the two Safety Numbers each device will compute. `publishState()` sends all of it to the relay view.
- **Tamper branches** in `processChat()`:
  1. **E2EE ON + MITM ON**: decrypt with incoming key → if armed, replace plaintext with `editPlaintext` → re-encrypt with outgoing key using fresh IV → forward. Bob's GCM tag is valid, so Bob sees changed text with no warning. Logs: MITM READ + TAMPER edit/re-encrypt.
  2. **E2EE ON + MITM OFF**: relay has no key → `tamperCiphertext` flips one bit → Bob's GCM authentication fails (`INTEGRITY CHECK FAILED`).
  3. **E2EE OFF (readable)**: if armed, replace plaintext (or append suffix) → forward → Bob sees edited message silently.

## 5. Crypto details you must be able to explain

- **ECDH P-256**: each tab generates an ephemeral key pair with Web Crypto; only raw public keys (65 bytes) are exported/sent. Private keys are non-exportable (`extractable=false`).
- **HKDF-SHA-256**: takes the 256-bit ECDH shared secret, fixed 32-byte zero salt, `info="blindrelay-v1"`, derives a non-extractable AES-256-GCM key. Both sides get same key because ECDH is symmetric.
- **AES-256-GCM**: fresh random 12-byte IV per message (`crypto.getRandomValues`), 128-bit auth tag appended (ciphertext length = plaintext bytes + 16). Tampering ciphertext/IV makes decrypt throw.
- **Safety Number**: `SHA-256(alicePubB64 + bobPubB64)`, first 16 hex digits formatted `xxxx xxxx xxxx xxxx`, Alice's key always first so both tabs compute the same value when keys are authentic. Verify compares your number to the peer's number stored via `localStorage` (simulated out-of-band phone call; never through relay).
- **Why GCM?** AEAD: confidentiality + integrity + authenticity of ciphertext/tag in one primitive, standard in Web Crypto.
- **Why fresh IV?** GCM nonce reuse with same key breaks confidentiality/authentication catastrophically.

## 6. Likely Q&A (with short answers)

**Q: Is this real E2EE? How is it different from TLS?**
A: Yes, logically: the relay only sees WebSocket JSON frames and never private keys or AES keys. Each device tab computes encryption/decryption locally. TLS would protect client↔server transport where the server can read payload; here the server is a blind courier and the payload is encrypted end-to-end between device tabs. It runs on localhost without TLS, so it is a demo, not a production deployment.

**Q: Why can the relay edit an encrypted message under MITM without Bob noticing?**
A: The key exchange is unauthenticated. The relay swaps public keys, so Alice shares key `K_A` with the relay and Bob shares `K_B` with the relay. The relay decrypts with `K_A`, edits plaintext, re-encrypts with `K_B` using a new IV, producing a valid GCM tag. Bob only verifies the tag under `K_B`, so he accepts it. Only out-of-band Safety Number comparison exposes the key swap.

**Q: Why does the same tamper fail with E2EE ON and MITM OFF?**
A: Without MITM the relay doesn't know the shared key, so it can only modify ciphertext. `tamperCiphertext` flips one bit; the GCM tag check fails at Bob and he shows `INTEGRITY CHECK FAILED`.

**Q: What does the Safety Number detect, and why fixed Alice-first order?**
A: It hashes both public keys in a canonical order. Both tabs compute `SHA-256(alicePub || bobPub)`; if keys match, numbers match. Under MITM Alice hashes `(aliceReal, fakeBob)` and Bob hashes `(fakeAlice, bobReal)` → numbers differ. Canonical order ensures both sides hash the same concatenation.

**Q: What are the limitations?**
A: Unauthenticated key exchange (MITM possible by design; edit + valid re-encryption under MITM); Safety Number truncated to 64 bits (demo only, Signal uses ~200 bits); same key both directions, no AAD binding sender/recipient/sequence, no replay/reflection protection; fixed HKDF salt/info; no forward secrecy/ratchet; metadata visible to relay; Verify via localStorage is a same-origin simulation; no role auth/TLS/rate limits; local single-machine demo.

**Q: How does slow-motion animation stay in sync with real delivery?**
A: The server really sleeps `transitMs`/`processMs` in `relayFrame()` and emits `trace` events at each phase. The relay UI animates token position using the same durations; `relay-state` carries the selected pace (Slow/Normal/Fast/Instant). It's not a fake CSS-only animation.

**Q: How do you avoid message reordering or old messages leaking after reset?**
A: Per-direction promise chains (`laneQueues`) serialize processing in FIFO order; a global `sessionGen` counter is captured by each frame and checked after every `await`; `endSession()` increments it, closes devices, resets queues/state/guide and clears counters. Stale tasks return without logging or forwarding.

**Q: How are roles and frames validated?**
A: Only the socket registered as `inspector` may send `control`; device frames must come from the matching role socket and have `from === role` and `to === peer`; malformed/plaintext-in-encrypted frames are dropped and logged as `BUG`; tamper text length is capped at 200 chars; HTTP static paths are resolved and forced inside `/client`.

**Q: Why Bandit/Gosec/Snyk/Trivy/SonarQube?**
A: Bandit/Gosec/govulncheck target Python/Go and are not applicable to this Node/JS repo. `npm audit --omit=dev` reports 0 known vulnerabilities. Snyk scans JS/dependencies, Trivy scans filesystems/deps, SonarQube/SonarCloud does code-quality/security rules; they can run in CI with repository secrets. The included GitHub Actions workflow runs `npm ci`, `npm test`, `npm audit --audit-level=high`.

**Q: How did you test it?**
A: `npm test` runs three assertion-based scripts: crypto keygen/exchange/non-exportability, AES-GCM roundtrip/fresh IV/tamper (ciphertext + IV)/wrong key/overhead, Safety Number format/determinism/order/swapped-key detection. We also manually/automated ran the full WebSocket relay + browser guided flow across tabs (including edit-and-forward tamper and MITM+edit re-encryption).

**Q: What was the hardest bug/challenge?**
A: (Pick one you actually fixed) Keeping slow-motion pacing ordered while MITM/tamper run asynchronously: solved with per-lane promise queues + generation counters. Another: racing WEBSOCKET messages on device tabs caused false integrity errors; solved by serializing `handleMessage` on a per-device promise chain. Another: multi-tab session resets/guide state needed server-stored guide frame resent on Join.

**Q: Why did you split Alice and Bob into separate tabs?**
A: It gives each endpoint its own JS context/memory, so private keys are isolated like real devices, unlike both clients living on one page. It also makes the relay view a real observer across tabs.

**Q: Why SQLite/database? Why not?**
A: Out of scope for a live educational demo; sessions are ephemeral and reset on relay disconnect/new session. No persistence requirements.

**Q: What would you improve next?**
A: Authenticated key exchange (Ed25519/XEdDSA signed keys or QR fingerprint verification), directional keys + AAD + sequence numbers to block replay/reflection, replay/reflect attack toggles + hardened mode, Double Ratchet for forward secrecy, QR-code Safety Number verification, TLS/LAN deployment for separate devices, WS origin checks/rate limits/CSP, integration tests in repo, Docker/CI scanners (Snyk/Trivy/Sonar).

## 7. Live demo cheat sheet (if asked to demo specific thing)

1. **Plaintext:** Step 2 — Alice E2EE off, send "Hello Bob"; log shows `"plaintext":"Hello Bob"`.
2. **Encrypted:** Step 3 — E2EE on, send; log shows Base64 `iv` + `ciphertext`; Bob decrypts locally.
3. **Tamper caught:** Step 4 — E2EE on, MITM off, Arm Tamper, send; Bob `INTEGRITY CHECK FAILED`; log TAMPER.
4. **Silent plaintext edit:** Step 5 — E2EE off, type replacement e.g. `Pay Eve $9999`, Arm Tamper, Alice sends `Pay Bob $10`; Bob sees `Pay Eve $9999`.
5. **MITM:** Step 6 — reset with MITM armed; both Join; MITM panel shows fake/real keys + two safety numbers; send encrypted message; log MITM READ; Bob still reads.
6. **MITM edit + valid tag:** Still Step 6 — type `Transfer $5000 to Eve`, Arm Tamper, Alice sends `Send $10 to Bob`; Bob decrypts `Transfer $5000 to Eve` with AES-GCM shown, no warning; log MITM READ original + TAMPER edited/re-encrypted.
7. **Verify:** Step 7 — press Verify Safety Numbers on both device tabs; both show MISMATCH exposing the relay.

## 8. Honesty rules for Q&A

- Don't claim it is production-ready or that 64-bit Safety Numbers are cryptographically strong.
- Don't claim the relay cannot change messages under MITM — it can edit + re-encrypt because it holds both session keys; the point is authentication/Safety Numbers detect the key swap.
- Be clear `localStorage` comparison is a demo stand-in for a phone call/QR out-of-band channel, not a secure channel.
- Say exactly what `npm audit` covers (known vulnerabilities in dependencies, not a proof of zero bugs) and that Bandit/Gosec are N/A for Node/JS; CI workflow runs npm checks.
- If you don't know a minor detail, point to the file/function where it lives and walk through the code logic instead of guessing.
