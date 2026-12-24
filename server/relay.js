import { tamperCiphertext, tamperPlaintext, editPlaintext } from "./attacks.js";
import {
  generateKeyPair,
  exportPublicKey,
  importPublicKey,
  deriveSharedKey,
  encrypt,
  decrypt,
  safetyNumber
} from "../client/crypto.js";

// who is connected right now
const clients = { alice: null, bob: null, inspector: null };

// Wire pacing presets. The relay really waits this long before forwarding, so
// the animated data-flow view in /relay stays in sync with the real delivery.
const PACE_PRESETS = {
  slow:    { label: "Slow",    transitMs: 800, processMs: 600 },
  normal:  { label: "Normal",  transitMs: 500, processMs: 350 },
  fast:    { label: "Fast",    transitMs: 250, processMs: 150 },
  instant: { label: "Instant", transitMs: 0,   processMs: 0 }
};

// ---------- session state (reset as one unit) ----------
let logCount = 0;
let packetCount = 0;
let sessionGen = 0;

let sessionLocked = false; // true once Alice and Bob are both connected
let mitmEnabled = false;
let mitmSetup = null;      // resolved relay fake-key state
let mitmPromise = null;    // pending setup promise
let tamperArmed = false;
let tamperText = "";       // optional replacement text for the next readable message
let paceName = "slow";
let currentGuide = null;

let laneQueues = { "alice->bob": Promise.resolve(), "bob->alice": Promise.resolve() };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const nowTime = () => new Date().toLocaleTimeString("en-GB", { hour12: false });
const otherRole = (role) => (role === "alice" ? "bob" : "alice");

function currentPace() {
  return { name: paceName, ...(PACE_PRESETS[paceName] || PACE_PRESETS.slow) };
}

// send one object to one role (if that role is connected)
function sendTo(role, obj) {
  const socket = clients[role];
  if (socket && socket.readyState === 1) {
    socket.send(JSON.stringify(obj));
  }
}

// send a log line to the relay view (the "inspector")
function log(event, summary, rawPayload = "") {
  logCount++;
  sendTo("inspector", {
    type: "server-log",
    id: logCount,
    timestamp: nowTime(),
    event,
    summary,
    rawPayload
  });
}

function sendTrace(packet) {
  sendTo("inspector", { type: "trace", ts: nowTime(), ...packet });
}

// ---------- MITM state ----------

async function createMitmState() {
  const fakeAlice = await generateKeyPair();
  const fakeBob = await generateKeyPair();
  return {
    fakeAlice,
    fakeBob,
    fakeAlicePub: await exportPublicKey(fakeAlice.publicKey),
    fakeBobPub: await exportPublicKey(fakeBob.publicKey),
    aliceRealPub: null,
    bobRealPub: null,
    aliceSafety: null,
    bobSafety: null,
    keyWithAlice: null,
    keyWithBob: null
  };
}

// both key messages share ONE setup (no race), because we store the promise
function getMitmSetup() {
  if (!mitmPromise) {
    const gen = sessionGen;
    mitmPromise = createMitmState().then((state) => {
      if (gen === sessionGen) {
        mitmSetup = state;
        publishState();
      }
      return state;
    });
  }
  return mitmPromise;
}

function mitmView() {
  if (!mitmEnabled) return null;
  if (!mitmSetup) return { enabled: true, keysReady: false };
  return {
    enabled: true,
    keysReady: true,
    keyWithAliceReady: !!mitmSetup.keyWithAlice,
    keyWithBobReady: !!mitmSetup.keyWithBob,
    aliceRealPub: mitmSetup.aliceRealPub,
    bobRealPub: mitmSetup.bobRealPub,
    fakeAlicePub: mitmSetup.fakeAlicePub,
    fakeBobPub: mitmSetup.fakeBobPub,
    aliceSafety: mitmSetup.aliceSafety,
    bobSafety: mitmSetup.bobSafety
  };
}

// ---------- state publishing ----------

