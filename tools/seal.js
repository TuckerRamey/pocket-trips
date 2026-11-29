// Locks the Google app ID with the family passcode, so it isn't readable in the public code.
//   node tools/seal.js "the passcode" "<salt from config.js passcode>" "<client id>" "<client secret>"
// Prints the sealed: "..." value for config.js. The app opens it after the passcode is entered.
const crypto = require("crypto");
const [code, salt, id, secret] = process.argv.slice(2);
if (!secret) { console.error("Usage: node tools/seal.js passcode salt clientId clientSecret"); process.exit(1); }
const key = crypto.pbkdf2Sync(Buffer.from(code.trim().toLowerCase()), Buffer.from("seal:" + salt), 300000, 32, "sha256");
const iv = crypto.randomBytes(12);
const c = crypto.createCipheriv("aes-256-gcm", key, iv);
const body = Buffer.concat([c.update(JSON.stringify({ clientId: id, clientSecret: secret })), c.final(), c.getAuthTag()]);
console.log(JSON.stringify(Buffer.concat([iv, body]).toString("base64")));
