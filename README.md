# BlindRelay

An interactive end-to-end encryption (E2EE) demo with a slow-motion relay data-flow visualizer, a live MITM view, and a guided 7-step walkthrough.

BlindRelay is a multi-tab web app that makes encryption visible. Alice (Device A) and Bob (Device B) each run in their **own browser tab** with their own keys, while a third **Relay / Attacker view** shows every packet crossing the untrusted server as it travels in slow motion. You can switch E2EE on and off, let the relay tamper with messages, let it swap keys, and watch what the relay sees each time.

![Relay MITM view](docs/screenshots/relay-mitm-view.png)

## What it shows

1. What an untrusted server sees with E2EE **off** (readable plaintext) and **on** (only ciphertext).
2. How tampering in transit is detected by AES-GCM's integrity check.
3. Why encryption alone is not enough: a MITM key swap works silently, and **Safety Numbers** expose it.
4. How each data frame physically moves through the relay (depart → at-relay → processed → depart-relay → delivered).

## Features

- **Three separate role tabs** served on one local origin:
  - `/relay` — untrusted Relay & Attacker view (open first): data-flow visualizer, MITM panel, attack controls, packet log, guided demo
  - `/alice` — Device A (sender)
  - `/bob` — Device B (receiver)
  - `/` — launcher page with links and setup tips
- **Independent JS contexts**: each device tab generates and holds its own ECDH P-256 key pair locally; private keys and Safety Numbers never go through the relay.
- **ECDH (P-256) + HKDF (SHA-256)** key exchange in the browser → AES-256-GCM session key.
- **AES-256-GCM** with a fresh random 12-byte IV per message.
- **Safety Numbers** (SHA-256 fingerprint of both public keys) + Verify button. Verification simulates an out-of-band phone call over a local side channel (`localStorage` between the tabs), not the relay.
- **Slow-motion data-flow animation**: the relay really delays forwarding (`Slow` default: 800 ms travel + 600 ms processing per hop; selectable Slow / Normal / Fast / Instant) so the on-screen packet travel matches real delivery. Tokens are colour-coded: plaintext, ciphertext, public key, MITM, tamper.
- **Visible MITM panel**: shows the key sent to each device vs the device's real public key, both independent shared keys, and the diverging Safety Numbers the two devices will compute.
- **Attack controls** on `/relay`:
  - **Simulate MITM** (locked after the session starts).
  - **Arm Tamper + optional replacement text** (one-shot): intercepts the next readable message, edits it, and forwards it. Works on plaintext (E2EE off) and on encrypted messages under MITM (relay decrypts → edits → re-encrypts with a fresh IV and **valid GCM tag**, so the receiver sees the changed text with no warning). Without MITM and with E2EE on, the relay cannot read/forge ciphertext, so it falls back to flipping a bit — GCM rejects it.
  - **Wire speed** selector (Slow / Normal / Fast / Instant).
- **Guided 7-step demo** on `/relay`: lives inside the left column so the right column stays dedicated to the packet log; drives the device tabs with step banners, sets E2EE, arms attacks, resets and enables MITM for the MITM step, and syncs progress.
- **Packet log** with colour-coded events, timestamps, summaries, and raw JSON wire payloads.

## Requirements

- Node.js **20.11 or newer** (uses `import.meta.dirname`; tested with Node 22)
- A modern browser (Firefox, Chrome, Edge, or Brave)

## Installation

```bash
git clone https://github.com/SERINYUTH/Y3T1-Crypto-BlindRelay-FinalProject.git
cd Y3T1-Crypto-BlindRelay-FinalProject
npm install
```

## Usage

```bash
npm start
```

Open **http://localhost:3000** in your browser (use `localhost`: the Web Crypto API only works on `localhost` or HTTPS).

1. From the launcher, open **Relay & Attacker View** (`/relay`) first.
2. Open **Device A — Alice** (`/alice`) and **Device B — Bob** (`/bob`) in their own tabs/windows (arrange them *Alice | Relay | Bob*).
3. On `/relay`, click **▶ Guided Demo** and follow the steps, or use the manual walkthrough below.

