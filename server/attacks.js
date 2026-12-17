// Attack helpers used by relay.js

// E2EE ON: flip one bit of the ciphertext.
// AES-GCM notices, so Bob's decrypt fails.
export function tamperCiphertext(msg) {
  const bytes = Buffer.from(msg.ciphertext, "base64");
  bytes[0] = bytes[0] ^ 1;
  return { ...msg, ciphertext: bytes.toString("base64") };
}

// E2EE OFF: edit the readable text. Nothing can detect this.
export function tamperPlaintext(msg) {
  return { ...msg, plaintext: msg.plaintext + " (edited by relay)" };
}
