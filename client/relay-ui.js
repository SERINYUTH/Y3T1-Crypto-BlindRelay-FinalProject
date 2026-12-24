const $ = (id) => document.getElementById(id);
const WS_URL = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`;

const DEFAULT_PACE = { name: "slow", label: "Slow", transitMs: 800, processMs: 600 };

let ws = null;
let relayState = {
  connected: { alice: false, bob: false },
  sessionLocked: false,
  mitmEnabled: false,
  tamperArmed: false,
  pace: DEFAULT_PACE,
  mitm: null
};

// ---------- helpers ----------

function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
}

function shortKey(key) {
  if (!key) return "—";
  return key.length > 26 ? `${key.slice(0, 16)}…${key.slice(-8)}` : key;
}

function makeLinkButton(href, label, cls) {
  const a = document.createElement("a");
  a.href = href;
  a.target = "_blank";
  a.rel = "noopener";
  a.className = cls;
  a.textContent = label;
  return a;
}

// ---------- WebSocket connection ----------

function sendControl(action, extra = {}) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type: "control", action, ...extra }));
  }
}

function sendTamper(value) {
  const text = ($("tamper-text")?.value || "").trim();
  sendControl("set-tamper", { value, text: value ? text : "" });
}

function connect() {
  ws = new WebSocket(WS_URL);
  ws.onopen = () => {
    clearLog();
    clearFlow();
    ws.send(JSON.stringify({ type: "register", role: "inspector" }));
  };
  ws.onmessage = (event) => {
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }
    handleMessage(msg);
  };
  ws.onclose = () => {
    // relay view itself is just a client of the server; retry if server restarts
    if (guide.active) {
      guide.active = false;
      $("guide-panel").hidden = true;
      $("btn-guide").textContent = "▶ Guided Demo";
    }
    setTimeout(connect, 1200);
  };
  ws.onerror = () => { /* onclose handles reconnect */ };
}

function handleMessage(msg) {
  if (msg.type === "relay-state") {
    applyState(msg);
  } else if (msg.type === "server-log") {
    appendLog(msg);
  } else if (msg.type === "trace") {
    handleTrace(msg);
  } else if (msg.type === "relay-reset") {
    clearLog();
    clearFlow();
    if (guide.active) {
      const step = GUIDE_STEPS[guide.index];
      if (step.resetThenMitm) sendControl("set-mitm", { value: true });
      sendGuideFrame();
    }
  }
}

// ---------- relay state rendering ----------

function applyState(state) {
  relayState = state;

  $("badge-alice").classList.toggle("on", !!state.connected.alice);
  $("badge-bob").classList.toggle("on", !!state.connected.bob);

  const mitmToggle = $("toggle-mitm");
  mitmToggle.checked = !!state.mitmEnabled;
  mitmToggle.disabled = !!state.sessionLocked;

  const tamperBtn = $("btn-tamper");
  tamperBtn.textContent = state.tamperArmed ? "Tamper ARMED — next message" : "Arm Tamper";
  tamperBtn.classList.toggle("armed", !!state.tamperArmed);
  $("tamper-text").disabled = !!state.tamperArmed;

  const pace = state.pace || DEFAULT_PACE;
  $("pace-hint").textContent = pace.name === "instant"
    ? "Instant — packets are forwarded with no delay"
    : `${pace.label} · ${pace.transitMs} ms travel + ${pace.processMs} ms processing per hop`;
  for (const btn of document.querySelectorAll("#pace-buttons [data-pace]")) {
    btn.classList.toggle("active", btn.dataset.pace === pace.name);
  }

  renderMitm();

  if (guide.active) renderGuide();
}

function renderMitm() {
  const badge = $("mitm-badge");
  const body = $("mitm-body");

  if (!relayState.mitmEnabled) {
    badge.textContent = "OFF";
    badge.className = "badge off";
    body.innerHTML = `
      <div class="mitm-off-note">
        <span class="note-icon">🛡️</span>
        <div>
          <strong>Blind courier mode.</strong> The relay forwards opaque ciphertext
          and never learns the session key. Turn on <em>Simulate MITM</em> before
          the handshake to attack the key exchange.
        </div>
      </div>`;
    return;
  }

  badge.textContent = "ACTIVE";
  badge.className = "badge on";

  const m = relayState.mitm;
  if (!m || !m.keysReady) {
    body.innerHTML = `
      <div class="mitm-waiting">
        MITM is armed. Waiting for the key handshake — have both devices press
        <strong>Join Session</strong>. The relay will generate its own fake key pairs
        and swap the public keys.
      </div>`;
    return;
  }

  const aliceSafety = m.aliceSafety;
  const bobSafety = m.bobSafety;
  const both = !!(aliceSafety && bobSafety);
  const differ = both && aliceSafety !== bobSafety;

  body.innerHTML = `
    <div class="mitm-grid">
      <div class="mitm-side">
        <h3>Relay ↔ Alice</h3>
        <div class="mitm-row">
          <span>Key sent to Alice (fake Bob key)</span>
          <code class="key-short" title="${escapeHtml(m.fakeBobPub || "")}">${escapeHtml(shortKey(m.fakeBobPub))}</code>
        </div>
        <div class="mitm-row">
          <span>Alice's real public key (seen by relay)</span>
          <code class="key-short" title="${escapeHtml(m.aliceRealPub || "")}">${escapeHtml(shortKey(m.aliceRealPub))}</code>
        </div>
        <span class="mitm-pill ${m.keyWithAliceReady ? "ok" : ""}">
          ${m.keyWithAliceReady ? "Shared key established ✓" : "Waiting for Alice's key…"}
        </span>
        <div class="mitm-row">
          <span>Safety Number Alice computes</span>
          <code class="safety-small">${escapeHtml(aliceSafety || "—")}</code>
        </div>
      </div>

      <div class="mitm-side">
        <h3>Relay ↔ Bob</h3>
        <div class="mitm-row">
          <span>Key sent to Bob (fake Alice key)</span>
          <code class="key-short" title="${escapeHtml(m.fakeAlicePub || "")}">${escapeHtml(shortKey(m.fakeAlicePub))}</code>
        </div>
        <div class="mitm-row">
          <span>Bob's real public key (seen by relay)</span>
          <code class="key-short" title="${escapeHtml(m.bobRealPub || "")}">${escapeHtml(shortKey(m.bobRealPub))}</code>
        </div>
        <span class="mitm-pill ${m.keyWithBobReady ? "ok" : ""}">
          ${m.keyWithBobReady ? "Shared key established ✓" : "Waiting for Bob's key…"}
        </span>
        <div class="mitm-row">
          <span>Safety Number Bob computes</span>
          <code class="safety-small">${escapeHtml(bobSafety || "—")}</code>
        </div>
      </div>
    </div>
    <div class="mitm-verdict ${differ ? "bad" : both ? "ok" : ""}">
      ${differ
        ? "⚠ Safety Numbers diverge — pressing Verify on the device tabs exposes the relay."
        : both
          ? "Safety Numbers match (unexpected under MITM)."
          : "The relay now holds two independent session keys: one with Alice, one with Bob. Waiting for both key exchanges…"}
    </div>`;
}

// ---------- packet log ----------

let logCount = 0;

function appendLog(entry) {
  logCount++;
  $("log-count").textContent = `${logCount} event${logCount === 1 ? "" : "s"}`;

  const box = $("packet-log");
  const item = document.createElement("div");
  const eventName = String(entry.event || "log").toLowerCase();
  item.className = `log-entry ev-${eventName}`;

  const head = document.createElement("div");
  head.className = "log-head";

  const time = document.createElement("span");
  time.className = "log-time";
  time.textContent = entry.timestamp || "";

  const id = document.createElement("span");
  id.className = "log-id";
  id.textContent = `#${entry.id}`;

  const event = document.createElement("span");
  event.className = "log-event";
  event.textContent = entry.event || "";

  head.append(time, id, event);

  const summary = document.createElement("div");
  summary.className = "log-summary";
  summary.textContent = entry.summary || "";

  item.append(head, summary);

  if (entry.rawPayload) {
    const raw = document.createElement("pre");
    raw.className = "log-raw";
    raw.textContent = entry.rawPayload;
    item.append(raw);
  }

  box.append(item);
  box.scrollTop = box.scrollHeight;
}

