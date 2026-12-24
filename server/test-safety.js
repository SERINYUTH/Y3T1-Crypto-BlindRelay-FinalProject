import assert from "node:assert/strict";
import { generateKeyPair, exportPublicKey, safetyNumber } from "../client/crypto.js";

const a = await exportPublicKey((await generateKeyPair()).publicKey); // Alice
const b = await exportPublicKey((await generateKeyPair()).publicKey); // Bob
const m = await exportPublicKey((await generateKeyPair()).publicKey); // attacker

const n1 = await safetyNumber(a, b);
const n2 = await safetyNumber(a, b);

console.log("Safety Number:", n1);
assert.match(n1, /^[0-9a-f]{4}( [0-9a-f]{4}){3}$/, "unexpected Safety Number format");
console.log("Test 1 - format is 4 groups of 4 hex: OK");

assert.equal(n1, n2, "same keys gave different Safety Numbers");
console.log("Test 2 - same keys give the same number: OK");

assert.notEqual(await safetyNumber(b, a), n1, "key order did not change the number");
console.log("Test 3 - wrong key order gives a different number: OK");

assert.notEqual(await safetyNumber(a, m), n1, "swapped key was not detected");
console.log("Test 4 - swapped key gives a different number (MITM caught): OK");

console.log("\nAll Safety Number tests passed ✔");
