const { chromium } = require("playwright");
const BASE = process.argv[2] || "http://127.0.0.1:8123/";
const fakeDrive = require("./fakedrive.js");
(async () => {
  const b = await chromium.launch();
  const H = (e) => require("crypto").createHash("sha256").update(e).digest("hex");
  for (const [allowed, expectOk] of [[[H("family@example.com")], true], [[H("someone@else.com")], false]]) {
    const drive = fakeDrive();
    const ctx = await b.newContext(); await ctx.route(/googleapis\.com/, drive.handle);
    await ctx.route(/config\.js/, (r) => r.fulfill({ contentType: "text/javascript", body: `window.TRIPS_CONFIG={clientId:"x",clientSecret:"y",allowedAccounts:${JSON.stringify(allowed)},passcode:{ salt: "555ef64018ce45f222503d6968a3f481", hash: "45b2b8ad291c729e00fe17ecc00e093eda91e75c2e84615c83e09c142897fe88" }};` }));
    const p = await ctx.newPage(); let alertMsg = ""; p.on("dialog", (d) => { alertMsg = d.message(); d.accept(); }); p.on("pageerror", (e) => console.log("PE", e.message));
    await p.goto(BASE);
    await p.waitForSelector("text=Enter the family passcode");
    // Nothing may draw over the passcode screen (an "Install app" offer, a link, a changed address).
    await p.evaluate(() => { const e = new Event("beforeinstallprompt"); e.prompt = () => {}; e.userChoice = Promise.resolve(); window.dispatchEvent(e); location.hash = "#/settings"; });
    await p.waitForTimeout(500);
    if (!(await p.isVisible("text=Enter the family passcode"))) throw new Error("FAIL: something drew over the passcode screen");
    console.log("ok - passcode screen stays put");
    await p.evaluate(() => { location.hash = "#/"; });
    await p.fill("input[type=password]", "wrong"); await p.click("text=Open"); await p.waitForSelector("text=That's not it");
    await p.fill("input[type=password]", "  lisbon TRIP "); await p.click("text=Open");
    await p.waitForSelector("text=Start your trip list");
    await p.reload(); await p.waitForSelector("text=Start your trip list");
    await p.goto(BASE + "#/settings"); await p.click("text=Set up sync");
    if (expectOk) { await p.waitForSelector("text=Sync is on", { timeout: 15000 }); console.log("ok - allowed account signs in"); }
    else { await p.waitForFunction(() => window.__x !== 1, null); for (let i = 0; i < 30 && !alertMsg; i++) await p.waitForTimeout(500); console.log(/can't be used/.test(alertMsg) ? "ok - other account refused" : "FAIL refused msg: " + alertMsg); }
    await ctx.close();
  }
  console.log("ok - passcode gate"); await b.close();
})().catch((e) => { console.error(e); process.exit(1); });