function clearLog() {
  logCount = 0;
  $("packet-log").innerHTML = "";
  $("log-count").textContent = "0 events";
}

// ---------- animated data flow ----------

const LANES = {
  "alice->bob": { trackId: "track-ab", start: 8, relay: 50, end: 92 },
  "bob->alice": { trackId: "track-ba", start: 92, relay: 50, end: 8 }
};
const NODE_IDS = { alice: "node-alice", bob: "node-bob" };

const tokens = new Map(); // packet id -> { el, laneKey, phase }
let slotCounter = { "alice->bob": 0, "bob->alice": 0 };

function toneFor(trace) {
  if (trace.meta && trace.meta.tone) return trace.meta.tone;
  if (trace.kind === "key-exchange") return "key";
  return trace.meta && trace.meta.encrypted ? "cipher" : "plain";
}

function handleTrace(t) {
  const laneKey = `${t.from}->${t.to}`;
  const lane = LANES[laneKey];
  if (!lane) return;

  if (t.phase === "depart") traceDepart(t, lane, laneKey);
  else if (t.phase === "at-relay") traceAtRelay(t, lane);
  else if (t.phase === "processed") traceProcessed(t);
  else if (t.phase === "depart-relay") traceDepartRelay(t, lane);
  else if (t.phase === "delivered") traceDelivered(t);
  else if (t.phase === "dropped") traceDropped(t);
}