### Guided demo (7 steps)

| Step | What happens |
|---|---|
| 1. Setup | Launcher/relay resets the session; open both device tabs and press **Join Session** on each. |
| 2. Plaintext (E2EE OFF) | Guide sets E2EE off; Alice sends a message; relay log shows readable plaintext. |
| 3. E2EE ON | Guide sets E2EE on; Alice sends; relay sees only IV + ciphertext, Bob decrypts. |
| 4. Tamper with E2EE ON | Without MITM the relay cannot read/forge ciphertext; Arm Tamper flips a ciphertext bit and Bob shows ⚠ INTEGRITY CHECK FAILED. |
| 5. Tamper with E2EE OFF | Optionally type replacement text in the tamper field, Arm Tamper; the relay intercepts the plaintext, edits it, forwards it; Bob sees the edited text with no warning. |
| 6. MITM | Guide resets the session with Simulate MITM ON; both devices press Join Session; the relay swaps keys, shows the MITM panel, reads/re-encrypts messages. Optional: type replacement text + Arm Tamper — the relay EDITS the plaintext and re-encrypts it with a valid GCM tag, so Bob accepts the changed message. |
| 7. Verify | Press Verify Safety Numbers on both device tabs; the numbers mismatch and the MITM is exposed. |

### Manual walkthrough

1. **Plaintext:** open `/relay`, `/alice`, `/bob`; press **Join Session** on Alice and Bob; leave E2EE unticked in Alice; send a message. The relay log shows the raw plaintext JSON.
2. **E2EE:** tick **E2EE** on Alice's tab; send another message. The relay log shows only `iv` and `ciphertext`; Bob still reads it.
3. **Tamper (caught):** with E2EE on and MITM off, press **Arm Tamper** on `/relay`, send a message. The relay cannot read the ciphertext, so it flips a bit; Bob shows an integrity check failure.
4. **Tamper (edit & forward, silent):** untick E2EE. Type replacement text in the tamper field (or leave blank to append ` (edited by relay)`), press **Arm Tamper**, send a message. The relay intercepts the readable text, replaces it, forwards it; Bob sees the edited message with no warning.
5. **MITM:** press **New Session** on `/relay`, tick **Simulate MITM** before the devices join, press **Join Session** on both device tabs, chat with E2EE on. The MITM panel shows fake vs real keys, two shared keys, and diverging Safety Numbers; the relay reads and re-encrypts every encrypted message.
6. **MITM + real tamper (silent even with E2EE on):** while MITM is active, type replacement text in the tamper field and press **Arm Tamper**, then send an encrypted message from Alice. The relay decrypts it, edits the plaintext, re-encrypts it with a fresh IV and a valid GCM tag, and forwards it. Bob decrypts it normally with no integrity warning — the message was changed in transit even though it is "encrypted". Only Safety Number verification exposes that the relay is in the middle.
7. **Verify:** press **Verify Safety Numbers** on each device tab. The numbers do not match, exposing the key swap.

### Tests

```bash
npm test
```

or run them individually:

```bash
node server/test-crypto.js
node server/test-aes.js
node server/test-safety.js
```

All scripts are assertion-based (`node:assert/strict`) and exit non-zero if a check fails. They cover ECDH key generation/exchange, key non-exportability, AES-256-GCM encryption/decryption, fresh IVs, ciphertext + IV tamper rejection, wrong-key rejection, ciphertext overhead, and Safety Number behaviour.

### Security checks

`npm audit --omit=dev` currently reports 0 known vulnerabilities. The GitHub Actions workflow in `.github/workflows/security.yml` runs `npm ci`, `npm test`, and `npm audit --audit-level=high` on pushes and pull requests. Bandit/Gosec are Python/Go-specific and not applicable to this Node.js/JavaScript project; Snyk, Trivy and SonarQube/SonarCloud can be added in CI with repository secrets.

