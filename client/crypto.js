// Shared by the browser AND the Node server.
// Rule: only use crypto.subtle, btoa, atob, TextEncoder (no window / document).

// ---------- Base64 helpers (bytes <-> text) ----------
// WebSocket messages are text, so we turn bytes into Base64 text to send them.

export function bytesToBase64(bytes) {
  let binary = "";
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

export function base64ToBytes(b64) {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

// ---------- ECDH key pair ----------

// Makes a fresh public/private key pair on the P-256 curve.
export async function generateKeyPair() {
  return crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    false,                        // private key can NOT be exported (stays secret)
    ["deriveKey", "deriveBits"]   // what the key is allowed to do
  );
}

// Turns a public key into Base64 text so we can send it over the WebSocket.
export async function exportPublicKey(publicKey) {
  const raw = await crypto.subtle.exportKey("raw", publicKey);
  return bytesToBase64(new Uint8Array(raw));
}

// Turns Base64 text from the WebSocket back into a usable public key.
export async function importPublicKey(b64) {
  return crypto.subtle.importKey(
    "raw",
    base64ToBytes(b64),
    { name: "ECDH", namedCurve: "P-256" },
    true,
    []                            // a public key needs no permissions
  );
}
