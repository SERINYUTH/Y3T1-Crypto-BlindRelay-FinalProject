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
console.log("Test 1 - Bob reads:", await decrypt(bobKey, msg.iv, msg.ciphertext));

// Test 2: same text twice gives different output (fresh IV)
const a = await encrypt(aliceKey, "same text");
const b = await encrypt(aliceKey, "same text");
console.log("Test 2 - different IV:", a.iv !== b.iv);
console.log("Test 2 - different ciphertext:", a.ciphertext !== b.ciphertext);

// Test 3: flip one byte -> decrypt must FAIL
const bytes = base64ToBytes(msg.ciphertext);
bytes[0] = bytes[0] ^ 1;
try {
  await decrypt(bobKey, msg.iv, bytesToBase64(bytes));
  console.log("Test 3 - PROBLEM: tampering was NOT detected!");
} catch {
  console.log("Test 3 - tampering detected (good)");
}

// Test 4: wrong key must FAIL (this is what the relay has without MITM)
const eve = await generateKeyPair();
const eveKey = await deriveSharedKey(eve.privateKey, alicePub);
try {
  await decrypt(eveKey, msg.iv, msg.ciphertext);
  console.log("Test 4 - PROBLEM: wrong key could decrypt!");
} catch {
  console.log("Test 4 - wrong key rejected (good)");
}

// Test 5: ciphertext = text bytes + 16 byte tag
const lenText = new TextEncoder().encode("hello bob!").length;
console.log("Test 5 - length is text + 16:", base64ToBytes(msg.ciphertext).length === lenText + 16);
