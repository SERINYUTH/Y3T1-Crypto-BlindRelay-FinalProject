import { tamperCiphertext, tamperPlaintext } from "./attacks.js";
import {
  generateKeyPair,
  exportPublicKey,
  importPublicKey,
  deriveSharedKey,
  encrypt,
  decrypt
} from "../client/crypto.js";

// who is connected right now
const clients = { alice: null, bob: null, inspector: null };
let logCount = 0;
let tamperArmed = false;

// MITM state
let sessionLocked = false; // true once Alice and Bob are connected
let mitmEnabled = false;
let mitmSetup = null;      // the relay's fake keys (created once per session)

// send one object to one role (if that role is connected)
function sendTo(role, obj) {
  const socket = clients[role];
  if (socket && socket.readyState === 1) {
    socket.send(JSON.stringify(obj));
  }
}

// send a log line to the middle pane (the "inspector")
function log(event, summary, rawPayload) {
  logCount++;
  sendTo("inspector", {
    type: "server-log",
    id: logCount,
    timestamp: new Date().toLocaleTimeString(),
    event: event,
    summary: summary,
    rawPayload: rawPayload
  });
}

// arm or disarm the tamper attack, and tell the middle pane
function setTamper(value) {
  tamperArmed = value;
  sendTo("inspector", { type: "tamper-state", armed: value });
}

// ---------- MITM ----------

// The relay makes TWO fake identities:
//   fakeAlice: shown to Bob instead of Alice's real key
//   fakeBob:   shown to Alice instead of Bob's real key
async function createMitmState() {
  const fakeAlice = await generateKeyPair();
  const fakeBob = await generateKeyPair();
  return {
    fakeAlice,
    fakeBob,
    fakeAlicePub: await exportPublicKey(fakeAlice.publicKey),
    fakeBobPub: await exportPublicKey(fakeBob.publicKey),
    keyWithAlice: null, // the secret the relay shares with Alice
    keyWithBob: null    // the secret the relay shares with Bob
  };
}

// both key messages share ONE setup (no race), because we store the promise
function getMitm() {
  if (!mitmSetup) mitmSetup = createMitmState();
  return mitmSetup;
}

// MITM ON + E2EE ON: open the message, read it, seal it again for the receiver
async function readAndReencrypt(msg) {
  const m = await getMitm();
  const fromAlice = msg.from === "alice";
  const inKey = fromAlice ? m.keyWithAlice : m.keyWithBob;
  const outKey = fromAlice ? m.keyWithBob : m.keyWithAlice;

  if (!inKey || !outKey) {
    log("ERROR", "MITM keys are not ready yet", "");
    return null;
  }

  const text = await decrypt(inKey, msg.iv, msg.ciphertext);
  log("MITM", `relay READ ${msg.from}'s message: "${text}"`, "");

  const fresh = await encrypt(outKey, text);
  return {
    type: "chat-message",
    from: msg.from,
    to: msg.to,
    encrypted: true,
    iv: fresh.iv,
    ciphertext: fresh.ciphertext
  };
}

// ---------- normal relay ----------

function register(socket, role) {
  if (!(role in clients)) return; // ignore unknown roles
  clients[role] = socket;

  // a fresh inspector means a fresh demo: reset everything
  if (role === "inspector") {
    tamperArmed = false;
    sessionLocked = false;
    mitmEnabled = false;
    mitmSetup = null;
  }

  log("register", `${role} connected`, "");

  // when BOTH alice and bob are here, tell them the session is ready
  if (clients.alice && clients.bob) {
    sessionLocked = true; // MITM can't be switched any more
    sendTo("alice", { type: "ready" });
    sendTo("bob", { type: "ready" });
    log("ready", "Alice and Bob are both connected", "");
  }
}

async function forwardKey(msg, rawText) {
  log("key-exchange", `${msg.from} -> ${msg.to} (public key)`, rawText);

  // normal case: just pass the key along
  if (!mitmEnabled) {
    sendTo(msg.to, msg);
    return;
  }


  // attack case: keep the real key, send the receiver a fake one
  const m = await getMitm();
  const realPub = await importPublicKey(msg.publicKeyB64);
  let fake;

  if (msg.from === "alice") {
    // Alice will use fakeBob's public key, so the relay pairs fakeBob's private key with Alice's real one
    m.keyWithAlice = await deriveSharedKey(m.fakeBob.privateKey, realPub);
    fake = { ...msg, publicKeyB64: m.fakeAlicePub };
  } else if (msg.from === "bob") {
    // Bob will use fakeAlice's public key, so the relay pairs fakeAlice's private key with Bob's real one
    m.keyWithBob = await deriveSharedKey(m.fakeAlice.privateKey, realPub);
    fake = { ...msg, publicKeyB64: m.fakeBobPub };
  } else {
    return;
  }

  log("MITM", `swapped ${msg.from}'s public key for the relay's own key`, JSON.stringify(fake));
  sendTo(msg.to, fake);
}

async function forwardChat(msg, rawText) {
  // Problem 5 safety check: encrypted messages must never carry plaintext
  if (msg.encrypted === true && msg.plaintext !== undefined) {
    log("BUG", "plaintext found inside an encrypted message!", rawText);
    return; // do not forward
  }

  log("chat-message", `${msg.from} -> ${msg.to}`, rawText);

  // Problem 3 order, step 1: MITM reads and re-encrypts
  if (mitmEnabled && msg.encrypted) {
    msg = await readAndReencrypt(msg);
    if (!msg) return;
  }

  // step 2: tamper damages last
  if (tamperArmed) {
    msg = msg.encrypted ? tamperCiphertext(msg) : tamperPlaintext(msg);
    setTamper(false); // one-shot: only the next message
    log("TAMPER", "relay changed this message in transit", JSON.stringify(msg));
  }

  // step 3: forward
  sendTo(msg.to, msg);
}

function handleControl(msg) {
  if (msg.action === "arm-tamper") {
    setTamper(true);
    log("control", "tamper armed: next message will be changed", "");
  } else if (msg.action === "set-mitm") {
    if (sessionLocked) {
      log("control", "MITM can't be changed after the session started", "");
      return;
    }
    mitmEnabled = msg.value === true;
    if (mitmEnabled) {
      log("control", "MITM ON: relay will swap keys during the handshake", "");
    }
  }
}

export function handleConnection(socket) {
  socket.on("message", async (data) => {
    const rawText = data.toString();

    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch {
      return; // not valid JSON, ignore
    }

    try {
      if (msg.type === "register") {
        register(socket, msg.role);
      } else if (msg.type === "key-exchange") {
        await forwardKey(msg, rawText);
      } else if (msg.type === "chat-message") {
        await forwardChat(msg, rawText);
      } else if (msg.type === "control" && clients.inspector === socket) {
        // only the middle pane may use controls
        handleControl(msg);
      }
    } catch (err) {
      // a crypto error must never crash the whole server
      log("ERROR", err.message, "");
    }
  });

  socket.on("close", () => {
    for (const role in clients) {
      if (clients[role] === socket) {
        clients[role] = null;
        log("disconnect", `${role} left`, "");
      }
    }
  });
}
