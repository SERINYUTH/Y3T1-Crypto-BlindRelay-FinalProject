import http from "node:http";
import path from "node:path";
import { readFile } from "node:fs/promises";
import { WebSocketServer } from "ws";
import { handleConnection } from "./relay.js";

const PORT = Number(process.env.PORT) || 3000;
const CLIENT_DIR = path.join(import.meta.dirname, "..", "client");

// Clean demo URLs -> HTML pages in /client
const ROUTES = {
  "/": "index.html",
  "/alice": "device.html",
  "/bob": "device.html",
  "/relay": "relay.html"
};

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon"
};

// 1. HTTP server: sends the files in /client to the browser
const server = http.createServer(async (req, res) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    res.writeHead(400, { "Content-Type": "text/plain" });
    res.end("Bad request");
    return;
  }
  if (pathname.length > 1 && pathname.endsWith("/")) pathname = pathname.slice(0, -1);

  const routeFile = ROUTES[pathname];
  const relPath = routeFile || pathname.replace(/^\/+/, "");
  const filePath = path.resolve(CLIENT_DIR, relPath);

  // safety: only serve files inside /client
  if (filePath !== CLIENT_DIR && !filePath.startsWith(CLIENT_DIR + path.sep)) {
    res.writeHead(403, { "Content-Type": "text/plain" });
    res.end("Forbidden");
    return;
  }

  try {
    const data = await readFile(filePath);
    const type = MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    res.writeHead(200, { "Content-Type": type, "Cache-Control": "no-store" });
    res.end(data);
  } catch {
    res.writeHead(404, { "Content-Type": "text/plain" });
    res.end("Not found");
  }
});

// 2. WebSocket server: shares the same port
const wss = new WebSocketServer({ server });

wss.on("connection", handleConnection);

server.listen(PORT, () => {
  console.log(`BlindRelay running at http://localhost:${PORT}`);
  console.log(`  Relay view:  http://localhost:${PORT}/relay`);
  console.log(`  Device A:    http://localhost:${PORT}/alice`);
  console.log(`  Device B:    http://localhost:${PORT}/bob`);
});
