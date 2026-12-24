# BlindRelay: Project Proposal

## 1. Summary

BlindRelay is a multi-tab web app that makes encryption visible during a live demo.
It shows what an untrusted relay server can see with end-to-end encryption (E2EE)
off and on, how tampering is detected, and how a man-in-the-middle (MITM) key swap
is exposed by Safety Numbers.

It is a 3-week, 2-person learning and demo project, not a production chat app.

## 2. Problem

Encryption is invisible. People hear "end-to-end encrypted" but never see:

1. What a middle server can read when E2EE is off.
2. What it sees when E2EE is on.
3. Why encryption alone does not protect you if the keys were swapped.
4. How data actually moves through an untrusted intermediate.

## 3. What we build

Three browser tabs on one local origin (`http://localhost:3000`), launched from a small launcher page:

- **Launcher (`/`)**: links to the three role tabs with setup tips.
- **Device A — Alice (`/alice`)**: generates keys in its own browser tab, shows its Safety Number,
  encrypts and decrypts locally, controls its own E2EE toggle and Verify action.
- **Device B — Bob (`/bob`)**: same as Alice, on the receiving side, in a separate JS context.
- **Relay & Attacker View (`/relay`)**:
  - live slow-motion data-flow visualizer (packets travel A → Relay → B and B → Relay → A)
  - visible MITM panel (real vs fake public keys, two independent shared keys, diverging Safety Numbers)
  - attack controls (Simulate MITM, Arm Tamper + optional replacement text, wire-speed presets)
  - packet log with raw JSON wire frames and colour-coded events
  - 7-step guided demo in the left column that drives the device tabs and relay controls across tabs while the packet log stays in the right column.

Note: E2EE is client-to-client (Alice tab ↔ Bob tab), with each device tab holding its own
private key. The relay only forwards data and must not be able to read encrypted messages.
This is different from TLS/HTTPS, which protects client-to-server traffic where the server
can read the payload.

## 4. Crypto design

- Key agreement: ECDH on P-256, ephemeral key pairs generated in the browser (Web Crypto API).
- Key derivation: HKDF (SHA-256) to turn the shared secret into an AES key.
- Encryption: AES-256-GCM with a fresh random 12-byte IV per message.
- Integrity: the GCM authentication tag. Any change to the ciphertext makes decryption fail.
- Safety Number: SHA-256 over Alice's public key followed by Bob's public key (fixed order),
  shown as the first 16 hex characters in groups of 4.
  It is never sent through the relay. Verify simulates an out-of-band chat by comparing the
  peer's number over a local side channel (`localStorage` between the tabs).

## 5. Demo features

1. E2EE on/off: plaintext on the wire vs ciphertext + IV, controlled on each device tab.
2. Simulate MITM: the relay swaps public keys during the handshake and keeps a separate session
   with each side. The MITM panel shows real vs fake keys, both shared keys and both Safety Numbers.
3. Edit-and-forward tamper: when armed, the relay intercepts the next readable message,
   replaces the plaintext with the operator's replacement text (or appends " (edited by relay)"
   if blank), then forwards it. With E2EE off, Bob receives the edited plaintext with no warning.
   With E2EE on and MITM active, the relay decrypts, edits the plaintext, re-encrypts it with a
   fresh IV and a valid AES-GCM tag, and forwards it — Bob decrypts successfully and sees no
   integrity warning; only Safety Number verification exposes the attack. With E2EE on and MITM
   off, the relay cannot read or forge the ciphertext, so it falls back to flipping one bit, which
   GCM rejects at the receiver.
4. Slow-motion data flow: server-side paced delivery with trace events (`depart → at-relay →
   processed → depart-relay → delivered`) drives the relay animation; wire speed is selectable
   (Slow / Normal / Fast / Instant).
5. Guided demo: 7 steps with instructions on both relay and device tabs, automatic session reset
   and MITM arming for the MITM step; the guide panel lives inside the left column of the relay
   view so the packet log column remains dedicated to logs.

Relay processing order: receive, then MITM decrypt + optional tamper edit / re-encrypt, then forward. Without MITM, tamper only flips ciphertext bits (GCM rejects).

## 6. Tech stack

- Backend: Node.js 20.11+ with the ws library
- Frontend: plain HTML, CSS and JavaScript (no build step), role-based pages `/`, `/alice`, `/bob`, `/relay`
- Crypto: native Web Crypto API (`crypto.subtle`), one shared `client/crypto.js` used by browser and server
- Run locally at http://localhost:3000 (Web Crypto needs a secure context such as localhost)

## 7. Scope

In scope:
- Multi-tab role UI, Node WebSocket relay, client-side E2EE, Safety Numbers, MITM + tamper attack controls
- Slow-motion relay data-flow visualizer, MITM visibility panel, guided demo mode, session reset
- Assertion-based standalone crypto test scripts (`npm test`)

Out of scope:
- Login or accounts, databases, group chat, file attachments, mobile apps
- Double Ratchet or per-message key ratcheting
- Replay/reflection attack toggles and hardened directional key derivation (future work)
- Cross-device deployment over a network

## 8. Timeline (3 weeks + polish pass)

- Week 1: repo, server skeleton, UI, plaintext relay, crypto.js (ECDH + AES-GCM)
- Week 2: E2EE toggle, tamper attack, Safety Numbers, MITM toggle
- Week 3: multi-tab redesign, slow-motion data-flow visualizer, visible MITM panel, guided demo, docs and report, assertion-based tests

## 9. Known limits (honest list)

- The key exchange is unauthenticated, which is exactly why MITM works — and why the relay can edit a message and re-encrypt it with a valid GCM tag under MITM; only Safety Number verification detects that.
- The relay still sees metadata (who talks, when, message size).
- No replay protection, one key used in both directions, and no AAD binding sender/recipient.
- Verifying Safety Numbers depends on a channel the attacker does not control; the demo simulates it over a local side channel between tabs.
- Slow-motion visual pacing is a demo feature implemented as real forwarding delays.