function publishState() {
  sendTo("inspector", {
    type: "relay-state",
    connected: { alice: !!clients.alice, bob: !!clients.bob },
    sessionLocked,
    mitmEnabled,
    tamperArmed,
    tamperText: tamperArmed ? tamperText : "",
    pace: currentPace(),
    mitm: mitmView()
  });
}

function closeSocket(socket) {
  if (!socket) return;
  socket._intentionalClose = true;
  try { socket.close(); } catch { /* already closed */ }
}

// Tear down the current session, close the two device sockets and reset all
// session-scoped state. The relay view itself stays connected.
function endSession(reason, { closeDevices = true, silent = false } = {}) {
  sessionGen++;
  if (closeDevices) {
    for (const role of ["alice", "bob"]) {
      const socket = clients[role];
      if (socket) {
        sendTo(role, { type: "session-reset", reason });
        closeSocket(socket);
      }
      clients[role] = null;
    }
  }
  sessionLocked = false;
  mitmEnabled = false;
  mitmSetup = null;
  mitmPromise = null;
  tamperArmed = false;
  tamperText = "";
  currentGuide = null;
  logCount = 0;
  packetCount = 0;
  laneQueues = { "alice->bob": Promise.resolve(), "bob->alice": Promise.resolve() };
  sendTo("inspector", { type: "relay-reset", reason });
  if (!silent) log("session", reason || "Session reset");
  publishState();
}

// ---------- guided demo ----------

function sendGuideTo(socket, role) {
  if (!currentGuide || !socket || socket.readyState !== 1) return;
  socket.send(JSON.stringify({
    type: "guide",
    ...currentGuide,
    text: role === "alice" ? currentGuide.textAlice : currentGuide.textBob
  }));
}

function handleGuide(payload) {
  if (!payload || payload.active !== true) {
    currentGuide = null;
    for (const role of ["alice", "bob"]) sendTo(role, { type: "guide", active: false });
    return;
  }
  currentGuide = {
    step: payload.step,
    total: payload.total,
    title: payload.title || "",
    textAlice: payload.textAlice || "",
    textBob: payload.textBob || "",
    e2ee: typeof payload.e2ee === "boolean" ? payload.e2ee : null
  };
  for (const role of ["alice", "bob"]) sendGuideTo(clients[role], role);
}

// ---------- registration ----------

function register(socket, role) {
  if (!["alice", "bob", "inspector"].includes(role)) return; // ignore unknown roles
  if (socket.role) return; // one role per socket

  if (role === "inspector") {
    // a fresh relay tab means a fresh demo: drop old devices and reset
    const oldInspector = clients.inspector;
    if (oldInspector && oldInspector !== socket) {
      clients.inspector = null;
      closeSocket(oldInspector);
    }
    endSession("Relay view connected", { closeDevices: true, silent: true });
    clients.inspector = socket;
    socket.role = "inspector";
    log("register", "relay view connected", "");
    publishState();
    return;
  }

  // device role
  if (clients[role] && clients[role] !== socket) {
    // duplicate tab for the same role: replace the old one
    closeSocket(clients[role]);
  }
  socket.role = role;
  clients[role] = socket;
  log("register", `${role} connected`, "");

  if (currentGuide) sendGuideTo(socket, role);

  if (clients.alice && clients.bob && !sessionLocked) {
    sessionLocked = true; // MITM can't be switched any more
    sendTo("alice", { type: "ready" });
    sendTo("bob", { type: "ready" });
    log("ready", "Alice and Bob are both connected", "");
  }
  publishState();
}

// ---------- frame processing (normal + attack) ----------

