// Attack helpers used by relay.js

// E2EE ON without MITM: the relay cannot read or forge the ciphertext, so it
// can only flip one bit. AES-GCM notices, so Bob's decrypt fails.
export function tamperCiphertext(msg) {
  const bytes = Buffer.from(msg.ciphertext, "base64");
  bytes[0] = bytes[0] ^ 1;
  return { ...msg, ciphertext: bytes.toString("base64") };
}

// Readable text (E2EE OFF, or E2EE ON while MITM gives the relay the key):
// replace it with the operator's text, or append the classic suffix when the
// operator did not type a replacement.
export function editPlaintext(text, replacement = "") {
  return replacement ? replacement : `${text} (edited by relay)`;
}

// E2EE OFF: edit the readable text. Nothing can detect this.
export function tamperPlaintext(msg, replacement = "") {
  return { ...msg, plaintext: editPlaintext(msg.plaintext, replacement) };
}