function traceDepart(t, lane, laneKey) {
  const track = $(lane.trackId);
  const el = document.createElement("div");
  el.className = `packet-token tone-${toneFor(t)}`;
  el.textContent = (t.meta && t.meta.label) || "packet";
  el.title = `${t.kind} · ${t.from} → ${t.to}`;

  const offset = ((slotCounter[laneKey]++ % 3) - 1) * 11;
  el.style.top = `calc(50% + ${offset}px)`;
  el.style.left = `${lane.start}%`;
  el.style.transitionDuration = "0ms";
  track.append(el);
  void el.offsetWidth; // force layout so the move animates

  el.style.transitionDuration = `${t.transitMs || 0}ms`;
  el.style.left = `${lane.relay}%`;

  tokens.set(t.id, { el, laneKey, phase: "depart" });
  updateNodeActivity();
}

function traceAtRelay(t, lane) {
  const tok = tokens.get(t.id);
  if (!tok) return;
  tok.phase = "at-relay";
  tok.el.style.left = `${lane.relay}%`;
  tok.el.classList.add("processing");
  updateRelayActivity();
}

function traceProcessed(t) {
  const tok = tokens.get(t.id);
  if (!tok) return;
  tok.phase = "processed";
  tok.el.className = `packet-token tone-${toneFor(t)} processing flash`;
  if (t.meta && t.meta.label) tok.el.textContent = t.meta.label;
  if (t.meta && t.meta.summary) tok.el.title = t.meta.summary;
  updateRelayActivity();
}

function traceDepartRelay(t, lane) {
  const tok = tokens.get(t.id);
  if (!tok) return;
  tok.phase = "depart-relay";
  tok.el.className = `packet-token tone-${toneFor(t)}`;
  if (t.meta && t.meta.label) tok.el.textContent = t.meta.label;
  void tok.el.offsetWidth;
  tok.el.style.transitionDuration = `${t.transitMs || 0}ms`;
  tok.el.style.left = `${lane.end}%`;
  updateRelayActivity();
}

