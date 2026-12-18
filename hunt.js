// Falsis liar hunt: real claims from the arena realm on the selected network.
// The visitor picks a claim, the browser downloads its published trace and
// recomputes every generation, the visitor spots the broken cell, builds the
// two-path proof and signs a real Challenge in Adena. Nothing is simulated.
(() => {
  "use strict";
  const F = window.Falsis, P = window.FALSIS_PRESETS;
  const $ = (id) => document.getElementById(id);
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sleep = (ms) => new Promise((r) => setTimeout(r, RM ? 0 : ms));
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const rnd = (n) => Math.floor(Math.random() * n);
  const COL = { bg: "#0B0F1A", dot: "#1a2238", mint: "#3CF2A6", mintD: "#1d6e53", pink: "#FF3D7F", sun: "#FFD23F", sky: "#4CC9FF", leaf: "#2b3657", ink: "#EEF2FF" };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => "&#" + c.charCodeAt(0) + ";");

  // ---------- views ----------
  const views = { hunt: $("view-hunt"), chain: $("console"), learn: $("view-learn") };
  function show(v) {
    for (const k in views) views[k].hidden = k !== v;
    document.querySelectorAll(".views button").forEach((b) => b.setAttribute("aria-current", b.dataset.view === v));
    window.scrollTo(0, 0);
    if (v === "hunt") redraw();
  }
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-view]"); if (b) { e.preventDefault(); show(b.dataset.view); } });
  $("home").onclick = (e) => { e.preventDefault(); show("hunt"); };
  const hp = new URLSearchParams(location.hash.slice(1));
  if (["net", "tab", "claim", "watch", "demo"].some((k) => hp.has(k))) show("chain");
  else if (location.hash === "#learn") show("learn");

  // ---------- sound (synthesised, no files) ----------
  let AC = null, sound = true;
  try { sound = localStorage.getItem("falsis-sound") !== "0"; } catch (e) { /* private mode */ }
  function ac() { if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; } } if (AC.state === "suspended") AC.resume(); return AC; }
  function tone(f, d, type, vol, when, slide) {
    if (!sound) return; const a = ac(); if (!a) return;
    const t = a.currentTime + (when || 0), o = a.createOscillator(), g = a.createGain();
    o.type = type || "square"; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(slide, t + d);
    g.gain.setValueAtTime(vol || 0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + d + 0.03);
  }
  const sfx = {
    tick: (p) => tone(260 + p * 900, 0.03, "square", 0.015),
    pop: () => tone(620, 0.07, "triangle", 0.06, 0, 990),
    arrive: () => tone(760, 0.06, "sine", 0.035, 0, 1150),
    bad: () => { tone(200, 0.28, "sawtooth", 0.07, 0, 70); tone(130, 0.32, "square", 0.04, 0.05, 60); },
    good: () => [523, 659, 784].forEach((f, i) => tone(f, 0.13, "triangle", 0.07, i * 0.07)),
    wrong: () => tone(160, 0.16, "square", 0.05, 0, 110),
    charge: (p) => tone(220 + p * 700, 0.05, "sine", 0.04),
    coin: (i) => { tone(988 + (i || 0) * 40, 0.08, "square", 0.04); tone(1319 + (i || 0) * 40, 0.12, "square", 0.04, 0.06); },
    win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.18, "triangle", 0.08, i * 0.09)),
    lose: () => [392, 330, 247].forEach((f, i) => tone(f, 0.2, "triangle", 0.06, i * 0.13)),
  };
  function paintSnd() { $("snd").setAttribute("aria-pressed", sound); $("sndw").style.display = sound ? "" : "none"; }
  $("snd").onclick = () => { sound = !sound; paintSnd(); try { localStorage.setItem("falsis-sound", sound ? "1" : "0"); } catch (e) { /* ignore */ } if (sound) sfx.pop(); };
  paintSnd();
  const buzz = (ms) => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) { /* ignore */ } };

  // ---------- watcher profile (real results only; per network and address) ----------
  let CH = null; // window.FalsisChain, set when app.js is ready
  const blank = () => ({ xp: 0, caught: 0, streak: 0, earned: 0 });
  let me = blank();
  const key = () => "falsis-hunter2:" + (CH ? CH.net() : "") + ":" + ((CH && CH.addr()) || "-");
  function loadMe() { me = blank(); try { Object.assign(me, JSON.parse(localStorage.getItem(key()) || "{}")); } catch (e) { /* private mode */ } renderMe(); }
  const save = () => { try { localStorage.setItem(key(), JSON.stringify(me)); } catch (e) { /* ignore */ } };
  const lvl = (xp) => Math.floor(xp / 100) + 1;
  function renderMe() {
    $("s-caught").textContent = me.caught; $("s-streak").textContent = me.streak + "×";
    $("s-earn").textContent = me.earned.toFixed(2); $("s-esc").textContent = claims.filter((c) => c.open).length;
    $("lv").textContent = "Level " + lvl(me.xp); $("xpn").textContent = (me.xp % 100) + " / 100 XP";
    $("xpb").style.width = (me.xp % 100) + "%";
  }
  function addXP(n, why) {
    const before = lvl(me.xp); me.xp += n; save(); renderMe();
    if (lvl(me.xp) > before) { setTimeout(() => { sfx.win(); toast("Level " + lvl(me.xp) + " watcher", "keep hunting", "ok").done(2600); }, 500); }
    else if (why) toast("+" + n + " XP", why, "ok").done(1800);
  }
  function countTo(el, from, to, ms, dp, pre) {
    pre = pre || "";
    const t0 = performance.now();
    const go = (t) => { const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3); el.textContent = pre + (from + (to - from) * e).toFixed(dp); if (p < 1) requestAnimationFrame(go); };
    if (RM) el.textContent = pre + to.toFixed(dp); else requestAnimationFrame(go);
  }

  // ---------- wallet balance (the connected Adena address, on the selected network) ----------
  let bal = null;
  async function refreshBal() {
    const a = CH && CH.addr(), w = $("wallet");
    if (!a) { bal = null; $("bal").textContent = "—"; w.title = "Connect Adena to see your GNOT on this network"; return null; }
    try { bal = await CH.balance(a); $("bal").textContent = (bal / 1e6).toFixed(3); w.title = a + " on " + CH.NETS[CH.net()].name; }
    catch (e) { $("bal").textContent = "?"; }
    return bal;
  }

  // ---------- block height + log ----------
  let height = 0;
  const paintBlk = () => { $("blk").textContent = height ? "#" + height.toLocaleString("en-US") : ""; };
  function log(html, cls, at) {
    const li = document.createElement("li"); li.className = cls || "info";
    li.innerHTML = (at ? '<span class="h">#' + at + "</span> " : "") + html; $("log").prepend(li);
    while ($("log").children.length > 30) $("log").lastChild.remove();
  }

  // ---------- toasts ----------
  function toast(title, sub, kind) {
    const el = document.createElement("div"); el.className = "toast " + (kind || "run");
    el.innerHTML = '<span class="ic"></span><div><b></b><small></small></div>';
    const api = {
      set(t, s, k) { el.querySelector("b").textContent = t; el.querySelector("small").textContent = s || ""; el.className = "toast " + (k || "run"); return api; },
      done(ms) { setTimeout(() => { el.classList.add("out"); setTimeout(() => el.remove(), 420); }, ms || 2000); return api; },
    };
    api.set(title, sub, kind); $("toasts").appendChild(el);
    while ($("toasts").children.length > 4) $("toasts").firstChild.remove();
    return api;
  }

  // ---------- claims from the realm ----------
  const PRE = { rpentomino: "R-pentomino", acorn: "Acorn", diehard: "Diehard", glider: "Glider", gosper: "Gosper gun" };
  function seedName(hex) { for (const k in PRE) if (P[k] && P[k].toLowerCase() === hex.toLowerCase()) return PRE[k]; return "custom seed"; }
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function avatar(cv, name) {
    const x = cv.getContext("2d"), h = hashStr(name); x.fillStyle = "#1a2238"; x.fillRect(0, 0, 5, 5);
    x.fillStyle = "hsl(" + (h % 360) + ",85%,62%)";
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if ((h >> (r * 3 + c)) & 1) { x.fillRect(c, r, 1, 1); x.fillRect(4 - c, r, 1, 1); }
  }
  function thumb(cv, b) {
    cv.width = cv.height = 24; const x = cv.getContext("2d"), im = x.createImageData(24, 24);
    for (let i = 0; i < 576; i++) { const k = (20 + Math.floor(i / 24)) * 64 + 20 + (i % 24), o = i * 4; if (b[k]) { im.data[o] = 60; im.data[o + 1] = 242; im.data[o + 2] = 166; } else { im.data[o] = 11; im.data[o + 1] = 15; im.data[o + 2] = 26; } im.data[o + 3] = 255; }
    x.putImageData(im, 0, 0);
  }

  let claims = [], gen = 0, loading = false;
  const left = (c) => c.info.deadline - height;
  function label(c) {
    const s = c.info.status;
    if (s === "slashed") return [c.mine ? "slashed by you" : "slashed", "slashed"];
    if (s === "final") return ["final", "final"];
    if (left(c) < 0) return ["window closed", "escaped"];
    return [left(c).toLocaleString("en-US") + " blocks left", "open"];
  }
  function paintCard(c) {
    const [t, cls] = label(c), st = c.el.querySelector(".st");
    st.textContent = t; st.className = "st " + cls;
    c.open = s_open(c);
    c.el.classList.toggle("done", !c.open);
    const tm = c.el.querySelector(".tm");
    if (c.open && c.opened) { tm.style.width = Math.max(2, left(c) / Math.max(1, c.info.deadline - c.opened) * 100) + "%"; c.el.classList.toggle("hot", left(c) < 60); }
  }
  const s_open = (c) => c.info.status === "open" && left(c) >= 0;
  function card(c) {
    const li = document.createElement("li"); li.className = "cl"; li.tabIndex = 0; li.setAttribute("role", "button"); li.setAttribute("aria-selected", "false");
    li.innerHTML = '<canvas width="64" height="64"></canvas><div><div class="who"><canvas class="av" width="5" height="5"></canvas><span></span></div><div class="meta"></div></div>' +
      '<div><div class="bond"></div><span class="st"></span></div><i class="tm" style="width:100%"></i>';
    li.querySelector(".who span").textContent = c.who;
    li.querySelector(".meta").textContent = "#" + c.id + " · " + c.seedName + " · " + c.info.gens + " gens";
    li.querySelector(".bond").textContent = c.bond;
    thumb(li.querySelector("canvas"), c.seed); avatar(li.querySelector(".av"), c.who);
    li.onclick = () => select(c); li.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(c); } };
    c.el = li; paintCard(c); return li;
  }
  async function readHeight() {
    try { const r = await fetch(CH.NETS[CH.net()].rpc + "/status").then((x) => x.json()); height = +r.result.sync_info.latest_block_height; paintBlk(); } catch (e) { /* keep last */ }
  }
  // load reads the realm home page (status, bond, proposer for the latest 25
  // claims) and ClaimInfo for each, then rebuilds the feed. Open claims first.
  async function load(quiet) {
    if (!CH || loading) return; loading = true;
    const g = ++gen, net = CH.net(), feed = $("feed");
    if (!quiet) { feed.innerHTML = '<li class="muted small" style="padding:10px">Reading ' + esc(CH.NETS[net].name) + "…</li>"; $("log").innerHTML = ""; }
    try {
      await readHeight();
      let home = "";
      try { home = await CH.qrender(""); } catch (e) { home = ""; }
      const rows = [...home.matchAll(/^\| \[(\d+)\]\([^)]*\) \| [^|]*\| (\d+) \| \d+ \| ([^|]+) \| ([^|]+) \|$/gm)];
      const infos = await Promise.all(rows.map((m) => CH.qeval("ClaimInfo(" + m[1] + ")").then(CH.parseInfo).catch(() => null)));
      if (g !== gen) return;
      const old = new Map(claims.map((c) => [c.id, c]));
      const next = [];
      rows.forEach((m, k) => {
        const info = infos[k]; if (!info) return;
        const id = +m[1], prev = old.get(id);
        const c = prev || { id, who: m[4].trim(), bond: m[3].trim(), seed: F.boardFromHex(info.seed), seedName: seedName(info.seed) };
        if (prev && quiet && prev.info.status !== info.status) log("#" + id + " is now <b>" + esc(info.status) + "</b>", info.status === "slashed" ? "bad" : "ok", info.height);
        if (!prev && quiet) { log("OpenClaim <b>#" + id + "</b> by " + esc(c.who) + " · bond " + esc(c.bond), "info", info.height); sfx.arrive(); }
        c.info = info; next.push(c);
      });
      claims = next;
      claims.sort((a, b) => (s_open(b) - s_open(a)) || b.id - a.id);
      if (!quiet || claims.some((c) => !c.el)) {
        feed.innerHTML = "";
        claims.forEach((c) => feed.appendChild(c.el || card(c)));
      }
      claims.forEach(paintCard);
      if (!claims.length) feed.innerHTML = '<li class="muted small" style="padding:10px">No claims on ' + esc(CH.NETS[net].name) + " yet.</li>";
      if (!quiet) {
        claims.slice(0, 8).reverse().forEach((c) => log("Claim <b>#" + c.id + "</b> by " + esc(c.who) + " · " + esc(c.bond) + " · " + esc(label(c)[0]), c.info.status === "slashed" ? "bad" : s_open(c) ? "info" : "ok"));
        log("Connected to " + esc(CH.NETS[net].chain) + " · realm " + esc(CH.PKG.replace(/^gno\.land\/r\/[^/]+/, "r/…")), "info", height);
      }
      renderMe(); intro();
      if (cur) { const c2 = claims.find((x) => x.id === cur.id); if (c2 && !busy) { cur = c2; head(); } }
    } catch (e) {
      if (g === gen && !quiet) feed.innerHTML = '<li class="muted small" style="padding:10px">Could not read the realm: ' + esc(e.message) + "</li>";
    } finally { loading = false; }
  }
  setInterval(() => { if (CH && !document.hidden && !views.hunt.hidden) { readHeight().then(() => { claims.forEach((c) => c.el && paintCard(c)); if (cur && !busy) head(); renderMe(); }); } }, 5000);
  setInterval(() => { if (CH && !document.hidden && !views.hunt.hidden && !busy) load(true); }, 20000);

  // details only the claim page has: trace URI, opening block, challenger
  async function details(c) {
    if (c.page && c.info.status === "open" && !c.reloaded) { /* refresh below */ }
    const page = await CH.qrender("claim/" + c.id);
    c.page = page;
    c.uri = (page.match(/\| Published trace \| (\S+) \|/) || [])[1] || "";
    c.opened = +((page.match(/\| Opened at block \| (\d+) \|/) || [])[1] || 0);
    c.fraudGen = +((page.match(/Fraud proven at generation (\d+)/) || [])[1] || 0);
    c.winner = (page.match(/bond to (g1[0-9a-z…]+)/) || [])[1] || "";
    c.closedAt = +((page.match(/(?:at block|proposer at block) (\d+)/) || [])[1] || 0);
    const a = CH.addr(); c.mine = !!(a && c.winner && c.winner === a.slice(0, 8) + "…" + a.slice(-4));
    if (c.el) paintCard(c);
  }
  const traces = new Map();
  async function fetchTrace(c) {
    if (traces.has(c.uri)) return traces.get(c.uri);
    if (!/^https?:\/\//.test(c.uri)) throw new Error(c.uri ? "the trace is at " + c.uri + ", which a browser cannot fetch" : "the claim names no trace URI");
    const r = await fetch(c.uri); if (!r.ok) throw new Error("HTTP " + r.status + " from " + c.uri);
    const text = await r.text(); if (text.length > 30e6) throw new Error("trace file too large");
    const tf = JSON.parse(text); traces.set(c.uri, tf); return tf;
  }

  // ---------- canvases ----------
  function fit(cv) {
    const r = cv.getBoundingClientRect(), d = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.max(1, Math.round(r.width * d)), h = Math.max(1, Math.round(r.height * d));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    return [w, h, d];
  }
  let last = null; // last board draw, for resize
  function drawBoard(b, o) {
    o = o || {}; last = [b, o];
    const cv = $("bd"), x = cv.getContext("2d"), [W] = fit(cv), s = W / 64;
    x.fillStyle = COL.bg; x.fillRect(0, 0, W, W);
    x.fillStyle = COL.dot; const dd = Math.max(1, s * 0.12);
    for (let r = 0; r < 64; r++) for (let c = 0; c < 64; c++) x.fillRect(c * s + s / 2 - dd / 2, r * s + s / 2 - dd / 2, dd, dd);
    const p = Math.max(0.6, s * 0.1);
    x.fillStyle = o.dim ? COL.mintD : COL.mint;
    for (let k = 0; k < 4096; k++) if (b[k]) x.fillRect((k & 63) * s + p, (k >> 6) * s + p, s - 2 * p, s - 2 * p);
    if (o.mark != null) {
      const cx = (o.mark & 63) * s + s / 2, cy = (o.mark >> 6) * s + s / 2;
      x.fillStyle = COL.pink; x.fillRect(cx - s / 2 + p, cy - s / 2 + p, s - 2 * p, s - 2 * p);
      x.strokeStyle = COL.pink; x.lineWidth = Math.max(2, s * 0.25);
      for (const ph of [o.t || 0, ((o.t || 0) + 0.5) % 1]) { x.globalAlpha = 1 - ph; x.beginPath(); x.arc(cx, cy, s * (1 + ph * 5), 0, 7); x.stroke(); }
      x.globalAlpha = 1;
    }
  }
  function drawStrip(st) {
    const n = st.length, cols = Math.min(41, n), rows = Math.ceil(n / cols);
    const cv = $("strip"); cv.style.aspectRatio = cols + " / " + Math.max(rows, 1);
    const x = cv.getContext("2d"), [W, H] = fit(cv), tw = W / cols, th = H / rows, g = Math.max(1, tw * 0.14);
    x.clearRect(0, 0, W, H);
    for (let i = 0; i < n; i++) {
      x.fillStyle = st[i] === 1 ? COL.mint : st[i] === 2 ? COL.pink : COL.leaf;
      x.fillRect((i % cols) * tw + g / 2, Math.floor(i / cols) * th + g / 2, tw - g, th - g);
    }
  }
  function spotPanel(cv, b, r0, c0, N, o) {
    const x = cv.getContext("2d"), [W] = fit(cv), s = W / N, p = Math.max(1, s * 0.08);
    x.fillStyle = COL.bg; x.fillRect(0, 0, W, W);
    x.strokeStyle = "#151c30"; x.lineWidth = 1;
    for (let i = 1; i < N; i++) { x.beginPath(); x.moveTo(i * s, 0); x.lineTo(i * s, W); x.moveTo(0, i * s); x.lineTo(W, i * s); x.stroke(); }
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const k = ((r0 + r) % 64) * 64 + ((c0 + c) % 64);
      if (b[k]) { x.fillStyle = COL.mint; x.fillRect(c * s + p, r * s + p, s - 2 * p, s - 2 * p); }
    }
    if (o && o.ring) { const [rr, cc, col] = o.ring; x.strokeStyle = col; x.lineWidth = Math.max(2, s * 0.14); x.strokeRect(cc * s + 1, rr * s + 1, s - 2, s - 2); }
    if (o && o.miss) { const [rr, cc] = o.miss; x.strokeStyle = COL.pink; x.lineWidth = 2; x.beginPath(); x.moveTo(cc * s + s * 0.2, rr * s + s * 0.2); x.lineTo(cc * s + s * 0.8, rr * s + s * 0.8); x.moveTo(cc * s + s * 0.8, rr * s + s * 0.2); x.lineTo(cc * s + s * 0.2, rr * s + s * 0.8); x.stroke(); }
  }
  let depth = 11;
  function drawTree(upto, g) {
    const cv = $("tree"), x = cv.getContext("2d"), [W, H, d] = fit(cv);
    x.clearRect(0, 0, W, H);
    let m = 0; while (((g - 1) >> m) !== (g >> m)) m++;
    const D = depth, y = (l) => H - 10 * d - l * (H - 22 * d) / D, R = 4 * d;
    const xa = (l) => (l < m ? W * 0.38 : W * 0.5), xb = (l) => (l < m ? W * 0.62 : W * 0.5);
    // faint full skeleton
    x.strokeStyle = "#27314d"; x.lineWidth = 1 * d;
    for (let l = 1; l <= D; l++) { x.beginPath(); x.moveTo(xa(l - 1), y(l - 1)); x.lineTo(xa(l), y(l)); x.moveTo(xb(l - 1), y(l - 1)); x.lineTo(xb(l), y(l)); x.stroke(); }
    for (let l = 0; l <= Math.min(upto, D); l++) {
      if (l > 0) {
        x.lineWidth = 3 * d;
        x.strokeStyle = COL.mint; x.beginPath(); x.moveTo(xa(l - 1), y(l - 1)); x.lineTo(xa(l), y(l)); x.stroke();
        x.strokeStyle = COL.pink; x.beginPath(); x.moveTo(xb(l - 1), y(l - 1)); x.lineTo(xb(l), y(l)); x.stroke();
      }
      if (l < D) { // sibling hashes supplied by the proof
        x.fillStyle = "rgba(76,201,255,.75)";
        x.beginPath(); x.arc(xa(l) - 16 * d, y(l), 2.6 * d, 0, 7); x.fill();
        x.beginPath(); x.arc(xb(l) + 16 * d, y(l), 2.6 * d, 0, 7); x.fill();
      }
      x.fillStyle = l === D ? COL.sun : COL.mint; x.beginPath(); x.arc(xa(l), y(l), l === D ? R * 1.8 : R, 0, 7); x.fill();
      if (l < m) { x.fillStyle = COL.pink; x.beginPath(); x.arc(xb(l), y(l), R, 0, 7); x.fill(); }
    }
    x.fillStyle = "#8C96B8"; x.font = 600 * 1 + " " + 10 * d + "px JetBrains Mono, monospace";
    x.fillText("leaf " + (g - 1), Math.max(2, xa(0) - 70 * d), y(0) + 3 * d); x.fillText("leaf " + g, xb(0) + 24 * d, y(0) + 3 * d);
    if (upto >= D) { x.fillStyle = COL.sun; x.fillText("root", W * 0.5 + 12 * d, y(11) + 3 * d); }
  }

  // ---------- inspector ----------
  let cur = null, tok = 0, busy = false;
  const live = (t) => t === tok;
  function setCTA(text, fn, kind, hold) {
    const b = $("cta"); $("cta-t").textContent = text; b.className = "cta " + (kind || ""); b.disabled = !fn; b.hidden = false;
    b.onclick = null; b.onpointerdown = null; $("cta-f").style.width = "0";
    if (!fn) return;
    if (!hold) { b.onclick = () => { sfx.pop(); fn(); }; return; }
    let raf = 0, t0 = 0, held = false;
    const stop = () => { held = false; cancelAnimationFrame(raf); $("cta-f").style.transition = "width .25s"; $("cta-f").style.width = "0"; };
    b.onpointerdown = (e) => {
      if (b.disabled) return; e.preventDefault(); held = true; t0 = performance.now(); $("cta-f").style.transition = "none"; ac();
      let lastQ = -1;
      const go = (t) => {
        if (!held) return; const p = Math.min(1, (t - t0) / (RM ? 1 : 1000)); $("cta-f").style.width = p * 100 + "%";
        const q = Math.floor(p * 8); if (q !== lastQ) { lastQ = q; sfx.charge(p); }
        if (p >= 1) { held = false; b.onpointerdown = null; fn(); return; }
        raf = requestAnimationFrame(go);
      };
      raf = requestAnimationFrame(go);
    };
    b.onpointerup = b.onpointerleave = b.onpointercancel = () => { if (held) stop(); };
    b.onclick = (e) => { if (e.detail === 0) fn(); }; // keyboard activation skips the hold
  }


  function say(html) { $("msg").innerHTML = html; }

  function head() {
    const c = cur; if (!c) return;
    $("i-bond").textContent = c.bond + " bond"; $("i-bond").classList.toggle("gone", c.info.status === "slashed");
    $("i-root").textContent = c.info.root.slice(0, 10) + "…";
    $("i-time").textContent = s_open(c) ? left(c).toLocaleString("en-US") + " blocks" : c.info.status === "open" ? "closed" : c.info.status;
    $("i-tp").classList.toggle("hot", s_open(c) && left(c) < 60);
  }
  function select(c) {
    if (busy) { $("insp").classList.remove("shake"); void $("insp").offsetWidth; $("insp").classList.add("shake"); return; }
    tok++; cur = c; sfx.pop();
    claims.forEach((x) => x.el && x.el.setAttribute("aria-selected", x === c));
    $("intro").hidden = true; $("work").hidden = false;
    avatar($("i-av"), c.who); $("i-who").textContent = c.who;
    $("i-sub").textContent = "claim #" + c.id + " · " + c.seedName + " · " + c.info.gens.toLocaleString("en-US") + " generations · " + CH.NETS[CH.net()].name;
    head();
    if (window.innerWidth < 800) $("insp").scrollIntoView({ behavior: RM ? "auto" : "smooth", block: "start" });
    c.st = new Uint8Array(c.info.gens + 1); c.scanned = false; c.proofBuilt = false;
    paint();
    details(c).then(() => { if (cur === c && !busy && !c.scanned) paint(); }).catch(() => { /* scan reports it */ });
  }
  function paint() {
    const c = cur; if (!c) return;
    $("spotbox").hidden = true; $("proofbox").hidden = true; $("next").hidden = true;
    drawStrip(c.st); $("strip-n").textContent = "";
    drawBoard(c.seed); $("bd-lab").textContent = "seed · generation"; $("bd-gen").textContent = 0; $("bd-pop").textContent = F.population(c.seed);
    const s = c.info.status, web = CH.NETS[CH.net()].web + "/r/" + CH.ADDR + "/falsis/arena:claim/" + c.id;
    const link = ' <a href="' + web + '" target="_blank" rel="noopener">See it on gno.land ↗</a>';
    if (s_open(c)) {
      say("<b>" + esc(c.who) + "</b> ran this " + esc(c.seedName) + " for <b>" + c.info.gens.toLocaleString("en-US") + " generations</b> off-chain, committed every step to one Merkle root and bet <b>" + esc(c.bond) + "</b> that it is right. " + left(c).toLocaleString("en-US") + " blocks left to prove it wrong. Is it true?");
      setCTA("Scan trace", scan, "");
    } else if (s === "open") {
      say("The challenge window closed at block " + c.info.deadline.toLocaleString("en-US") + " with no fraud proof. Anyone can call <code>Finalize</code> to return the bond. Scan it to see whether a lie slipped through." + link);
      setCTA("Scan trace", scan, "");
    } else if (s === "slashed") {
      say("<b class=\"pink\">Already slashed" + (c.fraudGen ? " at generation " + c.fraudGen : "") + "</b>" + (c.winner ? " by " + esc(c.winner) : "") + ". Scan it to see the lie that was caught." + link);
      setCTA("Scan trace", scan, "");
    } else {
      say("Finalized: the window closed and the bond went back to the proposer." + link);
      setCTA("Scan trace", scan, "");
    }
  }
  function nextClaim() {
    const open = claims.filter((x) => s_open(x) && x !== cur && !x.seen);
    if (cur) cur.seen = true;
    if (open.length) return select(open[rnd(open.length)]);
    const any = claims.filter((x) => s_open(x) && x !== cur);
    if (any.length) return select(any[rnd(any.length)]);
    toast("No open claims right now", "every claim on " + CH.NETS[CH.net()].name + " is settled", "run").done(2600);
    cur = null; claims.forEach((x) => x.el && x.el.setAttribute("aria-selected", "false"));
    $("work").hidden = true; $("intro").hidden = false; intro();
  }

  async function scan() {
    const c = cur, t = tok; busy = true; c.scanned = true;
    setCTA("Downloading trace…", null); $("bd-lab").textContent = "downloading";
    let tf;
    try {
      if (!c.page) await details(c);
      say("Downloading the trace " + esc(c.who) + " published at <span class=\"mono\">" + esc(c.uri.length > 60 ? c.uri.slice(0, 57) + "…" : c.uri) + "</span>");
      tf = await fetchTrace(c);
      if (tf.root !== c.info.root || tf.gens !== c.info.gens || tf.seed !== c.info.seed) throw new Error("the published trace does not match the claim on-chain (root, seed or generations)");
      if (!Array.isArray(tf.leaves) || tf.leaves.length !== tf.gens + 1) throw new Error("the trace must list gens+1 leaf hashes");
    } catch (e) {
      busy = false; c.scanned = false; if (!live(t)) return;
      say("<b class=\"pink\">No usable trace.</b> " + esc(e.message) + ". Without the data nobody can build a proof: that is the data-availability problem arena v2 solves.");
      setCTA("Retry", scan, ""); return;
    }
    if (!live(t)) { busy = false; return; }
    c.tf = tf;
    const leaves = tf.leaves.map(F.fromHex), L = F.levels(leaves);
    if (F.toHex(L[L.length - 1][0]) !== tf.root) { busy = false; say("<b class=\"pink\">The published leaves do not hash to the root.</b> This trace cannot back the claim."); setCTA("Next claim →", nextClaim, "sun"); return; }
    setCTA("Scanning…", null); $("bd-lab").textContent = "recomputing";
    say("Recomputing every generation with the Life rules and hashing it: <span class=\"mono\">leaf(i) = SHA-256(0x00 ‖ falsis/life/v1 ‖ i ‖ board)</span>");
    const G = tf.gens, st = c.st = new Uint8Array(G + 1); let b = c.seed, prev = null; const per = RM ? G + 1 : Math.max(1, Math.round(G / 128));
    for (let g = 0; g <= G; g++) {
      if (g > 0) { prev = b; b = F.step(b); }
      const h = F.toHex(F.leafHash(g, b)), ok = h === tf.leaves[g];
      st[g] = ok ? 1 : 2;
      if (!ok) { drawStrip(st); $("bd-gen").textContent = g; return caught(c, g, prev, b, leaves, L, t); }
      if (g % per === 0 || g === G) {
        drawStrip(st); drawBoard(b); $("bd-gen").textContent = g; $("bd-pop").textContent = F.population(b);
        $("strip-n").textContent = "gen " + g + " ✓ " + h.slice(0, 8);
        if ((g / per) % 3 === 0) sfx.tick(g / G);
        await frame(); if (!live(t)) { busy = false; return; }
      }
    }
    busy = false; sfx.good();
    $("strip-n").textContent = (G + 1) + " / " + (G + 1) + " ✓";
    log("Watch #" + c.id + " · all " + (G + 1).toLocaleString("en-US") + " leaves match", "ok", height);
    say("<b class=\"mint\">All " + (G + 1).toLocaleString("en-US") + " generations check out.</b> " + esc(c.who) + " told the truth. Nothing to prove.");
    addXP(15, "honest claim verified");
    if (c.info.status === "open" && left(c) < 0) {
      say("<b class=\"mint\">All " + (G + 1).toLocaleString("en-US") + " generations check out</b> and the window is closed. Anyone can now return the bond with <code>Finalize(" + c.id + ")</code>.");
      setCTA("Finalize with Adena", () => finalize(c), "sun");
    } else setCTA("Next claim →", nextClaim, "sun");
  }

  async function caught(c, g, prevB, honestB, leaves, L, t) {
    const fl = $("flash"); fl.classList.remove("go"); void fl.offsetWidth; fl.classList.add("go");
    $("insp").classList.remove("shake"); void $("insp").offsetWidth; $("insp").classList.add("shake");
    sfx.bad(); buzz([60, 40, 90]);
    $("strip-n").innerHTML = '<span class="pink">gen ' + g + " ✗ mismatch</span>";
    log("Watch #" + c.id + " · leaf " + g + " does not follow the rules", "bad", height);
    if (g === 0) { busy = false; say("<b class=\"pink\">Generation 0 differs from the seed.</b> The realm checks the seed at opening, so this trace is not the one behind the claim."); setCTA("Next claim →", nextClaim, "sun"); return; }
    // the claimed board, when the trace publishes boards and it matches the committed leaf
    let claimed = null;
    try { if (Array.isArray(c.tf.boards) && c.tf.boards[g]) { const cb = F.boardFromHex(c.tf.boards[g]); if (F.toHex(F.leafHash(g, cb)) === c.tf.leaves[g]) claimed = cb; } } catch (e) { claimed = null; }
    const proof = { g, prevHex: F.boardHex(prevB), prevPath: F.encodePath(F.proof(leaves, g - 1, L)), claimedArg: claimed ? F.boardHex(claimed) : c.tf.leaves[g], claimedPath: F.encodePath(F.proof(leaves, g, L)), p1: F.proof(leaves, g - 1, L), p2: F.proof(leaves, g, L) };
    drawBoard(honestB, { dim: true }); $("bd-lab").textContent = "rules say";
    if (!claimed) {
      busy = false;
      say("<b class=\"pink\">Generation " + g + " is a lie.</b> Its committed hash doesn't match what the rules produce from generation " + (g - 1) + ". This trace publishes hashes only, so the proof uses the leaf hash.");
      setCTA("Hold to build the proof", () => buildProof(c, proof, -1, t), "pink pulse", true); return;
    }
    let target = -1; for (let k = 0; k < 4096; k++) if (claimed[k] !== honestB[k]) { target = k; break; }
    say("<b class=\"pink\">Generation " + g + " is a lie.</b> Its hash doesn't match what the rules produce from generation " + (g - 1) + ". Now find the cell.");
    const N = 12, tr = target >> 6, tc = target & 63;
    const r0 = (tr - (2 + rnd(N - 4)) + 64) % 64, c0 = (tc - (2 + rnd(N - 4)) + 64) % 64;
    const lr = (tr - r0 + 64) % 64, lc = (tc - c0 + 64) % 64;
    $("sp-g").textContent = g; $("spotbox").hidden = false;
    if (window.innerWidth < 1000) $("spotbox").scrollIntoView({ behavior: RM ? "auto" : "smooth", block: "center" });
    const A = $("sp-a"), B = $("sp-b");
    const paintSpot = (o) => { spotPanel(A, honestB, r0, c0, N, o && o.a); spotPanel(B, claimed, r0, c0, N, o && o.b); };
    paintSpot();
    setCTA("Tap the wrong cell", null, "pink");
    const t0 = performance.now(); let misses = 0, hinted = false;
    const clock = setInterval(() => {
      const s = (performance.now() - t0) / 1000; $("sp-t").textContent = s.toFixed(1) + "s";
      if (s > 9 && !hinted) { hinted = true; paintSpot({ b: { ring: [lr, lc, COL.sun] } }); say("Hint: look where the two boards differ, inside the yellow box."); }
    }, 100);
    await new Promise((resolve) => {
      const onTap = (cv) => (e) => {
        if (!live(t)) { resolve(); return; }
        const r = cv.getBoundingClientRect(), cc = Math.floor((e.clientX - r.left) / r.width * N), rr = Math.floor((e.clientY - r.top) / r.height * N);
        if (rr === lr && cc === lc) { A.onpointerdown = B.onpointerdown = null; resolve(); }
        else {
          misses++; sfx.wrong(); buzz(40);
          paintSpot({ b: { miss: [rr, cc], ring: hinted ? [lr, lc, COL.sun] : null } });
          cv.classList.remove("shake"); void cv.offsetWidth; cv.classList.add("shake");
        }
      };
      A.onpointerdown = onTap(A); B.onpointerdown = onTap(B);
    });
    clearInterval(clock);
    if (!live(t)) { busy = false; return; }
    const secs = (performance.now() - t0) / 1000;
    paintSpot({ a: { ring: [lr, lc, COL.mint] }, b: { ring: [lr, lc, COL.pink] } });
    sfx.good(); buzz(30);
    addXP(hinted ? 5 : secs < 3 && !misses ? 30 : secs < 6 ? 20 : 10, "spotted in " + secs.toFixed(1) + "s" + (misses ? " · " + misses + " miss" + (misses > 1 ? "es" : "") : ""));
    const cellWord = claimed[target] ? "alive, but the rules kill it" : "dead, but the rules bring it to life";
    say("Found it: cell (" + tr + ", " + tc + ") is " + cellWord + ". That one cell is enough to <b>slash " + esc(c.bond) + "</b>.");
    const tp = performance.now();
    const pulse = () => { if (!live(t) || c.proofBuilt) return; drawBoard(claimed, { dim: true, mark: target, t: ((performance.now() - tp) / 1100) % 1 }); requestAnimationFrame(pulse); };
    $("bd-lab").textContent = "proposer says"; if (!RM) requestAnimationFrame(pulse); else drawBoard(claimed, { dim: true, mark: target });
    proof.claimed = claimed;
    busy = false;
    setCTA("Hold to build the proof", () => buildProof(c, proof, target, t), "pink pulse", true);
  }

  async function buildProof(c, pr, target, t) {
    busy = true; c.proofBuilt = true; setCTA("Building proof…", null, "pink");
    const g = pr.g; depth = pr.p1.length;
    if (pr.claimed) drawBoard(pr.claimed, { dim: true, mark: target });
    $("spotbox").hidden = true; $("proofbox").hidden = false; $("pf").innerHTML = "";
    if (window.innerWidth < 1000) $("proofbox").scrollIntoView({ behavior: RM ? "auto" : "smooth", block: "center" });
    $("pf-n").textContent = "2 × " + depth + " hashes + 1 board";
    say("Two Merkle paths tie <b>board " + (g - 1) + "</b> and the claimed <b>leaf " + g + "</b> to the root " + c.info.root.slice(0, 8) + "… on-chain. No other generation is needed.");
    for (let l = 0; l <= depth; l++) {
      drawTree(l, g);
      if (l < depth) $("pf").insertAdjacentHTML("beforeend", "<li><span>L" + l + '</span><span class="mint">' + F.toHex(pr.p1[l]).slice(0, 12) + '…</span><span class="pink">' + F.toHex(pr.p2[l]).slice(0, 12) + "…</span></li>");
      $("pf").scrollTop = 1e6; sfx.tick(l / depth); await sleep(120); if (!live(t)) { busy = false; return; }
    }
    sfx.good(); busy = false;
    // ask the chain again: the window may have closed or someone may have been faster
    try { c.info = CH.parseInfo(await CH.qeval("ClaimInfo(" + c.id + ")")); height = Math.max(height, c.info.height); head(); paintCard(c); } catch (e) { /* use what we have */ }
    if (!live(t)) return;
    if (s_open(c)) {
      say("Proof ready: " + (pr.claimed ? "board " + (g - 1) + ", board " + g : "board " + (g - 1) + ", leaf " + g) + " and two " + depth + "-hash paths. Sign <code>Challenge(" + c.id + ", " + g + ", …)</code> in Adena on <b>" + esc(CH.NETS[CH.net()].name) + "</b>. The realm re-runs one step; if you are first, the bond is yours.");
      setCTA("Challenge with Adena", () => submit(c, pr, t), "pink pulse");
    } else if (c.info.status === "slashed") {
      say("<b class=\"pink\">Proof verified locally</b>, and the chain agrees: this claim was already slashed" + (c.fraudGen ? " at generation " + c.fraudGen : "") + (c.winner ? " by " + esc(c.winner) : "") + ".");
      setCTA("Next claim →", nextClaim, "sun");
    } else {
      say("<b class=\"pink\">Too late.</b> The window closed at block " + c.info.deadline.toLocaleString("en-US") + " with nobody challenging, so the false result stands and the liar keeps the bond. One honest watcher online in time is all it takes.");
      setCTA("Next claim →", nextClaim, "sun");
    }
  }

  async function submit(c, pr, t) {
    busy = true; setCTA("Confirm in Adena…", null, "pink");
    const ts = toast("Challenge(#" + c.id + ", gen " + pr.g + ")", "confirm the transaction in Adena", "run");
    let before = null;
    try {
      if (!CH.addr()) await CH.connect();
      before = await refreshBal();
      const d = await CH.send({ fn: "Challenge", args: [String(c.id), String(pr.g), pr.prevHex, pr.prevPath, pr.claimedArg, pr.claimedPath], send: "", fee: 120000, gas: 60000000 });
      const blk = d.height ? +d.height : height;
      ts.set("Included in block #" + blk.toLocaleString("en-US"), d.hash ? "tx " + String(d.hash).slice(0, 16) + "…" : "confirmed", "ok").done(4200);
      log("Challenge #" + c.id + " gen " + pr.g + " · paths OK, Step(" + (pr.g - 1) + ") ≠ leaf " + pr.g + " → <b>slashed</b>" + (d.hash ? ' · <span class="mono">' + esc(String(d.hash).slice(0, 10)) + "…</span>" : ""), "bad", blk);
      await details(c).catch(() => {});
      try { c.info = CH.parseInfo(await CH.qeval("ClaimInfo(" + c.id + ")")); } catch (e) { /* ignore */ }
      c.mine = true; paintCard(c); head();
      const after = await refreshBal();
      const net = before != null && after != null ? (after - before) / 1e6 : 0;
      me.caught++; me.streak++; me.earned += net; save();
      say("<b class=\"pink\">Slashed on " + esc(CH.NETS[CH.net()].name) + ".</b> The realm checked both paths, ran <code>Step</code> once on board " + (pr.g - 1) + " and got a different leaf. The bond went to your wallet." +
        (d.hash ? ' <a target="_blank" rel="noopener" href="' + CH.NETS[CH.net()].web + "/r/" + CH.ADDR + "/falsis/arena:claim/" + c.id + '">See the verdict on gno.land ↗</a>' : ""));
      busy = false;
      await payout(c, net, before != null ? before / 1e6 : 0, blk, d.hash);
      renderMe();
      const s = $("s-streak-box"); s.classList.remove("fire"); void s.offsetWidth; s.classList.add("fire");
      addXP(50 + Math.min(5, me.streak - 1) * 10, me.streak > 1 ? me.streak + "× streak" : "liar slashed on-chain");
      if (live(t)) setCTA("Next claim →", nextClaim, "sun");
    } catch (e) {
      busy = false;
      const msg = String(e.message || e);
      ts.set("Challenge not sent", msg.slice(0, 90), "bad").done(4200);
      sfx.wrong();
      const poor = /insufficient|fund|balance/i.test(msg);
      say("<b class=\"pink\">The challenge did not go through:</b> " + esc(msg) + (poor ? " A challenge costs about 0.17 GNOT in gas and storage on " + esc(CH.NETS[CH.net()].name) + "." : "") + " The proof is still valid; you can retry while the window is open.");
      if (live(t)) setCTA("Challenge with Adena", () => submit(c, pr, t), "pink");
    }
  }

  async function finalize(c) {
    busy = true; setCTA("Confirm in Adena…", null, "sun");
    const ts = toast("Finalize(#" + c.id + ")", "confirm the transaction in Adena", "run");
    try {
      const d = await CH.send({ fn: "Finalize", args: [String(c.id)], send: "", fee: 30000, gas: 15000000 });
      const blk = d.height ? +d.height : height;
      ts.set("Finalized in block #" + blk.toLocaleString("en-US"), d.hash ? "tx " + String(d.hash).slice(0, 16) + "…" : "", "ok").done(3600);
      log("Finalize #" + c.id + " · honest, bond returned to " + esc(c.who), "ok", blk);
      try { c.info = CH.parseInfo(await CH.qeval("ClaimInfo(" + c.id + ")")); } catch (e) { /* ignore */ }
      paintCard(c); head(); refreshBal(); addXP(10, "claim settled");
      say("<b class=\"mint\">Finalized.</b> The bond went back to " + esc(c.who) + ".");
      busy = false; setCTA("Next claim →", nextClaim, "sun");
    } catch (e) {
      busy = false; ts.set("Finalize not sent", String(e.message || e).slice(0, 90), "bad").done(4000);
      setCTA("Finalize with Adena", () => finalize(c), "sun");
    }
  }

  // ---------- payout: real balance change, coins, confetti ----------
  async function payout(c, net, from, blk) {
    const po = $("payout"); $("po-amt").textContent = "+0.000"; $("po-blk").textContent = "#" + Number(blk).toLocaleString("en-US");
    const bondN = parseFloat(c.bond) || 0;
    $("po-sub").textContent = "bond " + c.bond + " − gas & storage " + Math.max(0, bondN - net).toFixed(3) + " GNOT · your real balance change on " + CH.NETS[CH.net()].name;
    po.hidden = false; sfx.win(); buzz([40, 30, 40, 30, 120]); confetti();
    countTo($("po-amt"), 0, net, 900, 3, "+"); setTimeout(() => { $("po-amt").textContent = (net >= 0 ? "+" : "") + net.toFixed(3); }, RM ? 0 : 950);
    await sleep(900);
    const src = po.querySelector(".amt").getBoundingClientRect(), dst = $("wallet").getBoundingClientRect();
    const n = RM ? 0 : 8;
    for (let i = 0; i < n; i++) {
      const co = document.createElement("div"); co.className = "flycoin";
      const sx = src.left + src.width / 2 + (Math.random() - 0.5) * 80, sy = src.top + src.height / 2;
      co.style.left = sx + "px"; co.style.top = sy + "px"; document.body.appendChild(co);
      const a = co.animate([{ transform: "translate(0,0) scale(1)" }, { transform: "translate(" + (dst.left + 20 - sx) + "px," + (dst.top + dst.height / 2 - sy) + "px) scale(.5)" }],
        { duration: 650 + i * 70, easing: "cubic-bezier(.5,-0.35,.4,1)", fill: "forwards" });
      a.onfinish = () => { co.remove(); sfx.coin(i); const w = $("wallet"); w.classList.remove("bump"); void w.offsetWidth; w.classList.add("bump"); };
    }
    if (bal != null) countTo($("bal"), from, bal / 1e6, 1300, 3);
    await sleep(1500);
    po.hidden = true;
  }
  $("payout").onclick = () => { $("payout").hidden = true; };
  function confetti() {
    if (RM) return;
    const cv = $("confetti"), x = cv.getContext("2d"), d = Math.min(2, window.devicePixelRatio || 1);
    cv.width = innerWidth * d; cv.height = innerHeight * d;
    const cols = [COL.mint, COL.pink, COL.sun, COL.sky, "#ffffff"], ps = [];
    for (let i = 0; i < 160; i++) ps.push({ x: cv.width / 2, y: cv.height * 0.45, vx: (Math.random() - 0.5) * 26 * d, vy: (-Math.random() * 22 - 6) * d, s: (4 + Math.random() * 6) * d, c: cols[i % cols.length], r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4 });
    const t0 = performance.now();
    const go = (t) => {
      x.clearRect(0, 0, cv.width, cv.height);
      for (const p of ps) { p.vy += 0.7 * d; p.vx *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr; x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c; x.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); x.restore(); }
      if (t - t0 < 2600) requestAnimationFrame(go); else x.clearRect(0, 0, cv.width, cv.height);
    };
    requestAnimationFrame(go);
  }

  // ---------- intro: what is on chain right now ----------
  function intro() {
    if (!CH) return;
    const n = CH.NETS[CH.net()].name, open = claims.filter(s_open).length, el = $("live-note"), go = $("go");
    $("feed-net").textContent = CH.net() === "mainnet" ? "mainnet" : "Onyx";
    if (open) {
      el.innerHTML = "<b>" + open + " open claim" + (open > 1 ? "s" : "") + " on " + esc(n) + "</b> right now. Everything here is real: claims are read from the realm, the trace is downloaded from the proposer's URL, and your <code>Challenge</code> is a transaction you sign in Adena.";
      go.querySelector("span").textContent = "Hunt a live claim"; go.onclick = () => { ac(); const o = claims.filter(s_open); if (o.length) select(o[rnd(o.length)]); };
    } else {
      el.innerHTML = "<b>No open claims on " + esc(n) + " right now:</b> every claim has been settled. Scan a settled one from the list to replay how it was judged, " +
        (CH.net() === "mainnet" ? "switch to Onyx testnet, " : "") + "or post a claim yourself. Everything here is real: claims come from the realm and transactions are signed in Adena.";
      go.querySelector("span").textContent = "Post a claim"; go.onclick = () => { show("chain"); $("tab-create").click(); };
    }
  }

  // ---------- boot ----------
  function redraw() { if (cur && last && !$("work").hidden) { drawBoard(last[0], last[1]); if (cur.st) drawStrip(cur.st); } }
  const ro = new ResizeObserver(() => redraw()); ro.observe($("bd"));
  $("next").onclick = nextClaim;
  $("go").onclick = () => { ac(); const c = claims.find(s_open); if (c) select(c); };
  function reset() {
    tok++; cur = null; busy = false; claims = []; $("feed").innerHTML = "";
    $("work").hidden = true; $("intro").hidden = false;
    loadMe(); refreshBal(); load(false);
  }
  function boot() {
    if (CH || !window.FalsisChain) return;
    CH = window.FalsisChain;
    CH.onNet(() => reset());
    CH.onWallet(() => { loadMe(); refreshBal(); claims.forEach((c) => { if (c.page) details(c).catch(() => {}); }); });
    setInterval(() => { if (!document.hidden) refreshBal(); }, 20000);
  }
  document.addEventListener("falsis:chain", boot);
  boot();
})();
