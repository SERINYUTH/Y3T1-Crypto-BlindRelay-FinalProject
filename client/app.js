import {
  generateKeyPair,
  exportPublicKey,
  importPublicKey,
  deriveSharedKey,
  encrypt,
  decrypt,
  safetyNumber
} from "./crypto.js";


// Problem 2: tell us clearly if Web Crypto is missing
if (!window.crypto || !window.crypto.subtle) {
  alert("Web Crypto not available. Open this page at http://localhost:3000");
}

// Problem 7: one separate object per person
const alice = {
  name: "alice", other: "bob", socket: null,
  privateKey: null, publicKeyB64: null, sharedKey: null
};
const bob = {
  name: "bob", other: "alice", socket: null,
  privateKey: null, publicKeyB64: null, sharedKey: null
};
const inspector = { name: "inspector", socket: null };

const $ = (id) => document.getElementById(id);

const wsProto = location.protocol === "https:" ? "wss" : "ws";
const wsUrl = `${wsProto}://${location.host}`;

// ---------- Problem 5: two separate message builders ----------
// The encrypted one does not even take the text as input, so it can't leak it.

function makePlainMessage(from, to, text) {
  return { type: "chat-message", from, to, encrypted: false, plaintext: text };
}

function makeEncryptedMessage(from, to, iv, ciphertext) {
  return { type: "chat-message", from, to, encrypted: true, iv, ciphertext };
}

// ---------- small UI helpers ----------

function addChat(boxId, who, text) {
  const line = document.createElement("div");
  line.textContent = `${who}: ${text}`;
  $(boxId).appendChild(line);
  $(boxId).scrollTop = $(boxId).scrollHeight;
}

// attack events show in red so the audience can spot them
const ALERT_EVENTS = ["MITM", "TAMPER", "BUG", "ERROR"];

function addLog(entry) {
  const line = document.createElement("div");
  line.textContent = `[${entry.timestamp}] #${entry.id} ${entry.event}: ${entry.summary}`;
  if (ALERT_EVENTS.includes(entry.event)) {
    line.style.color = "#ef4444";
  }
  $("packet-log").appendChild(line);

  if (entry.rawPayload) {
    const raw = document.createElement("div");
    raw.textContent = entry.rawPayload;
    raw.style.color = "#8b98a5";
    raw.style.marginBottom = "8px";
    $("packet-log").appendChild(raw);
  }
  $("packet-log").scrollTop = $("packet-log").scrollHeight;
}


function setStatus(id, text, cssClass) {
  const el = $(id);
  el.textContent = text;
  el.className = "status " + (cssClass || "");
}

function enableChat(person) {
  $(`${person.name}-input`).disabled = false;
  $(`${person.name}-send`).disabled = false;
  setStatus(`${person.name}-status`, "Session ready", "ok");
}

// ---------- keys ----------

// make this person's own key pair and show their public key
async function generateKeys(person) {
  const pair = await generateKeyPair();
  person.privateKey = pair.privateKey;
  person.publicKeyB64 = await exportPublicKey(pair.publicKey);
  $(`${person.name}-pubkey`).textContent = person.publicKeyB64;
}

function sendPublicKey(person) {
  person.socket.send(JSON.stringify({
    type: "key-exchange",
    from: person.name,
    to: person.other,
    publicKeyB64: person.publicKeyB64
  }));
}

// ---------- receiving messages ----------

async function showIncomingChat(person, msg) {
  let text;
  if (msg.encrypted) {
    try {
      text = "🔒 " + await decrypt(person.sharedKey, msg.iv, msg.ciphertext);
    } catch {
      text = "⚠ INTEGRITY CHECK FAILED (message was changed)";
    }
  } else {
    text = msg.plaintext;
  }
  addChat(`${person.name}-chat`, msg.from, text);
}

// Verify button turns on once both people have a Safety Number
function enableVerifyIfReady() {
  if (alice.safetyNumber && bob.safetyNumber) {
    $("btn-verify").disabled = false;
  }
}