async function processKeyExchange(msg, rawText, gen) {
  log("key-exchange", `${msg.from} -> ${msg.to} (public key)`, rawText);

  // normal case: just pass the key along
  if (!mitmEnabled) {
    return {
      msg,
      action: "forward",
      label: "🔑 public key",
      summary: "Public key forwarded unchanged",
      tone: "key"
    };
  }

  // attack case: keep the real key, send the receiver a fake one
  const m = await getMitmSetup();
  if (gen !== sessionGen) return null;

  const realPub = await importPublicKey(msg.publicKeyB64);
  let fake;

  if (msg.from === "alice") {
    // Alice will use fakeBob's public key, so the relay pairs fakeBob's private key with Alice's real one
    m.aliceRealPub = msg.publicKeyB64;
    m.keyWithAlice = await deriveSharedKey(m.fakeBob.privateKey, realPub);
    m.aliceSafety = await safetyNumber(m.aliceRealPub, m.fakeBobPub);
    fake = { ...msg, publicKeyB64: m.fakeAlicePub };
  } else if (msg.from === "bob") {
    // Bob will use fakeAlice's public key, so the relay pairs fakeAlice's private key with Bob's real one
    m.bobRealPub = msg.publicKeyB64;
    m.keyWithBob = await deriveSharedKey(m.fakeAlice.privateKey, realPub);
    m.bobSafety = await safetyNumber(m.fakeAlicePub, m.bobRealPub);
    fake = { ...msg, publicKeyB64: m.fakeBobPub };
  } else {
    return null;
  }
  if (gen !== sessionGen) return null;

  log("MITM", `swapped ${msg.from}'s public key for the relay's own key`, JSON.stringify(fake));
  publishState();
  return {
    msg: fake,
    action: "mitm",
    label: "🔑 swapped key",
    summary: `Relay replaced ${msg.from}'s public key with its own`,
    tone: "mitm"
  };
}

async function processChat(msg, rawText, gen) {
  // Problem 5 safety check: encrypted messages must never carry plaintext
  if (msg.encrypted === true && msg.plaintext !== undefined) {
    log("BUG", "plaintext found inside an encrypted message!", rawText);
    return { drop: true, action: "bug", label: "✖ dropped", summary: "plaintext leaked inside encrypted frame" };
  }
  if (msg.encrypted === true && (typeof msg.iv !== "string" || typeof msg.ciphertext !== "string")) {
    log("BUG", "encrypted message is missing iv/ciphertext", rawText);
    return { drop: true, action: "bug", label: "✖ dropped", summary: "malformed encrypted frame" };
  }
  if (msg.encrypted !== true && typeof msg.plaintext !== "string") {
    log("BUG", "plaintext message is missing plaintext", rawText);
    return { drop: true, action: "bug", label: "✖ dropped", summary: "malformed plaintext frame" };
  }

  log("chat-message", `${msg.from} -> ${msg.to}`, rawText);

  let action = "forward";
  let tone = msg.encrypted ? "cipher" : "plain";
  let label = msg.encrypted ? "🔒 ciphertext" : "📄 plaintext";
  let summary = msg.encrypted ? "Relay sees only ciphertext" : "Relay reads plaintext";
  let edited = false;

  if (msg.encrypted && mitmEnabled) {
    // MITM gives the relay the session keys: read the plaintext, optionally
    // EDIT it like a real man-in-the-middle, then re-encrypt with a fresh
    // IV and valid GCM tag for the receiver.
    const m = await getMitmSetup();
    if (gen !== sessionGen) return null;

    const fromAlice = msg.from === "alice";
    const inKey = fromAlice ? m.keyWithAlice : m.keyWithBob;
    const outKey = fromAlice ? m.keyWithBob : m.keyWithAlice;
    if (!inKey || !outKey) {
      log("ERROR", "MITM keys are not ready yet", "");
      return { drop: true, action: "mitm-error", label: "✖ dropped", summary: "MITM keys are not ready yet" };
    }

    let text;
    try {
      text = await decrypt(inKey, msg.iv, msg.ciphertext);
    } catch {
      log("ERROR", `MITM could not decrypt ${msg.from}'s message`, "");
      return { drop: true, action: "mitm-error", label: "✖ dropped", summary: "MITM could not decrypt message" };
    }
    if (gen !== sessionGen) return null;

    log("MITM", `relay READ ${msg.from}'s message: "${text}"`, "");

    const originalText = text;
    const replacement = tamperArmed ? editPlaintext(text, tamperText) : null;
    if (tamperArmed) {
      text = replacement;
      edited = true;
      tamperArmed = false; // one-shot: only the next message
      tamperText = "";
    }

    const fresh = await encrypt(outKey, text);
    if (gen !== sessionGen) return null;
    msg = {
      type: "chat-message",
      from: msg.from,
      to: msg.to,
      encrypted: true,
      iv: fresh.iv,
      ciphertext: fresh.ciphertext
    };

    if (edited) {
      log("TAMPER", `relay edited plaintext: "${originalText}" -> "${replacement}" (then re-encrypted with a fresh valid tag)`, JSON.stringify(msg));
      action = "mitm+tamper";
      tone = "tamper";
      label = "⚠ edited + re-encrypted";
      summary = "Relay read, EDITED and re-encrypted the message";
      publishState();
    } else {
      action = "mitm";
      tone = "mitm";
      label = "🔒 re-encrypted";
      summary = "Relay read the message and re-encrypted it for the receiver";
    }
  } else if (msg.encrypted && tamperArmed) {
    // E2EE ON without MITM: the relay does not have the key, so the most it
    // can do is corrupt the ciphertext. AES-GCM will reject it at the receiver.
    msg = tamperCiphertext(msg);
    tamperArmed = false;
    tamperText = "";
    log("TAMPER", "relay cannot read ciphertext without MITM — flipped one ciphertext bit instead", JSON.stringify(msg));
    action = "tamper";
    tone = "tamper";
    label = "⚠ tampered ciphertext";
    summary = "Relay flipped one ciphertext bit (GCM will reject)";
    publishState();
  } else if (!msg.encrypted && tamperArmed) {
    // E2EE OFF: the plaintext is readable, so replace/edit it and forward.
    const originalText = msg.plaintext;
    const editedText = editPlaintext(originalText, tamperText);
    msg = tamperPlaintext(msg, tamperText);
    tamperArmed = false;
    tamperText = "";
    log("TAMPER", `relay edited plaintext: "${originalText}" -> "${editedText}"`, JSON.stringify(msg));
    action = "tamper";
    tone = "tamper";
    label = "⚠ edited plaintext";
    summary = "Relay edited the readable plaintext and forwarded it";
    publishState();
  }

  return { msg, action, label, summary, tone };
}

