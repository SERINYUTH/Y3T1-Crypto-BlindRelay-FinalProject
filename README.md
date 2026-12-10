# BlindRelay

Interactive end-to-end encryption demo with a live man-in-the-middle visualizer.

A 3-pane web app: Alice (sender), an untrusted Relay (attacker view), and Bob (receiver).
It shows what a relay can see with E2EE off vs on, how tampering is caught,
and how Safety Numbers expose a key-swap attack.

> Status: work in progress. This is a learning/demo project, not a production chat app.

## Requirements

- Node.js 20 or newer (we use 22)
- A modern browser, opened at http://localhost:3000

## Planned features

- [ ] 3-pane UI (Alice / Relay / Bob)
- [ ] WebSocket relay with live packet log
- [ ] E2EE toggle (ECDH P-256 + AES-256-GCM)
- [ ] Tamper toggle (AES-GCM integrity check)
- [ ] MITM toggle + Safety Numbers (SHA-256)

## Project structure

    blindrelay/
    ├── docs/      proposal, threat model, demo script
    ├── server/    Node.js WebSocket relay
    └── client/    browser UI and Web Crypto code

## How to run

Coming soon.

## Team

- Member 1: Nhem Sun Serinyuth
- Member 2: Phon PhornaryDydonal
