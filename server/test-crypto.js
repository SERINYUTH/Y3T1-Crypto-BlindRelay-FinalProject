import assert from "node:assert/strict";
import {
  generateKeyPair,
  exportPublicKey,
  importPublicKey,
  base64ToBytes
} from "../client/crypto.js";

// 1. make keys for Alice and Bob
const alice = await generateKeyPair();
const bob = await generateKeyPair();

// 2. export the public keys as text
const alicePub = await exportPublicKey(alice.publicKey);
const bobPub = await exportPublicKey(bob.publicKey);
console.log("Alice public key:", alicePub);
console.log("Bob public key:  ", bobPub);

// 3. a P-256 raw public key should be 65 bytes
assert.equal(base64ToBytes(alicePub).length, 65, "Alice's public key should be 65 bytes");
assert.equal(base64ToBytes(bobPub).length, 65, "Bob's public key should be 65 bytes");
console.log("Key length 65 bytes: OK");

// 4. round trip: import the text back, export again, must be identical
const alicePubAgain = await exportPublicKey(await importPublicKey(alicePub));
assert.equal(alicePubAgain, alicePub, "public key round trip failed");
console.log("Round trip: OK");

// 5. the private key must NOT be exportable
await assert.rejects(
  () => crypto.subtle.exportKey("raw", alice.privateKey),
  "private key must not be exportable"
);
console.log("Private key is locked: OK");

// 6. both sides compute the SAME shared secret
const aliceSecret = await crypto.subtle.deriveBits(
  { name: "ECDH", public: await importPublicKey(bobPub) },
  alice.privateKey,
  256
);
const bobSecret = await crypto.subtle.deriveBits(
  { name: "ECDH", public: await importPublicKey(alicePub) },
  bob.privateKey,
  256
);
assert.ok(Buffer.from(aliceSecret).equals(Buffer.from(bobSecret)), "ECDH secrets differ");
console.log("Alice and Bob compute the same secret: OK");

console.log("\nAll crypto tests passed ✔");
