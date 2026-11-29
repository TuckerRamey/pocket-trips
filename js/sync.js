// Pocket Trips: keeps every device in step through one shared Google Drive, in a "Pocket Trips" folder.
//
//  - Sign-in uses Google's "enter a code at google.com/device" flow, so it works the same on iPhones and PCs.
//    The app can only see files it made itself (drive.file), never anything else in the Drive.
//  - Each device writes one file, trips.<device id>.json, holding every entry it knows about. Devices never
//    write each other's files, so two devices saving at once can't overwrite each other. Each device reads the
//    others' files and merges them (Model.merge): if the same entry was changed on two devices at once, both
//    versions are kept until someone chooses.
//  - Each photo is its own file, photo.<photo id>.jpg, uploaded once and downloaded by the other devices.
"use strict";
const Sync = (() => {
  const CFG = window.TRIPS_CONFIG || {};
  const SCOPE = "https://www.googleapis.com/auth/drive.file";
  const DIR = "Pocket Trips";
  const FOLDER = "application/vnd.google-apps.folder";
  const API = "https://www.googleapis.com/drive/v3";
  const UP = "https://www.googleapis.com/upload/drive/v3";
  const LS = "trips.cloud";
  const EVERY = 3 * 60000;

  const device = (() => { let d = localStorage.getItem("trips.device"); if (!d) { d = Model.rid(); localStorage.setItem("trips.device", d); } return d; })();
  const load = () => { try { return JSON.parse(localStorage.getItem(LS)) || {}; } catch (e) { return {}; } };
  const store = (o) => localStorage.setItem(LS, JSON.stringify(o));
  const client = (s) => ({ id: (s && s.clientId) || CFG.clientId || "", secret: (s && s.clientId ? s.clientSecret : CFG.clientSecret) || "" });
  const hasBuiltInId = () => !!CFG.clientId;

  let hooks = { changed() {}, status() {} };
  let state = { on: !!load().refresh, busy: false, last: Number(localStorage.getItem("trips.lastSync")) || 0, error: "", email: load().email || "" };
  function setState(p) { Object.assign(state, p); try { hooks.status({ ...state }); } catch (e) { /* ignore */ } }

  // ------------------------------------------------------------------ web requests
  const form = (o) => Object.entries(o).map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v)).join("&");
  const FORM = { "Content-Type": "application/x-www-form-urlencoded" };
  async function post(url, body) {
    let r;
    try { r = await fetch(url, { method: "POST", headers: FORM, body: form(body) }); } catch (e) { throw new Error("Couldn't reach Google. Are you online?"); }
    let j = {}; try { j = await r.json(); } catch (e) { /* empty */ }
    return { ok: r.ok, status: r.status, j };
  }
  let access = null;
  async function token(force) {
    if (!force && access && access.until > Date.now() + 60000) return access.token;
    const s = load();
    if (!s.refresh) { const e = new Error("Sync isn't set up on this device."); e.signedOut = true; throw e; }
    const c = client(s);
    const r = await post("https://oauth2.googleapis.com/token", { client_id: c.id, client_secret: c.secret, refresh_token: s.refresh, grant_type: "refresh_token" });
    if (!r.ok || !r.j.access_token) {
      if (r.j.error === "invalid_grant") { const e = new Error("Google signed this device out. Set up sync again in Settings."); e.signedOut = true; throw e; }
      throw new Error("Couldn't sign in to Google (" + (r.j.error_description || r.j.error || r.status) + ").");
    }
    access = { token: r.j.access_token, until: Date.now() + (r.j.expires_in || 3600) * 1000 };
    return access.token;
  }
  async function api(method, url, { headers = {}, body = null, as = "json" } = {}) {
    const go = async (force) => {
      try { return await fetch(url, { method, headers: { ...headers, Authorization: "Bearer " + (await token(force)) }, body }); }
      catch (e) { if (e.signedOut) throw e; throw new Error("Couldn't reach Google. Are you online?"); }
    };
    let r = await go(false);
    if (r.status === 401) r = await go(true);
    if (!r.ok) {
      let msg = "error " + r.status;
      try { const j = await r.json(); msg = (j.error && (j.error.message || j.error)) || msg; } catch (e) { /* ignore */ }
      if (r.status === 403 && /storage|quota/i.test(msg)) throw new Error("The Google Drive is full.");
      throw new Error("Google Drive: " + msg);
    }
    if (as === "blob") return r.blob();
    if (as === "text") return r.text();
    const t = await r.text();
    return t ? JSON.parse(t) : {};
  }

  // ------------------------------------------------------------------ signing in
  async function signInStart(custom) {
    const c = custom && custom.clientId ? { id: custom.clientId.trim(), secret: (custom.clientSecret || "").trim() } : client(null);
    if (!c.id) throw new Error("This copy of the app has no Google app ID yet. Enter one under “Google app ID”.");
    const r = await post("https://oauth2.googleapis.com/device/code", { client_id: c.id, scope: SCOPE });
    if (!r.ok || !r.j.device_code) throw new Error("Google said: " + (r.j.error_description || r.j.error || r.status) + ". Check the Google app ID.");
    return { client: c, custom: !!(custom && custom.clientId), device_code: r.j.device_code, code: r.j.user_code,
      url: r.j.verification_url || r.j.verification_uri || "https://www.google.com/device",
      interval: Math.max(5, r.j.interval || 5), until: Date.now() + (r.j.expires_in || 1800) * 1000 };
  }
  // Waits until the code has been entered at google.com/device. cancelled() is checked between tries.
  async function signInWait(start, cancelled) {
    let wait = start.interval * 1000;
    while (Date.now() < start.until) {
      await new Promise((res) => setTimeout(res, wait));
      if (cancelled()) return false;
      let r;
      try { r = await post("https://oauth2.googleapis.com/token", { client_id: start.client.id, client_secret: start.client.secret, device_code: start.device_code, grant_type: "urn:ietf:params:oauth:grant-type:device_code" }); }
      catch (e) { continue; }   // offline for a moment (an iPhone switching apps): try again
      if (r.ok && r.j.refresh_token) {
        const s = { refresh: r.j.refresh_token };
        if (start.custom) { s.clientId = start.client.id; s.clientSecret = start.client.secret; }
        store(s);
        access = { token: r.j.access_token, until: Date.now() + (r.j.expires_in || 3600) * 1000 };
        await DB.kvSet("cloud.seen", {});
        await DB.kvSet("cloud.lastUp", "");
        const allowed = (CFG.allowedAccounts || []).map((x) => x.trim().toLowerCase()).filter(Boolean);
        try { const a = await api("GET", API + "/about?fields=user(emailAddress,displayName)"); s.email = (a.user && (a.user.emailAddress || a.user.displayName)) || ""; store(s); }
        catch (e) { if (allowed.length) { await signOut(); throw new Error("Couldn't check which Google account that is. Try again."); } }
        // Only the family's Google account may be used.
        const mine = [...new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode((s.email || "").trim().toLowerCase())))].map((x) => x.toString(16).padStart(2, "0")).join("");
        if (allowed.length && !allowed.includes(mine)) {
          await signOut();
          throw new Error("That Google account can't be used with this app. Sign in with the family's account.");
        }
        setState({ on: true, error: "", email: s.email || "" });
        kick(300);
        return true;
      }
      const e = r.j.error;
      if (e === "authorization_pending") continue;
      if (e === "slow_down") { wait += 5000; continue; }
      if (e === "access_denied") throw new Error("Sign-in was cancelled on the Google page.");
      if (e === "expired_token") break;
      throw new Error("Google said: " + (r.j.error_description || e || r.status));
    }
    throw new Error("The code ran out of time. Start again to get a new one.");
  }
  async function signOut() {
    const s = load();
    if (s.refresh) { try { await post("https://oauth2.googleapis.com/revoke", { token: s.refresh }); } catch (e) { /* ignore */ } }
    localStorage.removeItem(LS);
    access = null; dirId = null;
    setState({ on: false, error: "", email: "" });
  }

  // ------------------------------------------------------------------ Drive files
  let dirId = null;
  async function folder() {
    if (dirId) return dirId;
    const q = encodeURIComponent(`name='${DIR}' and mimeType='${FOLDER}' and trashed=false`);
    const j = await api("GET", `${API}/files?q=${q}&orderBy=createdTime&fields=files(id)&spaces=drive`);
    if (j.files && j.files.length) return (dirId = j.files[0].id);
    const made = await api("POST", `${API}/files?fields=id`, { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: DIR, mimeType: FOLDER }) });
    return (dirId = made.id);
  }
  async function list(dir) {
    const out = [];
    let page = "";
    do {
      const q = encodeURIComponent(`'${dir}' in parents and trashed=false`);
      const j = await api("GET", `${API}/files?q=${q}&pageSize=1000&fields=nextPageToken,files(id,name,modifiedTime)&spaces=drive${page ? "&pageToken=" + page : ""}`);
      out.push(...(j.files || []));
      page = j.nextPageToken || "";
    } while (page);
    return out;
  }
  async function upload(dir, name, blob, mime, fileId) {
    if (fileId) return api("PATCH", `${UP}/files/${fileId}?uploadType=media&fields=id`, { headers: { "Content-Type": mime }, body: blob });
    const b = "trips" + Model.rid();
    const body = new Blob([`--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name, parents: [dir] })}\r\n--${b}\r\nContent-Type: ${mime}\r\n\r\n`, blob, `\r\n--${b}--`]);
    return api("POST", `${UP}/files?uploadType=multipart&fields=id`, { headers: { "Content-Type": "multipart/related; boundary=" + b }, body });
  }

  // ------------------------------------------------------------------ one sync
  let running = null, again = false;
  async function run() {
    if (!load().refresh) return;
    if (running) { again = true; return running; }
    running = (async () => {
      setState({ busy: true });
      try {
        await once();
        localStorage.setItem("trips.lastSync", String(Date.now()));
        setState({ busy: false, error: "", last: Date.now() });
      } catch (e) {
        console.warn("sync", e);
        if (e.signedOut) { localStorage.removeItem(LS); setState({ on: false }); }
        setState({ busy: false, error: e.message || String(e) });
      } finally {
        running = null;
        if (again) { again = false; kick(1000); }
      }
    })();
    return running;
  }
  async function once() {
    const dir = await folder();
    const files = await list(dir);
    const mine = `trips.${device}.json`;
    const local = new Map((await DB.all("entries")).map((e) => [e.id, e]));
    const seen = await DB.kvGet("cloud.seen", {});
    const write = new Map();
    let changed = false;
    for (const f of files) {
      if (!/^trips\..+\.json$/.test(f.name) || f.name === mine || seen[f.id] === f.modifiedTime) continue;
      let data;
      try { data = JSON.parse(await api("GET", `${API}/files/${f.id}?alt=media`, { as: "text" })); } catch (e) { if (/reach Google/.test(e.message)) throw e; continue; }
      for (const r of data.entries || []) {
        if (!r || !r.id) continue;
        const m = Model.merge(local.get(r.id), r);
        if (m.changed) { local.set(r.id, m.rec); write.set(r.id, m.rec); changed = true; }
      }
      seen[f.id] = f.modifiedTime;
    }
    // Entries removed long ago (90 days) no longer need to be remembered anywhere.
    const old = Date.now() - 90 * 86400000;
    const keep = [...local.values()].filter((e) => !(e.deleted && e.updated < old));
    if (write.size) await DB.putMany("entries", [...write.values()]);
    await DB.kvSet("cloud.seen", seen);
    if (changed) hooks.changed();

    // My file: everything this device knows. Only uploaded when something is different.
    const text = JSON.stringify({ app: "pocket-trips", format: 1, device, entries: keep });
    const sig = text.length + ":" + Zip.crc32(new TextEncoder().encode(text));
    const myFile = files.find((f) => f.name === mine);
    if (sig !== (await DB.kvGet("cloud.lastUp", "")) || !myFile) {
      await upload(dir, mine, new Blob([text], { type: "application/json" }), "application/json", myFile && myFile.id);
      await DB.kvSet("cloud.lastUp", sig);
    }

    // Photos.
    const onDrive = new Map();
    for (const f of files) { const m = /^photo\.([0-9a-f]+)\.jpg$/.exec(f.name); if (m) onDrive.set(m[1], f.id); }
    const wanted = new Set();
    for (const e of local.values()) if (!e.deleted) for (const p of e.photos || []) wanted.add(p);
    const have = new Map((await DB.all("photos")).map((p) => [p.id, p]));
    for (const p of have.values()) {
      if (p.uploaded) continue;
      if (onDrive.has(p.id)) { p.uploaded = true; await DB.put("photos", p); continue; }
      if (!wanted.has(p.id)) continue;
      await upload(dir, `photo.${p.id}.jpg`, p.blob, "image/jpeg");
      p.uploaded = true;
      await DB.put("photos", p);
    }
    let got = 0;
    for (const id of wanted) {
      if (have.has(id) || !onDrive.has(id)) continue;
      const blob = await api("GET", `${API}/files/${onDrive.get(id)}?alt=media`, { as: "blob" });
      const jpg = blob.type === "image/jpeg" ? blob : new Blob([blob], { type: "image/jpeg" });
      let thumb = jpg; try { thumb = await Model.thumbFrom(jpg); } catch (e) { /* show the full one */ }
      await DB.put("photos", { id, blob: jpg, thumb, uploaded: true, added: Date.now() });
      if (++got % 4 === 0) hooks.photos && hooks.photos();
    }
    if (got) hooks.photos && hooks.photos();
  }

  // ------------------------------------------------------------------ when to sync
  let timer = null;
  function kick(ms = 4000) {
    if (!load().refresh) return;
    clearTimeout(timer);
    timer = setTimeout(run, ms);
  }
  function attach(h) {
    hooks = { ...hooks, ...h };
    setInterval(() => { if (document.visibilityState === "visible") kick(100); }, EVERY);
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") kick(800); });
    window.addEventListener("online", () => kick(1000));
    kick(1500);
    hooks.status({ ...state });
  }
  const on = () => !!load().refresh;
  const usingCustomId = () => !!load().clientId;
  return { attach, kick, run, signInStart, signInWait, signOut, on, state: () => ({ ...state }), hasBuiltInId, usingCustomId, device };
})();