async function handleMessage(person, msg) {
  if (msg.type === "ready") {
    setStatus(`${person.name}-status`, "Exchanging keys", "warn");
    sendPublicKey(person);
  } else if (msg.type === "key-exchange") {
    const theirPublicKey = await importPublicKey(msg.publicKeyB64);
    person.sharedKey = await deriveSharedKey(person.privateKey, theirPublicKey);

    // Safety Number: Alice's key first, always (Problem 1)
    const alicePub = person.name === "alice" ? person.publicKeyB64 : msg.publicKeyB64;
    const bobPub = person.name === "alice" ? msg.publicKeyB64 : person.publicKeyB64;
    person.safetyNumber = await safetyNumber(alicePub, bobPub);
    $(`${person.name}-safety`).textContent = person.safetyNumber;

    enableChat(person);
    enableVerifyIfReady();
  } else if (msg.type === "chat-message") {
    await showIncomingChat(person, msg);
  } else if (msg.type === "tamper-state") {
    $("btn-tamper").textContent = msg.armed ? "Tamper ARMED" : "Arm Tamper";
  } else if (msg.type === "server-log") {
    addLog(msg);
  }
}



// ---------- connecting ----------

function connectPerson(person) {
  return new Promise((resolve) => {
    person.socket = new WebSocket(wsUrl);

    person.socket.onopen = () => {
      person.socket.send(JSON.stringify({ type: "register", role: person.name }));
      resolve();
    };

    person.socket.onmessage = (event) => {
      handleMessage(person, JSON.parse(event.data));
    };
  });
}

// ---------- sending messages ----------

function setupChat(person) {
  $(`${person.name}-form`).addEventListener("submit", async (event) => {
    event.preventDefault();
    const input = $(`${person.name}-input`);
    const text = input.value.trim();
    if (!text) return;

    const useE2ee = $("toggle-e2ee").checked;
    let msg;

    if (useE2ee) {
      const { iv, ciphertext } = await encrypt(person.sharedKey, text);
      msg = makeEncryptedMessage(person.name, person.other, iv, ciphertext);
    } else {
      msg = makePlainMessage(person.name, person.other, text);
    }

    person.socket.send(JSON.stringify(msg));
    addChat(`${person.name}-chat`, "You", (useE2ee ? "🔒 " : "") + text);
    input.value = "";
  });
}

// ---------- buttons ----------

$("btn-start").addEventListener("click", async () => {
  const mitmOn = $("toggle-mitm").checked;

  $("btn-start").disabled = true;
  $("toggle-mitm").disabled = true; // MITM can't change once the session starts
  setStatus("relay-status", mitmOn ? "MITM ACTIVE" : "Running", mitmOn ? "bad" : "warn");
  setStatus("alice-status", "Connecting", "");
  setStatus("bob-status", "Connecting", "");

  // keys first, so they exist before any key arrives (Problem 6)
  await generateKeys(alice);
  await generateKeys(bob);

  await connectPerson(inspector);

  // tell the relay about MITM BEFORE Alice and Bob connect
  inspector.socket.send(JSON.stringify({
    type: "control",
    action: "set-mitm",
    value: mitmOn
  }));

  await connectPerson(alice);
  await connectPerson(bob);
});


$("btn-reset").addEventListener("click", () => location.reload());

setupChat(alice);
$("btn-tamper").addEventListener("click", () => {
  if (!inspector.socket) return; // session not started yet
  inspector.socket.send(JSON.stringify({ type: "control", action: "arm-tamper" }));
});

setupChat(bob);

// Verify = the "phone call": compare the two numbers outside the relay
$("btn-verify").addEventListener("click", () => {
  const same = alice.safetyNumber === bob.safetyNumber;

  for (const id of ["alice-safety", "bob-safety"]) {
    $(id).classList.remove("match", "mismatch");
    $(id).classList.add(same ? "match" : "mismatch");
  }

  const text = same ? "Verified ✔️" : "MISMATCH: keys were swapped!";
  const color = same ? "ok" : "bad";
  setStatus("alice-status", text, color);
  setStatus("bob-status", text, color);
});
