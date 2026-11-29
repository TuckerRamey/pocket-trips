// A fake Google (sign-in + Drive) shared by several browser contexts.
module.exports = function fakeDrive() {
  const files = new Map(); let n = 0, tick = 0;
  const stats = { uploads: 0, downloads: 0 };
  const json = (route, obj, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(obj) });
  async function handle(route) {
    const req = route.request(); const u = new URL(req.url()); const m = req.method();
    if (m === "OPTIONS") return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" } });
    if (u.host === "oauth2.googleapis.com") {
      if (u.pathname === "/device/code") return json(route, { device_code: "dc", user_code: "ABCD-EFGH", verification_url: "https://www.google.com/device", interval: 1, expires_in: 1800 });
      if (u.pathname === "/token") { const p = new URLSearchParams(req.postData()); if (p.get("grant_type").includes("device_code")) return json(route, { access_token: "at", refresh_token: "rt", expires_in: 3600 }); return json(route, { access_token: "at2", expires_in: 3600 }); }
      if (u.pathname === "/revoke") return json(route, {});
    }
    if (u.pathname === "/drive/v3/about") return json(route, { user: { emailAddress: "family@example.com" } });
    if (u.pathname === "/drive/v3/files" && m === "GET") {
      const q = u.searchParams.get("q");
      let list = [...files.values()].filter((f) => !f.trashed);
      const nm = /name='([^']+)'/.exec(q); if (nm) list = list.filter((f) => f.name === nm[1]);
      if (/mimeType='application\/vnd.google-apps.folder'/.test(q)) list = list.filter((f) => f.folder);
      const par = /'([^']+)' in parents/.exec(q); if (par) list = list.filter((f) => f.parent === par[1]);
      return json(route, { files: list.map((f) => ({ id: f.id, name: f.name, modifiedTime: String(f.mod) })) });
    }
    if (u.pathname === "/drive/v3/files" && m === "POST") { const b = JSON.parse(req.postData()); const id = "f" + ++n; files.set(id, { id, name: b.name, folder: true, mod: ++tick }); return json(route, { id }); }
    let mm = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
    if (mm && m === "GET") { const f = files.get(mm[1]); stats.downloads++; return route.fulfill({ status: 200, headers: { "access-control-allow-origin": "*", "content-type": f.mime }, body: f.data }); }
    if (u.pathname === "/upload/drive/v3/files" && m === "POST") {
      const buf = req.postDataBuffer(); const ct = req.headers()["content-type"]; const b = /boundary=(\S+)/.exec(ct)[1];
      const s = buf.toString("latin1"); const parts = s.split("--" + b);
      const meta = JSON.parse(parts[1].split("\r\n\r\n")[1]);
      const second = parts[2]; const hdrEnd = second.indexOf("\r\n\r\n"); const mime = /Content-Type: (\S+)/.exec(second.slice(0, hdrEnd))[1];
      const data = Buffer.from(second.slice(hdrEnd + 4, second.length - 2), "latin1");
      const id = "f" + ++n; files.set(id, { id, name: meta.name, parent: meta.parents[0], data, mime, mod: ++tick }); stats.uploads++;
      return json(route, { id });
    }
    mm = /^\/upload\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
    if (mm && m === "PATCH") { const f = files.get(mm[1]); f.data = req.postDataBuffer(); f.mod = ++tick; stats.uploads++; return json(route, { id: f.id }); }
    console.log("UNHANDLED", m, req.url()); return json(route, { error: { message: "unhandled" } }, 500);
  }
  return { handle, files, stats };
};