// ---------- paced delivery pipeline ----------

async function relayFrame(msg, rawText, gen) {
  const id = ++packetCount;
  const kind = msg.type;
  const base = { id, kind, from: msg.from, to: msg.to };
  const pace = currentPace(); // fixed for this frame so the animation stays in sync

  const departMeta = kind === "key-exchange"
    ? { label: "🔑 public key" }
    : { label: msg.encrypted ? "🔒 ciphertext" : "📄 plaintext", encrypted: msg.encrypted === true };

  sendTrace({ ...base, phase: "depart", meta: departMeta, transitMs: pace.transitMs, processMs: pace.processMs });
  await sleep(pace.transitMs);
  if (gen !== sessionGen) return;

  sendTrace({ ...base, phase: "at-relay", meta: {} });
  await sleep(pace.processMs);
  if (gen !== sessionGen) return;

  let result;
  try {
    result = kind === "key-exchange"
      ? await processKeyExchange(msg, rawText, gen)
      : await processChat(msg, rawText, gen);
  } catch (err) {
    // a crypto error must never crash the whole server
    log("ERROR", err.message, "");
    result = { drop: true, action: "error", label: "✖ error", summary: err.message };
  }

  if (gen !== sessionGen) return;

  if (!result || result.drop) {
    sendTrace({
      ...base,
      phase: "dropped",
      meta: {
        action: result?.action || "drop",
        label: result?.label || "✖ dropped",
        summary: result?.summary || ""
      }
    });
    return;
  }

  sendTrace({
    ...base,
    phase: "processed",
    meta: { action: result.action, label: result.label, summary: result.summary, tone: result.tone }
  });
  sendTrace({
    ...base,
    phase: "depart-relay",
    meta: { label: result.label, tone: result.tone },
    transitMs: pace.transitMs
  });

  await sleep(pace.transitMs);
  if (gen !== sessionGen) return;

  sendTo(msg.to, result.msg);
  sendTrace({ ...base, phase: "delivered", meta: { label: result.label, tone: result.tone } });
}

