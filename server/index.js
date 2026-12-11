import http from "node:http";   //built-in for making web server
import path from "node:path";   //built file path that work on any OS
import { readFile } from "node:fs/promises";    //read file from disk (promise version use await() so sys doesn't freeze while reading)
import { WebSocketServer } from "ws";   //live-connection part
import { handleConnection } from "./relay.js";

const PORT = 3000;
const CLIENT_DIR = path.join(import.meta.dirname, "..", "client");

const MIME_TYPES = {
  ".html": "text/html",
  ".css": "text/css",
  ".js": "text/javascript"
};

// 1. HTTP server: sends the files in /client to the browser
const server = http.createServer(async (req, res) => {
  const urlPath = req.url === "/" ? "/index.html" : req.url;
  const filePath = path.join(CLIENT_DIR, urlPath);

  // safety: don't allow paths like /../../secret
  if (!filePath.startsWith(CLIENT_DIR)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  try {
    const data = await readFile(filePath);
    const type = MIME_TYPES[path.extname(filePath)] || "text/plain";
    res.writeHead(200, { "Content-Type": type });
    res.end(data);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
});

// 2. WebSocket server: shares the same port
const wss = new WebSocketServer({ server });

wss.on("connection", handleConnection);

server.listen(PORT, () => {
  console.log(`BlindRelay running at http://localhost:${PORT}`);
});
