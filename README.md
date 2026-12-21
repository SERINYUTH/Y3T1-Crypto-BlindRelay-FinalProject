# BlindRelay

An interactive end-to-end encryption (E2EE) demo with a live man-in-the-middle (MITM) visualizer.

BlindRelay is a 3-pane web app that makes encryption visible. Alice (sender) and Bob (receiver) chat through an untrusted Relay. You can switch encryption on and off, let the relay tamper with messages, and let it swap keys, and watch what the relay sees each time.

## What it shows

1. What an untrusted server sees with E2EE **off** (readable text) and **on** (only ciphertext).
2. How tampering in transit is detected by AES-GCM's integrity check.
3. Why encryption alone is not enough: a MITM key swap works silently, and **Safety Numbers** expose it.

## Features

- 3-pane UI: Alice, Relay (attacker view with live packet log), Bob
- ECDH (P-256) key exchange in the browser, HKDF to derive an AES-256-GCM key
- AES-256-GCM with a fresh random IV per message
- Safety Numbers (SHA-256 fingerprint of both public keys) and a Verify button
- 3 live toggles: E2EE on/off, Tamper (one-shot), Simulate MITM
- Reset button for a fresh session

## Requirements

- Node.js 20 or newer (tested with Node 22)
- A modern browser (Firefox or Chrome)

## Installation

```
git clone https://github.com/SERINYUTH/Y3T1-Crypto-BlindRelay-FinalProject.git
cd Y3T1-Crypto-BlindRelay-FinalProject
npm install
```

## Usage

```
npm start
```

Open **http://localhost:3000** in your browser. (Use `localhost`: the Web Crypto API only works on localhost or HTTPS.)

## Project Report

[BlindRelay Final Report (PDF)](docs/BlindRelay_Report.pdf)

### Demo walkthrough

1. **Plaintext:** leave E2EE unticked, press **Start Session**, send a message as Alice. The relay log shows the message in plain text.
2. **E2EE:** tick **E2EE**, send another message. The relay log shows only `iv` and `ciphertext`; Bob still reads it.
3. **Tamper (caught):** with E2EE on, press **Arm Tamper** and send a message. Bob shows an integrity check failure.
4. **Tamper (silent):** untick E2EE, arm tamper, send a message. Bob gets an edited message and no warning.
5. **MITM:** press **Reset**, tick **Simulate MITM**, press **Start Session**, chat with E2EE on. The chat looks normal, but the relay log shows every message in red.
6. **Verify:** press **Verify Safety Numbers**. The numbers do not match, which exposes the key swap.

### Tests

```
node server/test-crypto.js
node server/test-aes.js
node server/test-safety.js
```

## Project structure

```
blindrelay/
├── package.json
├── docs/
│   ├── proposal.md
│   ├── BlindRelay_Report.pdf   final project report
│   └── diagrams/         report diagrams (SVG/PNG + Mermaid sources)
├── server/
│   ├── index.js          static file server + WebSocket server
│   ├── relay.js          routes messages, MITM logic, packet log
│   ├── attacks.js        tamper helpers
│   └── test-*.js         crypto test scripts
└── client/
    ├── index.html        3-pane layout
    ├── style.css
    ├── crypto.js         ECDH, HKDF, AES-GCM, Safety Number (shared with server)
    └── app.js            UI logic and WebSocket client
```

## Dependencies

- [ws](https://www.npmjs.com/package/ws) (WebSocket server)
- Web Crypto API (built into browsers and Node, no crypto library needed)

## Known limits

This is a demo, not a production chat app.

- The key exchange is unauthenticated, which is exactly why MITM works.
- The relay still sees metadata (who talks, when, message size).
- No replay protection and no per-message key ratcheting.
- Safety Number verification relies on a channel outside the app.

## Team

- Member 1: Nhem Sun Serinyuth
- Member 2: Phon PhornaryDydonal