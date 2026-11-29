// Prints the passcode line for config.js:  node tools/passcode.js "the passcode"
const crypto = require("crypto");
const code = (process.argv[2] || "").trim().toLowerCase();
if (!code) { console.error('Usage: node tools/passcode.js "the passcode"'); process.exit(1); }
const salt = crypto.randomBytes(16).toString("hex");
const hash = crypto.pbkdf2Sync(Buffer.from(code), Buffer.from(salt), 300000, 32, "sha256").toString("hex");
console.log(`passcode: { salt: "${salt}", hash: "${hash}" }`);
