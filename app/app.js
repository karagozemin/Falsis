// Falsis web app: reads the arena realm over JSON-RPC, runs the Life engine and
// the Merkle trace in the browser, and signs calls through the Adena wallet
// (or prints the equivalent gnokey command). It never sees a key.
(function () {
  "use strict";
  const F = window.Falsis;
  const ADDR = "g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz";
  const PKG = "gno.land/r/" + ADDR + "/falsis/arena";
  const NETS = {
    mainnet: { name: "Mainnet", chain: "gnoland-1", rpc: "https://rpc.gno.land", remote: "https://rpc.gno.land:443", web: "https://gno.land" },
    testnet: { name: "Onyx testnet", chain: "onyx-1", rpc: "https://rpc.onyx.testnets.gno.land", remote: "https://rpc.onyx.testnets.gno.land:443", web: "https://onyx.testnets.gno.land" },
  };
  const C = { bg: "#0B0F1A", grid: "#161D30", alive: "#3CF2A6", dim: "#1d6e53", red: "#FF3D7F", green: "#4CC9FF" };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const SAFE = /^[A-Za-z0-9._:\/@+-]+$/;

  const state = { net: "testnet", pkgStatus: {}, seed: F.empty(), trace: null, playing: false, claimView: null, calls: {} };

  // ---------- RPC ----------
  async function abci(path, data, net) {
    const body = { jsonrpc: "2.0", id: 1, method: "abci_query", params: { path, data: btoa(unescape(encodeURIComponent(data))) } };
    const res = await fetch(NETS[net || state.net].rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    if (!res.ok) throw new Error("RPC HTTP " + res.status);
    const j = await res.json();
    if (j.error) throw new Error(j.error.message || "RPC error");
    const r = j.result.response.ResponseBase || j.result.response;
    if (r.Error) {
      const log = String(r.Log || "").split("\n").find((l) => l.trim() && !/^-*= ?Error/.test(l)) || "query failed";
      throw new Error(log.replace(/^Data: /, ""));
    }
    return r.Data ? decodeURIComponent(escape(atob(r.Data))) : "";
  }
  async function qeval(expr) {
    const out = (await abci("vm/qeval", PKG + "." + expr)).trim();
    const m = out.match(/^\(([\s\S]*) (\w+)\)$/);
    if (!m) throw new Error("unexpected answer: " + out.slice(0, 80));
    return m[2] === "string" ? JSON.parse(m[1]) : m[1];
  }
  const qrender = (path) => abci("vm/qrender", PKG + ":" + path);
  function parseInfo(s) {
    const m = s.match(/^gens:(\d+);root:([0-9a-f]{64});seed:([0-9a-f]{1024});status:(\w+);deadline:(\d+);height:(\d+)$/);
    if (!m) throw new Error("unexpected ClaimInfo answer");
    return { gens: +m[1], root: m[2], seed: m[3], status: m[4], deadline: +m[5], height: +m[6] };
  }
  async function pkgStatus(net) {
    const prev = state.net; state.net = net;
    try { const j = JSON.parse(await abci("vm/qpkgmeta_json", PKG)); return j.status || "unknown"; }
    catch (e) { return "unknown"; } finally { state.net = prev; }
  }

  // ---------- drawing ----------
  function draw(canvas, b, opts) {
    opts = opts || {};
    const ctx = canvas.getContext("2d"), n = canvas.width, s = n / 64;
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, n, n);
    if (s >= 4) { ctx.fillStyle = C.grid; for (let i = 0; i <= 64; i++) { ctx.fillRect(Math.round(i * s), 0, 1, n); ctx.fillRect(0, Math.round(i * s), n, 1); } }
    ctx.fillStyle = opts.color || C.alive;
    for (let k = 0; k < 4096; k++) if (b[k]) ctx.fillRect((k & 63) * s + 1, (k >> 6) * s + 1, s - 1, s - 1);
    if (opts.diff) {
      opts.diff.forEach((k) => {
        const claimedAlive = opts.claimed[k] === 1;
        ctx.fillStyle = claimedAlive ? C.red : C.green;
        ctx.fillRect((k & 63) * s + 1, (k >> 6) * s + 1, s - 1, s - 1);
        ctx.strokeStyle = ctx.fillStyle; ctx.lineWidth = 2; ctx.beginPath();
        ctx.arc((k & 63) * s + s / 2, (k >> 6) * s + s / 2, s * 1.8, 0, 2 * Math.PI); ctx.stroke();
      });
    }
  }
  function boardFigure(b, caption, opts) {
    const fig = document.createElement("figure");
    const cv = document.createElement("canvas"); cv.width = cv.height = 384; cv.className = "board";
    cv.setAttribute("role", "img"); cv.setAttribute("aria-label", caption);
    draw(cv, b, opts); fig.appendChild(cv);
    const cap = document.createElement("figcaption"); cap.textContent = caption; fig.appendChild(cap);
    return fig;
  }

  // ---------- markdown from Render (untrusted: escape everything) ----------
  function inline(text) {
    const codes = [];
    let s = esc(text).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return "\u0000" + (codes.length - 1) + "\u0000"; });
    s = s.replace(/!\[([^\]]*)\]\((data:image\/svg\+xml;base64,[A-Za-z0-9+\/=]+)\)/g, (_, a, src) => '<img alt="' + a + '" src="' + src + '">');
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, href) => {
      if (/^\/(r|p)\//.test(href)) return '<a href="' + NETS[state.net].web + href + '" target="_blank" rel="noopener">' + t + "</a>";
      if (/^https?:\/\//.test(href)) return '<a href="' + href + '" target="_blank" rel="noopener">' + t + "</a>";
      return t;
    });
    s = s.replace(/\*\*([^*]+)\*\*/g, "<b>$1</b>").replace(/(^|[\s(])_([^_]+)_(?=$|[\s).,:;])/g, "$1<i>$2</i>");
    return s.replace(/\u0000(\d+)\u0000/g, (_, i) => "<code>" + codes[+i] + "</code>");
  }
  function md(src) {
    const lines = src.split("\n"); let out = "", i = 0;
    while (i < lines.length) {
      const l = lines[i];
      if (/^```/.test(l)) { let code = ""; i++; while (i < lines.length && !/^```/.test(lines[i])) code += lines[i++] + "\n"; i++; out += "<pre><code>" + esc(code) + "</code></pre>"; continue; }
      if (/^\|/.test(l)) {
        const rows = []; while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
        const cells = (r) => r.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
        out += "<table>"; rows.forEach((r, k) => { if (/^\|[\s|:-]+\|$/.test(r)) return; const tag = k === 0 ? "th" : "td"; out += "<tr>" + cells(r).map((c) => "<" + tag + ">" + inline(c) + "</" + tag + ">").join("") + "</tr>"; });
        out += "</table>"; continue;
      }
      const h = l.match(/^(#{1,4}) (.*)$/); if (h) { const n = Math.min(h[1].length + 1, 4); out += "<h" + n + ">" + inline(h[2]) + "</h" + n + ">"; i++; continue; }
      if (/^> /.test(l)) { out += "<blockquote>" + inline(l.slice(2)) + "</blockquote>"; i++; continue; }
      if (/^\d+\. /.test(l) || /^- /.test(l)) { out += "<p>" + inline(l) + "</p>"; i++; continue; }
      if (!l.trim()) { i++; continue; }
      let para = l; i++;
      while (i < lines.length && lines[i].trim() && !/^(#|\||>|```|- |\d+\. )/.test(lines[i])) para += " " + lines[i++];
      out += "<p>" + inline(para) + "</p>";
    }
    return out;
  }

  // ---------- network ----------
  function netCmdHeader() { const n = NETS[state.net]; return "# network: " + state.net + " (" + n.chain + ")\n"; }
  function gnokeyCall(fn, args, opts) {
    const n = NETS[state.net];
    state.calls[fn] = { fn, args: args.slice(), send: opts.send || "", fee: parseInt(opts.fee, 10), gas: opts.gas };
    let s = netCmdHeader() + "gnokey maketx call \\\n  -pkgpath " + PKG + " -func " + fn + " \\\n";
    args.forEach((a) => (s += "  -args '" + a + "' \\\n"));
    if (opts.send) s += "  -send " + opts.send + " \\\n";
    s += "  -max-deposit " + opts.maxDeposit + " \\\n";
    s += "  -gas-fee " + opts.fee + " -gas-wanted " + opts.gas + " -broadcast \\\n  -chainid " + n.chain + " -remote " + n.remote + " \\\n  " + opts.key + "\n";
    return s;
  }
  async function refreshStatus() {
    const dot = $("rpc-dot"), txt = $("rpc-text");
    const net = state.net;
    if (!dot.classList.contains("ok")) { dot.className = "dot wait"; txt.textContent = "connecting…"; }
    try {
      const r = await fetch(NETS[net].rpc + "/status").then((x) => x.json());
      if (net !== state.net) return;
      const h = r.result.sync_info.latest_block_height;
      if (txt.dataset.h !== h) { txt.dataset.h = h; dot.className = "dot ok"; txt.innerHTML = esc(NETS[net].chain) + " · block <b class=\"blk\">" + esc(Number(h).toLocaleString("en-US")) + "</b>"; }
    } catch (e) { dot.className = "dot bad"; txt.textContent = "RPC unreachable"; }
  }
  function banner() {
    const st = state.pkgStatus[state.net], el = $("net-banner");
    if (state.net === "mainnet") {
      el.innerHTML = '<div class="banner ok"><b>Gno.land mainnet</b> · gnoland-1 · realm <a class="mono" target="_blank" rel="noopener" href="' + NETS.mainnet.web + "/r/" + ADDR + '/falsis/arena">' + esc(PKG) + "</a>" +
        (st === "live" ? "" : ' · <span class="muted">package activation by mainnet approvers in progress</span>') + "</div>";
    } else {
      el.innerHTML = '<div class="banner ok"><b>Onyx testnet</b> · same code as mainnet, fully demonstrated (honest claim finalized, lies slashed at generation 617).</div>';
    }
  }
  async function setNet(net, keepView) {
    state.net = net;
    $("net-mainnet").setAttribute("aria-pressed", net === "mainnet"); $("net-testnet").setAttribute("aria-pressed", net === "testnet");
    if (!state.pkgStatus[net]) state.pkgStatus[net] = await pkgStatus(net);
    banner(); refreshStatus(); saveHash();
    if (!keepView) state.claimView = null;
    loadArena();
    netL.forEach((f) => { try { f(net); } catch (e) { /* listener */ } });
  }
  const netL = [], walletL = [];

  // ---------- arena ----------
  function badge(info) {
    if (info.status === "open" && info.height > info.deadline) return '<span class="badge b-wait">awaiting finalize</span>';
    const cls = { open: "b-open", slashed: "b-slashed", final: "b-final" }[info.status] || "";
    return '<span class="badge ' + cls + '">' + esc(info.status) + "</span>";
  }
  async function loadArena() {
    const stats = $("stats"), body = $("claims");
    $("realm-link").innerHTML = 'Realm: <a target="_blank" rel="noopener" href="' + NETS[state.net].web + "/r/" + ADDR + '/falsis/arena">' + esc(PKG) + "</a>";
    if (state.claimView) return showClaim(state.claimView);
    $("arena-home").hidden = false; $("arena-claim").hidden = true;
    if (state.pkgStatus[state.net] !== "live") {
      stats.innerHTML = ""; body.innerHTML = '<tr><td colspan="5" class="muted">No claims on ' + esc(NETS[state.net].name) + ' yet. Open the first one from “Create claim”.</td></tr>'; return;
    }
    stats.innerHTML = '<div class="card"><div class="k">Loading</div><div class="v">…</div></div>';
    try {
      const home = await qrender("");
      const m = home.match(/\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*(\d+)\s*\|\s*([\d.,]+ GNOT)\s*\|\s*([\d.,]+ GNOT)\s*\|/);
      const lab = ["Claims", "Open", "Slashed", "Final", "Bonds at stake", "Bonds slashed"];
      stats.innerHTML = m ? lab.map((k, i) => '<div class="card"><div class="k">' + k + '</div><div class="v">' + esc(m[i + 1]) + "</div></div>").join("") : "";
      const count = +(await qeval("ClaimCount()"));
      if (!count) { body.innerHTML = '<tr><td colspan="5" class="muted">No claims yet. Be the first proposer.</td></tr>'; return; }
      const ids = []; for (let id = count; id >= Math.max(1, count - 24); id--) ids.push(id);
      const infos = await Promise.all(ids.map((id) => qeval("ClaimInfo(" + id + ")").then(parseInfo).catch(() => null)));
      body.innerHTML = ids.map((id, k) => {
        const x = infos[k]; if (!x) return "<tr><td>" + id + '</td><td colspan="4" class="muted">unreadable</td></tr>';
        return '<tr class="click" tabindex="0" data-id="' + id + '"><td class="mono">' + id + "</td><td>" + badge(x) + '</td><td class="mono">' + x.gens + '</td><td class="mono">' + x.deadline + '</td><td class="mono">' + x.root.slice(0, 16) + "…</td></tr>";
      }).join("");
      body.querySelectorAll("tr.click").forEach((tr) => {
        const go = () => showClaim(+tr.dataset.id);
        tr.onclick = go; tr.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } };
      });
    } catch (e) {
      stats.innerHTML = ""; body.innerHTML = '<tr><td colspan="5" class="muted">Could not read the realm: ' + esc(e.message) + "</td></tr>";
    }
  }
  async function showClaim(id) {
    state.claimView = id; saveHash();
    $("arena-home").hidden = true; $("arena-claim").hidden = false;
    $("claim-gnoweb").href = NETS[state.net].web + "/r/" + ADDR + "/falsis/arena:claim/" + id;
    const el = $("claim-body"); el.innerHTML = '<p class="muted">Loading claim #' + id + "…</p>";
    try {
      const page = await qrender("claim/" + id);
      el.innerHTML = md(page.replace(/\[Back to the arena\]\([^)]*\)\s*$/, ""));
      const uri = (page.match(/\| Published trace \| (\S+) \|/) || [])[1];
      $("claim-watch").onclick = () => { $("w-claim").value = id; $("w-url").value = uri || ""; selectTab("watch"); runWatch(); };
      const fin = $("claim-final"); fin.hidden = true;
      try {
        const info = parseInfo(await qeval("ClaimInfo(" + id + ")"));
        if (info.status === "open" && info.height > info.deadline) {
          fin.hidden = false; fin.dataset.claim = id;
          state.calls.Finalize = { fn: "Finalize", args: [String(id)], send: "", fee: 30000, gas: 15000000 };
        }
      } catch (e) { /* the page above is still useful */ }
    } catch (e) { el.innerHTML = '<p class="muted">Could not read claim #' + id + ": " + esc(e.message) + "</p>"; }
  }

  // ---------- create ----------
  const PRESETS = [["rpentomino", "R-pentomino"], ["acorn", "Acorn"], ["diehard", "Diehard"], ["glider", "Glider"], ["gosper", "Gosper glider gun"], ["empty", "Empty board"]];
  function setSeed(b) { state.seed = b; draw($("seed-canvas"), b); $("seed-pop").textContent = F.population(b); }
  function initCreate() {
    $("preset").innerHTML = PRESETS.map(([k, n]) => '<option value="' + k + '">' + n + "</option>").join("");
    $("preset").onchange = () => setSeed($("preset").value === "empty" ? F.empty() : F.boardFromHex(window.FALSIS_PRESETS[$("preset").value]));
    $("seed-clear").onclick = () => { $("preset").value = "empty"; setSeed(F.empty()); };
    setSeed(F.boardFromHex(window.FALSIS_PRESETS.rpentomino));
    const cv = $("seed-canvas"); let paint = null;
    const cell = (e) => { const r = cv.getBoundingClientRect(); const c = Math.floor((e.clientX - r.left) / r.width * 64), w = Math.floor((e.clientY - r.top) / r.height * 64); return c >= 0 && c < 64 && w >= 0 && w < 64 ? w * 64 + c : -1; };
    cv.addEventListener("pointerdown", (e) => { const k = cell(e); if (k < 0) return; cv.setPointerCapture(e.pointerId); paint = state.seed[k] ? 0 : 1; const b = state.seed.slice(); b[k] = paint; setSeed(b); });
    cv.addEventListener("pointermove", (e) => { if (paint === null) return; const k = cell(e); if (k < 0 || state.seed[k] === paint) return; const b = state.seed.slice(); b[k] = paint; setSeed(b); });
    const end = () => (paint = null); cv.addEventListener("pointerup", end); cv.addEventListener("pointercancel", end);
    $("compute").onclick = compute;
    $("demo-lie").onclick = () => {
      $("preset").value = "rpentomino"; setSeed(F.boardFromHex(window.FALSIS_PRESETS.rpentomino));
      $("gens").value = 1024; $("cheat").value = 617; $("window").value = 300; $("bond").value = 1; $("boards").value = "1";
      $("uri").value = "https://raw.githubusercontent.com/karagozemin/Falsis/main/demo/lie.json"; // identical trace, already public
      compute();
    };
    $("play-range").oninput = () => { stop(); showGen(+$("play-range").value); };
    $("play-btn").onclick = () => (state.playing ? stop() : play());
    $("dl-trace").onclick = () => {
      const t = state.trace; if (!t) return;
      const blob = new Blob([JSON.stringify(t.file, null, 1)], { type: "application/json" });
      const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = t.cheat ? "lie.json" : "trace.json"; a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    };
  }
  function fail(el, msg) { el.innerHTML = '<div class="banner bad">' + esc(msg) + "</div>"; }
  function compute() {
    const gens = +$("gens").value, cheat = +$("cheat").value, win = +$("window").value, bond = Math.round(+$("bond").value * 1e6);
    const uri = $("uri").value.trim(), key = $("keyname").value.trim(), withBoards = $("boards").value === "1";
    const out = $("create-out"), lie = $("out-lie");
    const err = !(Number.isInteger(gens) && gens >= 1 && gens <= 4096) ? "Generations must be 1–4096."
      : !(Number.isInteger(cheat) && cheat >= 0 && cheat <= gens) ? "The demo lie must be 0 (honest) or a generation from 1 to the number of generations."
      : !(Number.isInteger(win) && win >= 30 && win <= 200000) ? "The window must be 30–200,000 blocks."
      : !(bond >= 1000000) ? "The bond must be at least 1 GNOT."
      : !F.validURI(uri) ? "Enter the public http(s) or ipfs:// URL where you will publish the trace file (at most 200 characters, no spaces or quotes)."
      : !SAFE.test(key) ? "The key name contains characters that are unsafe in a shell command." : "";
    out.hidden = false;
    if (err) { $("out-root").textContent = "—"; $("out-summary").textContent = ""; fail(lie, err); $("open-cmd").textContent = ""; state.trace = null; return; }
    $("compute").disabled = true; $("compute").textContent = "Computing…";
    setTimeout(() => {
      const t0 = performance.now();
      const t = F.build(state.seed, gens, cheat);
      const file = F.traceFile(state.seed, gens, t, withBoards);
      const ms = Math.round(performance.now() - t0);
      state.trace = { t, file, cheat, gens };
      $("out-root").textContent = file.root;
      $("out-summary").textContent = gens + " generations, " + (gens + 1) + " leaves, tree depth " + F.depth(gens) + ". Seed " + F.population(state.seed) + " cells → final " + F.population(t.boards[gens]) + " cells. Computed in " + ms + " ms.";
      lie.innerHTML = cheat ? '<div class="banner bad"><b>Deliberate lie at generation ' + cheat + '.</b> For demos with your own wallets only: any watcher can prove it and take the bond.</div>' : "";
      $("open-cmd").textContent = gnokeyCall("OpenClaim",
        [file.seed, F.boardHex(t.boards[gens]), String(gens), file.root, F.encodePath(F.proof(t.leaves, 0)), F.encodePath(F.proof(t.leaves, gens)), String(win), uri],
        { send: bond + "ugnot", maxDeposit: "2000000ugnot", fee: "100000ugnot", gas: 50000000, key });
      $("play-range").max = gens; $("play-range").value = 0; showGen(0);
      $("compute").disabled = false; $("compute").textContent = "Compute trace";
    }, 20);
  }
  function showGen(g) { const b = state.trace.t.boards[g]; draw($("play-canvas"), b); $("play-gen").textContent = g; $("play-pop").textContent = F.population(b); $("play-range").value = g; }
  function play() {
    if (!state.trace) return; state.playing = true; $("play-btn").textContent = "Pause";
    let g = +$("play-range").value; if (g >= state.trace.gens) g = 0;
    const tick = () => { if (!state.playing) return; showGen(g); if (g >= state.trace.gens) return stop(); g = Math.min(state.trace.gens, g + 4); requestAnimationFrame(tick); };
    tick();
  }
  function stop() { state.playing = false; $("play-btn").textContent = "Play"; }

  // ---------- watch ----------
  function steps() { const ul = $("w-steps"); ul.innerHTML = ""; return (text, cls) => { const li = document.createElement("li"); li.className = cls || "run"; li.textContent = text; ul.appendChild(li); return li; }; }
  async function runWatch() {
    const add = steps(), out = $("w-out"); out.innerHTML = ""; $("w-anim").innerHTML = "";
    const id = +$("w-claim").value, key = $("w-key").value.trim();
    if (!(Number.isInteger(id) && id >= 1)) return add("claim id must be a positive number", "bad");
    if (!SAFE.test(key)) return add("key name contains characters that are unsafe in a shell command", "bad");
    $("w-run").disabled = true;
    try {
      let s = add("reading claim #" + id + " on " + NETS[state.net].chain + " (ClaimInfo)…");
      let info;
      try { info = parseInfo(await qeval("ClaimInfo(" + id + ")")); } catch (e) { s.className = "bad"; s.textContent = "could not read claim #" + id + " on-chain: " + e.message + ". Refusing to build a challenge for an unverified claim."; return; }
      s.className = "ok"; s.textContent = "claim #" + id + ": " + info.gens + " generations, status " + info.status + ", deadline " + info.deadline + ", block " + info.height;

      let tf, file = $("w-file").files[0], url = $("w-url").value.trim();
      if (!file && !url) { try { url = ((await qrender("claim/" + id)).match(/\| Published trace \| (\S+) \|/) || [])[1] || ""; $("w-url").value = url; } catch (e) { /* ignore */ } }
      s = add(file ? "reading local file " + file.name + "…" : "downloading trace from " + url + "…");
      try {
        let text;
        if (file) { if (file.size > 30e6) throw new Error("file too large"); text = await file.text(); }
        else { if (!/^https?:\/\//.test(url)) throw new Error("no http(s) trace URL"); const r = await fetch(url); if (!r.ok) throw new Error("HTTP " + r.status); text = await r.text(); if (text.length > 30e6) throw new Error("file too large"); }
        tf = JSON.parse(text);
      } catch (e) { s.className = "bad"; s.textContent = "could not load the trace: " + e.message + " (data availability: without the trace nobody can build a proof)"; return; }
      s.className = "ok"; s.textContent = "trace loaded: " + (tf.leaves ? tf.leaves.length : 0) + " leaves" + (Array.isArray(tf.boards) ? ", with boards" : ", hash only");

      s = add("checking the trace against the claim (protocol, root, seed, generations)…");
      await new Promise((r) => setTimeout(r, 10));
      let res;
      try { res = F.check(tf); } catch (e) { s.className = "bad"; s.textContent = "trace rejected: " + e.message; return; }
      const mism = tf.gens !== info.gens ? "claim has " + info.gens + " generations, trace has " + tf.gens
        : tf.root !== info.root ? "claim root " + info.root.slice(0, 12) + "… does not match trace root " + String(tf.root).slice(0, 12) + "…"
        : tf.seed !== info.seed ? "claim seed does not match the trace seed" : "";
      if (mism) { s.className = "bad"; s.textContent = mism + ". This trace does not belong to the claim."; return; }
      s.className = "ok"; s.textContent = "trace matches claim #" + id + " on-chain (root " + info.root.slice(0, 12) + "…)";

      const open = info.status === "open" && info.height <= info.deadline;
      add(open ? "claim is open for " + (info.deadline - info.height) + " more block(s)" : "claim is " + (info.status === "open" ? "past its deadline" : info.status) + ": it can no longer be challenged (showing the analysis only)", open ? "ok" : "bad");
      add("recomputed all " + res.gens + " generations from the seed", "ok");
      await leafStrip($("w-anim"), res.gens + 1, res.ok ? -1 : res.firstBad);

      if (res.ok) { out.innerHTML = '<div class="verdict ok">All ' + res.gens + " generations check out.</div><p class=\"muted\">Nothing to challenge." + (open ? " If nobody proves fraud before block " + info.deadline + ", anyone can call Finalize." : "") + "</p>"; return; }
      if (res.firstBad === 0) { out.innerHTML = '<div class="verdict bad">Generation 0 differs from the seed.</div>'; return; }
      const g = res.firstBad;
      let html = '<div class="verdict bad">Fraud at generation ' + g + "</div><p class=\"muted\">The transition " + (g - 1) + " → " + g + " is wrong" +
        (res.diff ? ": <b>" + res.diff.length + "</b> cell(s) differ from the honest generation." : ". The trace is hash-only, so the claimed board is unknown: the realm will show the recomputed board and the mismatching leaf.") + "</p>";
      out.innerHTML = html;
      const grid = document.createElement("div"); grid.className = res.claimed ? "grid3" : "grid2";
      grid.appendChild(boardFigure(res.prev, "Generation " + (g - 1) + " (committed, correct)"));
      grid.appendChild(boardFigure(res.honest, "Generation " + g + " recomputed honestly"));
      if (res.claimed) grid.appendChild(boardFigure(res.honest, "Claimed generation " + g + ": differences marked", { color: C.dim, diff: res.diff, claimed: res.claimed }));
      out.appendChild(grid);
      if (res.claimed) out.insertAdjacentHTML("beforeend", '<div class="legend"><span><span class="sw" style="background:' + C.red + '"></span>claimed alive, actually dead</span><span><span class="sw" style="background:' + C.green + '"></span>actually alive, claimed dead</span></div>');
      if (open) {
        const cmd = gnokeyCall("Challenge", [String(id), String(g), F.boardHex(res.prev), res.prevPath, res.claimedArg, res.claimedPath], { maxDeposit: "200000ugnot", fee: "120000ugnot", gas: 60000000, key });
        out.insertAdjacentHTML("beforeend", "<h3>Challenge command</h3><p class=\"small muted\">The realm verifies both Merkle paths and recomputes generation " + g + " once. If you are first, the " + "bond goes to the key that signs.</p><div class=\"actions\"><button class=\"btn primary\" data-sign=\"Challenge\" data-claim=\"" + id + "\">Challenge with Adena</button><button class=\"btn\" data-copy=\"ch-cmd\">Copy gnokey command</button></div><pre class=\"cmd\" id=\"ch-cmd\"></pre>");
        $("ch-cmd").textContent = cmd;
      }
    } finally { $("w-run").disabled = false; }
  }

  // ---------- leaf strip: every generation lights up as it is checked ----------
  function leafStrip(box, total, bad, frames) {
    box.innerHTML = '<div class="stripbox"><div class="striphead"><span>Trace · ' + total.toLocaleString("en-US") + ' leaves</span><span class="lcount mono">0</span></div><canvas class="lstrip"></canvas></div>';
    const cv = box.querySelector(".lstrip"), cnt = box.querySelector(".lcount"), cols = Math.min(103, total), rows = Math.ceil(total / cols), d = Math.min(2, window.devicePixelRatio || 1);
    cv.style.aspectRatio = cols + " / " + rows;
    const W = Math.round(cv.clientWidth * d), H = Math.round(W * rows / cols); cv.width = W; cv.height = H;
    const x = cv.getContext("2d"), tw = W / cols, th = H / rows, g = Math.max(1, tw * 0.18);
    const upto = bad >= 0 ? bad : total;
    const paint = (n, final) => {
      x.clearRect(0, 0, W, H);
      for (let i = 0; i < total; i++) {
        x.fillStyle = i < n ? C.alive : final && i === bad ? C.red : "#2b3657";
        x.fillRect((i % cols) * tw + g / 2, Math.floor(i / cols) * th + g / 2, tw - g, th - g);
      }
      cnt.textContent = n.toLocaleString("en-US") + " / " + total.toLocaleString("en-US") + (final && bad >= 0 ? " · generation " + bad + " breaks the rules" : final ? " · all valid" : "");
      cnt.style.color = final ? (bad >= 0 ? C.red : C.alive) : "";
    };
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { paint(upto, true); return Promise.resolve(); }
    return new Promise((done) => {
      let n = 0; const stepN = Math.max(1, Math.ceil(upto / (frames || 60)));
      const tick = () => { n = Math.min(upto, n + stepN); paint(n, false); if (n < upto) requestAnimationFrame(tick); else { paint(n, true); if (bad >= 0) { box.firstChild.classList.add("hit"); } done(); } };
      requestAnimationFrame(tick);
    });
  }

  // ---------- 30-second proof tour: no wallet, no install, mainnet data ----------
  // Re-derives the fraud proof for a real slashed mainnet claim in the browser
  // and compares it with the verdict the realm recorded on-chain.
  const TOUR = { net: "mainnet", id: 3, tx: "RPOG8KmBvrdJkgtZ7squK8hexCJe96EDcSQgHviGLuI=" };
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function pathOK(rootHex, leaf, index, pathHex) {
    let h = leaf, i = index;
    for (let k = 0; k < pathHex.length; k += 64) {
      const sib = F.fromHex(pathHex.slice(k, k + 64));
      h = i % 2 === 0 ? F.nodeHash(h, sib) : F.nodeHash(sib, h); i = Math.floor(i / 2);
    }
    return F.toHex(h) === rootHex;
  }
  let touring = false;
  async function runTour() {
    if (touring) return; touring = true;
    const el = $("tour"), list = $("tour-steps"), stage = $("tour-stage"), end = $("tour-end");
    list.innerHTML = ""; stage.innerHTML = ""; end.hidden = true; $("tour-close").hidden = true;
    el.hidden = false; void el.offsetWidth; el.classList.add("show");
    const n = NETS[TOUR.net], t0 = performance.now();
    const step = (text) => { const li = document.createElement("li"); li.className = "run"; li.innerHTML = "<span class=\"ic\"></span><span class=\"tx\"></span>"; li.querySelector(".tx").textContent = text; list.appendChild(li); return { ok: (t) => { li.className = "ok"; if (t) li.querySelector(".tx").textContent = t; }, bad: (t) => { li.className = "bad"; li.querySelector(".tx").textContent = t; } }; };
    const fail = (st, msg) => { st.bad(msg); $("tour-close").hidden = false; touring = false; };
    try {
      let st = step("Reading claim #" + TOUR.id + " from Gno.land mainnet…");
      let info, page;
      try {
        const raw = (await abci("vm/qeval", PKG + ".ClaimInfo(" + TOUR.id + ")", TOUR.net)).trim().match(/^\(([\s\S]*) string\)$/);
        info = parseInfo(JSON.parse(raw[1])); page = await abci("vm/qrender", PKG + ":claim/" + TOUR.id, TOUR.net);
      } catch (e) { return fail(st, "Could not read mainnet: " + e.message); }
      const proposer = (page.match(/\| Proposer \| (g1[0-9a-z]+) \|/) || [])[1] || "?";
      const uri = (page.match(/\| Published trace \| (\S+) \|/) || [])[1];
      st.ok("Claim #" + TOUR.id + " on mainnet: " + info.gens.toLocaleString("en-US") + " generations, root " + info.root.slice(0, 10) + "…, proposer " + proposer.slice(0, 9) + "…");
      await sleep(900);

      st = step("Downloading the proposer's published trace…");
      let tf; try { const r = await fetch(uri); if (!r.ok) throw new Error("HTTP " + r.status); tf = await r.json(); } catch (e) { return fail(st, "Trace unavailable: " + e.message); }
      if (tf.root !== info.root || tf.gens !== info.gens || tf.seed !== info.seed) return fail(st, "The published trace does not match the on-chain claim.");
      st.ok("Trace downloaded: " + tf.leaves.length.toLocaleString("en-US") + " leaf hashes, root matches the chain");
      await sleep(700);

      st = step("Recomputing all " + tf.gens.toLocaleString("en-US") + " generations in your browser…");
      await sleep(30);
      const c0 = performance.now(); const res = F.check(tf); const ms = Math.round(performance.now() - c0);
      stage.innerHTML = '<div id="tour-strip"></div>';
      await leafStrip($("tour-strip"), res.gens + 1, res.ok ? -1 : res.firstBad, 150);
      if (res.ok) return fail(st, "Every generation checks out: nothing to prove.");
      const g = res.firstBad;
      st.ok("Recomputed " + tf.gens.toLocaleString("en-US") + " generations in " + ms.toLocaleString("en-US") + " ms. First broken step: generation " + g);
      await sleep(600);

      st = step("Showing the lie…");
      const grid = document.createElement("div"); grid.className = "grid3";
      grid.appendChild(boardFigure(res.prev, "Generation " + (g - 1) + ": committed, correct"));
      grid.appendChild(boardFigure(res.honest, "Generation " + g + ": what the rules say"));
      grid.appendChild(boardFigure(res.honest, "Generation " + g + ": what the proposer claimed", { color: C.dim, diff: res.diff, claimed: res.claimed }));
      stage.appendChild(grid);
      st.ok((res.diff ? res.diff.length : 1) + " cell" + (res.diff && res.diff.length === 1 ? "" : "s") + " wrong at generation " + g + ", circled in red");
      await sleep(2200);

      st = step("Building the fraud proof…");
      const leafPrev = F.leafHash(g - 1, res.prev), leafG = F.fromHex(tf.leaves[g]);
      const pOK = pathOK(info.root, leafPrev, g - 1, res.prevPath) && pathOK(info.root, leafG, g, res.claimedPath);
      const stepWrong = F.toHex(F.leafHash(g, res.honest)) !== tf.leaves[g];
      if (!pOK || !stepWrong) return fail(st, "The proof does not verify locally.");
      const depth = res.prevPath.length / 64, proofBytes = 512 + 32 + 2 * depth * 32, full = (tf.gens + 1) * 512;
      stage.insertAdjacentHTML("beforeend", '<div class="tour-proof"><div><b>' + proofBytes.toLocaleString("en-US") + ' B</b><span>the proof: board ' + (g - 1) + ', leaf ' + g + ', two ' + depth + '-hash Merkle paths</span></div><div><b>' + full.toLocaleString("en-US") + ' B</b><span>the whole computation: ' + (tf.gens + 1).toLocaleString("en-US") + ' boards</span></div><div><b>1 of ' + tf.gens.toLocaleString("en-US") + '</b><span>steps the chain re-runs to settle it</span></div></div>');
      st.ok("Proof built and checked: both Merkle paths lead to the on-chain root, and Step(" + (g - 1) + ") ≠ claimed " + g);
      await sleep(2000);

      st = step("Comparing with the verdict recorded on Gno.land mainnet…");
      const cg = +((page.match(/Fraud proven at generation (\d+)/) || [])[1] || -1);
      const blk = (page.match(/at block (\d+)/) || [])[1] || "?";
      const winner = (page.match(/bond to (g1[0-9a-z…]+)/) || [])[1] || "?";
      const cdiff = +((page.match(/\*\*(\d+)\*\* cell\(s\) disagree/) || [])[1] || -1);
      const same = info.status === "slashed" && cg === g && (!res.diff || cdiff === res.diff.length);
      if (!same) return fail(st, "Mainnet says: status " + info.status + ", generation " + cg + ". It does not match.");
      st.ok("Mainnet agrees: claim slashed at generation " + cg + ", block " + blk + ", " + cdiff + " cell differs, bond paid to " + winner);
      const secs = ((performance.now() - t0) / 1000).toFixed(1);
      end.innerHTML = '<div class="tour-verdict"><div><small>Your browser</small><b>generation ' + g + '</b></div><div class="eq">=</div><div><small>Gno.land mainnet</small><b>generation ' + cg + '</b></div></div>' +
        '<p class="muted small">Proposer <span class="mono">' + esc(proposer) + '</span> lied; a second wallet, the watcher <span class="mono">' + esc(winner) + '</span>, found it with its own copy of the trace, proved it in one transaction (<span class="mono">' + esc(TOUR.tx) + '</span>) and took the bond. Both are the Falsis team\'s demo wallets; the lie is deliberate demo data. You just re-checked it yourself in ' + secs + ' s, with no wallet.</p>' +
        '<div class="actions"><a class="btn primary" target="_blank" rel="noopener" href="' + n.web + "/r/" + ADDR + "/falsis/arena:claim/" + TOUR.id + '">See it on gno.land ↗</a><button class="btn" id="tour-hunt">Catch a liar yourself</button><button class="btn" id="tour-again">Run again</button></div>';
      end.hidden = false; $("tour-close").hidden = false;
      $("tour-hunt").onclick = () => { closeTour(); const b = document.querySelector('.views [data-view="hunt"]'); if (b) b.click(); setTimeout(() => { const go = $("go"); if (go && !go.closest("[hidden]")) go.click(); }, 150); };
      $("tour-again").onclick = () => { touring = false; runTour(); };
      end.scrollIntoView({ behavior: "smooth", block: "nearest" });
      confetti();
    } finally { touring = false; }
  }
  function closeTour() { const el = $("tour"); el.classList.remove("show"); setTimeout(() => (el.hidden = true), 200); if (/tour/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search); }

  // ---------- success sheet ----------
  function sheet(kind, title, sub, detail) {
    const el = $("sheet");
    el.className = "sheet " + kind; $("sh-title").textContent = title; $("sh-sub").textContent = sub; $("sh-detail").textContent = detail || "";
    el.hidden = false; void el.offsetWidth; el.classList.add("show");
    if (kind === "win") confetti();
  }
  function confetti() {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const cv = $("confetti"), x = cv.getContext("2d"), d = Math.min(2, window.devicePixelRatio || 1);
    cv.width = innerWidth * d; cv.height = innerHeight * d;
    const cols = ["#3CF2A6", "#FF3D7F", "#FFD23F", "#4CC9FF", "#ffffff"], ps = [];
    for (let i = 0; i < 140; i++) ps.push({ x: cv.width / 2, y: cv.height * 0.42, vx: (Math.random() - 0.5) * 24 * d, vy: (-Math.random() * 20 - 6) * d, s: (3 + Math.random() * 5) * d, c: cols[i % cols.length], r: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4 });
    const t0 = performance.now();
    const go = (t) => {
      x.clearRect(0, 0, cv.width, cv.height);
      for (const p of ps) { p.vy += 0.65 * d; p.vx *= 0.985; p.x += p.vx; p.y += p.vy; p.r += p.vr; x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c; x.fillRect(-p.s / 2, -p.s / 4, p.s, p.s / 2); x.restore(); }
      if (t - t0 < 2400) requestAnimationFrame(go); else x.clearRect(0, 0, cv.width, cv.height);
    };
    requestAnimationFrame(go);
  }

  // ---------- Adena wallet ----------
  const W = { addr: null };
  const adena = () => window.adena;
  function paintWallet() {
    const b = $("wallet-btn");
    if (W.addr) { b.textContent = W.addr.slice(0, 6) + "…" + W.addr.slice(-4); b.classList.add("on"); b.title = W.addr; }
    else { b.textContent = adena() ? "Connect Adena" : "Install Adena"; b.classList.remove("on"); }
    walletL.forEach((f) => { try { f(W.addr); } catch (e) { /* listener */ } });
  }
  async function ensureNet() {
    const a = adena(), n = NETS[state.net];
    const acc = await a.GetAccount();
    if (acc && acc.data && acc.data.chainId === n.chain) return;
    let r = await a.SwitchNetwork(n.chain);
    if (!r || r.status !== "success") {
      await a.AddNetwork({ chainId: n.chain, chainName: n.name, rpcUrl: n.remote });
      r = await a.SwitchNetwork(n.chain);
    }
    if (!r || r.status !== "success") throw new Error((r && r.message) || "Adena could not switch to " + n.chain);
  }
  async function connect() {
    const a = adena();
    if (!a) { window.open("https://adena.app", "_blank", "noopener"); throw new Error("Adena is not installed. Install it, reload this page, or use the gnokey command."); }
    const r = await a.AddEstablish("Falsis");
    if (r && r.status === "failure" && r.type !== "ALREADY_CONNECTED") throw new Error(r.message || "connection rejected");
    await ensureNet();
    const acc = await a.GetAccount();
    if (!acc || acc.status !== "success") throw new Error((acc && acc.message) || "could not read the Adena account");
    W.addr = acc.data.address; paintWallet();
    try { a.On("changedAccount", (x) => { W.addr = typeof x === "string" ? x : null; paintWallet(); }); } catch (e) { /* older Adena */ }
  }
  function txbox(html, cls) { const t = $("txbox"); t.className = "txbox " + (cls || ""); t.innerHTML = html; t.hidden = false; }
  // send signs one realm call on the selected network and resolves with Adena's result data.
  async function send(call) {
    if (!W.addr) await connect(); else await ensureNet();
    const msg = { type: "/vm.m_call", value: { caller: W.addr, send: call.send || "", pkg_path: PKG, func: call.fn, args: call.args } };
    const r = await adena().DoContract({ messages: [msg], gasFee: call.fee, gasWanted: call.gas, memo: "falsis" });
    if (!r || r.status !== "success") throw new Error((r && (r.message || r.type)) || "transaction rejected");
    return r.data || {};
  }
  async function balance(addr, net) {
    const out = await abci("bank/balances/" + addr, "", net);
    const m = String(out).match(/(\d+)ugnot/); return m ? +m[1] : 0;
  }
  async function sign(call, onDone) {
    try {
      txbox("<b>Confirm in Adena…</b><br><span class=\"mono\">" + esc(call.fn) + "(" + esc(call.args.length > 2 ? call.args[0].slice(0, 12) + "…" : call.args.join(", ")) + ")</span>", "run");
      const d = await send(call);
      $("txbox").hidden = true;
      const where = (d.height ? "block " + d.height : "confirmed") + (d.hash ? " · tx " + String(d.hash) : "");
      if (call.fn === "Challenge") sheet("win", "Fraud proven", "Claim #" + call.args[0] + " is slashed. Its bond was paid to your wallet.", where);
      else if (call.fn === "OpenClaim") sheet("ok", "Claim is live", "Your bond is locked. Watchers can now verify the trace.", where);
      else sheet("ok", "Finalized", "Claim #" + call.args[0] + " settled.", where);
      if (onDone) onDone(d);
    } catch (e) { txbox("<b>" + esc(call.fn) + " failed.</b> " + esc(e.message || e), "bad"); }
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-sign]"); if (!b) return;
    const call = state.calls[b.dataset.sign]; if (!call) return;
    const id = b.dataset.claim;
    sign(call, () => {
      if (call.fn === "OpenClaim") { state.claimView = null; selectTab("arena"); loadArena(); }
      else { selectTab("arena"); showClaim(+id); }
    });
  });

  // ---------- tabs, hash, copy ----------
  const TABS = ["arena", "create", "watch", "docs"].filter((t) => document.getElementById("tab-" + t));
  function selectTab(name) {
    TABS.forEach((t) => { $("tab-" + t).setAttribute("aria-selected", t === name); $(t).hidden = t !== name; });
    state.tab = name; saveHash();
  }
  function saveHash() {
    if (state.booting) return; // keep plain #section anchors intact on load
    const p = new URLSearchParams(); p.set("net", state.net); if (state.tab && state.tab !== "arena") p.set("tab", state.tab);
    if (state.claimView && (!state.tab || state.tab === "arena")) p.set("claim", state.claimView);
    history.replaceState(null, "", "#" + p.toString());
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-copy]"); if (!b) return;
    navigator.clipboard.writeText($(b.dataset.copy).textContent).then(() => { const t = b.textContent; b.textContent = "Copied"; setTimeout(() => (b.textContent = t), 1200); });
  });

  async function init() {
    TABS.forEach((t, i) => {
      const el = $("tab-" + t); el.onclick = () => selectTab(t);
      el.onkeydown = (e) => { const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0; if (d) { const n = TABS[(i + d + TABS.length) % TABS.length]; selectTab(n); $("tab-" + n).focus(); } };
    });
    $("net-mainnet").onclick = () => setNet("mainnet"); $("net-testnet").onclick = () => setNet("testnet");
    $("back").onclick = () => { state.claimView = null; saveHash(); loadArena(); };
    $("w-run").onclick = runWatch;
    $("w-claim").oninput = () => { $("w-url").value = ""; };
    initCreate();
    paintWallet(); setTimeout(paintWallet, 800); // Adena injects after load
    $("wallet-btn").onclick = () => connect().catch((e) => txbox(esc(e.message), "bad"));
    $("txbox").onclick = () => ($("txbox").hidden = true);
    document.querySelectorAll("[data-tour]").forEach((b) => (b.onclick = runTour));
    $("tour-close").onclick = closeTour;
    $("tour").addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("tour-close").hidden) closeTour(); });
    $("sh-ok").onclick = () => { $("sheet").classList.remove("show"); setTimeout(() => ($("sheet").hidden = true), 200); };
    setInterval(() => { if (!document.hidden) refreshStatus(); }, 5000); // live block height
    document.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => { selectTab(b.dataset.go); if (b.dataset.demo) $("demo-lie").click(); window.scrollTo(0, 0); }));
    state.booting = true;
    const p = new URLSearchParams(location.hash.slice(1));
    const deep = ["net", "tab", "claim", "watch", "demo"].some((k) => p.has(k));
    selectTab(TABS.includes(p.get("tab")) ? p.get("tab") : "arena");
    if (p.get("claim")) state.claimView = +p.get("claim");
    let net = p.get("net");
    if (!NETS[net]) net = "testnet"; // Onyx by default; mainnet is one click away
    await setNet(net, true);
    state.booting = false;
    if (deep) saveHash();
    if (p.get("watch")) {
      // Deep link: follow the check down the page so the verdict is in view.
      $("w-claim").value = +p.get("watch"); selectTab("watch");
      setTimeout(() => $("w-steps").scrollIntoView({ behavior: "smooth", block: "start" }), 300);
      await runWatch();
      if ($("w-out").textContent.trim()) $("w-out").scrollIntoView({ behavior: "smooth", block: "start" });
    }
    if (p.get("demo") && state.tab === "create") $("demo-lie").click();
    if (p.has("tour")) runTour();
  }
  // Shared with hunt.js: the Hunt view reads and signs through the same code.
  window.FalsisChain = {
    NETS, PKG, ADDR, abci, qeval, qrender, parseInfo, send, balance, connect,
    net: () => state.net, addr: () => W.addr,
    onNet: (f) => netL.push(f), onWallet: (f) => walletL.push(f),
  };
  document.dispatchEvent(new Event("falsis:chain"));
  init();
})();
