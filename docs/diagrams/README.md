# Report Diagrams

Diagram sources and rendered outputs (SVG + PNG) for Section II of the report.

| File | Insert after | Suggested caption |
|---|---|---|
| `01-system-architecture` (hand-crafted `.svg` source, rendered to `.png`) | 2.1 Three-Pane System Architecture (after the intro, before the pane list) | **Figure 1.** BlindRelay three-pane system architecture: Alice and Bob run all cryptographic operations locally in the browser, while the untrusted relay only routes WebSocket JSON frames and hosts the attack controls. |
| `02-e2ee-message-flow` (Mermaid `.mmd` source) | 2.2 B Message Transmission (covers 2.2 A + B) | **Figure 2.** Normal encrypted session flow: ECDH P-256 key exchange, HKDF key derivation, Safety Number verification, and AES-256-GCM message transmission with E2EE on versus off. |
| `03-mitm-flow` (Mermaid `.mmd` source) | 2.2 C Active MITM Interception Flow | **Figure 3.** Active MITM flow: the relay substitutes its own public keys toward each client, decrypts and re-encrypts traffic, and causes the Safety Numbers to diverge. |

## Re-rendering

`01-system-architecture.svg` is hand-crafted for exact 3-column layout; render it to PNG with resvg:

```bash
node -e "
const { Resvg } = require('@resvg/resvg-js');
const fs = require('fs');
const svg = fs.readFileSync('docs/diagrams/01-system-architecture.svg','utf8');
fs.writeFileSync('docs/diagrams/01-system-architecture.png', new Resvg(svg, { fitTo: { mode: 'width', value: 3360 } }).render().asPng());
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
