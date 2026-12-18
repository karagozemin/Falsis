// Learn page demos: the arena v2 bisection replayed from a real Onyx run, and
// the game-replay use case (a JS port of gno/p/replay, same states and leaf
// rules; the score it prints matches the GnoVM tests).
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const reduce = () => window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  // ---------- replay engine (port of gno/p/replay) ----------
  const SIZE = 32, COMBO = 2, COMBO_TICKS = 12, M64 = (1n << 64n) - 1n;
  const xorshift = (x) => { x ^= (x << 13n) & M64; x ^= x >> 7n; x ^= (x << 17n) & M64; return x; };
  function spawn(s) {
    for (;;) {
      s.rng = xorshift(s.rng);
      const fx = Number(s.rng % 32n), fy = Number((s.rng >> 8n) % 32n);
      if (fx !== s.x || fy !== s.y) { s.fx = fx; s.fy = fy; return s; }
    }
  }
  const fresh = (seed) => spawn({ x: SIZE / 2, y: SIZE / 2, fx: 0, fy: 0, score: 0, since: 0xffff, rng: BigInt(seed) | 1n });
  function step(p, m) {
    const s = { ...p };
    if (m === "U") s.y = (s.y + SIZE - 1) % SIZE;
    else if (m === "D") s.y = (s.y + 1) % SIZE;
    else if (m === "L") s.x = (s.x + SIZE - 1) % SIZE;
    else if (m === "R") s.x = (s.x + 1) % SIZE;
    if (s.since < 0xffff) s.since++;
    if (s.x === s.fx && s.y === s.fy) {
      s.score += s.since <= COMBO_TICKS ? 1 + COMBO : 1;
      s.since = 0;
      spawn(s);
    }
    return s;
  }
  function botMove(s) {
    const dx = (s.fx - s.x + SIZE) % SIZE, dy = (s.fy - s.y + SIZE) % SIZE;
    if (dx) return dx <= SIZE / 2 ? "R" : "L";
    if (dy) return dy <= SIZE / 2 ? "D" : "U";
    return ".";
  }
  function play(seed, ticks) {
    const states = [fresh(seed)], moves = [];
    for (let i = 0; i < ticks; i++) { const m = botMove(states[i]); moves.push(m); states.push(step(states[i], m)); }
    return { states, moves };
  }
  window.FalsisReplay = { fresh, step, play };
  if (typeof document === "undefined") return;

  // ---------- game replay demo ----------
  const SEED = 0x5eed2470, TICKS = 1024, CHEAT = 700, FORGE = 50;
  let rpRun = 0;
  function rpDraw(cv, s, trail, bad) {
    const ctx = cv.getContext("2d"), W = cv.width, c = W / SIZE;
    ctx.fillStyle = "#0B0F1A"; ctx.fillRect(0, 0, W, W);
    ctx.fillStyle = "#141b2d";
    for (let i = 0; i < SIZE; i++) for (let j = (i % 2); j < SIZE; j += 2) ctx.fillRect(i * c, j * c, c, c);
    trail.forEach((p, k) => { ctx.fillStyle = `rgba(${bad ? "255,61,127" : "60,242,166"},${(0.05 + 0.4 * k / trail.length).toFixed(3)})`; ctx.fillRect(p[0] * c + 2, p[1] * c + 2, c - 4, c - 4); });
    ctx.fillStyle = "#FFD23F"; ctx.beginPath(); ctx.arc(s.fx * c + c / 2, s.fy * c + c / 2, c * 0.38, 0, 7); ctx.fill();
    ctx.fillStyle = bad ? "#FF3D7F" : "#3CF2A6"; ctx.fillRect(s.x * c + 1, s.y * c + 1, c - 2, c - 2);
  }
  async function runReplay() {
    const my = ++rpRun, cv = $("rp-cv"), go = $("rp-go"), out = $("rp-out");
    const { states, moves } = play(SEED, TICKS);
    const forged = states.slice(0, CHEAT);
    forged.push({ ...states[CHEAT], score: states[CHEAT].score + FORGE });
    for (let i = CHEAT + 1; i <= TICKS; i++) forged.push(step(forged[i - 1], moves[i - 1]));
    go.disabled = true; out.innerHTML = ""; $("rp-c").classList.remove("pink");
    const trail = [], per = reduce() ? TICKS : 6;
    for (let t = 0; t < TICKS + per; t += per) {
      if (my !== rpRun) return;
      const k = Math.min(t, TICKS), s = forged[k];
      for (let j = Math.max(0, k - per + 1); j <= k; j++) trail.push([forged[j].x, forged[j].y]);
      while (trail.length > 48) trail.shift();
      rpDraw(cv, s, trail, k >= CHEAT);
      $("rp-t").textContent = k; $("rp-h").textContent = states[k].score; $("rp-c").textContent = s.score;
      if (k >= CHEAT) $("rp-c").classList.add("pink");
      if (k >= CHEAT && k - per < CHEAT) out.innerHTML = `<b class="pink">Tick ${CHEAT}: the claimed score jumps by ${FORGE}.</b> Every later state builds on the lie.`;
      await new Promise((r) => requestAnimationFrame(r));
    }
    out.innerHTML = `Claimed final score <b class="pink">${forged[TICKS].score}</b>, real <b class="mint">${states[TICKS].score}</b>. ` +
      `A watcher replays the public input log, finds the first different leaf at <b>tick ${CHEAT}</b>, and the realm re-runs that one tick ` +
      `(<code>replay.VerifyFraud</code>): the real score there is ${states[CHEAT].score}, the claim says ${forged[CHEAT].score}. ` +
      `<b class="mint">1 of ${TICKS} ticks</b> recomputed on-chain.`;
    go.disabled = false; go.querySelector("span").textContent = "Play it again";
  }

  // ---------- arena v2 bisection (real Onyx run, claim #1) ----------
  const DA = { tx: "n5x2nXEe9m8EU5hSRlFw6DGv9Kpti9sB9DFIu6utY8k=", block: 1939117,
    steps: [[512, 1], [768, 0], [640, 0], [576, 1], [608, 1], [624, 0], [616, 1], [620, 0], [618, 0], [617, 0]] };
  let daRun = 0;
  async function runBisect() {
    const my = ++daRun, rng = $("da-range"), log = $("da-log"), track = rng.parentElement, go = $("da-go");
    const pct = (g) => (g / 1024 * 100).toFixed(3) + "%";
    track.querySelectorAll(".da-tick").forEach((n) => n.remove());
    log.innerHTML = ""; go.disabled = true;
    let lo = 0, hi = 1024;
    const set = () => { rng.style.left = pct(lo); rng.style.width = pct(hi - lo); };
    set();
    const wait = (ms) => new Promise((r) => setTimeout(r, reduce() ? 0 : ms));
    for (let i = 0; i < DA.steps.length; i++) {
      if (my !== daRun) return;
      const [g, ok] = DA.steps[i];
      const tick = document.createElement("i"); tick.className = "da-tick " + (ok ? "ok" : "bad"); tick.style.left = pct(g); track.appendChild(tick);
      if (ok) lo = g; else hi = g;
      set();
      const li = document.createElement("li");
      li.innerHTML = `<span>#${i + 1}</span><span class="m">RequestLeaf <b>${g}</b> · ${ok ? '<em class="mint">matches</em>' : '<em class="pink">differs</em>'}</span><small>${lo}…${hi}</small>`;
      log.appendChild(li); log.scrollTop = log.scrollHeight;
      await wait(520);
    }
    const li = document.createElement("li"); li.className = "end";
    li.innerHTML = `616 matches, 617 differs → <b>Challenge(617)</b> slashed at block ${DA.block}. Watcher net <b class="mint">+0.967 GNOT</b>, every request bond refunded`;
    log.appendChild(li); log.scrollTop = log.scrollHeight;
    go.disabled = false; go.textContent = "Run it again";
  }

  function init() {
    const cv = $("rp-cv");
    if (cv) { const s = fresh(SEED); rpDraw(cv, s, [], false); $("rp-go").addEventListener("click", runReplay); }
    if ($("da-go")) $("da-go").addEventListener("click", runBisect);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
})();