function traceDelivered(t) {
  const tok = tokens.get(t.id);
  if (!tok) return;
  tok.phase = "delivered";
  flashNode(NODE_IDS[t.to]);
  tok.el.style.transitionDuration = "300ms";
  tok.el.classList.add("delivered");
  const el = tok.el;
  tokens.delete(t.id);
  setTimeout(() => el.remove(), 380);
  updateRelayActivity();
}

function traceDropped(t) {
  const tok = tokens.get(t.id);
  if (!tok) return;
  tok.phase = "dropped";
  if (t.meta && t.meta.label) tok.el.textContent = t.meta.label;
  tok.el.classList.remove("processing");
  tok.el.classList.add("dropped");
  tok.el.style.transitionDuration = "450ms";
  const el = tok.el;
  tokens.delete(t.id);
  setTimeout(() => el.remove(), 520);
  updateRelayActivity();
}

function updateRelayActivity() {
  let processing = false;
  for (const tok of tokens.values()) {
    if (tok.phase === "at-relay" || tok.phase === "processed") {
      processing = true;
      break;
    }
  }
  const relayNode = $("node-relay");
  relayNode.classList.toggle("processing", processing);
  relayNode.classList.toggle("active", processing);
  updateNodeActivity();
}

function updateNodeActivity() {
  let active = false;
  for (const tok of tokens.values()) {
    if (tok.phase === "delivered" || tok.phase === "dropped") continue;
    active = true;
    break;
  }
  $("node-alice").classList.toggle("active", active);
  $("node-bob").classList.toggle("active", active);
}

function flashNode(id) {
  const el = $(id);
  if (!el) return;
  el.classList.add("flash");
  setTimeout(() => el.classList.remove("flash"), 450);
}

function clearFlow() {
  for (const tok of tokens.values()) tok.el.remove();
  tokens.clear();
  document.querySelectorAll(".packet-token").forEach((el) => el.remove());
  slotCounter = { "alice->bob": 0, "bob->alice": 0 };
  $("node-relay").classList.remove("active", "processing");
  $("node-alice").classList.remove("active", "flash");
  $("node-bob").classList.remove("active", "flash");
}

// ---------- guided demo ----------

