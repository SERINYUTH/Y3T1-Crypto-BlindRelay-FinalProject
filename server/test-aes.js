import assert from "node:assert/strict";
import {
  generateKeyPair,
  importPublicKey,
  exportPublicKey,
  deriveSharedKey,
  encrypt,
  decrypt,
  base64ToBytes,
  bytesToBase64
} from "../client/crypto.js";

// setup: Alice and Bob swap public keys and derive their keys
const alice = await generateKeyPair();
const bob = await generateKeyPair();
const alicePub = await importPublicKey(await exportPublicKey(alice.publicKey));
const bobPub = await importPublicKey(await exportPublicKey(bob.publicKey));

const aliceKey = await deriveSharedKey(alice.privateKey, bobPub);
const bobKey = await deriveSharedKey(bob.privateKey, alicePub);

// Test 1: Alice encrypts, Bob decrypts
const msg = await encrypt(aliceKey, "hello bob!");
console.log("Ciphertext:", msg.ciphertext);
assert.equal(await decrypt(bobKey, msg.iv, msg.ciphertext), "hello bob!");
console.log("Test 1 - Bob reads Alice's message: OK");

// Test 2: same text twice gives different output (fresh IV)
const a = await encrypt(aliceKey, "same text");
const b = await encrypt(aliceKey, "same text");
assert.notEqual(a.iv, b.iv, "IV was reused");
assert.notEqual(a.ciphertext, b.ciphertext, "ciphertext repeated");
console.log("Test 2 - fresh IV and ciphertext per message: OK");

// Test 3: flip one byte -> decrypt must FAIL
const bytes = base64ToBytes(msg.ciphertext);
bytes[0] ^= 1;
await assert.rejects(
  () => decrypt(bobKey, msg.iv, bytesToBase64(bytes)),
  "tampered ciphertext was accepted"
);
console.log("Test 3 - ciphertext tampering detected: OK");

// Test 3b: flip one byte of the IV -> decrypt must FAIL
const ivBytes = base64ToBytes(msg.iv);
ivBytes[0] ^= 1;
await assert.rejects(
  () => decrypt(bobKey, bytesToBase64(ivBytes), msg.ciphertext),
  "tampered IV was accepted"
);
console.log("Test 3b - IV tampering detected: OK");

// Test 4: wrong key must FAIL (this is what the relay has without MITM)
const eve = await generateKeyPair();
const eveKey = await deriveSharedKey(eve.privateKey, alicePub);
await assert.rejects(
  () => decrypt(eveKey, msg.iv, msg.ciphertext),
  "wrong key could decrypt"
);
console.log("Test 4 - wrong key rejected: OK");

// Test 5: ciphertext = text bytes + 16 byte tag
const lenText = new TextEncoder().encode("hello bob!").length;
assert.equal(base64ToBytes(msg.ciphertext).length, lenText + 16, "unexpected ciphertext length");
console.log("Test 5 - ciphertext is plaintext + 16 byte tag: OK");

console.log("\nAll AES-GCM tests passed ✔");