## Project structure

```
blindrelay/
├── package.json                    start/test scripts, ws dependency
├── README.md
├── .github/
│   └── workflows/security.yml      CI: npm ci + npm test + npm audit
├── docs/
│   ├── proposal.md                 project proposal and scope
│   ├── BlindRelay_Report.pdf       final project report (updated)
│   ├── BlindRelay_Report.docx      editable report document
│   ├── QA_Prep.md                  demo script and Q&A defence notes
│   ├── diagrams/                   architecture + flow diagrams (SVG/PNG + Mermaid)
│   └── screenshots/                captured UI evidence (launcher, relay, devices)
├── server/
│   ├── index.js                    HTTP static server with clean routes + WebSocket entry
│   ├── relay.js                    paced routing, trace events, session lifecycle, MITM, guided demo
│   ├── attacks.js                  tamper helpers (ciphertext bit flip, plaintext edit)
│   ├── test-crypto.js              ECDH / crypto verification
│   ├── test-aes.js                 AES-256-GCM verification
│   └── test-safety.js              Safety Number verification
└── client/
    ├── index.html                  launcher page (/)
    ├── device.html                 shared Alice/Bob device tab UI (/alice, /bob)
    ├── relay.html                  relay/attacker view (/relay)
    ├── style.css                   dark responsive UI, flow animation, responsive layout
    ├── crypto.js                   ECDH, HKDF, AES-GCM, Safety Number (shared with server)
    ├── device.js                   device tab logic: Join, key exchange, chat, Verify
    ├── relay-ui.js                 relay UI: WebSocket inspector, data-flow animation, MITM view, guided demo
    └── favicon.svg                 site icon
```

## WebSocket protocol additions

The core frames (`register`, `ready`, `key-exchange`, `chat-message`, `control`, `server-log`) are unchanged. The multi-tab visualizer adds:

- `relay-state` (server → relay view): connected devices, session lock, MITM/tamper state (`tamperText`), pace, MITM view data (real/fake keys, derived-key readiness, both Safety Numbers)
- `trace` (server → relay view): `depart`, `at-relay`, `processed`, `depart-relay`, `delivered`, `dropped` events with packet id, kind, label/tone, and pacing durations for the animation
- `relay-reset` (server → relay view): clears log/visual when the session resets
- `session-reset` (server → devices): resets a device tab on relay-initiated reset or peer disconnect
- `guide` (relay view → server → devices): active step, title, role-specific text, and suggested E2EE state
- control actions: `set-mitm`, `set-tamper` / `arm-tamper` (with optional `text` replacement), `set-pace`, `reset`, `guide`

The relay paces forwarding with per-direction queues (`alice->bob`, `bob->alice`) so message order is preserved while packets visibly travel.

## Dependencies

- [ws](https://www.npmjs.com/package/ws) (WebSocket server)
- Web Crypto API (built into browsers and Node, no crypto library needed)

## Known limits

This is a demo, not a production chat app.

- The key exchange is unauthenticated, which is exactly why MITM works — and why, under MITM, the relay can edit a message and re-encrypt it with a valid GCM tag so the receiver sees no integrity warning. Only Safety Number verification exposes it.
- The relay still sees metadata (who talks, when, message size).
- No replay protection and no per-message key ratcheting; one key is shared in both directions and AAD does not bind sender/recipient.
- Safety Number verification relies on a channel outside the app; the demo simulates it with a local `localStorage` comparison between tabs (same browser profile).
- Slow-motion pacing delays are real server-side forwarding delays; use Instant for normal-speed use.

## Report

- [BlindRelay Final Report (PDF)](docs/BlindRelay_Report.pdf)
- [BlindRelay Final Report (DOCX, editable)](docs/BlindRelay_Report.docx)

## Team

- Member 1: Nhem Sun Serinyuth
- Member 2: Phon PhornaryDydonal
