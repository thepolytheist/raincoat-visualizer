/*
 * How wet do you get?
 *
 * The figure is a handful of overlapping 2-D shapes (head, legs, coat, hat...),
 * measured in centimetres with the ground at y = 0 and the man facing +x.
 * Every frame we:
 *   1. build those shapes from the current (spring-animated) options,
 *   2. walk each shape's edge in ~1 cm steps and keep the bits that lie on the
 *      outer silhouette (not buried inside another shape),
 *   3. fire a ray from each of those bits back up the rain's path. If nothing
 *      is in the way, rain reaches it: "wet" if the shape is skin or ordinary
 *      clothing, "shed" if it is waterproof gear,
 *   4. report wet length / total silhouette length.
 */
(() => {
  'use strict';

  const $ = (s) => document.querySelector(s);
  const canvas = $('#scene');
  const ctx = canvas.getContext('2d');
  const stage = $('#stage');

  // ---------------------------------------------------------------- helpers
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const lerpPts = (A, B, t) => A.map((p, i) => [lerp(p[0], B[i][0], t), lerp(p[1], B[i][1], t), lerp(p[2], B[i][2], t)]);
  const scalePts = (P, ax, ay, s) => P.map((p) => [ax + (p[0] - ax) * s, ay + (p[1] - ay) * s, p[2] * s]);
  const rgb = (c, m = 1, a = 1) => `rgba(${Math.round(c[0] * m)},${Math.round(c[1] * m)},${Math.round(c[2] * m)},${a})`;
  const mixRgb = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

  // Control points are [x, y, cornerRadius]. Each corner is replaced by a short
  // quadratic curve; a huge radius turns the whole outline into a smooth spline.
  function roundPoly(P, steps = 5) {
    const n = P.length;
    const out = [];
    for (let i = 0; i < n; i++) {
      const p = P[i], a = P[(i + n - 1) % n], b = P[(i + 1) % n];
      const la = Math.hypot(a[0] - p[0], a[1] - p[1]);
      const lb = Math.hypot(b[0] - p[0], b[1] - p[1]);
      if (la < 1e-9 || lb < 1e-9) { out.push([p[0], p[1]]); continue; }
      const da = Math.min(p[2], la / 2) / la;
      const db = Math.min(p[2], lb / 2) / lb;
      const sx = p[0] + (a[0] - p[0]) * da, sy = p[1] + (a[1] - p[1]) * da;
      const ex = p[0] + (b[0] - p[0]) * db, ey = p[1] + (b[1] - p[1]) * db;
      for (let j = 0; j <= steps; j++) {
        const t = j / steps, u = 1 - t;
        const x = u * u * sx + 2 * u * t * p[0] + t * t * ex;
        const y = u * u * sy + 2 * u * t * p[1] + t * t * ey;
        const last = out[out.length - 1];
        if (!last || Math.abs(last[0] - x) + Math.abs(last[1] - y) > 1e-6) out.push([x, y]);
      }
    }
    return out;
  }

  class Spring {
    constructor(v) { this.x = v; this.v = 0; this.target = v; }
    step(dt) {
      const a = -130 * (this.x - this.target) - 19 * this.v;
      this.v += a * dt;
      this.x += this.v * dt;
    }
  }

  // --------------------------------------------------------------- geometry
  const R = 999; // "as round as the neighbours allow"

  const HEAD = [[2, 177, R], [8, 175.5, R], [11.5, 171, R], [12.6, 166, R], [16.2, 161.3, 2.2], [12.8, 159.4, 3],
    [13, 155, R], [11, 151.3, 4], [6, 150.3, R], [0, 153, R], [-7, 156, R], [-9.6, 163, R], [-8.6, 171, R], [-4, 176, R]];
  const HAIR = [[-14, 182], [10, 182], [10.6, 173.2], [5, 171.6], [3.6, 165], [0, 163.2], [-1, 157], [-14, 153]];
  const NECK = [[-5.5, 158, 2], [5, 155, 2], [7.5, 144, 2], [-8, 144, 2]];

  // Thigh-length raincoat and a below-the-knee trench coat, same point count so they can morph.
  const COAT_RAIN = [[-7.5, 150, 2.5], [7.5, 148, 2.5], [12.5, 141, 8], [15, 128, 14], [15, 110, 14], [14.5, 95, 14],
    [15, 72, 2.5], [-15.5, 72, 2.5], [-15, 95, 14], [-13, 110, 14], [-14.5, 130, 14], [-12.5, 143, 8]];
  const COAT_TRENCH = [[-8.5, 152, 2.5], [8.5, 150, 2.5], [13, 141, 8], [15, 128, 14], [13.8, 108, 10], [15, 95, 14],
    [18.5, 38, 2.5], [-19, 38, 2.5], [-15.5, 95, 14], [-12.3, 108, 10], [-14.5, 130, 14], [-12.5, 143, 8]];

  // Hood: worn up, or folded down into a bundle behind the neck.
  const HOOD_UP = [[4, 146, 4], [5.5, 152, R], [6.5, 160, R], [8, 170, R], [12.3, 177.8, 2.5], [6, 181.5, R], [-3, 182, R],
    [-10.5, 178.5, R], [-14, 168, R], [-13.5, 156, R], [-11.5, 146, R], [-8, 141, 4], [2, 141, 4]];
  const HOOD_DOWN = [[-5, 147, 4], [-6, 150, R], [-8, 151.5, R], [-10, 152, R], [-13, 151.5, R], [-15.5, 150, R], [-17.5, 147, R],
    [-18.5, 143, R], [-18, 138, R], [-16, 134, R], [-13, 132, R], [-9, 134, 4], [-6, 140, 4]];
  const HOOD_ANCHOR = [-9, 139];

  // Brimmed rain hat (longer at the back, sou'wester style).
  const HAT = [[20.5, 167.5, 1], [13, 172.3, 3], [11.3, 173.6, 2], [9, 181, 4], [1, 183, R], [-7, 181, 4], [-10, 173.2, 2],
    [-12, 172, 3], [-23.5, 166, 1], [-23, 164.6, 1], [-10, 170, R], [12, 170.4, R], [20.2, 166, 1]];
  const HAT_ANCHOR = [1, 172];

  function leg(hx, fx) {
    const cx = (y) => lerp(fx, hx, (y - 8) / 86);
    return [[hx + 8.5, 94, 2], [cx(50) + 6, 50, 30], [fx + 4.2, 8, 1.5], [fx - 4.2, 8, 1.5], [cx(50) - 5.5, 50, 30], [hx - 8.5, 94, 2]];
  }
  // Ordinary shoe, and a mid-calf rubber boot with the trouser leg tucked in. Same point count, so they morph.
  const shoe = (fx) => [[fx - 7, 0, 1.5], [fx - 7.5, 9, 3], [fx + 5, 10, 3], [fx + 11, 6.2, 8], [fx + 18.5, 4.6, 4], [fx + 19.5, 0, 1.5]];
  const boot = (fx) => [[fx - 7.5, 0, 1.5], [fx - 6.3, 31, 1.2], [fx + 6.3, 31, 1.2], [fx + 7, 10.5, 6], [fx + 19, 7, 5.5], [fx + 20, 0, 1.5]];

  const SKIN = [240, 194, 162];
  const HAIRC = [112, 78, 60];
  const TROUSER = [104, 122, 176];
  const SHOE = [150, 100, 76];
  const RAINCOAT = [246, 196, 67];
  const TRENCH = [203, 172, 130];
  const WET = '#ff5a7a';
  const SHED = '#45e0c0';

  const springs = {
    coat: new Spring(0),   // 0 raincoat, 1 trench
    hat: new Spring(0),    // brimmed hat scale
    hoodOn: new Spring(1), // hood exists at all
    hoodUp: new Spring(1), // hood worn up vs folded down
    boots: new Spring(0),  // 0 shoes, 1 rain boots
  };

  let parts = [];
  let coatColor = RAINCOAT;

  function buildParts() {
    const t = springs.coat.x;
    coatColor = mixRgb(RAINCOAT, TRENCH, clamp(t, 0, 1));
    const list = [];
    const add = (name, ctrl, gear, fill) => {
      const pts = roundPoly(ctrl);
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const p of pts) {
        if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
        if (p[1] < y0) y0 = p[1]; if (p[1] > y1) y1 = p[1];
      }
      list.push({ name, pts, gear, fill, x0, y0, x1, y1 });
    };
    // Footwear counts as waterproof once it is more boot than shoe. Boots match the raincoat.
    const b = springs.boots.x, booted = b > 0.5;
    const footColor = mixRgb(SHOE, RAINCOAT, clamp(b, 0, 1));
    add('legBack', leg(-1.5, -3), false, rgb(TROUSER, 0.8));
    add('shoeBack', lerpPts(shoe(-3), boot(-3), b), booted, rgb(footColor, 0.8));
    add('legFront', leg(1.5, 4), false, rgb(TROUSER));
    add('shoeFront', lerpPts(shoe(4), boot(4), b), booted, rgb(footColor));
    add('neck', NECK, false, rgb(SKIN, 0.9));
    add('head', HEAD, false, rgb(SKIN));
    add('coat', lerpPts(COAT_RAIN, COAT_TRENCH, t), true, rgb(coatColor));
    if (springs.hoodOn.x > 0.03) {
      const shape = lerpPts(HOOD_DOWN, HOOD_UP, springs.hoodUp.x);
      add('hood', scalePts(shape, HOOD_ANCHOR[0], HOOD_ANCHOR[1], springs.hoodOn.x), true, rgb(coatColor, 0.93));
    }
    if (springs.hat.x > 0.03) {
      add('hat', scalePts(HAT, HAT_ANCHOR[0], HAT_ANCHOR[1], springs.hat.x), true, rgb(coatColor, 0.86));
    }
    parts = list;
  }

  // ------------------------------------------------- rain-exposure analysis
  let E = new Float64Array(4096); // all edges: x1, y1, x2, y2
  let EP = new Int16Array(1024);  // which part each edge belongs to
  let nE = 0;
  const fig = { x0: 0, y0: 0, x1: 0, y1: 0 };

  function buildEdges() {
    let count = 0;
    for (const p of parts) count += p.pts.length;
    if (count * 4 > E.length) { E = new Float64Array(count * 8); EP = new Int16Array(count * 2); }
    nE = 0;
    fig.x0 = fig.y0 = Infinity; fig.x1 = fig.y1 = -Infinity;
    parts.forEach((p, pi) => {
      const n = p.pts.length;
      for (let i = 0; i < n; i++) {
        const a = p.pts[i], b = p.pts[(i + 1) % n];
        const o = nE * 4;
        E[o] = a[0]; E[o + 1] = a[1]; E[o + 2] = b[0]; E[o + 3] = b[1];
        EP[nE++] = pi;
      }
      fig.x0 = Math.min(fig.x0, p.x0); fig.y0 = Math.min(fig.y0, p.y0);
      fig.x1 = Math.max(fig.x1, p.x1); fig.y1 = Math.max(fig.y1, p.y1);
    });
  }

  function inside(part, x, y) {
    if (x < part.x0 || x > part.x1 || y < part.y0 || y > part.y1) return false;
    const pts = part.pts;
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const yi = pts[i][1], yj = pts[j][1];
      if ((yi > y) !== (yj > y) && x < ((pts[j][0] - pts[i][0]) * (y - yi)) / (yj - yi) + pts[i][0]) c = !c;
    }
    return c;
  }

  // Does a ray from (px,py) heading (dx,dy) run into any part of the figure?
  function rayBlocked(px, py, dx, dy) {
    for (let i = 0; i < nE; i++) {
      const o = i * 4;
      const ax = E[o], ay = E[o + 1];
      const ex = E[o + 2] - ax, ey = E[o + 3] - ay;
      const den = dx * ey - dy * ex;
      if (den === 0) continue;
      const t = ((ax - px) * ey - (ay - py) * ex) / den;
      if (t <= 0.05) continue;
      const s = ((ax - px) * dy - (ay - py) * dx) / den;
      if (s >= 0 && s <= 1) return true;
    }
    return false;
  }

  // First thing a drop moving from p to q runs into. Returns part index or -1.
  let sweepT = 1;
  function sweep(px, py, qx, qy) {
    const dx = qx - px, dy = qy - py;
    let best = 1.0000001, hit = -1;
    for (let i = 0; i < nE; i++) {
      const o = i * 4;
      const ax = E[o], ay = E[o + 1];
      const ex = E[o + 2] - ax, ey = E[o + 3] - ay;
      const den = dx * ey - dy * ex;
      if (den === 0) continue;
      const t = ((ax - px) * ey - (ay - py) * ex) / den;
      if (t < 0 || t >= best) continue;
      const s = ((ax - px) * dy - (ay - py) * dx) / den;
      if (s < 0 || s > 1) continue;
      best = t; hit = EP[i];
    }
    sweepT = best;
    return hit;
  }

  const STEP = 1.0; // cm between samples along the outline
  const stats = { wet: 0, shed: 0, dry: 0 };
  let wetSegs = [], shedSegs = [];

  function analyse(theta) {
    // Unit vector pointing back up the rain's path.
    const ux = -Math.sin(theta), uy = Math.cos(theta);
    let wet = 0, shed = 0, dry = 0;
    wetSegs = []; shedSegs = [];
    for (let pi = 0; pi < parts.length; pi++) {
      const part = parts[pi], pts = part.pts, n = pts.length;
      for (let i = 0; i < n; i++) {
        const a = pts[i], b = pts[(i + 1) % n];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        const k = Math.max(1, Math.ceil(len / STEP));
        const seg = len / k;
        for (let j = 0; j < k; j++) {
          const x0 = lerp(a[0], b[0], j / k), y0 = lerp(a[1], b[1], j / k);
          const x1 = lerp(a[0], b[0], (j + 1) / k), y1 = lerp(a[1], b[1], (j + 1) / k);
          const mx = (x0 + x1) / 2, my = (y0 + y1) / 2;
          let buried = false;
          for (let q = 0; q < parts.length; q++) {
            if (q !== pi && inside(parts[q], mx, my)) { buried = true; break; }
          }
          if (buried) continue; // not on the outer silhouette
          if (rayBlocked(mx, my, ux, uy)) dry += seg;
          else if (part.gear) { shed += seg; shedSegs.push(x0, y0, x1, y1); }
          else { wet += seg; wetSegs.push(x0, y0, x1, y1); }
        }
      }
    }
    stats.wet = wet; stats.shed = shed; stats.dry = dry;
  }

  // ------------------------------------------------------------------- view
  let W = 0, H = 0, dpr = 1, scale = 1, ox = 0, gy = 0;
  const view = { x0: 0, x1: 0, y1: 0 };
  const PAD = 70;

  function resize() {
    const r = stage.getBoundingClientRect();
    W = Math.max(50, r.width); H = Math.max(50, r.height);
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(W * dpr);
    canvas.height = Math.round(H * dpr);
    gy = H * 0.86;
    scale = Math.min((H * 0.6) / 186, W / 150);
    ox = W / 2 - 2 * scale;
    view.x0 = -ox / scale; view.x1 = (W - ox) / scale; view.y1 = gy / scale;
    const area = (view.x1 - view.x0 + 2 * PAD) * view.y1;
    const want = clamp(Math.round(area / 430), 120, 900);
    while (drops.length < want) drops.push(newDrop(true));
    drops.length = want;
  }

  // ------------------------------------------------------------------- rain
  const VT = 520; // cm/s fall speed, slowed down a little so the eye can follow it
  const drops = [];
  const splashes = [];
  const ripples = [];

  function newDrop(anywhere) {
    return {
      x: lerp(view.x0 - PAD, view.x1 + PAD, Math.random()),
      y: anywhere ? Math.random() * view.y1 * 1.1 : view.y1 + Math.random() * 30,
      k: 0.85 + Math.random() * 0.3,
    };
  }

  function splash(x, y, color, n) {
    if (splashes.length > 500) return;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (0.15 + 0.7 * Math.random());
      const sp = 50 + Math.random() * 90;
      splashes.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, age: 0, life: 0.2 + Math.random() * 0.2, color });
    }
  }

  function stepRain(dt, theta, quiet) {
    const vx = VT * Math.tan(theta), vy = -VT;
    const L = view.x0 - PAD, Rr = view.x1 + PAD, span = Rr - L;
    for (const d of drops) {
      const px = d.x, py = d.y;
      const qx = px + vx * dt * d.k, qy = py + vy * dt * d.k;
      let tHit = 2, part = -1;
      const near = Math.max(px, qx) >= fig.x0 && Math.min(px, qx) <= fig.x1 && qy <= fig.y1;
      if (near) { part = sweep(px, py, qx, qy); if (part >= 0) tHit = sweepT; }
      const tGround = qy <= 0 ? py / (py - qy) : 2;
      if (tGround < tHit) {
        if (!quiet) {
          const gx = lerp(px, qx, tGround);
          splash(gx, 0.3, 'rgba(190,212,255,0.8)', 1);
          if (ripples.length < 160 && Math.random() < 0.5) ripples.push({ x: gx, age: 0 });
        }
        Object.assign(d, newDrop(false));
      } else if (part >= 0) {
        if (!quiet) splash(lerp(px, qx, tHit), lerp(py, qy, tHit), parts[part].gear ? SHED : WET, 2);
        Object.assign(d, newDrop(false));
      } else {
        d.x = qx; d.y = qy;
        if (d.x < L) d.x += span; else if (d.x > Rr) d.x -= span;
      }
    }
    for (let i = splashes.length - 1; i >= 0; i--) {
      const s = splashes[i];
      s.age += dt;
      if (s.age > s.life) { splashes[i] = splashes[splashes.length - 1]; splashes.pop(); continue; }
      s.vy -= 620 * dt; s.x += s.vx * dt; s.y += s.vy * dt;
    }
    for (let i = ripples.length - 1; i >= 0; i--) {
      ripples[i].age += dt;
      if (ripples[i].age > 0.5) { ripples[i] = ripples[ripples.length - 1]; ripples.pop(); }
    }
  }

  // ---------------------------------------------------------------- drawing
  function tracePts(pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    ctx.closePath();
  }
  function poly(coords) {
    ctx.beginPath();
    coords.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    ctx.closePath();
  }
  const world = () => ctx.setTransform(dpr * scale, 0, 0, -dpr * scale, dpr * ox, dpr * gy);
  const screen = () => ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  function drawBackdrop() {
    screen();
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0a0f20');
    g.addColorStop(1, '#131b3a');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    // soft spotlight behind the figure
    const cy = gy - 100 * scale;
    const rg = ctx.createRadialGradient(ox, cy, 0, ox, cy, 190 * scale);
    rg.addColorStop(0, 'rgba(96,124,220,0.22)');
    rg.addColorStop(1, 'rgba(96,124,220,0)');
    ctx.fillStyle = rg;
    ctx.fillRect(0, 0, W, H);
    // ground
    const gg = ctx.createLinearGradient(0, gy, 0, H);
    gg.addColorStop(0, '#1a2447');
    gg.addColorStop(1, '#0d1329');
    ctx.fillStyle = gg;
    ctx.fillRect(0, gy, W, H - gy);
    ctx.fillStyle = 'rgba(170,195,255,0.28)';
    ctx.fillRect(0, gy - 0.75, W, 1.5);
    world();
    ctx.fillStyle = 'rgba(4,7,18,0.5)';
    ctx.beginPath();
    ctx.ellipse(4, -1.6, 30, 2.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  function drawFigure() {
    world();
    const t = clamp(springs.coat.x, 0, 1);
    for (const p of parts) {
      tracePts(p.pts);
      ctx.fillStyle = p.fill;
      ctx.fill();

      if (p.name === 'head') {
        ctx.save();
        tracePts(p.pts); ctx.clip();
        poly(HAIR); ctx.fillStyle = rgb(HAIRC); ctx.fill();
        ctx.restore();
        ctx.fillStyle = rgb(SKIN, 0.84);
        ctx.beginPath(); ctx.ellipse(0.6, 162.6, 1.7, 2.5, 0.2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1c2038';
        ctx.beginPath(); ctx.arc(9.9, 165.6, 0.95, 0, Math.PI * 2); ctx.fill();
      }

      if (p.name === 'coat') {
        ctx.save();
        tracePts(p.pts); ctx.clip();
        // collar
        poly([[-25, 160], [25, 160], [25, lerp(143, 144.5, t)], [-25, lerp(145.5, 147, t)]]);
        ctx.fillStyle = rgb(coatColor, 0.84); ctx.fill();
        // belt (trench only)
        if (t > 0.01) {
          ctx.fillStyle = rgb(coatColor, 0.7, t);
          ctx.fillRect(-30, 104.5, 60, 5.2);
        }
        // arm, hand tucked in the pocket
        ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.strokeStyle = rgb(coatColor, 0.88);
        ctx.lineWidth = 9.6;
        ctx.beginPath(); ctx.moveTo(-2, 139); ctx.lineTo(-6.8, 116.5); ctx.lineTo(3.6, 103); ctx.stroke();
        ctx.strokeStyle = rgb(coatColor, 0.66);
        ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(0.2, 107.5); ctx.lineTo(8.6, 100.2); ctx.stroke();
        ctx.restore();
      }

      if ((p.name === 'shoeFront' || p.name === 'shoeBack') && springs.boots.x > 0.01) {
        // darker sole and cuff on the rubber boots
        const b = clamp(springs.boots.x, 0, 1);
        ctx.save();
        tracePts(p.pts); ctx.clip();
        ctx.fillStyle = rgb(RAINCOAT, p.name === 'shoeBack' ? 0.52 : 0.64, b);
        ctx.fillRect(-40, 0, 80, 1.7);
        ctx.fillRect(-40, lerp(9, 31, b) - 2.6, 80, 2.6);
        ctx.restore();
      }

      if (p.name === 'hat') {
        const s = springs.hat.x;
        ctx.save();
        tracePts(p.pts); ctx.clip();
        ctx.fillStyle = rgb(coatColor, 0.62);
        ctx.fillRect(HAT_ANCHOR[0] - 30 * s, HAT_ANCHOR[1] + 1.5 * s, 60 * s, 2.8 * s);
        ctx.restore();
      }
    }
  }

  function strokeSegs(segs) {
    ctx.beginPath();
    for (let i = 0; i < segs.length; i += 4) { ctx.moveTo(segs[i], segs[i + 1]); ctx.lineTo(segs[i + 2], segs[i + 3]); }
    ctx.stroke();
  }

  function drawHighlights() {
    world();
    ctx.lineCap = 'round';
    // rain landing on waterproof gear
    ctx.strokeStyle = SHED; ctx.globalAlpha = 0.85; ctx.lineWidth = 1.15;
    ctx.shadowColor = SHED; ctx.shadowBlur = 8 * dpr;
    strokeSegs(shedSegs);
    // rain landing on the man himself
    ctx.strokeStyle = WET; ctx.globalAlpha = 1; ctx.lineWidth = 2.5;
    ctx.shadowColor = WET; ctx.shadowBlur = 16 * dpr;
    strokeSegs(wetSegs);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = '#ffd3dc'; ctx.lineWidth = 0.7;
    strokeSegs(wetSegs);
  }

  function drawRain(theta) {
    world();
    const tan = Math.tan(theta);
    const len = 0.028 * VT; // streak length as a vertical drop, in cm
    ctx.lineCap = 'round';
    ctx.lineWidth = 0.55;
    for (let b = 0; b < 3; b++) {
      ctx.strokeStyle = `rgba(186,210,255,${0.32 + b * 0.17})`;
      ctx.beginPath();
      for (let i = b; i < drops.length; i += 3) {
        const d = drops[i], l = len * d.k;
        ctx.moveTo(d.x, d.y);
        ctx.lineTo(d.x - tan * l, d.y + l);
      }
      ctx.stroke();
    }
    for (const r of ripples) {
      const k = r.age / 0.5;
      ctx.strokeStyle = `rgba(186,210,255,${0.35 * (1 - k)})`;
      ctx.lineWidth = 0.4;
      ctx.beginPath(); ctx.ellipse(r.x, -1.2, 1 + 6 * k, 0.3 + 1.1 * k, 0, 0, Math.PI * 2); ctx.stroke();
    }
    for (const s of splashes) {
      ctx.globalAlpha = 1 - s.age / s.life;
      ctx.fillStyle = s.color;
      ctx.beginPath(); ctx.arc(s.x, s.y, 0.65, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // The little "angle from vertical" diagram in the corner.
  function drawGizmo(theta) {
    screen();
    const x = W - 84, y = W < 560 ? 84 : 66, L = W < 560 ? 54 : 66;
    const ex = x + Math.sin(theta) * L, ey = y + Math.cos(theta) * L;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(200,215,255,0.4)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 5]);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y + L); ctx.stroke();
    ctx.setLineDash([]);
    ctx.strokeStyle = '#b9d0ff'; ctx.fillStyle = '#b9d0ff';
    ctx.lineWidth = 2.25;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(ex, ey); ctx.stroke();
    const a = Math.atan2(ey - y, ex - x);
    ctx.beginPath();
    ctx.moveTo(ex + Math.cos(a) * 5, ey + Math.sin(a) * 5);
    ctx.lineTo(ex + Math.cos(a + 2.5) * 8, ey + Math.sin(a + 2.5) * 8);
    ctx.lineTo(ex + Math.cos(a - 2.5) * 8, ey + Math.sin(a - 2.5) * 8);
    ctx.closePath(); ctx.fill();
    if (Math.abs(theta) > 0.01) {
      ctx.strokeStyle = '#ffd866'; ctx.lineWidth = 1.75;
      ctx.beginPath(); ctx.arc(x, y, L * 0.58, Math.PI / 2, Math.PI / 2 - theta, theta > 0); ctx.stroke();
    }
    ctx.fillStyle = '#ffd866';
    ctx.textAlign = 'center';
    ctx.font = 'italic 17px Georgia, "Times New Roman", serif';
    ctx.fillText(`\u03b8 = ${Math.round(Math.abs(theta) * 180 / Math.PI)}\u00b0`, x, y + L + 26);
  }

  // --------------------------------------------------------------------- UI
  const ui = { coat: 'raincoat', head: 'builtin', feet: 'shoes', angleTarget: -25, angle: -25 };
  const el = {
    angle: $('#angle'), angleOut: $('#angleOut'), pct: $('#pct'), eff: $('#eff'),
    barWet: $('#barWet'), barShed: $('#barShed'),
    lWet: $('#lWet'), lShed: $('#lShed'), lDry: $('#lDry'),
    segCoat: $('#segCoat'), segHead: $('#segHead'), segFeet: $('#segFeet'),
    builtinLabel: $('#builtinLabel'), headNote: $('#headNote'),
  };
  // Both helpers skip a missing element: a browser can briefly pair a cached, older
  // index.html with this script, and one absent control must not stop the page.
  const setText = (node, s) => { if (node && node.textContent !== s) node.textContent = s; };
  const setIdx = (node, on) => { if (node) node.dataset.idx = on ? '1' : '0'; };

  function applyOptions() {
    const trench = ui.coat === 'trench', hat = ui.head === 'hat';
    springs.coat.target = trench ? 1 : 0;
    springs.hat.target = hat ? 1 : 0;
    springs.hoodOn.target = trench ? 0 : 1;
    springs.hoodUp.target = !trench && !hat ? 1 : 0;
    springs.boots.target = ui.feet === 'boots' ? 1 : 0;
    setIdx(el.segFeet, ui.feet === 'boots');
    setIdx(el.segCoat, trench);
    setIdx(el.segHead, hat);
    setText(el.builtinLabel, trench ? 'Bare head' : 'Built-in hood');
    setText(el.headNote, trench
      ? (hat ? '' : 'trench coats have no hood')
      : (hat ? 'hood folded down' : ''));
  }

  function showAngle() {
    const a = Math.round(ui.angleTarget);
    el.angle.value = String(a);
    setText(el.angleOut, a === 0 ? '0\u00b0, straight down' : `${Math.abs(a)}\u00b0 ${a < 0 ? 'into his face' : 'at his back'}`);
  }

  el.angle.addEventListener('input', () => { ui.angleTarget = Number(el.angle.value); showAngle(); });
  document.querySelectorAll('input[name="coat"]').forEach((r) => r.addEventListener('change', () => { ui.coat = r.value; applyOptions(); }));
  document.querySelectorAll('input[name="head"]').forEach((r) => r.addEventListener('change', () => { ui.head = r.value; applyOptions(); }));
  document.querySelectorAll('input[name="feet"]').forEach((r) => r.addEventListener('change', () => { ui.feet = r.value; applyOptions(); }));

  let drag = null;
  stage.addEventListener('pointerdown', (e) => {
    drag = { x: e.clientX, a: ui.angleTarget };
    stage.setPointerCapture(e.pointerId);
  });
  stage.addEventListener('pointermove', (e) => {
    if (!drag) return;
    ui.angleTarget = clamp(drag.a + (e.clientX - drag.x) * 0.3, -65, 65);
    showAngle();
  });
  const endDrag = () => { drag = null; };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);

  function updateReadout() {
    const total = stats.wet + stats.shed + stats.dry || 1;
    const wet = (100 * stats.wet) / total, shed = (100 * stats.shed) / total;
    const w = Math.round(wet), s = Math.round(shed);
    setText(el.pct, String(w));
    setText(el.lWet, `${w}%`);
    setText(el.lShed, `${s}%`);
    setText(el.lDry, `${Math.max(0, 100 - w - s)}%`);
    el.barWet.style.flexBasis = `${wet.toFixed(1)}%`;
    el.barShed.style.flexBasis = `${shed.toFixed(1)}%`;
    const reached = stats.wet + stats.shed;
    const html = reached < 0.5
      ? 'No rain is reaching him at all.'
      : `Of the outline the rain reaches, <b>${Math.round((100 * stats.shed) / reached)}%</b> is waterproof gear.`;
    if (el.eff.innerHTML !== html) el.eff.innerHTML = html;
  }

  // ------------------------------------------------------------------- loop
  function simulate(dt, quiet) {
    for (const k in springs) springs[k].step(dt);
    ui.angle += (ui.angleTarget - ui.angle) * (1 - Math.exp(-dt * 11));
    const theta = (ui.angle * Math.PI) / 180;
    buildParts();
    buildEdges();
    stepRain(dt, theta, quiet);
    return theta;
  }

  let last = 0;
  function frame(now) {
    const dt = Math.min(0.034, (now - last) / 1000 || 0.016);
    last = now;
    const theta = simulate(dt, false);
    analyse(theta);
    drawBackdrop();
    drawFigure();
    drawHighlights();
    drawRain(theta);
    drawGizmo(theta);
    updateReadout();
    requestAnimationFrame(frame);
  }

  applyOptions();
  for (const k in springs) springs[k].x = springs[k].target;
  showAngle();
  resize();
  new ResizeObserver(resize).observe(stage);
  for (let i = 0; i < 90; i++) simulate(1 / 60, true); // let the rain settle before the first frame
  requestAnimationFrame(frame);

  // Small hook for tests and for poking at the model from the console.
  window.rainModel = { ui, springs, stats, applyOptions, showAngle };
})();
