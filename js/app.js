// Pocket Trips: the screens. Hash routes: #/ list, #/e/<id> an entry, #/edit/<id>, #/new/<kind>[/<destination id>], #/settings
"use strict";
(() => {
  const VERSION = "1.0.0";
  const $app = document.getElementById("app");
  const $overlay = document.getElementById("overlay");

  // ------------------------------------------------------------------ little helpers
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === "class") el.className = v;
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else if (k === "value") el.value = v;
      else if (k === "checked") el.checked = !!v;
      else el.setAttribute(k, v === true ? "" : v);
    }
    const add = (k) => { if (k == null || k === false) return; if (Array.isArray(k)) k.forEach(add); else el.append(k instanceof Node ? k : String(k)); };
    kids.forEach(add);
    return el;
  }
  // Puts a screen's parts on the page (lists inside are flattened; empty parts are skipped).
  function fill(...kids) { $app.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false)); }
  function put(el, ...kids) { el.replaceChildren(...kids.flat(Infinity).filter((k) => k != null && k !== false)); }
  let toastT;
  function toast(msg, ms = 2600) { const t = document.getElementById("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove("show"), ms); }
  const go = (hash) => { if (location.hash === hash) render(); else location.hash = hash; };
  const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
  function ago(t) {
    if (!t) return "";
    const m = Math.round((Date.now() - t) / 60000);
    if (m < 1) return "just now"; if (m < 60) return m + " min ago";
    const hrs = Math.round(m / 60); if (hrs < 24) return hrs + (hrs === 1 ? " hour ago" : " hours ago");
    return fmtDate(t);
  }
  const KIND = { place: { one: "Destination", icon: "🌍" }, activity: { one: "Thing to do", icon: "🎟️" } };

  // ------------------------------------------------------------------ settings on this device
  const prefs = Object.assign({ title: "Our Trips", fs: "large", theme: "system", installHidden: false, sort: "recent" }, (() => { try { return JSON.parse(localStorage.getItem("trips.prefs")) || {}; } catch (e) { return {}; } })());
  const savePrefs = () => { localStorage.setItem("trips.prefs", JSON.stringify(prefs)); applyPrefs(); };
  const darkQ = window.matchMedia("(prefers-color-scheme: dark)");
  function applyPrefs() {
    const r = document.documentElement;
    r.classList.remove("fs-normal", "fs-large", "fs-xl");
    r.classList.add("fs-" + prefs.fs);
    r.classList.toggle("dark", prefs.theme === "dark" || (prefs.theme === "system" && darkQ.matches));
    document.title = prefs.title || "Pocket Trips";
  }
  darkQ.addEventListener && darkQ.addEventListener("change", applyPrefs);
  applyPrefs();

  // ------------------------------------------------------------------ data
  let entries = [];
  let byId = new Map();
  async function loadAll() {
    entries = await DB.all("entries");
    byId = new Map(entries.map((e) => [e.id, e]));
  }
  const live = () => entries.filter((e) => !e.deleted);
  async function save(rec) {
    Model.stamp(rec);
    await DB.put("entries", rec);
    const i = entries.findIndex((e) => e.id === rec.id);
    if (i >= 0) entries[i] = rec; else entries.push(rec);
    byId.set(rec.id, rec);
    Sync.kick();
  }
  const childrenOf = (id) => live().filter((e) => e.kind === "activity" && e.placeId === id).sort((a, b) => a.name.localeCompare(b.name));
  function allTypes() {
    const n = new Map(Model.TYPES.map((t) => [t, 0]));
    for (const e of live()) for (const t of e.types || []) n.set(t, (n.get(t) || 0) + 1);
    return n;
  }

  // Photos are shown from the device's own copy; a photo still on its way from another device shows ⏳.
  const urls = new Map();
  async function photoUrl(id, full) {
    const key = id + (full ? ":f" : ":t");
    if (urls.has(key)) return urls.get(key);
    const p = await DB.get("photos", id);
    if (!p) return null;
    const u = URL.createObjectURL(full ? p.blob : p.thumb || p.blob);
    urls.set(key, u);
    return u;
  }
  function photoImg(id, cls, full) {
    const img = h("img", { class: cls, alt: "", loading: "lazy" });
    photoUrl(id, full).then((u) => { if (u) img.src = u; else { img.alt = "⏳"; img.title = "This photo is still on its way from another device."; } });
    return img;
  }

  // ------------------------------------------------------------------ list
  const ui = { q: "", kind: "all", types: new Set(), countries: new Set(), statuses: new Set(), fav: false, open: false };
  let listScroll = 0;
  const filtering = () => ui.types.size || ui.countries.size || ui.statuses.size || ui.fav;
  function results() {
    let list = live().filter((e) => (ui.kind === "all" || e.kind === ui.kind) && Model.matches(e, ui.q, byId));
    if (ui.types.size) list = list.filter((e) => (e.types || []).some((t) => ui.types.has(t)));
    if (ui.countries.size) list = list.filter((e) => ui.countries.has(Model.where(e, byId).country || "—"));
    if (ui.statuses.size) list = list.filter((e) => ui.statuses.has(e.status || "dream"));
    if (ui.fav) list = list.filter((e) => e.fav);
    const name = (a, b) => (a.name || "").localeCompare(b.name || "");
    if (prefs.sort === "az") list.sort(name);
    else if (prefs.sort === "place") list.sort((a, b) => { const x = Model.where(a, byId), y = Model.where(b, byId); return (x.country || "~").localeCompare(y.country || "~") || (x.city || "~").localeCompare(y.city || "~") || name(a, b); });
    else list.sort((a, b) => (b.created || 0) - (a.created || 0));
    return list;
  }
  function chipRow(values, set, label) {
    return h("div", { class: "chips" }, values.map(([v, n]) => h("button", { class: "chip" + (set.has(v) ? " on" : ""), "aria-pressed": set.has(v) ? "true" : "false",
      onclick: () => { set.has(v) ? set.delete(v) : set.add(v); renderList(); } }, (label ? label(v) : v) + (n != null ? "  " + n : ""))));
  }
  function syncLine() {
    const s = Sync.state();
    let text;
    if (!s.on) text = "☁️ Sync off";
    else if (s.busy) text = "🔄 Syncing…";
    else if (s.error) text = "⚠️ Not synced";
    else text = "✓ Synced " + ago(s.last);
    return h("button", { class: "syncdot", id: "syncdot", onclick: () => go("#/settings"), title: s.error || "" }, text);
  }
  function card(e) {
    const w = Model.locationText(e, byId);
    const place = e.kind === "activity" && e.placeId && byId.get(e.placeId);
    const kids = e.kind === "place" ? childrenOf(e.id).length : 0;
    const st = Model.statusOf(e.status);
    return h("button", { class: "card", onclick: () => { listScroll = window.scrollY; go("#/e/" + e.id); } },
      e.photos && e.photos.length ? photoImg(e.photos[0], "pic") : h("div", { class: "pic" }, KIND[e.kind].icon),
      h("div", { class: "body" },
        h("div", { class: "kindtag" }, KIND[e.kind].icon + " " + KIND[e.kind].one, e.fav ? "  ★" : "", e._conflicts ? "  ⚠️" : ""),
        h("div", { class: "name" }, e.name || "Untitled"),
        w ? h("div", { class: "where" }, "📍 " + w) : null,
        place && !place.deleted ? h("div", { class: "where" }, "Part of " + (place.name || "a destination")) : null,
        h("div", { class: "chips" },
          h("span", { class: "chip small" }, st.icon + " " + st.label),
          (e.types || []).slice(0, 4).map((t) => h("span", { class: "chip small" }, t)),
          kids ? h("span", { class: "chip small" }, kids + (kids === 1 ? " thing to do" : " things to do")) : null)));
  }
  function renderList() {
    const all = live();
    const counts = (f) => { const m = new Map(); for (const e of all) for (const v of f(e)) m.set(v, (m.get(v) || 0) + 1); return m; };
    const typeCounts = [...counts((e) => e.types || []).entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    for (const t of ui.types) if (!typeCounts.some(([v]) => v === t)) typeCounts.push([t, 0]);
    const countryCounts = [...counts((e) => [Model.where(e, byId).country || "—"]).entries()].sort((a, b) => a[0].localeCompare(b[0]));
    const statusCounts = Model.STATUSES.map((s) => [s.id, all.filter((e) => (e.status || "dream") === s.id).length]).filter(([, n]) => n);
    const list = results();
    const nF = ui.types.size + ui.countries.size + ui.statuses.size + (ui.fav ? 1 : 0);
    const iOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
    const standalone = navigator.standalone || window.matchMedia("(display-mode: standalone)").matches;

    const search = h("input", { type: "search", placeholder: "Search places, activities, notes…", value: ui.q, "aria-label": "Search",
      oninput: (ev) => { ui.q = ev.target.value; const pos = ev.target.selectionStart; renderList(); const s = $app.querySelector(".search input"); s.focus(); try { s.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } } });

    fill(
      h("div", { class: "top" }, h("h1", null, prefs.title || "Our Trips"), syncLine(), h("button", { class: "iconbtn", "aria-label": "Settings", onclick: () => go("#/settings") }, "⚙️")),
      iOS && !standalone && !prefs.installHidden ? h("div", { class: "box warn" },
        h("b", null, "Add this app to your Home Screen"),
        h("div", null, "Tap the Share button ", h("b", null, "⬆︎"), " at the bottom of Safari, then ", h("b", null, "Add to Home Screen"), ". Then always open it from its icon, so your trips stay safe on this phone."),
        h("button", { class: "link", onclick: () => { prefs.installHidden = true; savePrefs(); renderList(); } }, "Hide this")) : null,
      installPrompt && !standalone ? h("div", { class: "box" }, h("div", { class: "row spread" }, h("span", null, "Put Pocket Trips on this computer like a regular app."),
        h("button", { class: "primary", onclick: async () => { installPrompt.prompt(); await installPrompt.userChoice; installPrompt = null; renderList(); } }, "Install app"))) : null,
      h("div", { class: "search" }, search),
      h("div", { class: "seg", role: "tablist" }, [["all", "Everything"], ["place", "🌍 Destinations"], ["activity", "🎟️ Things to do"]].map(([k, l]) =>
        h("button", { class: ui.kind === k ? "on" : "", role: "tab", "aria-selected": ui.kind === k ? "true" : "false", onclick: () => { ui.kind = k; renderList(); } }, l))),
      all.length ? h("div", { class: "row spread" },
        h("button", { class: "link", onclick: () => { ui.open = !ui.open; renderList(); } }, (ui.open ? "▾ Hide filters" : "▸ Filter by activity, country…") + (nF ? ` (${nF} on)` : "")),
        nF ? h("button", { class: "link", onclick: () => { ui.types.clear(); ui.countries.clear(); ui.statuses.clear(); ui.fav = false; renderList(); } }, "Clear filters") : null) : null,
      ui.open && all.length ? h("div", { class: "filters" },
        typeCounts.length ? [h("h3", null, "Type of activity"), chipRow(typeCounts, ui.types)] : null,
        h("h3", null, "Country"), chipRow(countryCounts, ui.countries, (v) => (v === "—" ? "No country" : v)),
        h("h3", null, "Status"), chipRow(statusCounts, ui.statuses, (v) => { const s = Model.statusOf(v); return s.icon + " " + s.label; }),
        h("h3", null, "Other"), h("div", { class: "chips" }, h("button", { class: "chip" + (ui.fav ? " on" : ""), onclick: () => { ui.fav = !ui.fav; renderList(); } }, "★ Favourites only")),
        h("h3", null, "Sort"), h("div", { class: "chips" }, [["recent", "Newest first"], ["az", "Name A–Z"], ["place", "By country & city"]].map(([k, l]) =>
          h("button", { class: "chip" + (prefs.sort === k ? " on" : ""), onclick: () => { prefs.sort = k; savePrefs(); renderList(); } }, l)))) : null,
      !all.length ? h("div", { class: "empty" }, h("div", { class: "big" }, "🧳"), h("h2", null, "Start your trip list"),
        h("p", null, "Add places you'd like to go, and things you'd like to do there. Each one can have photos, links and notes."),
        h("div", { class: "row", style: "justify-content:center" }, h("button", { class: "primary", onclick: () => go("#/new/place") }, "🌍 Add a destination"), h("button", { onclick: () => go("#/new/activity") }, "🎟️ Add a thing to do")),
        !Sync.on() ? h("p", { class: "hint" }, "Already using this on another phone or computer? ", h("a", { href: "#/settings" }, "Set up sync"), " to bring everything here.") : null)
        : h("div", { class: "count" }, list.length === all.length && !ui.q && ui.kind === "all" ? `${all.length} saved` : `${list.length} of ${all.length} shown`),
      all.length && !list.length ? h("div", { class: "empty" }, "Nothing matches. Try fewer words or filters.") : null,
      h("div", { class: "list" }, list.map(card)),
      h("button", { class: "primary fab", onclick: addSheet }, "＋ Add"));
  }
  function sheet(...kids) {
    const close = () => { $overlay.hidden = true; $overlay.replaceChildren(); };
    const s = h("div", { class: "sheet", onclick: (ev) => { if (ev.target === s) close(); } }, h("div", { class: "panel" }, ...kids.map((k) => (typeof k === "function" ? k(close) : k))));
    $overlay.replaceChildren(s);
    $overlay.hidden = false;
    return close;
  }
  function addSheet(placeId) {
    placeId = typeof placeId === "string" ? placeId : "";
    sheet(h("h2", { style: "margin-top:.2rem" }, "What would you like to add?"),
      (close) => h("button", { onclick: () => { close(); go("#/new/place"); } }, "🌍  A destination", h("div", { class: "hint" }, "A city, region, country, island…")),
      (close) => h("button", { onclick: () => { close(); go("#/new/activity" + (placeId ? "/" + placeId : "")); } }, "🎟️  A thing to do", h("div", { class: "hint" }, "A tour, restaurant, hike, show, museum…")),
      (close) => h("button", { onclick: close, style: "text-align:center" }, "Cancel"));
  }

  // ------------------------------------------------------------------ one entry
  function viewer(ids, start) {
    let i = start;
    const img = h("img", { alt: "" });
    const n = h("div", { class: "n" });
    const show = () => { photoUrl(ids[i], true).then((u) => { img.src = u || ""; }); n.textContent = ids.length > 1 ? `${i + 1} of ${ids.length}` : ""; };
    const step = (d) => { i = (i + d + ids.length) % ids.length; show(); };
    const close = () => { document.removeEventListener("keydown", key); $overlay.hidden = true; $overlay.replaceChildren(); };
    const key = (e) => { if (e.key === "Escape") close(); else if (e.key === "ArrowLeft") step(-1); else if (e.key === "ArrowRight") step(1); };
    let x0 = null;
    const v = h("div", { class: "viewer", ontouchstart: (e) => { x0 = e.touches[0].clientX; }, ontouchend: (e) => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 50 && ids.length > 1) step(dx < 0 ? 1 : -1); } },
      img, n, h("button", { class: "x", "aria-label": "Close", onclick: close }, "✕"),
      ids.length > 1 ? [h("button", { class: "prev", "aria-label": "Previous photo", onclick: () => step(-1) }, "‹"), h("button", { class: "next", "aria-label": "Next photo", onclick: () => step(1) }, "›")] : null);
    document.addEventListener("keydown", key);
    $overlay.replaceChildren(v); $overlay.hidden = false;
    show();
  }
  function gallery(ids) {
    if (!ids.length) return null;
    let cur = 0;
    const main = photoImg(ids[0], "main", true);
    main.addEventListener("click", () => viewer(ids, cur));
    const thumbs = ids.map((id, i) => { const t = photoImg(id, i ? "" : "on"); t.addEventListener("click", () => { cur = i; photoUrl(id, true).then((u) => { if (u) main.src = u; }); thumbs.forEach((x, j) => x.classList.toggle("on", j === i)); }); return t; });
    return h("div", { class: "gallery" }, main, ids.length > 1 ? h("div", { class: "strip" }, thumbs) : null);
  }
  function conflictBox(e) {
    const other = e._conflicts && e._conflicts[e._conflicts.length - 1];
    if (!other) return null;
    const diff = [];
    const lab = { name: "Name", city: "City", region: "State / region", country: "Country", notes: "Notes", bestTime: "Best time to go", cost: "Rough cost", status: "Status" };
    for (const [f, l] of Object.entries(lab)) if ((other[f] || "") !== (e[f] || "")) diff.push(h("div", null, h("b", null, l + ": "), f === "status" ? Model.statusOf(other[f]).label : other[f] || "(empty)"));
    if (JSON.stringify(other.types || []) !== JSON.stringify(e.types || [])) diff.push(h("div", null, h("b", null, "Activity types: "), (other.types || []).join(", ") || "(none)"));
    if (JSON.stringify(other.links || []) !== JSON.stringify(e.links || [])) diff.push(h("div", null, h("b", null, "Links: "), (other.links || []).length + " link(s)"));
    if (JSON.stringify(other.photos || []) !== JSON.stringify(e.photos || [])) diff.push(h("div", null, h("b", null, "Photos: "), (other.photos || []).length + " photo(s)"));
    return h("div", { class: "box warn" },
      h("b", null, "⚠️ This was changed on two devices at the same time."),
      h("div", null, "What you see below is one version. The other version had:"),
      h("div", { class: "conflict-other" }, diff.length ? diff : "The same details."),
      h("div", { class: "row", style: "margin-top:.6rem" },
        h("button", { onclick: async () => { e._conflicts = e._conflicts.filter((c) => c !== other); if (!e._conflicts.length) delete e._conflicts; await save(e); render(); toast("Kept this version"); } }, "Keep what's below"),
        h("button", { onclick: async () => { const keep = { ...e }; for (const [k, val] of Object.entries(other)) if (k !== "_v" && k !== "updated") keep[k] = val; keep._conflicts = e._conflicts.filter((c) => c !== other); if (!keep._conflicts.length) delete keep._conflicts; await save(keep); render(); toast("Switched to the other version"); } }, "Use the other version")));
  }
  function renderEntry(id) {
    const e = byId.get(id);
    if (!e || e.deleted) { fill(h("div", { class: "top" }, h("button", { onclick: () => go("#/") }, "‹ Back")), h("div", { class: "empty" }, "This one has been deleted.")); return; }
    const w = Model.locationText(e, byId);
    const place = e.kind === "activity" && e.placeId ? byId.get(e.placeId) : null;
    const st = Model.statusOf(e.status);
    const facts = [];
    if (e.bestTime) facts.push(h("dt", null, "Best time"), h("dd", null, e.bestTime));
    if (e.cost) facts.push(h("dt", null, "Rough cost"), h("dd", null, e.cost));
    facts.push(h("dt", null, "Added"), h("dd", null, fmtDate(e.created || e.updated)));
    const kids = e.kind === "place" ? childrenOf(e.id) : [];
    fill(
      h("div", { class: "top" }, h("button", { onclick: () => history.length > 1 ? history.back() : go("#/") }, "‹ Back"), h("div", { class: "grow" }),
        h("button", { class: "star", "aria-label": e.fav ? "Remove from favourites" : "Add to favourites", title: "Favourite", onclick: async () => { e.fav = !e.fav; await save(e); render(); } }, e.fav ? "★" : "☆"),
        h("button", { class: "primary", onclick: () => go("#/edit/" + e.id) }, "✏️ Edit")),
      conflictBox(e),
      gallery(e.photos || []),
      h("div", { class: "kindtag" }, KIND[e.kind].icon + " " + KIND[e.kind].one),
      h("div", { class: "title" }, e.name || "Untitled"),
      w ? h("div", { class: "meta" }, "📍 " + w) : null,
      place && !place.deleted ? h("div", { class: "meta" }, "Part of ", h("a", { href: "#/e/" + place.id }, "🌍 " + (place.name || "a destination"))) : null,
      h("div", { class: "chips" }, h("span", { class: "chip small" }, st.icon + " " + st.label),
        (e.types || []).map((t) => h("button", { class: "chip", title: "Show everything with this type", onclick: () => { ui.types = new Set([t]); ui.open = true; go("#/"); } }, t))),
      h("dl", { class: "facts" }, facts),
      e.notes ? [h("h2", null, "Notes"), h("div", { class: "notes" }, e.notes)] : null,
      (e.links || []).length ? [h("h2", null, "Links"), h("div", { class: "links" }, e.links.map((l) =>
        h("a", { class: "linkbtn", href: Model.cleanUrl(l.url), target: "_blank", rel: "noopener noreferrer" }, h("span", null, "🔗"), h("span", { class: "grow" }, h("div", { class: "l" }, l.label || Model.host(l.url)), h("div", { class: "h" }, l.label ? Model.host(l.url) : Model.cleanUrl(l.url).replace(/^https?:\/\/(www\.)?/, "").slice(0, 80))), h("span", null, "↗"))))] : null,
      e.kind === "place" ? [h("h2", null, `Things to do here (${kids.length})`),
        h("div", { class: "list" }, kids.map(card)),
        h("button", { style: "margin-top:.7rem;width:100%", onclick: () => go("#/new/activity/" + e.id) }, "＋ Add a thing to do here")] : null,
      h("div", { class: "actions" },
        h("button", { onclick: () => go("#/edit/" + e.id) }, "✏️ Edit"),
        h("button", { class: "danger", onclick: async () => {
          const msg = e.kind === "place" && kids.length ? `Delete “${e.name || "Untitled"}”? Its ${kids.length} thing(s) to do will be kept.` : `Delete “${e.name || "Untitled"}”?`;
          if (!confirm(msg)) return;
          e.deleted = true; await save(e); toast("Deleted"); go("#/");
        } }, "🗑 Delete")));
    window.scrollTo(0, 0);
  }

  // ------------------------------------------------------------------ adding and editing
  let editing = null;   // { rec, isNew, timer }
  const hasContent = (r) => r.name.trim() || r.notes.trim() || r.photos.length || r.links.some((l) => l.url.trim()) || r.city.trim() || r.country.trim();
  async function flush() {
    if (!editing) return;
    clearTimeout(editing.timer);
    const { rec } = editing;
    rec.links = rec.links.filter((l) => l.url.trim() || l.label.trim());
    if (editing.isNew && !hasContent(rec)) return;
    if (!editing.dirty) return;
    editing.dirty = false;
    editing.isNew = false;
    await save(rec);
  }
  function dirty() { editing.dirty = true; clearTimeout(editing.timer); editing.timer = setTimeout(() => { const e = editing; if (e && (!e.isNew || hasContent(e.rec))) { e.dirty = false; e.isNew = false; save(e.rec); } }, 700); }
  async function leaveEdit(to) {
    const r = editing && editing.rec;
    await flush();
    editing = null;
    if (to) return go(to);
    go(r && byId.has(r.id) && !byId.get(r.id).deleted ? "#/e/" + r.id : "#/");
  }
  async function addPhotos(files) {
    if (!editing) return;
    const ed = editing;
    const list = [...files].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp|gif)$/i.test(f.name || ""));
    if (!list.length) return;
    toast(list.length === 1 ? "Adding the photo…" : `Adding ${list.length} photos…`, 8000);
    let bad = 0;
    for (const f of list) {
      try { const p = await Model.makePhoto(f); await DB.put("photos", p); ed.rec.photos.push(p.id); } catch (e) { bad++; }
    }
    toast(bad ? `${bad} picture(s) couldn't be read.` : "Added");
    if (editing === ed) { dirty(); renderEdit(); }
  }
  function startEdit(route) {
    if (route.kind === "new") {
      editing = { rec: Model.blank(route.k === "activity" ? "activity" : "place", route.place), isNew: true, dirty: true };
      if (route.place && byId.get(route.place)) { const p = byId.get(route.place); editing.rec.status = p.status || "dream"; }
    } else {
      const e = byId.get(route.id);
      if (!e) return go("#/");
      editing = { rec: JSON.parse(JSON.stringify({ ...e, _conflicts: undefined })), isNew: false, dirty: false };
      if (e._conflicts) editing.rec._conflicts = e._conflicts;
      editing.rec.photos = editing.rec.photos || []; editing.rec.links = editing.rec.links || []; editing.rec.types = editing.rec.types || [];
    }
    renderEdit(true);
  }
  function renderEdit(first) {
    const r = editing.rec;
    const set = (f) => (ev) => { r[f] = ev.target.value; dirty(); };
    const field = (label, f, ph, extra = {}) => h("label", { class: "field" }, h("span", null, label), h("input", { type: "text", value: r[f], placeholder: ph, oninput: set(f), ...extra }));
    const countries = [...new Set(live().map((e) => e.country).filter(Boolean))].sort();
    const places = live().filter((e) => e.kind === "place" && e.id !== r.id).sort((a, b) => (a.name || "").localeCompare(b.name || ""));
    const types = [...allTypes().keys()];
    for (const t of r.types) if (!types.includes(t)) types.push(t);
    const fileIn = h("input", { type: "file", accept: "image/*", multiple: true, hidden: true, onchange: (ev) => { addPhotos(ev.target.files); ev.target.value = ""; } });
    const newType = h("input", { type: "text", placeholder: "Your own type, like “Wineries”", onkeydown: (ev) => { if (ev.key === "Enter") { ev.preventDefault(); addType(); } } });
    const addType = () => { const t = newType.value.trim(); if (!t) return; const same = types.find((x) => x.toLowerCase() === t.toLowerCase()) || t; if (!r.types.includes(same)) r.types.push(same); dirty(); renderEdit(); };
    const isNewKind = editing.isNew;
    const y = window.scrollY;
    fill(
      h("div", { class: "top" },
        editing.isNew && !hasContent(r) ? h("button", { onclick: () => { if (hasContent(r) && !confirm("Throw away this new one?")) return; clearTimeout(editing.timer); const id = r.id; editing = null; if (byId.has(id)) { const e = byId.get(id); e.deleted = true; save(e); } return history.length > 1 ? history.back() : go("#/"); } }, "Cancel") : null,
        h("div", { class: "grow" }), h("button", { class: "primary", onclick: () => leaveEdit() }, "Done")),
      h("h1", { class: "sub" }, (isNewKind ? "New " : "Edit ") + KIND[r.kind].one.toLowerCase()),
      h("div", { class: "seg" }, ["place", "activity"].map((k) => h("button", { class: r.kind === k ? "on" : "", onclick: () => { r.kind = k; if (k === "place") r.placeId = ""; dirty(); renderEdit(); } }, KIND[k].icon + " " + KIND[k].one))),
      field("Name", "name", r.kind === "place" ? "e.g. Lisbon, or Maui" : "e.g. Sunset sailing trip", { autofocus: first && isNewKind ? true : null }),
      r.kind === "activity" ? h("label", { class: "field" }, h("span", null, "Part of which destination?"),
        h("select", { onchange: (ev) => { r.placeId = ev.target.value; dirty(); renderEdit(); } },
          h("option", { value: "" }, "None, it stands on its own"),
          places.map((p) => { const o = h("option", { value: p.id }, (p.name || "Untitled") + (p.country ? " (" + p.country + ")" : "")); if (p.id === r.placeId) o.selected = true; return o; })),
        r.placeId ? h("div", { class: "hint" }, "Leave the place below empty to use the destination's.") : null) : null,
      h("h2", null, "Where"),
      field("City or area", "city", r.kind === "place" ? "e.g. Lisbon" : "e.g. Sintra"),
      field("State or region", "region", "e.g. Algarve, or Florida"),
      h("label", { class: "field" }, h("span", null, "Country"), h("input", { type: "text", value: r.country, placeholder: "e.g. Portugal", list: "countries", oninput: set("country") }), h("datalist", { id: "countries" }, countries.map((c) => h("option", { value: c })))),
      h("h2", null, "Photos"),
      h("div", { class: "photos-edit" },
        r.photos.map((id, i) => h("div", { class: "ph" }, photoImg(id), i === 0 ? h("span", { class: "cover" }, "Cover") : h("button", { class: "front", title: "Make this the cover photo", onclick: () => { r.photos.splice(i, 1); r.photos.unshift(id); dirty(); renderEdit(); } }, "Make cover"),
          h("button", { "aria-label": "Remove photo", onclick: () => { if (!confirm("Remove this photo?")) return; r.photos.splice(i, 1); dirty(); renderEdit(); } }, "✕"))),
        h("button", { class: "addph", onclick: () => fileIn.click() }, h("b", null, "＋"), "Add photos")),
      fileIn,
      h("div", { class: "hint" }, "On a phone you can take a picture or pick from your photos. On a computer you can also paste or drag pictures here."),
      h("h2", null, "Links"),
      r.links.map((l, i) => h("div", { class: "linkrow" },
        h("input", { type: "url", inputmode: "url", value: l.url, placeholder: "Paste a web address", "aria-label": "Web address", oninput: (ev) => { l.url = ev.target.value; dirty(); } }),
        h("button", { class: "rm danger", "aria-label": "Remove link", onclick: () => { r.links.splice(i, 1); dirty(); renderEdit(); } }, "✕"),
        h("input", { type: "text", value: l.label, placeholder: "What is it? e.g. Hotel, Tour booking (optional)", "aria-label": "Link name", oninput: (ev) => { l.label = ev.target.value; dirty(); } }))),
      h("button", { onclick: () => { r.links.push({ url: "", label: "" }); renderEdit(); const ins = $app.querySelectorAll(".linkrow input[type=url]"); if (ins.length) ins[ins.length - 1].focus(); } }, "＋ Add a link"),
      h("h2", null, "Type of activity"),
      h("div", { class: "hint" }, "Tap all that fit. These are what you can filter by later."),
      h("div", { class: "chips" }, types.map((t) => h("button", { class: "chip" + (r.types.includes(t) ? " on" : ""), "aria-pressed": r.types.includes(t) ? "true" : "false",
        onclick: () => { const i = r.types.indexOf(t); i >= 0 ? r.types.splice(i, 1) : r.types.push(t); dirty(); renderEdit(); } }, t))),
      h("div", { class: "row", style: "margin-top:.5rem" }, h("div", { class: "grow" }, newType), h("button", { onclick: addType }, "Add")),
      h("h2", null, "Status"),
      h("div", { class: "chips" }, Model.STATUSES.map((s) => h("button", { class: "chip" + (r.status === s.id ? " on" : ""), onclick: () => { r.status = s.id; dirty(); renderEdit(); } }, s.icon + " " + s.label))),
      h("div", { class: "chips", style: "margin-top:.6rem" }, h("button", { class: "chip" + (r.fav ? " on" : ""), onclick: () => { r.fav = !r.fav; dirty(); renderEdit(); } }, r.fav ? "★ Favourite" : "☆ Mark as a favourite")),
      h("h2", null, "More details"),
      field("Best time to go", "bestTime", "e.g. Spring, or May to June"),
      field("Rough cost", "cost", "e.g. $150 a person"),
      h("label", { class: "field" }, h("span", null, "Notes"), h("textarea", { placeholder: "Anything worth remembering: who told you about it, tips, opening hours…", oninput: set("notes") }, r.notes)),
      h("div", { class: "actions" }, h("button", { class: "primary", onclick: () => leaveEdit() }, "Done"),
        !editing.isNew ? h("button", { class: "danger", onclick: async () => { if (!confirm(`Delete “${r.name || "Untitled"}”?`)) return; clearTimeout(editing.timer); const e = byId.get(r.id); editing = null; if (e) { e.deleted = true; await save(e); } toast("Deleted"); go("#/"); } }, "🗑 Delete") : null));
    if (first) { window.scrollTo(0, 0); if (isNewKind) { const n = $app.querySelector("input[type=text]"); n && n.focus(); } } else window.scrollTo(0, y);
  }
  // Pasting or dropping pictures while editing (computers).
  document.addEventListener("paste", (ev) => {
    if (!editing || !ev.clipboardData) return;
    const files = [...ev.clipboardData.files].filter((f) => /^image\//.test(f.type));
    if (files.length) { ev.preventDefault(); addPhotos(files); }
  });
  document.addEventListener("dragover", (ev) => { if (editing && ev.dataTransfer && [...ev.dataTransfer.types].includes("Files")) { ev.preventDefault(); $app.classList.add("drop"); } });
  document.addEventListener("dragleave", (ev) => { if (!ev.relatedTarget) $app.classList.remove("drop"); });
  document.addEventListener("drop", (ev) => { $app.classList.remove("drop"); if (editing && ev.dataTransfer && ev.dataTransfer.files.length) { ev.preventDefault(); addPhotos(ev.dataTransfer.files); } });

  // ------------------------------------------------------------------ backup
  async function exportBackup() {
    toast("Making the backup…", 10000);
    const keep = live().map((e) => { const c = { ...e }; delete c._conflicts; return c; });
    const files = [];
    const te = new TextEncoder();
    files.push({ name: "trips.json", data: te.encode(JSON.stringify({ app: "pocket-trips", format: 1, exported: new Date().toISOString(), entries: keep }, null, 1)) });
    const lines = [];
    const byPlace = (e) => (e.kind === "place" ? e.name : "");
    for (const e of [...keep].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "place" ? -1 : 1) || byPlace(a).localeCompare(byPlace(b)) || (a.name || "").localeCompare(b.name || ""))) {
      lines.push(`${KIND[e.kind].one.toUpperCase()}: ${e.name || "Untitled"}`);
      const w = Model.locationText(e, byId); if (w) lines.push("  Where: " + w);
      const p = e.placeId && byId.get(e.placeId); if (p) lines.push("  Part of: " + p.name);
      lines.push("  Status: " + Model.statusOf(e.status).label + (e.fav ? " (favourite)" : ""));
      if ((e.types || []).length) lines.push("  Types: " + e.types.join(", "));
      if (e.bestTime) lines.push("  Best time: " + e.bestTime);
      if (e.cost) lines.push("  Rough cost: " + e.cost);
      for (const l of e.links || []) lines.push("  Link: " + (l.label ? l.label + " - " : "") + Model.cleanUrl(l.url));
      if ((e.photos || []).length) lines.push("  Photos: " + e.photos.map((id) => `photos/${id}.jpg`).join(", "));
      if (e.notes) lines.push("  Notes: " + e.notes.replace(/\n/g, "\n         "));
      lines.push("");
    }
    files.push({ name: "trips.txt", data: te.encode(lines.join("\r\n")) });
    files.push({ name: "README.txt", data: te.encode("Pocket Trips backup, made " + new Date().toLocaleString() + ".\r\n\r\ntrips.txt lists everything in plain words. The photos folder has every photo.\r\nTo bring this back: Pocket Trips > Settings > Restore from a backup, and pick this zip file.\r\nRestoring never deletes anything.\r\n") });
    const ids = new Set(); for (const e of keep) for (const p of e.photos || []) ids.add(p);
    let missing = 0;
    for (const id of ids) { const p = await DB.get("photos", id); if (!p) { missing++; continue; } files.push({ name: `photos/${id}.jpg`, data: new Uint8Array(await p.blob.arrayBuffer()) }); }
    const name = `Pocket Trips backup ${new Date().toISOString().slice(0, 10)}.zip`;
    const blob = Zip.make(files);
    const file = new File([blob], name, { type: "application/zip" });
    const mobile = /iPhone|iPad|iPod|Android/.test(navigator.userAgent) || navigator.maxTouchPoints > 1;
    if (mobile && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); toast("Backup ready"); return; } catch (e) { if (e.name === "AbortError") { toast("Backup not saved"); return; } }
    }
    const a = h("a", { href: URL.createObjectURL(blob), download: name });
    document.body.append(a); a.click(); a.remove();
    toast(missing ? `Saved. ${missing} photo(s) were still on their way from another device.` : "Backup saved to your Downloads", 4000);
  }
  async function importBackup(file) {
    let items;
    try { items = await Zip.read(await file.arrayBuffer()); } catch (e) { alert(e.message || "That file couldn't be read."); return; }
    const main = items.find((i) => i.name === "trips.json");
    let data; try { data = JSON.parse(new TextDecoder().decode(main.data)); } catch (e) { data = null; }
    if (!data || data.app !== "pocket-trips") { alert("That file isn't a Pocket Trips backup."); return; }
    const incoming = (data.entries || []).filter((e) => e && e.id && !e.deleted);
    let add = 0, upd = 0;
    const plan = [];
    for (const r of incoming) {
      const cur = byId.get(r.id);
      const m = Model.merge(cur, r);
      if (!m.changed) continue;
      if (!cur || cur.deleted) add++; else upd++;
      plan.push(m.rec.deleted ? { ...r, _prev: m.rec._prev } : m.rec);
    }
    if (!plan.length) { alert("Everything in that backup is already here."); return; }
    if (!confirm(`Restore from this backup?\n\n${add} new, ${upd} updated.\nNothing will be deleted.`)) return;
    for (const it of items) {
      const mm = /^photos\/([0-9a-f]+)\.jpg$/.exec(it.name);
      if (!mm || (await DB.get("photos", mm[1]))) continue;
      const blob = new Blob([it.data], { type: "image/jpeg" });
      let thumb = blob; try { thumb = await Model.thumbFrom(blob); } catch (e) { /* use the full one */ }
      await DB.put("photos", { id: mm[1], blob, thumb, uploaded: false, added: Date.now() });
    }
    await DB.putMany("entries", plan);
    await loadAll();
    Sync.kick(500);
    toast(`Restored: ${add} new, ${upd} updated`, 4000);
    go("#/");
  }

  // ------------------------------------------------------------------ settings and sync setup
  let signin = null;   // { start, cancelled }
  function renderSettings() {
    const s = Sync.state();
    const custom = { clientId: "", clientSecret: "" };
    const needId = !Sync.hasBuiltInId() && !(window.TRIPS_CONFIG || {}).sealed;
    const idBox = (window.TRIPS_CONFIG || {}).sealed ? null : h("details", { open: needId ? true : null }, h("summary", null, "Google app ID" + (needId ? " (needed once)" : " (advanced)")),
      h("div", { class: "hint" }, needId ? "This copy of the app doesn't have a Google app ID built in. Paste the Client ID and secret from the Google Cloud setup." : "Only if you want to use a different Google app ID than the one built in."),
      h("label", { class: "field" }, h("span", null, "Client ID"), h("input", { type: "text", autocomplete: "off", oninput: (e) => { custom.clientId = e.target.value; } })),
      h("label", { class: "field" }, h("span", null, "Client secret"), h("input", { type: "text", autocomplete: "off", oninput: (e) => { custom.clientSecret = e.target.value; } })));
    const syncBox = h("div", { class: "box" });
    function drawSync() {
      const st = Sync.state();
      if (signin && signin.start) {
        const st0 = signin.start;
        put(syncBox, h("h3", { style: "margin-top:0" }, "Almost there"),
          h("ol", { class: "steps" },
            h("li", null, "Tap the button below. A Google page opens."),
            h("li", null, "Sign in with ", h("b", null, "the shared Google account"), "."),
            h("li", null, "Type this code when Google asks for it:"),
          ),
          h("div", { class: "code" }, st0.code),
          h("div", { class: "row" },
            h("a", { href: st0.url, target: "_blank", rel: "noopener", class: "linkbtn", style: "flex:1;justify-content:center", onclick: () => { try { navigator.clipboard.writeText(st0.code); toast("Code copied"); } catch (e) { /* ignore */ } } }, "Open the Google page ↗")),
          h("p", { class: "hint" }, "Then choose Allow, and come back to this app. It finishes on its own."),
          h("button", { class: "link", onclick: () => { signin.cancelled = true; signin = null; drawSync(); } }, "Cancel"));
        return;
      }
      if (st.on) {
        put(syncBox, h("h3", { style: "margin-top:0" }, "☁️ Sync is on"),
          h("div", null, st.email ? "Using the Google Drive of " + st.email + "." : "Using Google Drive."),
          h("div", { class: "hint" }, st.busy ? "Syncing now…" : st.error ? "⚠️ " + st.error : st.last ? "Last synced " + ago(st.last) + "." : ""),
          h("div", { class: "hint" }, "Everything syncs on its own when the app is open. Photos may take a minute to reach the other devices."),
          h("div", { class: "row", style: "margin-top:.6rem" },
            h("button", { class: "primary", disabled: st.busy || null, onclick: () => Sync.run() }, "Sync now"),
            h("button", { onclick: async () => { if (!confirm("Stop syncing on this device? Your trips stay on it.")) return; await Sync.signOut(); drawSync(); } }, "Turn off on this device")));
        return;
      }
      put(syncBox, h("h3", { style: "margin-top:0" }, "☁️ Share with your other devices"),
        h("p", null, "Sync keeps every phone and computer showing the same trips, photos included, through one Google Drive. Set it up once on each device, using the same Google account on all of them."),
        st.error ? h("p", { class: "hint" }, "⚠️ " + st.error) : null,
        idBox,
        h("button", { class: "primary", style: "margin-top:.6rem", onclick: async (ev) => {
          ev.target.disabled = true;
          try {
            const start = await Sync.signInStart(custom.clientId ? custom : null);
            signin = { start, cancelled: false };
            const me = signin;
            drawSync();
            const ok = await Sync.signInWait(start, () => me.cancelled);
            if (ok) { signin = null; toast("Sync is on"); drawSync(); }
          } catch (e) { signin = null; alert(e.message || String(e)); drawSync(); }
        } }, "Set up sync"));
    }
    drawSync();
    renderSettings.redraw = drawSync;
    const fileIn = h("input", { type: "file", accept: ".zip,application/zip", hidden: true, onchange: (ev) => { const f = ev.target.files[0]; ev.target.value = ""; if (f) importBackup(f); } });
    const opt = (k, val, label) => h("button", { class: "chip" + (prefs[k] === val ? " on" : ""), onclick: () => { prefs[k] = val; savePrefs(); renderSettings(); } }, label);
    fill(
      h("div", { class: "top" }, h("button", { onclick: () => go("#/") }, "‹ Back"), h("h1", null, "Settings")),
      h("h2", null, "Sync"), syncBox,
      h("h2", null, "Look"),
      h("label", { class: "field" }, h("span", null, "Name at the top"), h("input", { type: "text", value: prefs.title, placeholder: "Our Trips", oninput: (e) => { prefs.title = e.target.value; savePrefs(); } })),
      h("h3", null, "Text size"), h("div", { class: "chips" }, opt("fs", "normal", "Normal"), opt("fs", "large", "Large"), opt("fs", "xl", "Extra large")),
      h("h3", null, "Colours"), h("div", { class: "chips" }, opt("theme", "system", "Match my device"), opt("theme", "light", "Light"), opt("theme", "dark", "Dark")),
      h("h2", null, "Backup"),
      h("div", { class: "box" },
        h("p", { style: "margin-top:0" }, "Save everything, photos included, in one zip file you can keep anywhere."),
        h("div", { class: "row" }, h("button", { onclick: exportBackup }, "💾 Save a backup"), h("button", { onclick: () => fileIn.click() }, "📂 Restore from a backup")),
        h("div", { class: "hint", style: "margin-top:.4rem" }, "Restoring adds what's missing and never deletes anything."), fileIn),
      h("h2", null, "Put it on the Home Screen"),
      h("div", { class: "box" },
        h("p", { style: "margin-top:0" }, h("b", null, "iPhone: "), "open this page in Safari, tap Share ⬆︎, then Add to Home Screen."),
        h("p", { style: "margin-bottom:0" }, h("b", null, "Windows: "), "open this page in Microsoft Edge, click ⋯ at the top right, then Apps › Install this site as an app.")),
      h("p", { class: "hint", style: "margin-top:2rem;text-align:center" }, `Pocket Trips ${VERSION} · ${live().length} saved`));
  }

  // ------------------------------------------------------------------ routing
  function route() {
    const p = (location.hash || "#/").slice(2).split("/");
    if (p[0] === "e" && p[1]) return { kind: "entry", id: p[1] };
    if (p[0] === "edit" && p[1]) return { kind: "edit", id: p[1] };
    if (p[0] === "new") return { kind: "new", k: p[1] || "place", place: p[2] || "" };
    if (p[0] === "settings") return { kind: "settings" };
    return { kind: "list" };
  }
  let shown = null;
  let ready = false;   // false until the passcode is entered and the data is loaded: nothing else may draw before then
  async function render() {
    if (!ready) return;
    $overlay.hidden = true; $overlay.replaceChildren();
    const r = route();
    if (editing && r.kind !== "edit" && r.kind !== "new") { await flush(); editing = null; }
    if (r.kind === "entry") renderEntry(r.id);
    else if (r.kind === "edit" || r.kind === "new") { if (!editing || shown !== location.hash) startEdit(r); else renderEdit(); }
    else if (r.kind === "settings") renderSettings();
    else { renderList(); if (shown && shown !== "#/" && shown !== "") requestAnimationFrame(() => window.scrollTo(0, listScroll)); }
    shown = location.hash;
  }
  window.addEventListener("hashchange", render);

  // Another device's changes arrived: redraw, unless someone is typing.
  async function refresh() {
    if (!ready) return;
    await loadAll();
    const r = route();
    if (r.kind === "list" && document.activeElement && document.activeElement.type === "search") { renderList(); return; }
    if (r.kind === "list" || r.kind === "entry") { const y = window.scrollY; render(); requestAnimationFrame(() => window.scrollTo(0, y)); }
  }
  function onStatus() {
    if (!ready) return;
    const r = route();
    if (r.kind === "list") { const d = document.getElementById("syncdot"); if (d) d.replaceWith(syncLine()); }
    else if (r.kind === "settings" && renderSettings.redraw) renderSettings.redraw();
  }
  let installPrompt = null;
  window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; if (ready && route().kind === "list") renderList(); });
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flush(); });
  window.addEventListener("pagehide", () => { flush(); });

  // The family passcode, asked once on each device.
  async function passHash(code, salt) {
    const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(code.trim().toLowerCase()), "PBKDF2", false, ["deriveBits"]);
    const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode(salt), iterations: 300000 }, key, 256);
    return [...new Uint8Array(bits)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  // The Google app ID is locked with the passcode in config.js, so it isn't readable in the public code.
  async function unseal(code, salt) {
    const sealed = (window.TRIPS_CONFIG || {}).sealed;
    if (!sealed) return null;
    try {
      const raw = Uint8Array.from(atob(sealed), (c) => c.charCodeAt(0));
      const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(code.trim().toLowerCase()), "PBKDF2", false, ["deriveKey"]);
      const key = await crypto.subtle.deriveKey({ name: "PBKDF2", hash: "SHA-256", salt: new TextEncoder().encode("seal:" + salt), iterations: 300000 }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
      return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw.subarray(0, 12) }, key, raw.subarray(12))));
    } catch (e) { return null; }
  }
  function useUnsealed() {
    const cfg = window.TRIPS_CONFIG || {};
    if (cfg.clientId) return;
    try { const g = JSON.parse(localStorage.getItem("trips.gid")); if (g && g.clientId) { cfg.clientId = g.clientId; cfg.clientSecret = g.clientSecret || ""; } } catch (e) { /* ignore */ }
  }
  function locked() {
    const pc = (window.TRIPS_CONFIG || {}).passcode;
    return !!(pc && pc.hash) && localStorage.getItem("trips.unlocked") !== pc.hash;
  }
  function askPasscode() {
    return new Promise((done) => {
      const pc = window.TRIPS_CONFIG.passcode;
      const input = h("input", { type: "password", autocomplete: "current-password", placeholder: "Family passcode", "aria-label": "Family passcode" });
      const msg = h("p", { class: "hint" });
      const tryIt = async () => {
        msg.textContent = "Checking…";
        if ((await passHash(input.value, pc.salt)) === pc.hash) {
          const id = await unseal(input.value, pc.salt);
          if (id) localStorage.setItem("trips.gid", JSON.stringify(id));
          localStorage.setItem("trips.unlocked", pc.hash);
          done();
        }
        else { msg.textContent = "That's not it. Try again."; input.select(); }
      };
      input.addEventListener("keydown", (e) => { if (e.key === "Enter") tryIt(); });
      fill(h("div", { class: "empty" }, h("div", { class: "big" }, "🔒"), h("h2", null, "Pocket Trips"),
        h("p", null, "Enter the family passcode. You only need to do this once on this device."),
        input, h("button", { class: "primary", style: "margin-top:.8rem;width:100%", onclick: tryIt }, "Open"), msg));
      input.focus();
    });
  }

  (async () => {
    // A device unlocked before the ID was sealed (or with an older ID) asks once more.
    const pc0 = (window.TRIPS_CONFIG || {}).passcode;
    if (pc0 && window.TRIPS_CONFIG.sealed && localStorage.getItem("trips.sealedSeen") !== window.TRIPS_CONFIG.sealed) localStorage.removeItem("trips.unlocked");
    if (locked()) await askPasscode();
    if (window.TRIPS_CONFIG && window.TRIPS_CONFIG.sealed) localStorage.setItem("trips.sealedSeen", window.TRIPS_CONFIG.sealed);
    useUnsealed();
    // Unlocked, but the Google ID didn't open (an older copy of the page was cached): ask for the passcode once more.
    if (window.TRIPS_CONFIG.sealed && !window.TRIPS_CONFIG.clientId && window.TRIPS_CONFIG.passcode) {
      localStorage.removeItem("trips.unlocked");
      await askPasscode();
      useUnsealed();
    }
    try { await loadAll(); } catch (e) { fill(h("div", { class: "empty" }, h("h2", null, "This browser can't save data"), h("p", null, "Open Pocket Trips in Safari (iPhone) or Edge (Windows). Private browsing doesn't work."))); return; }
    DB.persist();
    ready = true;
    render();
    Sync.attach({ changed: refresh, status: onStatus, photos: () => { if (route().kind !== "edit" && route().kind !== "new") refresh(); } });
    if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
    setInterval(onStatus, 60000);
  })();
})();
