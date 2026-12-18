// Falsis liar hunt: a practice arena that runs the real Falsis engine (falsis-core.js).
// Simulated proposers post claims; the visitor scans, spots the broken cell,
// builds the two-path proof and "submits" the challenge. Nothing is sent to a chain.
(() => {
  "use strict";
  const F = window.Falsis, P = window.FALSIS_PRESETS;
  const $ = (id) => document.getElementById(id);
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const sleep = (ms) => new Promise((r) => setTimeout(r, RM ? 0 : ms));
  const frame = () => new Promise((r) => requestAnimationFrame(r));
  const rnd = (n) => Math.floor(Math.random() * n);
  const GENS = 1024, FEE = 0.144; // measured on Onyx: 1 GNOT bond -> +0.856 net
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

  { const c = $("logo").getContext("2d"); c.fillStyle = COL.bg; c.fillRect(0, 0, 7, 7); c.fillStyle = COL.mint; [[1, 2], [2, 3], [3, 1], [3, 2], [3, 3]].forEach(([y, x]) => c.fillRect(x + 1, y + 1, 1, 1)); }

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

  // ---------- watcher profile ----------
  const me = { bal: 10, xp: 0, caught: 0, streak: 0, earned: 0, esc: 0 };
  try { Object.assign(me, JSON.parse(localStorage.getItem("falsis-hunter") || "{}")); } catch (e) { /* ignore */ }
  const save = () => { try { localStorage.setItem("falsis-hunter", JSON.stringify(me)); } catch (e) { /* ignore */ } };
  const lvl = (xp) => Math.floor(xp / 100) + 1;
  function renderMe(skipBal) {
    if (!skipBal) $("bal").textContent = me.bal.toFixed(3);
    $("s-caught").textContent = me.caught; $("s-streak").textContent = me.streak + "×";
    $("s-earn").textContent = me.earned.toFixed(2); $("s-esc").textContent = me.esc;
    $("lv").textContent = "Level " + lvl(me.xp); $("xpn").textContent = (me.xp % 100) + " / 100 XP";
    $("xpb").style.width = (me.xp % 100) + "%";
  }
  function addXP(n, why) {
    const before = lvl(me.xp); me.xp += n; save(); renderMe(true);
    if (lvl(me.xp) > before) { setTimeout(() => { sfx.win(); toast("Level " + lvl(me.xp) + " watcher", "keep hunting", "ok").done(2600); }, 500); }
    else if (why) toast("+" + n + " XP", why, "ok").done(1800);
  }
  function countTo(el, from, to, ms, dp, pre) {
    pre = pre || "";
    const t0 = performance.now();
    const go = (t) => { const p = Math.min(1, (t - t0) / ms), e = 1 - Math.pow(1 - p, 3); el.textContent = pre + (from + (to - from) * e).toFixed(dp); if (p < 1) requestAnimationFrame(go); };
    if (RM) el.textContent = pre + to.toFixed(dp); else requestAnimationFrame(go);
  }
  renderMe();

  // ---------- block clock + log ----------
  let block = 1935400 + rnd(300);
  const paintBlk = () => { $("blk").textContent = "#" + block.toLocaleString("en-US"); };
  setInterval(() => { block++; paintBlk(); }, 2000); paintBlk();
  function log(html, cls) {
    const li = document.createElement("li"); li.className = cls || "info";
    li.innerHTML = '<span class="h">#' + block + "</span> " + html; $("log").prepend(li);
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

  // ---------- proposers ----------
  const NAMES = ["nyx.gno", "orbit", "kappa_labs", "marla", "tessellate", "sable", "quill", "driftwood", "halcyon", "ferro", "lumen", "basalt"];
  const SEEDS = [["R-pentomino", "rpentomino"], ["Acorn", "acorn"], ["Diehard", "diehard"], ["Gosper gun", "gosper"], ["Glider", "glider"], ["Soup", null]];
  function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
  function avatar(cv, name) {
    const x = cv.getContext("2d"), h = hashStr(name); x.fillStyle = "#1a2238"; x.fillRect(0, 0, 5, 5);
    x.fillStyle = "hsl(" + (h % 360) + ",85%,62%)";
    for (let r = 0; r < 5; r++) for (let c = 0; c < 3; c++) if ((h >> (r * 3 + c)) & 1) { x.fillRect(c, r, 1, 1); x.fillRect(4 - c, r, 1, 1); }
  }
  function thumb(cv, b) {
    // 24x24 crop around the centre, where every preset lives
    cv.width = cv.height = 24; const x = cv.getContext("2d"), im = x.createImageData(24, 24);
    for (let i = 0; i < 576; i++) { const k = (20 + Math.floor(i / 24)) * 64 + 20 + (i % 24), o = i * 4; if (b[k]) { im.data[o] = 60; im.data[o + 1] = 242; im.data[o + 2] = 166; } else { im.data[o] = 11; im.data[o + 1] = 15; im.data[o + 2] = 26; } im.data[o + 3] = 255; }
    x.putImageData(im, 0, 0);
  }
  function soup() { const b = F.empty(); for (let r = 22; r < 42; r++) for (let c = 22; c < 42; c++) if (Math.random() < 0.34) b[r * 64 + c] = 1; return b; }
  function pickLie(run) {
    const live = (g) => F.population(run.boards[g]) >= 5;
    for (let i = 0; i < 40; i++) { const g = 160 + rnd(820); if (live(g)) return g; }
    const alive = []; for (let g = 30; g <= GENS; g++) if (live(g)) alive.push(g);
    return alive.length ? alive[rnd(alive.length)] : 1 + rnd(60);
  }

  // ---------- claims feed ----------
  const claims = []; let nextId = 41;
  function ensure(c) {
    if (c.claim) return;
    c.honest = F.build(c.seed, GENS, 0);
    c.lie = c.liar ? pickLie(c.honest) : 0;
    c.claim = c.lie ? F.build(c.seed, GENS, c.lie) : c.honest;
    c.rootHex = F.toHex(c.claim.root);
  }
  function spawn(liar) {
    const pick = SEEDS[rnd(SEEDS.length)];
    const c = { id: nextId++, who: NAMES[rnd(NAMES.length)], seedName: pick[0], seed: pick[1] ? F.boardFromHex(P[pick[1]]) : soup(),
      liar: liar == null ? Math.random() < 0.62 : liar, bond: [1, 1, 1, 2, 2, 3, 5][rnd(7)], born: performance.now(), win: 80000 + rnd(40000), status: "open" };
    const li = document.createElement("li"); li.className = "cl"; li.tabIndex = 0; li.setAttribute("role", "button"); li.setAttribute("aria-selected", "false");
    li.innerHTML = '<canvas width="64" height="64"></canvas><div><div class="who"><canvas class="av" width="5" height="5"></canvas><span></span></div><div class="meta">#' + c.id + " · " + esc(c.seedName) + " · 1024 gens</div></div>" +
      '<div><div class="bond">' + c.bond + ' GNOT</div><span class="st">open</span></div><i class="tm" style="width:100%"></i>';
    li.querySelector(".who span").textContent = c.who; thumb(li.querySelector("canvas"), c.seed); avatar(li.querySelector(".av"), c.who);
    li.onclick = () => select(c); li.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); select(c); } };
    c.el = li; $("feed").prepend(li); claims.unshift(c);
    log("OpenClaim <b>#" + c.id + "</b> by " + esc(c.who) + " · bond " + c.bond + " GNOT", "info"); sfx.arrive();
    // trim settled cards
    const done = claims.filter((x) => x.status !== "open" && x !== cur);
    if (claims.length > 9 && done.length) { const old = done[done.length - 1]; old.el.remove(); claims.splice(claims.indexOf(old), 1); }
    setTimeout(() => ensure(c), 120); // precompute the trace while idle
    return c;
  }
  function setStatus(c, st, label) { c.status = st; const s = c.el.querySelector(".st"); s.className = "st " + st; s.textContent = label || st; c.el.classList.toggle("done", st !== "open"); }
  setInterval(() => {
    const now = performance.now();
    for (const c of claims) {
      if (c.status !== "open") continue;
      const left = c.win - (now - c.born);
      if (c.locked) continue;
      const tm = c.el.querySelector(".tm"); tm.style.width = Math.max(0, left / c.win * 100) + "%"; c.el.classList.toggle("hot", left < c.win * 0.25);
      if (c === cur) { $("i-time").textContent = Math.max(0, Math.ceil(left / 1000)) + "s"; $("i-tp").classList.toggle("hot", left < c.win * 0.25); }
      if (left <= 0) expire(c);
    }
  }, 500);
  function expire(c) {
    if (c.liar) {
      setStatus(c, "escaped", "liar escaped"); me.esc++; me.streak = 0; save(); renderMe();
      log("Finalize #" + c.id + " · lie went unchallenged, " + esc(c.who) + " keeps " + c.bond + " GNOT", "bad");
      toast("A liar got away", "#" + c.id + " finalized with a false result", "bad").done(2800); sfx.lose();
    } else {
      setStatus(c, "final", "final"); log("Finalize #" + c.id + " · honest, bond returned", "ok");
    }
    if (c === cur) paint();
  }
  function scheduleSpawn() {
    setTimeout(() => { if (claims.filter((c) => c.status === "open").length < 5) spawn(); scheduleSpawn(); }, RM ? 15000 : 9000 + rnd(7000));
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
    const cv = $("strip"); cv.style.aspectRatio = "41 / 25";
    const x = cv.getContext("2d"), [W, H] = fit(cv), tw = W / 41, th = H / 25, g = Math.max(1, tw * 0.14);
    x.clearRect(0, 0, W, H);
    for (let i = 0; i < 1025; i++) {
      x.fillStyle = st[i] === 1 ? COL.mint : st[i] === 2 ? COL.pink : COL.leaf;
      x.fillRect((i % 41) * tw + g / 2, Math.floor(i / 41) * th + g / 2, tw - g, th - g);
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
  function drawTree(upto, g) {
    const cv = $("tree"), x = cv.getContext("2d"), [W, H, d] = fit(cv);
    x.clearRect(0, 0, W, H);
    let m = 0; while (((g - 1) >> m) !== (g >> m)) m++;
    const y = (l) => H - 10 * d - l * (H - 22 * d) / 11, R = 4 * d;
    const xa = (l) => (l < m ? W * 0.38 : W * 0.5), xb = (l) => (l < m ? W * 0.62 : W * 0.5);
    // faint full skeleton
    x.strokeStyle = "#27314d"; x.lineWidth = 1 * d;
    for (let l = 1; l <= 11; l++) { x.beginPath(); x.moveTo(xa(l - 1), y(l - 1)); x.lineTo(xa(l), y(l)); x.moveTo(xb(l - 1), y(l - 1)); x.lineTo(xb(l), y(l)); x.stroke(); }
    for (let l = 0; l <= Math.min(upto, 11); l++) {
      if (l > 0) {
        x.lineWidth = 3 * d;
        x.strokeStyle = COL.mint; x.beginPath(); x.moveTo(xa(l - 1), y(l - 1)); x.lineTo(xa(l), y(l)); x.stroke();
        x.strokeStyle = COL.pink; x.beginPath(); x.moveTo(xb(l - 1), y(l - 1)); x.lineTo(xb(l), y(l)); x.stroke();
      }
      if (l < 11) { // sibling hashes supplied by the proof
        x.fillStyle = "rgba(76,201,255,.75)";
        x.beginPath(); x.arc(xa(l) - 16 * d, y(l), 2.6 * d, 0, 7); x.fill();
        x.beginPath(); x.arc(xb(l) + 16 * d, y(l), 2.6 * d, 0, 7); x.fill();
      }
      x.fillStyle = l === 11 ? COL.sun : COL.mint; x.beginPath(); x.arc(xa(l), y(l), l === 11 ? R * 1.8 : R, 0, 7); x.fill();
      if (l < m) { x.fillStyle = COL.pink; x.beginPath(); x.arc(xb(l), y(l), R, 0, 7); x.fill(); }
    }
    x.fillStyle = "#8C96B8"; x.font = 600 * 1 + " " + 10 * d + "px JetBrains Mono, monospace";
    x.fillText("leaf " + (g - 1), Math.max(2, xa(0) - 70 * d), y(0) + 3 * d); x.fillText("leaf " + g, xb(0) + 24 * d, y(0) + 3 * d);
    if (upto >= 11) { x.fillStyle = COL.sun; x.fillText("root", W * 0.5 + 12 * d, y(11) + 3 * d); }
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

  function select(c) {
    if (busy) { $("insp").classList.remove("shake"); void $("insp").offsetWidth; $("insp").classList.add("shake"); return; }
    tok++; cur = c; sfx.pop();
    claims.forEach((x) => x.el.setAttribute("aria-selected", x === c));
    $("intro").hidden = true; $("work").hidden = false;
    ensure(c);
    avatar($("i-av"), c.who); $("i-who").textContent = c.who;
    $("i-sub").textContent = "claim #" + c.id + " · " + c.seedName + " · 1,024 generations";
    $("i-bond").textContent = c.bond + " GNOT bond"; $("i-bond").classList.toggle("gone", c.status === "slashed");
    $("i-root").textContent = c.rootHex.slice(0, 10) + "…";
    $("i-time").textContent = c.status === "open" ? Math.ceil((c.win - (performance.now() - c.born)) / 1000) + "s" : "closed";
    if (window.innerWidth < 800) $("insp").scrollIntoView({ behavior: RM ? "auto" : "smooth", block: "start" });
    paint(true);
  }
  function paint(fresh) {
    const c = cur; if (!c) return;
    $("spotbox").hidden = true; $("proofbox").hidden = true; $("next").hidden = true;
    c.st = c.st || new Uint8Array(1025); drawStrip(c.st);
    $("strip-n").textContent = "";
    $("bd-lab").textContent = "proposer's claim";
    if (c.status === "open" && !c.scanned) {
      say("<b>" + esc(c.who) + "</b> claims this is " + esc(c.seedName) + " after <b>1,024 generations</b>, and bet " + c.bond + " GNOT on it. Is it true?");
      setCTA("Scan trace", scan, "");
      if (fresh) replay(c);
      else drawBoard(c.claim.boards[GENS]);
      return;
    }
    drawBoard(c.claim.boards[GENS], { dim: c.status !== "open" }); $("bd-gen").textContent = GENS; $("bd-pop").textContent = F.population(c.claim.boards[GENS]);
    const nx = () => setCTA("Next claim →", nextClaim, "sun");
    if (c.status === "slashed") { say("<b class=\"pink\">Slashed.</b> You proved generation " + c.lie + " wrong and took the bond."); nx(); }
    else if (c.status === "verified") { say("<b class=\"mint\">Verified honest.</b> Nothing to prove; the bond returns at Finalize."); nx(); }
    else if (c.status === "escaped") { say("<b class=\"pink\">Too late.</b> The window closed with nobody challenging, so the false result was finalized and the liar kept the bond. One honest watcher online is all it takes."); nx(); }
    else if (c.status === "final") { say("Finalized. The challenge window closed and the bond went back to the proposer."); nx(); }
  }
  async function replay(c) {
    const t = tok; const per = RM ? GENS : 12;
    for (let g = 0; g <= GENS; g += per) {
      const k = Math.min(GENS, g); drawBoard(c.claim.boards[k]); $("bd-gen").textContent = k; $("bd-pop").textContent = F.population(c.claim.boards[k]);
      await frame(); if (!live(t) || c.scanned) return;
    }
    drawBoard(c.claim.boards[GENS]); $("bd-gen").textContent = GENS; $("bd-pop").textContent = F.population(c.claim.boards[GENS]);
  }
  function nextClaim() {
    const open = claims.filter((x) => x.status === "open" && !x.scanned && x !== cur);
    if (open.length) select(open[0]); else { toast("Mempool is quiet", "a new claim is on its way", "run").done(1800); spawn(); setTimeout(() => select(claims[0]), 500); }
  }

  async function scan() {
    const c = cur, t = tok; busy = true; c.scanned = true; c.locked = true;
    setCTA("Scanning…", null); $("bd-lab").textContent = "recomputing";
    say("Recomputing every generation with the Life rules and hashing it: <span class=\"mono\">leaf(i) = SHA-256(0x00 ‖ falsis/life/v1 ‖ i ‖ board)</span>");
    const st = c.st = new Uint8Array(1025); let b = c.seed; const per = RM ? 1025 : 8;
    for (let g = 0; g <= GENS; g++) {
      if (g > 0) b = F.step(b);
      const h = F.toHex(F.leafHash(g, b)), ok = h === F.toHex(c.claim.leaves[g]);
      st[g] = ok ? 1 : 2;
      if (!ok) { drawStrip(st); $("bd-gen").textContent = g; return caught(c, g, b, t); }
      if (g % per === 0 || g === GENS) {
        drawStrip(st); drawBoard(b); $("bd-gen").textContent = g; $("bd-pop").textContent = F.population(b);
        $("strip-n").textContent = "gen " + g + " ✓ " + h.slice(0, 8);
        if ((g / per) % 3 === 0) sfx.tick(g / GENS);
        await frame(); if (!live(t)) { busy = false; return; }
      }
    }
    busy = false; sfx.good(); setStatus(c, "verified", "verified");
    $("strip-n").textContent = "1025 / 1025 ✓";
    log("Watch #" + c.id + " · all 1,025 leaves match", "ok");
    say("<b class=\"mint\">All 1,025 generations check out.</b> " + esc(c.who) + " told the truth. Nothing to prove; the bond returns at Finalize.");
    addXP(15, "honest claim verified");
    setCTA("Next claim →", nextClaim, "sun");
  }

  async function caught(c, g, honestB, t) {
    const fl = $("flash"); fl.classList.remove("go"); void fl.offsetWidth; fl.classList.add("go");
    $("insp").classList.remove("shake"); void $("insp").offsetWidth; $("insp").classList.add("shake");
    sfx.bad(); buzz([60, 40, 90]);
    $("strip-n").innerHTML = '<span class="pink">gen ' + g + " ✗ mismatch</span>";
    log("Watch #" + c.id + " · leaf " + g + " does not match the rules", "bad");
    const claimed = c.claim.boards[g]; let target = -1;
    for (let k = 0; k < 4096; k++) if (claimed[k] !== honestB[k]) { target = k; break; }
    drawBoard(honestB, { dim: true }); $("bd-lab").textContent = "rules say";
    say("<b class=\"pink\">Generation " + g + " is a lie.</b> Its hash doesn't match what the rules produce from generation " + (g - 1) + ". Now find the cell.");
    // spot-the-lie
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
        if (rr === lr && cc === lc) {
          A.onpointerdown = B.onpointerdown = null; resolve();
        } else {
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
    const bonus = hinted ? 5 : secs < 3 && !misses ? 30 : secs < 6 ? 20 : 10;
    addXP(bonus, "spotted in " + secs.toFixed(1) + "s" + (misses ? " · " + misses + " miss" + (misses > 1 ? "es" : "") : ""));
    const cellWord = claimed[target] ? "alive, but the rules kill it" : "dead, but the rules bring it to life";
    say("Found it: cell (" + tr + ", " + tc + ") is " + cellWord + ". That one cell is enough to <b>slash " + c.bond + " GNOT</b>.");
    // pulse the cell on the main board
    const tp = performance.now();
    const pulse = () => { if (!live(t) || c.proofBuilt) return; drawBoard(claimed, { dim: true, mark: target, t: ((performance.now() - tp) / 1100) % 1 }); requestAnimationFrame(pulse); };
    $("bd-lab").textContent = "proposer says"; if (!RM) requestAnimationFrame(pulse); else drawBoard(claimed, { dim: true, mark: target });
    setCTA("Hold to build the proof", () => buildProof(c, g, target, t), "pink pulse", true);
  }

  async function buildProof(c, g, target, t) {
    c.proofBuilt = true; setCTA("Building proof…", null, "pink");
    drawBoard(c.claim.boards[g], { dim: true, mark: target });
    const L = F.levels(c.claim.leaves), p1 = F.proof(c.claim.leaves, g - 1, L), p2 = F.proof(c.claim.leaves, g, L);
    $("spotbox").hidden = true; $("proofbox").hidden = false; $("pf").innerHTML = "";
    if (window.innerWidth < 1000) $("proofbox").scrollIntoView({ behavior: RM ? "auto" : "smooth", block: "center" });
    $("pf-n").textContent = "2 × " + p1.length + " hashes + 1 board";
    say("Two Merkle paths tie <b>board " + (g - 1) + "</b> and the claimed <b>leaf " + g + "</b> to the root " + c.rootHex.slice(0, 8) + "… on-chain. No other generation is needed.");
    for (let l = 0; l <= 11; l++) {
      drawTree(l, g);
      if (l < 11) $("pf").insertAdjacentHTML("beforeend", "<li><span>L" + l + '</span><span class="mint">' + F.toHex(p1[l]).slice(0, 12) + '…</span><span class="pink">' + F.toHex(p2[l]).slice(0, 12) + "…</span></li>");
      $("pf").scrollTop = 1e6; sfx.tick(l / 11); await sleep(120); if (!live(t)) { busy = false; return; }
    }
    sfx.good();
    setCTA("Submit Challenge", () => submit(c, g, t), "pink pulse");
  }

  async function submit(c, g, t) {
    setCTA("Submitting…", null, "pink");
    const ts = toast("Signing Challenge(#" + c.id + ")", "gnokey maketx call -func Challenge", "run");
    await sleep(650); ts.set("Broadcasting to the arena realm", "gas wanted 60,000,000 · 2 paths · 1 board");
    await sleep(850); block++; paintBlk();
    ts.set("Included in block #" + block.toLocaleString("en-US"), "gas used 45,753,132 · Step ran once", "ok").done(3200);
    log("Challenge #" + c.id + " gen " + g + " · paths OK, Step(" + (g - 1) + ") ≠ leaf " + g + " → <b>slashed</b>", "bad");
    setStatus(c, "slashed", "slashed by you"); $("i-bond").classList.add("gone");
    busy = false;
    const net = c.bond - FEE;
    me.caught++; me.streak++; me.earned += net; const from = me.bal; me.bal += net; save();
    say("<b class=\"pink\">Slashed.</b> The realm checked both paths, ran <code>Step</code> once on board " + (g - 1) + " and got a different leaf. The bond is yours.");
    await payout(c, net, from);
    renderMe(true);
    const s = $("s-streak-box"); s.classList.remove("fire"); void s.offsetWidth; s.classList.add("fire");
    addXP(50 + Math.min(5, me.streak - 1) * 10, me.streak > 1 ? me.streak + "× streak" : "liar slashed");
    if (live(t)) { setCTA("Next claim →", nextClaim, "sun"); }
  }

  // ---------- payout: card, coins, confetti ----------
  async function payout(c, net, from) {
    const po = $("payout"); $("po-amt").textContent = "+0.000"; $("po-blk").textContent = "#" + block.toLocaleString("en-US");
    $("po-sub").textContent = "bond " + c.bond + " GNOT − gas & storage " + FEE.toFixed(3) + " (measured on Onyx)";
    po.hidden = false; sfx.win(); buzz([40, 30, 40, 30, 120]); confetti();
    countTo($("po-amt"), 0, net, 900, 3, "+"); setTimeout(() => { $("po-amt").textContent = "+" + net.toFixed(3); }, RM ? 0 : 950);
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
    countTo($("bal"), from, me.bal, 1300, 3);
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

  // ---------- boot ----------
  function redraw() { if (cur && last && !$("work").hidden) { drawBoard(last[0], last[1]); if (cur.st) drawStrip(cur.st); } }
  const ro = new ResizeObserver(() => redraw()); ro.observe($("bd"));
  $("go").onclick = () => { ac(); const c = claims.find((x) => x.status === "open" && x.liar) || claims[0]; if (c) select(c); };
  $("next").onclick = nextClaim;
  // first claims arrive one by one; the first liar is guaranteed for the onboarding button
  spawn(true);
  setTimeout(() => spawn(false), RM ? 0 : 700);
  setTimeout(() => spawn(true), RM ? 0 : 1400);
  scheduleSpawn();
})();