const GUIDE_STEPS = [
  {
    title: "Setup the two device tabs",
    relayText:
      "Open the Alice and Bob device tabs, then press Join Session on each. " +
      "Each tab creates its own key pair and connects to the relay. E2EE starts OFF.",
    hint: "Tip: drag the tabs into separate windows and arrange them Alice | Relay | Bob.",
    textAlice: "Press Join Session to generate your key pair and connect to the relay.",
    textBob: "Press Join Session to generate your key pair and connect to the relay.",
    e2ee: false,
    openLinks: true,
    resetOnEnter: true
  },
  {
    title: "Plaintext — E2EE OFF",
    relayText:
      "E2EE is OFF. On Alice's tab, type a message and press Send. " +
      "Watch the packet travel to the relay: the log shows the readable plaintext.",
    hint: "The relay log prints the raw JSON frame — the message is visible in plain text.",
    textAlice: "E2EE is OFF. Send a plaintext message to Bob and watch the relay read it.",
    textBob: "Wait for Alice's plaintext message — it arrives without encryption.",
    e2ee: false
  },
  {
    title: "E2EE ON — ciphertext only",
    relayText:
      "E2EE is now ON in Alice's tab. Send another message. Alice encrypts it with " +
      "AES-256-GCM; the relay can only see an IV and ciphertext, yet Bob still reads it.",
    hint: "The relay log shows Base64 IV + ciphertext — no readable text.",
    textAlice: "E2EE is ON. Send a message to Bob and watch it travel as ciphertext.",
    textBob: "Alice's message arrives encrypted and is decrypted locally in your tab.",
    e2ee: true
  },
  {
    title: "Tamper with E2EE ON — GCM catches it",
    relayText:
      "Without MITM the relay cannot read or forge Alice's ciphertext. Press Arm Tamper, then " +
      "send an encrypted message from Alice: the relay falls back to flipping one ciphertext bit, " +
      "and Bob's AES-GCM integrity check fails.",
    hint: "Bob's tab shows ⚠ INTEGRITY CHECK FAILED — corrupting ciphertext is detected. (Try editing readable text in the next step, or under MITM.)",
    textAlice: "Arm Tamper in the relay tab (or use the guide button), then send an encrypted message to Bob.",
    textBob: "You should see ⚠ INTEGRITY CHECK FAILED — AES-GCM rejected the tampered message.",
    e2ee: true,
    actions: [{ label: "Arm Tamper now", run: () => sendTamper(true) }]
  },
  {
    title: "Tamper with E2EE OFF — silent edit & forward",
    relayText:
      "E2EE is OFF again, so the relay can read the message. Optionally type replacement text in the " +
      "tamper field, press Arm Tamper, then send a plaintext message from Alice. The relay intercepts " +
      "it, edits the text, and forwards the changed message; Bob sees it with no warning.",
    hint: "Leave the field blank to append \" (edited by relay)\", or type any replacement text (e.g. \"Send the money to Eve\").",
    textAlice: "E2EE is OFF. Optionally set replacement text on the relay, Arm Tamper, then send a plaintext message to Bob.",
    textBob: "Alice's plaintext arrives — notice the relay edited it silently.",
    e2ee: false,
    actions: [{ label: "Arm Tamper now", run: () => sendTamper(true) }]
  },
  {
    title: "MITM — relay swaps the public keys",
    relayText:
      "The session was reset with Simulate MITM ON. Go to both device tabs and press " +
      "Join Session again. During the handshake the relay swaps each public key for its own; " +
      "then send an encrypted message from Alice and watch the relay read and re-encrypt it. " +
      "Optional: type replacement text in the tamper field and press Arm Tamper before sending — " +
      "the relay then EDITS the plaintext and re-encrypts it with a fresh valid GCM tag, so Bob " +
      "accepts the changed message with no warning.",
    hint: "Watch the MITM panel: the relay shares two separate keys. Even with E2EE ON, Edit + Forward works because the relay holds the keys — only Safety Numbers expose it.",
    textAlice: "Press Join Session (MITM is armed on the relay), then send an encrypted message to Bob. Optional: ask the relay operator to arm tamper to edit it.",
    textBob: "Press Join Session. After the handshake, Alice's message arrives via the relay's re-encryption — it may look normal even if the relay edited it.",
    e2ee: true,
    resetThenMitm: true
  },
  {
    title: "Verify Safety Numbers — MITM exposed",
    relayText:
      "Go to both device tabs and press Verify Safety Numbers. Alice's and Bob's numbers " +
      "do not match because the relay swapped their keys. Comparing them over an out-of-band " +
      "channel (like a phone call) exposes the attack.",
    hint: "The relay never sees Safety Numbers — verification happens outside the relay.",
    textAlice: "Press Verify Safety Numbers to compare your number with Bob's (simulated out-of-band call).",
    textBob: "Press Verify Safety Numbers to compare your number with Alice's (simulated out-of-band call).",
    e2ee: true
  }
];

const guide = { active: false, index: 0 };

function sendGuideFrame() {
  if (!guide.active) return;
  const step = GUIDE_STEPS[guide.index];
  sendControl("guide", {
    payload: {
      active: true,
      step: guide.index + 1,
      total: GUIDE_STEPS.length,
      title: step.title,
      textAlice: step.textAlice,
      textBob: step.textBob,
      e2ee: step.e2ee
    }
  });
}

