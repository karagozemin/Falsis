// "Catch the liar": the Falsis use case played in the browser with the real
// engine (same Life rules, same SHA-256 Merkle trace, same proofs as the realm).
// Nothing is sent to any chain; the page says so.
{
  const F = window.Falsis;
  const $ = (id) => document.getElementById(id);
  const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const COL = { bg: "#120e0b", grid: "#1f1813", amber: "#f2b544", amberDim: "#6b4f22", red: "#ff4d4d", green: "#3ddc97", ink: "#efe6dc", mute: "#8f8174" };
  const GENS = 1024;
  const sleep = (ms) => new Promise((r) => setTimeout(r, RM ? 0 : ms));
  const frame = () => new Promise((r) => requestAnimationFrame(r));

  // ---- glowing cell sprites, drawn once ----
  function sprite(color, size, glow) {
    const c = document.createElement("canvas"), pad = glow ? Math.ceil(size * 0.9) : 0;
    c.width = c.height = size + pad * 2;
    const x = c.getContext("2d");
    if (glow) { x.shadowColor = color; x.shadowBlur = size * 0.9; }
    x.fillStyle = color;
    const r = Math.max(1, size * 0.22);
    x.beginPath(); x.roundRect(pad, pad, size, size, r); x.fill();
    return { c, pad };
  }

  // ---- board canvas ----
  const bc = $("game-board"), bx = bc.getContext("2d");
  let cell, sprA, sprR, sprG;
  function sizeBoard() {
    const dpr = Math.min(2, devicePixelRatio || 1), w = bc.clientWidth || 480;
    bc.width = bc.height = Math.round(w * dpr);
    cell = bc.width / 64;
    sprA = sprite(COL.amber, Math.max(2, cell - 2), true);
    sprR = sprite(COL.red, Math.max(2, cell - 2), true);
    sprG = sprite(COL.green, Math.max(2, cell - 2), true);
    drawBoard(view.board, view.marks);
  }
  const view = { board: F.empty(), marks: null, ring: null, dim: false };
  function drawBoard(b, marks) {
    view.board = b; view.marks = marks || null;
    const W = bc.width;
    bx.fillStyle = COL.bg; bx.fillRect(0, 0, W, W);
    bx.fillStyle = COL.grid;
    for (let i = 1; i < 64; i++) { const p = Math.round(i * cell); bx.fillRect(p, 0, 1, W); bx.fillRect(0, p, W, 1); }
    bx.globalAlpha = view.dim ? 0.35 : 1;
    for (let k = 0; k < 4096; k++) if (b[k]) bx.drawImage(sprA.c, (k & 63) * cell + 1 - sprA.pad, (k >> 6) * cell + 1 - sprA.pad);
    bx.globalAlpha = 1;
    if (marks) marks.forEach(([k, bad]) => {
      const s = bad ? sprR : sprG;
      bx.drawImage(s.c, (k & 63) * cell + 1 - s.pad, (k >> 6) * cell + 1 - s.pad);
    });
    if (view.ring) {
      const { k, t } = view.ring, cx = ((k & 63) + 0.5) * cell, cy = ((k >> 6) + 0.5) * cell;
      bx.strokeStyle = COL.red; bx.lineWidth = Math.max(2, cell * 0.25);
      for (let i = 0; i < 2; i++) {
        const ph = (t + i * 0.5) % 1;
        bx.globalAlpha = 1 - ph; bx.beginPath(); bx.arc(cx, cy, cell * (1.2 + ph * 5), 0, Math.PI * 2); bx.stroke();
      }
      bx.globalAlpha = 1;
    }
  }

  // ---- leaf strip: 1,025 committed generations ----
  const lc = $("game-leaves"), lx = lc.getContext("2d");
  const LCOLS = 41, LROWS = 25; // 1025 tiles
  const leafState = new Uint8Array(GENS + 1); // 0 empty, 1 committed, 2 verified, 3 bad
  function sizeLeaves() {
    const dpr = Math.min(2, devicePixelRatio || 1), w = lc.clientWidth || 480;
    lc.width = Math.round(w * dpr); lc.height = Math.round(w * dpr * LROWS / LCOLS);
    drawLeaves();
  }
  function drawLeaves(from, to) {
    const tw = lc.width / LCOLS, th = lc.height / LROWS;
    from = from || 0; to = to === undefined ? GENS : to;
    for (let i = from; i <= to; i++) {
      const x = (i % LCOLS) * tw, y = Math.floor(i / LCOLS) * th, s = leafState[i];
      lx.fillStyle = COL.bg; lx.fillRect(x, y, tw, th);
      lx.fillStyle = s === 0 ? COL.grid : s === 1 ? COL.amberDim : s === 2 ? COL.green : COL.red;
      lx.globalAlpha = s === 2 ? 0.85 : 1;
      lx.fillRect(x + 1, y + 1, tw - 2, th - 2);
      lx.globalAlpha = 1;
    }
  }

  // ---- Merkle tree view ----
  const tc = $("game-tree"), tx = tc.getContext("2d");
  function sizeTree() { const dpr = Math.min(2, devicePixelRatio || 1), w = tc.clientWidth || 480; tc.width = Math.round(w * dpr); tc.height = Math.round(w * dpr * 0.42); drawTree(0); }
  // Draws levels 0..11; lights the two proof paths up to `upto` levels.
  function drawTree(upto) {
    const W = tc.width, H = tc.height, D = 11, padY = H * 0.08;
    tx.fillStyle = COL.bg; tx.fillRect(0, 0, W, H);
    const yOf = (lvl) => H - padY - (lvl / D) * (H - padY * 2);
    const xOf = (lvl, idx) => ((idx + 0.5) / (1 << (D - lvl))) * W;
    // faint skeleton of the upper levels
    tx.strokeStyle = COL.grid; tx.lineWidth = 1;
    for (let lvl = 6; lvl < D; lvl++) {
      const n = 1 << (D - lvl);
      for (let i = 0; i < n; i++) { tx.beginPath(); tx.moveTo(xOf(lvl, i), yOf(lvl)); tx.lineTo(xOf(lvl + 1, i >> 1), yOf(lvl + 1)); tx.stroke(); }
    }
    if (!game.bad) return;
    const paths = [game.bad - 1, game.bad];
    paths.forEach((leaf, pi) => {
      let idx = leaf;
      for (let lvl = 0; lvl < D; lvl++) {
        const lit = lvl < upto;
        const sib = idx ^ 1;
        // sibling node
        tx.fillStyle = lit ? COL.amber : COL.amberDim;
        dot(xOf(lvl, sib), yOf(lvl), lit ? 3.2 : 2);
        // edge to parent
        tx.strokeStyle = lit ? (pi ? COL.red : COL.green) : COL.amberDim;
        tx.lineWidth = lit ? 2.5 : 1;
        tx.beginPath(); tx.moveTo(xOf(lvl, idx), yOf(lvl)); tx.lineTo(xOf(lvl + 1, idx >> 1), yOf(lvl + 1)); tx.stroke();
        tx.fillStyle = lit ? (pi ? COL.red : COL.green) : COL.amberDim;
        dot(xOf(lvl, idx), yOf(lvl), lit ? 4 : 2.5);
        idx >>= 1;
      }
    });
    tx.fillStyle = upto >= D ? COL.amber : COL.amberDim;
    dot(W / 2, yOf(D), upto >= D ? 7 : 4);
    function dot(x, y, r) { const s = Math.min(2, devicePixelRatio || 1); tx.beginPath(); tx.arc(x, y, r * s, 0, Math.PI * 2); tx.fill(); }
  }

  // ---- particles (pixel burst) ----
  const pc = $("game-fx"), px = pc.getContext("2d");
  let parts = [];
  function burst(x, y, n) {
    if (RM) return;
    const r = pc.getBoundingClientRect();
    pc.width = r.width; pc.height = r.height;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = 2 + Math.random() * 7;
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, life: 1, s: 3 + Math.random() * 5, c: Math.random() < 0.75 ? COL.amber : COL.green });
    }
    if (parts.length === n) requestAnimationFrame(fx);
  }
  function fx() {
    px.clearRect(0, 0, pc.width, pc.height);
    parts = parts.filter((p) => p.life > 0);
    parts.forEach((p) => { p.x += p.vx; p.y += p.vy; p.vy += 0.25; p.life -= 0.018; px.globalAlpha = Math.max(0, p.life); px.fillStyle = p.c; px.fillRect(p.x, p.y, p.s, p.s); });
    px.globalAlpha = 1;
    if (parts.length) requestAnimationFrame(fx); else px.clearRect(0, 0, pc.width, pc.height);
  }

  // ---- game state ----
  const SEEDS = [["R-pentomino", "rpentomino"], ["Acorn", "acorn"], ["Diehard", "diehard"], ["Gosper gun", "gosper"], ["Random soup", null]];
  const game = { stage: "idle", seed: null, seedName: "", lie: 0, honest: null, claim: null, bad: 0, t0: 0, score: { caught: 0, earned: 0 } };
  try { const s = JSON.parse(localStorage.getItem("falsis-score") || "null"); if (s) game.score = s; } catch (e) { /* private mode */ }
  function saveScore() { try { localStorage.setItem("falsis-score", JSON.stringify(game.score)); } catch (e) { /* ignore */ } }
  // Lie somewhere the board is still alive, so the wrong cell has context (Diehard dies at 130).
  function pickLie(run) {
    const live = (g) => F.population(run.boards[g]) >= 6;
    for (let i = 0; i < 40; i++) { const g = 180 + Math.floor(Math.random() * 800); if (live(g)) return g; }
    const alive = []; for (let g = 40; g <= GENS; g++) if (live(g)) alive.push(g);
    return alive.length ? alive[Math.floor(Math.random() * alive.length)] : 1 + Math.floor(Math.random() * 60);
  }
  function soup() { const b = F.empty(); for (let r = 20; r < 44; r++) for (let c = 20; c < 44; c++) if (Math.random() < 0.33) b[r * 64 + c] = 1; return b; }

  const st = $("game-status"), btn = $("game-btn"), alt = $("game-alt");
  const steps = [...document.querySelectorAll("#game-steps li")];
  function setStep(i) { steps.forEach((li, k) => { li.className = k < i ? "done" : k === i ? "now" : ""; }); }
  function say(html) { st.innerHTML = html; }
  function setBtn(label, fn, kind) { btn.textContent = label; btn.onclick = fn; btn.className = "cta " + (kind || ""); btn.disabled = !fn; }
  const short = (h) => F.toHex(h).slice(0, 10) + "…";

  async function newClaim(honest) {
    game.stage = "claim"; setStep(0); view.ring = null; view.dim = false; game.bad = 0; drawTree(0);
    const pick = SEEDS[Math.floor(Math.random() * SEEDS.length)];
    game.seedName = pick[0];
    game.seed = pick[1] ? F.boardFromHex(window.FALSIS_PRESETS[pick[1]]) : soup();
    game.honestRun = !!honest;
    game.honest = F.build(game.seed, GENS, 0);
    game.lie = honest ? 0 : pickLie(game.honest);
    setBtn("Proposer is computing…", null); alt.hidden = true;
    $("game-verdict").hidden = true; $("game-proof").hidden = true;
    leafState.fill(0); drawLeaves();
    game.claim = game.lie ? F.build(game.seed, GENS, game.lie) : game.honest;
    $("g-root").textContent = "—"; $("g-gen").textContent = "0"; $("g-pop").textContent = F.population(game.seed);
    $("g-seed").textContent = game.seedName;
    say("A proposer runs <b>1,024 generations</b> of " + game.seedName + " off-chain and commits to every one of them.");
    // play the claimed simulation while committing leaves
    const per = RM ? GENS : 9;
    for (let g = 0; g <= GENS; g += per) {
      const top = Math.min(GENS, g + per - 1);
      for (let i = g; i <= top; i++) leafState[i] = 1;
      drawLeaves(g, top);
      drawBoard(game.claim.boards[top]);
      $("g-gen").textContent = top; $("g-pop").textContent = F.population(game.claim.boards[top]);
      if (!RM) await frame();
    }
    $("g-root").textContent = F.toHex(game.claim.root).slice(0, 12) + "…";
    $("g-bond").classList.add("locked");
    say("Claim posted on Gno.land: seed, final board, Merkle root <span class=\"mono\">" + F.toHex(game.claim.root).slice(0, 12) + "…</span> and a <b>1 GNOT bond</b>. " +
      (honest ? "Is it honest? Check it." : "One of these 1,025 generations might be a lie. Your move, watcher."));
    game.stage = "posted"; setStep(1);
    setBtn("Recompute and verify", verify, "go");
  }

  async function verify() {
    game.stage = "verify"; setBtn("Verifying…", null);
    game.t0 = performance.now();
    let b = game.seed; const per = RM ? GENS + 1 : 7;
    for (let g = 0; g <= GENS; g += per) {
      for (let i = g; i < Math.min(GENS + 1, g + per); i++) {
        if (i > 0) b = F.step(b);
        const ok = F.toHex(F.leafHash(i, b)) === F.toHex(game.claim.leaves[i]);
        leafState[i] = ok ? 2 : 3;
        if (!ok) { drawLeaves(g, i); return caught(i, b); }
      }
      drawLeaves(g, Math.min(GENS, g + per - 1));
      drawBoard(b); $("g-gen").textContent = Math.min(GENS, g + per - 1);
      if (!RM) await frame();
    }
    // honest: every leaf matches
    say("All <b>1,025 generations</b> check out. Nothing to prove. When the challenge window closes, anyone calls <code>Finalize</code> and the bond returns to the proposer.");
    setStep(3);
    $("g-bond").classList.remove("locked");
    showVerdict(false);
    setBtn("Catch a liar", () => newClaim(false), "go");
  }

  async function caught(g, honestBoard) {
    const secs = ((performance.now() - game.t0) / 1000).toFixed(2);
    game.bad = g; game.stage = "caught";
    const claimed = game.claim.boards[g];
    const marks = []; for (let k = 0; k < 4096; k++) if (claimed[k] !== honestBoard[k]) marks.push([k, claimed[k] === 1]);
    view.dim = true; drawBoard(honestBoard, marks);
    $("g-gen").textContent = g; $("game-stage").classList.add("shake");
    setTimeout(() => $("game-stage").classList.remove("shake"), 500);
    say("<b class=\"red\">Generation " + g + " is wrong.</b> Found in " + secs + " s. " + marks.length + (marks.length > 1 ? " cells differ" : " cell differs") + " from what the rules produce. Everything before it matched.");
    // pulsing ring on the first wrong cell
    if (marks.length && !RM) {
      view.ring = { k: marks[0][0], t: 0 };
      const t0 = performance.now();
      const pulse = () => { if (game.stage !== "caught") { view.ring = null; return; } view.ring.t = ((performance.now() - t0) / 1100) % 1; drawBoard(honestBoard, marks); requestAnimationFrame(pulse); };
      requestAnimationFrame(pulse);
    }
    setBtn("Build the fraud proof", prove, "red");
  }

  async function prove() {
    game.stage = "prove"; setStep(2); setBtn("Building proof…", null);
    const g = game.bad, L = F.levels(game.claim.leaves);
    const p1 = F.proof(game.claim.leaves, g - 1, L), p2 = F.proof(game.claim.leaves, g, L);
    $("game-proof").hidden = false;
    $("pf-rows").innerHTML = "";
    say("A proof needs only <b>board " + (g - 1) + "</b>, the claimed leaf " + g + " and <b>two Merkle paths</b> of " + p1.length + " hashes each, not the whole trace.");
    for (let lvl = 0; lvl <= 11; lvl++) {
      drawTree(lvl);
      if (lvl < 11) $("pf-rows").insertAdjacentHTML("beforeend", "<li><span>level " + lvl + "</span><span class=\"mono g\">" + short(p1[lvl]) + "</span><span class=\"mono r\">" + short(p2[lvl]) + "</span></li>");
      await sleep(110);
    }
    $("pf-root").textContent = F.toHex(game.claim.root).slice(0, 24) + "…";
    setBtn("Submit Challenge to Gno.land", verdict, "red");
  }

  async function verdict() {
    game.stage = "verdict"; setStep(3); setBtn("Realm is checking…", null);
    const g = game.bad;
    say("The realm verifies both paths against the stored root, runs <code>Step</code> <b>once</b> on board " + (g - 1) + ", and hashes the result as generation " + g + "…");
    await sleep(700);
    const computed = F.step(game.honest.boards[g - 1]);
    const ch = F.toHex(F.leafHash(g, computed)), cl = F.toHex(game.claim.leaves[g]);
    $("v-computed").textContent = ch.slice(0, 16) + "…"; $("v-claimed").textContent = cl.slice(0, 16) + "…";
    await sleep(500);
    showVerdict(true);
    // bond flies to the watcher
    const coin = $("g-coin"), from = $("g-bond").getBoundingClientRect(), to = $("g-wallet").getBoundingClientRect();
    coin.style.left = from.left + from.width / 2 + "px"; coin.style.top = from.top + from.height / 2 + "px"; coin.hidden = false;
    $("g-bond").classList.remove("locked");
    await frame();
    coin.style.transform = "translate(" + (to.left + to.width / 2 - from.left - from.width / 2) + "px," + (to.top + to.height / 2 - from.top - from.height / 2) + "px) scale(.6)";
    await sleep(RM ? 0 : 750);
    coin.hidden = true; coin.style.transform = "";
    game.score.caught += 1; game.score.earned += 1; saveScore(); renderScore();
    $("g-wallet").classList.add("pop"); setTimeout(() => $("g-wallet").classList.remove("pop"), 600);
    const s = $("game-stage").getBoundingClientRect(), v = $("game-verdict").getBoundingClientRect();
    burst(v.left - s.left + v.width / 2, v.top - s.top + 30, 160);
    say("<b class=\"green\">Fraud proven at generation " + g + ".</b> The claim is slashed and the 1 GNOT bond is yours. On-chain this costs about <b>46M gas</b>; running all 1,024 generations would not even fit in a block.");
    setBtn("Catch another liar", () => newClaim(false), "go");
    alt.hidden = false;
  }

  function showVerdict(fraud) {
    const v = $("game-verdict"); v.hidden = false;
    v.className = "verdict " + (fraud ? "fraud" : "final");
    $("v-title").textContent = fraud ? "FRAUD PROVEN" : "FINAL";
    $("v-sub").textContent = fraud ? "generation " + game.bad + " · bond paid to the challenger" : "no valid proof · bond returns to the proposer";
    $("v-hashes").hidden = !fraud;
  }
  function renderScore() { $("g-caught").textContent = game.score.caught; $("g-earned").textContent = game.score.earned + " GNOT"; }

  alt.onclick = () => newClaim(true);
  const ro = new ResizeObserver(() => { sizeBoard(); sizeLeaves(); sizeTree(); });
  ro.observe(bc);
  sizeBoard(); sizeLeaves(); sizeTree(); renderScore();
  // Idle attract mode: the seed breathing until the visitor starts.
  game.seed = F.boardFromHex(window.FALSIS_PRESETS.rpentomino);
  let idle = game.seed, idleOn = !RM;
  (function idleLoop() { if (!idleOn || game.stage !== "idle") return; idle = F.step(idle); drawBoard(idle); setTimeout(() => requestAnimationFrame(idleLoop), 60); })();
  drawBoard(game.seed);
  say("Someone claims they ran a long computation off-chain. Prove them wrong with <b>one step</b>.");
  setBtn("Start: watch a claim", () => { idleOn = false; newClaim(false); }, "go");

  // ---- small looping hero for the "how it works" steps ----
  document.querySelectorAll("canvas.mini").forEach((cv) => {
    const x = cv.getContext("2d"), kind = cv.dataset.kind; let b = F.boardFromHex(window.FALSIS_PRESETS.glider), t = 0;
    const draw = () => {
      const W = cv.width = cv.clientWidth * 2, H = cv.height = cv.clientHeight * 2;
      x.fillStyle = COL.bg; x.fillRect(0, 0, W, H);
      if (kind === "claim") { const s = W / 64; x.fillStyle = COL.amber; for (let k = 0; k < 4096; k++) if (b[k]) x.fillRect((k & 63) * s, (k >> 6) * s * (H / W), s - 1, s * (H / W) - 1); }
      if (kind === "watch") { const n = 41, s = W / n; for (let i = 0; i < n * 6; i++) { x.fillStyle = i < (t % (n * 6)) ? COL.green : COL.amberDim; x.fillRect((i % n) * s + 1, Math.floor(i / n) * s + 1, s - 2, s - 2); } }
      if (kind === "prove") { for (let l = 0; l < 6; l++) { const n = 1 << (5 - l), y = H - 10 - l * (H - 20) / 5; for (let i = 0; i < n; i++) { const xx = (i + 0.5) / n * W, on = i === (5 >> l) && l <= (t / 6) % 7; x.fillStyle = on ? COL.red : COL.amberDim; x.beginPath(); x.arc(xx, y, on ? 6 : 3, 0, 7); x.fill(); } } }
      if (kind === "settle") { const p = (t % 60) / 60; x.fillStyle = COL.amberDim; x.fillRect(W * 0.1, H * 0.35, W * 0.2, H * 0.3); x.fillRect(W * 0.7, H * 0.35, W * 0.2, H * 0.3); x.fillStyle = COL.amber; x.beginPath(); x.arc(W * (0.2 + 0.6 * p), H / 2 - Math.sin(p * Math.PI) * H * 0.3, H * 0.1, 0, 7); x.fill(); }
    };
    const loop = () => { t++; if (kind === "claim" && t % 4 === 0) b = F.step(b); draw(); if (!RM) setTimeout(() => requestAnimationFrame(loop), 50); };
    loop();
  });
}
