import { generateKeyPair, exportPublicKey, safetyNumber } from "../client/crypto.js";

const a = await exportPublicKey((await generateKeyPair()).publicKey); // Alice
const b = await exportPublicKey((await generateKeyPair()).publicKey); // Bob
const m = await exportPublicKey((await generateKeyPair()).publicKey); // attacker

const n1 = await safetyNumber(a, b);
const n2 = await safetyNumber(a, b);

console.log("Safety Number:", n1);
console.log("Test 1 - format is 4 groups of 4 hex:", /^[0-9a-f]{4}( [0-9a-f]{4}){3}$/.test(n1));
console.log("Test 2 - same keys give the same number:", n1 === n2);
console.log("Test 3 - wrong order gives a different number (why order matters):", (await safetyNumber(b, a)) !== n1);
console.log("Test 4 - a swapped key gives a different number (MITM caught):", (await safetyNumber(a, m)) !== n1);
