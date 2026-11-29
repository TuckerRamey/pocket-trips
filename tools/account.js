// Prints the allowedAccounts entry for config.js:  node tools/account.js "name@gmail.com"
const e = (process.argv[2] || "").trim().toLowerCase();
if (!e) { console.error('Usage: node tools/account.js "name@gmail.com"'); process.exit(1); }
console.log(JSON.stringify(require("crypto").createHash("sha256").update(e).digest("hex")));
