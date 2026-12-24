# Report Diagrams

Diagram sources and rendered outputs (SVG + PNG) for Section II of the report.

| File | Insert after | Suggested caption |
|---|---|---|
| `01-system-architecture` (hand-crafted `.svg` source, rendered to `.png`) | 2.1 Multi-Tab System Architecture (after the intro, before the role descriptions) | **Figure 1.** BlindRelay multi-tab system architecture: launcher page opens three isolated browser tabs — `/relay` (relay server + attacker view), `/alice` (Device A) and `/bob` (Device B). Devices hold their own keys; the relay paces delivery, emits trace events for the slow-motion data-flow visual, renders the MITM view, and hosts the guided demo. |
| `02-e2ee-message-flow` (Mermaid `.mmd` source) | 2.2 B Message Transmission (covers 2.2 A + B) | **Figure 2.** Normal encrypted session flow: independent device tabs register and exchange ECDH P-256 public keys through the paced relay, derive AES-256-GCM keys via HKDF, verify Safety Numbers out-of-band, and transmit ciphertext or plaintext (E2EE on vs off). |
| `03-mitm-flow` (Mermaid `.mmd` source) | 2.2 C Active MITM Interception Flow | **Figure 3.** Active MITM flow: the relay substitutes its own public keys toward each device tab, shares two independent session keys, displays real vs fake keys and diverging Safety Numbers in the MITM panel, and decrypts/re-encrypts traffic. |

## Re-rendering

`01-system-architecture.svg` is hand-crafted for exact 3-column layout. It can be rendered to PNG with any SVG renderer, for example resvg:

```bash
node -e "
const { Resvg } = require('@resvg/resvg-js');
const fs = require('fs');
const svg = fs.readFileSync('docs/diagrams/01-system-architecture.svg','utf8');
fs.writeFileSync('docs/diagrams/01-system-architecture.png', new Resvg(svg, { fitTo: { mode: { type: 'width', value: 3360 } } }).render().asPng());
"
```

`02` and `03` are Mermaid sources rendered with Kroki (`https://kroki.io/mermaid/{svg,png}`):

```bash
cd docs/diagrams
for f in 02-*.mmd 03-*.mmd; do
  base="${f%.mmd}"
  curl -s -X POST -H 'Content-Type: text/plain' --data-binary @"$f" "https://kroki.io/mermaid/svg" -o "$base.svg"
  curl -s -X POST -H 'Content-Type: text/plain' --data-binary @"$f" "https://kroki.io/mermaid/png" -o "$base.png"
done
```

Captured UI screenshots used in the report live in `../screenshots/` and `../screenshots/report/`.
