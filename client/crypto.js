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

// ---------- Shared key (ECDH + HKDF) ----------

// Alice's private key + Bob's public key  ->  one AES-256 key.
// Bob does the same with his private key + Alice's public key and gets the SAME key.
export async function deriveSharedKey(myPrivateKey, theirPublicKey) {
  // 1. ECDH gives a raw shared secret (32 bytes)
  const secretBits = await crypto.subtle.deriveBits(
    { name: "ECDH", public: theirPublicKey },
    myPrivateKey,
    256
  );

  // 2. load the raw secret as HKDF input material
  const hkdfKey = await crypto.subtle.importKey(
    "raw",
    secretBits,
    "HKDF",
    false,
    ["deriveKey"]
  );

  // 3. HKDF turns it into a proper AES-256-GCM key
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(32),                         // fixed, fine for a demo
      info: new TextEncoder().encode("blindrelay-v1")   // label for this app
    },
    hkdfKey,
    { name: "AES-GCM", length: 256 },
    false,                       // the AES key can't be exported either
    ["encrypt", "decrypt"]
  );
}

// ---------- AES-256-GCM ----------

// text -> { iv, ciphertext } (both Base64 text, ready to send)
export async function encrypt(aesKey, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12));   // fresh IV every message
  const data = new TextEncoder().encode(text);

  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv },
    aesKey,
    data
  );

  return {
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted))
  };
}

// { iv, ciphertext } -> text.  THROWS an error if anything was changed.
export async function decrypt(aesKey, ivB64, ciphertextB64) {
  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: base64ToBytes(ivB64) },
    aesKey,
    base64ToBytes(ciphertextB64)
  );

  return new TextDecoder().decode(decrypted);
}

// ---------- Safety Number ----------

// Fingerprint of both public keys. Alice's key ALWAYS goes first (Problem 1),
// so both sides get the same number when nobody tampered with the keys.
export async function safetyNumber(alicePubB64, bobPubB64) {
  const data = new TextEncoder().encode(alicePubB64 + bobPubB64);
  const hash = await crypto.subtle.digest("SHA-256", data);
  const hex = [...new Uint8Array(hash)]
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
  return hex.slice(0, 16).match(/.{4}/g).join(" ");   // "9f2c 41ab 77d0 e3a1"
}
