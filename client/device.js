import {
  generateKeyPair,
  exportPublicKey,
  importPublicKey,
  deriveSharedKey,
  encrypt,
  decrypt,
  safetyNumber
} from "./crypto.js";

const ROLE = location.pathname.startsWith("/bob") ? "bob" : "alice";
const PEER = ROLE === "alice" ? "bob" : "alice";
const LABEL = ROLE === "alice" ? "Alice" : "Bob";
const PEER_LABEL = ROLE === "alice" ? "Bob" : "Alice";
const DEVICE_TAG = ROLE === "alice" ? "Device A" : "Device B";
const SAFETY_KEYS = { alice: "blindrelay:safety:alice", bob: "blindrelay:safety:bob" };
const WS_URL = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}`;

const $ = (id) => document.getElementById(id);

const state = {
  socket: null,
  joined: false,
  privateKey: null,
  publicKeyB64: null,
  peerPublicKeyB64: null,
  sharedKey: null,
  safetyNumber: null,
  queue: Promise.resolve()
};

// ---------- page labels ----------

document.title = `BlindRelay · ${LABEL} (${DEVICE_TAG})`;
document.body.dataset.role = ROLE;
$("role-chip").textContent = `${DEVICE_TAG} · ${LABEL}`;
$("device-name").textContent = `${LABEL} · ${DEVICE_TAG}`;
$("device-sub").textContent = ROLE === "alice"
  ? "Sender — keys and encryption live in this tab only."
  : "Receiver — keys and decryption live in this tab only.";
$("chat-input").placeholder = `Message as ${LABEL}…`;
$("btn-join").textContent = `Join Session as ${LABEL}`;

// ---------- small UI helpers ----------

function setStatus(text, cls = "") {
  const el = $("conn-status");
  el.textContent = text;
  el.className = `status ${cls}`.trim();
  $("side-status").textContent = text;
}

function setComposerEnabled(enabled) {
  $("chat-input").disabled = !enabled;
  $("btn-send").disabled = !enabled;
  $("toggle-e2ee").disabled = !enabled;
  if (enabled) {
    const empty = $("chat-empty");
    if (empty) empty.innerHTML = "Session ready — send a message.";
    $("chat-input").focus();
  }
}

function updateJoinUi() {
  $("btn-join").hidden = state.joined;
  $("btn-join").disabled = state.joined;
  $("btn-leave").hidden = !state.joined;
  $("join-hint").textContent = state.joined
    ? "Connected. This tab holds its own private key and derived session key."
    : "Generates an ECDH P-256 key pair in this tab. The private key never leaves this page.";
}

function hideGuide() {
  $("guide-banner").hidden = true;
}

function showGuide(msg) {
  if (!msg || msg.active === false) {
    hideGuide();
    return;
  }
  $("guide-banner").hidden = false;
  $("guide-title").textContent = `Step ${msg.step}/${msg.total} · ${msg.title}`;
  $("guide-text").textContent = msg.text || "";
  if (typeof msg.e2ee === "boolean") {
    $("toggle-e2ee").checked = msg.e2ee;
  }
}

function clearSafetyStorage() {
  try {
    localStorage.removeItem(SAFETY_KEYS.alice);
    localStorage.removeItem(SAFETY_KEYS.bob);
  } catch { /* storage unavailable */ }
}

function readSafety(role) {
  try { return localStorage.getItem(SAFETY_KEYS[role]); } catch { return null; }
}

function appendBubble({ side, who, text, meta, failed = false }) {
  const chat = $("chat");
  const empty = chat.querySelector(".empty-chat");
  if (empty) empty.remove();

  const row = document.createElement("div");
  row.className = `msg-row ${side}`;

  const bubble = document.createElement("div");
  bubble.className = "msg-bubble" + (failed ? " failed" : "");

  const textEl = document.createElement("div");
  textEl.className = "msg-text";
  textEl.textContent = text;

  const metaEl = document.createElement("div");
  metaEl.className = "msg-meta";
  metaEl.textContent = (side === "in" && who ? `${who} · ` : "") + meta;

  bubble.append(textEl, metaEl);
  row.append(bubble);
  chat.append(row);
  chat.scrollTop = chat.scrollHeight;
}

// ---------- local state reset / leave ----------

function closeSocket() {
  const socket = state.socket;
  state.socket = null;
  if (!socket) return;
  socket.onopen = null;
  socket.onmessage = null;
  socket.onclose = null;
  socket.onerror = null;
  try { socket.close(); } catch { /* already closed */ }
}

function resetLocal({ reason = "Not connected", clearGuide = false, clearSafety = false } = {}) {
  closeSocket();
  if (clearSafety) clearSafetyStorage();

  state.joined = false;
  state.privateKey = null;
  state.publicKeyB64 = null;
  state.peerPublicKeyB64 = null;
  state.sharedKey = null;
  state.safetyNumber = null;
  state.queue = Promise.resolve();

  $("chat").innerHTML = '<div class="empty-chat" id="chat-empty">Press <strong>Join Session</strong> to generate keys and connect.</div>';
  $("my-pubkey").textContent = "—";
  $("peer-pubkey").textContent = "—";
  $("peer-key-tag").textContent = "";
  $("my-safety").textContent = "— — — —";
  $("my-safety").className = "safety";
  $("verify-result").hidden = true;
  $("verify-result").textContent = "";
  $("verify-result").className = "verify-result";
  $("btn-verify").disabled = true;
  $("key-state").textContent = "—";
  $("key-state").className = "";
  $("peer-name").textContent = "—";

  $("toggle-e2ee").disabled = true;
  setComposerEnabled(false);
  setStatus(reason, "");
  updateJoinUi();
  if (clearGuide) hideGuide();
}

// ---------- WebSocket send ----------

function sendRaw(obj) {
  if (state.socket && state.socket.readyState === WebSocket.OPEN) {
    state.socket.send(JSON.stringify(obj));
  }
}

// ---------- join session ----------

async function joinSession() {
  if (state.joined) return;
  state.joined = true;
  updateJoinUi();
  setStatus("Generating keys…", "warn");

  let pair, pub;
  try {
    pair = await generateKeyPair();
    pub = await exportPublicKey(pair.publicKey);
  } catch (err) {
    console.error(err);
    state.joined = false;
    updateJoinUi();
    setStatus("Key generation failed", "bad");
    return;
  }

  state.privateKey = pair.privateKey;
  state.publicKeyB64 = pub;
  $("my-pubkey").textContent = pub;
  try { localStorage.removeItem(SAFETY_KEYS[ROLE]); } catch { /* ignore */ }

  setStatus("Connecting…", "warn");

  const socket = new WebSocket(WS_URL);
  state.socket = socket;
  state.queue = Promise.resolve();

  socket.onopen = () => {
    socket.send(JSON.stringify({ type: "register", role: ROLE }));
    setStatus("Waiting for peer…", "warn");
  };

  socket.onmessage = (event) => {
    let msg;
    try { msg = JSON.parse(event.data); } catch { return; }
    // serialize handling so key-exchange always finishes before chat-message
    state.queue = state.queue
      .then(() => handleMessage(msg))
      .catch((err) => console.error("message handler error", err));
  };

  socket.onerror = () => {
    if (state.socket === socket) setStatus("Connection error", "bad");
  };

  socket.onclose = () => {
    if (state.socket !== socket) return;
    // unexpected disconnect (server closed without session-reset)
    resetLocal({ reason: "Disconnected", clearGuide: true });
  };
}

// ---------- incoming messages ----------

async function handleMessage(msg) {
  if (msg.type === "ready") {
    setStatus("Exchanging keys…", "warn");
    sendRaw({
      type: "key-exchange",
      from: ROLE,
      to: PEER,
      publicKeyB64: state.publicKeyB64
    });
  } else if (msg.type === "key-exchange") {
    await handleKeyExchange(msg);
  } else if (msg.type === "chat-message") {
    await handleIncoming(msg);
  } else if (msg.type === "guide") {
    showGuide(msg);
  } else if (msg.type === "session-reset") {
    resetLocal({
      reason: msg.reason || "Session reset by relay",
      clearGuide: true,
      clearSafety: true
    });
  }
}

async function handleKeyExchange(msg) {
  if (!msg || typeof msg.publicKeyB64 !== "string") return;

  let theirKey;
  try {
    theirKey = await importPublicKey(msg.publicKeyB64);
  } catch (err) {
    console.error(err);
    setStatus("Invalid peer public key", "bad");
    return;
  }

  state.peerPublicKeyB64 = msg.publicKeyB64;
  state.sharedKey = await deriveSharedKey(state.privateKey, theirKey);

  // Safety Number: Alice's key first, always, so both sides compute the same value
  const alicePub = ROLE === "alice" ? state.publicKeyB64 : msg.publicKeyB64;
  const bobPub = ROLE === "alice" ? msg.publicKeyB64 : state.publicKeyB64;
  state.safetyNumber = await safetyNumber(alicePub, bobPub);

  $("peer-name").textContent = PEER_LABEL;
  $("peer-pubkey").textContent = msg.publicKeyB64;
  $("peer-key-tag").textContent = "(received via relay)";
  $("my-safety").textContent = state.safetyNumber;
  $("my-safety").className = "safety";
  $("verify-result").hidden = true;
  $("verify-result").textContent = "";
  $("verify-result").className = "verify-result";
  $("key-state").textContent = "Established ✓";
  $("key-state").className = "ok-text";
  $("btn-verify").disabled = false;

  try { localStorage.setItem(SAFETY_KEYS[ROLE], state.safetyNumber); } catch { /* ignore */ }

  setStatus("Secure session ready", "ok");
  setComposerEnabled(true);
}

async function handleIncoming(msg) {
  let text, failed = false, meta;

  if (msg.encrypted) {
    try {
      text = await decrypt(state.sharedKey, msg.iv, msg.ciphertext);
      meta = "🔒 AES-256-GCM · decrypted locally";
    } catch {
      text = "⚠ INTEGRITY CHECK FAILED — message was changed in transit";
      failed = true;
      meta = "🔒 AES-256-GCM · authentication failed";
    }
  } else {
    text = msg.plaintext ?? "";
    meta = "📄 plaintext · no encryption";
  }

  appendBubble({
    side: "in",
    who: msg.from === ROLE ? "You" : PEER_LABEL,
    text,
    meta,
    failed
  });
}

// ---------- sending ----------

$("chat-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!state.sharedKey) return;
  const input = $("chat-input");
  const text = input.value.trim();
  if (!text) return;

  const useE2ee = $("toggle-e2ee").checked;
  input.value = "";

  try {
    if (useE2ee) {
      const { iv, ciphertext } = await encrypt(state.sharedKey, text);
      sendRaw({
        type: "chat-message",
        from: ROLE,
        to: PEER,
        encrypted: true,
        iv,
        ciphertext
      });
      appendBubble({ side: "out", who: LABEL, text, meta: "🔒 AES-256-GCM" });
    } else {
      sendRaw({
        type: "chat-message",
        from: ROLE,
        to: PEER,
        encrypted: false,
        plaintext: text
      });
      appendBubble({ side: "out", who: LABEL, text, meta: "📄 plaintext · visible to relay" });
    }
  } catch (err) {
    console.error(err);
    setStatus("Send failed", "bad");
  }
  input.focus();
});

// ---------- safety number verification (simulated out-of-band call) ----------

function verifySafetyNumbers() {
  const resultEl = $("verify-result");
  resultEl.hidden = false;
  $("my-safety").classList.remove("match", "mismatch");
  const peerNumber = readSafety(PEER);

  if (!peerNumber) {
    resultEl.className = "verify-result pending";
    resultEl.textContent = `${PEER_LABEL}'s Safety Number is not available yet — make sure ${PEER_LABEL} joined and finished the key exchange.`;
    return;
  }

  const same = peerNumber === state.safetyNumber;
  $("my-safety").classList.add(same ? "match" : "mismatch");
  resultEl.className = `verify-result ${same ? "match" : "mismatch"}`;
  if (same) {
    resultEl.textContent = `✅ Verified — ${LABEL} and ${PEER_LABEL} see the same Safety Number (${peerNumber}).`;
  } else {
    resultEl.textContent = `❌ MISMATCH — ${PEER_LABEL} shows ${peerNumber}, you show ${state.safetyNumber}. The relay swapped the keys and is sitting in the middle!`;
  }
}

// ---------- events ----------

$("btn-join").addEventListener("click", joinSession);

$("btn-leave").addEventListener("click", () => {
  resetLocal({ reason: "Not connected", clearGuide: true, clearSafety: true });
});

$("btn-verify").addEventListener("click", verifySafetyNumbers);

window.addEventListener("storage", (event) => {
  if (event.key === SAFETY_KEYS[PEER] && state.safetyNumber) {
    // peer's number arrived/changed; nothing to do until the user verifies,
    // but clear a stale previous result
    const res = $("verify-result");
    if (!res.hidden) res.hidden = true;
  }
});

// initial state
resetLocal({ reason: "Not connected" });
