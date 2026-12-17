// Falsis web app: reads the arena realm over JSON-RPC, runs the Life engine and
// the Merkle trace in the browser, and prints gnokey commands. It never signs.
(function () {
  "use strict";
  const F = window.Falsis;
  const ADDR = "g194dl0jcucqzqmzlzvhm9vpwq6lev5kn7hxcvpz";
  const PKG = "gno.land/r/" + ADDR + "/falsis/arena";
  const NETS = {
    mainnet: { name: "Mainnet", chain: "gnoland-1", rpc: "https://rpc.gno.land", remote: "https://rpc.gno.land:443", web: "https://gno.land" },
    testnet: { name: "Onyx testnet", chain: "onyx-1", rpc: "https://rpc.onyx.testnets.gno.land", remote: "https://rpc.onyx.testnets.gno.land:443", web: "https://onyx.testnets.gno.land" },
  };
  const C = { bg: "#14110F", grid: "#221C18", alive: "#F2B544", dim: "#7a5d24", red: "#FF4D4D", green: "#3DDC97" };
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const SAFE = /^[A-Za-z0-9._:\/@+-]+$/;

  const state = { net: "testnet", pkgStatus: {}, seed: F.empty(), trace: null, playing: false, claimView: null };

  // ---------- RPC ----------
  async function abci(path, data) {
    const body = { jsonrpc: "2.0", id: 1, method: "abci_query", params: { path, data: btoa(unescape(encodeURIComponent(data))) } };
    const res = await fetch(NETS[state.net].rpc, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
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
    let s = netCmdHeader() + "gnokey maketx call \\\n  -pkgpath " + PKG + " -func " + fn + " \\\n";
    args.forEach((a) => (s += "  -args '" + a + "' \\\n"));
    if (opts.send) s += "  -send " + opts.send + " \\\n";
    s += "  -max-deposit " + opts.maxDeposit + " \\\n";
    s += "  -gas-fee " + opts.fee + " -gas-wanted " + opts.gas + " -broadcast \\\n  -chainid " + n.chain + " -remote " + n.remote + " \\\n  " + opts.key + "\n";
    return s;
  }
  async function refreshStatus() {
    const dot = $("rpc-dot"), txt = $("rpc-text");
    dot.className = "dot wait"; txt.textContent = "connecting…";
    try {
      const r = await fetch(NETS[state.net].rpc + "/status").then((x) => x.json());
      dot.className = "dot ok"; txt.textContent = NETS[state.net].chain + " · block " + r.result.sync_info.latest_block_height;
    } catch (e) { dot.className = "dot bad"; txt.textContent = "RPC unreachable"; }
  }
  function banner() {
    const st = state.pkgStatus[state.net], el = $("net-banner");
    if (state.net === "mainnet") {
      if (st === "live") el.innerHTML = '<div class="banner ok"><b>Live on mainnet.</b> Realm <span class="mono">' + esc(PKG) + "</span>.</div>";
      else if (st === "inert") el.innerHTML = '<div class="banner"><b>Mainnet: published, awaiting package approval.</b> All three packages are on gnoland-1 but still <i>inert</i> (mainnet\'s code approval policy), so the realm cannot be called yet. The same code is live on Onyx. <button class="btn" id="go-testnet" style="margin-left:6px">Switch to Onyx testnet</button></div>';
      else el.innerHTML = '<div class="banner bad"><b>Mainnet status: ' + esc(st || "unknown") + ".</b> Could not confirm the realm on gnoland-1.</div>";
      const b = $("go-testnet"); if (b) b.onclick = () => setNet("testnet");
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
  }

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
      stats.innerHTML = ""; body.innerHTML = '<tr><td colspan="5" class="muted">The realm is not live on this network yet.</td></tr>'; return;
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
      $("claim-watch").onclick = () => { $("w-claim").value = id; $("w-url").value = uri || ""; selectTab("watch"); };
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
      if (!$("uri").value.trim()) $("uri").value = "https://raw.githubusercontent.com/<you>/falsis/main/lie.json".replace("<you>", "your-name");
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
    const add = steps(), out = $("w-out"); out.innerHTML = "";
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
        out.insertAdjacentHTML("beforeend", "<h3>Challenge command</h3><p class=\"small muted\">The realm verifies both Merkle paths and recomputes generation " + g + " once. If you are first, the " + "bond goes to the key that signs.</p><pre class=\"cmd\" id=\"ch-cmd\"></pre><div class=\"actions\"><button class=\"btn\" data-copy=\"ch-cmd\">Copy command</button></div>");
        $("ch-cmd").textContent = cmd;
      }
    } finally { $("w-run").disabled = false; }
  }

  // ---------- tabs, hash, copy ----------
  const TABS = ["arena", "create", "watch"];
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
    state.booting = true;
    const p = new URLSearchParams(location.hash.slice(1));
    const deep = ["net", "tab", "claim", "watch", "demo"].some((k) => p.has(k));
    selectTab(TABS.includes(p.get("tab")) ? p.get("tab") : "arena");
    if (p.get("claim")) state.claimView = +p.get("claim");
    let net = p.get("net");
    if (!NETS[net]) net = "testnet"; // Onyx by default; mainnet is one click away
    if (deep) $("console").scrollIntoView();
    await setNet(net, true);
    state.booting = false;
    if (deep) saveHash();
    if (p.get("watch")) { $("w-claim").value = +p.get("watch"); selectTab("watch"); runWatch(); }
    if (p.get("demo") && state.tab === "create") $("demo-lie").click();
  }
  init();
})();