function enterStep(index) {
  const step = GUIDE_STEPS[index];
  guide.index = index;
  if (step.resetOnEnter || step.resetThenMitm) {
    // reset triggers relay-reset; its handler re-sends set-mitm (if needed) and the guide frame
    sendControl("reset", {
      reason: step.resetThenMitm ? "Guided demo — starting MITM" : "Guided demo started"
    });
  } else {
    sendGuideFrame();
  }
  renderGuide();
}

function startGuide() {
  guide.active = true;
  guide.index = 0;
  $("guide-panel").hidden = false;
  $("btn-guide").textContent = "■ Exit Guided Demo";
  enterStep(0);
}

function exitGuide() {
  if (!guide.active) return;
  guide.active = false;
  $("guide-panel").hidden = true;
  $("btn-guide").textContent = "▶ Guided Demo";
  sendControl("guide", { payload: { active: false } });
}

function renderGuide() {
  if (!guide.active) return;
  const step = GUIDE_STEPS[guide.index];

  $("guide-counter").textContent = `Step ${guide.index + 1} of ${GUIDE_STEPS.length}`;

  const dots = $("guide-dots");
  dots.innerHTML = "";
  GUIDE_STEPS.forEach((_, i) => {
    const dot = document.createElement("span");
    dot.className = "guide-dot" + (i === guide.index ? " active" : i < guide.index ? " done" : "");
    dots.append(dot);
  });

  $("guide-title").textContent = step.title;
  $("guide-text").textContent = step.relayText;

  let hint = step.hint || "";
  if (step.openLinks) {
    hint = `${relayState.connected.alice ? "✓ Alice connected" : "○ Alice not connected"} · ` +
           `${relayState.connected.bob ? "✓ Bob connected" : "○ Bob not connected"} — ${hint}`;
  }
  $("guide-hint").textContent = hint;

  const actionsEl = $("guide-actions");
  actionsEl.innerHTML = "";
  if (step.openLinks) {
    actionsEl.append(makeLinkButton("/alice", "Open Alice tab ↗", "btn btn-outline"));
    actionsEl.append(makeLinkButton("/bob", "Open Bob tab ↗", "btn btn-outline"));
  }
  for (const action of step.actions || []) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "btn btn-danger-outline";
    btn.textContent = action.label;
    btn.addEventListener("click", action.run);
    actionsEl.append(btn);
  }

  $("guide-prev").disabled = guide.index === 0;
  $("guide-next").textContent = guide.index === GUIDE_STEPS.length - 1 ? "Finish ✓" : "Next →";
}

// ---------- event wiring ----------

$("toggle-mitm").addEventListener("change", () => {
  sendControl("set-mitm", { value: $("toggle-mitm").checked });
});

$("btn-tamper").addEventListener("click", () => {
  sendTamper(!relayState.tamperArmed);
});

$("tamper-text").addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    if (!relayState.tamperArmed) sendTamper(true);
  }
});

for (const btn of document.querySelectorAll("#pace-buttons [data-pace]")) {
  btn.addEventListener("click", () => sendControl("set-pace", { name: btn.dataset.pace }));
}

$("btn-guide").addEventListener("click", () => {
  if (guide.active) exitGuide();
  else startGuide();
});

$("guide-prev").addEventListener("click", () => {
  if (guide.active && guide.index > 0) enterStep(guide.index - 1);
});

$("guide-next").addEventListener("click", () => {
  if (!guide.active) return;
  if (guide.index < GUIDE_STEPS.length - 1) enterStep(guide.index + 1);
  else exitGuide();
});

$("guide-exit").addEventListener("click", exitGuide);

$("btn-reset").addEventListener("click", () => {
  if (guide.active) {
    guide.active = false;
    $("guide-panel").hidden = true;
    $("btn-guide").textContent = "▶ Guided Demo";
  }
  sendControl("reset", { reason: "Session reset by relay" });
});

// initial placeholder + connect
renderMitm();
connect();
