// Problem 7: one separate object per person
const alice = { name: "alice", socket: null };
const bob = { name: "bob", socket: null };
const inspector = { name: "inspector", socket: null };

const $ = (id) => document.getElementById(id);

// works on localhost and on https sites later
const wsProto = location.protocol === "https:" ? "wss" : "ws";
const wsUrl = `${wsProto}://${location.host}`;

// ---------- small UI helpers ----------

function addChat(boxId, who, text) {
  const line = document.createElement("div");
  line.textContent = `${who}: ${text}`; // textContent = safe, no HTML injection
  $(boxId).appendChild(line);
  $(boxId).scrollTop = $(boxId).scrollHeight;
}

function addLog(entry) {
  const line = document.createElement("div");
  line.textContent = `[${entry.timestamp}] #${entry.id} ${entry.event}: ${entry.summary}`;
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

// ---------- receiving messages ----------

function handleMessage(person, msg) {
  if (msg.type === "ready") {
    enableChat(person);
  } else if (msg.type === "chat-message") {
    addChat(`${person.name}-chat`, msg.from, msg.plaintext);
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

function setupChat(person, otherName) {
  $(`${person.name}-form`).addEventListener("submit", (event) => {
    event.preventDefault(); // stop the page from reloading
    const input = $(`${person.name}-input`);
    const text = input.value.trim();
    if (!text) return;

    person.socket.send(JSON.stringify({
      type: "chat-message",
      from: person.name,
      to: otherName,
      encrypted: false,
      plaintext: text
    }));

    addChat(`${person.name}-chat`, "You", text);
    input.value = "";
  });
}

// ---------- buttons ----------

$("btn-start").addEventListener("click", async () => {
  $("btn-start").disabled = true;
  setStatus("relay-status", "Running", "warn");
  setStatus("alice-status", "Connecting", "");
  setStatus("bob-status", "Connecting", "");

  // inspector first, so it can see the log from the very beginning
  await connectPerson(inspector);
  await connectPerson(alice);
  await connectPerson(bob);
});

// Reset = reload the page for now (we make it smarter later)
$("btn-reset").addEventListener("click", () => location.reload());

setupChat(alice, "bob");
setupChat(bob, "alice");