function enqueueFrame(msg, rawText) {
  const lane = `${msg.from}->${msg.to}`;
  const gen = sessionGen;
  const task = async () => {
    if (gen !== sessionGen) return;
    await relayFrame(msg, rawText, gen);
  };
  laneQueues[lane] = laneQueues[lane].then(task).catch((err) => {
    if (gen === sessionGen) log("ERROR", err.message, "");
  });
  return laneQueues[lane];
}

// ---------- controls ----------

function handleControl(msg) {
  if (msg.action === "arm-tamper" || msg.action === "set-tamper") {
    const value = msg.action === "arm-tamper" ? true : msg.value === true;
    tamperArmed = value;
    tamperText = value && typeof msg.text === "string" ? msg.text.slice(0, 200) : "";
    const armedMsg = tamperText
      ? `tamper armed: next message will be edited to "${tamperText}"`
      : "tamper armed: next readable message will be edited (default suffix)";
    log("control", tamperArmed ? armedMsg : "tamper disarmed", "");
    publishState();
  } else if (msg.action === "set-mitm") {
    if (sessionLocked) {
      log("control", "MITM can't be changed after the session started", "");
      publishState();
      return;
    }
    mitmEnabled = msg.value === true;
    if (!mitmEnabled) {
      mitmSetup = null;
      mitmPromise = null;
    }
    log("control", mitmEnabled ? "MITM ON: relay will swap keys during the handshake" : "MITM OFF", "");
    publishState();
  } else if (msg.action === "set-pace") {
    if (PACE_PRESETS[msg.name]) {
      paceName = msg.name;
      log("control", `wire speed set to ${PACE_PRESETS[msg.name].label}`, "");
      publishState();
    }
  } else if (msg.action === "reset") {
    endSession(msg.reason || "Session reset by relay", { closeDevices: true });
  } else if (msg.action === "guide") {
    handleGuide(msg.payload);
  }
}

// ---------- connection entry point ----------

export function handleConnection(socket) {
  socket.role = null;
  socket._intentionalClose = false;

  socket.on("message", (data) => {
    const rawText = data.toString();

    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch {
      return; // not valid JSON, ignore
    }
    if (!msg || typeof msg !== "object") return;

    try {
      if (msg.type === "register") {
        register(socket, msg.role);
      } else if (msg.type === "key-exchange" || msg.type === "chat-message") {
        // only the matching device socket may send frames for its role
        if (!socket.role || !["alice", "bob"].includes(socket.role)) return;
        if (msg.from !== socket.role || msg.to !== otherRole(socket.role)) {
          log("BUG", `frame has wrong from/to (${msg.from} -> ${msg.to}) for ${socket.role}`, rawText);
          return;
        }
        enqueueFrame(msg, rawText);
      } else if (msg.type === "control" && clients.inspector === socket) {
        // only the relay view may use controls
        handleControl(msg);
      }
    } catch (err) {
      log("ERROR", err.message, "");
    }
  });

  socket.on("close", () => {
    if (socket._intentionalClose) return;
    const role = socket.role;
    if (!role) return;
    if (clients[role] === socket) clients[role] = null;
    socket.role = null;

    if (role === "inspector") {
      // relay view closed: drop the devices too, start clean on next visit
      endSession("Relay view disconnected", { closeDevices: true, silent: true });
      return;
    }

    // a device left or refreshed
    const peer = clients[otherRole(role)];
    if (sessionLocked || peer) {
      endSession(`${role} disconnected — session reset`, { closeDevices: true });
    } else {
      log("disconnect", `${role} disconnected`, "");
      publishState();
    }
  });
}
