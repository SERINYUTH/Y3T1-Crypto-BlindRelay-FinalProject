import { tamperCiphertext, tamperPlaintext } from "./attacks.js";

// who is connected right now
const clients = { alice: null, bob: null, inspector: null };
let logCount = 0;
let tamperArmed = false;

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

function register(socket, role) {
  if (!(role in clients)) return; // ignore unknown roles
  clients[role] = socket;
  if (role === "inspector") tamperArmed = false; // fresh page = fresh state
  log("register", `${role} connected`, "");

  // when BOTH alice and bob are here, tell them the session is ready
  if (clients.alice && clients.bob) {
    sendTo("alice", { type: "ready" });
    sendTo("bob", { type: "ready" });
    log("ready", "Alice and Bob are both connected", "");
  }
}

function forwardKey(msg, rawText) {
  log("key-exchange", `${msg.from} -> ${msg.to} (public key)`, rawText);
  sendTo(msg.to, msg);
}

function forwardChat(msg, rawText) {
  // Problem 5 safety check: encrypted messages must never carry plaintext
  if (msg.encrypted === true && msg.plaintext !== undefined) {
    log("BUG", "plaintext found inside an encrypted message!", rawText);
    return; // do not forward
  }

  log("chat-message", `${msg.from} -> ${msg.to}`, rawText);

  // Problem 3 order: read first, damage last
  if (tamperArmed) {
    msg = msg.encrypted ? tamperCiphertext(msg) : tamperPlaintext(msg);
    setTamper(false); // one-shot: only the next message
    log("TAMPER", "relay changed this message in transit", JSON.stringify(msg));
  }

  sendTo(msg.to, msg);
}

export function handleConnection(socket) {
  socket.on("message", (data) => {
    const rawText = data.toString();

    let msg;
    try {
      msg = JSON.parse(rawText);
    } catch {
      return; // not valid JSON, ignore
    }

    if (msg.type === "register") {
      register(socket, msg.role);
    } else if (msg.type === "key-exchange") {
      forwardKey(msg, rawText);
    } else if (msg.type === "chat-message") {
      forwardChat(msg, rawText);
    } else if (msg.type === "control" && clients.inspector === socket) {
      // only the middle pane may use controls
      if (msg.action === "arm-tamper") {
        setTamper(true);
        log("control", "tamper armed: next message will be changed", "");
      }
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
