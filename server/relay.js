// who is connected right now
const clients = { alice: null, bob: null, inspector: null };
let logCount = 0;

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

function register(socket, role) {
  if (!(role in clients)) return; // ignore unknown roles
  clients[role] = socket;
  log("register", `${role} connected`, "");

  // when BOTH alice and bob are here, tell them the session is ready
  if (clients.alice && clients.bob) {
    sendTo("alice", { type: "ready" });
    sendTo("bob", { type: "ready" });
    log("ready", "Alice and Bob are both connected", "");
  }
}

function forwardChat(msg, rawText) {
  // Problem 5 safety check: encrypted messages must never carry plaintext
  if (msg.encrypted === true && msg.plaintext !== undefined) {
    log("BUG", "plaintext found inside an encrypted message!", rawText);
    return; // do not forward
  }

  log("chat-message", `${msg.from} -> ${msg.to}`, rawText);
  sendTo(msg.to, msg);
}

function forwardKey(msg, rawText) {
  log("key-exchange", `${msg.from} -> ${msg.to} (public key)`, rawText);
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
