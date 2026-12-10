# BlindRelay: Project Proposal

## 1. Summary

BlindRelay is a 3-pane web app that makes encryption visible during a live demo.
It shows what an untrusted relay server can see with end-to-end encryption (E2EE)
off and on, how tampering is detected, and how a man-in-the-middle (MITM) key swap
is exposed by Safety Numbers.

It is a 3-week, 2-person learning and demo project, not a production chat app.

## 2. Problem

Encryption is invisible. People hear "end-to-end encrypted" but never see:

1. What a middle server can read when E2EE is off.
2. What it sees when E2EE is on.
3. Why encryption alone does not protect you if the keys were swapped.

## 3. What we build

Three panes on one page:

- Alice (left): generates keys in the browser, shows her Safety Number, encrypts and decrypts locally.
- Relay (middle): forwards WebSocket messages, logs every packet it sees, has the attack toggles.
- Bob (right): same as Alice, on the receiving side.

Note: E2EE is client-to-client (Alice and Bob). The relay only forwards data
and must not be able to read encrypted messages. This is different from TLS/HTTPS,
which protects client-to-server traffic where the server can read the payload.

## 4. Crypto design

- Key agreement: ECDH on P-256, ephemeral key pairs generated in the browser (Web Crypto API).
- Key derivation: HKDF (SHA-256) to turn the shared secret into an AES key.
- Encryption: AES-256-GCM with a fresh random 12-byte IV per message.
- Integrity: the GCM authentication tag. Any change to the ciphertext makes decryption fail.
- Safety Number: SHA-256 over Alice's public key followed by Bob's public key (fixed order),
  shown as the first 16 hex characters in groups of 4.
  It is never sent through the relay. Users compare it outside the app.

## 5. Live demo toggles

1. E2EE on/off: plaintext on the wire vs ciphertext + IV.
2. Simulate MITM: the relay swaps public keys during the handshake and keeps
   a separate session with each side. Safety Numbers then mismatch.
3. Tamper ciphertext: the relay flips a byte in transit (one-shot). Bob's decryption fails.

Relay processing order: receive, then MITM decrypt/re-encrypt (if on), then tamper (if armed), then forward.

## 6. Tech stack

- Backend: Node.js 20+ with the ws library
- Frontend: plain HTML, CSS and JavaScript (no build step)
- Crypto: native Web Crypto API (crypto.subtle), one shared crypto.js used by browser and server
- Run locally at http://localhost:3000 (crypto.subtle needs a secure context)

## 7. Scope

In scope:
- 3-pane UI, Node WebSocket relay, client-side E2EE, Safety Numbers, 3 attack toggles, session reset

Out of scope:
- Login or accounts, databases, group chat, file attachments, mobile apps
- Double Ratchet or per-message key ratcheting
- Replay attack toggle (maybe later)
- Multi-device mode via ?role=alice|bob|inspector (maybe later)

## 8. Timeline (3 weeks)

- Week 1: repo, server skeleton, 3-pane UI, plaintext relay, crypto.js (ECDH + AES-GCM)
- Week 2: E2EE toggle, tamper toggle, Safety Numbers, MITM toggle
- Week 3: polish, testing, threat model doc, demo script, presentation

## 9. Known limits (honest list)

- The key exchange is unauthenticated, which is exactly why MITM works.
- The relay still sees metadata (who talks, when, message size).
- Verifying Safety Numbers depends on a channel the attacker does not control.
- This is a demo, not production software.
