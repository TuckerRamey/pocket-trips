// Pocket Trips: the rules for entries (saving, merging copies from two devices, searching) and photos.
"use strict";
const Model = (() => {
  const rid = () => [...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(16).padStart(2, "0")).join("");

  const TYPES = ["Beach", "Sightseeing", "Food & Wine", "Nature & Hiking", "Museums & History", "Cruises",
    "Shopping", "Relaxing", "Shows & Music", "Family", "Golf", "Tours"];
  const STATUSES = [
    { id: "dream", label: "Dreaming", icon: "💭" },
    { id: "plan", label: "Planning", icon: "📝" },
    { id: "booked", label: "Booked", icon: "✅" },
    { id: "been", label: "Been there", icon: "🏁" },
  ];
  const statusOf = (id) => STATUSES.find((s) => s.id === id) || STATUSES[0];

  function blank(kind, placeId) {
    return { id: rid(), kind, name: "", placeId: placeId || "", city: "", region: "", country: "", types: [], notes: "",
      links: [], photos: [], bestTime: "", cost: "", status: "dream", fav: false, created: Date.now(), updated: 0 };
  }

  // Every save gets a new version id and remembers the ones before it, so two devices can tell
  // "theirs is just newer than mine" apart from "we both changed it".
  function stamp(rec) {
    if (rec._v) rec._prev = [...(rec._prev || []), rec._v].slice(-40);
    rec._v = rid();
    rec.updated = Date.now();
    return rec;
  }

  const FIELDS = ["kind", "name", "placeId", "city", "region", "country", "types", "notes", "links", "photos", "bestTime", "cost", "status", "fav", "deleted"];
  const sameContent = (a, b) => FIELDS.every((f) => JSON.stringify(a[f] ?? null) === JSON.stringify(b[f] ?? null));

  // Combine this device's copy of an entry with another device's. Both devices reach the same answer.
  function merge(local, remote) {
    if (!remote) return { rec: local, changed: false };
    if (!local) return { rec: remote, changed: true };
    if (local._v === remote._v) return { rec: local, changed: false };
    const lp = local._prev || [], rp = remote._prev || [];
    if (rp.includes(local._v)) return { rec: remote, changed: true };    // theirs came after mine
    if (lp.includes(remote._v)) return { rec: local, changed: false };   // mine came after theirs
    // Changed in two places since they last matched.
    let win, lose;
    if (local.deleted && !remote.deleted) { win = remote; lose = local; }       // an edit beats a delete
    else if (remote.deleted && !local.deleted) { win = local; lose = remote; }
    else if ((local.updated || 0) !== (remote.updated || 0)) { [win, lose] = local.updated > remote.updated ? [local, remote] : [remote, local]; }
    else { [win, lose] = local._v > remote._v ? [local, remote] : [remote, local]; }
    const rec = { ...win };
    rec._prev = [...new Set([...(win._prev || []), ...(lose._prev || []), lose._v])].slice(-80);
    const others = [...(win._conflicts || []), ...(lose._conflicts || [])];
    if (!lose.deleted && !win.deleted && !sameContent(win, lose)) {
      const copy = {}; for (const f of FIELDS) copy[f] = lose[f]; copy.updated = lose.updated; copy._v = lose._v;
      others.push(copy);
    }
    const seen = new Set(); rec._conflicts = others.filter((c) => c && !seen.has(c._v) && seen.add(c._v) && c._v !== rec._v).slice(-3);
    if (!rec._conflicts.length) delete rec._conflicts;
    return { rec, changed: rec._v !== local._v || JSON.stringify(rec._prev) !== JSON.stringify(local._prev) || JSON.stringify(rec._conflicts || null) !== JSON.stringify(local._conflicts || null) };
  }

  // ------------------------------------------------------------------ searching
  const fold = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  function where(e, byId) {
    const p = e.kind === "activity" && e.placeId ? byId.get(e.placeId) : null;
    const live = p && !p.deleted ? p : null;
    return { city: e.city || (live && live.city) || "", region: e.region || (live && live.region) || "", country: e.country || (live && live.country) || "", place: live };
  }
  function locationText(e, byId) {
    const w = where(e, byId);
    return [w.city, w.region, w.country].filter(Boolean).join(", ");
  }
  function haystack(e, byId) {
    const w = where(e, byId);
    return fold([e.name, w.city, w.region, w.country, w.place && w.place.name, (e.types || []).join(" "), e.notes, e.bestTime, e.cost,
      statusOf(e.status).label, ...(e.links || []).map((l) => l.label + " " + l.url)].join(" \n "));
  }
  function matches(e, q, byId) {
    const words = fold(q).split(/\s+/).filter(Boolean);
    if (!words.length) return true;
    const h = haystack(e, byId);
    return words.every((w) => h.includes(w));
  }

  // ------------------------------------------------------------------ links
  function cleanUrl(u) {
    u = String(u || "").trim();
    if (!u) return "";
    if (!/^[a-z][a-z0-9+.-]*:/i.test(u)) u = "https://" + u;
    return u;
  }
  function host(u) { try { return new URL(cleanUrl(u)).hostname.replace(/^www\./, ""); } catch (e) { return u; } }

  // ------------------------------------------------------------------ photos
  async function decode(file) {
    if (window.createImageBitmap) { try { return await createImageBitmap(file); } catch (e) { /* fall back */ } }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }
  async function shrink(src, max, quality) {
    const w0 = src.width, h0 = src.height;
    const k = Math.min(1, max / Math.max(w0, h0));
    const w = Math.max(1, Math.round(w0 * k)), h = Math.max(1, Math.round(h0 * k));
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, w, h);
    g.drawImage(src, 0, 0, w, h);
    const blob = await new Promise((res) => c.toBlob(res, "image/jpeg", quality));
    c.width = c.height = 0;   // frees the memory right away on iPhones
    if (!blob) throw new Error("Couldn't read that picture.");
    return blob;
  }
  // A picture from the camera, the photo library or a file, made small enough to keep and sync.
  async function makePhoto(file) {
    const img = await decode(file);
    const blob = await shrink(img, 1600, 0.84);
    const thumb = await shrink(img, 400, 0.78);
    if (img.close) img.close();
    return { id: rid(), blob, thumb, uploaded: false, added: Date.now() };
  }
  async function thumbFrom(blob) { const img = await decode(blob); const t = await shrink(img, 400, 0.78); if (img.close) img.close(); return t; }

  return { rid, TYPES, STATUSES, statusOf, blank, stamp, merge, fold, where, locationText, matches, cleanUrl, host, makePhoto, thumbFrom };
})();
if (typeof module !== "undefined") module.exports = Model;
