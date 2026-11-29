const { chromium } = require("playwright");
const fakeDrive = require("./fakedrive.js");
const path = require("path");
const assert = (c, m) => { if (!c) throw new Error("FAIL: " + m); console.log("ok -", m); };
(async () => {
  const URL0 = process.argv[2];
  const drive = fakeDrive();
  const browser = await chromium.launch();
  const mk = async (opts = {}) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, acceptDownloads: true, ...opts });
    await ctx.route(/googleapis\.com/, drive.handle);
    // No passcode or account lock here (tests/gate.js covers those); the Google ID is typed in Settings.
    await ctx.route(/config\.js/, (r) => r.fulfill({ contentType: "text/javascript", body: "window.TRIPS_CONFIG = { clientId: '', clientSecret: '', allowedAccounts: [], passcode: null };" }));
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.log("PAGEERROR", e.message));
    page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") console.log("CONSOLE", m.text()); });
    page.on("dialog", (d) => d.accept());
    await page.goto(URL0);
    return page;
  };
  const A = await mk(); global.A = A;
  await A.waitForSelector("text=Start your trip list");
  await A.screenshot({ path: "s-empty.png" });

  // Add a destination with 2 photos, 2 links, types.
  await A.click("text=🌍 Add a destination");
  await A.fill("input[placeholder^='e.g. Lisbon, or']", "Lisbon");
  await A.fill("input[placeholder='e.g. Lisbon']", "Lisbon");
  await A.fill("input[placeholder='e.g. Portugal']", "Portugal");
  await A.setInputFiles("input[type=file][accept='image/*']", [path.resolve("p0.jpg"), path.resolve("p1.jpg")]);
  await A.waitForFunction(() => document.querySelectorAll(".photos-edit .ph").length === 2, null, { timeout: 15000 });
  await A.click("text=＋ Add a link");
  await A.fill(".linkrow >> nth=0 >> input[type=url]", "www.visitlisboa.com");
  await A.fill(".linkrow >> nth=0 >> input[type=text]", "Tourism site");
  await A.click("text=＋ Add a link");
  await A.fill(".linkrow >> nth=1 >> input[type=url]", "https://booking.com/hotel/x");
  await A.click(".chips >> text=Food & Wine");
  await A.click(".chips >> text=Sightseeing");
  await A.fill("input[placeholder^='Your own type']", "Trams");
  await A.click("button:text-is('Add')");
  await A.click("text=📝 Planning");
  await A.fill("textarea", "Pastéis de nata at Belém!");
  await A.screenshot({ path: "s-edit.png", fullPage: true });
  await A.click(".actions >> text=Done");
  await A.waitForSelector(".title:text('Lisbon')");
  assert((await A.locator("a.linkbtn").count()) === 2, "two links shown");
  assert((await A.locator(".gallery .strip img").count()) === 2, "two photos in gallery");
  await A.waitForTimeout(500);
  await A.screenshot({ path: "s-view.png", fullPage: true });
  await A.click(".gallery .main");
  await A.waitForSelector(".viewer");
  await A.click(".viewer .next");
  assert((await A.textContent(".viewer .n")) === "2 of 2", "fullscreen viewer pages");
  await A.click(".viewer .x");

  // A thing to do in Lisbon, inheriting location.
  await A.click("text=＋ Add a thing to do here");
  await A.fill("input[placeholder='e.g. Sunset sailing trip']", "Tram 28 ride");
  await A.click(".chips >> text=Trams");
  await A.click(".actions >> text=Done");
  await A.waitForSelector(".title:text('Tram 28 ride')");
  assert((await A.textContent(".meta")).includes("Lisbon, Portugal"), "activity uses destination's location");

  // A second destination elsewhere.
  await A.goto(URL0 + "#/new/place");
  await A.fill("input[placeholder^='e.g. Lisbon, or']", "Maui");
  await A.fill("input[placeholder='e.g. Portugal']", "USA");
  await A.click(".chips >> text=Beach");
  await A.click(".actions >> text=Done");
  await A.waitForSelector(".title:text('Maui')");
  await A.goto(URL0 + "#/");
  await A.waitForSelector(".card");
  console.log("CARDS", await A.locator(".card .name").allTextContents()); assert((await A.locator(".card").count()) === 3, "three entries listed");

  // Search & filter.
  await A.fill(".search input", "nata");
  assert((await A.locator(".card").count()) === 1, "search finds note text (accents folded)");
  await A.fill(".search input", "portugal");
  assert((await A.locator(".card").count()) === 2, "search by country includes the activity");
  await A.fill(".search input", "");
  await A.click("text=Filter by activity");
  await A.click(".filters >> text=Beach");
  assert((await A.locator(".card").count()) === 1, "filter by type");
  await A.click(".filters >> button:has-text('Beach')");
  await A.click(".filters >> button:has-text('Portugal')");
  assert((await A.locator(".card").count()) === 2, "filter by country");
  await A.screenshot({ path: "s-list.png", fullPage: true });
  await A.click("text=Clear filters");
  await A.click("text=🎟️ Things to do");
  assert((await A.locator(".card").count()) === 1, "things-to-do tab");
  await A.click("text=Everything");

  // Sync on A.
  await A.goto(URL0 + "#/settings");
  await A.fill("details >> input >> nth=0", "test-client-id");
  await A.click("text=Set up sync");
  await A.waitForSelector(".code");
  await A.screenshot({ path: "s-code.png", fullPage: true });
  await A.waitForSelector("text=Sync is on", { timeout: 15000 });
  await A.waitForFunction(() => /Last synced/.test(document.body.innerText), null, { timeout: 20000 });
  const names = [...drive.files.values()].map((f) => f.name);
  assert(names.filter((n) => /^photo\./.test(n)).length === 2, "two photos uploaded");
  assert(names.some((n) => /^trips\..+\.json$/.test(n)), "data file uploaded");

  // Device B.
  const B = await mk({ viewport: { width: 1280, height: 900 } });
  await B.goto(URL0 + "#/settings");
  await B.fill("details >> input >> nth=0", "test-client-id");
  await B.click("text=Set up sync");
  await B.waitForSelector("text=Sync is on", { timeout: 15000 });
  await B.goto(URL0 + "#/");
  await B.waitForFunction(() => document.querySelectorAll(".card").length === 3, null, { timeout: 20000 });
  assert(true, "B received all entries");
  await B.click(".card:has(.name:text-is('Lisbon'))");
  global.A = B; console.log("BURL", B.url());
  await B.waitForTimeout(3000);
  console.log("BPHOTOS", await B.evaluate(async () => (await DB.all("photos")).map((p) => [p.id, p.blob.size, p.blob.type, p.thumb && p.thumb.size])), await B.evaluate(() => [...document.querySelectorAll(".gallery img")].map((i) => i.src + " " + i.naturalWidth + " " + i.alt)));
  await B.waitForFunction(() => [...document.querySelectorAll(".gallery .strip img")].filter((i) => i.naturalWidth > 0).length === 2, null, { timeout: 20000 });
  assert(true, "B received both photos");
  await B.screenshot({ path: "s-desktop-view.png", fullPage: true });

  // Edit on B, then A syncs.
  await B.click(".top >> text=✏️ Edit");
  await B.fill("input[placeholder='e.g. Spring, or May to June']", "May");
  await B.click(".actions >> text=Done");
  await B.evaluate(() => Sync.run());
  await A.evaluate(() => Sync.run());
  await A.goto(URL0 + "#/");
  await A.click(".card:has(.name:text-is('Lisbon'))");
  await A.waitForSelector("dd:text('May')");
  assert(true, "edit on B reached A");

  // Conflict: both edit the same entry before syncing.
  await A.click(".top >> text=✏️ Edit");
  await A.fill("input[placeholder='e.g. $150 a person']", "$2000");
  await A.click(".actions >> text=Done");
  await B.goto(URL0 + "#/");
  await B.click(".card:has(.name:text-is('Lisbon'))");
  await B.click(".top >> text=✏️ Edit");
  await B.fill("input[placeholder='e.g. $150 a person']", "$3000");
  await B.click(".actions >> text=Done");
  await A.evaluate(() => Sync.run());
  await B.evaluate(() => Sync.run());
  await A.evaluate(() => Sync.run());
  await A.reload(); await B.reload();
  await A.waitForSelector("text=changed on two devices");
  await B.waitForSelector("text=changed on two devices");
  const costA = await A.textContent(".facts"), costB = await B.textContent(".facts");
  assert(costA === costB, "both devices show the same version");
  await A.screenshot({ path: "s-conflict.png", fullPage: true });
  await A.click("text=Use the other version");
  await A.evaluate(() => Sync.run()); await B.evaluate(() => Sync.run());
  await B.reload();
  await B.waitForSelector(".title");
  assert(!(await B.isVisible("text=changed on two devices")), "conflict resolved everywhere");
  assert((await A.textContent(".facts")) === (await B.textContent(".facts")), "same answer after resolving");

  // Delete on A reaches B.
  await A.goto(URL0 + "#/");
  await A.click(".card:has-text('Maui')");
  await A.click(".actions >> text=🗑 Delete");
  await A.evaluate(() => Sync.run()); await B.evaluate(() => Sync.run());
  await B.goto(URL0 + "#/");
  await B.waitForFunction(() => document.querySelectorAll(".card").length === 2);
  assert(true, "delete synced");

  // Backup and restore into a fresh device C.
  await A.goto(URL0 + "#/settings");
  const [dl] = await Promise.all([A.waitForEvent("download"), A.click("text=Save a backup")]);
  const zipPath = path.resolve("backup.zip"); await dl.saveAs(zipPath);
  const C = await mk();
  await C.goto(URL0 + "#/settings");
  await C.setInputFiles("input[type=file][accept^='.zip']", zipPath);
  await C.waitForSelector(".card", { timeout: 10000 });
  assert((await C.locator(".card").count()) === 2, "restore brought both entries back");
  await C.click(".card:has(.name:text-is('Lisbon'))");
  await C.waitForFunction(() => [...document.querySelectorAll(".gallery .strip img")].filter((i) => i.naturalWidth > 0).length === 2);
  assert(true, "restore brought photos back");
  // No stray "null" / "undefined" text on any screen.
  for (const pg of [A, B, C]) for (const r of ["#/", "#/settings"]) {
    await pg.goto(URL0 + r); await pg.waitForTimeout(300);
    const t = await pg.evaluate(() => document.body.innerText);
    assert(!/\bnull|undefined|\[object/.test(t), "no stray text on " + r);
  }
  await A.goto(URL0 + "#/"); await A.click(".card:has(.name:text-is('Lisbon'))"); await A.waitForSelector(".title");
  assert(!/\bnull|undefined|\[object/.test(await A.evaluate(() => document.body.innerText)), "no stray text on an entry");
  console.log("stats", drive.stats);
  await browser.close();
  console.log("ALL PASSED");
})().catch(async (e) => { console.error(e); try { await global.A.screenshot({ path: "fail.png", fullPage: true }); console.log("URL", global.A.url()); } catch (x) {} process.exit(1); });
