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

// 3. a P-256 public key should be 65 bytes
console.log("Key length (expect 65):", base64ToBytes(alicePub).length);

// 4. round trip: import the text back, export again, should be identical
const alicePubAgain = await exportPublicKey(await importPublicKey(alicePub));
console.log("Round trip OK:", alicePub === alicePubAgain);

// 5. the private key must NOT be exportable
try {
  await crypto.subtle.exportKey("raw", alice.privateKey);
  console.log("PROBLEM: private key was exportable!");
} catch {
  console.log("Private key is locked (good)");
}

// 6. bonus: both sides compute the SAME shared secret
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
const same = Buffer.from(aliceSecret).equals(Buffer.from(bobSecret));
console.log("Alice and Bob got the same secret:", same);
