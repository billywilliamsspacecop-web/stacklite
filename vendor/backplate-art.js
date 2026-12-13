/* Print-Brick back-plate line art. All coordinates in mm on a 200 x 200 canvas. */
(function (root) {
  const W = 200, TAU = Math.PI * 2;

  function mulberry32(a) {
    return function () {
      a |= 0; a = a + 0x6D2B79F5 | 0;
      let t = Math.imul(a ^ a >>> 15, 1 | a);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function makeNoise(seed) {
    function h(i, j) {
      let n = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(seed | 0, 1274126177);
      n = Math.imul(n ^ n >>> 13, 1274126177);
      n ^= n >>> 16;
      return (n >>> 0) / 4294967296;
    }
    const sm = t => t * t * (3 - 2 * t);
    return function (x, y) {
      const i = Math.floor(x), j = Math.floor(y), fx = sm(x - i), fy = sm(y - j);
      const a = h(i, j), b = h(i + 1, j), c = h(i, j + 1), d = h(i + 1, j + 1);
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
    };
  }

  /* ---------- marching squares ---------- */
  function sampleField(f, step) {
    const n = Math.round(W / step) + 1, s = W / (n - 1), F = new Float32Array(n * n);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) F[j * n + i] = f(i * s, j * s);
    return { F, n, s };
  }

  function contourPath(ctx, G, level) {
    const { F, n, s } = G;
    ctx.beginPath();
    for (let j = 0; j < n - 1; j++) {
      for (let i = 0; i < n - 1; i++) {
        const a = F[j * n + i] - level, b = F[j * n + i + 1] - level;
        const c = F[(j + 1) * n + i + 1] - level, d = F[(j + 1) * n + i] - level;
        const idx = (a > 0 ? 1 : 0) | (b > 0 ? 2 : 0) | (c > 0 ? 4 : 0) | (d > 0 ? 8 : 0);
        if (idx === 0 || idx === 15) continue;
        const T = () => [(i + a / (a - b)) * s, j * s];
        const R = () => [(i + 1) * s, (j + b / (b - c)) * s];
        const B = () => [(i + d / (d - c)) * s, (j + 1) * s];
        const L = () => [i * s, (j + a / (a - d)) * s];
        let segs;
        switch (idx) {
          case 1: case 14: segs = [[L, T]]; break;
          case 2: case 13: segs = [[T, R]]; break;
          case 3: case 12: segs = [[L, R]]; break;
          case 4: case 11: segs = [[R, B]]; break;
          case 5: segs = [[L, T], [R, B]]; break;
          case 6: case 9: segs = [[T, B]]; break;
          case 7: case 8: segs = [[L, B]]; break;
          case 10: segs = [[T, R], [L, B]]; break;
        }
        for (const [p, q] of segs) {
          const P = p(), Q = q();
          ctx.moveTo(P[0], P[1]); ctx.lineTo(Q[0], Q[1]);
        }
      }
    }
    ctx.stroke();
  }

  const PAT = [0.5, 0.8, 0.5, 1.6];

  /* ---------- designs ---------- */
  const D = [];

  D.push({ id: 'topo', name: 'Topographic', note: 'The current look. Noise terrain cut into 24 contour levels with mixed line weights.',
    draw(A) {
      const { ctx, rng } = A, ox = rng() * 50, oy = rng() * 50;
      const G = sampleField((x, y) => A.fbm(x * 0.014 + ox, y * 0.014 + oy, 4), A.step);
      for (let k = 0; k < 24; k++) { ctx.lineWidth = A.lw(PAT[k % 4]); contourPath(ctx, G, 0.2 + k * 0.026); }
    } });

  D.push({ id: 'rings', name: 'Tree rings', note: 'Wobbly growth rings spreading from an off-center core, like a cross-cut log.',
    draw(A) {
      const { ctx, rng } = A, cx = 100 + (rng() - 0.5) * 60, cy = 100 + (rng() - 0.5) * 60, ox = rng() * 40;
      const G = sampleField((x, y) => Math.hypot(x - cx, y - cy) + 14 * (A.fbm(x * 0.02 + ox, y * 0.02, 3) - 0.5), A.step);
      let k = 0;
      for (let r = 5; r < 220; r += 3.6, k++) { ctx.lineWidth = A.lw([0.6, 1.0, 0.6, 1.7][k % 4]); contourPath(ctx, G, r); }
    } });

  D.push({ id: 'flow', name: 'Flow field', note: 'Evenly spaced streamlines that follow a drifting wind map. Lines never cross.',
    draw(A) {
      const { ctx, rng } = A, ox = rng() * 30, oy = rng() * 30;
      const ang = (x, y) => (A.fbm(x * 0.011 + ox, y * 0.011 + oy, 3) - 0.5) * Math.PI * 5.5;
      const dsep = 4.8, gn = Math.ceil(W / dsep) + 1, grid = Array.from({ length: gn * gn }, () => []);
      const free = (x, y, id) => {
        if (x < 3 || y < 3 || x > W - 3 || y > W - 3) return false;
        const cx = (x / dsep) | 0, cy = (y / dsep) | 0;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const X = cx + dx, Y = cy + dy; if (X < 0 || Y < 0 || X >= gn || Y >= gn) continue;
          for (const p of grid[Y * gn + X]) if (p[2] !== id && Math.hypot(p[0] - x, p[1] - y) < dsep) return false;
        }
        return true;
      };
      const add = (x, y, id) => grid[((y / dsep) | 0) * gn + ((x / dsep) | 0)].push([x, y, id]);
      const h = 0.8, lines = [];
      const seeds = [];
      for (let y = 4; y < W; y += 3.4) for (let x = 4; x < W; x += 3.4) seeds.push([x + rng() * 2, y + rng() * 2]);
      for (let i = seeds.length - 1; i > 0; i--) { const j = (rng() * (i + 1)) | 0; [seeds[i], seeds[j]] = [seeds[j], seeds[i]]; }
      let id = 0;
      for (const [x0, y0] of seeds) {
        if (!free(x0, y0, -1)) continue;
        const dirs = [];
        for (const dir of [1, -1]) {
          let x = x0, y = y0; const arr = [];
          for (let k = 0; k < 500; k++) {
            const a = ang(x, y), mx = x + dir * Math.cos(a) * h / 2, my = y + dir * Math.sin(a) * h / 2, a2 = ang(mx, my);
            x += dir * Math.cos(a2) * h; y += dir * Math.sin(a2) * h;
            if (!free(x, y, id)) break;
            arr.push([x, y]); add(x, y, id);
          }
          dirs.push(arr);
        }
        const pts = dirs[1].reverse().concat([[x0, y0]], dirs[0]);
        if (pts.length < 14) continue;
        add(x0, y0, id); lines.push([id, pts]); id++;
      }
      for (const [i, pts] of lines) {
        ctx.lineWidth = A.lw([0.6, 1.0, 1.6, 1.0][i % 4]); ctx.beginPath();
        pts.forEach((p, k) => k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke();
      }
    } });

  D.push({ id: 'hex', name: 'Hex shrink', note: 'Honeycomb cells that shrink toward a focal point, leaving a gradient of gaps.',
    draw(A) {
      const { ctx, rng } = A, R = 9.4, fx = 40 + rng() * 120, fy = 40 + rng() * 120;
      ctx.lineWidth = A.lw(1.0);
      for (let row = -1; row < 24; row++) for (let col = -1; col < 24; col++) {
        const x = col * Math.sqrt(3) * R + (row & 1 ? Math.sqrt(3) * R / 2 : 0), y = row * 1.5 * R;
        const d = Math.hypot(x - fx, y - fy), s = Math.max(0.28, Math.min(0.94, 0.28 + d / 190));
        ctx.beginPath();
        for (let k = 0; k < 6; k++) { const a = -Math.PI / 2 + k * Math.PI / 3; const px = x + Math.cos(a) * R * s, py = y + Math.sin(a) * R * s; k ? ctx.lineTo(px, py) : ctx.moveTo(px, py); }
        ctx.closePath(); ctx.stroke();
      }
    } });

  D.push({ id: 'voronoi', name: 'Cell nests', note: 'Voronoi cells drawn as nested rounded outlines, like cracked mud or foam.',
    draw(A) {
      const { ctx, rng } = A, N = 64, P = [];
      for (let i = 0; i < N; i++) P.push([rng() * W, rng() * W]);
      for (let it = 0; it < 2; it++) { // relax toward cell centroids
        const sx = new Float64Array(N), sy = new Float64Array(N), sc = new Float64Array(N);
        for (let y = 2; y < W; y += 4) for (let x = 2; x < W; x += 4) {
          let b = 0, bd = 1e9; for (let i = 0; i < N; i++) { const d = (P[i][0] - x) ** 2 + (P[i][1] - y) ** 2; if (d < bd) { bd = d; b = i; } }
          sx[b] += x; sy[b] += y; sc[b]++;
        }
        for (let i = 0; i < N; i++) if (sc[i]) { P[i][0] = (P[i][0] + sx[i] / sc[i]) / 2; P[i][1] = (P[i][1] + sy[i] / sc[i]) / 2; }
      }
      const G = sampleField((x, y) => {
        let d1 = 1e9, d2 = 1e9;
        for (let i = 0; i < N; i++) { const d = Math.hypot(P[i][0] - x, P[i][1] - y); if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d; }
        return d2 - d1;
      }, Math.max(A.step, 0.8));
      [[1.7, 1.1], [6.5, 0.6], [11.5, 0.6]].forEach(([lv, w]) => { ctx.lineWidth = A.lw(w); contourPath(ctx, G, lv); });
    } });

  D.push({ id: 'halftone', name: 'Halftone dots', note: 'Diagonal dot grid that swells from corner to corner. Smallest dots are flagged by diameter.',
    draw(A) {
      const { ctx, rng } = A, pitch = 5.6, ox = rng() * 30, c = Math.SQRT1_2;
      ctx.fillStyle = A.ink;
      for (let u = -50; u < 50; u++) for (let v = -50; v < 50; v++) {
        const x = 100 + (u - v) * pitch * c, y = 100 + (u + v) * pitch * c;
        if (x < 0 || y < 0 || x > W || y > W) continue;
        const t = (x + (W - y)) / 400, g = Math.max(0, Math.min(1, 1.2 - 1.45 * t + (A.fbm(x * 0.02 + ox, y * 0.02, 3) - 0.5) * 0.6));
        const r = Math.min(0.5 * pitch * 0.92, 0.5 * pitch * Math.sqrt(g));
        if (r * 2 < 0.8) continue;
        A.lw(r * 2); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill();
      }
    } });

  D.push({ id: 'ridges', name: 'Ridge lines', note: 'Stacked signal lines with hidden-line fill, a pulsar plot with a central peak.',
    draw(A) {
      const { ctx, rng } = A, ox = rng() * 60, rows = 40;
      ctx.lineWidth = A.lw(1.0); ctx.fillStyle = A.bg;
      for (let r = 0; r < rows; r++) {
        const by = 22 + r * (170 / rows);
        ctx.beginPath();
        for (let x = 0; x <= W; x += 1) {
          const env = Math.exp(-(((x - 100) / 42) ** 2)), y = by - env * 26 * Math.pow(A.fbm(x * 0.07 + ox, r * 0.35, 3), 1.6) * 2.2;
          x ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.stroke(); ctx.lineTo(W, W + 5); ctx.lineTo(0, W + 5); ctx.closePath(); ctx.fill();
        ctx.beginPath();
        for (let x = 0; x <= W; x += 1) {
          const env = Math.exp(-(((x - 100) / 42) ** 2)), y = by - env * 26 * Math.pow(A.fbm(x * 0.07 + ox, r * 0.35, 3), 1.6) * 2.2;
          x ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        }
        ctx.stroke();
      }
    } });

  D.push({ id: 'circuit', name: 'Circuit traces', note: 'Routed 45 degree traces ending in via pads. Reads as electronics without any text.',
    draw(A) {
      const { ctx, rng } = A, P = 5, N = 40, occ = new Uint8Array(N * N);
      const dirs = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
      const pad = (x, y, solid) => {
        ctx.beginPath(); ctx.arc(x, y, 1.7, 0, TAU); ctx.fillStyle = solid ? A.ink : A.bg; ctx.fill();
        ctx.lineWidth = A.lw(0.9); ctx.stroke();
      };
      for (let att = 0; att < 420; att++) {
        let x = (rng() * N) | 0, y = (rng() * N) | 0; if (occ[y * N + x]) continue;
        let d = (rng() * 8) | 0; const path = [[x, y]], mark = [y * N + x]; occ[y * N + x] = 1;
        const len = 4 + ((rng() * 16) | 0);
        for (let s = 0; s < len; s++) {
          if (rng() < 0.3) d = (d + (rng() < 0.5 ? 1 : 7)) % 8;
          const nx = x + dirs[d][0], ny = y + dirs[d][1];
          if (nx < 0 || ny < 0 || nx >= N || ny >= N || occ[ny * N + nx]) break;
          if (dirs[d][0] && dirs[d][1] && occ[y * N + nx] && occ[ny * N + x]) break;
          x = nx; y = ny; occ[y * N + x] = 1; mark.push(y * N + x); path.push([x, y]);
        }
        if (path.length < 4) { mark.forEach(m => occ[m] = 0); continue; }
        ctx.lineWidth = A.lw(0.9); ctx.beginPath();
        path.forEach((p, k) => k ? ctx.lineTo((p[0] + 0.5) * P, (p[1] + 0.5) * P) : ctx.moveTo((p[0] + 0.5) * P, (p[1] + 0.5) * P)); ctx.stroke();
        const a = path[0], b = path[path.length - 1];
        pad((a[0] + 0.5) * P, (a[1] + 0.5) * P, false); pad((b[0] + 0.5) * P, (b[1] + 0.5) * P, rng() < 0.5);
      }
    } });

  D.push({ id: 'peaks', name: 'Mountain layers', note: 'Seven overlapping ridge silhouettes under a ringed sun. Front layers get heavier lines.',
    draw(A) {
      const { ctx, rng } = A, ox = rng() * 80, sx = 60 + rng() * 80;
      ctx.lineWidth = A.lw(0.8);
      for (let r = 9; r < 34; r += 4.4) { ctx.beginPath(); ctx.arc(sx, 58, r, 0, TAU); ctx.stroke(); }
      ctx.fillStyle = A.bg;
      for (let i = 0; i < 7; i++) {
        const base = 88 + i * 16, amp = 44 - i * 2.5, f = 0.014 + i * 0.004;
        ctx.beginPath();
        for (let x = -2; x <= W + 2; x += 1) {
          const y = base - amp * 1.25 * Math.pow(1 - Math.abs(2 * A.fbm(x * f + ox + i * 9.1, i * 3.7, 4) - 1), 1.6);
          x < 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.save(); ctx.lineTo(W + 2, W + 5); ctx.lineTo(-2, W + 5); ctx.closePath(); ctx.fill(); ctx.restore();
        ctx.beginPath();
        for (let x = -2; x <= W + 2; x += 1) {
          const y = base - amp * 1.25 * Math.pow(1 - Math.abs(2 * A.fbm(x * f + ox + i * 9.1, i * 3.7, 4) - 1), 1.6);
          x < 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.lineWidth = A.lw(0.6 + i * 0.2); ctx.stroke();
      }
    } });

  D.push({ id: 'guilloche', name: 'Guilloche rosette', note: 'Banknote style engraving: three families of overlapping circles around a hub.',
    draw(A) {
      const { ctx, rng } = A, ph = rng() * TAU;
      ctx.save(); ctx.beginPath(); ctx.arc(100, 100, 97, 0, TAU); ctx.clip();
      ctx.lineWidth = A.lw(0.6);
      [[44, 46, 44, 0], [30, 62, 44, Math.PI / 44], [18, 76, 44, 0.5 * Math.PI / 44], [14, 0, 1, 0]].forEach(([r, off, N, rot]) => {
        for (let k = 0; k < N; k++) {
          const a = ph + rot + k * TAU / N; ctx.beginPath(); ctx.arc(100 + Math.cos(a) * off, 100 + Math.sin(a) * off, r, 0, TAU); ctx.stroke();
        }
      });
      ctx.restore();
      ctx.fillStyle = A.bg; ctx.beginPath(); ctx.arc(100, 100, 9, 0, TAU); ctx.fill();
      ctx.lineWidth = A.lw(1.2); ctx.beginPath(); ctx.arc(100, 100, 9, 0, TAU); ctx.stroke();
      ctx.beginPath(); ctx.arc(100, 100, 97, 0, TAU); ctx.stroke();
    } });

  D.push({ id: 'maze', name: 'Maze', note: 'A 29 by 29 recursive maze with one continuous solution path.',
    draw(A) {
      const { ctx, rng } = A, N = 29, C = 6.8, off = (W - N * C) / 2;
      const vis = new Uint8Array(N * N), wallR = new Uint8Array(N * N).fill(1), wallB = new Uint8Array(N * N).fill(1);
      const st = [[(rng() * N) | 0, (rng() * N) | 0]]; vis[st[0][1] * N + st[0][0]] = 1;
      while (st.length) {
        const [x, y] = st[st.length - 1], nb = [];
        if (x > 0 && !vis[y * N + x - 1]) nb.push([x - 1, y, 'L']);
        if (x < N - 1 && !vis[y * N + x + 1]) nb.push([x + 1, y, 'R']);
        if (y > 0 && !vis[(y - 1) * N + x]) nb.push([x, y - 1, 'U']);
        if (y < N - 1 && !vis[(y + 1) * N + x]) nb.push([x, y + 1, 'D']);
        if (!nb.length) { st.pop(); continue; }
        const [nx, ny, dir] = nb[(rng() * nb.length) | 0];
        if (dir === 'R') wallR[y * N + x] = 0; if (dir === 'L') wallR[y * N + nx] = 0;
        if (dir === 'D') wallB[y * N + x] = 0; if (dir === 'U') wallB[ny * N + x] = 0;
        vis[ny * N + nx] = 1; st.push([nx, ny]);
      }
      ctx.lineWidth = A.lw(1.4); ctx.beginPath();
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const px = off + x * C, py = off + y * C;
        if (wallR[y * N + x]) { ctx.moveTo(px + C, py); ctx.lineTo(px + C, py + C); }
        if (wallB[y * N + x]) { ctx.moveTo(px, py + C); ctx.lineTo(px + C, py + C); }
        if (x === 0) { ctx.moveTo(px, py); ctx.lineTo(px, py + C); }
        if (y === 0) { ctx.moveTo(px, py); ctx.lineTo(px + C, py); }
      }
      ctx.stroke();
    } });

  D.push({ id: 'truchet', name: 'Truchet arcs', note: 'Quarter-circle tiles in random turns that knit into flowing loops.',
    draw(A) {
      const { ctx, rng } = A, T = 10; ctx.lineWidth = A.lw(1.4);
      for (let j = 0; j < 20; j++) for (let i = 0; i < 20; i++) {
        const x = i * T, y = j * T, h = T / 2; ctx.beginPath();
        if (rng() < 0.5) { ctx.arc(x, y, h, 0, Math.PI / 2); ctx.moveTo(x + T + 0, y + T - h); ctx.arc(x + T, y + T, h, Math.PI, 1.5 * Math.PI); }
        else { ctx.arc(x + T, y, h, Math.PI / 2, Math.PI); ctx.moveTo(x + h, y + T); ctx.arc(x, y + T, h, 1.5 * Math.PI, TAU); }
        ctx.stroke();
      }
    } });

  D.push({ id: 'lowpoly', name: 'Low poly mesh', note: 'Jittered triangle mesh with a few solid facets and variable edge weight.',
    draw(A) {
      const { ctx, rng } = A, N = 15, S = W / (N - 1), P = [];
      for (let j = 0; j < N; j++) { P.push([]); for (let i = 0; i < N; i++) {
        const edge = i === 0 || j === 0 || i === N - 1 || j === N - 1;
        P[j].push([i * S + (edge ? 0 : (rng() - 0.5) * S * 0.62), j * S + (edge ? 0 : (rng() - 0.5) * S * 0.62)]);
      } }
      const E = [], tri = [];
      for (let j = 0; j < N - 1; j++) for (let i = 0; i < N - 1; i++) {
        const a = P[j][i], b = P[j][i + 1], c = P[j + 1][i + 1], d = P[j + 1][i];
        if (rng() < 0.5) { tri.push([a, b, c], [a, c, d]); E.push([a, c]); } else { tri.push([a, b, d], [b, c, d]); E.push([b, d]); }
        E.push([a, b], [a, d]); if (i === N - 2) E.push([b, c]); if (j === N - 2) E.push([d, c]);
      }
      ctx.fillStyle = A.ink; for (const t of tri) if (rng() < 0.07) { ctx.beginPath(); ctx.moveTo(...t[0]); ctx.lineTo(...t[1]); ctx.lineTo(...t[2]); ctx.closePath(); ctx.fill(); }
      for (const [a, b] of E) {
        ctx.lineWidth = A.lw(0.6 + 1.0 * A.fbm((a[0] + b[0]) * 0.012, (a[1] + b[1]) * 0.012, 2));
        ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke();
      }
    } });

  D.push({ id: 'sunburst', name: 'Sunburst', note: 'Tapered rays around a ringed hub. Ray width at the hub is the number to watch.',
    draw(A) {
      const { ctx, rng } = A, N = 64, cx = 100 + (rng() - 0.5) * 50, cy = 100 + (rng() - 0.5) * 50;
      ctx.fillStyle = A.ink;
      for (let i = 0; i < N; i++) {
        const t = i * TAU / N + (rng() - 0.5) * 0.02, long = i % 2 === 0, r0 = long ? 22 : 32, R = long ? 200 : 120;
        const w0 = A.lw(long ? 0.9 : 0.7) / 2, w1 = A.lw(long ? 2.2 : 1.2) / 2, c = Math.cos(t), s = Math.sin(t), nx = -s, ny = c;
        ctx.beginPath();
        ctx.moveTo(cx + c * r0 + nx * w0, cy + s * r0 + ny * w0); ctx.lineTo(cx + c * R + nx * w1, cy + s * R + ny * w1);
        ctx.lineTo(cx + c * R - nx * w1, cy + s * R - ny * w1); ctx.lineTo(cx + c * r0 - nx * w0, cy + s * r0 - ny * w0);
        ctx.closePath(); ctx.fill();
      }
      [[18, 1.6], [13, 0.8], [8.5, 0.8]].forEach(([r, w]) => { ctx.lineWidth = A.lw(w); ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.stroke(); });
    } });

  D.push({ id: 'ripples', name: 'Ripple interference', note: 'Waves from three drops of water crossing each other.',
    draw(A) {
      const { ctx, rng } = A, S = [[rng() * 200, rng() * 200], [rng() * 200, rng() * 200], [rng() * 200, rng() * 200]], k = TAU / 15;
      const G = sampleField((x, y) => S.reduce((s, p) => s + Math.cos(k * Math.hypot(x - p[0], y - p[1])), 0), A.step);
      [-1.6, -0.4, 0.8, 2.0].forEach((lv, i) => { ctx.lineWidth = A.lw(PAT[i]); contourPath(ctx, G, lv); });
    } });

  D.push({ id: 'iso', name: 'Tumbling blocks', note: 'Isometric cube lattice with hatched faces. A classic quilt pattern in line form.',
    draw(A) {
      const { ctx, rng } = A, R = 13, sw = Math.sqrt(3) * R;
      ctx.lineWidth = A.lw(0.9);
      const lerp = (p, q, t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
      for (let row = -1; row < 16; row++) for (let col = -1; col < 14; col++) {
        const cx = col * sw + (row & 1 ? sw / 2 : 0), cy = row * 1.5 * R, c = [cx, cy], v = [];
        for (let k = 0; k < 6; k++) { const a = -Math.PI / 2 + k * Math.PI / 3; v.push([cx + Math.cos(a) * R, cy + Math.sin(a) * R]); }
        ctx.beginPath(); v.forEach((p, k) => k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.closePath();
        [1, 3, 5].forEach(k => { ctx.moveTo(cx, cy); ctx.lineTo(v[k][0], v[k][1]); }); ctx.stroke();
        const faces = [[c, v[5], v[0], v[1]], [c, v[1], v[2], v[3]], [c, v[3], v[4], v[5]]], pick = (rng() * 3) | 0;
        if (rng() < 0.7) {
          const [f0, fa, fb, fd] = faces[pick]; ctx.beginPath();
          for (const t of [0.25, 0.5, 0.75]) { const p = lerp(f0, fd, t), q = lerp(fa, fb, t); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); }
          ctx.stroke();
        }
      }
    } });

  D.push({ id: 'hilbert', name: 'Hilbert curve', note: 'One unbroken line that visits every cell of a 32 by 32 grid.',
    draw(A) {
      const { ctx } = A, n = 32, C = W / n;
      ctx.lineWidth = A.lw(1.6); ctx.beginPath();
      for (let d = 0; d < n * n; d++) {
        let x = 0, y = 0, t = d;
        for (let s = 1; s < n; s *= 2) {
          const rx = 1 & (t >> 1), ry = 1 & (t ^ rx);
          if (ry === 0) { if (rx === 1) { x = s - 1 - x; y = s - 1 - y; } const tmp = x; x = y; y = tmp; }
          x += s * rx; y += s * ry; t >>= 2;
        }
        const px = (x + 0.5) * C, py = (y + 0.5) * C; d ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.stroke();
    } });

  D.push({ id: 'whorl', name: 'Spiral whorl', note: 'One wandering spiral, thick and thin by turn, like a fingerprint or a vinyl groove.',
    draw(A) {
      const { ctx, rng } = A, cx = 100 + (rng() - 0.5) * 30, cy = 100 + (rng() - 0.5) * 30, ox = rng() * 40, pitch = 3.9, b = pitch / TAU;
      const aMax = TAU * Math.ceil(150 / pitch), da = 0.22;
      for (let a = 0; a < aMax; a += da) {
        ctx.lineWidth = A.lw(1.15 + 0.55 * Math.sin(a * 0.5)); ctx.beginPath();
        for (let q = a; q <= a + da + 0.001; q += da / 4) {
          const r = b * q, x0 = cx + Math.cos(q) * r * 1.08, y0 = cy + Math.sin(q) * r * 0.92;
          const x = x0 + 9 * (A.fbm(x0 * 0.02 + ox, y0 * 0.02, 3) - 0.5), y = y0 + 9 * (A.fbm(x0 * 0.02, y0 * 0.02 + ox, 3) - 0.5);
          q === a ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
        }
        ctx.stroke();
      }
    } });

  D.push({ id: 'waves', name: 'Seigaiha waves', note: 'Overlapping concentric scales, the Japanese wave motif.',
    draw(A) {
      const { ctx } = A, R = 12.5;
      ctx.fillStyle = A.bg;
      for (let row = 0; row < 40; row++) for (let col = -1; col < 10; col++) {
        const x = col * 2 * R + (row & 1 ? R : 0), y = row * R * 0.5 - 2;
        ctx.beginPath(); ctx.arc(x, y, R, 0, TAU); ctx.fill();
        [[1, 0.9], [0.68, 0.7], [0.36, 0.7]].forEach(([f, w]) => { ctx.lineWidth = A.lw(w); ctx.beginPath(); ctx.arc(x, y, R * f, 0, TAU); ctx.stroke(); });
      }
    } });

  D.push({ id: 'stars', name: 'Constellations', note: 'Scattered stars joined by hairline links. Link width is the number to watch.',
    draw(A) {
      const { ctx, rng } = A, P = [];
      for (let k = 0; k < 4000 && P.length < 95; k++) {
        const p = [8 + rng() * 184, 8 + rng() * 184]; if (P.every(q => Math.hypot(q[0] - p[0], q[1] - p[1]) > 13)) P.push(p);
      }
      const seen = new Set(); ctx.lineWidth = A.lw(0.7); ctx.beginPath();
      P.forEach((p, i) => {
        P.map((q, j) => [Math.hypot(q[0] - p[0], q[1] - p[1]), j]).filter(o => o[1] !== i && o[0] < 30).sort((a, b) => a[0] - b[0]).slice(0, 2).forEach(([, j]) => {
          const key = i < j ? i + '-' + j : j + '-' + i; if (seen.has(key)) return; seen.add(key);
          ctx.moveTo(p[0], p[1]); ctx.lineTo(P[j][0], P[j][1]);
        });
      });
      ctx.stroke();
      P.forEach((p, i) => {
        const r = 0.9 + rng() * 1.5; A.lw(r * 2);
        ctx.fillStyle = A.bg; ctx.beginPath(); ctx.arc(p[0], p[1], r + 1.6, 0, TAU); ctx.fill();
        ctx.fillStyle = A.ink; ctx.beginPath(); ctx.arc(p[0], p[1], r, 0, TAU); ctx.fill();
        if (i % 9 === 0) { ctx.lineWidth = A.lw(0.7); ctx.beginPath(); ctx.arc(p[0], p[1], r + 3.2, 0, TAU); ctx.stroke(); }
      });
    } });

  /* ---------- renderer ---------- */
  function hexRgb(h) { h = h.replace('#', ''); if (h.length === 3) h = h.split('').map(c => c + c).join(''); return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)]; }
  function mixPal(pal, t) {
    t = Math.max(0, Math.min(1, t)); const n = pal.length - 1, f = t * n, i = Math.min(n - 1, Math.floor(f)), u = f - i, a = hexRgb(pal[i]), b = hexRgb(pal[i + 1]);
    return 'rgb(' + a.map((v, k) => Math.round(v + (b[k] - v) * u)).join(',') + ')';
  }
  function render(ctx, idx, o) {
    const seed = o.seed | 0, rng = mulberry32(seed * 7919 + idx * 104729 + 1), nz = makeNoise(seed * 31 + idx * 17 + 5);
    const st = { min: Infinity }, pal = o.pal && o.pal.length > 1 ? o.pal : [o.ink, o.ink], z = o.zoom || 1;
    const A = {
      ctx, rng, ink: o.ink, bg: o.bg, step: o.step || 0.5, W, pal, zoom: z,
      col(i) { return pal[((i % pal.length) + pal.length) % pal.length]; },
      mix(t) { return mixPal(pal, t); },
      fbm(x, y, oct) { let s = 0, a = 0.5, f = 1, t = 0; for (let i = 0; i < oct; i++) { s += a * nz(x * f, y * f); t += a; a *= 0.5; f *= 2; } return s / t; },
      lw(w) { const v = w * o.ls + (o.lwAdd || 0); if (v < st.min) st.min = v; return v; },
    };
    ctx.save();
    ctx.fillStyle = o.bg; ctx.fillRect(0, 0, W, W);
    const M = o.margin == null ? 5 : o.margin;
    ctx.beginPath(); ctx.rect(M, M, W - 2 * M, W - 2 * M); ctx.clip();
    ctx.translate(100 + (o.px || 0), 100 + (o.py || 0)); ctx.scale(z, z); ctx.translate(-100, -100);
    ctx.beginPath(); ctx.rect(M, M, W - 2 * M, W - 2 * M); ctx.clip();
    ctx.strokeStyle = o.ink; ctx.fillStyle = o.ink; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    D[idx].draw(A);
    ctx.restore();
    return st.min * z;
  }

  D.forEach(d => d.group = 'Original');
  root.PBArt = { designs: D, render, W, sampleField, contourPath, PAT, TAU };
  if (typeof module !== 'undefined') module.exports = root.PBArt;
})(typeof window !== 'undefined' ? window : globalThis);
/* Printer and faith sets. Same conventions as art.js: mm on a 200 x 200 canvas. */
(function () {
  const P = PBArt, D = P.designs, { sampleField, contourPath, PAT, TAU } = P, W = 200;
  const add = (group, id, name, note, draw) => D.push({ group, id, name, note, draw });
  const circ = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); };
  const poly = (c, pts) => { c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); };

  /* ================= PRINTER SET ================= */
  add('Printer', 'bedmesh', 'Bed mesh', 'The auto-leveling map of a textured plate: warp contours with the probe points marked.',
    A => {
      const { ctx, rng } = A, ox = rng() * 40, tilt = (rng() - 0.5) * 0.5;
      const G = sampleField((x, y) => ((x - 100) ** 2 + (y - 100) ** 2) / 20000 + tilt * (x - y) / 200 + 0.5 * A.fbm(x * 0.012 + ox, y * 0.012, 3), A.step);
      for (let k = 0; k < 16; k++) { ctx.lineWidth = A.lw(PAT[k % 4]); contourPath(ctx, G, 0.12 + k * 0.07); }
      for (let j = 0; j < 6; j++) for (let i = 0; i < 6; i++) {
        const x = (i + 0.5) * W / 6, y = (j + 0.5) * W / 6;
        ctx.fillStyle = A.bg; circ(ctx, x, y, 3.2); ctx.fill(); ctx.lineWidth = A.lw(0.9); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(x - 1.4, y); ctx.lineTo(x + 1.4, y); ctx.moveTo(x, y - 1.4); ctx.lineTo(x, y + 1.4); ctx.stroke();
      }
    });

  add('Printer', 'toolpath', 'Slicer layer', 'One sliced layer: three perimeters, 45 degree infill, and a dashed skirt.',
    A => {
      const { ctx, rng } = A, ph = rng() * TAU, ph2 = rng() * TAU;
      const R = (t, k) => 66 + 13 * Math.sin(3 * t + ph) + 7 * Math.sin(5 * t + ph2) - k;
      const loop = (k, dash) => { ctx.beginPath(); for (let i = 0; i <= 240; i++) { const t = i / 240 * TAU, r = R(t, k); const x = 100 + Math.cos(t) * r, y = 100 + Math.sin(t) * r; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.closePath(); };
      ctx.setLineDash([4, 3.5]); ctx.lineWidth = A.lw(0.7); loop(-14); ctx.stroke(); ctx.setLineDash([]);
      for (let k = 0; k < 3; k++) { ctx.lineWidth = A.lw(1.1); loop(k * 2.3); ctx.stroke(); }
      ctx.save(); loop(7.4); ctx.clip(); ctx.lineWidth = A.lw(0.9); ctx.beginPath();
      for (let d = -200; d < 200; d += 4.6) { ctx.moveTo(100 + d - 110, 100 - 110); ctx.lineTo(100 + d + 110, 100 + 110); }
      ctx.stroke(); ctx.restore();
    });

  add('Printer', 'gyroid', 'Gyroid infill', 'A slice through a gyroid, the wavy infill that fills prints from every direction.',
    A => {
      const { ctx, rng } = A, a = TAU / 44, z = 0.55 + rng() * 0.5, ox = rng() * 50, oy = rng() * 50;
      const G = sampleField((x, y) => { const X = (x + ox) * a, Y = (y + oy) * a; return Math.sin(X) * Math.cos(Y) + Math.sin(Y) * Math.cos(z) + Math.sin(z) * Math.cos(X); }, A.step);
      [[-0.85, 0.7], [0, 1.6], [0.85, 0.7]].forEach(([lv, w]) => { ctx.lineWidth = A.lw(w); contourPath(ctx, G, lv); });
    });

  add('Printer', 'rails', 'Linear rails', 'The X gantry: stacked aluminium rails with their row of screws and a carriage block.',
    A => {
      const { ctx, rng } = A;
      for (let i = 0; i < 5; i++) {
        const y = 12 + i * 38, h = 22;
        ctx.lineWidth = A.lw(1.2); ctx.strokeRect(-4, y, W + 8, h);
        ctx.lineWidth = A.lw(0.7); ctx.beginPath(); ctx.moveTo(-4, y + 5); ctx.lineTo(W + 4, y + 5); ctx.moveTo(-4, y + h - 5); ctx.lineTo(W + 4, y + h - 5); ctx.stroke();
        for (let x = 6; x < W; x += 12) { circ(ctx, x, y + h / 2, 2.1); ctx.lineWidth = A.lw(0.9); ctx.stroke(); }
        const cx = 25 + rng() * 150; ctx.fillStyle = A.bg;
        ctx.beginPath(); ctx.roundRect(cx - 20, y - 6, 40, h + 12, 4); ctx.fill(); ctx.lineWidth = A.lw(1.4); ctx.stroke();
        ctx.lineWidth = A.lw(0.8); ctx.beginPath(); ctx.moveTo(cx - 14, y - 6); ctx.lineTo(cx - 14, y + h + 6); ctx.moveTo(cx + 14, y - 6); ctx.lineTo(cx + 14, y + h + 6); ctx.stroke();
        circ(ctx, cx, y + h / 2, 3.2); ctx.stroke();
      }
    });

  add('Printer', 'tubes', 'PTFE tubes', 'Nine filament tubes sweeping from the spool side into three feed points, drawn as double lines.',
    A => {
      const { ctx, rng } = A, ends = [[58, 150], [100, 172], [142, 150]];
      for (let t = 0; t < 9; t++) {
        const sx = 14 + t * 21.5, e = ends[(t / 3) | 0], c1 = [sx + (rng() - 0.5) * 50, 70 + rng() * 40], c2 = [e[0] + (rng() - 0.5) * 70, e[1] - 50 - rng() * 30];
        const pts = []; for (let i = 0; i <= 80; i++) { const u = i / 80, v = 1 - u; pts.push([v ** 3 * sx + 3 * v * v * u * c1[0] + 3 * v * u * u * c2[0] + u ** 3 * e[0], v ** 3 * -6 + 3 * v * v * u * c1[1] + 3 * v * u * u * c2[1] + u ** 3 * e[1]]); }
        ctx.lineWidth = A.lw(0.9);
        for (const side of [-1, 1]) {
          ctx.beginPath(); pts.forEach((p, i) => { const q = pts[Math.min(i + 1, 80)], o = pts[Math.max(i - 1, 0)], dx = q[0] - o[0], dy = q[1] - o[1], l = Math.hypot(dx, dy) || 1;
            const x = p[0] - dy / l * 2.1 * side, y = p[1] + dx / l * 2.1 * side; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
        }
        circ(ctx, sx, -6, 0.1);
      }
      ends.forEach(e => { ctx.fillStyle = A.bg; ctx.beginPath(); ctx.roundRect(e[0] - 13, e[1] - 3, 26, 22, 4); ctx.fill(); ctx.lineWidth = A.lw(1.4); ctx.stroke();
        circ(ctx, e[0], e[1] + 8, 3.2); ctx.lineWidth = A.lw(0.9); ctx.stroke(); });
    });

  add('Printer', 'nozzle', 'Hotend cutaway', 'Heater block, heatbreak and 0.4 mm nozzle over a stack of fresh layers.',
    A => {
      const { ctx, rng } = A;
      ctx.lineWidth = A.lw(1.5);
      ctx.beginPath(); ctx.roundRect(58, 22, 84, 54, 5); ctx.stroke();
      circ(ctx, 80, 49, 8); ctx.stroke(); circ(ctx, 120, 49, 4); ctx.stroke(); circ(ctx, 120, 49, 1.2); ctx.stroke();
      ctx.lineWidth = A.lw(0.8); ctx.beginPath(); ctx.moveTo(100, 22); ctx.lineTo(100, 76); ctx.stroke();
      ctx.lineWidth = A.lw(1.5);
      ctx.strokeRect(89, 76, 22, 24); ctx.lineWidth = A.lw(0.8); for (let y = 82; y < 100; y += 4) { ctx.beginPath(); ctx.moveTo(89, y); ctx.lineTo(111, y); ctx.stroke(); }
      ctx.lineWidth = A.lw(1.5); poly(ctx, [[84, 100], [116, 100], [116, 110], [84, 110]]); ctx.stroke();
      poly(ctx, [[86, 110], [114, 110], [106, 142], [94, 142]]); ctx.stroke();
      ctx.lineWidth = A.lw(0.8); ctx.beginPath(); ctx.moveTo(100, 100); ctx.lineTo(100, 150); ctx.stroke();
      for (let k = 0; k < 11; k++) {
        const y = 158 + k * 3.4, w = 80 + (rng() - 0.5) * 6; ctx.lineWidth = A.lw(1.0);
        ctx.beginPath(); ctx.roundRect(100 - w / 2, y, w, 2.6, 1.3); ctx.stroke();
      }
      ctx.lineWidth = A.lw(0.7); ctx.beginPath();
      for (let y = 20; y <= 190; y += 5) { const L = y % 25 === 20 ? 9 : 4; ctx.moveTo(10, y); ctx.lineTo(10 + L, y); ctx.moveTo(190, y); ctx.lineTo(190 - L, y); }
      ctx.stroke();
      for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(100, 146, 12 + k * 7, 0.25 * Math.PI, 0.75 * Math.PI); ctx.stroke(); }
    });

  add('Printer', 'vase', 'Layer-line vase', 'A vase built from 0.2 mm style layer lines, drawn at 3 mm pitch so they read.',
    A => {
      const { ctx, rng } = A, ph = rng() * TAU, r = y => 36 + 20 * Math.sin(y * 0.04 + ph) + 8 * Math.sin(y * 0.11 + ph * 2);
      ctx.lineWidth = A.lw(0.8);
      for (let y = 16, k = 0; y <= 184; y += 3, k++) { const rr = r(y); ctx.lineWidth = A.lw([0.6, 0.9, 0.6, 1.2][k % 4]); ctx.beginPath(); ctx.moveTo(100 - rr, y); ctx.lineTo(100 + rr, y); ctx.stroke(); }
      ctx.lineWidth = A.lw(1.8); ctx.beginPath();
      for (let y = 16; y <= 184; y += 1) { y > 16 ? ctx.lineTo(100 - r(y), y) : ctx.moveTo(100 - r(y), y); }
      ctx.stroke(); ctx.beginPath(); for (let y = 16; y <= 184; y += 1) { y > 16 ? ctx.lineTo(100 + r(y), y) : ctx.moveTo(100 + r(y), y); } ctx.stroke();
      ctx.beginPath(); ctx.moveTo(14, 188); ctx.lineTo(186, 188); ctx.stroke();
    });

  add('Printer', 'spools', 'Four spools', 'Four filament spools in a 2 by 2 grid, wound rings visible between the flange holes.',
    A => {
      const { ctx, rng } = A;
      [[50, 50], [150, 50], [50, 150], [150, 150]].forEach(([cx, cy]) => {
        const rot = rng() * TAU;
        ctx.lineWidth = A.lw(1.6); circ(ctx, cx, cy, 44); ctx.stroke();
        ctx.lineWidth = A.lw(0.9); circ(ctx, cx, cy, 40.5); ctx.stroke();
        for (let r = 17; r < 28; r += 2.6) { circ(ctx, cx, cy, r); ctx.stroke(); }
        ctx.lineWidth = A.lw(1.4); circ(ctx, cx, cy, 14); ctx.stroke(); circ(ctx, cx, cy, 7); ctx.stroke();
        for (let k = 0; k < 6; k++) { const a = rot + k * TAU / 6; circ(ctx, cx + Math.cos(a) * 34, cy + Math.sin(a) * 34, 4.4); ctx.lineWidth = A.lw(0.9); ctx.stroke(); }
        for (let k = 0; k < 3; k++) { const a = rot + k * TAU / 3 + 0.5; ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * 7, cy + Math.sin(a) * 7); ctx.lineTo(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14); ctx.stroke(); }
      });
    });

  add('Printer', 'plate', 'Build plate ruler', 'Millimetre ticks on every edge, a 25 mm dashed grid and corner brackets.',
    A => {
      const { ctx } = A;
      ctx.lineWidth = A.lw(0.6); ctx.setLineDash([3, 3]); ctx.beginPath();
      for (let v = 25; v < W; v += 25) { ctx.moveTo(v, 10); ctx.lineTo(v, 190); ctx.moveTo(10, v); ctx.lineTo(190, v); }
      ctx.stroke(); ctx.setLineDash([]);
      ctx.lineWidth = A.lw(0.8); ctx.beginPath();
      for (let v = 10; v <= 190; v += 5) { const L = (v - 10) % 25 === 0 ? 8 : 3.5; ctx.moveTo(v, 10); ctx.lineTo(v, 10 + L); ctx.moveTo(v, 190); ctx.lineTo(v, 190 - L); ctx.moveTo(10, v); ctx.lineTo(10 + L, v); ctx.moveTo(190, v); ctx.lineTo(190 - L, v); }
      ctx.stroke();
      ctx.lineWidth = A.lw(1.6); ctx.beginPath();
      [[10, 10, 1, 1], [190, 10, -1, 1], [10, 190, 1, -1], [190, 190, -1, -1]].forEach(([x, y, sx, sy]) => { ctx.moveTo(x + sx * 18, y); ctx.lineTo(x, y); ctx.lineTo(x, y + sy * 18); });
      ctx.stroke();
      ctx.fillStyle = A.bg; circ(ctx, 100, 100, 14); ctx.fill(); ctx.lineWidth = A.lw(1.2); ctx.stroke(); circ(ctx, 100, 100, 7); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(100, 78); ctx.lineTo(100, 122); ctx.moveTo(78, 100); ctx.lineTo(122, 100); ctx.stroke();
    });

  add('Printer', 'fan', 'Part cooling fan', 'A blower wheel with eleven curved blades inside a slotted housing.',
    A => {
      const { ctx, rng } = A, N = 11, ph = rng() * TAU;
      ctx.lineWidth = A.lw(1.6); circ(ctx, 100, 100, 94); ctx.stroke(); ctx.lineWidth = A.lw(0.8); circ(ctx, 100, 100, 89); ctx.stroke();
      ctx.beginPath(); for (let k = 0; k < 48; k++) { const a = k * TAU / 48; ctx.moveTo(100 + Math.cos(a) * 80, 100 + Math.sin(a) * 80); ctx.lineTo(100 + Math.cos(a) * 85, 100 + Math.sin(a) * 85); } ctx.stroke();
      ctx.lineWidth = A.lw(1.1);
      for (let k = 0; k < N; k++) {
        const t0 = ph + k * TAU / N;
        for (const side of [-1, 1]) {
          ctx.beginPath();
          for (let r = 20; r <= 76; r += 1.5) { const u = (r - 20) / 56, a = t0 + 0.0125 * (r - 20) ** 1.1 + side * 0.17 * Math.sin(Math.PI * Math.pow(u, 0.8)) * (1 - 0.25 * u); r > 20 ? ctx.lineTo(100 + Math.cos(a) * r, 100 + Math.sin(a) * r) : ctx.moveTo(100 + Math.cos(a) * r, 100 + Math.sin(a) * r); }
          ctx.stroke();
        }
      }
      ctx.fillStyle = A.bg; circ(ctx, 100, 100, 19); ctx.fill(); ctx.lineWidth = A.lw(1.4); ctx.stroke(); circ(ctx, 100, 100, 12); ctx.stroke(); circ(ctx, 100, 100, 4); ctx.stroke();
      for (let k = 0; k < 6; k++) { const a = k * TAU / 6; circ(ctx, 100 + Math.cos(a) * 15.5, 100 + Math.sin(a) * 15.5, 1.3); ctx.lineWidth = A.lw(0.8); ctx.stroke(); }
    });

  /* ================= FAITH SET ================= */
  add('Faith', 'crossrays', 'Cross and light', 'A Latin cross with a double outline, a halo, and rays of light behind it.',
    A => {
      const { ctx } = A, cx = 100, cy = 84, cross = [[93, 36], [107, 36], [107, 66], [140, 66], [140, 80], [107, 80], [107, 166], [93, 166], [93, 80], [60, 80], [60, 66], [93, 66]];
      for (let k = 0; k < 96; k++) { const a = k * TAU / 96; ctx.lineWidth = A.lw(k % 2 ? 0.6 : 1.3); const r0 = k % 4 === 0 ? 50 : 66;
        ctx.beginPath(); ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * 240, cy + Math.sin(a) * 240); ctx.stroke(); }
      ctx.fillStyle = A.bg; circ(ctx, cx, cy, 46); ctx.fill(); ctx.lineWidth = A.lw(1.2); ctx.stroke(); circ(ctx, cx, cy, 41); ctx.lineWidth = A.lw(0.6); ctx.stroke();
      ctx.lineWidth = A.lw(7); ctx.strokeStyle = A.bg; poly(ctx, cross.map(p => [p[0] + (p[0] < 100 ? -1 : 1) * 0, p[1]])); ctx.fill(); ctx.stroke(); ctx.strokeStyle = A.ink;
      ctx.lineWidth = A.lw(1.6); poly(ctx, cross); ctx.stroke();
      ctx.lineWidth = A.lw(0.8); ctx.beginPath(); ctx.moveTo(100, 42); ctx.lineTo(100, 160); ctx.moveTo(66, 73); ctx.lineTo(134, 73); ctx.stroke();
    });

  add('Faith', 'rose', 'Rose window', 'Cathedral rose window: twelve pointed petals, trefoil ring and a spoked center.',
    A => {
      const { ctx } = A, cx = 100, cy = 100;
      ctx.lineWidth = A.lw(1.6); circ(ctx, cx, cy, 95); ctx.stroke(); ctx.lineWidth = A.lw(0.8); circ(ctx, cx, cy, 90); ctx.stroke();
      for (let k = 0; k < 36; k++) { const a = k * TAU / 36; circ(ctx, cx + Math.cos(a) * 83.5, cy + Math.sin(a) * 83.5, 3.1); ctx.stroke(); }
      for (let k = 0; k < 12; k++) {
        const a = k * TAU / 12, ca = Math.cos(a), sa = Math.sin(a), px = -sa, py = ca;
        [[34, 76, 15, 1.2], [40, 66, 9, 0.8]].forEach(([r0, r1, w, lw]) => {
          ctx.lineWidth = A.lw(lw); ctx.beginPath(); ctx.moveTo(cx + ca * r0, cy + sa * r0);
          ctx.quadraticCurveTo(cx + ca * (r0 + 8) + px * w, cy + sa * (r0 + 8) + py * w, cx + ca * r1, cy + sa * r1);
          ctx.quadraticCurveTo(cx + ca * (r0 + 8) - px * w, cy + sa * (r0 + 8) - py * w, cx + ca * r0, cy + sa * r0); ctx.stroke();
        });
        circ(ctx, cx + ca * 72, cy + sa * 72, 2.6); ctx.lineWidth = A.lw(0.8); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx + ca * 14, cy + sa * 14); ctx.lineTo(cx + ca * 30, cy + sa * 30); ctx.stroke();
      }
      [30, 14].forEach((r, i) => { ctx.lineWidth = A.lw(i ? 1.2 : 1.4); circ(ctx, cx, cy, r); ctx.stroke(); }); ctx.lineWidth = A.lw(0.8); circ(ctx, cx, cy, 6); ctx.stroke();
    });

  add('Faith', 'ichthys', 'Fish tiles', 'A school of early-church fish symbols. One swims the other way.',
    A => {
      const { ctx, rng } = A, ox = 26, oy = 15, odd = [(rng() * 7) | 0, (rng() * 12) | 0];
      for (let row = 0; row < 14; row++) for (let col = -1; col < 8; col++) {
        const x = col * ox + (row & 1 ? ox / 2 : 0) + 14, y = row * oy + 10, flip = (row === odd[1] && col === odd[0]) ? -1 : 1;
        ctx.save(); ctx.translate(x, y); ctx.scale(flip, 1); ctx.lineWidth = A.lw(flip < 0 ? 1.8 : 1.0);
        ctx.beginPath(); ctx.moveTo(-12, 0); ctx.quadraticCurveTo(3, -13, 17, 6); ctx.moveTo(-12, 0); ctx.quadraticCurveTo(3, 13, 17, -6); ctx.stroke();
        ctx.restore();
      }
    });

  add('Faith', 'still', 'Be still', 'Rough water at the top that settles to flat lines at the bottom.',
    A => {
      const { ctx, rng } = A, ph = rng() * TAU;
      for (let k = 0, y = 8; y < 196; y += 3.9, k++) {
        const amp = 15 * Math.pow(1 - y / 200, 1.6); ctx.lineWidth = A.lw([0.7, 1.0, 0.7, 1.5][k % 4]); ctx.beginPath();
        for (let x = 0; x <= W; x += 1) { const yy = y + amp * (Math.sin(x * 0.085 + y * 0.09 + ph) * 0.7 + (A.fbm(x * 0.05, y * 0.4, 2) - 0.5) * 1.2); x ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy); }
        ctx.stroke();
      }
    });

  add('Faith', 'golgotha', 'Three crosses', 'Three crosses on a hill over a ringed sun, with layered fields in front.',
    A => {
      const { ctx, rng } = A, ox = rng() * 60;
      for (let r = 9; r < 76; r += 5) { ctx.lineWidth = A.lw(r % 10 < 5 ? 0.8 : 1.2); circ(ctx, 100, 70, r); ctx.stroke(); }
      const ground = (x, i) => [120, 140, 156, 170, 184][i] - [14, 10, 12, 9, 7][i] * A.fbm(x * 0.012 + ox + i * 5, i * 2.3, 3) * 2;
      const hill = i => { ctx.fillStyle = A.bg; ctx.beginPath(); for (let x = -2; x <= W + 2; x += 1) { const y = ground(x, i); x < 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
        ctx.lineTo(W + 2, W + 4); ctx.lineTo(-2, W + 4); ctx.closePath(); ctx.fill(); ctx.lineWidth = A.lw(0.8 + i * 0.25); ctx.beginPath();
        for (let x = -2; x <= W + 2; x += 1) { const y = ground(x, i); x < 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.stroke(); };
      hill(0);
      [[66, 54], [100, 74], [134, 54]].forEach(([x, h]) => {
        const y = ground(x, 0) + 1, draw = () => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h); ctx.moveTo(x - h * 0.3, y - h * 0.72); ctx.lineTo(x + h * 0.3, y - h * 0.72); ctx.stroke(); };
        ctx.strokeStyle = A.bg; ctx.lineWidth = 7; draw(); ctx.strokeStyle = A.ink; ctx.lineWidth = A.lw(1.8); draw();
      });
      for (let i = 1; i < 5; i++) hill(i);
    });

  add('Faith', 'thorns', 'Crown of thorns', 'Two braided thorn wreaths around a small cross.',
    A => {
      const { ctx, rng } = A;
      [[70, 9, 0.05], [43, 7, 0.1]].forEach(([R, n, ph0], w) => {
        const ph = rng() * TAU;
        for (let s = 0; s < 3; s++) {
          ctx.lineWidth = A.lw(1.1); ctx.beginPath();
          for (let i = 0; i <= 480; i++) { const t = i / 480 * TAU, r = R + (R / 10) * Math.sin(n * t + ph + s * TAU / 3); const x = 100 + Math.cos(t) * r, y = 100 + Math.sin(t) * r; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
          ctx.stroke();
        }
        ctx.fillStyle = A.ink;
        for (let k = 0; k < (w ? 20 : 30); k++) {
          const t = rng() * TAU, r = R + (R / 10) * 1.1, sgn = rng() < 0.5 ? 1 : -1, len = 6 + rng() * 5, base = [100 + Math.cos(t) * r * (1 + (sgn > 0 ? 0.08 : -0.08)), 100 + Math.sin(t) * r * (1 + (sgn > 0 ? 0.08 : -0.08))];
          const dir = t + sgn * 0.5 * Math.PI * 0.0 + (rng() - 0.5) * 0.9, ox = Math.cos(t) * sgn, oy = Math.sin(t) * sgn, tx = base[0] + ox * len + Math.cos(t + Math.PI / 2) * 3 * (rng() - 0.5), ty = base[1] + oy * len + Math.sin(t + Math.PI / 2) * 3 * (rng() - 0.5);
          A.lw(1.4); ctx.beginPath(); ctx.moveTo(base[0] + Math.cos(t + Math.PI / 2) * 1.1, base[1] + Math.sin(t + Math.PI / 2) * 1.1); ctx.lineTo(tx, ty); ctx.lineTo(base[0] - Math.cos(t + Math.PI / 2) * 1.1, base[1] - Math.sin(t + Math.PI / 2) * 1.1); ctx.closePath(); ctx.fill();
        }
      });
      ctx.lineWidth = A.lw(1.8); ctx.beginPath(); ctx.moveTo(100, 78); ctx.lineTo(100, 124); ctx.moveTo(86, 92); ctx.lineTo(114, 92); ctx.stroke();
      ctx.lineWidth = A.lw(0.8); circ(ctx, 100, 100, 94); ctx.stroke();
    });

  add('Faith', 'star', 'Star of Bethlehem', 'A long-pointed star in nested outlines over a field of small stars.',
    A => {
      const { ctx, rng } = A, cx = 100, cy = 100, shape = k => { const p = []; for (let i = 0; i < 16; i++) { const a = -Math.PI / 2 + i * Math.PI / 8, long = i % 4 === 0 ? 96 : i % 2 === 0 ? 52 : 15; p.push([cx + Math.cos(a) * long * k, cy + Math.sin(a) * long * k]); } return p; };
      ctx.fillStyle = A.ink;
      for (let n = 0, t = 0; n < 900 && t < 80; n++) {
        const x = 6 + rng() * 188, y = 6 + rng() * 188, dx = Math.abs(x - 100), dy = Math.abs(y - 100);
        if (Math.min(dx, dy) < 9 || Math.abs(dx - dy) < 8 || Math.hypot(dx, dy) < 30) continue;
        const r = 0.8 + rng() * 1.1; A.lw(r * 2); circ(ctx, x, y, r); ctx.fill(); t++;
      }
      [[1, 1.4], [0.76, 0.8], [0.52, 0.8]].forEach(([k, w], i) => { const pts = shape(k); if (!i) { ctx.fillStyle = A.bg; poly(ctx, pts); ctx.fill(); } ctx.lineWidth = A.lw(w); poly(ctx, pts); ctx.stroke(); });
      [[24, 1.2], [18, 0.8]].forEach(([r, w]) => { ctx.lineWidth = A.lw(w); circ(ctx, cx, cy, r); ctx.stroke(); });
      ctx.fillStyle = A.ink; circ(ctx, cx, cy, 4); ctx.fill();
    });

  add('Faith', 'wheat', 'Wheat field', 'Twenty-one stalks of wheat fanning up from the bottom edge.',
    A => {
      const { ctx, rng } = A;
      for (let s = 0; s < 21; s++) {
        const bx = 30 + rng() * 140, tx = bx + (rng() - 0.5) * 100, ty = 20 + rng() * 55, cxp = bx + (tx - bx) * 0.15 + (rng() - 0.5) * 30, cyp = 130;
        const at = u => { const v = 1 - u; return [v * v * bx + 2 * v * u * cxp + u * u * tx, v * v * 206 + 2 * v * u * cyp + u * u * ty]; };
        ctx.lineWidth = A.lw(1.0); ctx.beginPath(); for (let i = 0; i <= 40; i++) { const p = at(i / 40); i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); } ctx.stroke();
        ctx.lineWidth = A.lw(0.8);
        for (let g = 0; g < 9; g++) {
          const u = 0.62 + g * 0.04, p = at(u), q = at(u + 0.01), ang = Math.atan2(q[1] - p[1], q[0] - p[0]);
          for (const sd of [-1, 1]) { const a = ang + sd * 0.55, gx = p[0] + Math.cos(a) * 2.6, gy = p[1] + Math.sin(a) * 2.6; ctx.fillStyle = A.bg; ctx.beginPath(); ctx.ellipse(gx, gy, 3.5, 1.7, a, 0, TAU); ctx.fill(); ctx.stroke(); }
        }
        const e = at(1); ctx.beginPath(); ctx.ellipse(e[0], e[1], 3.5, 1.7, Math.atan2(at(1)[1] - at(0.98)[1], at(1)[0] - at(0.98)[0]), 0, TAU); ctx.stroke();
      }
    });

  add('Faith', 'flames', 'Tongues of fire', 'Eight nested flames, each one hiding the lines of the one behind it.',
    A => {
      const { ctx, rng } = A, fl = [];
      for (let i = 0; i < 8; i++) fl.push({ x: 12 + i * 25.1 + (rng() - 0.5) * 8, h: 90 + rng() * 95, w: 40 + rng() * 12, sw: (rng() - 0.5) * 26 });
      fl.sort((a, b) => b.h - a.h);
      fl.forEach(f => {
        for (let k = 0; k < 5; k++) {
          const s = 1 - k * 0.18, h = f.h * s, w = f.w * s, x = f.x, y = 198;
          ctx.beginPath(); ctx.moveTo(x - w / 2, y);
          ctx.bezierCurveTo(x - w * 0.75, y - h * 0.3, x - w * 0.1, y - h * 0.5, x + f.sw * s, y - h);
          ctx.bezierCurveTo(x + w * 0.12, y - h * 0.5, x + w * 0.8, y - h * 0.32, x + w / 2, y);
          ctx.quadraticCurveTo(x, y + 8 * s, x - w / 2, y); ctx.closePath();
          if (k === 0) { ctx.fillStyle = A.bg; ctx.fill(); } ctx.lineWidth = A.lw([1.4, 0.8, 1.0, 0.7, 0.9][k]); ctx.stroke();
        }
      });
    });

  add('Faith', 'trinity', 'Three in one', 'Three interlocking circles drawn as triple outlines, inside a notched ring.',
    A => {
      const { ctx } = A, cx = 100, cy = 104, Rr = 30;
      ctx.lineWidth = A.lw(1.6); circ(ctx, cx, cy - 4, 94); ctx.stroke(); ctx.lineWidth = A.lw(0.8); circ(ctx, cx, cy - 4, 89); ctx.stroke();
      ctx.beginPath(); for (let k = 0; k < 72; k++) { const a = k * TAU / 72; ctx.moveTo(cx + Math.cos(a) * 84, cy - 4 + Math.sin(a) * 84); ctx.lineTo(cx + Math.cos(a) * 87, cy - 4 + Math.sin(a) * 87); } ctx.stroke();
      [-90, 30, 150].forEach(d => {
        const a = d * Math.PI / 180, x = cx + Math.cos(a) * Rr, y = cy + Math.sin(a) * Rr;
        [[52, 0.8], [48, 1.5], [44, 0.8]].forEach(([r, w]) => { ctx.lineWidth = A.lw(w); circ(ctx, x, y, r); ctx.stroke(); });
      });
      ctx.fillStyle = A.bg; circ(ctx, cx, cy, 5); ctx.fill(); ctx.lineWidth = A.lw(1.2); ctx.stroke();
    });
})();
/* Set 3: Feathers, Weather and seasons, Boats and fishing. mm on a 200 x 200 canvas. */
(function () {
  const P = PBArt, D = P.designs, { sampleField, contourPath, PAT, TAU } = P, W = 200;
  const add = (group, id, name, note, draw, meta) => D.push(Object.assign({ group, id, name, note, draw }, meta || {}));
  const circ = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); };
  const poly = (c, pts) => { c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); };
  const line = (c, x1, y1, x2, y2) => { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };

  /* ---- shared helpers, also used by later sets ---- */
  function fillAbove(ctx, G, level) {
    const { F, n, s } = G; ctx.beginPath();
    for (let j = 0; j < n - 1; j++) {
      let run = -1;
      for (let i = 0; i < n - 1; i++) {
        const v = [F[j * n + i] - level, F[j * n + i + 1] - level, F[(j + 1) * n + i + 1] - level, F[(j + 1) * n + i] - level];
        if (v[0] > 0 && v[1] > 0 && v[2] > 0 && v[3] > 0) { if (run < 0) run = i; continue; }
        if (run >= 0) { ctx.rect(run * s, j * s, (i - run) * s + 0.02, s + 0.02); run = -1; }
        if (v[0] <= 0 && v[1] <= 0 && v[2] <= 0 && v[3] <= 0) continue;
        const px = [i * s, (i + 1) * s, (i + 1) * s, i * s], py = [j * s, j * s, (j + 1) * s, (j + 1) * s], pts = [];
        for (let k = 0; k < 4; k++) {
          const k2 = (k + 1) % 4; if (v[k] > 0) pts.push([px[k], py[k]]);
          if ((v[k] > 0) !== (v[k2] > 0)) { const t = v[k] / (v[k] - v[k2]); pts.push([px[k] + (px[k2] - px[k]) * t, py[k] + (py[k2] - py[k]) * t]); }
        }
        ctx.moveTo(pts[0][0], pts[0][1]); for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]); ctx.closePath();
      }
      if (run >= 0) ctx.rect(run * s, j * s, (n - 1 - run) * s + 0.02, s + 0.02);
    }
    ctx.fill();
  }
  P.fillAbove = fillAbove;

  /* feather in local space: base at (x,y), pointing along angle `ang`; bend curves the shaft */
  function feather(A, x, y, len, wid, ang, bend, o) {
    o = o || {}; const ctx = A.ctx; ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
    const pitch = o.pitch || 2.8, start = o.start == null ? 0.14 : o.start;
    const R = t => [len * t, 2 * (1 - t) * t * bend], T = t => { const dx = len, dy = 2 * bend * (1 - 2 * t), l = Math.hypot(dx, dy); return [dx / l, dy / l]; };
    const L = [], Rt = [], n = Math.max(6, Math.floor(len * (1 - start) / pitch));
    for (let k = 0; k <= n; k++) {
      const t = start + (1 - start) * k / n, p = R(t), tg = T(t), nx = -tg[1], ny = tg[0];
      const shape = Math.pow(Math.sin(Math.PI * Math.min(1, t * 0.98 + 0.02)), 0.75) * (1 - 0.22 * t), Lb = wid * shape, sw = o.sweep == null ? 0.9 : o.sweep;
      for (const s of [-1, 1]) { const e = [p[0] + s * nx * Lb + tg[0] * Lb * sw, p[1] + s * ny * Lb + tg[1] * Lb * sw]; (s < 0 ? L : Rt).push({ p, e }); }
    }
    if (o.fill) { ctx.fillStyle = A.bg; ctx.beginPath(); ctx.moveTo(R(start)[0], R(start)[1]); L.forEach(b => ctx.lineTo(b.e[0], b.e[1])); ctx.lineTo(len, 0); for (let k = Rt.length - 1; k >= 0; k--) ctx.lineTo(Rt[k].e[0], Rt[k].e[1]); ctx.closePath(); ctx.fill(); ctx.fillStyle = A.ink; }
    ctx.lineWidth = A.lw(o.barbW || 0.6); ctx.beginPath();
    for (const arr of [L, Rt]) for (const b of arr) { ctx.moveTo(b.p[0], b.p[1]); ctx.lineTo(b.e[0], b.e[1]); }
    ctx.stroke();
    ctx.lineWidth = A.lw(o.shaftW || 1.1); ctx.beginPath();
    for (let k = 0; k <= 30; k++) { const p = R(k / 30 * 1); k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); } ctx.stroke();
    ctx.restore();
  }
  P.feather = feather;

  /* ================= FEATHERS ================= */
  add('Feathers', 'feather1', 'Long feather', 'Three feathers overlapping on a diagonal, shafts curved, barbs at 2.8 mm pitch.',
    A => { const { rng } = A;
      [[-0.5, 215, 22, 12, 0], [0.3, 175, 17, -9, 1], [0.15, 120, 12, 6, 2]].forEach(([dx, len, wid, bend, k]) => {
        const sx = 38 + k * 34 + dx * 20, sy = 178 - k * 14; feather(A, sx, sy, len, wid, -0.95 + dx * 0.25, bend, { fill: true });
      }); });

  add('Feathers', 'fan', 'Feather fan', 'Eleven feathers fanned from one point, center ones on top.',
    A => { const N = 11, order = [...Array(N).keys()].sort((a, b) => Math.abs(b - 5) - Math.abs(a - 5));
      order.forEach(i => { const a = -Math.PI / 2 + (i - 5) * 0.2, len = 175 - Math.abs(i - 5) * 4; feather(A, 100, 196, len, 14, a, (i - 5) * 1.6, { fill: true, pitch: 3.0 }); }); });

  add('Feathers', 'plumage', 'Plumage scales', 'Rows of overlapping feather tips with a midrib, upper rows on top.',
    A => { const { ctx, rng } = A, w = 17, h = 11;
      for (let row = 31; row >= 0; row--) for (let col = -1; col < 13; col++) {
        const x = col * w + (row & 1 ? w / 2 : 0) + 4, y = row * h * 0.62 + 6;
        ctx.save(); ctx.translate(x, y); ctx.fillStyle = A.bg; ctx.beginPath(); ctx.moveTo(-w / 2, -h); ctx.lineTo(-w / 2, 0); ctx.arc(0, 0, w / 2, Math.PI, 0, true); ctx.lineTo(w / 2, -h); ctx.closePath(); ctx.fill();
        ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.moveTo(-w / 2, -h * 0.3); ctx.lineTo(-w / 2, 0); ctx.arc(0, 0, w / 2, Math.PI, 0, true); ctx.lineTo(w / 2, -h * 0.3); ctx.stroke();
        ctx.lineWidth = A.lw(0.6); ctx.beginPath(); ctx.moveTo(0, -3); ctx.lineTo(0, w / 2 - 1.5); [3, 5.5].forEach(d => { ctx.moveTo(0, d - 2); ctx.lineTo(-w * 0.25, d + 0.5); ctx.moveTo(0, d - 2); ctx.lineTo(w * 0.25, d + 0.5); }); ctx.stroke(); ctx.restore();
      } });

  add('Feathers', 'eyes', 'Peacock eyes', 'A staggered field of eye spots with fringe barbs.',
    A => { const { ctx, rng } = A;
      for (let row = -1; row < 7; row++) for (let col = -1; col < 6; col++) {
        const x = col * 40 + (row & 1 ? 20 : 0) + 8, y = row * 34 + 14;
        for (let k = 0; k < 28; k++) { const a = k * TAU / 28; ctx.lineWidth = A.lw(0.6); line(ctx, x + Math.cos(a) * 11, y + Math.sin(a) * 15, x + Math.cos(a) * (17 + rng() * 3), y + Math.sin(a) * (21 + rng() * 4)); }
        [[1, 1.1], [0.74, 0.7], [0.5, 1.1], [0.28, 0.7]].forEach(([f, w]) => { ctx.lineWidth = A.lw(w); ctx.beginPath(); ctx.ellipse(x, y, 10.5 * f, 14 * f, 0, 0, TAU); ctx.stroke(); });
        ctx.fillStyle = A.ink; ctx.beginPath(); ctx.ellipse(x, y, 2.2, 3, 0, 0, TAU); ctx.fill(); A.lw(4.4);
      } });

  add('Feathers', 'down', 'Down plumes', 'Nine fluffy plumes with long curled barbs.',
    A => { const { ctx, rng } = A, spots = [];
      for (let k = 0; k < 400 && spots.length < 9; k++) { const p = [20 + rng() * 160, 20 + rng() * 160]; if (spots.every(q => Math.hypot(q[0] - p[0], q[1] - p[1]) > 60)) spots.push(p); }
      spots.forEach(([x, y]) => {
        const len = 44 + rng() * 22, ang = rng() * TAU, bend = (rng() - 0.5) * 24; ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
        ctx.lineWidth = A.lw(1.1); ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(len / 2, bend, len, 0); ctx.stroke(); ctx.lineWidth = A.lw(0.6);
        for (let k = 0; k < 15; k++) { const t = 0.1 + 0.9 * k / 14, px = len * t, py = 2 * (1 - t) * t * bend, L = (10 + 8 * Math.sin(Math.PI * t)) * (0.7 + rng() * 0.5);
          for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(px, py); ctx.quadraticCurveTo(px + L * 0.4, py + s * L * 0.9, px + L * 0.9, py + s * L * (0.5 + rng() * 0.8)); ctx.stroke(); } }
        ctx.restore(); }); });

  add('Feathers', 'wing', 'Wing', 'A spread wing in three tiers: primaries, secondaries, coverts.',
    A => { const sx = 22, sy = 176;
      [[175, 7, -1.28, -0.12, 15, 3.3], [125, 7, -1.42, -0.28, 12, 2.2], [78, 6, -1.55, -0.38, 9, 1.6]].forEach(([len, n, a0, a1, wid, bend]) => {
        for (let i = 0; i < n; i++) { const a = a0 + (a1 - a0) * i / (n - 1); feather(A, sx, sy, len * (0.88 + 0.12 * Math.sin(i / (n - 1) * Math.PI)), wid, a, bend * (i < n / 2 ? 1 : -1), { fill: true, pitch: 2.9 }); }
      });
      A.ctx.lineWidth = A.lw(1.6); A.ctx.beginPath(); A.ctx.arc(sx, sy, 8, 0, TAU); A.ctx.stroke(); });

  add('Feathers', 'drift', 'Drifting feathers', 'Sixteen small feathers tumbling through the plate at random angles.',
    A => { const { rng } = A, spots = [];
      for (let k = 0; k < 2000 && spots.length < 16; k++) { const p = [14 + rng() * 172, 14 + rng() * 172]; if (spots.every(q => Math.hypot(q[0] - p[0], q[1] - p[1]) > 40)) spots.push(p); }
      spots.forEach(([x, y]) => { const len = 38 + rng() * 14; feather(A, x - len / 2, y, len, 7.5 + rng() * 3, (rng() - 0.5) * 0.4 + (rng() < 0.5 ? 0 : Math.PI) + rng() * 1.2, (rng() - 0.5) * 8, { fill: true, pitch: 2.6, barbW: 0.6 }); }); });

  /* ================= WEATHER AND SEASONS ================= */
  function cloud(A, cx, base, w, h) {
    const { ctx, rng } = A, circles = [], n = 5 + ((rng() * 3) | 0);
    for (let i = 0; i < n; i++) { const t = (i + 0.5) / n, r = h * (0.35 + 0.65 * Math.sin(Math.PI * (0.15 + 0.7 * t)) * (0.7 + rng() * 0.4)); circles.push([cx - w / 2 + w * t, base - r * 0.55, r]); }
    ctx.lineWidth = A.lw(1.2);
    circles.forEach(([x, y, r], i) => {
      let run = []; const flush = () => { if (run.length > 1) { ctx.beginPath(); run.forEach((p, k) => k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke(); } run = []; };
      for (let a = Math.PI; a <= TAU + 0.001; a += 0.05) { const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r; const inside = circles.some(([x2, y2, r2], j) => j !== i && Math.hypot(px - x2, py - y2) < r2 - 0.05); if (inside || py > base) flush(); else run.push([px, py]); }
      flush();
    });
    const x0 = Math.min(...circles.map(c => c[0] - c[2] * 0.6)), x1 = Math.max(...circles.map(c => c[0] + c[2] * 0.6));
    line(ctx, x0, base, x1, base); ctx.lineWidth = A.lw(0.7); line(ctx, x0 + 8, base + 4, x1 - 8, base + 4); line(ctx, x0 + 18, base + 8, x1 - 18, base + 8);
  }
  add('Weather', 'clouds', 'Cumulus', 'Puffy clouds with flat bases and shadow dashes.',
    A => { const { rng } = A;
      [[55, 52, 84, 22], [148, 70, 80, 20], [60, 112, 90, 26], [150, 136, 86, 22], [64, 172, 92, 22], [156, 190, 60, 14]].forEach(([x, y, w, h]) => cloud(A, x + (rng() - 0.5) * 12, y, w, h)); });

  add('Weather', 'rain', 'Rainfall', 'Slanted rain streaks in three weights, ripples where it lands.',
    A => { const { ctx, rng } = A;
      for (let k = 0; k < 330; k++) { const x = rng() * 220 - 10, y = rng() * 150 + 4, L = 8 + rng() * 22, w = [0.6, 1.0, 1.6][(rng() * 3) | 0]; ctx.lineWidth = A.lw(w); line(ctx, x, y, x - L * 0.22, y + L); }
      for (let k = 0; k < 7; k++) { const x = 20 + rng() * 160, y = 166 + rng() * 24; for (let r = 1; r <= 3; r++) { ctx.lineWidth = A.lw(r === 2 ? 1.0 : 0.6); ctx.beginPath(); ctx.ellipse(x, y, 4 + r * 5, 1.5 + r * 1.8, 0, 0, TAU); ctx.stroke(); } } });

  function flake(A, cx, cy, r) {
    const { ctx } = A; ctx.save(); ctx.translate(cx, cy);
    for (let k = 0; k < 6; k++) { ctx.save(); ctx.rotate(k * Math.PI / 3); ctx.lineWidth = A.lw(r > 14 ? 1.2 : 0.9); line(ctx, 0, 0, r, 0);
      [[0.38, 0.3], [0.62, 0.24], [0.82, 0.14]].forEach(([t, f]) => { ctx.lineWidth = A.lw(r > 14 ? 0.9 : 0.7); ctx.beginPath(); ctx.moveTo(r * t, 0); ctx.lineTo(r * (t + f * 0.9), r * f * 1.1); ctx.moveTo(r * t, 0); ctx.lineTo(r * (t + f * 0.9), -r * f * 1.1); ctx.stroke(); });
      ctx.restore(); }
    ctx.lineWidth = A.lw(0.9); const hx = r * 0.16; poly(ctx, [0, 1, 2, 3, 4, 5].map(k => [Math.cos(k * Math.PI / 3) * hx, Math.sin(k * Math.PI / 3) * hx])); ctx.stroke(); ctx.restore();
  }
  add('Weather', 'snow', 'Snowflakes', 'Six-armed flakes in three sizes with branches and hex centers.',
    A => { const { rng } = A, spots = [[100, 100, 36]];
      for (let k = 0; k < 4000 && spots.length < 10; k++) { const r = spots.length < 3 ? 22 : spots.length < 6 ? 16 : 11, p = [r + 6 + rng() * (188 - 2 * r), r + 6 + rng() * (188 - 2 * r), r]; if (spots.every(q => Math.hypot(q[0] - p[0], q[1] - p[1]) > q[2] + r + 5)) spots.push(p); }
      spots.forEach(([x, y, r]) => flake(A, x, y, r)); });

  add('Weather', 'lightning', 'Lightning', 'Three forked bolts with echo lines and strike rings.',
    A => { const { ctx, rng } = A;
      function bolt(x, y, ang, len, d, echo) {
        const pts = [[x, y]]; let cx = x, cy = y, a = ang, tot = 0;
        while (tot < len) { const s = 7 + rng() * 9; a = ang + (rng() - 0.5) * 1.1; cx += Math.cos(a) * s; cy += Math.sin(a) * s; tot += s; pts.push([cx, cy]);
          if (d < 2 && rng() < 0.22) bolt(cx, cy, ang + (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 0.4), len * 0.4, d + 1, echo); }
        const offs = d === 0 ? [[0, 1.8, 0], [-3.4, 0.6, 1], [3.4, 0.6, 1]] : [[0, 0.9, 0]];
        offs.forEach(([o, w, e]) => { ctx.lineWidth = A.lw(w); ctx.beginPath(); pts.forEach((p, k) => k ? ctx.lineTo(p[0] + o, p[1]) : ctx.moveTo(p[0] + o, p[1])); ctx.stroke(); });
        if (d === 0) { const e = pts[pts.length - 1]; for (let r = 1; r <= 3; r++) { ctx.lineWidth = A.lw(0.7); ctx.beginPath(); ctx.ellipse(e[0], Math.min(e[1], 192), 5 + r * 6, 1.5 + r * 2, 0, 0, TAU); ctx.stroke(); } }
      }
      bolt(45, 8, Math.PI / 2 + 0.1, 170, 0); bolt(100, 4, Math.PI / 2 - 0.1, 185, 0); bolt(155, 10, Math.PI / 2 + 0.05, 165, 0); });

  function leaf(A, x, y, s, rot, kind) {
    const { ctx } = A; ctx.save(); ctx.translate(x, y); ctx.rotate(rot);
    let pts;
    if (kind === 0) { const lobes = [[-100, 0.62], [-55, 0.9], [0, 1], [55, 0.9], [100, 0.62]], p = [[0, 0.1 * s]];
      lobes.forEach(([a, l], i) => { const ar = (a - 90) * Math.PI / 180, nr = ((i ? (lobes[i - 1][0] + a) / 2 : a - 28) - 90) * Math.PI / 180; p.push([Math.cos(nr) * s * 0.42, Math.sin(nr) * s * 0.42], [Math.cos(ar) * s * l, Math.sin(ar) * s * l]); });
      p.push([Math.cos((128 - 90) * Math.PI / 180) * s * 0.42, Math.sin((128 - 90) * Math.PI / 180) * s * 0.42]); pts = p; }
    else { pts = []; for (let k = 0; k <= 24; k++) { const t = k / 24, w = Math.sin(Math.PI * t) * s * 0.42 * (1 - 0.3 * t); pts.push([-w, -t * s]); } for (let k = 24; k >= 0; k--) { const t = k / 24, w = Math.sin(Math.PI * t) * s * 0.42 * (1 - 0.3 * t); pts.push([w, -t * s]); } }
    ctx.fillStyle = A.bg; poly(ctx, pts); ctx.fill(); ctx.lineWidth = A.lw(1.1); poly(ctx, pts); ctx.stroke();
    ctx.lineWidth = A.lw(0.7); ctx.beginPath(); ctx.moveTo(0, s * 0.3); ctx.lineTo(0, kind === 0 ? -s : -s * 0.95);
    [0.25, 0.5, 0.72].forEach(t => { const yy = -s * t; if (kind === 0) { [[-0.34, -0.2], [0.34, -0.2]].forEach(([dx, dy]) => { ctx.moveTo(0, yy * 0.2); ctx.lineTo(dx * s * 1.6 * (1 - t * 0.5), yy * 0.2 + dy * s - t * s * 0.35); }); } else { ctx.moveTo(0, yy); ctx.lineTo(-s * 0.26, yy - s * 0.12); ctx.moveTo(0, yy); ctx.lineTo(s * 0.26, yy - s * 0.12); } });
    ctx.stroke(); ctx.restore();
  }
  add('Weather', 'autumn', 'Fallen leaves', 'Maple and birch leaves scattered at random turns.',
    A => { const { rng } = A, spots = [];
      for (let k = 0; k < 6000 && spots.length < 17; k++) { const s = 22 + rng() * 18, p = [12 + rng() * 176, 12 + rng() * 176, s]; if (spots.every(q => Math.hypot(q[0] - p[0], q[1] - p[1]) > (q[2] + s) * 0.62)) spots.push(p); }
      spots.forEach(([x, y, s], i) => leaf(A, x, y + s * 0.4, s, rng() * TAU, i % 3 === 2 ? 1 : 0)); });

  add('Weather', 'blossom', 'Blossom branch', 'A cherry branch crossing the plate with five-petal flowers and buds.',
    A => { const { ctx, rng } = A;
      function flower(x, y, s, rot) { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.fillStyle = A.bg;
        for (let k = 0; k < 5; k++) { ctx.save(); ctx.rotate(k * TAU / 5); const w = s * 0.55, l = s; ctx.beginPath(); ctx.moveTo(0, 0); ctx.quadraticCurveTo(-w, -l * 0.55, -w * 0.4, -l); ctx.lineTo(0, -l * 0.86); ctx.lineTo(w * 0.4, -l); ctx.quadraticCurveTo(w, -l * 0.55, 0, 0); ctx.closePath(); ctx.fill(); ctx.lineWidth = A.lw(0.9); ctx.stroke(); ctx.lineWidth = A.lw(0.6); line(ctx, 0, -s * 0.2, 0, -s * 0.6); ctx.restore(); }
        ctx.lineWidth = A.lw(0.6); for (let k = 0; k < 7; k++) { const a = k * TAU / 7 + 0.3; line(ctx, 0, 0, Math.cos(a) * s * 0.36, Math.sin(a) * s * 0.36); circ(ctx, Math.cos(a) * s * 0.4, Math.sin(a) * s * 0.4, 0.9); ctx.fillStyle = A.ink; ctx.fill(); ctx.fillStyle = A.bg; }
        ctx.restore(); }
      const br = t => [-10 + t * 220, 160 - t * 120 + Math.sin(t * 5) * 9]; ctx.lineWidth = A.lw(2.4); ctx.beginPath(); for (let k = 0; k <= 60; k++) { const p = br(k / 60); k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); } ctx.stroke();
      const tips = [];
      for (let k = 0; k < 9; k++) { const t = 0.08 + k * 0.1, p = br(t), dir = k % 2 ? -1 : 1, ex = p[0] + (10 + rng() * 14), ey = p[1] + dir * (22 + rng() * 22); ctx.lineWidth = A.lw(1.4); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.quadraticCurveTo(p[0] + 5, p[1] + dir * 14, ex, ey); ctx.stroke(); tips.push([ex, ey]); }
      tips.forEach(([x, y], i) => { if (i % 3 === 2) { ctx.fillStyle = A.bg; circ(ctx, x, y, 3.6); ctx.fill(); ctx.lineWidth = A.lw(1.0); ctx.stroke(); } else flower(x, y, 13 + rng() * 6, rng() * TAU); });
      [0.45, 0.7].forEach(t => { const p = br(t); flower(p[0], p[1] + (t < 0.5 ? 10 : -10), 12, rng() * TAU); }); });

  add('Weather', 'sun', 'Summer sun', 'A sun with alternating straight and wavy rays in two rings.',
    A => { const { ctx } = A; ctx.lineWidth = A.lw(1.8); circ(ctx, 100, 100, 30); ctx.stroke(); ctx.lineWidth = A.lw(0.9); circ(ctx, 100, 100, 24); ctx.stroke(); circ(ctx, 100, 100, 36); ctx.stroke();
      for (let k = 0; k < 24; k++) { const a = k * TAU / 24, ca = Math.cos(a), sa = Math.sin(a), px = -sa, py = ca;
        if (k % 2 === 0) { ctx.lineWidth = A.lw(1.8); line(ctx, 100 + ca * 46, 100 + sa * 46, 100 + ca * 86, 100 + sa * 86); }
        else { ctx.lineWidth = A.lw(1.1); ctx.beginPath(); for (let t = 0; t <= 40; t++) { const r = 46 + t, w = Math.sin(t * 0.55) * 2.6; const x = 100 + ca * r + px * w, y = 100 + sa * r + py * w; t ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); }
        ctx.lineWidth = A.lw(0.7); line(ctx, 100 + ca * 93, 100 + sa * 93, 100 + ca * 98, 100 + sa * 98); } });

  /* ================= BOATS AND FISHING ================= */
  function waves(A, y0, y1, step, amp, ph, lw) {
    const { ctx } = A; for (let k = 0, y = y0; y <= y1; y += step, k++) { ctx.lineWidth = A.lw(lw || [0.7, 1.0][k % 2]); ctx.beginPath(); for (let x = -2; x <= W + 2; x += 1.5) { const yy = y + amp * Math.sin(x * 0.07 + k * 1.3 + ph); x < 0 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy); } ctx.stroke(); }
  }
  function sail(A, x, y1, y2, w1, w2, bill) {
    const { ctx } = A; ctx.fillStyle = A.bg; const p = () => { ctx.beginPath(); ctx.moveTo(x - w1 / 2, y1); ctx.lineTo(x + w1 / 2, y1); ctx.lineTo(x + w2 / 2, y2); ctx.quadraticCurveTo(x, y2 + bill, x - w2 / 2, y2); ctx.closePath(); };
    p(); ctx.fill(); ctx.lineWidth = A.lw(1.1); ctx.stroke(); ctx.lineWidth = A.lw(0.6);
    for (let k = 1; k < 4; k++) { const t = k / 4; ctx.beginPath(); ctx.moveTo(x - (w1 + (w2 - w1) * t) / 2, y1 + (y2 - y1) * t); ctx.quadraticCurveTo(x, y1 + (y2 - y1) * t + bill * t * 0.9, x + (w1 + (w2 - w1) * t) / 2, y1 + (y2 - y1) * t); ctx.stroke(); }
    [-0.25, 0.25].forEach(f => { ctx.beginPath(); ctx.moveTo(x + w1 * f, y1); ctx.lineTo(x + w2 * f, y2 + bill * 0.4 * (1 - Math.abs(f) * 2)); ctx.stroke(); });
  }
  add('Boats', 'galleon', 'Tall ship', 'A galleon under three masts of sail with rigging, gun ports and a flag.',
    A => { const { ctx } = A;
      ctx.lineWidth = A.lw(1.8); ctx.beginPath(); ctx.moveTo(24, 128); ctx.quadraticCurveTo(40, 150, 70, 152); ctx.lineTo(140, 152); ctx.quadraticCurveTo(168, 148, 176, 118); ctx.lineTo(160, 118); ctx.lineTo(160, 108); ctx.lineTo(140, 108); ctx.lineTo(140, 122); ctx.lineTo(48, 126); ctx.closePath(); ctx.stroke();
      ctx.lineWidth = A.lw(0.9); for (let k = 0; k < 8; k++) circ(ctx, 52 + k * 11, 138, 1.7), ctx.stroke(); line(ctx, 40, 144, 168, 140);
      ctx.lineWidth = A.lw(1.6); [[62, 122, 38], [100, 124, 16], [138, 110, 34]].forEach(([x, yb, yt]) => line(ctx, x, yb, x, yt));
      sail(A, 62, 42, 62, 34, 38, 6); sail(A, 62, 68, 100, 40, 46, 7); sail(A, 100, 20, 50, 38, 42, 7); sail(A, 100, 56, 92, 50, 58, 8); sail(A, 138, 38, 62, 28, 32, 5); sail(A, 138, 66, 96, 34, 40, 6);
      ctx.lineWidth = A.lw(0.7); line(ctx, 62, 38, 26, 124); line(ctx, 100, 16, 150, 108); line(ctx, 100, 16, 62, 38); line(ctx, 138, 34, 176, 116); ctx.lineWidth = A.lw(1.1);
      poly(ctx, [[100, 16], [100, 8], [116, 12]]); ctx.stroke();
      waves(A, 158, 194, 6.5, 1.8, 0.4); });

  add('Boats', 'longship', 'Longship', 'A Norse longship: dragon prow, shield row, striped square sail and oars.',
    A => { const { ctx } = A;
      const top = t => [24 + t * 156, 92 + 36 * (1 - Math.pow(2 * t - 1, 2)) + (t > 0.5 ? (t - 0.5) * 12 : 0)], bot = t => [30 + t * 146, 102 + 52 * (1 - Math.pow(2 * t - 1, 2)) + (t > 0.5 ? (t - 0.5) * 8 : 0)];
      for (let s = 0; s <= 3; s++) { ctx.lineWidth = A.lw(s === 0 || s === 3 ? 1.6 : 0.8); ctx.beginPath(); for (let k = 0; k <= 60; k++) { const t = k / 60, a = top(t), b = bot(t), u = s / 3, p = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]; k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); } ctx.stroke(); }
      ctx.lineWidth = A.lw(1.6); line(ctx, 24, 92, 30, 102); line(ctx, 180, 98, 176, 106);
      ctx.beginPath(); for (let a = 0; a < 9; a += 0.2) { const r = 11 - a * 1.1, x = 31 - Math.cos(a) * r, y = 82 + Math.sin(a) * r; a ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); line(ctx, 24, 92, 30, 83);
      ctx.lineWidth = A.lw(1.0); ctx.beginPath(); ctx.moveTo(176, 98); ctx.quadraticCurveTo(190, 92, 186, 78); ctx.stroke();
      for (let k = 0; k < 9; k++) { const t = 0.14 + k * 0.09, a = top(t), x = a[0], y = a[1] + 6; ctx.fillStyle = A.bg; circ(ctx, x, y, 5.6); ctx.fill(); ctx.lineWidth = A.lw(0.9); ctx.stroke(); circ(ctx, x, y, 1.6); ctx.stroke(); ctx.lineWidth = A.lw(0.6); line(ctx, x - 5.2, y, x + 5.2, y); line(ctx, x, y - 5.2, x, y + 5.2); }
      ctx.lineWidth = A.lw(1.6); line(ctx, 102, 128, 102, 22); ctx.fillStyle = A.bg; ctx.beginPath(); ctx.moveTo(56, 30); ctx.lineTo(148, 30); ctx.lineTo(142, 84); ctx.quadraticCurveTo(100, 94, 62, 84); ctx.closePath(); ctx.fill(); ctx.lineWidth = A.lw(1.1); ctx.stroke(); line(ctx, 52, 30, 152, 30);
      ctx.lineWidth = A.lw(0.9); for (let k = 1; k < 9; k++) { const t = k / 9, xt = 56 + 92 * t, xb = 62 + 80 * t; if (k % 2) { ctx.beginPath(); ctx.moveTo(xt, 30); ctx.lineTo(xb, 86); ctx.stroke(); } }
      ctx.lineWidth = A.lw(0.7); for (let k = 0; k < 8; k++) { const t = 0.2 + k * 0.08, a = bot(t); line(ctx, a[0], a[1] - 10, a[0] - 12, a[1] + 10); }
      waves(A, 150, 194, 6, 1.8, 1.2); });

  add('Boats', 'lighthouse', 'Lighthouse', 'A striped tower on a rock with fanned beams and surf below.',
    A => { const { ctx } = A;
      ctx.lineWidth = A.lw(1.6); poly(ctx, [[80, 166], [120, 166], [111, 74], [89, 74]]); ctx.stroke(); ctx.lineWidth = A.lw(0.9);
      for (let k = 1; k < 8; k++) { const t = k / 8, y = 74 + 92 * t, hw = 11 + 9 * t; line(ctx, 100 - hw, y, 100 + hw, y); if (k % 2) { ctx.lineWidth = A.lw(0.6); for (let j = 0; j < 4; j++) line(ctx, 100 - hw + 1, y - 3 * (j + 1) + 11 * (1 - t) * 0.3, 100 + hw - 1, y - 3 * (j + 1) + 11 * (1 - t) * 0.3); ctx.lineWidth = A.lw(0.9); } }
      ctx.lineWidth = A.lw(1.4); ctx.strokeRect(84, 68, 32, 6); ctx.strokeRect(91, 50, 18, 18); circ(ctx, 100, 59, 4); ctx.stroke(); poly(ctx, [[88, 50], [112, 50], [100, 36]]); ctx.stroke(); line(ctx, 100, 36, 100, 28);
      ctx.beginPath(); ctx.moveTo(86, 150); ctx.lineTo(96, 150); ctx.lineTo(96, 166); ctx.stroke(); ctx.strokeRect(105, 92, 6, 10);
      for (const s of [-1, 1]) for (let k = 0; k < 7; k++) { const sp = -14 + k * 4.7; ctx.lineWidth = A.lw(k === 3 ? 1.8 : 0.8); ctx.beginPath(); ctx.moveTo(100 + s * 12, 59); ctx.lineTo(100 + s * 95, 59 + sp * 2.1); ctx.stroke(); }
      ctx.lineWidth = A.lw(1.4); ctx.beginPath(); ctx.moveTo(56, 190); ctx.quadraticCurveTo(70, 166, 100, 166); ctx.quadraticCurveTo(130, 166, 144, 190); ctx.stroke();
      waves(A, 176, 196, 5, 1.4, 0.5, 0.8); });

  add('Boats', 'hooks', 'Fish hooks', 'A scatter of hooks in different sizes and angles, barbs and eyelets drawn.',
    A => { const { ctx, rng } = A, spots = [];
      for (let k = 0; k < 8000 && spots.length < 15; k++) { const s = spots.length < 4 ? 66 : spots.length < 9 ? 44 : 30, p = [s * 0.4 + rng() * (200 - s * 0.8), s * 0.4 + rng() * (200 - s * 0.8), s]; if (spots.every(q => Math.hypot(q[0] - p[0], q[1] - p[1]) > (q[2] + s) * 0.5)) spots.push(p); }
      spots.forEach(([x, y, s]) => { ctx.save(); ctx.translate(x, y - s * 0.4); ctx.rotate((rng() - 0.5) * 2.6); ctx.lineWidth = A.lw(s > 50 ? 1.8 : s > 35 ? 1.3 : 1.0);
        circ(ctx, 0, 0, s * 0.07); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, s * 0.07); ctx.lineTo(0, s * 0.7); const r = s * 0.27; ctx.arc(-r, s * 0.7, r, 0, Math.PI); ctx.lineTo(-2 * r, s * 0.46); ctx.lineTo(-2 * r + s * 0.08, s * 0.54); ctx.stroke(); ctx.restore(); }); });

  add('Boats', 'net', 'Fishing net', 'A hanging net of knotted diamond mesh under a float line.',
    A => { const { ctx, rng } = A, ox = rng() * 30, N = 14, M = 21, node = [];
      for (let j = 0; j <= M; j++) { node.push([]); for (let i = 0; i <= N; i++) { const narrow = 1 - 0.14 * j / M, x = 100 + ((i - N / 2) * 14.6 + (j & 1 ? 7.3 : 0) - 3.6) * narrow, y = 28 + j * 8.1 + 5 * Math.sin(x * 0.04 + ox) * (j / M); node[j].push([x + 4 * (A.fbm(x * 0.03 + ox, y * 0.03, 2) - 0.5), y + 3 * (A.fbm(x * 0.03, y * 0.03 + ox, 2) - 0.5)]); } }
      ctx.lineWidth = A.lw(0.9); ctx.beginPath(); for (let j = 0; j < M; j++) for (let i = 0; i <= N; i++) { const a = node[j][i], odd = j & 1, b = node[j + 1][i], c = node[j + 1][odd ? i + 1 : i - 1]; if (b) { ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); } if (c) { ctx.moveTo(a[0], a[1]); ctx.lineTo(c[0], c[1]); } } ctx.stroke();
      ctx.fillStyle = A.ink; for (let j = 0; j <= M; j++) for (let i = 0; i <= N; i++) { circ(ctx, node[j][i][0], node[j][i][1], 1.1); ctx.fill(); } A.lw(2.2);
      ctx.lineWidth = A.lw(1.6); ctx.beginPath(); for (let i = 0; i <= N; i++) { const p = node[0][i]; i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); } ctx.stroke();
      for (let i = 0; i <= N; i += 1) { const p = node[0][i]; ctx.fillStyle = A.bg; circ(ctx, p[0], p[1] - 4, 3.2); ctx.fill(); ctx.lineWidth = A.lw(1.0); ctx.stroke(); } });

  add('Boats', 'wake', 'Boat wake', 'A motorboat seen from above, V wake and cross-waves trailing behind.',
    A => { const { ctx } = A, bx = 100, by = 30;
      ctx.fillStyle = A.bg; ctx.beginPath(); ctx.moveTo(bx, by - 14); ctx.quadraticCurveTo(bx + 11, by + 2, bx + 8, by + 22); ctx.lineTo(bx - 8, by + 22); ctx.quadraticCurveTo(bx - 11, by + 2, bx, by - 14); ctx.closePath(); ctx.fill(); ctx.lineWidth = A.lw(1.6); ctx.stroke();
      ctx.lineWidth = A.lw(0.9); line(ctx, bx, by - 10, bx, by + 6); ctx.beginPath(); ctx.roundRect(bx - 5, by + 6, 10, 9, 2); ctx.stroke(); line(ctx, bx - 4, by + 22, bx - 4, by + 26); line(ctx, bx + 4, by + 22, bx + 4, by + 26);
      for (let k = 0; k < 15; k++) { const off = 6 + k * 3.7; ctx.lineWidth = A.lw(k % 4 === 0 ? 1.5 : k % 2 ? 0.7 : 1.0);
        for (const s of [-1, 1]) { ctx.beginPath(); for (let t = 0; t <= 175; t += 4) { const x = bx + s * (off + t * 0.36 + 1.6 * Math.sin(t * 0.22 + k)), y = by + 22 + t; t ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); } }
      ctx.lineWidth = A.lw(0.9); for (let k = 0; k < 9; k++) { const r = 14 + k * 17; ctx.beginPath(); ctx.arc(bx, by + 22, r, 1.08, Math.PI - 1.08); ctx.stroke(); } });

  add('Boats', 'sonar', 'Fish finder', 'A sonar screen: bottom contour, fish arches at depth, depth ticks.',
    A => { const { ctx, rng } = A, ox = rng() * 40, bot = x => 138 + 34 * (A.fbm(x * 0.018 + ox, 3, 3) - 0.5) * 2 + 8 * Math.sin(x * 0.05);
      ctx.lineWidth = A.lw(0.6); ctx.setLineDash([2, 4]); for (let y = 30; y < 190; y += 26) line(ctx, 14, y, 186, y); ctx.setLineDash([]);
      ctx.lineWidth = A.lw(0.9); ctx.beginPath(); for (let x = 10; x <= 190; x += 1) { const y = 14 + 1.2 * Math.sin(x * 0.3); x > 10 ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke();
      ctx.beginPath(); for (let x = 10; x <= 190; x += 1) { const y = bot(x); x > 10 ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.lineWidth = A.lw(1.8); ctx.stroke();
      ctx.lineWidth = A.lw(0.7); for (let x = 10; x <= 190; x += 2.4) { const y = bot(x); line(ctx, x, y + 3, x, Math.min(194, y + 6 + (A.fbm(x * 0.2, 7, 2)) * 26)); }
      for (let k = 0; k < 11; k++) { const x = 24 + rng() * 150, y = 36 + rng() * (bot(x) - 52), w = 12 + rng() * 10, h = 4 + rng() * 4; ctx.lineWidth = A.lw(1.3); ctx.beginPath(); ctx.moveTo(x - w / 2, y + h); ctx.quadraticCurveTo(x, y - h, x + w / 2, y + h); ctx.stroke(); ctx.lineWidth = A.lw(0.8); line(ctx, x - w * 0.22, y + h * 0.9, x + w * 0.22, y + h * 0.9); }
      ctx.lineWidth = A.lw(0.7); for (let y = 20; y <= 190; y += 5) line(ctx, 190, y, 190 - (y % 25 === 20 ? 6 : 3), y); });
})();
/* Set 4: Colors and blending (multi-ink), Workout, Bible. */
(function () {
  const P = PBArt, D = P.designs, { sampleField, contourPath, PAT, TAU, fillAbove } = P, W = 200;
  const add = (group, id, name, note, draw, meta) => D.push(Object.assign({ group, id, name, note, draw }, meta || {}));
  const circ = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); };
  const poly = (c, pts) => { c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); };
  const line = (c, x1, y1, x2, y2) => { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
  const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };

  /* ================= COLORS (use the palette) ================= */
  add('Colors', 'blend', 'Blend lines', 'Sixty-two wavy lines that blend smoothly through the whole palette, top to bottom.',
    A => { const { ctx, rng } = A, ph = rng() * 6;
      for (let k = 0; k < 62; k++) { const y = 6 + k * 3.1; ctx.strokeStyle = A.mix(k / 61); ctx.lineWidth = A.lw(1.6); ctx.beginPath();
        for (let x = -2; x <= W + 2; x += 1.5) { const yy = y + 3.2 * Math.sin(x * 0.034 + k * 0.17 + ph) * Math.sin(k * 0.11 + 0.6); x < 0 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy); } ctx.stroke(); } },
    { multi: true, blend: true });

  add('Colors', 'topospec', 'Spectrum topo', 'Topographic contours colored by elevation, low ground to peak through the palette.',
    A => { const { ctx, rng } = A, ox = rng() * 50, oy = rng() * 50;
      const G = sampleField((x, y) => A.fbm(x * 0.014 + ox, y * 0.014 + oy, 4), A.step);
      for (let k = 0; k < 26; k++) { ctx.strokeStyle = A.mix(k / 25); ctx.lineWidth = A.lw([0.9, 1.3, 0.9, 1.8][k % 4]); contourPath(ctx, G, 0.2 + k * 0.024); } },
    { multi: true, blend: true });

  add('Colors', 'rings', 'Color rings', 'Warped growth rings filled in flat palette colors with thin separators.',
    A => { const { ctx, rng } = A, cx = 100 + (rng() - 0.5) * 50, cy = 100 + (rng() - 0.5) * 50, ox = rng() * 40;
      const G = sampleField((x, y) => -(Math.hypot(x - cx, y - cy) + 12 * (A.fbm(x * 0.02 + ox, y * 0.02, 3) - 0.5)), A.step * 1.3);
      let k = 0; for (let L = 170; L > 4; L -= 11, k++) { ctx.fillStyle = A.col(k); fillAbove(ctx, G, -L); }
      ctx.strokeStyle = A.bg; ctx.lineWidth = A.lw(0.8); for (let L = 170; L > 4; L -= 11) contourPath(ctx, G, -L); },
    { multi: true });

  add('Colors', 'layers', 'Paper layers', 'Nine stacked hills, each filled with the next blended palette color.',
    A => { const { ctx, rng } = A, ox = rng() * 60;
      for (let i = 0; i < 9; i++) { const base = 40 + i * 19, amp = 34, f = 0.008 + i * 0.002;
        ctx.beginPath(); for (let x = -2; x <= W + 2; x += 1) { const y = base - amp * (A.fbm(x * f + ox + i * 6, i * 2.1, 3) - 0.2); x < 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); }
        ctx.lineTo(W + 2, W + 4); ctx.lineTo(-2, W + 4); ctx.closePath(); ctx.fillStyle = A.mix(i / 8); ctx.fill(); ctx.strokeStyle = A.bg; ctx.lineWidth = A.lw(0.9); ctx.stroke(); } },
    { multi: true, blend: true });

  add('Colors', 'dots', 'Color dots', 'A hex grid of dots that swell and shift color across the plate.',
    A => { const { ctx, rng } = A, ox = rng() * 30;
      for (let row = 0; row < 19; row++) for (let col = 0; col < 18; col++) { const x = col * 11 + (row & 1 ? 5.5 : 0) + 4, y = row * 9.6 + 6, n = A.fbm(x * 0.02 + ox, y * 0.02, 3), r = 2.1 + 3.2 * n;
        ctx.fillStyle = A.mix(((x + y) / 400) * 0.8 + (n - 0.5) * 0.5 + 0.1); A.lw(r * 2); circ(ctx, x, y, r); ctx.fill(); } },
    { multi: true, blend: true });

  add('Colors', 'marble', 'Marble', 'Warped noise cut into thin flat bands, cycling the palette like marbled paper.',
    A => { const { ctx, rng } = A, ox = rng() * 40, oy = rng() * 40;
      const G = sampleField((x, y) => { const wx = A.fbm(x * 0.008 + ox, y * 0.008, 3), wy = A.fbm(x * 0.008, y * 0.008 + oy, 3); return A.fbm(x * 0.01 + wx * 3.5, y * 0.01 + wy * 3.5, 3); }, A.step * 1.3);
      ctx.fillStyle = A.col(0); ctx.fillRect(0, 0, W, W); let k = 1; for (let L = 0.2; L < 0.85; L += 0.035, k++) { ctx.fillStyle = A.col(k); fillAbove(ctx, G, L); }
      ctx.strokeStyle = A.bg; ctx.lineWidth = A.lw(0.7); for (let L = 0.2; L < 0.85; L += 0.07) contourPath(ctx, G, L); },
    { multi: true });

  add('Colors', 'sunset', 'Sunset blend', 'Sky bands that blend color by band, a half sun on the horizon and a reflected sea.',
    A => { const { ctx } = A;
      for (let k = 0; k < 22; k++) { ctx.fillStyle = A.mix(k / 21); ctx.fillRect(0, k * 5.6, W, 5.8); }
      ctx.fillStyle = A.col(A.pal.length - 1); ctx.beginPath(); ctx.arc(100, 123, 38, Math.PI, 0); ctx.fill(); A.lw(2);
      ctx.fillStyle = A.bg; ctx.fillRect(0, 123, W, 80);
      for (let k = 0; k < 16; k++) { const y = 128 + k * 4.6, w = 70 * (1 - k / 22) + 4 * Math.sin(k); ctx.strokeStyle = A.mix(1 - k / 16 * 0.8); ctx.lineWidth = A.lw(1.4 + (k % 3) * 0.3); ctx.beginPath(); for (let x = 100 - w; x <= 100 + w; x += 2) { const yy = y + 0.9 * Math.sin(x * 0.4 + k); x > 100 - w ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy); } ctx.stroke(); } },
    { multi: true, blend: true });

  /* ================= WORKOUT ================= */
  function barbell(A, cy, s) {
    const { ctx } = A; ctx.lineWidth = A.lw(1.4);
    ctx.beginPath(); ctx.moveTo(4, cy - 2.4 * s); ctx.lineTo(196, cy - 2.4 * s); ctx.moveTo(4, cy + 2.4 * s); ctx.lineTo(196, cy + 2.4 * s); ctx.stroke();
    ctx.lineWidth = A.lw(0.6); for (let x = 78; x < 122; x += 2.2) line(ctx, x, cy - 2.4 * s, x + 1.6, cy + 2.4 * s);
    for (const side of [-1, 1]) {
      const X = off => 100 + side * off; let off = 40; const plates = [[7 * s, 96 * s], [6 * s, 82 * s], [5 * s, 66 * s], [4 * s, 48 * s]];
      rr(ctx, Math.min(X(off - 6 * s), X(off)), cy - 5.5 * s, 6 * s, 11 * s, 1.2); ctx.stroke();
      plates.forEach(([w, h]) => { const x0 = side > 0 ? X(off) : X(off) - w; rr(ctx, x0, cy - h / 2, w, h, 2 * s); ctx.fillStyle = A.bg; ctx.fill(); ctx.lineWidth = A.lw(1.4); ctx.stroke();
        ctx.lineWidth = A.lw(0.6); rr(ctx, x0 + 1.2, cy - h / 2 + 2.2, w - 2.4, h - 4.4, 1.2); ctx.stroke(); off += w + 1.8 * s; });
      const x1 = side > 0 ? X(off) : X(off) - 8 * s; rr(ctx, x1, cy - 6.6 * s, 8 * s, 13.2 * s, 1.5); ctx.fillStyle = A.bg; ctx.fill(); ctx.lineWidth = A.lw(1.4); ctx.stroke(); circ(ctx, x1 + 4 * s, cy, 1.4 * s); ctx.stroke();
    }
  }
  add('Workout', 'barbell', 'Barbells', 'Three loaded barbells stacked in descending sizes, plates beveled, collars clamped.',
    A => { barbell(A, 62, 0.62); barbell(A, 112, 0.46); barbell(A, 156, 0.32); barbell(A, 187, 0.2); });

  add('Workout', 'plate', 'Weight plate', 'A plate seen face-on: grip slots, bevel rings, a tick scale and center bore.',
    A => { const { ctx } = A, cx = 100, cy = 100;
      ctx.lineWidth = A.lw(1.8); circ(ctx, cx, cy, 94); ctx.stroke(); ctx.lineWidth = A.lw(0.9); circ(ctx, cx, cy, 90); ctx.stroke(); circ(ctx, cx, cy, 78); ctx.stroke();
      ctx.beginPath(); for (let k = 0; k < 90; k++) { const a = k * TAU / 90, r0 = 80, r1 = k % 5 ? 83 : 86; ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); } ctx.stroke();
      for (let k = 0; k < 8; k++) { ctx.save(); ctx.translate(cx, cy); ctx.rotate(k * TAU / 8 + TAU / 16); rr(ctx, 46, -8, 22, 16, 8); ctx.lineWidth = A.lw(1.5); ctx.stroke(); ctx.lineWidth = A.lw(0.6); rr(ctx, 49, -5, 16, 10, 5); ctx.stroke(); ctx.restore(); }
      [[40, 1.1], [30, 0.8], [18, 1.6], [12, 0.8]].forEach(([r, w]) => { ctx.lineWidth = A.lw(w); circ(ctx, cx, cy, r); ctx.stroke(); }); });

  add('Workout', 'kettlebell', 'Kettlebell', 'One big kettlebell, its body shaded with curved horizontal lines.',
    A => { const { ctx } = A, cx = 100, cy = 128, r = 56;
      ctx.lineWidth = A.lw(2.0); ctx.beginPath(); ctx.moveTo(cx - 40, cy - 40); ctx.bezierCurveTo(cx - 60, cy - 100, cx + 60, cy - 100, cx + 40, cy - 40); ctx.stroke();
      ctx.lineWidth = A.lw(1.2); ctx.beginPath(); ctx.moveTo(cx - 24, cy - 46); ctx.bezierCurveTo(cx - 32, cy - 76, cx + 32, cy - 76, cx + 24, cy - 46); ctx.stroke();
      ctx.lineWidth = A.lw(2.0); ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 1.22, Math.PI * 1.78, true); ctx.arc(cx, cy, r, Math.PI * 1.22, Math.PI * 1.78, true); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI * 1.22, Math.PI * 1.78, true); ctx.stroke();
      ctx.beginPath(); ctx.arc(cx, cy, r, 1.78 * Math.PI, 1.22 * Math.PI + TAU, true); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx - 38, cy + 41); ctx.lineTo(cx + 38, cy + 41); ctx.stroke();
      ctx.lineWidth = A.lw(0.9); for (let y = cy - 38, k = 0; y < cy + 40; y += 3.6, k++) { const hw = Math.sqrt(Math.max(0, r * r - (y - cy) ** 2)) - 3; ctx.lineWidth = A.lw([0.6, 0.9][k % 2]); ctx.beginPath(); for (let x = -hw; x <= hw; x += 2) { const yy = y + 2.2 * Math.sin(x * 0.07 + k * 0.4) * (1 - Math.abs(x) / hw * 0.4); x > -hw ? ctx.lineTo(cx + x, yy) : ctx.moveTo(cx + x, yy); } ctx.stroke(); }
      ctx.lineWidth = A.lw(1.4); ctx.beginPath(); ctx.arc(cx, cy, r - 8, Math.PI * 0.62, Math.PI * 0.86); ctx.stroke(); });

  add('Workout', 'heartbeat', 'Heartbeat', 'Nine ECG traces, each with its own rhythm. The middle one is the bold one.',
    A => { const { ctx, rng } = A;
      for (let r = 0; r < 9; r++) { const y = 22 + r * 19.5, amp = 8 + rng() * 14, sp = 32 + rng() * 26, ph = rng() * sp; ctx.lineWidth = A.lw(r === 4 ? 2.2 : 1.1); ctx.beginPath(); ctx.moveTo(-2, y);
        for (let x = -sp + ph; x < 205; x += sp) { const pts = [[0, 0], [sp * 0.15, 0], [sp * 0.2, -amp * 0.18], [sp * 0.25, 0], [sp * 0.33, 0], [sp * 0.36, amp * 0.22], [sp * 0.4, -amp], [sp * 0.44, amp * 0.45], [sp * 0.48, 0], [sp * 0.6, 0], [sp * 0.66, -amp * 0.26], [sp * 0.74, 0], [sp, 0]]; pts.forEach(p => ctx.lineTo(x + p[0], y + p[1])); }
        ctx.stroke(); } });

  add('Workout', 'tally', 'Rep tally', 'Tally marks in fives, row after row, with a few unfinished groups.',
    A => { const { ctx, rng } = A; ctx.lineWidth = A.lw(1.5);
      for (let r = 0; r < 8; r++) for (let c = 0; c < 6; c++) { const x0 = 12 + c * 31, y0 = 16 + r * 23, n = (r * 6 + c) > 40 ? ((rng() * 5) | 0) : 5; const j = () => (rng() - 0.5) * 0.8;
        for (let k = 0; k < Math.min(n, 4); k++) line(ctx, x0 + k * 5 + j(), y0 + j(), x0 + k * 5 + j(), y0 + 17 + j()); if (n === 5) line(ctx, x0 - 4 + j(), y0 + 14, x0 + 20 + j(), y0 + 3); } });

  add('Workout', 'activity', 'Activity rings', 'Four closing rings, thick progress arcs over thin tracks, with a minute dial.',
    A => { const { ctx, rng } = A, cx = 100, cy = 100;
      ctx.lineWidth = A.lw(0.9); ctx.beginPath(); for (let k = 0; k < 60; k++) { const a = k * TAU / 60, r1 = 96, r0 = k % 5 ? 92.5 : 89; ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1); } ctx.stroke();
      [[78, 0.86], [62, 0.7], [46, 0.94], [30, 0.55]].forEach(([r, f], i) => { ctx.lineWidth = A.lw(0.7); circ(ctx, cx, cy, r + 6.5); ctx.stroke(); circ(ctx, cx, cy, r - 6.5); ctx.stroke();
        ctx.lineWidth = A.lw(9); ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + TAU * f); ctx.stroke(); ctx.lineWidth = A.lw(1.0); ctx.strokeStyle = A.bg; ctx.beginPath(); ctx.arc(cx, cy, r, -Math.PI / 2 + 0.08, -Math.PI / 2 + TAU * f - 0.08); ctx.stroke(); ctx.strokeStyle = A.ink; }); });

  add('Workout', 'track', 'Running track', 'Eight lanes around a field, start stagger marks and a center pitch.',
    A => { const { ctx } = A;
      for (let k = 0; k <= 8; k++) { const i = k * 5.2, w = 190 - 2 * i, h = 110 - 2 * i; ctx.lineWidth = A.lw(k % 8 === 0 ? 1.8 : 0.9); rr(ctx, 5 + i, 45 + i, w, h, h / 2); ctx.stroke(); }
      ctx.lineWidth = A.lw(1.8); line(ctx, 138, 45, 138, 45 + 41.6); line(ctx, 142, 154 - 41.6, 142, 154); ctx.lineWidth = A.lw(0.8);
      for (let k = 0; k < 8; k++) { const i = k * 5.2; line(ctx, 98 + i * 0.4, 45 + i, 98 + i * 0.4, 50.2 + i); }
      ctx.lineWidth = A.lw(1.1); rr(ctx, 62, 90, 76, 40, 2); ctx.stroke(); line(ctx, 100, 90, 100, 130); circ(ctx, 100, 110, 7); ctx.stroke(); ctx.strokeRect(62, 100, 8, 20); ctx.strokeRect(130, 100, 8, 20);
      ctx.lineWidth = A.lw(0.7); for (let y = 12; y < 40; y += 5) line(ctx, 20, y, 180, y); for (let y = 164; y < 190; y += 5) line(ctx, 20, y, 180, y); });

  /* ================= BIBLE ================= */
  add('Bible', 'ark', 'Noah’s ark', 'The ark under a six-band rainbow, with rain, planks and the waterline.',
    A => { const { ctx, rng } = A;
      for (let k = 0; k < 6; k++) { ctx.lineWidth = A.lw(k % 2 ? 1.0 : 1.8); ctx.beginPath(); ctx.arc(100, 156, 100 - k * 6.5, Math.PI, TAU); ctx.stroke(); }
      ctx.lineWidth = A.lw(0.7); for (let k = 0; k < 34; k++) { const x = 6 + rng() * 188, y = 12 + rng() * 80; if (Math.hypot(x - 100, y - 156) > 108) line(ctx, x, y, x - 3, y + 11); }
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8); poly(ctx, [[34, 132], [166, 132], [148, 164], [52, 164]]); ctx.fill(); ctx.stroke();
      ctx.lineWidth = A.lw(0.7); for (let k = 1; k < 4; k++) line(ctx, 38 + k * 3.3, 132 + k * 8, 162 - k * 3.3, 132 + k * 8);
      ctx.lineWidth = A.lw(1.6); ctx.fillStyle = A.bg; rr(ctx, 66, 100, 68, 32, 2); ctx.fill(); ctx.stroke(); poly(ctx, [[60, 100], [140, 100], [128, 84], [72, 84]]); ctx.fill(); ctx.stroke();
      ctx.lineWidth = A.lw(0.9); rr(ctx, 94, 108, 12, 24, 6); ctx.stroke(); [74, 118].forEach(x => { circ(ctx, x, 114, 3.2); ctx.stroke(); }); [100].forEach(x => { line(ctx, x, 84, x, 74); poly(ctx, [[x, 74], [x + 8, 77], [x, 80]]); ctx.stroke(); });
      for (let k = 0; k < 7; k++) { ctx.lineWidth = A.lw(k % 2 ? 0.8 : 1.2); ctx.beginPath(); for (let x = -2; x <= W + 2; x += 1.5) { const y = 168 + k * 5 + 1.8 * Math.sin(x * 0.07 + k * 1.2); x < 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.stroke(); } });

  add('Bible', 'bush', 'Burning bush', 'A branching bush whose every twig tip burns with a small flame.',
    A => { const { ctx, rng } = A, tips = [];
      function br(x, y, a, len, d) { const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len; ctx.lineWidth = A.lw(d < 2 ? 2.2 : d < 4 ? 1.4 : 0.9); line(ctx, x, y, ex, ey);
        if (d >= 6) { tips.push([ex, ey, a]); return; } const n = d < 2 ? 3 : 2; for (let k = 0; k < n; k++) br(ex, ey, a + (k - (n - 1) / 2) * (0.55 + rng() * 0.3) + (rng() - 0.5) * 0.3, len * (0.72 + rng() * 0.08), d + 1); }
      br(100, 196, -Math.PI / 2, 34, 0);
      tips.forEach(([x, y, a]) => { const s = 5 + rng() * 4; ctx.save(); ctx.translate(x, y); ctx.rotate(a + Math.PI / 2); ctx.fillStyle = A.bg; ctx.beginPath(); ctx.moveTo(-s * 0.6, 0); ctx.bezierCurveTo(-s * 0.9, -s * 1.2, -s * 0.1, -s * 1.6, 0, -s * 2.6); ctx.bezierCurveTo(s * 0.2, -s * 1.5, s * 0.9, -s * 1.1, s * 0.6, 0); ctx.closePath(); ctx.fill(); ctx.lineWidth = A.lw(0.8); ctx.stroke(); ctx.restore(); }); });

  function roman(n) { return n < 4 ? 'I'.repeat(n) : n === 4 ? 'IV' : n < 9 ? 'V' + 'I'.repeat(n - 5) : n === 9 ? 'IX' : 'X'; }
  add('Bible', 'tablets', 'Two tablets', 'Two arched stone tablets with numerals I to X and ruled lines of script.',
    A => { const { ctx, rng } = A;
      [[20, 0], [108, 5]].forEach(([x0, base]) => {
        const w = 72, y0 = 22; ctx.lineWidth = A.lw(1.8); ctx.beginPath(); ctx.moveTo(x0, 186); ctx.lineTo(x0, y0 + w / 2); ctx.arc(x0 + w / 2, y0 + w / 2, w / 2, Math.PI, 0); ctx.lineTo(x0 + w, 186); ctx.closePath(); ctx.stroke();
        ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.moveTo(x0 + 5, 181); ctx.lineTo(x0 + 5, y0 + w / 2); ctx.arc(x0 + w / 2, y0 + w / 2, w / 2 - 5, Math.PI, 0); ctx.lineTo(x0 + w - 5, 181); ctx.closePath(); ctx.stroke();
        for (let k = 0; k < 5; k++) { const y = 54 + k * 26, rm = roman(base + k + 1); ctx.lineWidth = A.lw(1.5); let x = x0 + 13;
          for (const ch of rm) { if (ch === 'I') { line(ctx, x, y, x, y + 9); x += 4.4; } else if (ch === 'V') { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + 3.4, y + 9); ctx.lineTo(x + 6.8, y); ctx.stroke(); x += 9; } else { line(ctx, x, y, x + 7, y + 9); line(ctx, x + 7, y, x, y + 9); x += 10; } }
          ctx.lineWidth = A.lw(0.8); for (let r = 0; r < 2; r++) { let xx = x0 + 13; const yy = y + 14 + r * 4.6; while (xx < x0 + w - 13) { const l = 5 + rng() * 9; line(ctx, xx, yy, Math.min(xx + l, x0 + w - 13), yy); xx += l + 2.6; } } } }); });

  add('Bible', 'ladder', 'Jacob’s ladder', 'A ladder climbing in perspective into rays of light, with stars either side.',
    A => { const { ctx, rng } = A, xl = y => 62 + (98 - 62) * (198 - y) / 178, xr = y => 138 + (102 - 138) * (198 - y) / 178;
      ctx.lineWidth = A.lw(0.6); for (let k = 0; k < 30; k++) { line(ctx, 100 + (k - 14.5) * 1.8, 12, 100 + (k - 14.5) * 20, 200); }
      ctx.fillStyle = A.bg; poly(ctx, [[xl(198) - 4, 198], [xl(20) - 1, 20], [xr(20) + 1, 20], [xr(198) + 4, 198]]); ctx.fill();
      for (const f of [xl, xr]) for (const d of [-1.8, 1.8]) { ctx.lineWidth = A.lw(1.4); line(ctx, f(198) + d * 1.4, 198, f(20) + d * 0.4, 20); }
      for (let k = 0, y = 190; y > 26; k++) { const t = y; ctx.lineWidth = A.lw(1.6); line(ctx, xl(t), t, xr(t), t); y = 20 + (y - 20) * 0.86 - 1.2; }
      ctx.fillStyle = A.ink; for (let k = 0; k < 14; k++) { const x = (k % 2 ? 150 : 10) + rng() * 40, y = 20 + rng() * 150, s = 1.6 + rng() * 2.2; ctx.lineWidth = A.lw(0.8); line(ctx, x - s, y, x + s, y); line(ctx, x, y - s, x, y + s); line(ctx, x - s * 0.6, y - s * 0.6, x + s * 0.6, y + s * 0.6); } });

  add('Bible', 'sea', 'Parted sea', 'Walls of water on both sides, a dry road between them narrowing to the horizon.',
    A => { const { ctx, rng } = A, xl = y => 66 + 32 * (198 - y) / 178, xr = y => 134 - 32 * (198 - y) / 178, ph = rng() * 6;
      for (const s of [-1, 1]) for (let k = 0; k < 15; k++) { ctx.lineWidth = A.lw(k % 3 === 0 ? 1.5 : 0.8); ctx.beginPath();
        for (let y = 198; y >= 26; y -= 3) { const sc = 1 - (198 - y) / 200, d = (3 + k * 5.3) * sc, x = (s < 0 ? xl(y) - d : xr(y) + d) + 2.2 * sc * Math.sin(y * 0.19 + k + ph); y < 198 ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); }
      ctx.lineWidth = A.lw(1.6); line(ctx, xl(198), 198, xl(26), 26); line(ctx, xr(198), 198, xr(26), 26);
      ctx.setLineDash([6, 5]); ctx.lineWidth = A.lw(0.9); for (const f of [0.3, 0.7]) { ctx.beginPath(); ctx.moveTo(xl(198) + (xr(198) - xl(198)) * f, 198); ctx.lineTo(xl(26) + (xr(26) - xl(26)) * f, 26); ctx.stroke(); } ctx.setLineDash([]);
      for (let k = 0; k < 5; k++) { const y = 190 - k * 38 * Math.pow(0.8, k); ctx.lineWidth = A.lw(0.7); line(ctx, xl(y) + 2, y, xr(y) - 2, y); } });

  add('Bible', 'book', 'Open Bible', 'An open book from above: page edges, ruled columns of text, and a ribbon.',
    A => { const { ctx, rng } = A;
      for (const s of [-1, 1]) {
        const X = o => 100 + s * o; ctx.fillStyle = A.bg; ctx.beginPath(); ctx.moveTo(100, 40); ctx.bezierCurveTo(X(34), 34, X(70), 36, X(86), 46); ctx.lineTo(X(86), 150); ctx.bezierCurveTo(X(70), 140, X(34), 138, 100, 146); ctx.closePath(); ctx.fill(); ctx.lineWidth = A.lw(1.6); ctx.stroke();
        for (let k = 1; k <= 4; k++) { ctx.lineWidth = A.lw(0.8); ctx.beginPath(); ctx.moveTo(X(86 + k * 2.6), 46 + k * 1.8); ctx.lineTo(X(86 + k * 2.6), 152 + k * 1.4); ctx.stroke(); }
        ctx.lineWidth = A.lw(0.9); for (let r = 0; r < 13; r++) { const y0 = 62 + r * 6.3; let x = 10; const slope = o => (1 - o / 86) * 0 + o * 0.0 ; const sy = o => (100 > 0 ? (o - 86) * -0.05 + (r * 0) : 0); while (x < 74) { const l = 5 + rng() * 9; line(ctx, X(x), y0 + (x / 86) * 5 * (r < 6 ? -1 : 0) * 0 + Math.sin(x * 0.03) * 1.2 - x * 0.05, X(Math.min(x + l, 76)), y0 - Math.min(x + l, 76) * 0.05 + Math.sin(x * 0.03) * 1.2); x += l + 2.4; } }
      }
      ctx.lineWidth = A.lw(1.8); line(ctx, 100, 40, 100, 146); ctx.lineWidth = A.lw(0.9); line(ctx, 97, 40, 97, 146); line(ctx, 103, 40, 103, 146);
      ctx.fillStyle = A.bg; ctx.beginPath(); ctx.moveTo(96, 146); ctx.lineTo(96, 192); ctx.lineTo(100, 186); ctx.lineTo(104, 192); ctx.lineTo(104, 146); ctx.closePath(); ctx.fill(); ctx.lineWidth = A.lw(1.2); ctx.stroke();
      ctx.lineWidth = A.lw(0.7); for (let k = 0; k < 30; k++) { const a = -Math.PI / 2 + (k - 14.5) * 0.09; line(ctx, 100 + Math.cos(a) * 112, 40 + Math.sin(a) * 112 + 74, 100 + Math.cos(a) * 130, 40 + Math.sin(a) * 130 + 74); } });

  add('Bible', 'babel', 'Tower of Babel', 'A stepped tower with arches, a spiral ramp, clouds and birds at the top.',
    A => { const { ctx, rng } = A;
      for (let k = 0; k < 9; k++) { const w = 150 - k * 15, h = 17, y = 184 - k * h, x = 100 - w / 2; ctx.fillStyle = A.bg; ctx.beginPath(); ctx.rect(x, y - h, w, h); ctx.fill(); ctx.lineWidth = A.lw(1.5); ctx.stroke();
        ctx.lineWidth = A.lw(0.9); for (let a = x + 6; a < x + w - 8; a += 9.5) { ctx.beginPath(); ctx.moveTo(a, y); ctx.lineTo(a, y - 6); ctx.arc(a + 2.6, y - 6, 2.6, Math.PI, 0); ctx.lineTo(a + 5.2, y); ctx.stroke(); }
        ctx.lineWidth = A.lw(1.2); k % 2 ? line(ctx, x + w, y - h, x + w - 15, y - h) : line(ctx, x, y - h, x + 15, y - h);
        ctx.lineWidth = A.lw(1.1); ctx.beginPath(); if (k % 2) { ctx.moveTo(x + w, y); ctx.lineTo(x + w - 15, y - h); } else { ctx.moveTo(x, y); ctx.lineTo(x + 15, y - h); } ctx.stroke(); }
      ctx.lineWidth = A.lw(1.5); ctx.strokeRect(96, 16, 8, 15); line(ctx, 100, 16, 100, 8);
      for (let k = 0; k < 3; k++) { const y = 14 + k * 4.6; ctx.lineWidth = A.lw(0.8); line(ctx, 10 + k * 6, y + 20, 70 - k * 6, y + 20); line(ctx, 130 + k * 6, y + 34, 190 - k * 6, y + 34); }
      ctx.lineWidth = A.lw(1.1); for (let k = 0; k < 6; k++) { const x = 20 + rng() * 160, y = 50 + rng() * 100; if (Math.abs(x - 100) < 70 - (y - 50) * 0.3) continue; ctx.beginPath(); ctx.moveTo(x - 5, y); ctx.quadraticCurveTo(x - 2.5, y - 4, x, y); ctx.quadraticCurveTo(x + 2.5, y - 4, x + 5, y); ctx.stroke(); } });
})();
/* Set 5: Tech and Angels. */
(function () {
  const P = PBArt, D = P.designs, { TAU, feather } = P, W = 200;
  const add = (group, id, name, note, draw, meta) => D.push(Object.assign({ group, id, name, note, draw }, meta || {}));
  const circ = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); };
  const poly = (c, pts) => { c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); };
  const line = (c, x1, y1, x2, y2) => { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
  const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };

  /* ================= TECH ================= */
  add('Tech', 'pixels', 'Pixel code', 'A grid of square pixels forming a glitchy diagonal gradient of filled and open cells.',
    A => { const { ctx, rng } = A, n = 16, s = 200 / n;
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) { const p = (c + r) / (2 * n) + (rng() - 0.5) * 0.5; if (p < 0.5) { const f = Math.max(0.15, 1 - p * 1.6); ctx.lineWidth = A.lw(1.2); ctx.strokeRect(c * s + 1.6, r * s + 1.6, s - 3.2, s - 3.2); if (rng() < f * 0.8) { ctx.fillStyle = A.ink; ctx.fillRect(c * s + 3.6, r * s + 3.6, s - 7.2, s - 7.2); } } else if (rng() < 0.12) { ctx.lineWidth = A.lw(1.2); ctx.strokeRect(c * s + 1.6, r * s + 1.6, s - 3.2, s - 3.2); } } });

  add('Tech', 'binary', 'Binary rain', 'Columns of 0s drawn as rings and 1s as bars, falling and fading out.',
    A => { const { ctx, rng } = A;
      for (let c = 0; c < 14; c++) { const x = 9 + c * 14, len = 6 + ((rng() * 9) | 0), y0 = rng() * 40; ctx.lineWidth = A.lw(1.2);
        for (let k = 0; k < len; k++) { const y = y0 + k * 12; if (y > 196) break; if (rng() < 0.5) { circ(ctx, x, y + 4, 3.4); ctx.stroke(); } else line(ctx, x, y, x, y + 9); } } });

  add('Tech', 'radar', 'Radar sweep', 'Range rings, bearing ticks, a sweep wedge of hatch lines and a few blips.',
    A => { const { ctx, rng } = A, cx = 100, cy = 100;
      for (let r = 20; r <= 90; r += 23.3) { ctx.lineWidth = A.lw(0.9); circ(ctx, cx, cy, r); ctx.stroke(); } ctx.lineWidth = A.lw(1.8); circ(ctx, cx, cy, 96); ctx.stroke();
      ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 72; k++) { const a = k * TAU / 72, r0 = k % 6 ? 91 : 86; line(ctx, cx + Math.cos(a) * r0, cy + Math.sin(a) * r0, cx + Math.cos(a) * 96, cy + Math.sin(a) * 96); }
      line(ctx, 4, cy, 196, cy); line(ctx, cx, 4, cx, 196);
      for (let k = 0; k < 22; k++) { const a = -0.9 - k * 0.045; ctx.lineWidth = A.lw(k ? 0.7 : 1.8); line(ctx, cx, cy, cx + Math.cos(a) * 90, cy + Math.sin(a) * 90); }
      for (let k = 0; k < 6; k++) { const a = rng() * TAU, r = 20 + rng() * 60; ctx.lineWidth = A.lw(1.2); circ(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2.6); ctx.stroke(); } });

  add('Tech', 'chip', 'Microchip', 'A chip with pins on four sides, die, bond pads and circuit traces on the surface.',
    A => { const { ctx } = A; ctx.lineWidth = A.lw(1.6);
      for (let k = 0; k < 12; k++) { const p = 40 + k * 11.8; for (const [x1, y1, x2, y2] of [[p, 18, p, 44], [p, 156, p, 182], [18, p, 44, p], [156, p, 182, p]]) line(ctx, x1, y1, x2, y2); }
      ctx.fillStyle = A.bg; rr(ctx, 44, 44, 112, 112, 6); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.9); rr(ctx, 52, 52, 96, 96, 3); ctx.stroke(); circ(ctx, 60, 60, 2.6); ctx.stroke();
      ctx.lineWidth = A.lw(1.4); ctx.strokeRect(76, 76, 48, 48); ctx.lineWidth = A.lw(0.8); ctx.strokeRect(82, 82, 36, 36); line(ctx, 82, 100, 118, 100); line(ctx, 100, 82, 100, 118);
      for (let k = 0; k < 6; k++) { const o = 80 + k * 8; line(ctx, o, 76, o, 62 - (k % 2) * 4); line(ctx, o, 124, o, 138 + (k % 2) * 4); line(ctx, 76, o, 62 - (k % 2) * 4, o); line(ctx, 124, o, 138 + (k % 2) * 4, o); } });

  add('Tech', 'network', 'Network', 'A web of nodes linked to near neighbors, hubs drawn larger with rings.',
    A => { const { ctx, rng } = A, pts = [];
      for (let k = 0; k < 46; k++) pts.push([12 + rng() * 176, 12 + rng() * 176]);
      ctx.lineWidth = A.lw(0.8); pts.forEach((p, i) => pts.forEach((q, j) => { if (j > i && Math.hypot(p[0] - q[0], p[1] - q[1]) < 36) line(ctx, p[0], p[1], q[0], q[1]); }));
      pts.forEach((p, i) => { const hub = i % 7 === 0, r = hub ? 5 : 2.6; ctx.fillStyle = A.bg; circ(ctx, p[0], p[1], r); ctx.fill(); ctx.lineWidth = A.lw(1.3); ctx.stroke(); if (hub) { ctx.lineWidth = A.lw(0.8); circ(ctx, p[0], p[1], r + 3.2); ctx.stroke(); } }); });

  add('Tech', 'sprites', 'Pixel sprites', 'Eight tiny symmetric pixel creatures in a grid, each seeded differently.',
    A => { const { ctx, rng } = A, n = 7, s = 3.2;
      for (let g = 0; g < 16; g++) { const ox = 12 + (g % 4) * 47, oy = 12 + ((g / 4) | 0) * 47; ctx.lineWidth = A.lw(0.9); ctx.strokeRect(ox - 4, oy - 4, n * s * 1.6 * 2 + 8 - 0, 36); const cs = 4;
        for (let r = 0; r < 8; r++) for (let c = 0; c < 4; c++) if (rng() < 0.52 - Math.abs(c - 3) * 0.05) for (const m of [c, 7 - c]) { ctx.fillStyle = A.ink; ctx.fillRect(ox + 1 + m * cs, oy + r * cs, cs - 0.6, cs - 0.6); } } });

  add('Tech', 'eq', 'Equalizer', 'Vertical segmented level bars with a peak-hold tick above each column.',
    A => { const { ctx, rng } = A;
      for (let c = 0; c < 20; c++) { const lv = 3 + ((Math.sin(c * 0.5) * 0.5 + 0.5) * 12 + rng() * 6) | 0, x = 5 + c * 9.6;
        for (let k = 0; k < Math.min(lv, 22); k++) { ctx.lineWidth = A.lw(1.1); ctx.strokeRect(x, 190 - k * 8.2, 7, 6); if (k % 2 === 0 || k > 12) { ctx.fillStyle = A.ink; ctx.fillRect(x + 1.4, 191.4 - k * 8.2, 4.2, 3.2); } }
        ctx.lineWidth = A.lw(1.4); line(ctx, x, 190 - Math.min(lv + 1, 22) * 8.2, x + 7, 190 - Math.min(lv + 1, 22) * 8.2); } });

  /* ================= ANGELS ================= */
  function wing(A, x, y, s, flip, rows) {
    const { ctx } = A; ctx.save(); ctx.translate(x, y); ctx.scale(flip * s, s);
    for (let r = rows - 1; r >= 0; r--) { const t = r / (rows - 1), n = 7 + (rows - r), len = 56 + t * 26;
      for (let k = 0; k < n; k++) { const u = k / (n - 1), a = -0.15 - t * 0.35 - u * 1.2 + 0.2 * (1 - t), L = len * (1 - u * 0.5) + 6; feather(A, 0, 0, L, 7, a - Math.PI * 0.0, 0.1, { fill: true, pitch: 2.4 }); } }
    ctx.restore(); }
  function wingSimple(A, x, y, s, flip) { const { ctx } = A; ctx.save(); ctx.translate(x, y); ctx.scale(flip * s, s); ctx.fillStyle = A.bg;
    for (let r = 0; r < 4; r++) { const n = 6 + r * 2, R = 30 + r * 20;
      for (let k = n - 1; k >= 0; k--) { const u = k / (n - 1), a = -0.9 + u * 1.9 - r * 0.1, L = R + 20 + (1 - u) * 14 + r * 4, w = 7 + r * 1.6;
        ctx.save(); ctx.rotate(a - Math.PI / 2 * 0); ctx.translate(R * 0.35, 0); ctx.rotate(-Math.PI / 2 + 0); ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(-w, -L * 0.25, -w, -L * 0.8, 0, -L); ctx.bezierCurveTo(w, -L * 0.8, w, -L * 0.25, 0, 0); ctx.closePath(); ctx.fill(); ctx.lineWidth = A.lw(1.1) / s; ctx.stroke(); ctx.restore(); } }
    ctx.restore(); }

  add('Angels', 'wings', 'Wings & halo', 'A pair of layered wings spread wide under a double halo ring.',
    A => { const { ctx } = A; wingSimple(A, 92, 128, 1.0, -1); wingSimple(A, 108, 128, 1.0, 1);
      ctx.lineWidth = A.lw(1.8); ctx.beginPath(); ctx.ellipse(100, 36, 34, 9, 0, 0, TAU); ctx.stroke(); ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.ellipse(100, 36, 28, 6.5, 0, 0, TAU); ctx.stroke(); });

  add('Angels', 'halos', 'Halos', 'Concentric halos in perspective with sparks of light drifting between them.',
    A => { const { ctx, rng } = A;
      for (let k = 0; k < 7; k++) { const y = 30 + k * 23, rx = 20 + k * 11, ry = rx * 0.26; ctx.lineWidth = A.lw(k === 3 ? 2.4 : 1.2); ctx.beginPath(); ctx.ellipse(100, y, rx, ry, 0, 0, TAU); ctx.stroke(); if (k % 2 === 0) { ctx.lineWidth = A.lw(0.7); ctx.beginPath(); ctx.ellipse(100, y, rx - 4, ry - 1.2, 0, 0, TAU); ctx.stroke(); } }
      for (let k = 0; k < 24; k++) { const x = 10 + rng() * 180, y = 10 + rng() * 180, s = 1.5 + rng() * 2.5; ctx.lineWidth = A.lw(0.9); line(ctx, x - s, y, x + s, y); line(ctx, x, y - s, x, y + s); } });

  add('Angels', 'seraph', 'Seraph wings', 'Six wings stacked: two raised, two crossed, two folded, around a flame.',
    A => { const { ctx } = A;
      wingSimple(A, 98, 70, 0.62, -1); wingSimple(A, 102, 70, 0.62, 1);
      ctx.save(); ctx.translate(100, 100); ctx.rotate(0.5); ctx.translate(-100, -100); wingSimple(A, 98, 112, 0.5, -1); ctx.restore(); ctx.save(); ctx.translate(100, 100); ctx.rotate(-0.5); ctx.translate(-100, -100); wingSimple(A, 102, 112, 0.5, 1); ctx.restore();
      ctx.fillStyle = A.bg; ctx.beginPath(); ctx.moveTo(100, 80); ctx.bezierCurveTo(78, 100, 82, 140, 100, 160); ctx.bezierCurveTo(118, 140, 122, 100, 100, 80); ctx.fill(); ctx.lineWidth = A.lw(1.6); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(100, 100); ctx.bezierCurveTo(92, 112, 94, 130, 100, 142); ctx.bezierCurveTo(106, 130, 108, 112, 100, 100); ctx.lineWidth = A.lw(0.9); ctx.stroke(); });

  add('Angels', 'descend', 'Descending light', 'A beam of light from above, with rays fanning down onto a dove in flight.',
    A => { const { ctx } = A;
      ctx.lineWidth = A.lw(0.7); for (let k = 0; k < 24; k++) { const t = (k - 11.5) / 12; line(ctx, 100 + t * 14, 0, 100 + t * 96, 200); }
      ctx.fillStyle = A.bg; ctx.beginPath(); ctx.ellipse(100, 108, 62, 22, 0, 0, TAU); ctx.fill();
      ctx.lineWidth = A.lw(1.6); ctx.beginPath(); ctx.moveTo(88, 106); ctx.quadraticCurveTo(100, 98, 112, 106); ctx.quadraticCurveTo(110, 120, 100, 126); ctx.quadraticCurveTo(90, 120, 88, 106); ctx.stroke();
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(100 + s * 8, 104); ctx.bezierCurveTo(100 + s * 30, 70, 100 + s * 50, 74, 100 + s * 58, 88); ctx.bezierCurveTo(100 + s * 46, 90, 100 + s * 40, 98, 100 + s * 34, 108); ctx.bezierCurveTo(100 + s * 40, 106, 100 + s * 46, 108, 100 + s * 48, 114); ctx.bezierCurveTo(100 + s * 34, 118, 100 + s * 22, 114, 100 + s * 10, 112); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(96, 112); ctx.lineTo(100, 140); ctx.lineTo(104, 112); ctx.stroke(); ctx.beginPath(); ctx.moveTo(100, 100); ctx.quadraticCurveTo(100, 94, 106, 94); ctx.stroke(); ctx.beginPath(); ctx.ellipse(100, 98, 6, 5, 0, 0, TAU); ctx.stroke(); circ(ctx, 102, 97, 0.9); ctx.stroke(); });

  add('Angels', 'guardian', 'Guardian', 'A robed figure with arms open, wings behind and a halo, standing on a cloud.',
    A => { const { ctx } = A;
      wingSimple(A, 96, 90, 0.9, -1); wingSimple(A, 104, 90, 0.9, 1);
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6);
      ctx.beginPath(); ctx.moveTo(90, 66); ctx.lineTo(78, 100); ctx.lineTo(54, 116); ctx.lineTo(60, 122); ctx.lineTo(82, 112); ctx.lineTo(70, 176); ctx.lineTo(130, 176); ctx.lineTo(118, 112); ctx.lineTo(140, 122); ctx.lineTo(146, 116); ctx.lineTo(122, 100); ctx.lineTo(110, 66); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 7; k++) { const x = 76 + k * 8; line(ctx, x, 124 + Math.abs(k - 3) * 2, 70 + k * 10, 176); }
      line(ctx, 90, 108, 110, 108); ctx.fillStyle = A.bg; circ(ctx, 100, 54, 12); ctx.fill(); ctx.lineWidth = A.lw(1.6); ctx.stroke(); ctx.lineWidth = A.lw(1.4); ctx.beginPath(); ctx.ellipse(100, 34, 17, 4.6, 0, 0, TAU); ctx.stroke();
      ctx.fillStyle = A.bg; for (const [x, y, r] of [[60, 184, 14], [84, 188, 17], [112, 188, 17], [138, 184, 14]]) { circ(ctx, x, y, r); ctx.fill(); ctx.lineWidth = A.lw(1.4); ctx.stroke(); } ctx.fillRect(50, 190, 100, 14); });

  add('Angels', 'tiles', 'Wing tiles', 'A repeating field of small stylized wings, alternating up and down in rows.',
    A => { const { ctx } = A; ctx.lineWidth = A.lw(1.3);
      for (let r = 0; r < 8; r++) for (let c = 0; c < 6; c++) { const x = 17 + c * 33 + (r & 1 ? 16 : 0), y = 14 + r * 24, d = (r & 1) ? -1 : 1;
        for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(x + s * 2, y + d * k * 1.5); ctx.quadraticCurveTo(x + s * (10 + k * 2), y - d * (6 - k * 2.5), x + s * (16 - k * 1.5), y - d * (2 + k * 3.2)); ctx.stroke(); } circ(ctx, x, y, 1.6); ctx.stroke(); } });

  add('Angels', 'shield', 'Shield & sword', 'A heater shield with a cross, a sword behind it, and small wings on either side.',
    A => { const { ctx } = A;
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8); line(ctx, 100, 6, 100, 150); ctx.beginPath(); ctx.moveTo(90, 160); ctx.lineTo(110, 160); ctx.stroke(); line(ctx, 80, 24, 120, 24);
      circ(ctx, 100, 192, 5); ctx.stroke(); line(ctx, 100, 6, 100, 14);
      wingSimple(A, 62, 100, 0.5, -1); wingSimple(A, 138, 100, 0.5, 1);
      ctx.beginPath(); ctx.moveTo(56, 56); ctx.lineTo(144, 56); ctx.lineTo(144, 108); ctx.quadraticCurveTo(144, 150, 100, 176); ctx.quadraticCurveTo(56, 150, 56, 108); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.moveTo(62, 62); ctx.lineTo(138, 62); ctx.lineTo(138, 108); ctx.quadraticCurveTo(138, 144, 100, 168); ctx.quadraticCurveTo(62, 144, 62, 108); ctx.closePath(); ctx.stroke();
      ctx.lineWidth = A.lw(2.4); line(ctx, 100, 70, 100, 152); line(ctx, 74, 94, 126, 94); ctx.lineWidth = A.lw(0.8); line(ctx, 97, 70, 97, 152); line(ctx, 103, 70, 103, 152); });
})();
/* Set 6: Space, Nordic. */
(function () {
  const P = PBArt, D = P.designs, { sampleField, contourPath, TAU, fillAbove } = P, W = 200;
  const add = (group, id, name, note, draw, meta) => D.push(Object.assign({ group, id, name, note, draw }, meta || {}));
  const circ = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); };
  const poly = (c, pts) => { c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); };
  const line = (c, x1, y1, x2, y2) => { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
  const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
  const star = (c, x, y, s) => { c.beginPath(); c.moveTo(x - s, y); c.lineTo(x + s, y); c.moveTo(x, y - s); c.lineTo(x, y + s); c.stroke(); };
  const dot = (A, x, y, r) => { A.lw(r * 2); A.ctx.fillStyle = A.ink; circ(A.ctx, x, y, r); A.ctx.fill(); };

  /* ================= SPACE ================= */
  add('Space', 'saturn', 'Ringed planet', 'A banded planet with a tilted double ring that passes in front and behind.',
    A => { const { ctx } = A, cx = 100, cy = 100, R = 42;
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.4);
      for (const [rx, ry] of [[92, 24], [80, 20.5], [70, 18]]) { ctx.lineWidth = A.lw(rx === 80 ? 0.8 : 1.4); ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, TAU); ctx.stroke(); }
      ctx.restore();
      ctx.fillStyle = A.bg; circ(ctx, cx, cy, R); ctx.fill(); ctx.lineWidth = A.lw(1.8); ctx.stroke();
      ctx.save(); circ(ctx, cx, cy, R - 1); ctx.clip(); ctx.lineWidth = A.lw(0.9);
      for (let y = cy - R + 5, k = 0; y < cy + R; y += 5 + (k % 3), k++) { ctx.beginPath(); for (let x = cx - R; x <= cx + R; x += 3) { const yy = y + Math.sin(x * 0.12 + k) * 0.8; x > cx - R ? ctx.lineTo(x, yy) : ctx.moveTo(x, yy); } ctx.stroke(); } ctx.restore();
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.4); for (const [rx, ry] of [[92, 24], [80, 20.5], [70, 18]]) { ctx.lineWidth = A.lw(rx === 80 ? 0.8 : 1.4); ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI); ctx.stroke(); } ctx.restore();
      const r = A.rng; for (let k = 0; k < 18; k++) { const x = r() * 200, y = r() * 200; if (Math.hypot(x - cx, y - cy) > 100) star(ctx, x, y, 1.6 + r() * 2); } });

  add('Space', 'moon', 'Cratered moon', 'A full moon packed with craters, each with a rim ring and a shadow crescent.',
    A => { const { ctx, rng } = A, cx = 100, cy = 100, R = 92, cr = [];
      ctx.lineWidth = A.lw(1.8); circ(ctx, cx, cy, R); ctx.stroke();
      for (let t = 0; t < 400 && cr.length < 46; t++) { const r = 3.2 + Math.pow(rng(), 2) * 16, a = rng() * TAU, d = Math.sqrt(rng()) * (R - r - 4), x = cx + Math.cos(a) * d, y = cy + Math.sin(a) * d; if (cr.every(c => Math.hypot(c[0] - x, c[1] - y) > c[2] + r + 2.4)) cr.push([x, y, r]); }
      cr.forEach(([x, y, r]) => { ctx.lineWidth = A.lw(r > 8 ? 1.3 : 1.0); circ(ctx, x, y, r); ctx.stroke(); ctx.lineWidth = A.lw(0.8); ctx.beginPath(); ctx.arc(x, y, r * 0.72, 0.6, 2.4); ctx.stroke(); if (r > 10) { circ(ctx, x, y, 1.6); ctx.stroke(); } }); });

  add('Space', 'constel', 'Constellation', 'Eighteen stars joined into one figure, inside a dashed zodiac ring.',
    A => { const { ctx, rng } = A, pts = [];
      ctx.setLineDash([2.5, 3]); ctx.lineWidth = A.lw(0.8); circ(ctx, 100, 100, 92); ctx.stroke(); circ(ctx, 100, 100, 84); ctx.stroke(); ctx.setLineDash([]);
      for (let k = 0; k < 18; k++) pts.push([28 + rng() * 144, 28 + rng() * 144]);
      let cur = 0, left = pts.map((p, i) => i).slice(1); ctx.lineWidth = A.lw(1.1);
      while (left.length) { let b = 0, bd = 1e9; left.forEach((j, q) => { const d = Math.hypot(pts[j][0] - pts[cur][0], pts[j][1] - pts[cur][1]); if (d < bd) { bd = d; b = q; } }); const j = left.splice(b, 1)[0]; line(ctx, pts[cur][0], pts[cur][1], pts[j][0], pts[j][1]); cur = j; }
      pts.forEach((p, i) => { ctx.fillStyle = A.bg; circ(ctx, p[0], p[1], 3.4 + (i % 4)); ctx.fill(); ctx.lineWidth = A.lw(1.2); ctx.stroke(); star(ctx, p[0], p[1], 6 + (i % 4) * 1.4); }); });

  add('Space', 'orbits', 'Solar orbits', 'A sun, seven tilted orbits and the planets riding them, one with a ring.',
    A => { const { ctx, rng } = A, cx = 100, cy = 100;
      ctx.lineWidth = A.lw(1.8); circ(ctx, cx, cy, 8); ctx.stroke(); ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 12; k++) { const a = k * TAU / 12; line(ctx, cx + Math.cos(a) * 11, cy + Math.sin(a) * 11, cx + Math.cos(a) * 15, cy + Math.sin(a) * 15); }
      [[24, 0], [36, 0.2], [48, 0.1], [62, 0.35], [74, 0.1], [85, 0.25], [95, 0]].forEach(([r, e], k) => { ctx.lineWidth = A.lw(0.8); ctx.beginPath(); ctx.ellipse(cx, cy, r, r * (1 - e), 0.3 * k, 0, TAU); ctx.stroke();
        const a = rng() * TAU, ex = r * Math.cos(a), ey = r * (1 - e) * Math.sin(a), c = Math.cos(0.3 * k), s = Math.sin(0.3 * k), x = cx + ex * c - ey * s, y = cy + ex * s + ey * c, pr = 2.6 + (k % 4) * 1.5;
        ctx.fillStyle = A.bg; circ(ctx, x, y, pr); ctx.fill(); ctx.lineWidth = A.lw(1.3); ctx.stroke(); if (k === 4) { ctx.beginPath(); ctx.ellipse(x, y, pr * 2, pr * 0.6, -0.4, 0, TAU); ctx.stroke(); } }); });

  add('Space', 'rocket', 'Launch', 'A rocket climbing diagonally on a column of flame and billowing smoke.',
    A => { const { ctx, rng } = A; ctx.save(); ctx.translate(112, 84); ctx.rotate(0.38); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8);
      ctx.beginPath(); ctx.moveTo(0, -70); ctx.bezierCurveTo(22, -40, 22, 10, 16, 40); ctx.lineTo(-16, 40); ctx.bezierCurveTo(-22, 10, -22, -40, 0, -70); ctx.fill(); ctx.stroke();
      poly(ctx, [[16, 20], [34, 52], [16, 44]]); ctx.fill(); ctx.stroke(); poly(ctx, [[-16, 20], [-34, 52], [-16, 44]]); ctx.fill(); ctx.stroke(); ctx.fillStyle = A.bg; rr(ctx, -9, 40, 18, 8, 2); ctx.fill(); ctx.stroke();
      circ(ctx, 0, -26, 8.5); ctx.stroke(); circ(ctx, 0, -26, 5.2); ctx.lineWidth = A.lw(0.8); ctx.stroke(); ctx.lineWidth = A.lw(1.0); line(ctx, -20, -2, 20, -2); line(ctx, -18, 14, 18, 14);
      for (let k = 0; k < 9; k++) { const x = (k - 4) * 2.1, L = 34 - Math.abs(k - 4) * 4.2 + rng() * 6; ctx.lineWidth = A.lw(k % 2 ? 0.9 : 1.4); line(ctx, x, 50, x * 1.4, 50 + L); } ctx.restore();
      for (let k = 0; k < 8; k++) { const t = k / 7, x = 66 - t * 38 + (rng() - 0.5) * 8, y = 138 + t * 46, r = 7 + t * 12 + rng() * 3; ctx.fillStyle = A.bg; circ(ctx, x, y, r); ctx.fill(); ctx.lineWidth = A.lw(1.1); ctx.stroke(); }
      for (let k = 0; k < 14; k++) { const x = rng() * 200, y = rng() * 200; if (x < 90 && y > 100) continue; star(ctx, x, y, 1.5 + rng() * 2); } });

  add('Space', 'galaxy', 'Spiral galaxy', 'Two dotted spiral arms around a bright core, dust thinning toward the edge.',
    A => { const { ctx, rng } = A, cx = 100, cy = 100;
      for (let arm = 0; arm < 3; arm++) for (let k = 0; k < 150; k++) { const t = k / 150, a = arm * TAU / 3 + t * 5.2, r = 8 + t * 86, j = (rng() - 0.5) * (6 + t * 12), x = cx + Math.cos(a) * r + j, y = cy + Math.sin(a) * r * 0.92 + (rng() - 0.5) * (6 + t * 12); if (rng() < 0.3 + (1 - t) * 0.6) dot(A, x, y, 1.0 + rng() * (1.3 - t * 0.6)); }
      for (let k = 0; k < 40; k++) { const a = rng() * TAU, r = rng() * 18; dot(A, cx + Math.cos(a) * r, cy + Math.sin(a) * r, 1.0 + rng()); }
      ctx.lineWidth = A.lw(1.2); circ(ctx, cx, cy, 6); ctx.stroke(); circ(ctx, cx, cy, 11); ctx.stroke(); for (let k = 0; k < 24; k++) { const x = rng() * 200, y = rng() * 200; if (Math.hypot(x - cx, y - cy) > 98) star(ctx, x, y, 1.3 + rng() * 1.6); } });

  add('Space', 'eclipse', 'Total eclipse', 'A dark disc with a corona of rays, thin rings, and a diamond-ring flare.',
    A => { const { ctx, rng } = A, cx = 100, cy = 100, R = 36, ox = rng() * 30;
      for (let k = 0; k < 90; k++) { const a = k * TAU / 90, n = A.fbm(Math.cos(a) * 3 + ox, Math.sin(a) * 3, 3), L = 8 + n * 52 * (0.4 + 0.6 * Math.abs(Math.cos(a * 2))); ctx.lineWidth = A.lw(k % 3 ? 0.8 : 1.2); line(ctx, cx + Math.cos(a) * (R + 4), cy + Math.sin(a) * (R + 4), cx + Math.cos(a) * (R + 4 + L), cy + Math.sin(a) * (R + 4 + L)); }
      ctx.fillStyle = A.bg; circ(ctx, cx, cy, R + 2); ctx.fill(); ctx.lineWidth = A.lw(2); circ(ctx, cx, cy, R); ctx.stroke(); ctx.lineWidth = A.lw(0.8); circ(ctx, cx, cy, R + 5); ctx.stroke();
      ctx.lineWidth = A.lw(1.4); for (let k = 0; k < 8; k++) { const a = -0.9 + k * 0.07; line(ctx, cx + Math.cos(a) * R, cy + Math.sin(a) * R, cx + Math.cos(a) * (R + 12 + (k % 2) * 4), cy + Math.sin(a) * (R + 12 + (k % 2) * 4)); } });

  add('Space', 'comets', 'Comet shower', 'Six comets streaking down-left, each a ring head with a tail of tapered lines.',
    A => { const { ctx, rng } = A, ang = Math.PI * 0.78;
      const placed = []; for (let k = 0; k < 6; k++) { let x, y; for (let t = 0; t < 60; t++) { x = 40 + rng() * 150; y = 10 + rng() * 120; if (placed.every(q => Math.hypot(q[0] - x, q[1] - y) > 44)) break; } placed.push([x, y]); const r = 3 + rng() * 4, L = 40 + rng() * 60, n = 5;
        ctx.fillStyle = A.bg; circ(ctx, x, y, r); ctx.fill(); ctx.lineWidth = A.lw(1.4); ctx.stroke();
        for (let i = 0; i < n; i++) { const o = (i - (n - 1) / 2) * Math.max(r * 0.6, 2.6), px = Math.cos(ang + Math.PI / 2) * o, py = Math.sin(ang + Math.PI / 2) * o, l = L * (1 - Math.abs(i - (n - 1) / 2) / (n / 2 + 0.6)); ctx.lineWidth = A.lw(i === 2 ? 1.2 : 0.8); line(ctx, x + px + Math.cos(ang) * r, y + py + Math.sin(ang) * r, x + px + Math.cos(ang) * (r + l), y + py + Math.sin(ang) * (r + l)); } }
      for (let k = 0; k < 18; k++) star(ctx, rng() * 200, rng() * 200, 1.2 + rng() * 1.6); });

  add('Space', 'nebula', 'Nebula', 'Warped clouds stacked as filled bands, each level a step further along the palette.',
    A => { const { ctx, rng } = A, ox = rng() * 40, oy = rng() * 40;
      const G = sampleField((x, y) => { const wx = A.fbm(x * 0.009 + ox, y * 0.009, 3), wy = A.fbm(x * 0.009, y * 0.009 + oy, 3); return A.fbm(x * 0.012 + wx * 2.4, y * 0.012 + wy * 2.4, 4) * (1 - 0.7 * Math.hypot(x - 100, y - 100) / 140); }, A.step * 1.4);
      let k = 0; for (let L = 0.18; L < 0.62; L += 0.045, k++) { ctx.fillStyle = A.mix(k / 10); fillAbove(ctx, G, L); } ctx.strokeStyle = A.bg; ctx.lineWidth = A.lw(0.8); for (let L = 0.18; L < 0.62; L += 0.09) contourPath(ctx, G, L);
      ctx.strokeStyle = A.col(A.pal.length - 1); for (let q = 0; q < 24; q++) { ctx.strokeStyle = A.bg; star(ctx, rng() * 200, rng() * 200, 1.6 + rng() * 2.4); } },
    { multi: true, blend: true });

  add('Space', 'phases', 'Moon phases', 'Eight phases of the moon in two rows, lit side filled, terminator drawn exact.',
    A => { const { ctx } = A, R = 19;
      for (let k = 0; k < 8; k++) { const cx = 28 + (k % 4) * 48, cy = 56 + ((k / 4) | 0) * 78, ph = k / 8 * TAU, f = Math.cos(ph); ctx.lineWidth = A.lw(1.6); circ(ctx, cx, cy, R); ctx.stroke();
        if (k === 0) continue; ctx.fillStyle = A.ink; ctx.beginPath(); const right = ph < Math.PI; ctx.arc(cx, cy, R - 1.4, -Math.PI / 2, Math.PI / 2, !right);
        ctx.ellipse(cx, cy, Math.abs(f) * (R - 1.4), R - 1.4, 0, Math.PI / 2, -Math.PI / 2, (right ? f > 0 : f < 0) ? false : true); ctx.closePath(); ctx.fill();
        ctx.lineWidth = A.lw(0.8); circ(ctx, cx, cy, R + 4); ctx.stroke(); }
      ctx.lineWidth = A.lw(0.8); circ(ctx, 28, 56, R + 4); ctx.stroke(); for (let k = 0; k < 20; k++) star(ctx, 8 + A.rng() * 184, 8 + A.rng() * 184, 1.2 + A.rng() * 1.4); });

  /* ================= NORDIC ================= */
  function band(A, w, drawPath) { const { ctx } = A; ctx.lineWidth = A.lw(w); ctx.strokeStyle = A.ink; drawPath(); ctx.stroke(); ctx.lineWidth = w - A.lw(1.5) * 2 + 0.0 < 1 ? A.lw(1) : A.lw(w) - 2.8; ctx.strokeStyle = A.bg; drawPath(); ctx.stroke(); ctx.strokeStyle = A.ink; }

  add('Nordic', 'valknut', 'Valknut', 'Three interlocked triangles in banded line, inside a double ring.',
    A => { const { ctx } = A, cx = 100, cy = 106, s = 62;
      ctx.lineWidth = A.lw(1.8); circ(ctx, cx, cy, 92); ctx.stroke(); ctx.lineWidth = A.lw(0.9); circ(ctx, cx, cy, 86); ctx.stroke();
      const tri = a => () => { ctx.beginPath(); for (let k = 0; k < 3; k++) { const t = a + k * TAU / 3, x = cx + Math.cos(a) * 24 + Math.cos(t) * s, y = cy + Math.sin(a) * 24 + Math.sin(t) * s; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.closePath(); };
      const as = [-Math.PI / 2, -Math.PI / 2 + TAU / 3, -Math.PI / 2 + 2 * TAU / 3];
      ctx.lineJoin = 'round'; as.forEach(a => band(A, 7, tri(a))); as.slice(0, 1).forEach(a => band(A, 7, tri(a)));
      ctx.lineJoin = 'miter'; for (let k = 0; k < 3; k++) { const a = as[k] + TAU / 6; ctx.lineWidth = A.lw(0.8); for (let q = 0; q < 3; q++) { const r = 76 + q * 3; ctx.beginPath(); ctx.arc(cx, cy, 90, a - 0.1, a + 0.1); } } });

  add('Nordic', 'yggdrasil', 'Yggdrasil', 'The world tree, crown above and roots below, mirrored inside a ring.',
    A => { const { ctx, rng } = A;
      ctx.lineWidth = A.lw(1.8); circ(ctx, 100, 100, 94); ctx.stroke(); ctx.save(); circ(ctx, 100, 100, 92); ctx.clip();
      const nodes = []; function br(x, y, a, len, d, dir) { const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len; ctx.lineWidth = A.lw(d < 2 ? 2.4 : d < 4 ? 1.4 : 0.9); line(ctx, x, y, ex, ey); if (d >= 5) { nodes.push([ex, ey]); return; } for (let k = 0; k < 2; k++) br(ex, ey, a + (k ? 1 : -1) * (0.5 + rng() * 0.3), len * (0.74 + rng() * 0.08), d + 1, dir); }
      ctx.lineWidth = A.lw(2.6); line(ctx, 100, 70, 100, 130);
      br(100, 72, -Math.PI / 2, 26, 0, 1); br(100, 128, Math.PI / 2, 26, 0, -1);
      ctx.lineWidth = A.lw(0.9); ctx.setLineDash([3, 3]); line(ctx, 8, 100, 192, 100); ctx.setLineDash([]);
      nodes.forEach(([x, y]) => { ctx.fillStyle = A.bg; circ(ctx, x, y, 2.4); ctx.fill(); ctx.lineWidth = A.lw(1.0); ctx.stroke(); }); ctx.restore(); });

  const RUNES = [[[[0, 0], [0, 2]], [[0, 0.7], [0.9, 0]], [[0, 1.3], [0.9, 0.6]]], [[[0, 2], [0, 0], [0.9, 0.6], [0.9, 2]]], [[[0, 0], [0, 2]], [[0, 0.5], [0.9, 1], [0, 1.5]]], [[[0, 0], [0, 2]], [[0, 0], [0.9, 0.6]], [[0, 0.7], [0.9, 1.3]]], [[[0, 0], [0, 2]], [[0, 0], [0.9, 0.5], [0, 1]], [[0, 1], [0.9, 2]]], [[[0.8, 0.5], [0, 1], [0.8, 1.5]]], [[[0, 0], [0.9, 2]], [[0.9, 0], [0, 2]]], [[[0, 0], [0, 2]], [[0, 0], [0.9, 0.5], [0, 1]]], [[[0, 0], [0, 2]], [[0.9, 0], [0.9, 2]], [[0, 0.7], [0.9, 1.3]]], [[[0.45, 0], [0.45, 2]], [[0, 0.7], [0.9, 1.3]]], [[[0.45, 0], [0.45, 2]]], [[[0.4, 0.1], [0, 0.5], [0.4, 0.9]], [[0.5, 1.1], [0.9, 1.5], [0.5, 1.9]]], [[[0.45, 0], [0.45, 2]], [[0.9, 0], [0.45, 0.5]], [[0, 2], [0.45, 1.5]]], [[[0.9, 0], [0, 0.5], [0.9, 1], [0, 1.5], [0.9, 2]]], [[[0.45, 0], [0.45, 2]], [[0, 0.5], [0.45, 1], [0.9, 0.5]]], [[[0.8, 0], [0, 0.7], [0.8, 1.3], [0, 2]]], [[[0.45, 0], [0.45, 2]], [[0, 0.7], [0.45, 0], [0.9, 0.7]]], [[[0, 0], [0, 2]], [[0, 0], [0.9, 0.5], [0, 1], [0.9, 1.5], [0, 2]]], [[[0, 0], [0, 2]], [[0.9, 0], [0.9, 2]], [[0, 0], [0.45, 0.6], [0.9, 0]]], [[[0, 0], [0, 2]], [[0.9, 0], [0.9, 2]], [[0, 0], [0.9, 0.8]], [[0.9, 0], [0, 0.8]]], [[[0, 0], [0, 2]], [[0, 0], [0.9, 0.7]]], [[[0.45, 0.1], [0, 1], [0.45, 1.9], [0.9, 1], [0.45, 0.1]]], [[[0, 0], [0, 2], [0.9, 0], [0.9, 2], [0, 0]]], [[[0.45, 0], [0, 0.6], [0.9, 1.3], [0.45, 2]], [[0.45, 0], [0.9, 0.6]]]];
  add('Nordic', 'runes', 'Elder futhark', 'All twenty-four runes of the elder futhark, each cut into its own stone.',
    A => { const { ctx } = A;
      RUNES.forEach((gl, k) => { const x = 6 + (k % 6) * 31.2, y = 8 + ((k / 6) | 0) * 47; ctx.lineWidth = A.lw(1.3); rr(ctx, x, y, 28, 42, 9); ctx.stroke();
        ctx.lineWidth = A.lw(2.0); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; gl.forEach(pl => { ctx.beginPath(); pl.forEach((p, i) => i ? ctx.lineTo(x + 7 + p[0] * 15, y + 7 + p[1] * 14) : ctx.moveTo(x + 7 + p[0] * 15, y + 7 + p[1] * 14)); ctx.stroke(); }); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter'; }); });

  add('Nordic', 'mjolnir', 'Mjolnir', 'A war hammer with banded handle and knotwork head, lightning cracking either side.',
    A => { const { ctx, rng } = A;
      ctx.lineWidth = A.lw(0.9); for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { ctx.beginPath(); let x = 100 + s * (50 + k * 6), y = 20 + k * 20; ctx.moveTo(x, y); for (let q = 0; q < 6; q++) { x += s * (4 + rng() * 6); y += 12 + rng() * 6; ctx.lineTo(x, y); x -= s * (6 + rng() * 4); ctx.lineTo(x, y); } ctx.stroke(); }
      ctx.save(); ctx.translate(100, 104); ctx.rotate(0.28); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8);
      rr(ctx, -50, -52, 100, 44, 5); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.9); rr(ctx, -45, -47, 90, 34, 3); ctx.stroke();
      ctx.beginPath(); for (let x = -38; x <= 38; x += 2) { const y = -30 + 6 * Math.sin(x * 0.4) * (x % 2 ? 1 : 1); x > -38 ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); ctx.beginPath(); for (let x = -38; x <= 38; x += 2) { const y = -30 - 6 * Math.sin(x * 0.4); x > -38 ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke();
      rr(ctx, -7, -8, 14, 100, 3); ctx.fillStyle = A.bg; ctx.fill(); ctx.lineWidth = A.lw(1.8); ctx.stroke(); ctx.lineWidth = A.lw(0.9); for (let y = -4; y < 50; y += 3.5) line(ctx, -7, y, 7, y + 3.5);
      circ(ctx, 0, 100, 6); ctx.lineWidth = A.lw(1.6); ctx.stroke(); circ(ctx, 0, 100, 2.4); ctx.stroke(); ctx.restore(); });

  add('Nordic', 'knot', 'Interlace ring', 'Two woven braids around a ring, over-under crossings drawn in banded line.',
    A => { const { ctx } = A, cx = 100, cy = 100;
      const curve = (R, Am, n, s, a0, a1) => () => { ctx.beginPath(); for (let t = a0; t <= a1; t += 0.02) { const r = R + s * Am * Math.sin(n * t), x = cx + Math.cos(t) * r, y = cy + Math.sin(t) * r; t === a0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } };
      ctx.lineWidth = A.lw(1.8); circ(ctx, cx, cy, 96); ctx.stroke(); circ(ctx, cx, cy, 90); ctx.lineWidth = A.lw(0.9); ctx.stroke();
      for (const [R, Am, n] of [[62, 20, 8], [27, 9, 5]]) { band(A, 6.4, curve(R, Am, n, 1, 0, TAU + 0.02)); band(A, 6.4, curve(R, Am, n, -1, 0, TAU + 0.02));
        for (let k = 1; k < 2 * n; k += 2) { const t = k * Math.PI / n; band(A, 6.4, curve(R, Am, n, 1, t - 0.16, t + 0.16)); } }
      ctx.lineWidth = A.lw(1.6); circ(ctx, cx, cy, 8); ctx.stroke(); });

  add('Nordic', 'stave', 'Stave church', 'A tiered wooden stave church with shingled roofs, dragon-head gables and spruces.',
    A => { const { ctx, rng } = A; ctx.fillStyle = A.bg;
      const tiers = [[132, 28, 176], [96, 26, 140], [64, 24, 108], [38, 22, 80]];
      tiers.forEach(([w, h, y], k) => { const x = 100 - w / 2; ctx.lineWidth = A.lw(1.6); rr(ctx, x, y - h, w, h, 0); ctx.fill(); ctx.stroke(); const ry = y - h; const ov = 10;
        poly(ctx, [[x - ov, ry + 2], [x + ov * 0.2, ry - 12], [100 - 3, ry - 24 - (3 - k) * 1.5], [100 + 3, ry - 24 - (3 - k) * 1.5], [x + w - ov * 0.2, ry - 12], [x + w + ov, ry + 2]]); ctx.fill(); ctx.stroke();
        ctx.lineWidth = A.lw(0.7); for (let r = 0; r < 3; r++) { const yy = ry - 3 - r * 6; for (let q = x - ov + 3 + r * 3; q < x + w + ov - 6 - r * 3; q += 6) { ctx.beginPath(); ctx.arc(q + 3, yy, 3, 0, Math.PI); ctx.stroke(); } }
        for (let q = x + 6; q < x + w - 4; q += 10) { ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.moveTo(q, y); ctx.lineTo(q, y - 8); ctx.arc(q + 2.2, y - 8, 2.2, Math.PI, 0); ctx.lineTo(q + 4.4, y); ctx.stroke(); } });
      ctx.lineWidth = A.lw(1.6); line(ctx, 100, 50, 100, 20); line(ctx, 94, 30, 106, 30); line(ctx, 96, 36, 104, 36);
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(100 + s * 66, 170); ctx.quadraticCurveTo(100 + s * 78, 158, 100 + s * 70, 148); ctx.stroke(); }
      ctx.lineWidth = A.lw(0.9); line(ctx, 4, 176, 196, 176);
      [[22, 176, 40], [166, 176, 46], [182, 176, 30], [8, 176, 28]].forEach(([x, y, h]) => { for (let k = 0; k < 4; k++) { const w = 6 + k * 3.4, yy = y - h + k * h / 4.4; ctx.lineWidth = A.lw(1.0); poly(ctx, [[x, yy], [x - w, yy + h / 3.4], [x + w, yy + h / 3.4]]); ctx.stroke(); } line(ctx, x, y - h / 4.4 + 4, x, y); });
      for (let k = 0; k < 14; k++) star(ctx, rng() * 200, 6 + rng() * 60, 1.3 + rng() * 1.5); });

  add('Nordic', 'aurora', 'Northern lights', 'Curtains of light drawn as vertical lines, colored by height, over a dark fjord ridge.',
    A => { const { ctx, rng } = A, ox = rng() * 30;
      for (let x = 2; x < 200; x += 2.3) { const base = 128 - 34 * A.fbm(x * 0.012 + ox, 3, 3), L = Math.max(0, 40 + 100 * (A.fbm(x * 0.01 + ox, 9, 4) - 0.25) * (0.5 + 0.5 * Math.sin(x * 0.035 + 1))); if (L < 6) continue; ctx.strokeStyle = A.mix(Math.min(1, L / 110)); ctx.lineWidth = A.lw(1.2); line(ctx, x, base, x + (rng() - 0.5) * 2, base - L); }
      ctx.strokeStyle = A.ink; ctx.fillStyle = A.bg; ctx.beginPath(); ctx.moveTo(-2, 205); for (let x = -2; x <= 202; x += 2) ctx.lineTo(x, 150 - 28 * A.fbm(x * 0.02 + ox * 2, 6, 4) + (x > 120 ? 0 : 0)); ctx.lineTo(202, 205); ctx.closePath(); ctx.fill(); ctx.lineWidth = A.lw(1.4); ctx.stroke();
      ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 8; k++) { const y = 168 + k * 4.4; ctx.beginPath(); for (let x = -2; x <= 202; x += 2) { const yy = y + Math.sin(x * 0.1 + k) * 0.9; x < 0 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy); } ctx.stroke(); }
      for (let k = 0; k < 16; k++) star(ctx, rng() * 200, rng() * 50, 1.2 + rng() * 1.6); },
    { multi: true, blend: true });

  add('Nordic', 'fjord', 'Fjord', 'Mountain walls closing toward a vanishing point, and their still reflection below.',
    A => { const { ctx, rng } = A, ox = rng() * 30, hz = 108;
      for (let l = 0; l < 6; l++) { const sp = 18 + l * 15, amp = 24 + l * 10; ctx.fillStyle = A.bg; ctx.beginPath(); ctx.moveTo(-2, hz);
        for (let x = -2; x <= 202; x += 2) { const d = Math.abs(x - 100), open = Math.min(1, Math.max(0, (d - sp) / 26)); ctx.lineTo(x, hz - open * amp * (0.45 + A.fbm(x * 0.03 + ox + l * 5, l, 3)) - open * l * 2); } ctx.lineTo(202, hz); ctx.closePath(); ctx.fill(); ctx.lineWidth = A.lw(l === 5 ? 1.8 : 1.1); ctx.stroke(); }
      ctx.lineWidth = A.lw(1.1); line(ctx, 0, hz, 200, hz);
      for (let k = 0; k < 26; k++) { const y = hz + 4 + k * 3.6, hw = 40 + k * 4; ctx.lineWidth = A.lw(k % 3 ? 0.8 : 1.2); ctx.beginPath(); let pen = false; for (let x = 100 - hw * 1.8; x <= 100 + hw * 1.8; x += 2) { const n = A.fbm(x * 0.08 + ox, k * 0.7, 2); if (n > 0.38 && Math.abs(x - 100) < hw * 1.7 + 30) { pen ? ctx.lineTo(x, y) : ctx.moveTo(x, y); pen = true; } else pen = false; } ctx.stroke(); } });

  add('Nordic', 'vegvisir', 'Vegvisir', 'An eight-armed wayfinder staff, each arm ending in a different mark, inside rune rings.',
    A => { const { ctx } = A, cx = 100, cy = 100;
      ctx.lineWidth = A.lw(1.8); circ(ctx, cx, cy, 94); ctx.stroke(); ctx.lineWidth = A.lw(0.9); circ(ctx, cx, cy, 88); ctx.stroke(); circ(ctx, cx, cy, 70); ctx.stroke();
      ctx.lineWidth = A.lw(1.2); for (let k = 0; k < 8; k++) { const a = k * TAU / 8 + TAU / 16, x = cx + Math.cos(a) * 79, y = cy + Math.sin(a) * 79; ctx.save(); ctx.translate(x, y); ctx.rotate(a + Math.PI / 2); ctx.lineWidth = A.lw(1.8); line(ctx, 0, -4, 0, 4); line(ctx, -3, k % 2 ? -3 : 3, 3, k % 2 ? 3 : -3); ctx.restore(); }
      ctx.fillStyle = A.bg; circ(ctx, cx, cy, 12); ctx.fill(); ctx.lineWidth = A.lw(1.8); ctx.stroke(); circ(ctx, cx, cy, 5); ctx.stroke();
      for (let k = 0; k < 8; k++) { const a = k * TAU / 8; ctx.save(); ctx.translate(cx, cy); ctx.rotate(a); ctx.lineWidth = A.lw(2.0); line(ctx, 12, 0, 60, 0);
        ctx.lineWidth = A.lw(1.6); const m = k % 4; if (m === 0) { line(ctx, 60, 0, 60, 0); line(ctx, 52, -8, 60, 0); line(ctx, 52, 8, 60, 0); line(ctx, 52, -8, 52, 8); circ(ctx, 62, 0, 0.0); }
        else if (m === 1) { line(ctx, 50, -9, 50, 9); line(ctx, 58, -9, 58, 9); line(ctx, 50, 0, 62, 0); }
        else if (m === 2) { ctx.beginPath(); ctx.arc(54, 0, 6, Math.PI, TAU * 1.0 + 0.0, false); ctx.stroke(); ctx.beginPath(); ctx.arc(54, 0, 6, 0, Math.PI); ctx.stroke(); line(ctx, 60, 0, 66, 0); }
        else { line(ctx, 44, 0, 62, 0); line(ctx, 62, 0, 54, -7); line(ctx, 62, 0, 54, 7); line(ctx, 50, -7, 44, 0); line(ctx, 50, 7, 44, 0); }
        ctx.restore(); } });

  add('Nordic', 'shields', 'Shield wall', 'A wall of overlapping round shields: planked, quartered, bossed and rimmed.',
    A => { const { ctx } = A, R = 21;
      for (let r = 0; r < 7; r++) for (let c = 0; c < 6; c++) { const x = 16 + c * 33.6 + (r & 1 ? 16.8 : 0), y = 14 + r * 28, k = (r * 6 + c); if (x > 196) continue;
        ctx.fillStyle = A.bg; circ(ctx, x, y, R); ctx.fill(); ctx.lineWidth = A.lw(1.5); ctx.stroke(); ctx.lineWidth = A.lw(0.8); circ(ctx, x, y, R - 3); ctx.stroke();
        ctx.save(); circ(ctx, x, y, R - 3.5); ctx.clip(); ctx.lineWidth = A.lw(0.8);
        if (k % 3 === 0) { for (let q = -R; q <= R; q += 5) line(ctx, x + q, y - R, x + q, y + R); } else if (k % 3 === 1) { ctx.fillStyle = A.ink; ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, R, 0, Math.PI / 2); ctx.moveTo(x, y); ctx.arc(x, y, R, Math.PI, Math.PI * 1.5); ctx.fill(); } else { for (let q = 0; q < 8; q++) { const a = q * TAU / 8; line(ctx, x + Math.cos(a) * 6, y + Math.sin(a) * 6, x + Math.cos(a) * R, y + Math.sin(a) * R); } }
        ctx.restore(); ctx.fillStyle = A.bg; circ(ctx, x, y, 6); ctx.fill(); ctx.lineWidth = A.lw(1.3); ctx.stroke(); circ(ctx, x, y, 2.2); ctx.stroke(); } });
})();
/* Set 7: Sea Life, Woodland. */
(function () {
  const P = PBArt, D = P.designs, { TAU } = P, W = 200;
  const add = (group, id, name, note, draw, meta) => D.push(Object.assign({ group, id, name, note, draw }, meta || {}));
  const circ = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); };
  const poly = (c, pts) => { c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); };
  const line = (c, x1, y1, x2, y2) => { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
  const star = (c, x, y, s) => { c.beginPath(); c.moveTo(x - s, y); c.lineTo(x + s, y); c.moveTo(x, y - s); c.lineTo(x, y + s); c.stroke(); };
  const waves = (A, y0, n, gap) => { const { ctx } = A; for (let k = 0; k < n; k++) { ctx.lineWidth = A.lw(k % 2 ? 0.8 : 1.2); ctx.beginPath(); for (let x = -2; x <= 202; x += 2) { const y = y0 + k * gap + 1.8 * Math.sin(x * 0.07 + k * 1.3); x < 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.stroke(); } };
  const bubbles = (A, n, x0, x1, y0, y1) => { const { ctx, rng } = A; ctx.lineWidth = A.lw(0.9); for (let k = 0; k < n; k++) { const r = 1.6 + rng() * 3.4; circ(ctx, x0 + rng() * (x1 - x0), y0 + rng() * (y1 - y0), r); ctx.stroke(); } };
  const tube = (A, w, path) => { const { ctx } = A; ctx.lineCap = 'round'; ctx.lineWidth = A.lw(w); ctx.strokeStyle = A.ink; path(); ctx.stroke(); ctx.lineWidth = Math.max(A.lw(0.8), A.lw(w) - 2.8); ctx.strokeStyle = A.bg; path(); ctx.stroke(); ctx.strokeStyle = A.ink; ctx.lineCap = 'butt'; };
  const union = (A, circles, w) => { const { ctx } = A; ctx.fillStyle = A.ink; circles.forEach(([x, y, r]) => { circ(ctx, x, y, r + w / 2); ctx.fill(); }); ctx.fillStyle = A.bg; circles.forEach(([x, y, r]) => { circ(ctx, x, y, Math.max(0.1, r - w / 2)); ctx.fill(); }); A.lw(w); };

  /* ================= SEA LIFE ================= */
  add('Sea Life', 'whale', 'Whale', 'A humpback surfacing with belly grooves, a flipper, a tail fluke and a spout.',
    A => { const { ctx } = A;
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8); ctx.beginPath(); ctx.moveTo(14, 110); ctx.bezierCurveTo(26, 62, 100, 50, 148, 92); ctx.bezierCurveTo(158, 100, 164, 98, 170, 94); ctx.bezierCurveTo(172, 80, 182, 68, 192, 62); ctx.bezierCurveTo(190, 78, 184, 90, 182, 98); ctx.bezierCurveTo(190, 106, 194, 116, 196, 128); ctx.bezierCurveTo(184, 120, 174, 114, 164, 112); ctx.bezierCurveTo(130, 148, 50, 152, 14, 110); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.lineWidth = A.lw(1.2); ctx.beginPath(); ctx.moveTo(16, 112); ctx.bezierCurveTo(40, 124, 70, 120, 90, 114); ctx.stroke();
      ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 9; k++) { ctx.beginPath(); ctx.moveTo(30 + k * 4, 119 + k * 1.2); ctx.bezierCurveTo(70 + k * 4, 134 + k * 1.2, 110 + k * 3, 130, 140 + k * 2.5, 112 + k * 1.2); ctx.stroke(); }
      circ(ctx, 44, 102, 3.2); ctx.lineWidth = A.lw(1.4); ctx.stroke(); ctx.beginPath(); ctx.moveTo(78, 118); ctx.bezierCurveTo(84, 138, 104, 148, 118, 142); ctx.bezierCurveTo(108, 134, 98, 124, 96, 116); ctx.stroke();
      ctx.lineWidth = A.lw(1.1); for (let k = 0; k < 7; k++) { const x = 58 + k * 12; circ(ctx, x, 70 - Math.sin(k) * 2 + k * 2.4, 1.6); ctx.stroke(); }
      ctx.lineWidth = A.lw(1.0); for (const s of [-1, 1]) for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.moveTo(34, 62); ctx.quadraticCurveTo(34 + s * (10 + k * 5), 40 - k * 3, 34 + s * (14 + k * 8), 52 + k * 2); ctx.stroke(); } line(ctx, 34, 62, 34, 36);
      waves(A, 150, 6, 8); bubbles(A, 8, 20, 180, 130, 148); });

  add('Sea Life', 'jelly', 'Jellyfish', 'Three jellyfish drifting: domed bells, scalloped skirts and long wavy tentacles.',
    A => { const { ctx, rng } = A;
      const jf = (x, y, r, n) => { ctx.fillStyle = A.bg;
        for (let k = 0; k < n; k++) { const tx = x - r * 0.8 + k * (r * 1.6 / (n - 1)), L = 40 + rng() * 60, ph = rng() * 6; ctx.lineWidth = A.lw(k % 2 ? 0.8 : 1.1); ctx.beginPath(); for (let t = 0; t <= L; t += 2) { const xx = tx + Math.sin(t * 0.18 + ph) * (2 + t * 0.05); t ? ctx.lineTo(xx, y + 4 + t) : ctx.moveTo(xx, y + 4); } ctx.stroke(); }
        ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.8, 0, Math.PI, 0); const m = 7; for (let k = 0; k < m; k++) ctx.arc(x + r - (k + 0.5) * (2 * r / m), y, r / m, 0, Math.PI); ctx.closePath(); ctx.fill(); ctx.lineWidth = A.lw(1.6); ctx.stroke();
        ctx.lineWidth = A.lw(0.8); for (let k = 1; k < 4; k++) { ctx.beginPath(); ctx.ellipse(x, y, r * (1 - k * 0.22), r * 0.8 * (1 - k * 0.1), 0, Math.PI, 0); ctx.stroke(); } for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.moveTo(x + k * r / 6, y - r * 0.2); ctx.quadraticCurveTo(x + k * r / 4, y - r * 0.55, x + k * r / 3, y - r * 0.78 + Math.abs(k) * 4); ctx.stroke(); } };
      jf(150, 130, 20, 5); jf(44, 108, 26, 6); jf(100, 54, 38, 9); bubbles(A, 14, 6, 194, 6, 194); });

  add('Sea Life', 'octopus', 'Octopus', 'A dome-headed octopus with eight curling arms, suckers marching down each one.',
    A => { const { ctx } = A, cx = 100;
      for (let k = 0; k < 8; k++) { const side = k < 4 ? -1 : 1, i = k % 4, x0 = cx + side * (12 + i * 8), y0 = 112; let x = x0, y = y0, h = Math.PI / 2 - side * (0.25 + i * 0.32), pts = [];
        const steps = 44 + (i === 1 || i === 2 ? 4 : 0) - (i === 0 ? 6 : 0);
        for (let s = 0; s < steps; s++) { const t = s / (steps - 1); h += -side * (0.004 + 0.13 * Math.pow(t, 2.3)); x += Math.cos(h) * 2.8; y += Math.sin(h) * 2.8; pts.push([x, y, t]); }
        ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = A.ink; ctx.lineWidth = A.lw(5.2); ctx.beginPath(); pts.forEach((p, q) => q ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke(); ctx.strokeStyle = A.bg; ctx.lineWidth = A.lw(5.2) - 2.6; ctx.stroke(); ctx.strokeStyle = A.ink; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
        ctx.fillStyle = A.ink; pts.forEach((p, q) => { if (q % 4 === 2 && q < steps - 6) { A.lw(1.2); circ(ctx, p[0], p[1], 0.62); ctx.fill(); } }); }
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8); ctx.beginPath(); ctx.moveTo(60, 118); ctx.bezierCurveTo(48, 70, 60, 22, 100, 20); ctx.bezierCurveTo(140, 22, 152, 70, 140, 118); ctx.bezierCurveTo(124, 126, 76, 126, 60, 118); ctx.closePath(); ctx.fill(); ctx.stroke();
      for (const s of [-1, 1]) { circ(ctx, cx + s * 20, 84, 11); ctx.stroke(); ctx.lineWidth = A.lw(0.9); circ(ctx, cx + s * 20, 84, 6.5); ctx.stroke(); ctx.fillStyle = A.ink; circ(ctx, cx + s * 20, 84, 2.6); ctx.fill(); ctx.lineWidth = A.lw(1.8); }
      ctx.lineWidth = A.lw(0.9); for (let k = 0; k < 14; k++) { circ(ctx, 78 + (k % 5) * 11, 36 + ((k / 5) | 0) * 10, 2.2); ctx.stroke(); } });

  add('Sea Life', 'seahorse', 'Seahorse', 'A seahorse with a ringed belly, curled tail, dorsal fin and crowned head.',
    A => { const { ctx } = A, sp = [];
      let x = 56, y = 30, h = 0.12; for (let s = 0; s < 230; s++) { const t = s / 229; let kap = 0; if (t < 0.1) kap = 0; else if (t < 0.25) kap = 0.04; else if (t < 0.4) kap = -0.025; else if (t < 0.6) kap = 0.03; else kap = 0.02 + (t - 0.6) * 0.25; h += kap; x += Math.cos(h); y += Math.sin(h); sp.push([x, y, h]); }
      const rad = t => t < 0.1 ? 3.4 : t < 0.2 ? 3.4 + (t - 0.1) / 0.1 * 4 : t < 0.45 ? 7.4 + 10 * Math.sin((t - 0.2) / 0.25 * Math.PI / 2) : t < 0.6 ? 17.4 - (t - 0.45) / 0.15 * 7.4 : 10 * (1 - (t - 0.6) / 0.4) + 1.5;
      const side = k => sp.map((p, i) => { const r = rad(i / 229); return [p[0] - Math.sin(p[2]) * r * k, p[1] + Math.cos(p[2]) * r * k]; });
      const L = side(1), R = side(-1); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8); ctx.beginPath(); L.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); R.slice().reverse().forEach(p => ctx.lineTo(p[0], p[1])); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.lineWidth = A.lw(0.9); for (let i = 40; i < 214; i += 6) { ctx.beginPath(); ctx.moveTo(L[i][0], L[i][1]); ctx.lineTo(R[i][0], R[i][1]); ctx.stroke(); }
      const hd = sp[34]; ctx.lineWidth = A.lw(1.6); circ(ctx, hd[0] - 1, hd[1] - 4, 2.4); ctx.stroke();
      ctx.lineWidth = A.lw(1.3); for (let k = 0; k < 5; k++) { const p = R[26 + k * 3]; line(ctx, p[0], p[1], p[0] + 1 + k * 0.5, p[1] - 6 - (k % 2) * 3); }
      ctx.lineWidth = A.lw(0.9); for (let i = 104; i < 140; i += 4) { const p = R[i]; ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.quadraticCurveTo(p[0] + 9, p[1] - 2, p[0] + 12, p[1] + 6); ctx.stroke(); }
      bubbles(A, 10, 120, 190, 10, 190); bubbles(A, 5, 6, 40, 100, 190); });

  add('Sea Life', 'coral', 'Coral garden', 'Branching coral, a sea fan, a brain coral and an anemone growing from the reef.',
    A => { const { ctx, rng } = A;
      function br(x, y, a, len, d, w) { const ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len; tube(A, w, () => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); }); if (d >= 3) return; for (let k = 0; k < 2; k++) br(ex, ey, a + (k ? 0.55 : -0.55) + (rng() - 0.5) * 0.3, len * 0.74, d + 1, w * 0.74); }
      br(60, 190, -Math.PI / 2 - 0.15, 36, 0, 8.4); br(140, 190, -Math.PI / 2 + 0.2, 32, 0, 8.4);
      ctx.lineWidth = A.lw(0.9); const fx = 100, fy = 190; ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, fy - 20); ctx.stroke();
      for (let k = 0; k < 13; k++) { const a = -Math.PI / 2 + (k - 6) * 0.19; line(ctx, fx, fy - 20, fx + Math.cos(a) * 70, fy - 20 + Math.sin(a) * 70); } for (let r = 20; r < 70; r += 9) { ctx.beginPath(); ctx.arc(fx, fy - 20, r, -Math.PI / 2 - 1.2, -Math.PI / 2 + 1.2); ctx.stroke(); }
      ctx.fillStyle = A.bg; ctx.beginPath(); ctx.arc(32, 186, 24, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.lineWidth = A.lw(1.6); ctx.stroke(); ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 6; k++) { ctx.beginPath(); ctx.arc(32, 186, 20 - k * 3.2, Math.PI + 0.3, -0.3); ctx.stroke(); }
      for (let k = 0; k < 14; k++) { const a = -Math.PI + 0.2 + k * 0.2; ctx.lineWidth = A.lw(1.0); ctx.beginPath(); ctx.moveTo(168, 190); ctx.quadraticCurveTo(168 + Math.cos(a) * 14, 190 + Math.sin(a) * 30, 168 + Math.cos(a) * 28, 190 + Math.sin(a) * 40 - 10); ctx.stroke(); }
      line(ctx, 0, 190, 200, 190); bubbles(A, 12, 10, 190, 10, 100); });

  add('Sea Life', 'nautilus', 'Nautilus', 'A chambered nautilus: logarithmic shell, curved septa, and an open aperture.',
    A => { const { ctx } = A, cx = 112, cy = 112, a = 9, b = 0.2, pt = t => [cx + a * Math.exp(b * t) * Math.cos(t), cy + a * Math.exp(b * t) * Math.sin(t)];
      const t1 = 4.6 * Math.PI / 1, t0 = 1.2; ctx.lineWidth = A.lw(1.8); ctx.beginPath(); for (let t = t0; t <= 11.2; t += 0.04) { const p = pt(t); t === t0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1]); } ctx.stroke();
      ctx.lineWidth = A.lw(0.9); for (let t = 4.2; t <= 11.2; t += 0.36) { const o = pt(t), i = pt(t - TAU); ctx.beginPath(); ctx.moveTo(o[0], o[1]); ctx.quadraticCurveTo((o[0] + i[0]) / 2 + (i[1] - o[1]) * 0.18, (o[1] + i[1]) / 2 - (i[0] - o[0]) * 0.18, i[0], i[1]); ctx.stroke(); }
      for (let t = 6; t < 11.2; t += 0.08) { if (Math.floor(t * 12) % 3) continue; const o = pt(t), i = pt(t - 0.5); ctx.lineWidth = A.lw(1.0); line(ctx, o[0], o[1], o[0] + (i[0] - o[0]) * 0.28, o[1] + (i[1] - o[1]) * 0.28); }
      const e = pt(11.2), f = pt(11.2 - 0.5); ctx.lineWidth = A.lw(1.8); circ(ctx, e[0] - 4, e[1] - 4, 0.01); ctx.stroke(); bubbles(A, 9, 10, 60, 20, 180); bubbles(A, 6, 150, 195, 10, 60); });

  add('Sea Life', 'school', 'School of fish', 'Forty fish circling in a slow whirl, small ones behind, large ones on top.',
    A => { const { ctx, rng } = A, fish = [];
      for (let k = 0; k < 44; k++) { const a = rng() * TAU, r = 14 + rng() * 80, L = 11 + (r / 94) * 16 + rng() * 4; fish.push([100 + Math.cos(a) * r, 100 + Math.sin(a) * r, a + Math.PI / 2 + 0.25 + (rng() - 0.5) * 0.3, L]); }
      fish.sort((p, q) => p[3] - q[3]);
      fish.forEach(([x, y, h, L]) => { ctx.save(); ctx.translate(x, y); ctx.rotate(h); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.2); ctx.beginPath(); ctx.moveTo(L / 2, 0); ctx.bezierCurveTo(L * 0.3, -L * 0.3, -L * 0.2, -L * 0.28, -L * 0.34, -L * 0.04); ctx.lineTo(-L * 0.62, -L * 0.22); ctx.lineTo(-L * 0.55, 0); ctx.lineTo(-L * 0.62, L * 0.22); ctx.lineTo(-L * 0.34, L * 0.04); ctx.bezierCurveTo(-L * 0.2, L * 0.28, L * 0.3, L * 0.3, L / 2, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.8); line(ctx, L * 0.2, -L * 0.2, L * 0.1, L * 0.2); circ(ctx, L * 0.3, -L * 0.04, L * 0.04 + 0.4); ctx.stroke(); ctx.restore(); }); });

  add('Sea Life', 'turtle', 'Sea turtle', 'A sea turtle from above: hexagonal scutes, four flippers, ripples all around.',
    A => { const { ctx } = A, cx = 100, cy = 104;
      ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.ellipse(cx, cy, 96 - k * 0.0 + k * 0, 90, 0, 0, 0); } for (let k = 0; k < 3; k++) { circ(ctx, cx, cy, 96 - k * 3.4); ctx.stroke(); }
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6);
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(cx + s * 30, cy - 34); ctx.bezierCurveTo(cx + s * 70, cy - 70, cx + s * 88, cy - 54, cx + s * 80, cy - 40); ctx.bezierCurveTo(cx + s * 66, cy - 32, cx + s * 50, cy - 20, cx + s * 40, cy - 8); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(cx + s * 26, cy + 36); ctx.bezierCurveTo(cx + s * 44, cy + 56, cx + s * 52, cy + 66, cx + s * 44, cy + 70); ctx.bezierCurveTo(cx + s * 32, cy + 64, cx + s * 22, cy + 56, cx + s * 14, cy + 46); ctx.closePath(); ctx.fill(); ctx.stroke(); }
      ctx.beginPath(); ctx.moveTo(cx - 6, cy + 54); ctx.lineTo(cx, cy + 74); ctx.lineTo(cx + 6, cy + 54); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(cx, cy - 56, 13, 16, 0, 0, TAU); ctx.fill(); ctx.stroke(); circ(ctx, cx - 6, cy - 60, 1.8); ctx.stroke(); circ(ctx, cx + 6, cy - 60, 1.8); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(cx, cy, 46, 56, 0, 0, TAU); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.ellipse(cx, cy, 40, 50, 0, 0, TAU); ctx.stroke();
      ctx.save(); ctx.beginPath(); ctx.ellipse(cx, cy, 39, 49, 0, 0, TAU); ctx.clip(); const hr = 13; for (let r = -4; r <= 4; r++) for (let c = -3; c <= 3; c++) { const x = cx + c * hr * 1.5, y = cy + r * hr * 1.732 / 1 * 0.5 * 2 / 2 + (c & 1 ? hr * 0.866 : 0) - 0; ctx.beginPath(); for (let q = 0; q < 6; q++) { const a = q * Math.PI / 3, px = x + Math.cos(a) * hr * 0.9, py = y + Math.sin(a) * hr * 0.9; q ? ctx.lineTo(px, py) : ctx.moveTo(px, py); } ctx.closePath(); ctx.stroke(); } ctx.restore(); });

  add('Sea Life', 'shark', 'Shark', 'A shark in profile: dorsal fin, gill slits, a toothed jaw and a lunate tail.',
    A => { const { ctx } = A; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8);
      ctx.beginPath(); ctx.moveTo(8, 100); ctx.bezierCurveTo(40, 76, 90, 70, 130, 82); ctx.bezierCurveTo(150, 88, 160, 92, 168, 92); ctx.lineTo(194, 58); ctx.bezierCurveTo(190, 84, 186, 98, 184, 104); ctx.lineTo(196, 144); ctx.bezierCurveTo(180, 126, 172, 112, 166, 108); ctx.bezierCurveTo(140, 116, 100, 130, 60, 128); ctx.bezierCurveTo(34, 126, 14, 112, 8, 100); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(78, 74); ctx.bezierCurveTo(86, 50, 100, 36, 112, 32); ctx.bezierCurveTo(112, 50, 120, 66, 128, 80); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(80, 124); ctx.bezierCurveTo(70, 146, 56, 160, 44, 164); ctx.bezierCurveTo(60, 150, 82, 132, 96, 124); ctx.stroke();
      ctx.lineWidth = A.lw(1.1); ctx.beginPath(); ctx.moveTo(14, 106); ctx.bezierCurveTo(30, 112, 52, 114, 66, 110); ctx.stroke(); ctx.beginPath(); ctx.moveTo(16, 104); for (let k = 0; k < 9; k++) { ctx.lineTo(18 + k * 5.4 + 2.7, 109 + (k % 2 ? 0 : -0.2) + 3.6); ctx.lineTo(18 + k * 5.4 + 5.4, 106); } ctx.stroke();
      circ(ctx, 34, 94, 3); ctx.stroke(); for (let k = 0; k < 4; k++) { ctx.lineWidth = A.lw(1.0); ctx.beginPath(); ctx.moveTo(78 + k * 5, 88 + k * 0.6); ctx.quadraticCurveTo(76 + k * 5, 100, 80 + k * 5, 112); ctx.stroke(); }
      waves(A, 150, 6, 8); });

  add('Sea Life', 'starfish', 'Starfish', 'A large starfish with beaded arms and rim, two small ones, and ripples in the sand.',
    A => { const { ctx } = A;
      const sf = (cx, cy, R, rot, dots) => { const pts = []; for (let k = 0; k < 10; k++) { const a = rot + k * Math.PI / 5 - Math.PI / 2, r = k % 2 ? R * 0.36 : R; pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]); }
        ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6); ctx.beginPath(); pts.forEach((p, i) => { const q = pts[(i + 1) % 10], m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2]; i ? ctx.quadraticCurveTo(p[0], p[1], m[0], m[1]) : ctx.moveTo(m[0], m[1]); }); const p0 = pts[0], q0 = pts[1]; ctx.quadraticCurveTo(p0[0], p0[1], (p0[0] + q0[0]) / 2, (p0[1] + q0[1]) / 2); ctx.closePath(); ctx.fill(); ctx.stroke();
        if (dots) for (let k = 0; k < 5; k++) { const a = rot + k * TAU / 5 - Math.PI / 2; ctx.lineWidth = A.lw(0.8); line(ctx, cx + Math.cos(a) * R * 0.2, cy + Math.sin(a) * R * 0.2, cx + Math.cos(a) * R * 0.86, cy + Math.sin(a) * R * 0.86); for (let q = 0; q < 8; q++) { const t = 0.18 + q * 0.1, r = R * t; circ(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r, 2.2 - q * 0.17); ctx.stroke(); for (const s of [-1, 1]) { const o = (R * 0.08) * (1 - t * 0.6); circ(ctx, cx + Math.cos(a) * r + Math.cos(a + Math.PI / 2) * s * o * 2.4, cy + Math.sin(a) * r + Math.sin(a + Math.PI / 2) * s * o * 2.4, 1.0); ctx.stroke(); } } circ(ctx, cx, cy, R * 0.1); ctx.stroke(); } };
      ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 14; k++) { ctx.beginPath(); for (let x = -2; x <= 202; x += 2) { const y = 10 + k * 14 + 2.5 * Math.sin(x * 0.05 + k * 2); x < 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.stroke(); }
      sf(160, 44, 24, 0.4, false); sf(38, 164, 26, -0.3, false); sf(98, 104, 76, 0.1, true); });

  /* ================= WOODLAND ================= */
  function pine(A, x, y, h, w) { const { ctx } = A; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.1); line(ctx, x, y, x, y - 3); for (let k = 0; k < 5; k++) { const yy = y - 2 - k * h / 5.6, ww = w * (1 - k * 0.17); poly(ctx, [[x, yy - h / 3.6], [x - ww, yy], [x + ww, yy]]); ctx.fill(); ctx.stroke(); } }
  add('Woodland', 'pines', 'Pine forest', 'Four rows of spruce stepping toward you over rolling ground, a moon behind.',
    A => { const { ctx, rng } = A; ctx.lineWidth = A.lw(1.4); circ(ctx, 140, 44, 20); ctx.stroke(); ctx.lineWidth = A.lw(0.8); circ(ctx, 140, 44, 25); ctx.stroke();
      for (let r = 0; r < 4; r++) { const base = 80 + r * 36, h = 28 + r * 17, w = 7 + r * 4, step = 22 + r * 8; ctx.fillStyle = A.bg; ctx.beginPath(); ctx.moveTo(-2, 205); for (let x = -2; x <= 202; x += 4) ctx.lineTo(x, base + 4 - 5 * A.fbm(x * 0.02 + r * 9, r, 3)); ctx.lineTo(202, 205); ctx.closePath(); ctx.fill(); ctx.lineWidth = A.lw(1.1); ctx.stroke();
        for (let x = 8 + rng() * 6; x < 205; x += step * (0.8 + rng() * 0.5)) pine(A, x, base + 2, h * (0.8 + rng() * 0.4), w); }
      for (let k = 0; k < 14; k++) star(ctx, rng() * 200, rng() * 40, 1.2 + rng() * 1.4); });

  add('Woodland', 'oak', 'Old oak', 'A broad oak with bark ridges, forked limbs and a scalloped crown, roots in grass.',
    A => { const { ctx, rng } = A;
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8); ctx.beginPath(); ctx.moveTo(78, 184); ctx.bezierCurveTo(86, 170, 90, 150, 88, 120); ctx.lineTo(84, 100); ctx.lineTo(116, 100); ctx.bezierCurveTo(110, 130, 112, 160, 122, 184); ctx.bezierCurveTo(112, 180, 106, 180, 100, 184); ctx.bezierCurveTo(94, 180, 86, 182, 78, 184); ctx.stroke();
      ctx.lineWidth = A.lw(0.9); for (let k = 0; k < 7; k++) { ctx.beginPath(); ctx.moveTo(90 + k * 4, 178); ctx.bezierCurveTo(92 + k * 3, 150, 94 + k * 3, 130, 90 + k * 4, 102); ctx.stroke(); }
      const limbs = [[90, 108, -2.2, 40], [110, 108, -0.9, 40], [100, 100, -1.57, 38]]; limbs.forEach(([x, y, a, L]) => { tube(A, 7, () => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * L, y + Math.sin(a) * L); }); });
      const cl = []; [[60, 66, 30], [140, 66, 30], [100, 38, 34], [34, 92, 22], [166, 92, 22], [100, 74, 36], [70, 96, 18], [130, 96, 18]].forEach(([x, y, R]) => { for (let k = 0; k < 9; k++) { const a = rng() * TAU, d = rng() * R * 0.8; cl.push([x + Math.cos(a) * d, y + Math.sin(a) * d * 0.8, 9 + rng() * 9]); } });
      union(A, cl, 1.6); ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 30; k++) { const c = cl[(rng() * cl.length) | 0]; ctx.beginPath(); ctx.arc(c[0], c[1], c[2] * 0.5, 0.2, 1.4); ctx.stroke(); }
      ctx.lineWidth = A.lw(1.1); for (let k = 0; k < 40; k++) { const x = rng() * 200; line(ctx, x, 184, x - 1 + rng() * 2, 178 - rng() * 6); } line(ctx, 0, 184, 200, 184); });

  add('Woodland', 'shrooms', 'Mushrooms', 'A cluster of mushrooms: spotted caps, gilled undersides, ringed stems and grass.',
    A => { const { ctx, rng } = A;
      const ms = [[56, 160, 42, 70], [112, 170, 30, 52], [152, 164, 36, 60], [28, 178, 18, 30], [92, 188, 14, 22]];
      ms.sort((a, b) => a[1] - b[1]); ms.forEach(([x, y, w, h]) => { const cy = y - h; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6);
        ctx.beginPath(); ctx.moveTo(x - w * 0.14, y); ctx.bezierCurveTo(x - w * 0.12, y - h * 0.5, x - w * 0.1, cy + 4, x - w * 0.12, cy); ctx.lineTo(x + w * 0.12, cy); ctx.bezierCurveTo(x + w * 0.1, cy + 4, x + w * 0.12, y - h * 0.5, x + w * 0.14, y); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.lineWidth = A.lw(0.8); ctx.beginPath(); ctx.ellipse(x, cy + h * 0.3, w * 0.15, h * 0.05, 0, 0, Math.PI); ctx.stroke();
        ctx.beginPath(); ctx.ellipse(x, cy, w * 0.5, w * 0.12, 0, 0, TAU); ctx.fill(); ctx.lineWidth = A.lw(1.4); ctx.stroke(); ctx.lineWidth = A.lw(0.7); for (let k = -6; k <= 6; k++) line(ctx, x + k * w * 0.07, cy + Math.sqrt(Math.max(0, 1 - (k / 7) ** 2)) * w * 0.1, x + k * w * 0.05, cy + 1);
        ctx.beginPath(); ctx.moveTo(x - w * 0.5, cy); ctx.bezierCurveTo(x - w * 0.5, cy - w * 0.55, x + w * 0.5, cy - w * 0.55, x + w * 0.5, cy); ctx.bezierCurveTo(x + w * 0.2, cy - w * 0.1, x - w * 0.2, cy - w * 0.1, x - w * 0.5, cy); ctx.closePath(); ctx.fill(); ctx.lineWidth = A.lw(1.6); ctx.stroke();
        for (let k = 0; k < 5; k++) { const sx = x + (rng() - 0.5) * w * 0.7, sy = cy - w * (0.14 + rng() * 0.2); circ(ctx, sx, sy, w * (0.04 + rng() * 0.04)); ctx.lineWidth = A.lw(1.0); ctx.stroke(); } });
      ctx.lineWidth = A.lw(0.9); for (let k = 0; k < 40; k++) { const x = rng() * 200; ctx.beginPath(); ctx.moveTo(x, 196); ctx.quadraticCurveTo(x + (rng() - 0.5) * 8, 186, x + (rng() - 0.5) * 12, 176 - rng() * 12); ctx.stroke(); } });

  add('Woodland', 'fern', 'Fern fronds', 'Three arching fern fronds, paired pinnae shrinking to a curled fiddlehead tip.',
    A => { const { ctx } = A;
      const frond = (x0, y0, a0, len, curl) => { let x = x0, y = y0, a = a0; const pts = []; for (let s = 0; s <= 90; s++) { a += curl * (0.004 + 0.06 * Math.pow(s / 90, 3)); x += Math.cos(a) * len / 90; y += Math.sin(a) * len / 90; pts.push([x, y, a]); }
        ctx.lineWidth = A.lw(1.6); ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke();
        for (let s = 4; s < 88; s += 3) { const t = s / 90, L = len * 0.3 * Math.sin(Math.PI * Math.pow(t, 0.6)) * (1 - t * 0.2) + 1.5, p = pts[s]; for (const sd of [-1, 1]) { const b = p[2] + sd * (1.25 - t * 0.35); ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(p[0] + Math.cos(b) * L, p[1] + Math.sin(b) * L); ctx.stroke(); const m = [p[0] + Math.cos(b) * L * 0.5, p[1] + Math.sin(b) * L * 0.5]; ctx.lineWidth = A.lw(0.7); for (const d of [-1, 1]) line(ctx, m[0], m[1], m[0] + Math.cos(b + d * 0.8) * L * 0.2, m[1] + Math.sin(b + d * 0.8) * L * 0.2); } } };
      frond(100, 198, -Math.PI / 2 - 0.15, 170, 1.0); frond(100, 198, -Math.PI / 2 - 1.0, 120, -1.1); frond(100, 198, -Math.PI / 2 + 0.85, 130, 1.2); });

  add('Woodland', 'owl', 'Owl', 'A front-facing owl on a branch: ear tufts, ringed eyes and rows of scalloped feathers.',
    A => { const { ctx } = A, cx = 100; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8);
      ctx.beginPath(); ctx.moveTo(56, 92); ctx.bezierCurveTo(50, 40, 70, 26, 100, 28); ctx.bezierCurveTo(130, 26, 150, 40, 144, 92); ctx.bezierCurveTo(158, 130, 150, 170, 128, 174); ctx.lineTo(72, 174); ctx.bezierCurveTo(50, 170, 42, 130, 56, 92); ctx.closePath(); ctx.fill(); ctx.stroke();
      for (const s of [-1, 1]) { poly(ctx, [[cx + s * 40, 40], [cx + s * 52, 14], [cx + s * 24, 32]]); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.9); line(ctx, cx + s * 42, 34, cx + s * 49, 20); ctx.lineWidth = A.lw(1.8); }
      for (const s of [-1, 1]) { ctx.fillStyle = A.bg; circ(ctx, cx + s * 22, 66, 18); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.9); circ(ctx, cx + s * 22, 66, 13); ctx.stroke(); ctx.lineWidth = A.lw(1.4); circ(ctx, cx + s * 22, 66, 8); ctx.stroke(); ctx.fillStyle = A.ink; circ(ctx, cx + s * 22, 66, 4); ctx.fill(); ctx.lineWidth = A.lw(1.8); }
      ctx.fillStyle = A.bg; poly(ctx, [[cx - 5, 76], [cx + 5, 76], [cx, 92]]); ctx.fill(); ctx.stroke();
      ctx.lineWidth = A.lw(1.0); for (let r = 0; r < 5; r++) for (let c = 0; c < 6 - (r % 2); c++) { const x = 66 + c * 13.5 + (r % 2) * 6.7, y = 112 + r * 11; ctx.beginPath(); ctx.arc(x, y, 6.6, 0.1, Math.PI - 0.1); ctx.stroke(); }
      ctx.lineWidth = A.lw(1.4); for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(cx + s * 44, 96); ctx.bezierCurveTo(cx + s * 56, 120, cx + s * 52, 150, cx + s * 38, 166); ctx.stroke(); }
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(2.2); rr2(ctx, 14, 174, 172, 10); ctx.lineWidth = A.lw(1.4); for (const s of [-1, 1]) for (let k = 0; k < 3; k++) line(ctx, cx + s * (22 + k * 5), 174, cx + s * (24 + k * 5), 168); });
  function rr2(c, x, y, w, h) { c.beginPath(); c.roundRect(x, y, w, h, h / 2); c.fill(); c.stroke(); }

  add('Woodland', 'antlers', 'Stag', 'A stag’s head, symmetrical antlers with five tines each side, ears and nose.',
    A => { const { ctx } = A, cx = 100; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8);
      const ant = s => { const pts = [[0, 0], [10, -14], [14, -34], [8, -56], [-2, -76], [-14, -92]]; ctx.lineCap = 'round'; ctx.lineWidth = A.lw(4.8); ctx.beginPath(); pts.forEach((p, i) => { const x = cx + s * (22 + p[0] * 1.6), y = 92 + p[1] * 1.5; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke(); ctx.lineWidth = A.lw(4.8) - 2.8; ctx.strokeStyle = A.bg; ctx.beginPath(); pts.forEach((p, i) => { const x = cx + s * (22 + p[0] * 1.6), y = 92 + p[1] * 1.5; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke(); ctx.strokeStyle = A.ink;
        [[1, 24, 22], [2, 20, 28], [3, 14, 30], [4, 0, 30]].forEach(([i, dx, L]) => { const p = pts[i], x = cx + s * (22 + p[0] * 1.6), y = 92 + p[1] * 1.5, ex = x + s * dx * 0.9, ey = y - L * 1.0; ctx.lineWidth = A.lw(3.4); ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + s * dx * 0.2, y - L * 0.5, ex, ey); ctx.stroke(); ctx.lineWidth = A.lw(3.4) - 2.2; ctx.strokeStyle = A.bg; ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + s * dx * 0.2, y - L * 0.5, ex, ey); ctx.stroke(); ctx.strokeStyle = A.ink; }); ctx.lineCap = 'butt'; };
      ant(-1); ant(1);
      ctx.lineWidth = A.lw(1.8); for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(cx + s * 22, 112); ctx.bezierCurveTo(cx + s * 48, 104, cx + s * 66, 118, cx + s * 70, 130); ctx.bezierCurveTo(cx + s * 52, 132, cx + s * 34, 130, cx + s * 22, 126); ctx.fill(); ctx.stroke(); line(ctx, cx + s * 30, 118, cx + s * 58, 124); }
      ctx.beginPath(); ctx.moveTo(cx - 24, 108); ctx.bezierCurveTo(cx - 28, 150, cx - 14, 184, cx - 10, 192); ctx.lineTo(cx + 10, 192); ctx.bezierCurveTo(cx + 14, 184, cx + 28, 150, cx + 24, 108); ctx.bezierCurveTo(cx + 10, 100, cx - 10, 100, cx - 24, 108); ctx.fill(); ctx.stroke();
      for (const s of [-1, 1]) { circ(ctx, cx + s * 14, 130, 3); ctx.stroke(); } ctx.beginPath(); ctx.ellipse(cx, 190, 11, 5, 0, 0, TAU); ctx.fill(); ctx.stroke(); line(ctx, cx, 120, cx, 148); });

  add('Woodland', 'acorns', 'Acorns & oak leaves', 'Five acorns with crosshatched caps and four lobed oak leaves, scattered.',
    A => { const { ctx } = A;
      const leaf = (x, y, L, rot) => { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.3); ctx.beginPath(); for (let t = 0; t <= 1; t += 0.02) { const w = Math.sin(Math.PI * t) * (0.55 + 0.45 * Math.cos(t * 6 * Math.PI)) * L * 0.28; t ? ctx.lineTo(t * L, -w) : ctx.moveTo(0, 0); } for (let t = 1; t >= 0; t -= 0.02) { const w = Math.sin(Math.PI * t) * (0.55 + 0.45 * Math.cos(t * 6 * Math.PI)) * L * 0.28; ctx.lineTo(t * L, w); } ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.8); line(ctx, -6, 0, L * 0.95, 0); for (let k = 1; k < 6; k++) { line(ctx, k * L / 6.4, 0, k * L / 6.4 + 7, -L * 0.14); line(ctx, k * L / 6.4, 0, k * L / 6.4 + 7, L * 0.14); } ctx.restore(); };
      const ac = (x, y, s, rot) => { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.5) / s; ctx.beginPath(); ctx.moveTo(-9, -2); ctx.bezierCurveTo(-10, 16, -3, 24, 0, 28); ctx.bezierCurveTo(3, 24, 10, 16, 9, -2); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-11, 0); ctx.bezierCurveTo(-12, -12, 12, -12, 11, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.7) / s; for (let k = -8; k <= 8; k += 4) { line(ctx, k, -9, k * 1.1, 0); } for (let q = 0; q < 3; q++) { ctx.beginPath(); ctx.arc(0, -3 + q * 0.0, 11 - q * 0.2, 0.0, 0); } line(ctx, 0, -10, 1, -16); ctx.restore(); };
      leaf(10, 40, 70, 0.5); leaf(180, 60, 66, 2.4); leaf(30, 160, 60, -0.6); leaf(190, 170, 70, 3.8);
      ac(70, 70, 1.9, -0.2); ac(130, 90, 1.5, 0.5); ac(90, 140, 2.0, 0.15); ac(150, 160, 1.3, -0.6); ac(46, 110, 1.1, 0.9); });

  add('Woodland', 'trail', 'Forest trail', 'A trail narrowing into the trees, trunks growing smaller toward a bright gap.',
    A => { const { ctx, rng } = A, vx = 100, vy = 78;
      ctx.lineWidth = A.lw(0.7); for (let k = 0; k < 36; k++) { const a = (k / 36) * TAU; line(ctx, vx, vy, vx + Math.cos(a) * 14, vy + Math.sin(a) * 14); }
      for (const s of [-1, 1]) { ctx.lineWidth = A.lw(1.6); line(ctx, vx + s * 4, vy + 8, vx + s * 62, 200); ctx.lineWidth = A.lw(0.8); line(ctx, vx + s * 3, vy + 8, vx + s * 34, 200); }
      for (let d = 9; d >= 0; d--) { const t = Math.pow(0.78, d), side = [-1, 1]; side.forEach(s => { const off = (24 + d * 0 + 78 * t) * 1, x = vx + s * (16 + 120 * t + (d % 2) * 16 * t), w = 18 * t + 2, top = vy - 64 * t * 1.6 - 6, bot = vy + 8 + 120 * t; if (x < -w || x > 200 + w) return; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.2); ctx.fillRect(x - w / 2, Math.max(-4, top), w, bot - Math.max(-4, top)); ctx.strokeRect(x - w / 2, Math.max(-4, top), w, bot - Math.max(-4, top)); ctx.lineWidth = A.lw(0.7); for (let q = 1; q < 3; q++) line(ctx, x - w / 2 + q * w / 3, Math.max(0, top), x - w / 2 + q * w / 3 + (rng() - 0.5) * 2, bot); }); }
      for (let k = 0; k < 6; k++) { const y = 96 + k * 18 * (1 + k * 0.2); ctx.lineWidth = A.lw(0.7); ctx.beginPath(); ctx.moveTo(vx - (y - vy) * 0.55, y); ctx.lineTo(vx - (y - vy) * 0.1, y + 1.2); ctx.moveTo(vx + (y - vy) * 0.1, y + 1.2); ctx.lineTo(vx + (y - vy) * 0.55, y); ctx.stroke(); } });

  add('Woodland', 'campfire', 'Campfire', 'Crossed logs with ringed ends, layered flames, a stone circle and drifting sparks.',
    A => { const { ctx, rng } = A, cx = 100;
      for (let k = 0; k < 10; k++) { const x = 20 + k * 18, h = 40 + rng() * 40; for (let q = 0; q < 3; q++) { const w = 6 + q * 3, yy = 112 - q * h / 3.2; ctx.lineWidth = A.lw(1.0); poly(ctx, [[x, yy - h / 3.4], [x - w, yy], [x + w, yy]]); ctx.stroke(); } }
      const fl = (s, w) => { ctx.beginPath(); ctx.moveTo(cx - w, 150); ctx.bezierCurveTo(cx - w * 1.2, 120 - s * 0.2, cx - w * 0.2, 100 - s * 0.4, cx - w * 0.1, 74 - s); ctx.bezierCurveTo(cx + w * 0.1, 98 - s * 0.4, cx + w * 1.3, 110, cx + w, 150); ctx.closePath(); };
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6); fl(40, 26); ctx.fill(); ctx.stroke(); fl(18, 17); ctx.fill(); ctx.stroke(); fl(0, 9); ctx.fill(); ctx.stroke();
      for (const s of [-1, 1]) { ctx.save(); ctx.translate(cx, 152); ctx.rotate(s * 0.22); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6); ctx.beginPath(); ctx.roundRect(-52, -7, 104, 14, 5); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 6; k++) line(ctx, -40 + k * 14, -7, -36 + k * 14, 7); for (const e of [-52, 52]) { ctx.beginPath(); ctx.ellipse(e, 0, 3, 7, 0, 0, TAU); ctx.stroke(); ctx.beginPath(); ctx.ellipse(e, 0, 1.2, 3, 0, 0, TAU); ctx.stroke(); } ctx.restore(); }
      for (let k = 0; k < 13; k++) { const a = Math.PI * (0.05 + k / 12 * 0.9), x = cx + Math.cos(a) * 80, y = 168 + Math.sin(a) * 16 - 4; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.3); ctx.beginPath(); ctx.ellipse(cx - Math.cos(a) * 82, 168 + Math.sin(a) * 14, 9, 7, 0, 0, TAU); ctx.fill(); ctx.stroke(); }
      for (let k = 0; k < 16; k++) { const x = cx + (rng() - 0.5) * 60, y = 20 + rng() * 70; ctx.lineWidth = A.lw(0.9); circ(ctx, x, y, 0.9 + rng() * 1.2); ctx.stroke(); }
      for (let k = 0; k < 12; k++) star(ctx, rng() * 200, rng() * 40, 1.2 + rng() * 1.3); });

  add('Woodland', 'canopy', 'Canopy', 'Looking straight up: limbs radiate overhead under rings of overlapping leaves.',
    A => { const { ctx, rng } = A, cx = 100, cy = 100;
      for (let k = 0; k < 7; k++) { const a = k * TAU / 7 + 0.3; tube(A, 7, () => { ctx.beginPath(); ctx.moveTo(cx, cy); ctx.quadraticCurveTo(cx + Math.cos(a + 0.2) * 50, cy + Math.sin(a + 0.2) * 50, cx + Math.cos(a) * 110, cy + Math.sin(a) * 110); }); }
      for (let ring = 5; ring >= 0; ring--) { const r = 16 + ring * 17, n = 8 + ring * 4, L = 15 + ring * 2.6, w = 6.5 + ring * 1.0;
        for (let k = 0; k < n; k++) { const a = k * TAU / n + ring * 0.37, x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r; ctx.save(); ctx.translate(x, y); ctx.rotate(a + (rng() - 0.5) * 0.3); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.1); ctx.beginPath(); ctx.moveTo(-L * 0.5, 0); ctx.bezierCurveTo(-L * 0.2, -w, L * 0.3, -w * 0.8, L * 0.5, 0); ctx.bezierCurveTo(L * 0.3, w * 0.8, -L * 0.2, w, -L * 0.5, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.7); line(ctx, -L * 0.5, 0, L * 0.45, 0); ctx.restore(); } }
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6); circ(ctx, cx, cy, 7); ctx.fill(); ctx.stroke(); });
})();
/* Set 8: Music, Geometry. */
(function () {
  const P = PBArt, D = P.designs, { TAU } = P, W = 200;
  const add = (group, id, name, note, draw, meta) => D.push(Object.assign({ group, id, name, note, draw }, meta || {}));
  const circ = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); };
  const poly = (c, pts) => { c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); };
  const line = (c, x1, y1, x2, y2) => { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
  const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
  const union = (A, circles, w) => { const { ctx } = A; ctx.fillStyle = A.ink; circles.forEach(([x, y, r]) => { circ(ctx, x, y, r + w / 2); ctx.fill(); }); ctx.fillStyle = A.bg; circles.forEach(([x, y, r]) => { circ(ctx, x, y, Math.max(0.1, r - w / 2)); ctx.fill(); }); A.lw(w); };
  const note = (A, x, y, up) => { const { ctx } = A; ctx.fillStyle = A.ink; ctx.beginPath(); ctx.ellipse(x, y, 4.4, 3.2, -0.35, 0, TAU); ctx.fill(); ctx.lineWidth = A.lw(1.2); up ? line(ctx, x + 4, y - 0.8, x + 4, y - 21) : line(ctx, x - 4, y + 0.8, x - 4, y + 21); };

  /* ================= MUSIC ================= */
  add('Music', 'piano', 'Piano keys', 'Fourteen white keys with their black keys, and a few notes rising off the lid.',
    A => { const { ctx, rng } = A, n = 14, kw = 190 / n, x0 = 5;
      for (let k = 0; k <= n; k++) { ctx.lineWidth = A.lw(1.4); line(ctx, x0 + k * kw, 96, x0 + k * kw, 190); } ctx.lineWidth = A.lw(1.8); line(ctx, x0, 96, x0 + 190, 96); line(ctx, x0, 190, x0 + 190, 190);
      ctx.fillStyle = A.ink; for (let k = 0; k < n - 1; k++) if ([0, 1, 3, 4, 5].includes(k % 7)) { A.lw(kw * 0.6); ctx.fillRect(x0 + (k + 1) * kw - kw * 0.3, 96, kw * 0.6, 58); }
      ctx.lineWidth = A.lw(1.2); rr(ctx, 5, 78, 190, 18, 3); ctx.stroke(); for (let k = 0; k < 6; k++) line(ctx, 30 + k * 28, 82, 30 + k * 28, 92);
      for (let k = 0; k < 7; k++) { const x = 20 + rng() * 160, y = 14 + rng() * 52; note(A, x, y + 14, true); if (k % 3 === 0) { ctx.lineWidth = A.lw(1.4); line(ctx, x + 4, y - 7, x + 11, y - 3); } } });

  add('Music', 'guitar', 'Acoustic guitar', 'A guitar on the diagonal: figure-eight body, sound hole, bridge, frets and six strings.',
    A => { const { ctx } = A; ctx.save(); ctx.translate(98, 104); ctx.rotate(0.62);
      ctx.lineWidth = A.lw(1.8); rr(ctx, -6, -150, 12, 130, 1); ctx.fillStyle = A.bg; ctx.fill(); ctx.stroke(); poly(ctx, [[-9, -176], [9, -176], [9, -150], [-9, -150]]); ctx.fill(); ctx.stroke();
      ctx.lineWidth = A.lw(0.9); for (let k = 1; k < 13; k++) line(ctx, -6, -24 - k * 9.6 + 4, 6, -24 - k * 9.6 + 4);
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { circ(ctx, s * 12, -168 + k * 9, 2.2); ctx.stroke(); line(ctx, s * 9, -168 + k * 9, s * 6, -168 + k * 9); }
      const cs = [[0, 6, 28], [0, 6, 30], [0, 58, 38], [0, 58, 36], [0, 34, 26]]; union(A, cs, 1.8);
      ctx.lineWidth = A.lw(1.2); circ(ctx, 0, 22, 12); ctx.stroke(); ctx.lineWidth = A.lw(0.8); circ(ctx, 0, 22, 15); ctx.stroke(); circ(ctx, 0, 22, 9); ctx.stroke(); rr(ctx, -14, 62, 28, 6, 2); ctx.stroke(); circ(ctx, 0, 90, 0.01);
      ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 6; k++) line(ctx, -4.5 + k * 1.8, -176, -9 + k * 3.6, 65); ctx.restore(); });

  add('Music', 'vinyl', 'Vinyl record', 'A record with banded grooves, sheen gaps, a label and a tonearm over the top.',
    A => { const { ctx, rng } = A, cx = 96, cy = 108;
      ctx.lineWidth = A.lw(1.8); circ(ctx, cx, cy, 90); ctx.stroke();
      for (let r = 34; r < 88; r += 1.8) { ctx.lineWidth = A.lw(r % 18 < 2 ? 1.4 : 0.7); const gap = (r % 7 > 5.6) ? 1 : 0; ctx.beginPath(); ctx.arc(cx, cy, r, 0.5, 2.4 + gap * 0.4); ctx.stroke(); ctx.beginPath(); ctx.arc(cx, cy, r, 3.7 + gap * 0.2, 5.5); ctx.stroke(); }
      ctx.fillStyle = A.bg; circ(ctx, cx, cy, 28); ctx.fill(); ctx.lineWidth = A.lw(1.6); ctx.stroke(); ctx.lineWidth = A.lw(0.8); circ(ctx, cx, cy, 24); ctx.stroke(); circ(ctx, cx, cy, 5); ctx.stroke(); for (let k = 0; k < 6; k++) { const a = k * TAU / 6; line(ctx, cx + Math.cos(a) * 9, cy + Math.sin(a) * 9, cx + Math.cos(a) * 20, cy + Math.sin(a) * 20); }
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6); circ(ctx, 178, 26, 12); ctx.fill(); ctx.stroke(); circ(ctx, 178, 26, 4); ctx.stroke(); ctx.beginPath(); ctx.moveTo(178, 26); ctx.lineTo(178, 112); ctx.lineTo(132, 150); ctx.stroke(); ctx.beginPath(); ctx.moveTo(132, 150); ctx.lineTo(124, 158); ctx.stroke(); rr(ctx, 118, 150, 16, 10, 2); ctx.fill(); ctx.stroke(); });

  add('Music', 'staff', 'Sheet music', 'Six staves with barlines, beamed eighths and quarter notes at random pitches.',
    A => { const { ctx, rng } = A;
      for (let s = 0; s < 6; s++) { const y0 = 20 + s * 30; ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 5; k++) line(ctx, 8, y0 + k * 3.6, 192, y0 + k * 3.6); ctx.lineWidth = A.lw(1.4); line(ctx, 8, y0, 8, y0 + 14.4); line(ctx, 192, y0, 192, y0 + 14.4); line(ctx, 100, y0, 100, y0 + 14.4);
        for (let q = 0; q < 10; q++) { const x = 20 + q * 17.6 + (q > 4 ? 6 : 0), p = (rng() * 9) | 0, y = y0 + 16 - p * 1.8 + 0.0; if (q % 5 === 4) { note(A, x, y, p < 4); } else { note(A, x, y, p < 4); } }
        ctx.lineWidth = A.lw(2.4); for (let q = 0; q < 4; q++) { const x = 20 + q * 35.2 + 4.0; line(ctx, x + 0, y0 - 4, x + 8, y0 - 4.0 + 0); } } });

  add('Music', 'wave', 'Waveform', 'An audio waveform drawn as mirrored bars, swelling and fading, with a playhead.',
    A => { const { ctx, rng } = A, ox = rng() * 30;
      for (let k = 0; k < 72; k++) { const x = 6 + k * 2.65, e = Math.pow(A.fbm(k * 0.12 + ox, 2, 3), 1.2) * (0.35 + 0.65 * Math.abs(Math.sin(k * 0.07 + 1))), h = 4 + e * 88; ctx.lineWidth = A.lw(1.4); line(ctx, x, 100 - h, x, 100 + h); }
      ctx.lineWidth = A.lw(1.8); line(ctx, 130, 6, 130, 194); circ(ctx, 130, 6, 3); ctx.stroke(); ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 40; k++) line(ctx, 5 + k * 4.9, 194, 5 + k * 4.9, k % 5 ? 191 : 187); });

  add('Music', 'phones', 'Headphones', 'Over-ear headphones with a padded band, ringed cups, a cable and sound arcs.',
    A => { const { ctx } = A; ctx.fillStyle = A.bg;
      ctx.lineWidth = A.lw(5.6); ctx.beginPath(); ctx.arc(100, 106, 66, Math.PI, 0); ctx.stroke(); ctx.strokeStyle = A.bg; ctx.lineWidth = A.lw(5.6) - 2.6; ctx.stroke(); ctx.strokeStyle = A.ink; ctx.lineWidth = A.lw(0.8); ctx.beginPath(); ctx.arc(100, 106, 66, Math.PI + 0.7, -0.7); ctx.stroke();
      for (const s of [-1, 1]) { const x = 100 + s * 66; ctx.lineWidth = A.lw(1.8); rr(ctx, x - 14, 92, 28, 70, 12); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.ellipse(x - s * 12, 127, 12, 34, 0, 0, TAU); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.ellipse(x - s * 12, 127, 7, 24, 0, 0, TAU); ctx.stroke(); ctx.beginPath(); ctx.ellipse(x - s * 12, 127, 3, 12, 0, 0, TAU); ctx.stroke(); line(ctx, x + s * 4, 100, x + s * 4, 154); }
      ctx.lineWidth = A.lw(1.6); ctx.beginPath(); ctx.moveTo(34, 160); ctx.bezierCurveTo(30, 190, 100, 200, 100, 180); ctx.stroke(); for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { ctx.lineWidth = A.lw(1.0); ctx.beginPath(); ctx.arc(100, 106, 84 + k * 6, Math.PI + (s < 0 ? 0.12 : 0.9) , Math.PI + (s < 0 ? 0.3 : 1.06)); ctx.stroke(); } });

  add('Music', 'drums', 'Drum kit', 'A kit seen from the front: kick with rings, two toms, snare, hi-hat and cymbals.',
    A => { const { ctx } = A;
      const cym = (x, y, r, sy) => { ctx.lineWidth = A.lw(1.2); line(ctx, x, y, x, sy); ctx.fillStyle = A.bg; ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.16, -0.08, 0, TAU); ctx.fill(); ctx.lineWidth = A.lw(1.6); ctx.stroke(); ctx.lineWidth = A.lw(0.8); for (const f of [0.7, 0.4]) { ctx.beginPath(); ctx.ellipse(x, y, r * f, r * 0.16 * f, -0.08, 0, TAU); ctx.stroke(); } };
      const drum = (x, y, r, h) => { ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6); ctx.beginPath(); ctx.moveTo(x - r, y); ctx.lineTo(x - r, y + h); ctx.ellipse(x, y + h, r, r * 0.4, 0, Math.PI, 0, true); ctx.lineTo(x + r, y); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.4, 0, 0, TAU); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.8); ctx.beginPath(); ctx.ellipse(x, y, r * 0.86, r * 0.34, 0, 0, TAU); ctx.stroke(); for (let k = -2; k <= 2; k++) { const lx = x + k * r * 0.36; rr(ctx, lx - 1.6, y + h * 0.36, 3.2, h * 0.28, 1); ctx.stroke(); } };
      cym(34, 50, 28, 120); cym(168, 40, 30, 120); line(ctx, 100, 150, 70, 192); line(ctx, 100, 150, 130, 192);
      ctx.fillStyle = A.bg; drum(70, 76, 22, 24); drum(130, 76, 22, 24); drum(46, 118, 26, 22);
      ctx.lineWidth = A.lw(1.8); circ(ctx, 100, 140, 52); ctx.fill(); ctx.stroke(); for (const r of [46, 38, 18, 10]) { ctx.lineWidth = A.lw(r < 20 ? 1.4 : 0.9); circ(ctx, 100, 140, r); ctx.stroke(); } for (let k = 0; k < 8; k++) { const a = k * TAU / 8; ctx.lineWidth = A.lw(0.8); line(ctx, 100 + Math.cos(a) * 46, 140 + Math.sin(a) * 46, 100 + Math.cos(a) * 52, 140 + Math.sin(a) * 52); }
      ctx.lineWidth = A.lw(1.4); line(ctx, 146, 176, 188, 168); line(ctx, 54, 186, 10, 192); });

  add('Music', 'metro', 'Metronome', 'A pyramid metronome, pendulum swung to one side, scale marks and a winding key.',
    A => { const { ctx } = A; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8);
      ctx.beginPath(); ctx.moveTo(68, 188); ctx.lineTo(132, 188); ctx.lineTo(116, 28); ctx.lineTo(84, 28); ctx.closePath(); ctx.fill(); ctx.stroke(); rr(ctx, 56, 186, 88, 10, 3); ctx.fill(); ctx.stroke();
      ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.moveTo(96, 40); ctx.lineTo(104, 40); ctx.lineTo(112, 176); ctx.lineTo(88, 176); ctx.closePath(); ctx.stroke(); for (let k = 0; k < 14; k++) { const y = 56 + k * 9, hw = 4 + (y - 40) * 0.058; line(ctx, 100 - hw, y, 100 - hw + (k % 2 ? 4 : 8), y); }
      ctx.lineWidth = A.lw(1.8); ctx.save(); ctx.translate(100, 176); ctx.rotate(0.3); line(ctx, 0, 0, 0, -160); ctx.fillStyle = A.bg; poly(ctx, [[-8, -118], [8, -118], [6, -98], [-6, -98]]); ctx.fill(); ctx.stroke(); ctx.restore();
      circ(ctx, 100, 176, 4); ctx.stroke(); ctx.lineWidth = A.lw(1.4); circ(ctx, 134, 120, 7); ctx.stroke(); line(ctx, 128, 120, 140, 120); line(ctx, 134, 114, 134, 126);
      ctx.lineWidth = A.lw(1.0); for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(100, 176, 40 + k * 10, -1.9, -1.25); ctx.stroke(); } });

  add('Music', 'cassette', 'Cassette', 'A cassette: label strip, tape window with two reels, screws and the bottom trapezoid.',
    A => { const { ctx } = A; ctx.save(); ctx.translate(0, 0); ctx.lineWidth = A.lw(1.8); rr(ctx, 12, 40, 176, 120, 8); ctx.stroke(); ctx.lineWidth = A.lw(0.9); rr(ctx, 18, 46, 164, 108, 5); ctx.stroke();
      for (const [x, y] of [[24, 52], [176, 52], [24, 148], [176, 148]]) { circ(ctx, x, y, 3); ctx.stroke(); line(ctx, x - 2, y, x + 2, y); }
      ctx.lineWidth = A.lw(1.4); rr(ctx, 28, 56, 144, 34, 3); ctx.stroke(); ctx.lineWidth = A.lw(0.8); for (let k = 1; k < 4; k++) line(ctx, 34, 56 + k * 8.2, 166, 56 + k * 8.2);
      rr(ctx, 50, 96, 100, 34, 17); ctx.lineWidth = A.lw(1.4); ctx.stroke(); for (const x of [72, 128]) { circ(ctx, x, 113, 13); ctx.stroke(); ctx.lineWidth = A.lw(0.9); circ(ctx, x, 113, 6); ctx.stroke(); for (let k = 0; k < 6; k++) { const a = k * TAU / 6; line(ctx, x + Math.cos(a) * 6, 113 + Math.sin(a) * 6, x + Math.cos(a) * 12, 113 + Math.sin(a) * 12); } ctx.lineWidth = A.lw(1.4); }
      ctx.beginPath(); ctx.moveTo(40, 160); ctx.lineTo(54, 140); ctx.lineTo(146, 140); ctx.lineTo(160, 160); ctx.stroke(); for (const x of [66, 84, 116, 134]) { circ(ctx, x, 150, 2.4); ctx.stroke(); } ctx.restore(); });

  add('Music', 'midi', 'MIDI controller', 'A 25-key mini controller: pad grid, eight knobs, a joystick and a short keyboard.',
    A => { const { ctx } = A; ctx.lineWidth = A.lw(1.8); rr(ctx, 8, 40, 184, 122, 8); ctx.stroke(); ctx.lineWidth = A.lw(0.9); rr(ctx, 13, 45, 174, 112, 5); ctx.stroke();
      for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) { ctx.lineWidth = A.lw(1.4); rr(ctx, 20 + c * 24, 50 + r * 24, 21, 21, 3); ctx.stroke(); ctx.lineWidth = A.lw(0.8); rr(ctx, 24 + c * 24, 54 + r * 24, 13, 13, 2); ctx.stroke(); }
      for (let r = 0; r < 2; r++) for (let c = 0; c < 4; c++) { const x = 126 + c * 15.5, y = 62 + r * 22; ctx.lineWidth = A.lw(1.4); circ(ctx, x, y, 6); ctx.stroke(); const a = -2.2 + c * 0.7 + r; line(ctx, x, y, x + Math.cos(a) * 5, y + Math.sin(a) * 5); }
      ctx.lineWidth = A.lw(1.2); rr(ctx, 20, 100, 22, 22, 3); ctx.stroke(); rr(ctx, 46, 100, 22, 22, 3); ctx.stroke(); circ(ctx, 130, 118, 8); ctx.stroke(); circ(ctx, 130, 118, 3); ctx.stroke();
      const kw = 164 / 15; ctx.lineWidth = A.lw(1.0); rr(ctx, 18, 128, 164, 28, 1); ctx.stroke(); for (let k = 1; k < 15; k++) line(ctx, 18 + k * kw, 128, 18 + k * kw, 156); ctx.fillStyle = A.ink; for (let k = 0; k < 14; k++) if ([0, 1, 3, 4, 5].includes(k % 7)) { A.lw(kw * 0.55); ctx.fillRect(18 + (k + 1) * kw - kw * 0.27, 128, kw * 0.54, 17); } });

  /* ================= GEOMETRY ================= */
  add('Geometry', 'flower', 'Flower of life', 'Thirty-seven overlapping circles on a hex lattice, inside a double ring.',
    A => { const { ctx } = A, r = 17, cx = 100, cy = 100; ctx.lineWidth = A.lw(1.8); circ(ctx, cx, cy, 94); ctx.stroke(); ctx.lineWidth = A.lw(0.9); circ(ctx, cx, cy, 89); ctx.stroke(); ctx.save(); circ(ctx, cx, cy, 88); ctx.clip(); ctx.lineWidth = A.lw(1.1);
      for (let q = -5; q <= 5; q++) for (let s = -5; s <= 5; s++) { if (Math.abs(q + s) > 5) continue; const x = cx + r * (q + s / 2), y = cy + r * s * 0.866; circ(ctx, x, y, r); ctx.stroke(); } ctx.restore(); });

  add('Geometry', 'metatron', 'Metatron’s cube', 'Thirteen circles joined by every line between their centers, hexagram picked out.',
    A => { const { ctx } = A, cx = 100, cy = 100, pts = [[cx, cy]]; for (let k = 0; k < 6; k++) { const a = k * TAU / 6 - Math.PI / 2; pts.push([cx + Math.cos(a) * 34, cy + Math.sin(a) * 34]); } for (let k = 0; k < 6; k++) { const a = k * TAU / 6 - Math.PI / 2; pts.push([cx + Math.cos(a) * 68, cy + Math.sin(a) * 68]); }
      ctx.lineWidth = A.lw(1.8); circ(ctx, cx, cy, 94); ctx.stroke(); ctx.lineWidth = A.lw(0.7); pts.forEach((p, i) => pts.forEach((q, j) => { if (j > i) line(ctx, p[0], p[1], q[0], q[1]); }));
      pts.forEach(p => { ctx.fillStyle = A.bg; circ(ctx, p[0], p[1], 11); ctx.fill(); ctx.lineWidth = A.lw(1.4); ctx.stroke(); }); ctx.lineWidth = A.lw(1.6); for (let k = 0; k < 6; k++) { const p = pts[7 + k], q = pts[7 + (k + 2) % 6]; line(ctx, p[0], p[1], q[0], q[1]); } });

  add('Geometry', 'cubes', 'Tumbling blocks', 'A field of isometric cubes: each hexagon split into three faces, one face hatched.',
    A => { const { ctx } = A, s = 17, h = s * 0.866;
      for (let r = -1; r < 14; r++) for (let c = -1; c < 9; c++) { const x = c * s * 3 + (r & 1 ? s * 1.5 : 0), y = r * h; const hex = []; for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; hex.push([x + Math.cos(a) * s, y + Math.sin(a) * s]); }
        ctx.lineWidth = A.lw(1.3); poly(ctx, hex); ctx.stroke(); line(ctx, x, y, hex[1][0], hex[1][1]); line(ctx, x, y, hex[3][0], hex[3][1]); line(ctx, x, y, hex[5][0], hex[5][1]);
        ctx.lineWidth = A.lw(0.7); for (let k = 1; k < 5; k++) { const t = k / 5, a = [hex[3][0] + (hex[4][0] - hex[3][0]) * t, hex[3][1] + (hex[4][1] - hex[3][1]) * t], b = [x + (hex[5][0] - x) * 0 + (hex[1][0] - x) * t * 0 + (hex[4][0] - hex[3][0]) * 0, y + 0]; line(ctx, a[0], a[1], a[0] + (x - hex[3][0]), a[1] + (y - hex[3][1])); } } });

  add('Geometry', 'spiro', 'Spirograph', 'Two hypotrochoid curves, one wide and loopy, one tight, drawn over one another.',
    A => { const { ctx } = A, cx = 100, cy = 100;
      [[92, 40, 62, 1.4], [92, 28, 50, 1.0]].forEach(([R, r, d, w]) => { ctx.lineWidth = A.lw(w); ctx.beginPath(); const g = (function gcd(a, b) { return b ? gcd(b, a % b) : a })(R, r), turns = r / g; for (let t = 0; t <= TAU * turns + 0.01; t += 0.01) { const x = (R - r) * Math.cos(t) + d * Math.cos(((R - r) / r) * t), y = (R - r) * Math.sin(t) - d * Math.sin(((R - r) / r) * t); const k = 94 / (R - r + d); t ? ctx.lineTo(cx + x * k, cy + y * k) : ctx.moveTo(cx + x * k, cy + y * k); } ctx.stroke(); }); });

  add('Geometry', 'hexcells', 'Hex cells', 'A honeycomb where each cell holds a smaller rotated hexagon linked by short spokes.',
    A => { const { ctx } = A, s = 15, h = s * 0.866;
      for (let r = -1; r < 16; r++) for (let c = -1; c < 9; c++) { const x = c * s * 3 + (r & 1 ? s * 1.5 : 0) + 4, y = r * h * 1.0 + 4; const hx = (k, R, o) => [x + Math.cos(k * Math.PI / 3 + o) * R, y + Math.sin(k * Math.PI / 3 + o) * R]; ctx.lineWidth = A.lw(1.4); ctx.beginPath(); for (let k = 0; k < 6; k++) { const p = hx(k, s, 0); k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); } ctx.closePath(); ctx.stroke();
        ctx.lineWidth = A.lw(0.9); ctx.beginPath(); for (let k = 0; k < 6; k++) { const p = hx(k, s * 0.5, Math.PI / 6); k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); } ctx.closePath(); ctx.stroke(); for (let k = 0; k < 6; k++) { const p = hx(k, s, 0), q = hx(k, s * 0.5, Math.PI / 6); const q2 = hx(k, s * 0.5, Math.PI / 6); line(ctx, p[0], p[1], q2[0], q2[1]); } } });

  add('Geometry', 'truchet', 'Truchet tiles', 'Twelve by twelve tiles, each a pair of quarter arcs, flipped at random.',
    A => { const { ctx, rng } = A, n = 12, c = 200 / n;
      ctx.lineWidth = A.lw(1.8); for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) { const x = q * c, y = r * c; ctx.beginPath(); if (rng() < 0.5) { ctx.arc(x, y, c / 2, 0, Math.PI / 2); ctx.moveTo(x + c, y + c - c / 2); ctx.arc(x + c, y + c, c / 2, Math.PI, Math.PI * 1.5); } else { ctx.arc(x + c, y, c / 2, Math.PI / 2, Math.PI); ctx.moveTo(x + c / 2, y + c); ctx.arc(x, y + c, c / 2, -Math.PI / 2, 0); } ctx.stroke(); } });

  add('Geometry', 'star8', 'Eight-point stars', 'A tessellation of eight-point stars with their grid lines, in the Islamic manner.',
    A => { const { ctx } = A, n = 4, c = 200 / n;
      for (let r = 0; r < n; r++) for (let q = 0; q < n; q++) { const cx = q * c + c / 2, cy = r * c + c / 2, R = c * 0.46; ctx.lineWidth = A.lw(1.4); ctx.beginPath(); for (let k = 0; k < 16; k++) { const a = k * Math.PI / 8 - Math.PI / 2, rr2 = k % 2 ? R * 0.6 : R; const x = cx + Math.cos(a) * rr2, y = cy + Math.sin(a) * rr2; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.closePath(); ctx.stroke();
        ctx.lineWidth = A.lw(0.9); ctx.beginPath(); for (let k = 0; k < 8; k++) { const a = k * Math.PI / 4 - Math.PI / 8, x = cx + Math.cos(a) * R * 0.33, y = cy + Math.sin(a) * R * 0.33; k ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.closePath(); ctx.stroke();
        for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4, x1 = cx + Math.cos(a) * R * 0.6 * 0.85, y1 = cy + Math.sin(a) * R * 0.6 * 0.85; line(ctx, x1, y1, cx + Math.cos(a) * c * 0.7, cy + Math.sin(a) * c * 0.7); } ctx.lineWidth = A.lw(0.9); rr(ctx, q * c + 0.5, r * c + 0.5, c - 1, c - 1, 0); ctx.stroke(); } });

  add('Geometry', 'polyspin', 'Spinning squares', 'Four panels of nested squares, each shrinking and turning toward its center.',
    A => { const { ctx } = A;
      [[0, 0, 0.1], [100, 0, -0.1], [0, 100, -0.1], [100, 100, 0.1]].forEach(([ox, oy, p], q) => { let v = [[ox + 5, oy + 5], [ox + 95, oy + 5], [ox + 95, oy + 95], [ox + 5, oy + 95]]; ctx.lineWidth = A.lw(1.0);
        for (let k = 0; k < 36; k++) { poly(ctx, v); ctx.stroke(); v = v.map((a, i) => { const b = v[(i + 1) % 4]; return [a[0] + (b[0] - a[0]) * Math.abs(p) * 1.0, a[1] + (b[1] - a[1]) * Math.abs(p) * 1.0]; }); } });
      ctx.lineWidth = A.lw(0.9); line(ctx, 100, 0, 100, 200); line(ctx, 0, 100, 200, 100); });

  add('Geometry', 'moire', 'Moire rings', 'Two sets of concentric circles with offset centers, interfering into soft fans.',
    A => { const { ctx } = A; ctx.lineWidth = A.lw(0.9);
      for (let r = 2; r < 160; r += 3.1) { circ(ctx, 78, 100, r); ctx.stroke(); } for (let r = 2; r < 160; r += 3.1) { circ(ctx, 122, 100, r); ctx.stroke(); } });

  add('Geometry', 'mandala', 'Mandala', 'Five rings of petals, from small points outside to broad petals at the heart.',
    A => { const { ctx } = A, cx = 100, cy = 100;
      const petal = (r0, L, w, n, rot) => { for (let k = 0; k < n; k++) { const a = rot + k * TAU / n; ctx.save(); ctx.translate(cx, cy); ctx.rotate(a); ctx.fillStyle = A.bg; ctx.beginPath(); ctx.moveTo(r0, 0); ctx.bezierCurveTo(r0 + L * 0.3, -w, r0 + L * 0.8, -w * 0.6, r0 + L, 0); ctx.bezierCurveTo(r0 + L * 0.8, w * 0.6, r0 + L * 0.3, w, r0, 0); ctx.closePath(); ctx.fill(); ctx.lineWidth = A.lw(1.2); ctx.stroke(); ctx.lineWidth = A.lw(0.7); line(ctx, r0 + 2, 0, r0 + L * 0.8, 0); ctx.restore(); } };
      ctx.lineWidth = A.lw(1.8); circ(ctx, cx, cy, 96); ctx.stroke(); ctx.fillStyle = A.ink; for (let k = 0; k < 48; k++) { const a = k * TAU / 48; A.lw(2.0); circ(ctx, cx + Math.cos(a) * 91, cy + Math.sin(a) * 91, 1.0); ctx.fill(); }
      petal(74, 16, 5, 36, 0); petal(58, 20, 7.5, 24, 0.1); petal(40, 22, 9.5, 16, 0.2); petal(22, 20, 10, 12, 0.1); petal(6, 16, 8, 8, 0.2);
      ctx.fillStyle = A.bg; circ(ctx, cx, cy, 8); ctx.fill(); ctx.lineWidth = A.lw(1.4); ctx.stroke(); });
})();
/* Set 9: Insects, Desert. */
(function () {
  const P = PBArt, D = P.designs, { sampleField, contourPath, TAU } = P, W = 200;
  const add = (group, id, name, note, draw, meta) => D.push(Object.assign({ group, id, name, note, draw }, meta || {}));
  const circ = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); };
  const poly = (c, pts) => { c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); };
  const line = (c, x1, y1, x2, y2) => { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
  const star = (c, x, y, s) => { c.beginPath(); c.moveTo(x - s, y); c.lineTo(x + s, y); c.moveTo(x, y - s); c.lineTo(x, y + s); c.stroke(); };
  const tube = (A, w, path) => { const { ctx } = A; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = A.lw(w); ctx.strokeStyle = A.ink; path(); ctx.stroke(); ctx.lineWidth = Math.max(A.lw(0.8), A.lw(w) - 2.8); ctx.strokeStyle = A.bg; path(); ctx.stroke(); ctx.strokeStyle = A.ink; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter'; };
  const sun = (A, x, y, r) => { const { ctx } = A; ctx.lineWidth = A.lw(1.6); circ(ctx, x, y, r); ctx.stroke(); ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 24; k++) { const a = k * TAU / 24; line(ctx, x + Math.cos(a) * (r + 4), y + Math.sin(a) * (r + 4), x + Math.cos(a) * (r + 8 + (k % 2) * 5), y + Math.sin(a) * (r + 8 + (k % 2) * 5)); } };

  /* ================= INSECTS ================= */
  function wingset(A, spec) { const { ctx } = A;
    for (const s of [-1, 1]) { ctx.save(); ctx.translate(100, 0); ctx.scale(s, 1); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8);
      ctx.beginPath(); ctx.moveTo(4, 92); ctx.bezierCurveTo(30, 40, 80, 10, 94, 22); ctx.bezierCurveTo(100, 40, 96, 70, 78, 92); ctx.bezierCurveTo(60, 100, 24, 100, 4, 96); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(4, 100); ctx.bezierCurveTo(30, 100, 70, 98, 82, 108); ctx.bezierCurveTo(98, 130, 80, 172, 56, 178); ctx.bezierCurveTo(34, 176, 16, 150, 4, 112); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 7; k++) { const a = -0.1 - k * 0.16; line(ctx, 6, 94, 6 + Math.cos(a - 0.2) * 84, 94 + Math.sin(a - 0.2) * 70); } for (let k = 0; k < 5; k++) line(ctx, 6, 104, 70 - k * 4, 112 + k * 12);
      for (const [x, y, r] of spec.spots) { ctx.lineWidth = A.lw(1.2); circ(ctx, x, y, r); ctx.stroke(); circ(ctx, x, y, r * 0.5); ctx.stroke(); }
      ctx.lineWidth = A.lw(1.2); ctx.beginPath(); for (let k = 0; k < 10; k++) { const t = k / 9; const x = 94 - t * 14 + 0, y = 24 + t * 66; ctx.arc(x - 3, y, 3.2, -Math.PI / 2, Math.PI / 2); } ctx.stroke(); ctx.restore(); }
    ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8); ctx.beginPath(); ctx.ellipse(100, 100, 3.8, 34, 0, 0, TAU); ctx.fill(); ctx.stroke(); circ(ctx, 100, 62, 5); ctx.fill(); ctx.stroke();
    ctx.lineWidth = A.lw(1.2); for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(100 + s * 2, 58); ctx.bezierCurveTo(100 + s * 8, 40, 100 + s * 20, 30, 100 + s * 28, 24); ctx.stroke(); if (spec.feather) { for (let k = 0; k < 8; k++) { const t = k / 7, x = 100 + s * (2 + t * 26), y = 58 - t * 34; line(ctx, x, y, x + s * 5, y - 5 + k * 0.2); line(ctx, x, y, x + s * 1, y - 6); } } else { circ(ctx, 100 + s * 28.6, 23.4, 1.8); ctx.stroke(); } } }
  add('Insects', 'butterfly', 'Butterfly', 'A butterfly with veined, scalloped wings, ringed eye spots and curled antennae.',
    A => wingset(A, { spots: [[60, 54, 9], [38, 66, 5], [48, 142, 8], [72, 124, 5]] }));
  add('Insects', 'moth', 'Luna moth', 'A moth with feathered antennae, tailed hindwings and large target spots.',
    A => wingset(A, { spots: [[62, 60, 12], [52, 134, 10]], feather: true }));

  add('Insects', 'dragonfly', 'Dragonfly', 'A dragonfly from above: segmented abdomen, big eyes, four veined wings spread wide.',
    A => { const { ctx } = A;
      for (const s of [-1, 1]) for (const [y, rot, L] of [[66, 0.18, 86], [84, 0.1, 78]]) { ctx.save(); ctx.translate(100, y); ctx.scale(s, 1); ctx.rotate(rot * (y < 70 ? -1 : 1) * -1); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.4); ctx.beginPath(); ctx.moveTo(4, 0); ctx.bezierCurveTo(L * 0.3, -14, L * 0.8, -12, L, -2); ctx.bezierCurveTo(L * 0.8, 10, L * 0.3, 10, 4, 4); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.8); for (const o of [-6, -1, 4]) { ctx.beginPath(); ctx.moveTo(6, o * 0.5); ctx.quadraticCurveTo(L * 0.5, o - 4, L * 0.95, o * 0.2 - 1); ctx.stroke(); } for (let k = 1; k < 14; k++) line(ctx, k * L / 14, -9 + k * 0.4, k * L / 14 + 1.5, 7 - k * 0.4); ctx.restore(); }
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6); ctx.beginPath(); ctx.ellipse(100, 82, 6, 16, 0, 0, TAU); ctx.fill(); ctx.stroke(); for (let k = 0; k < 11; k++) { const y = 96 + k * 8.4; ctx.beginPath(); ctx.ellipse(100, y, 3.4 - k * 0.1, 5.4, 0, 0, TAU); ctx.fill(); ctx.stroke(); } ctx.lineWidth = A.lw(1.4); line(ctx, 100, 186, 100, 194);
      for (const s of [-1, 1]) { circ(ctx, 100 + s * 6.5, 52, 7); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.8); circ(ctx, 100 + s * 6.5, 52, 3.4); ctx.stroke(); ctx.lineWidth = A.lw(1.6); } circ(ctx, 100, 58, 5); ctx.fill(); ctx.stroke(); });

  add('Insects', 'ladybug', 'Ladybugs', 'One large ladybug with split wing cases and seven spots, two small ones on a leaf.',
    A => { const { ctx } = A; ctx.lineWidth = A.lw(0.9);
      const leaf = (x, y, L, rot) => { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.beginPath(); ctx.moveTo(0, 0); ctx.bezierCurveTo(L * 0.3, -L * 0.34, L * 0.8, -L * 0.28, L, 0); ctx.bezierCurveTo(L * 0.8, L * 0.28, L * 0.3, L * 0.34, 0, 0); ctx.stroke(); line(ctx, 0, 0, L * 0.96, 0); for (let k = 1; k < 7; k++) { line(ctx, k * L / 7.4, 0, k * L / 7.4 + L * 0.1, -L * 0.14 * Math.sin(k / 7 * Math.PI) - 2); line(ctx, k * L / 7.4, 0, k * L / 7.4 + L * 0.1, L * 0.14 * Math.sin(k / 7 * Math.PI) + 2); } ctx.restore(); };
      leaf(0, 170, 200, -0.35); leaf(200, 30, 120, 2.7);
      const bug = (cx, cy, R, rot) => { ctx.save(); ctx.translate(cx, cy); ctx.rotate(rot); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6);
        for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { const y = -R * 0.4 + k * R * 0.4; line(ctx, s * R * 0.7, y, s * R * 1.1, y + (k - 1) * R * 0.2); line(ctx, s * R * 1.1, y + (k - 1) * R * 0.2, s * R * 1.25, y + (k - 1) * R * 0.5 + R * 0.08); }
        ctx.beginPath(); ctx.arc(0, -R * 0.82, R * 0.3, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(s * R * 0.12, -R * 1.1); ctx.quadraticCurveTo(s * R * 0.3, -R * 1.4, s * R * 0.5, -R * 1.3); ctx.stroke(); }
        circ(ctx, 0, 0, R); ctx.fill(); ctx.stroke(); line(ctx, 0, -R * 0.84, 0, R); ctx.beginPath(); ctx.ellipse(0, -R * 0.7, R * 0.5, R * 0.2, 0, Math.PI, 0); ctx.stroke();
        [[-0.45, -0.3, 0.17], [0.45, -0.3, 0.17], [-0.62, 0.15, 0.15], [0.62, 0.15, 0.15], [-0.3, 0.5, 0.14], [0.3, 0.5, 0.14], [0, 0.1, 0.1]].forEach(([x, y, r]) => { ctx.fillStyle = A.ink; A.lw(r * R * 2); circ(ctx, x * R, y * R, r * R); ctx.fill(); }); ctx.restore(); };
      bug(100, 108, 54, 0.15); bug(168, 160, 17, -0.5); bug(30, 40, 14, 2.2); });

  add('Insects', 'bee', 'Bee on honeycomb', 'A bee with banded abdomen and veined wings hovering over a honeycomb.',
    A => { const { ctx } = A, s = 17, h = s * 0.866;
      ctx.lineWidth = A.lw(1.0); for (let r = -1; r < 16; r++) for (let c = -1; c < 8; c++) { const x = c * s * 3 + (r & 1 ? s * 1.5 : 0), y = r * h; ctx.beginPath(); for (let k = 0; k < 6; k++) { const a = k * Math.PI / 3; k ? ctx.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s) : ctx.moveTo(x + Math.cos(a) * s, y + Math.sin(a) * s); } ctx.closePath(); ctx.stroke(); }
      ctx.save(); ctx.translate(100, 104); ctx.rotate(-0.4); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6);
      for (const [sx, sy, rot] of [[-1, 1, -0.5], [1, 1, 0.5], [-1, -1, -1.2], [1, -1, 1.2]]) { ctx.save(); ctx.translate(sx * 6, -18); ctx.rotate(rot * (sy > 0 ? 1 : 1) + (sy > 0 ? 0 : 0)); ctx.beginPath(); ctx.ellipse(0, -26, 17, 32, 0, 0, TAU); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.8); line(ctx, 0, -58, 0, 4); for (let k = 0; k < 4; k++) { line(ctx, 0, -50 + k * 13, -12 + k, -46 + k * 13); line(ctx, 0, -50 + k * 13, 12 - k, -46 + k * 13); } ctx.lineWidth = A.lw(1.6); ctx.restore(); }
      ctx.beginPath(); ctx.ellipse(0, 26, 24, 38, 0, 0, TAU); ctx.fill(); ctx.stroke(); ctx.save(); ctx.beginPath(); ctx.ellipse(0, 26, 23, 37, 0, 0, TAU); ctx.clip(); ctx.fillStyle = A.ink; for (let k = 0; k < 3; k++) { A.lw(7); ctx.fillRect(-26, 18 + k * 15, 52, 7); } ctx.restore();
      ctx.fillStyle = A.bg; ctx.beginPath(); ctx.ellipse(0, -14, 19, 20, 0, 0, TAU); ctx.fill(); ctx.stroke(); for (let k = 0; k < 14; k++) { const a = k * TAU / 14; line(ctx, Math.cos(a) * 19, -14 + Math.sin(a) * 20, Math.cos(a) * 23, -14 + Math.sin(a) * 24); }
      circ(ctx, 0, -40, 11); ctx.fill(); ctx.stroke(); for (const sd of [-1, 1]) { ctx.fillStyle = A.ink; circ(ctx, sd * 6, -42, 2.6); ctx.fill(); ctx.lineWidth = A.lw(1.2); ctx.beginPath(); ctx.moveTo(sd * 4, -50); ctx.quadraticCurveTo(sd * 10, -64, sd * 20, -62); ctx.stroke(); ctx.lineWidth = A.lw(1.6); } line(ctx, 0, 64, 0, 74); ctx.restore(); });

  add('Insects', 'web', 'Orb web & spider', 'An orb web: radial spokes, a sagging capture spiral, dewdrops and a spider at the hub.',
    A => { const { ctx, rng } = A, cx = 100, cy = 100, n = 16, jit = [];
      for (let k = 0; k < n; k++) jit.push(0.85 + rng() * 0.3);
      ctx.lineWidth = A.lw(1.1); for (let k = 0; k < n; k++) { const a = k * TAU / n + 0.1; line(ctx, cx, cy, cx + Math.cos(a) * 96 * jit[k], cy + Math.sin(a) * 96 * jit[k]); }
      for (let r = 10; r < 92; r += 6) { ctx.lineWidth = A.lw(r % 12 ? 0.8 : 0.9); ctx.beginPath(); for (let k = 0; k <= n; k++) { const a0 = (k % n) * TAU / n + 0.1, a1 = (k + 1) * TAU / n + 0.1, p = [cx + Math.cos(a0) * r * jit[k % n], cy + Math.sin(a0) * r * jit[k % n]], q = [cx + Math.cos(a1) * r * jit[(k + 1) % n], cy + Math.sin(a1) * r * jit[(k + 1) % n]]; if (!k) ctx.moveTo(p[0], p[1]); ctx.quadraticCurveTo((p[0] + q[0]) / 2 + (cx - (p[0] + q[0]) / 2) * 0.18, (p[1] + q[1]) / 2 + (cy - (p[1] + q[1]) / 2) * 0.18, q[0], q[1]); } ctx.stroke(); }
      ctx.lineWidth = A.lw(1.1); for (const [x, y] of [[8, 8], [192, 8], [8, 192], [192, 190]]) line(ctx, x, y, cx + (x - cx) * 0.5, cy + (y - cy) * 0.5);
      for (let k = 0; k < 22; k++) { const a = rng() * TAU, r = 20 + rng() * 66; circ(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r, 1.2); ctx.stroke(); }
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.4); for (const s of [-1, 1]) for (let k = 0; k < 4; k++) { const y = -5 + k * 4; ctx.beginPath(); ctx.moveTo(cx + s * 4, cy + y); ctx.lineTo(cx + s * 12, cy + y - 6); ctx.lineTo(cx + s * 20, cy + y + 4); ctx.stroke(); } ctx.beginPath(); ctx.ellipse(cx, cy + 6, 6, 9, 0, 0, TAU); ctx.fill(); ctx.stroke(); circ(ctx, cx, cy - 6, 4); ctx.fill(); ctx.stroke(); });

  add('Insects', 'beetle', 'Rhino beetle', 'A horned beetle from above: grooved wing cases, shield, horn and six jointed legs.',
    A => { const { ctx } = A, cx = 100; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6);
      for (const s of [-1, 1]) for (const [y, dx, dy] of [[78, 34, -16], [100, 44, 4], [124, 34, 26]]) { ctx.beginPath(); ctx.moveTo(cx + s * 30, y); ctx.lineTo(cx + s * (30 + dx * 0.6), y + dy * 0.2 - 4); ctx.lineTo(cx + s * (30 + dx), y + dy); ctx.lineTo(cx + s * (34 + dx), y + dy + 12); ctx.stroke(); }
      ctx.beginPath(); ctx.ellipse(cx, 124, 42, 62, 0, 0, TAU); ctx.fill(); ctx.stroke(); line(ctx, cx, 64, cx, 186); ctx.lineWidth = A.lw(0.8); for (const s of [-1, 1]) for (let k = 1; k < 5; k++) { ctx.beginPath(); ctx.ellipse(cx, 124, 42 - k * 8, 62 - k * 3, 0, -Math.PI / 2 + 0.2, Math.PI / 2 - 0.2, s < 0); ctx.stroke(); if (s > 0) { } }
      ctx.lineWidth = A.lw(1.6); ctx.beginPath(); ctx.ellipse(cx, 72, 30, 18, 0, 0, TAU); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.ellipse(cx, 52, 14, 10, 0, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx - 5, 46); ctx.bezierCurveTo(cx - 6, 26, cx - 2, 14, cx + 6, 6); ctx.bezierCurveTo(cx + 4, 18, cx + 5, 30, cx + 5, 46); ctx.stroke(); for (const s of [-1, 1]) { ctx.lineWidth = A.lw(1.2); ctx.beginPath(); ctx.moveTo(cx + s * 10, 50); ctx.quadraticCurveTo(cx + s * 16, 36, cx + s * 22, 40); ctx.stroke(); circ(ctx, cx + s * 9, 54, 2); ctx.stroke(); } });

  add('Insects', 'snail', 'Snail', 'A garden snail with a spiraled shell, eye stalks, a rippled foot and a slime trail.',
    A => { const { ctx } = A, sx = 104, sy = 84;
      ctx.lineWidth = A.lw(0.9); ctx.beginPath(); for (let x = 6; x < 70; x += 2) { const y = 150 + Math.sin(x * 0.3) * 1.2 + 24; x > 6 ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); ctx.lineWidth = A.lw(0.8); line(ctx, 6, 178, 74, 178);
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8); ctx.beginPath(); ctx.moveTo(176, 152); ctx.bezierCurveTo(186, 100, 184, 92, 178, 60); ctx.bezierCurveTo(176, 52, 164, 54, 164, 62); ctx.bezierCurveTo(166, 84, 160, 110, 150, 132); ctx.lineTo(70, 160); ctx.bezierCurveTo(60, 172, 76, 174, 90, 172); ctx.lineTo(176, 172); ctx.bezierCurveTo(186, 172, 186, 158, 176, 152); ctx.fill(); ctx.stroke();
      ctx.lineWidth = A.lw(1.4); line(ctx, 172, 56, 166, 36); line(ctx, 177, 58, 186, 38); circ(ctx, 166, 34, 2.4); ctx.stroke(); circ(ctx, 186, 36, 2.4); ctx.stroke();
      ctx.lineWidth = A.lw(0.9); for (let k = 0; k < 8; k++) { ctx.beginPath(); ctx.moveTo(150 + k * 3, 140 + k * 3.6); ctx.quadraticCurveTo(160 + k * 2, 150 + k * 2.8, 168 + k * 1.5, 138 + k * 4); ctx.stroke(); }
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8); circ(ctx, sx, sy, 56); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(1.2); ctx.beginPath(); for (let t = 0; t < 4 * Math.PI; t += 0.05) { const r = 3 + t * 4.1, x = sx + Math.cos(t + 0.6) * r * 0.97, y = sy + Math.sin(t + 0.6) * r * 0.97; t ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); ctx.lineWidth = A.lw(0.8); circ(ctx, sx, sy, 50); ctx.stroke(); });

  add('Insects', 'jar', 'Firefly jar', 'A mason jar holding fireflies, each with a glow ring, under stars and tall grass.',
    A => { const { ctx, rng } = A; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8);
      ctx.beginPath(); ctx.moveTo(62, 66); ctx.bezierCurveTo(46, 76, 44, 96, 44, 110); ctx.lineTo(44, 170); ctx.quadraticCurveTo(44, 184, 58, 184); ctx.lineTo(142, 184); ctx.quadraticCurveTo(156, 184, 156, 170); ctx.lineTo(156, 110); ctx.bezierCurveTo(156, 96, 154, 76, 138, 66); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.roundRect(60, 44, 80, 22, 3); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.9); for (let k = 0; k < 8; k++) line(ctx, 66 + k * 9.6, 46, 66 + k * 9.6, 64); for (let k = 0; k < 3; k++) line(ctx, 62, 70 + k * 3.6, 138, 70 + k * 3.6);
      ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.moveTo(52, 100); ctx.quadraticCurveTo(50, 140, 52, 172); ctx.stroke();
      for (let k = 0; k < 7; k++) { const x = 62 + rng() * 76, y = 96 + rng() * 74; ctx.lineWidth = A.lw(1.0); circ(ctx, x, y, 7); ctx.stroke(); ctx.lineWidth = A.lw(1.2); ctx.beginPath(); ctx.ellipse(x, y, 2.2, 3.6, 0.5, 0, TAU); ctx.stroke(); line(ctx, x - 1, y - 2, x - 5, y - 5); line(ctx, x + 1, y - 2, x + 5, y - 6); }
      for (let k = 0; k < 12; k++) { const x = rng() * 200, y = 20 + rng() * 150; if (x > 40 && x < 160 && y > 40) continue; circ(ctx, x, y, 3.4); ctx.lineWidth = A.lw(0.9); ctx.stroke(); circ(ctx, x, y, 1.2); ctx.stroke(); }
      ctx.lineWidth = A.lw(0.9); for (let k = 0; k < 40; k++) { const x = rng() * 200; ctx.beginPath(); ctx.moveTo(x, 198); ctx.quadraticCurveTo(x + (rng() - 0.5) * 10, 180, x + (rng() - 0.5) * 18, 160 - rng() * 14); ctx.stroke(); } for (let k = 0; k < 12; k++) star(ctx, rng() * 200, rng() * 30, 1.3 + rng() * 1.4); });

  add('Insects', 'ants', 'Ant trail', 'A winding line of ants carrying a leaf piece, each ant turned along the path.',
    A => { const { ctx, rng } = A, path = t => [14 + t * 172, 100 + 62 * Math.sin(t * 6.4 - 0.4) * (1 - t * 0.2)], tan = t => { const a = path(t - 0.004), b = path(t + 0.004); return Math.atan2(b[1] - a[1], b[0] - a[0]); };
      ctx.lineWidth = A.lw(0.8); ctx.setLineDash([2, 4]); ctx.beginPath(); for (let t = 0; t <= 1; t += 0.005) { const p = path(t); t ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); } ctx.stroke(); ctx.setLineDash([]);
      for (let k = 11; k >= 0; k--) { const t = 0.05 + k * 0.078, p = path(t), a = tan(t), sc = 0.9 + 0.1 * Math.sin(k); ctx.save(); ctx.translate(p[0] + (k % 2 ? 6 : -6) * Math.sin(a), p[1] - (k % 2 ? 6 : -6) * Math.cos(a)); ctx.rotate(a); ctx.scale(sc, sc); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.1);
        for (const s of [-1, 1]) for (let q = 0; q < 3; q++) { const x = -2 + q * 4; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + (q - 1) * 3, s * 7); ctx.lineTo(x + (q - 1) * 5, s * 11); ctx.stroke(); }
        ctx.beginPath(); ctx.ellipse(-9, 0, 6, 4, 0, 0, TAU); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.ellipse(0, 0, 3.4, 2.6, 0, 0, TAU); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.ellipse(8, 0, 3.6, 3.2, 0, 0, TAU); ctx.fill(); ctx.stroke();
        for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(11, s * 1.4); ctx.lineTo(15, s * 3); ctx.lineTo(18, s * 1); ctx.stroke(); } if (k === 3 || k === 8) { ctx.beginPath(); ctx.moveTo(14, -3); ctx.bezierCurveTo(20, -14, 34, -12, 32, -2); ctx.bezierCurveTo(26, 0, 18, 0, 14, -3); ctx.fill(); ctx.stroke(); } ctx.restore(); } });

  /* ================= DESERT ================= */
  add('Desert', 'saguaro', 'Saguaro', 'Three saguaro cacti of different heights with arms, ribs, a low sun and far mesas.',
    A => { const { ctx } = A; sun(A, 150, 50, 16);
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.2); ctx.beginPath(); ctx.moveTo(0, 126); for (let x = 0; x <= 200; x += 4) ctx.lineTo(x, 126 - (x % 56 < 28 ? 12 : 0) - 4 * Math.sin(x * 0.2)); ctx.lineTo(200, 160); ctx.lineTo(0, 160); ctx.closePath(); ctx.fill(); ctx.stroke();
      const cac = (x, y, h, arms) => { tube(A, 16, () => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h); }); arms.forEach(([dy, s, up, out]) => { tube(A, 11, () => { ctx.beginPath(); ctx.moveTo(x, y - dy); ctx.lineTo(x + s * out, y - dy); ctx.lineTo(x + s * out, y - dy - up); }); ctx.lineWidth = A.lw(0.7); line(ctx, x + s * out, y - dy - 3, x + s * out, y - dy - up + 3); }); ctx.lineWidth = A.lw(0.7); line(ctx, x, y - 4, x, y - h + 4); line(ctx, x - 3.4, y - 6, x - 3.4, y - h + 6); line(ctx, x + 3.4, y - 6, x + 3.4, y - h + 6); };
      cac(40, 196, 110, [[50, -1, 36, 22], [64, 1, 30, 20]]); cac(110, 186, 80, [[34, 1, 26, 18]]); cac(168, 196, 96, [[44, -1, 28, 20]]);
      ctx.lineWidth = A.lw(0.9); for (let k = 0; k < 30; k++) { const x = (k * 37) % 200; line(ctx, x, 198, x + 5, 198); } line(ctx, 0, 196, 200, 196); });

  add('Desert', 'dunes', 'Dunes', 'Seven sand ridges with wind-ripple hatching on their sheltered faces, a hot low sun.',
    A => { const { ctx, rng } = A, ox = rng() * 20; sun(A, 140, 40, 14);
      for (let l = 0; l < 7; l++) { const base = 70 + l * 19, amp = 10 + l * 3; ctx.fillStyle = A.bg; ctx.beginPath(); ctx.moveTo(-2, 205); const ys = []; for (let x = -2; x <= 202; x += 2) { const y = base - amp * (0.5 + 0.5 * Math.sin(x * 0.03 + l * 1.7 + ox)) - amp * 0.5 * Math.sin(x * 0.011 + l); ys.push([x, y]); ctx.lineTo(x, y); } ctx.lineTo(202, 205); ctx.closePath(); ctx.fill(); ctx.lineWidth = A.lw(1.4); ctx.stroke();
        ctx.lineWidth = A.lw(0.7); for (let i = 3; i < ys.length - 3; i += 2) { const slope = ys[i + 1][1] - ys[i - 1][1]; if (slope > 0.9) { const x = ys[i][0], y = ys[i][1]; for (let q = 1; q < 4; q++) line(ctx, x, y + q * 3, x - 4, y + q * 3 + 2.4); } } } });

  add('Desert', 'mesa', 'Mesa country', 'Three flat-topped buttes with horizontal strata, a big sun, scattered boulders.',
    A => { const { ctx, rng } = A; sun(A, 100, 70, 30);
      const bt = (x, w, top, bot) => { ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6); poly(ctx, [[x - w * 0.34, top], [x + w * 0.34, top], [x + w * 0.4, top + 10], [x + w * 0.5, top + 20], [x + w * 0.58, bot], [x - w * 0.58, bot], [x - w * 0.5, top + 20], [x - w * 0.4, top + 10]]); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.8); for (let y = top + 6, k = 0; y < bot; y += 6 + (k % 3) * 2, k++) { const t = (y - top) / (bot - top), hw = w * (0.34 + 0.24 * t) - 2; line(ctx, x - hw, y, x + hw, y); } for (let k = -2; k <= 2; k++) line(ctx, x + k * w * 0.1, top + 2, x + k * w * 0.12, top + (bot - top) * 0.4); };
      bt(40, 70, 100, 170); bt(150, 90, 84, 170); bt(98, 50, 116, 170);
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.2); ctx.beginPath(); ctx.moveTo(-2, 170); for (let x = -2; x <= 202; x += 4) ctx.lineTo(x, 170 + 6 * Math.sin(x * 0.07)); ctx.lineTo(202, 205); ctx.lineTo(-2, 205); ctx.closePath(); ctx.fill(); ctx.stroke();
      for (let k = 0; k < 8; k++) { const x = 8 + rng() * 184, y = 178 + rng() * 16, r = 3 + rng() * 6; ctx.beginPath(); ctx.ellipse(x, y, r * 1.4, r, 0, Math.PI, 0); ctx.closePath(); ctx.stroke(); } });

  add('Desert', 'agave', 'Agave', 'An agave rosette from above: three rings of spined leaves around a tight central spear.',
    A => { const { ctx } = A, cx = 100, cy = 100;
      const ring = (n, r0, L, w, rot) => { for (let k = 0; k < n; k++) { const a = rot + k * TAU / n; ctx.save(); ctx.translate(cx, cy); ctx.rotate(a); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.4); ctx.beginPath(); ctx.moveTo(r0, 0); ctx.bezierCurveTo(r0 + L * 0.3, -w, r0 + L * 0.8, -w * 0.9, r0 + L, 0); ctx.bezierCurveTo(r0 + L * 0.8, w * 0.9, r0 + L * 0.3, w, r0, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.8); line(ctx, r0 + 2, 0, r0 + L * 0.92, 0); for (let q = 1; q < 6; q++) { const x = r0 + L * (0.15 + q * 0.14), y = w * (0.9 - Math.abs(q - 2.5) * 0.1); line(ctx, x, -y * 0.9, x + 2.4, -y * 0.9 - 2.4); line(ctx, x, y * 0.9, x + 2.4, y * 0.9 + 2.4); } ctx.restore(); } };
      ring(10, 12, 84, 13, 0); ring(8, 8, 64, 11, 0.4); ring(6, 4, 44, 8.5, 0.2); ring(5, 0, 26, 5.5, 0.6); });

  add('Desert', 'skull', 'Cow skull', 'A bleached skull with sweeping horns, eye sockets, nasal cavity and a crack.',
    A => { const { ctx } = A, cx = 100;
      for (const s of [-1, 1]) tube(A, 10, () => { ctx.beginPath(); ctx.moveTo(cx + s * 30, 58); ctx.bezierCurveTo(cx + s * 60, 62, cx + s * 84, 56, cx + s * 90, 28); ctx.bezierCurveTo(cx + s * 92, 22, cx + s * 90, 20, cx + s * 86, 16); });
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8); ctx.beginPath(); ctx.moveTo(cx - 36, 56); ctx.bezierCurveTo(cx - 40, 90, cx - 30, 100, cx - 24, 124); ctx.bezierCurveTo(cx - 22, 150, cx - 18, 176, cx - 12, 186); ctx.lineTo(cx + 12, 186); ctx.bezierCurveTo(cx + 18, 176, cx + 22, 150, cx + 24, 124); ctx.bezierCurveTo(cx + 30, 100, cx + 40, 90, cx + 36, 56); ctx.bezierCurveTo(cx + 20, 46, cx - 20, 46, cx - 36, 56); ctx.closePath(); ctx.fill(); ctx.stroke();
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.ellipse(cx + s * 20, 100, 9, 12, s * -0.3, 0, TAU); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.ellipse(cx + s * 8, 158, 4, 7, s * 0.2, 0, TAU); ctx.stroke(); }
      ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.moveTo(cx, 52); ctx.lineTo(cx - 2, 70); ctx.lineTo(cx + 3, 84); ctx.lineTo(cx - 1, 96); ctx.stroke(); for (let k = 0; k < 5; k++) line(ctx, cx - 10 + k * 5, 176, cx - 10 + k * 5, 184); ctx.beginPath(); ctx.moveTo(cx - 24, 124); ctx.quadraticCurveTo(cx, 114, cx + 24, 124); ctx.stroke(); });

  add('Desert', 'rattler', 'Rattlesnake', 'A coiled rattlesnake with diamond markings, raised head, forked tongue and rattle.',
    A => { const { ctx } = A, cx = 100, cy = 126, pts = [];
      for (let t = 0; t <= 3.2 * TAU; t += 0.06) { const r = 74 - t * 3.6; pts.push([cx + Math.cos(t + 0.4) * r * 1.0, cy + Math.sin(t + 0.4) * r * 0.62, t]); }
      tube(A, 15, () => { ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); });
      const last = pts[pts.length - 1]; tube(A, 13, () => { ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.bezierCurveTo(last[0] + 10, last[1] - 20, cx + 20, 60, cx - 4, 44); });
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6); ctx.beginPath(); ctx.ellipse(cx - 6, 36, 14, 10, -0.4, 0, TAU); ctx.fill(); ctx.stroke(); circ(ctx, cx - 4, 33, 1.8); ctx.stroke(); ctx.lineWidth = A.lw(1.1); ctx.beginPath(); ctx.moveTo(cx - 18, 40); ctx.lineTo(cx - 32, 46); ctx.lineTo(cx - 38, 42); ctx.moveTo(cx - 32, 46); ctx.lineTo(cx - 38, 50); ctx.stroke();
      ctx.lineWidth = A.lw(1.0); for (let i = 6; i < pts.length - 4; i += 6) { const p = pts[i], q = pts[i + 1], a = Math.atan2(q[1] - p[1], q[0] - p[0]); ctx.save(); ctx.translate(p[0], p[1]); ctx.rotate(a); poly(ctx, [[-3, 0], [0, -2.6], [3, 0], [0, 2.6]]); ctx.stroke(); ctx.restore(); }
      const p0 = pts[0]; for (let k = 0; k < 4; k++) { ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.2); ctx.beginPath(); ctx.ellipse(p0[0] + 5 + k * 5.4, p0[1] - 6 - k * 1.2, 3.4 + k * 0.5, 2.4 + k * 0.4, 0.3, 0, TAU); ctx.fill(); ctx.stroke(); } });

  add('Desert', 'scorpion', 'Scorpion', 'A scorpion from above: pincers, segmented body, eight legs and a tail arched overhead.',
    A => { const { ctx } = A, cx = 100; ctx.fillStyle = A.bg;
      ctx.lineWidth = A.lw(1.4); for (const s of [-1, 1]) for (let k = 0; k < 4; k++) { const y = 98 + k * 12; ctx.beginPath(); ctx.moveTo(cx + s * 10, y); ctx.lineTo(cx + s * (34 + k * 2), y - 8 + k * 2); ctx.lineTo(cx + s * (54 + k * 4), y + 6 + k * 5); ctx.stroke(); }
      for (const s of [-1, 1]) { tube(A, 5, () => { ctx.beginPath(); ctx.moveTo(cx + s * 6, 82); ctx.quadraticCurveTo(cx + s * 24, 70, cx + s * 40, 62); }); ctx.beginPath(); ctx.moveTo(cx + s * 40, 62); ctx.bezierCurveTo(cx + s * 56, 38, cx + s * 70, 50, cx + s * 54, 70); ctx.bezierCurveTo(cx + s * 50, 70, cx + s * 46, 66, cx + s * 40, 62); ctx.fill(); ctx.lineWidth = A.lw(1.6); ctx.stroke(); ctx.beginPath(); ctx.moveTo(cx + s * 44, 58); ctx.bezierCurveTo(cx + s * 50, 38, cx + s * 66, 38, cx + s * 70, 50); ctx.stroke(); }
      ctx.lineWidth = A.lw(1.6); ctx.beginPath(); ctx.ellipse(cx, 92, 13, 14, 0, 0, TAU); ctx.fill(); ctx.stroke(); for (const s of [-1, 1]) circ(ctx, cx + s * 4, 86, 1.8); ctx.stroke(); ctx.beginPath(); ctx.ellipse(cx, 120, 14, 18, 0, 0, TAU); ctx.fill(); ctx.stroke(); line(ctx, cx - 12, 120, cx + 12, 120);
      for (let k = 0; k < 5; k++) { const y = 140 + k * 9; ctx.beginPath(); ctx.ellipse(cx, y, 8 - k * 0.8, 5, 0, 0, TAU); ctx.fill(); ctx.stroke(); }
      tube(A, 6, () => { ctx.beginPath(); ctx.moveTo(cx, 182); ctx.bezierCurveTo(cx, 200, cx + 40, 194, cx + 42, 150); ctx.bezierCurveTo(cx + 44, 120, cx + 28, 108, cx + 16, 124); }); ctx.beginPath(); ctx.moveTo(cx + 16, 124); ctx.bezierCurveTo(cx + 10, 132, cx + 10, 118, cx + 6, 112); ctx.fill(); ctx.lineWidth = A.lw(1.6); ctx.stroke(); });

  add('Desert', 'canyon', 'Canyon', 'A winding canyon in stepped contours, terraced walls dropping to a thin river.',
    A => { const { ctx, rng } = A, ox = rng() * 30;
      const cl = y => 100 + 36 * Math.sin(y * 0.034 + 0.6) + 14 * Math.sin(y * 0.09);
      const G = sampleField((x, y) => { const d = Math.abs(x - cl(y)); return Math.min(1, d / 70) + 0.18 * A.fbm(x * 0.03 + ox, y * 0.03, 3); }, A.step * 1.2);
      for (let k = 0; k < 11; k++) { const L = 0.05 + k * 0.09; ctx.lineWidth = A.lw(k % 4 === 0 ? 1.4 : 0.8); contourPath(ctx, G, L); }
      ctx.lineWidth = A.lw(1.6); ctx.beginPath(); for (let y = -2; y <= 202; y += 2) { const x = cl(y); y < 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y); } ctx.stroke(); });

  add('Desert', 'pear', 'Prickly pear', 'Branching oval pads covered in spine tufts, red fruit and flowers at the rims.',
    A => { const { ctx, rng } = A;
      const pad = (x, y, w, h, rot) => { ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6); ctx.beginPath(); ctx.ellipse(0, -h / 2, w / 2, h / 2, 0, 0, TAU); ctx.fill(); ctx.stroke(); ctx.save(); ctx.beginPath(); ctx.ellipse(0, -h / 2, w / 2 - 1, h / 2 - 1, 0, 0, TAU); ctx.clip(); ctx.lineWidth = A.lw(0.8); for (let r = 0; r < h / 7; r++) for (let c = 0; c < w / 7; c++) { const px = -w / 2 + 4 + c * 7 + (r & 1 ? 3.5 : 0), py = -h + 4 + r * 7; star(ctx, px, py, 1.5); } ctx.restore(); ctx.restore(); return [x + Math.sin(rot) * h, y - Math.cos(rot) * h]; };
      const grow = (x, y, rot, w, h, d) => { const [ex, ey] = pad(x, y, w, h, rot); if (d >= 3) { if (d === 3) { for (let k = 0; k < 2; k++) { ctx.lineWidth = A.lw(1.2); circ(ctx, ex + (k - 0.5) * 12, ey + 2, 4.6); ctx.stroke(); } } return; } const n = d === 0 ? 3 : 2; for (let k = 0; k < n; k++) grow(ex, ey, rot + (k - (n - 1) / 2) * (0.9 + rng() * 0.3), w * 0.86, h * 0.86, d + 1); if (d === 2) { ctx.lineWidth = A.lw(1.2); circ(ctx, ex, ey, 3.4); ctx.stroke(); } };
      grow(100, 200, 0, 44, 52, 0); ctx.lineWidth = A.lw(0.9); for (let k = 0; k < 26; k++) { const x = rng() * 200; line(ctx, x, 197, x + 4, 197); } });

  add('Desert', 'oasis', 'Oasis', 'Three curved palms, a still pond with reflected fronds, and dunes behind a pale sun.',
    A => { const { ctx, rng } = A; sun(A, 150, 36, 12);
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.2); ctx.beginPath(); ctx.moveTo(-2, 118); for (let x = -2; x <= 202; x += 4) ctx.lineTo(x, 118 - 14 * (0.5 + 0.5 * Math.sin(x * 0.034 + 1))); ctx.lineTo(202, 134); ctx.lineTo(-2, 134); ctx.closePath(); ctx.fill(); ctx.stroke();
      const palm = (x, y, lean, h) => { const top = [x + lean, y - h]; tube(A, 7, () => { ctx.beginPath(); ctx.moveTo(x, y); ctx.quadraticCurveTo(x + lean * 0.1, y - h * 0.6, top[0], top[1]); }); ctx.lineWidth = A.lw(0.8); for (let k = 1; k < 9; k++) { const t = k / 9, px = x + (top[0] - x) * t * t * 0.9 + 0, py = y - h * t; line(ctx, px - 3, py, px + 3, py + 1); }
        for (let k = 0; k < 9; k++) { const a = -Math.PI + (k + 0.5) * Math.PI / 9, L = 32 + (k % 2) * 6; ctx.lineWidth = A.lw(1.2); ctx.beginPath(); ctx.moveTo(top[0], top[1]); ctx.quadraticCurveTo(top[0] + Math.cos(a) * L * 0.6, top[1] + Math.sin(a) * L * 0.9 - 6, top[0] + Math.cos(a) * L, top[1] + Math.sin(a) * L * 0.5 + 16); ctx.stroke(); ctx.lineWidth = A.lw(0.7); for (let q = 1; q < 6; q++) { const t = q / 6, px = top[0] + Math.cos(a) * L * t, py = top[1] + (Math.sin(a) * L * 0.9 - 6) * 2 * t * (1 - t) + (Math.sin(a) * L * 0.5 + 16) * t * t; line(ctx, px, py, px + Math.cos(a) * 3, py + 6); line(ctx, px, py, px + Math.cos(a) * 3 - 5 * Math.sign(Math.cos(a) || 1) * 0.0, py - 5); } } };
      ctx.lineWidth = A.lw(1.4); ctx.beginPath(); ctx.ellipse(100, 160, 90, 26, 0, 0, TAU); ctx.stroke(); ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 6; k++) { const y = 148 + k * 7; ctx.beginPath(); for (let x = 30; x <= 170; x += 3) { const hw = Math.sqrt(Math.max(0, 1 - ((y - 160) / 26) ** 2)) * 88; if (Math.abs(x - 100) < hw && A.fbm(x * 0.1, k * 2, 2) > 0.36) ctx.lineTo(x, y); else ctx.moveTo(x, y); } ctx.stroke(); }
      palm(46, 150, -14, 78); palm(160, 152, 18, 92); palm(106, 144, 6, 64); });
})();
/* Set 10: Dogs, Cities. */
(function () {
  const P = PBArt, D = P.designs, { TAU } = P, W = 200;
  const add = (group, id, name, note, draw, meta) => D.push(Object.assign({ group, id, name, note, draw }, meta || {}));
  const circ = (c, x, y, r) => { c.beginPath(); c.arc(x, y, r, 0, TAU); };
  const poly = (c, pts) => { c.beginPath(); pts.forEach((p, i) => i ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])); c.closePath(); };
  const line = (c, x1, y1, x2, y2) => { c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke(); };
  const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
  const star = (c, x, y, s) => { c.beginPath(); c.moveTo(x - s, y); c.lineTo(x + s, y); c.moveTo(x, y - s); c.lineTo(x, y + s); c.stroke(); };
  const tube = (A, w, path) => { const { ctx } = A; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = A.lw(w); ctx.strokeStyle = A.ink; path(); ctx.stroke(); ctx.lineWidth = Math.max(A.lw(0.8), A.lw(w) - 2.8); ctx.strokeStyle = A.bg; path(); ctx.stroke(); ctx.strokeStyle = A.ink; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter'; };
  const union = (A, circles, w) => { const { ctx } = A; ctx.fillStyle = A.ink; circles.forEach(([x, y, r]) => { circ(ctx, x, y, r + w / 2); ctx.fill(); }); ctx.fillStyle = A.bg; circles.forEach(([x, y, r]) => { circ(ctx, x, y, Math.max(0.1, r - w / 2)); ctx.fill(); }); A.lw(w); };
  const paw = (A, x, y, s, rot) => { const { ctx } = A; ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.scale(s, s); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.4) / s;
    ctx.beginPath(); ctx.moveTo(0, -3); ctx.bezierCurveTo(-8, -3, -11, 6, -6, 10); ctx.bezierCurveTo(-2, 13, 2, 13, 6, 10); ctx.bezierCurveTo(11, 6, 8, -3, 0, -3); ctx.fill(); ctx.stroke();
    [[-9, -8, -0.4], [-3.4, -13, -0.12], [3.4, -13, 0.12], [9, -8, 0.4]].forEach(([tx, ty, a]) => { ctx.beginPath(); ctx.ellipse(tx, ty, 3, 4, a, 0, TAU); ctx.fill(); ctx.stroke(); }); ctx.restore(); };
  const bone = (A, x, y, L, rot) => { const { ctx } = A; ctx.save(); ctx.translate(x, y); ctx.rotate(rot); const r = L * 0.13, h = L / 2 - r * 1.2, cs = []; for (const s of [-1, 1]) { cs.push([s * h, -r * 0.85, r], [s * h, r * 0.85, r]); } const w = A.lw(1.6); ctx.fillStyle = A.ink; cs.forEach(([cx, cy, rad]) => { circ(ctx, cx, cy, rad + w / 2); ctx.fill(); }); ctx.fillRect(-h, -r * 0.52 - w / 2, 2 * h, r * 1.04 + w); ctx.fillStyle = A.bg; cs.forEach(([cx, cy, rad]) => { circ(ctx, cx, cy, Math.max(0.1, rad - w / 2)); ctx.fill(); }); ctx.fillRect(-h - 1, -r * 0.52 + w / 2, 2 * h + 2, r * 1.04 - w); ctx.restore(); };

  /* ================= DOGS ================= */
  add('Dogs', 'pawtrail', 'Paw trail', 'Fourteen paw prints padding across the plate in a gentle S, left and right alternating.',
    A => { const { ctx } = A; const f = t => [16 + t * 168, 100 + 56 * Math.sin(t * 5.2)], an = t => { const a = f(t - 0.01), b = f(t + 0.01); return Math.atan2(b[1] - a[1], b[0] - a[0]) + Math.PI / 2; };
      for (let k = 0; k < 14; k++) { const t = 0.04 + k * 0.071, p = f(t), a = an(t), o = (k % 2 ? 1 : -1) * 7; paw(A, p[0] + Math.cos(a) * o, p[1] + Math.sin(a) * o, 0.62, a); } });

  add('Dogs', 'bones', 'Bones', 'Twenty bones on a loose grid, each turned a different way, ends knobbed.',
    A => { const { ctx, rng } = A; for (let r = 0; r < 5; r++) for (let c = 0; c < 5; c++) bone(A, 20 + c * 40 + (r & 1 ? 0 : 0), 20 + r * 40, 34 + rng() * 6, rng() * Math.PI); });

  add('Dogs', 'bowl', 'Food bowl', 'A dog bowl from the front with kibble, a paw on its side and a bone label.',
    A => { const { ctx, rng } = A; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8);
      ctx.beginPath(); ctx.moveTo(28, 100); ctx.bezierCurveTo(32, 160, 60, 176, 100, 176); ctx.bezierCurveTo(140, 176, 168, 160, 172, 100); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(100, 100, 72, 18, 0, 0, TAU); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.ellipse(100, 100, 64, 13, 0, 0, TAU); ctx.stroke();
      for (let k = 0; k < 34; k++) { const a = rng() * TAU, d = Math.sqrt(rng()), x = 100 + Math.cos(a) * 58 * d, y = 98 + Math.sin(a) * 9 * d - (1 - d) * 9; ctx.lineWidth = A.lw(1.2); circ(ctx, x, y, 3.2 + rng() * 2); ctx.stroke(); }
      for (let k = 0; k < 9; k++) { const x = 40 + rng() * 120, y = 14 + rng() * 52; ctx.lineWidth = A.lw(1.2); circ(ctx, x, y, 3.2 + rng() * 2); ctx.stroke(); }
      paw(A, 100, 150, 0.95, 0); ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 4; k++) { ctx.beginPath(); ctx.ellipse(100, 176 + 2 * k, 70 - k * 8, 4 + k, 0, 0, Math.PI); ctx.stroke(); } });

  add('Dogs', 'doghead', 'Dog portrait', 'A friendly dog face front-on: floppy ears, eyes, nose, tongue and a collar tag.',
    A => { const { ctx } = A, cx = 100; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8);
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.moveTo(cx + s * 40, 40); ctx.bezierCurveTo(cx + s * 76, 28, cx + s * 92, 80, cx + s * 80, 130); ctx.bezierCurveTo(cx + s * 70, 142, cx + s * 52, 120, cx + s * 44, 100); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.moveTo(cx + s * 58, 56); ctx.quadraticCurveTo(cx + s * 74, 86, cx + s * 70, 116); ctx.stroke(); ctx.lineWidth = A.lw(1.8); }
      ctx.beginPath(); ctx.moveTo(cx - 44, 62); ctx.bezierCurveTo(cx - 48, 24, cx + 48, 24, cx + 44, 62); ctx.bezierCurveTo(cx + 50, 100, cx + 40, 150, cx + 20, 160); ctx.lineTo(cx - 20, 160); ctx.bezierCurveTo(cx - 40, 150, cx - 50, 100, cx - 44, 62); ctx.closePath(); ctx.fill(); ctx.stroke();
      for (const s of [-1, 1]) { circ(ctx, cx + s * 20, 80, 7); ctx.stroke(); ctx.fillStyle = A.ink; circ(ctx, cx + s * 20, 80, 4); ctx.fill(); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.2); ctx.beginPath(); ctx.moveTo(cx + s * 30, 66); ctx.quadraticCurveTo(cx + s * 22, 60, cx + s * 12, 66); ctx.stroke(); ctx.lineWidth = A.lw(1.8); }
      ctx.beginPath(); ctx.ellipse(cx, 120, 24, 16, 0, 0, TAU); ctx.stroke(); ctx.fillStyle = A.ink; ctx.beginPath(); ctx.moveTo(cx - 11, 112); ctx.quadraticCurveTo(cx, 106, cx + 11, 112); ctx.quadraticCurveTo(cx + 8, 124, cx, 126); ctx.quadraticCurveTo(cx - 8, 124, cx - 11, 112); ctx.fill(); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.2); line(ctx, cx, 126, cx, 138); ctx.beginPath(); ctx.moveTo(cx, 138); ctx.quadraticCurveTo(cx - 14, 142, cx - 18, 132); ctx.moveTo(cx, 138); ctx.quadraticCurveTo(cx + 14, 142, cx + 18, 132); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx - 8, 142); ctx.quadraticCurveTo(cx - 8, 160, cx, 162); ctx.quadraticCurveTo(cx + 8, 160, cx + 8, 142); ctx.fill(); ctx.stroke(); line(ctx, cx, 144, cx, 156);
      ctx.lineWidth = A.lw(4.8); ctx.beginPath(); ctx.moveTo(cx - 30, 168); ctx.quadraticCurveTo(cx, 180, cx + 30, 168); ctx.stroke(); ctx.strokeStyle = A.bg; ctx.lineWidth = A.lw(4.8) - 2.6; ctx.stroke(); ctx.strokeStyle = A.ink; bone(A, cx, 188, 22, 0); });

  add('Dogs', 'doghouse', 'Dog house', 'A gabled dog house with shingled roof, arched door, name board and bone sign.',
    A => { const { ctx } = A; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8);
      rr(ctx, 30, 92, 140, 84, 0); ctx.fill(); ctx.stroke(); poly(ctx, [[18, 96], [100, 30], [182, 96]]); ctx.fill(); ctx.stroke(); poly(ctx, [[30, 92], [100, 40], [170, 92]]); ctx.stroke();
      ctx.lineWidth = A.lw(0.8); for (let r = 0; r < 5; r++) for (let c = 0; c < 8; c++) { const y = 94 - r * 11, hw = 70 * (y - 30) / 66 + 4; if (hw < 6) continue; const x = 100 - hw + c * (2 * hw / 8) + (r & 1 ? hw / 8 : 0); ctx.beginPath(); ctx.arc(x, y - 2, hw / 8, 0, Math.PI); ctx.stroke(); }
      ctx.lineWidth = A.lw(1.8); ctx.beginPath(); ctx.moveTo(78, 176); ctx.lineTo(78, 130); ctx.arc(100, 130, 22, Math.PI, 0); ctx.lineTo(122, 176); ctx.stroke(); ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.moveTo(84, 176); ctx.lineTo(84, 130); ctx.arc(100, 130, 16, Math.PI, 0); ctx.lineTo(116, 176); ctx.stroke();
      ctx.lineWidth = A.lw(0.9); for (let k = 0; k < 8; k++) line(ctx, 36 + k * 17, 96, 36 + k * 17, 176); bone(A, 100, 64, 24, 0); rr(ctx, 128, 140, 36, 14, 2); ctx.stroke(); line(ctx, 132, 147, 160, 147); line(ctx, 60, 176, 36, 190); ctx.lineWidth = A.lw(1.4); line(ctx, 0, 176, 200, 176); for (let k = 0; k < 30; k++) { const x = 6 + k * 6.6; line(ctx, x, 190, x + 2, 183); } });

  add('Dogs', 'fetch', 'Fetch', 'A tennis ball, a flying disc and a stick, with dashed throw arcs and motion lines.',
    A => { const { ctx, rng } = A; ctx.setLineDash([3, 4]); ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.moveTo(10, 190); ctx.bezierCurveTo(40, 40, 120, 10, 180, 60); ctx.stroke(); ctx.beginPath(); ctx.moveTo(20, 196); ctx.bezierCurveTo(60, 80, 130, 50, 190, 100); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8); circ(ctx, 70, 120, 40); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(1.4); ctx.beginPath(); ctx.arc(30, 96, 34, -0.6, 0.9); ctx.stroke(); ctx.beginPath(); ctx.arc(112, 146, 34, Math.PI - 0.6, Math.PI + 0.9); ctx.stroke(); ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 24; k++) { const a = rng() * TAU, d = 10 + rng() * 26; circ(ctx, 70 + Math.cos(a) * d, 120 + Math.sin(a) * d, 0.7); ctx.stroke(); }
      ctx.save(); ctx.translate(142, 54); ctx.rotate(-0.25); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6); ctx.beginPath(); ctx.ellipse(0, 0, 40, 12, 0, 0, TAU); ctx.fill(); ctx.stroke(); for (const f of [0.78, 0.55, 0.3]) { ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.ellipse(0, -1, 40 * f, 12 * f, 0, 0, TAU); ctx.stroke(); } ctx.beginPath(); ctx.ellipse(0, 6, 40, 10, 0, 0.1, Math.PI - 0.1); ctx.stroke(); ctx.restore();
      ctx.lineCap = 'round'; ctx.lineWidth = A.lw(6); ctx.beginPath(); ctx.moveTo(110, 186); ctx.lineTo(190, 160); ctx.stroke(); ctx.strokeStyle = A.bg; ctx.lineWidth = A.lw(6) - 2.8; ctx.stroke(); ctx.strokeStyle = A.ink; ctx.lineCap = 'butt'; ctx.lineWidth = A.lw(1.6); line(ctx, 138, 177, 154, 154); line(ctx, 160, 168, 176, 150); line(ctx, 126, 181, 120, 164);
      ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 5; k++) line(ctx, 18 + k * 4, 20 + k * 9, 38 + k * 4, 20 + k * 9); });

  add('Dogs', 'collar', 'Collar & tag', 'A stitched leather collar with buckle and ring, and a bone-shaped ID tag hanging.',
    A => { const { ctx } = A, cx = 100, cy = 78; tube(A, 16, () => { ctx.beginPath(); ctx.arc(cx, cy, 58, 0, TAU); });
      ctx.lineWidth = A.lw(0.8); ctx.setLineDash([3, 2.5]); circ(ctx, cx, cy, 62); ctx.stroke(); circ(ctx, cx, cy, 54); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6); rr(ctx, cx - 14, cy - 66, 28, 18, 3); ctx.fill(); ctx.stroke(); line(ctx, cx - 5, cy - 60, cx + 5, cy - 60); line(ctx, cx - 5, cy - 54, cx + 5, cy - 54);
      for (let k = 0; k < 5; k++) { circ(ctx, cx - 70 + 1 + 0, cy - 14 + k * 0, 0.01); } ctx.lineWidth = A.lw(2.2); circ(ctx, cx, cy + 58, 7); ctx.stroke(); ctx.lineWidth = A.lw(1.2); circ(ctx, cx, cy + 69, 4); ctx.stroke();
      ctx.save(); ctx.translate(cx, 168); bone(A, 0, 0, 56, 0); ctx.lineWidth = A.lw(1.2); line(ctx, -14, -2, 14, -2); line(ctx, -10, 5, 10, 5); ctx.restore(); });

  add('Dogs', 'hydrant', 'Fire hydrant', 'A hydrant with domed cap, chained side caps and bolts, curb and sidewalk lines.',
    A => { const { ctx } = A; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8);
      for (const s of [-1, 1]) { rr(ctx, 100 + s * 36 - (s > 0 ? 0 : 14), 90, 14, 28, 3); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.ellipse(100 + s * 52, 104, 4, 16, 0, 0, TAU); ctx.fill(); ctx.stroke(); circ(ctx, 100 + s * 52, 104, 0.01); ctx.lineWidth = A.lw(0.9); line(ctx, 100 + s * 48, 104, 100 + s * 56, 104); ctx.lineWidth = A.lw(1.8); }
      ctx.beginPath(); ctx.moveTo(70, 176); ctx.lineTo(74, 126); ctx.lineTo(70, 62); ctx.arc(100, 62, 30, Math.PI, 0); ctx.lineTo(126, 126); ctx.lineTo(130, 176); ctx.closePath(); ctx.fill(); ctx.stroke(); rr(ctx, 64, 62, 72, 8, 2); ctx.fill(); ctx.stroke(); rr(ctx, 70, 120, 60, 7, 2); ctx.fill(); ctx.stroke(); rr(ctx, 60, 172, 80, 10, 2); ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(100, 40, 20, Math.PI, 0); ctx.closePath(); ctx.fill(); ctx.stroke(); rr(ctx, 94, 12, 12, 12, 3); ctx.fill(); ctx.stroke(); circ(ctx, 100, 18, 2); ctx.stroke(); circ(ctx, 100, 75, 6); ctx.stroke(); ctx.lineWidth = A.lw(0.9); for (const x of [78, 122]) { circ(ctx, x, 177, 2); ctx.stroke(); } ctx.beginPath(); ctx.moveTo(60, 100); ctx.quadraticCurveTo(62, 116, 70, 124); ctx.stroke();
      ctx.lineWidth = A.lw(1.6); line(ctx, 0, 182, 200, 182); ctx.lineWidth = A.lw(0.9); line(ctx, 0, 190, 200, 190); for (let k = 0; k < 14; k++) line(ctx, k * 15 + 8, 182, k * 15 + 2, 190); });

  add('Dogs', 'curled', 'Sleeping dog', 'A dog curled asleep on a round bed, tail wrapped around, one ear flopped over.',
    A => { const { ctx } = A, cx = 100, cy = 104; ctx.lineWidth = A.lw(1.8); circ(ctx, cx, cy, 94); ctx.stroke(); ctx.setLineDash([4, 3]); ctx.lineWidth = A.lw(0.9); circ(ctx, cx, cy, 88); ctx.stroke(); ctx.setLineDash([]); circ(ctx, cx, cy, 80); ctx.stroke();
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8); ctx.beginPath(); ctx.ellipse(cx + 8, cy - 4, 54, 38, 0.2, 0, TAU); ctx.fill(); ctx.stroke();
      ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 10; k++) { ctx.beginPath(); ctx.ellipse(cx + 8, cy - 4, 46 - k * 3.6, 32 - k * 2.4, 0.2, 3.5, 5.7); ctx.stroke(); }
      tube(A, 9, () => { ctx.beginPath(); ctx.arc(cx + 8, cy - 4, 60, 0.9, 2.5); });
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8); ctx.beginPath(); ctx.ellipse(cx - 40, cy + 22, 22, 18, 0.4, 0, TAU); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.ellipse(cx - 60, cy + 24, 10, 8, 0.4, 0, TAU); ctx.fill(); ctx.stroke(); circ(ctx, cx - 68, cy + 26, 2); ctx.stroke(); ctx.lineWidth = A.lw(1.2); ctx.beginPath(); ctx.arc(cx - 46, cy + 18, 5, 0.1, 2.6); ctx.stroke();
      ctx.lineWidth = A.lw(1.8); ctx.beginPath(); ctx.moveTo(cx - 34, cy + 8); ctx.bezierCurveTo(cx - 20, cy - 6, cx - 2, cy + 6, cx - 14, cy + 22); ctx.fill(); ctx.stroke();
      for (const [x, y] of [[cx - 22, cy + 46], [cx - 4, cy + 50]]) { ctx.beginPath(); ctx.ellipse(x, y, 11, 6, 0.1, 0, TAU); ctx.fill(); ctx.stroke(); } bone(A, cx + 56, cy + 62, 26, -0.5); });

  add('Dogs', 'treats', 'Biscuits', 'A four by four grid of dog biscuits: bones, rounds, stars and hearts with edge dots.',
    A => { const { ctx } = A, c = 48;
      for (let r = 0; r < 4; r++) for (let q = 0; q < 4; q++) { const x = 8 + q * c + c / 2 - 4, y = 8 + r * c + c / 2 - 4, k = (r + q) % 4; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.4);
        if (k === 0) { bone(A, x, y, 38, (r - q) * 0.3); } else if (k === 1) { circ(ctx, x, y, 17); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.8); circ(ctx, x, y, 12); ctx.stroke(); for (let i = 0; i < 7; i++) { const a = i * TAU / 7; circ(ctx, x + Math.cos(a) * 7, y + Math.sin(a) * 7, 0.9); ctx.stroke(); } }
        else if (k === 2) { ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = i * Math.PI / 5 - Math.PI / 2, rd = i % 2 ? 8 : 19; i ? ctx.lineTo(x + Math.cos(a) * rd, y + Math.sin(a) * rd) : ctx.moveTo(x + Math.cos(a) * rd, y + Math.sin(a) * rd); } ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.8); circ(ctx, x, y, 3); ctx.stroke(); }
        else { ctx.beginPath(); ctx.moveTo(x, y + 16); ctx.bezierCurveTo(x - 30, y - 4, x - 12, y - 24, x, y - 8); ctx.bezierCurveTo(x + 12, y - 24, x + 30, y - 4, x, y + 16); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.8); circ(ctx, x - 7, y - 3, 1.2); ctx.stroke(); circ(ctx, x + 7, y - 3, 1.2); ctx.stroke(); } } });

  /* ================= CITIES ================= */
  function windows(A, x, y, w, h, gx, gy, lit) { const { ctx, rng } = A; for (let yy = y + 4; yy < y + h - 4; yy += gy) for (let xx = x + 3; xx < x + w - 3; xx += gx) { if (rng() < lit) { ctx.fillStyle = A.ink; A.lw(gx * 0.5); ctx.fillRect(xx, yy, gx * 0.5, gy * 0.5); } else { ctx.lineWidth = A.lw(0.9); ctx.strokeRect(xx, yy, gx * 0.5, gy * 0.5); } } }
  add('Cities', 'skyline', 'Skyline', 'Two rows of towers with lit windows, antennas, a water tank and a quarter moon.',
    A => { const { ctx, rng } = A; ctx.lineWidth = A.lw(1.4); ctx.beginPath(); ctx.arc(160, 34, 14, 0.8, 5.6); ctx.stroke();
      const row = (base, hmin, hmax, wmin, wmax, lit) => { let x = -4; while (x < 200) { const w = wmin + rng() * (wmax - wmin), h = hmin + rng() * (hmax - hmin); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.4); ctx.fillRect(x, base - h, w, h); ctx.strokeRect(x, base - h, w, h); windows(A, x, base - h, w, h, 6, 7, lit); if (rng() < 0.4) { line(ctx, x + w / 2, base - h, x + w / 2, base - h - 12 - rng() * 14); } if (rng() < 0.2) { ctx.strokeRect(x + w * 0.2, base - h - 8, w * 0.6, 8); } x += w; } };
      row(130, 30, 80, 14, 24, 0.12); row(200, 50, 140, 16, 30, 0.2); });

  add('Cities', 'bridge', 'Suspension bridge', 'A suspension bridge: two towers, swept cables, hangers, deck and the water below.',
    A => { const { ctx } = A; ctx.lineWidth = A.lw(0.9); for (let k = 0; k < 10; k++) { const x = 10 + k * 20, h = 10 + (k * 37) % 24; ctx.strokeRect(x, 118 - h, 12, h); }
      ctx.lineWidth = A.lw(2.0); line(ctx, 0, 118, 200, 118); line(ctx, 0, 124, 200, 124);
      for (const x of [54, 146]) { ctx.lineWidth = A.lw(1.8); rr(ctx, x - 7, 30, 14, 100, 0); ctx.stroke(); ctx.lineWidth = A.lw(1.2); line(ctx, x - 7, 52, x + 7, 52); line(ctx, x - 7, 76, x + 7, 76); line(ctx, x - 7, 100, x + 7, 100); line(ctx, x - 7, 52, x + 7, 76); line(ctx, x + 7, 52, x - 7, 76); }
      const cab = (x0, y0, x1, y1, sag) => { ctx.beginPath(); for (let t = 0; t <= 1; t += 0.02) { const x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t + sag * 4 * t * (1 - t); t ? ctx.lineTo(x, y) : ctx.moveTo(x, y); } ctx.stroke(); };
      ctx.lineWidth = A.lw(1.4); cab(54, 32, 146, 32, 62); cab(-2, 118, 54, 32, 0); cab(146, 32, 202, 118, 0); ctx.lineWidth = A.lw(0.7); for (let x = 60; x < 146; x += 4.6) { const t = (x - 54) / 92, y = 32 + 62 * 4 * t * (1 - t) * 1; line(ctx, x, y, x, 118); } for (let x = 6; x < 54; x += 6) { const t = (x + 2) / 56; line(ctx, x, 118 - (118 - 32) * t, x, 118); } for (let x = 152; x < 200; x += 6) { const t = (x - 146) / 56; line(ctx, x, 32 + (118 - 32) * t, x, 118); }
      for (let k = 0; k < 14; k++) { const y = 134 + k * 4.8; ctx.lineWidth = A.lw(k % 2 ? 0.8 : 1.2); ctx.beginPath(); for (let x = -2; x <= 202; x += 2) { const yy = y + 1.4 * Math.sin(x * 0.09 + k); x < 0 ? ctx.moveTo(x, yy) : ctx.lineTo(x, yy); } ctx.stroke(); }
      ctx.lineWidth = A.lw(1.6); circ(ctx, 168, 18, 8); ctx.stroke(); });

  add('Cities', 'isocity', 'Isometric city', 'A seven by seven grid of isometric blocks at random heights, windows ruled on each face.',
    A => { const { ctx, rng } = A, n = 7, s = 15, h0 = 100 - 0;
      const iso = (i, j, z) => [100 + (i - j) * s * 0.866 * 1.0, 62 + (i + j) * s * 0.5 * 1.0 + 20 - z];
      for (let d = 0; d < 2 * n - 1; d++) for (let i = 0; i < n; i++) { const j = d - i; if (j < 0 || j >= n) continue; const z = 8 + Math.floor(rng() * 5) * 9 + (rng() < 0.15 ? 28 : 0), a = iso(i, j, z), b = iso(i + 1, j, z), c = iso(i + 1, j + 1, z), e = iso(i, j + 1, z), b0 = iso(i + 1, j, 0), c0 = iso(i + 1, j + 1, 0), e0 = iso(i, j + 1, 0);
        ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.1); poly(ctx, [e, c, c0, e0]); ctx.fill(); ctx.stroke(); poly(ctx, [b, c, c0, b0]); ctx.fill(); ctx.stroke(); poly(ctx, [a, b, c, e]); ctx.fill(); ctx.stroke();
        ctx.lineWidth = A.lw(0.7); for (let q = 6; q < z; q += 6) { line(ctx, e[0], e[1] + q, c[0], c[1] + q); line(ctx, b[0], b[1] + q, c[0], c[1] + q); } } });

  add('Cities', 'streetmap', 'Street map', 'A city street plan: blocks and lots, a diagonal avenue, a river with bridges, and parks.',
    A => { const { ctx, rng } = A; ctx.lineWidth = A.lw(1.2);
      for (let r = 0; r < 9; r++) for (let c = 0; c < 9; c++) { const x = 6 + c * 21.6, y = 6 + r * 21.6, w = 17, h = 17; const park = (r * 3 + c * 5) % 11 === 0; rr(ctx, x, y, w, h, 2); ctx.stroke(); ctx.lineWidth = A.lw(0.7); if (park) { for (let k = 0; k < 6; k++) { circ(ctx, x + 3 + rng() * 11, y + 3 + rng() * 11, 2); ctx.stroke(); } } else { line(ctx, x, y + h / 2, x + w, y + h / 2); line(ctx, x + w / 3, y, x + w / 3, y + h / 2); line(ctx, x + 2 * w / 3, y + h / 2, x + 2 * w / 3, y + h); } ctx.lineWidth = A.lw(1.2); }
      const rv = t => [-10 + t * 220, 96 + 40 * Math.sin(t * 5 + 1) - t * 40]; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = A.ink; ctx.lineWidth = A.lw(16); ctx.beginPath(); for (let t = 0; t <= 1; t += 0.01) { const p = rv(t); t ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]); } ctx.stroke(); ctx.strokeStyle = A.bg; ctx.lineWidth = A.lw(16) - 2.8; ctx.stroke(); ctx.strokeStyle = A.ink; ctx.lineCap = 'butt'; ctx.lineJoin = 'miter';
      ctx.lineWidth = A.lw(0.8); for (let k = 0; k < 4; k++) { const p = rv(0.5 + k * 0.1); ctx.beginPath(); for (let t = 0; t < 1; t += 0.2) { } } [0.18, 0.5, 0.82].forEach(t => { const p = rv(t), q = rv(t + 0.005), a = Math.atan2(q[1] - p[1], q[0] - p[0]) + Math.PI / 2; ctx.lineWidth = A.lw(2.4); line(ctx, p[0] + Math.cos(a) * 12, p[1] + Math.sin(a) * 12, p[0] - Math.cos(a) * 12, p[1] - Math.sin(a) * 12); });
      ctx.lineWidth = A.lw(1.8); line(ctx, 6, 194, 194, 6); ctx.lineWidth = A.lw(0.8); line(ctx, 10, 198, 198, 10); });

  add('Cities', 'metro', 'Transit map', 'A subway map: four lines, each its own style, stations as ticks, interchanges as rings.',
    A => { const { ctx } = A;
      const lines = [[[14, 50], [78, 50], [100, 72], [100, 128], [122, 150], [186, 150]], [[14, 150], [60, 150], [100, 110], [140, 70], [186, 70]], [[50, 14], [50, 100], [78, 128], [78, 186]], [[150, 14], [150, 110], [122, 138], [122, 150]]];
      const styles = [[5, []], [5, [], true], [4, [9, 5]], [4, [1.5, 5]]];
      lines.forEach((pts, i) => { const [w, dash, dbl] = styles[i]; ctx.lineCap = i === 3 ? 'round' : 'butt'; ctx.lineJoin = 'round'; ctx.setLineDash(dash); ctx.lineWidth = A.lw(w); ctx.beginPath(); pts.forEach((p, k) => k ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke(); if (dbl) { ctx.strokeStyle = A.bg; ctx.lineWidth = A.lw(w) - 2.8; ctx.stroke(); ctx.strokeStyle = A.ink; } ctx.setLineDash([]); ctx.lineCap = 'butt'; ctx.lineJoin = 'miter'; });
      const st = []; lines.forEach(pts => { for (let k = 0; k < pts.length - 1; k++) { const a = pts[k], b = pts[k + 1], n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 26)); for (let q = 0; q <= n; q++) { if (q === n && k < pts.length - 2) continue; st.push([a[0] + (b[0] - a[0]) * q / n, a[1] + (b[1] - a[1]) * q / n]); } } });
      const inter = [[50, 50], [100, 110], [122, 150], [150, 70], [100, 72]]; st.forEach(p => { if (inter.some(q => Math.hypot(q[0] - p[0], q[1] - p[1]) < 5)) return; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.4); circ(ctx, p[0], p[1], 3.4); ctx.fill(); ctx.stroke(); });
      inter.forEach(p => { ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.6); circ(ctx, p[0], p[1], 8); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(1.2); circ(ctx, p[0], p[1], 4.4); ctx.stroke(); });
      ctx.lineWidth = A.lw(1.2); rr(ctx, 130, 160, 60, 32, 2); ctx.stroke(); for (let k = 0; k < 4; k++) { ctx.lineWidth = A.lw(k < 2 ? 2.4 : 1.6); if (k === 2) ctx.setLineDash([5, 3]); if (k === 3) ctx.setLineDash([1, 4]); line(ctx, 136, 168 + k * 7, 158, 168 + k * 7); ctx.setLineDash([]); } });

  add('Cities', 'lookup', 'Looking up', 'Skyscraper walls rushing into a vanishing point overhead, floors and mullions converging.',
    A => { const { ctx } = A, vx = 100, vy = 88; ctx.lineWidth = A.lw(0.9);
      const pt = (u, side, sc) => { const half = 100 * sc; const cx = vx, cy = vy; if (side === 0) return [cx - half + u * 2 * half, cy - half]; if (side === 1) return [cx + half, cy - half + u * 2 * half]; if (side === 2) return [cx + half - u * 2 * half, cy + half]; return [cx - half, cy + half - u * 2 * half]; };
      for (let s = 0; s < 4; s++) for (let k = 0; k <= 12; k++) { const u = k / 12, a = pt(u, s, 1.12), b = pt(u, s, 0.1); line(ctx, a[0], a[1], b[0], b[1]); }
      for (let k = 0; k < 16; k++) { const sc = 1.12 * Math.pow(0.8, k); ctx.lineWidth = A.lw(k % 4 ? 0.9 : 1.6); ctx.strokeRect(vx - 100 * sc, vy - 100 * sc, 200 * sc, 200 * sc); }
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8); ctx.fillRect(vx - 10, vy - 10, 20, 20); ctx.strokeRect(vx - 10, vy - 10, 20, 20); ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.arc(vx - 2, vy + 2, 4, Math.PI, 0); ctx.stroke(); });

  add('Cities', 'rooftops', 'Rooftops', 'Rows of flat roofs with water towers, chimneys, antennas, a clothesline and birds.',
    A => { const { ctx, rng } = A; ctx.lineWidth = A.lw(1.4); circ(ctx, 40, 32, 12); ctx.stroke();
      const tank = (x, y) => { ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.4); ctx.fillRect(x - 8, y - 20, 16, 16); ctx.strokeRect(x - 8, y - 20, 16, 16); poly(ctx, [[x - 9, y - 20], [x, y - 28], [x + 9, y - 20]]); ctx.fill(); ctx.stroke(); line(ctx, x - 6, y - 4, x - 6, y); line(ctx, x + 6, y - 4, x + 6, y); ctx.lineWidth = A.lw(0.8); line(ctx, x - 8, y - 14, x + 8, y - 14); };
      const row = (base, hmin, hmax, items) => { let x = -4, i = 0; while (x < 200) { const w = 22 + rng() * 22, h = hmin + rng() * (hmax - hmin); ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.4); ctx.fillRect(x, base - h, w, h); ctx.strokeRect(x, base - h, w, h); ctx.beginPath(); ctx.moveTo(x - 2, base - h); ctx.lineTo(x + w + 2, base - h); ctx.stroke(); windows(A, x, base - h + 3, w, h, 7, 9, items ? 0.1 : 0.15);
        if (items) { const t = rng(); if (t < 0.28) tank(x + w / 2, base - h); else if (t < 0.55) { ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.2); ctx.fillRect(x + w * 0.6, base - h - 14, 7, 14); ctx.strokeRect(x + w * 0.6, base - h - 14, 7, 14); ctx.beginPath(); ctx.moveTo(x + w * 0.6 - 1, base - h - 14); ctx.lineTo(x + w * 0.6 + 8, base - h - 14); ctx.stroke(); } else if (t < 0.8) { ctx.lineWidth = A.lw(1.2); line(ctx, x + w / 2, base - h, x + w / 2, base - h - 22); line(ctx, x + w / 2 - 6, base - h - 16, x + w / 2 + 6, base - h - 16); line(ctx, x + w / 2 - 4, base - h - 10, x + w / 2 + 4, base - h - 10); } } x += w; i++; } };
      row(120, 20, 50, false); row(196, 50, 100, true);
      ctx.lineWidth = A.lw(0.9); ctx.beginPath(); ctx.moveTo(140, 60); ctx.quadraticCurveTo(160, 70, 190, 58); ctx.stroke(); for (let k = 0; k < 4; k++) { const x = 148 + k * 10; poly(ctx, [[x, 64 + (k % 2)], [x + 6, 64 + (k % 2)], [x + 5, 74], [x + 1, 74]]); ctx.stroke(); }
      for (let k = 0; k < 5; k++) { const x = 60 + rng() * 110, y = 20 + rng() * 40; ctx.lineWidth = A.lw(1.2); ctx.beginPath(); ctx.moveTo(x - 4, y); ctx.quadraticCurveTo(x - 2, y - 3, x, y); ctx.quadraticCurveTo(x + 2, y - 3, x + 4, y); ctx.stroke(); } });

  add('Cities', 'ferris', 'Ferris wheel', 'A big wheel with a double rim, spokes, hanging gondolas and an A-frame on the ground.',
    A => { const { ctx, rng } = A, cx = 100, cy = 92, R = 70; ctx.lineWidth = A.lw(1.8); circ(ctx, cx, cy, R); ctx.stroke(); ctx.lineWidth = A.lw(0.9); circ(ctx, cx, cy, R - 6); ctx.stroke(); circ(ctx, cx, cy, 14); ctx.stroke();
      for (let k = 0; k < 16; k++) { const a = k * TAU / 16; ctx.lineWidth = A.lw(0.9); line(ctx, cx + Math.cos(a) * 14, cy + Math.sin(a) * 14, cx + Math.cos(a) * (R - 6), cy + Math.sin(a) * (R - 6)); ctx.lineWidth = A.lw(1.1); circ(ctx, cx + Math.cos(a) * R, cy + Math.sin(a) * R, 1.4); ctx.stroke(); }
      for (let k = 0; k < 8; k++) { const a = k * TAU / 8 + 0.2, x = cx + Math.cos(a) * R, y = cy + Math.sin(a) * R; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(0.9); line(ctx, x, y, x - 5, y + 8); line(ctx, x, y, x + 5, y + 8); rr(ctx, x - 7, y + 8, 14, 11, 3); ctx.fill(); ctx.lineWidth = A.lw(1.3); ctx.stroke(); ctx.lineWidth = A.lw(0.8); line(ctx, x - 7, y + 12, x + 7, y + 12); }
      ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8); circ(ctx, cx, cy, 8); ctx.fill(); ctx.stroke(); for (const s of [-1, 1]) { line(ctx, cx, cy, cx + s * 34, 192); line(ctx, cx + s * 4, cy, cx + s * 38, 192); } line(ctx, 40, 192, 160, 192); ctx.lineWidth = A.lw(0.9); line(ctx, cx - 20, 150, cx + 20, 150); line(ctx, cx - 28, 170, cx + 28, 170); for (let k = 0; k < 14; k++) star(ctx, rng() * 200, rng() * 14, 1.2 + rng()); });

  add('Cities', 'clock', 'Clock tower', 'A stone clock tower: banded shaft, arched windows, a big clock face and a needle spire.',
    A => { const { ctx, rng } = A, cx = 100; ctx.fillStyle = A.bg; ctx.lineWidth = A.lw(1.8);
      rr(ctx, cx - 26, 100, 52, 92, 0); ctx.fill(); ctx.stroke(); rr(ctx, cx - 32, 62, 64, 40, 0); ctx.fill(); ctx.stroke(); poly(ctx, [[cx - 36, 62], [cx, 22], [cx + 36, 62]]); ctx.fill(); ctx.stroke(); line(ctx, cx, 22, cx, 4); ctx.lineWidth = A.lw(1.2); line(ctx, cx - 4, 12, cx + 4, 12); poly(ctx, [[cx - 24, 62], [cx, 34], [cx + 24, 62]]); ctx.stroke();
      for (const s of [-1, 1]) { rr(ctx, cx + s * 36 - 4, 54, 8, 48, 0); ctx.fill(); ctx.stroke(); poly(ctx, [[cx + s * 36 - 5, 54], [cx + s * 36, 40], [cx + s * 36 + 5, 54]]); ctx.fill(); ctx.stroke(); }
      circ(ctx, cx, 82, 16); ctx.fill(); ctx.stroke(); ctx.lineWidth = A.lw(0.9); circ(ctx, cx, 82, 13); ctx.stroke(); for (let k = 0; k < 12; k++) { const a = k * TAU / 12; line(ctx, cx + Math.cos(a) * 10, 82 + Math.sin(a) * 10, cx + Math.cos(a) * 13, 82 + Math.sin(a) * 13); } ctx.lineWidth = A.lw(1.6); line(ctx, cx, 82, cx + 1, 72); line(ctx, cx, 82, cx + 8, 85);
      ctx.lineWidth = A.lw(1.2); for (let r = 0; r < 4; r++) { const y = 112 + r * 20; line(ctx, cx - 26, y - 4, cx + 26, y - 4); for (const dx of [-12, 12]) { ctx.beginPath(); ctx.moveTo(cx + dx - 5, y + 12); ctx.lineTo(cx + dx - 5, y + 4); ctx.arc(cx + dx, y + 4, 5, Math.PI, 0); ctx.lineTo(cx + dx + 5, y + 12); ctx.stroke(); } }
      ctx.lineWidth = A.lw(1.4); line(ctx, 0, 192, 200, 192); for (let k = 0; k < 6; k++) { const x = rng() * 60 + (k % 2 ? 140 : 0), y = 30 + rng() * 70; ctx.beginPath(); ctx.moveTo(x - 4, y); ctx.quadraticCurveTo(x - 2, y - 3, x, y); ctx.quadraticCurveTo(x + 2, y - 3, x + 4, y); ctx.stroke(); } ctx.lineWidth = A.lw(0.9); for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.ellipse(40 + k * 10, 150 + k * 6, 24, 4, 0, 0, TAU); ctx.stroke(); ctx.beginPath(); ctx.ellipse(160 - k * 10, 130 + k * 8, 24, 4, 0, 0, TAU); ctx.stroke(); } });

  add('Cities', 'traffic', 'Night traffic', 'A highway at night: converging lanes, light streaks of passing cars and a distant skyline.',
    A => { const { ctx, rng } = A, vx = 100, vy = 90;
      ctx.lineWidth = A.lw(0.9); for (let k = 0; k < 14; k++) { const x = 4 + k * 14, h = 6 + (k * 53) % 22; ctx.strokeRect(x, vy - h, 12, h); for (let q = 0; q < 3; q++) line(ctx, x + 3, vy - h + 4 + q * 5, x + 9, vy - h + 4 + q * 5); }
      ctx.lineWidth = A.lw(1.6); line(ctx, 0, vy, 200, vy); line(ctx, vx, vy, -40, 200); line(ctx, vx, vy, 240, 200);
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { ctx.lineWidth = A.lw(0.9); line(ctx, vx + s * 1, vy, vx + s * (14 + k * 0 + 36 * (k + 1)) * 1.0, 200); }
      ctx.setLineDash([8, 6]); ctx.lineWidth = A.lw(1.2); for (const s of [-1, 1]) line(ctx, vx + s * 1, vy + 4, vx + s * 44, 200); ctx.setLineDash([]);
      for (let k = 0; k < 40; k++) { const side = rng() < 0.5 ? -1 : 1, off = 4 + rng() * 120, t0 = 0.1 + rng() * 0.7, t1 = Math.min(1, t0 + 0.05 + rng() * 0.3), w = 0.8 + t1 * 2.0; ctx.lineWidth = A.lw(Math.max(0.8, w)); const ax = vx + side * off * t0, ay = vy + (200 - vy) * t0, bx = vx + side * off * t1, by = vy + (200 - vy) * t1; line(ctx, ax, ay, bx, by); }
      ctx.lineWidth = A.lw(0.9); for (let k = 0; k < 6; k++) { const t = 0.2 + k * 0.14; const y = vy + (200 - vy) * t; line(ctx, vx - 120 * t - 20 * t, y, vx - 120 * t - 20 * t, y - 14 * t); line(ctx, vx + 120 * t + 20 * t, y, vx + 120 * t + 20 * t, y - 14 * t); }
      for (let k = 0; k < 16; k++) star(ctx, rng() * 200, rng() * 60, 1.2 + rng() * 1.4); });
})();

;(function(){var seen={};PBArt.designs.forEach(function(d){if(seen[d.id])d.id=d.id+'-'+d.group.toLowerCase().replace(/\W/g,'');seen[d.id]=1;});})();
