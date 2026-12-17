// Falsis core: the same rules as gno/p/life and gno/p/trace, in plain JS.
// Board: Uint8Array(4096), cell (r, c) at r*64 + c, 1 = alive.
// Canonical bytes: row r is a uint64 with bit c = cell (r, c), big-endian.
(function (globalObj) {
  "use strict";
  const SIZE = 64, CELLS = 4096, BYTES = 512;
  const DOMAIN = "falsis/life/v1";
  const MAX_GENS = 4096;

  // ---- SHA-256 (synchronous, FIPS 180-4) ----
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
  const W = new Uint32Array(64);
  function sha256(msg) {
    const len = msg.length, total = ((len + 9 + 63) >> 6) << 6;
    const buf = new Uint8Array(total);
    buf.set(msg); buf[len] = 0x80;
    const bits = len * 8;
    buf[total - 4] = (bits >>> 24) & 255; buf[total - 3] = (bits >>> 16) & 255;
    buf[total - 2] = (bits >>> 8) & 255; buf[total - 1] = bits & 255;
    buf[total - 5] = Math.floor(bits / 2 ** 32) & 255;
    let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a,
        h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    for (let o = 0; o < total; o += 64) {
      for (let i = 0; i < 16; i++) {
        const j = o + i * 4;
        W[i] = (buf[j] << 24) | (buf[j + 1] << 16) | (buf[j + 2] << 8) | buf[j + 3];
      }
      for (let i = 16; i < 64; i++) {
        const a = W[i - 15], b = W[i - 2];
        const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
        const s1 = ((b >>> 17) | (b << 15)) ^ ((b >>> 19) | (b << 13)) ^ (b >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
      }
      let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (let i = 0; i < 64; i++) {
        const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        const ch = (e & f) ^ (~e & g);
        const t1 = (h + S1 + ch + K[i] + W[i]) | 0;
        const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        const mj = (a & b) ^ (a & c) ^ (b & c);
        const t2 = (S0 + mj) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
      h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
    }
    const out = new Uint8Array(32);
    [h0, h1, h2, h3, h4, h5, h6, h7].forEach((v, i) => {
      out[i * 4] = v >>> 24; out[i * 4 + 1] = (v >>> 16) & 255; out[i * 4 + 2] = (v >>> 8) & 255; out[i * 4 + 3] = v & 255;
    });
    return out;
  }

  // ---- hex ----
  const HEX = "0123456789abcdef";
  function toHex(b) { let s = ""; for (let i = 0; i < b.length; i++) s += HEX[b[i] >> 4] + HEX[b[i] & 15]; return s; }
  function fromHex(s) {
    if (s.length % 2 || /[^0-9a-fA-F]/.test(s)) throw new Error("invalid hex");
    const out = new Uint8Array(s.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(s.substr(i * 2, 2), 16);
    return out;
  }

  // ---- life ----
  function empty() { return new Uint8Array(CELLS); }
  function step(b) {
    const n = new Uint8Array(CELLS);
    for (let r = 0; r < SIZE; r++) {
      const up = ((r + 63) & 63) * 64, row = r * 64, dn = ((r + 1) & 63) * 64;
      for (let c = 0; c < SIZE; c++) {
        const l = (c + 63) & 63, rt = (c + 1) & 63;
        const k = b[up + l] + b[up + c] + b[up + rt] + b[row + l] + b[row + rt] + b[dn + l] + b[dn + c] + b[dn + rt];
        n[row + c] = k === 3 || (k === 2 && b[row + c]) ? 1 : 0;
      }
    }
    return n;
  }
  function population(b) { let p = 0; for (let i = 0; i < CELLS; i++) p += b[i]; return p; }
  function toBytes(b) {
    const out = new Uint8Array(BYTES);
    for (let r = 0; r < SIZE; r++)
      for (let c = 0; c < SIZE; c++)
        if (b[r * 64 + c]) out[r * 8 + 7 - (c >> 3)] |= 1 << (c & 7);
    return out;
  }
  function fromBytes(p) {
    if (p.length !== BYTES) throw new Error("board must be 512 bytes");
    const b = empty();
    for (let r = 0; r < SIZE; r++)
      for (let c = 0; c < SIZE; c++)
        b[r * 64 + c] = (p[r * 8 + 7 - (c >> 3)] >> (c & 7)) & 1;
    return b;
  }
  function boardHex(b) { return toHex(toBytes(b)); }
  function boardFromHex(s) {
    if (s.length !== 1024) throw new Error("board hex must be 1024 chars");
    return fromBytes(fromHex(s));
  }
  // Pattern rows of '#' and '.' placed with its top-left corner at (r0, c0).
  function parse(r0, c0, rows) {
    const b = empty();
    rows.forEach((line, i) => [...line].forEach((ch, j) => { if (ch === "#") b[((r0 + i) & 63) * 64 + ((c0 + j) & 63)] = 1; }));
    return b;
  }

  // ---- trace ----
  const enc = (s) => new TextEncoder().encode(s);
  const DOM = enc(DOMAIN);
  function cat(parts) {
    let n = 0; parts.forEach((p) => (n += p.length));
    const out = new Uint8Array(n); let o = 0;
    parts.forEach((p) => { out.set(p, o); o += p.length; });
    return out;
  }
  function u64be(v) { const o = new Uint8Array(8); let x = v; for (let i = 7; i >= 0; i--) { o[i] = x & 255; x = Math.floor(x / 256); } return o; }
  function leafHash(gen, b) { return sha256(cat([Uint8Array.of(0), DOM, u64be(gen), toBytes(b)])); }
  function nodeHash(l, r) { return sha256(cat([Uint8Array.of(1), l, r])); }
  const PAD = sha256(cat([Uint8Array.of(2), DOM, enc("pad")]));
  function depth(gens) { let d = 0; while ((1 << d) < gens + 1) d++; return d; }
  function levels(leaves) {
    const n = 1 << depth(leaves.length - 1);
    let level = leaves.slice(); while (level.length < n) level.push(PAD);
    const all = [level];
    while (level.length > 1) {
      const next = [];
      for (let i = 0; i < level.length; i += 2) next.push(nodeHash(level[i], level[i + 1]));
      level = next; all.push(level);
    }
    return all;
  }
  function root(leaves) { const L = levels(leaves); return L[L.length - 1][0]; }
  function proof(leaves, index, L) {
    L = L || levels(leaves);
    const path = [];
    for (let d = 0; d < L.length - 1; d++) { path.push(L[d][index ^ 1]); index >>= 1; }
    return path;
  }
  function encodePath(path) { return path.map(toHex).join(""); }
  function eq(a, b) { if (a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; }

  // pickCell: the live cell closest to the centre (same scan as the CLI), or the centre.
  function pickCell(b) {
    for (let d = 0; d < 32; d++)
      for (let r = 32 - d; r <= 32 + d; r++)
        for (let c = 32 - d; c <= 32 + d; c++)
          if (b[(r & 63) * 64 + (c & 63)]) return (r & 63) * 64 + (c & 63);
    return 32 * 64 + 32;
  }

  // build(seed, gens, cheatAt): what `falsis propose` computes. cheatAt >= 1
  // flips one cell at that generation (pickCell) and keeps evolving from the lie.
  function build(seed, gens, cheatAt) {
    const boards = [], leaves = [];
    let b = seed;
    for (let i = 0; i <= gens; i++) {
      if (i > 0) b = step(b);
      if (cheatAt > 0 && i === cheatAt) { const k = pickCell(b); b = b.slice(); b[k] ^= 1; }
      boards.push(b); leaves.push(leafHash(i, b));
    }
    return { boards, leaves, root: root(leaves) };
  }

  // Trace file, same JSON as the CLI writes.
  function traceFile(seed, gens, t, withBoards) {
    const f = { protocol: DOMAIN, gens, seed: boardHex(seed), root: toHex(t.root), leaves: t.leaves.map(toHex) };
    if (withBoards) f.boards = t.boards.map(boardHex);
    return f;
  }

  // check(tf): verifies a trace file and recomputes it from its seed.
  // Returns {ok, gens, root, firstBad, prev, honest, claimed, claimedArg, prevPath, claimedPath, diff}.
  function check(tf) {
    if (tf.protocol !== DOMAIN) throw new Error("unknown protocol " + JSON.stringify(tf.protocol));
    const gens = tf.gens | 0;
    if (gens < 1 || gens > MAX_GENS || !Array.isArray(tf.leaves) || tf.leaves.length !== gens + 1)
      throw new Error("trace must have gens+1 leaves");
    const leaves = tf.leaves.map((s) => { if (s.length !== 64) throw new Error("bad leaf hash"); return fromHex(s); });
    const L = levels(leaves);
    if (toHex(L[L.length - 1][0]) !== tf.root) throw new Error("published leaves do not hash to the published root");
    const seed = boardFromHex(tf.seed);
    let b = seed, prev = null;
    for (let i = 0; i <= gens; i++) {
      if (i > 0) { prev = b; b = step(b); }
      if (eq(leafHash(i, b), leaves[i])) continue;
      if (i === 0) return { ok: false, gens, root: tf.root, firstBad: 0, note: "generation 0 differs from the seed" };
      let claimed = null, claimedArg = toHex(leaves[i]), diff = null;
      if (Array.isArray(tf.boards) && tf.boards.length === leaves.length) {
        try {
          const cb = boardFromHex(tf.boards[i]);
          if (eq(leafHash(i, cb), leaves[i])) { claimed = cb; claimedArg = boardHex(cb); diff = []; for (let k = 0; k < CELLS; k++) if (cb[k] !== b[k]) diff.push(k); }
        } catch (e) { /* hash-only */ }
      }
      return { ok: false, gens, root: tf.root, firstBad: i, prev, honest: b, claimed, claimedArg, diff,
        prevPath: encodePath(proof(leaves, i - 1, L)), claimedPath: encodePath(proof(leaves, i, L)) };
    }
    return { ok: true, gens, root: tf.root, final: b };
  }

  // Values that go into a shell command: hex, numbers, validated URIs only.
  function validURI(s) {
    return s.length > 0 && s.length <= 200 && /^(https?|ipfs):\/\//.test(s) && /^[A-Za-z0-9:\/._~\-%?&=#+]+$/.test(s);
  }

  const api = { SIZE, CELLS, DOMAIN, MAX_GENS, sha256, toHex, fromHex, empty, step, population, toBytes, fromBytes,
    boardHex, boardFromHex, parse, leafHash, nodeHash, depth, levels, root, proof, encodePath, build, traceFile, check, validURI };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else globalObj.Falsis = api;
})(typeof self !== "undefined" ? self : this);
