import { P2_STATES } from './pendulum-v2.mjs';
import { reducedMotion } from './motion.mjs';

// Adapted from 钟摆结论_交互动效.html. Time is in seconds, the orbit in degrees.
export function pendulumAngle(time, from, to) {
  // underdamped settling, single overshoot followed by a shallow return
  if (time <= 0) return from;
  let intro = from === 0;
  let pre = intro ? 0.28 : 0;
  if (time < pre) return (-to * 8 * (1 - Math.cos((Math.PI * time) / pre))) / 2;
  let u = (time - pre) / (intro ? 1.12 : 1.52);
  let start = intro ? -to * 8 : from;
  if (u >= 1) return to * 54;
  let a = to * 54,
    o = intro ? 4.7 : 5.6,
    keys = [
      [0, start],
      [0.555, a + to * o],
      [0.805, a - to * 1.05],
      [1, a],
    ];
  for (let i = 1; i < keys.length; i++) {
    let [l, x] = keys[i - 1],
      [h, y] = keys[i];
    if (u <= h) return x + (y - x) * ((1 - Math.cos((Math.PI * (u - l)) / (h - l))) / 2);
  }
  return a;
}

export function pendulumSide(judgment) {
  if (judgment === 'PESSIMISTIC') return -1;
  if (judgment === 'OPTIMISTIC') return 1;
  if (Object.hasOwn(P2_STATES,judgment)) return P2_STATES[judgment][1] / 54;
  throw new RangeError('未知年度判断');
}

// All drawing state, including the cached dial and pivot, belongs to this canvas.
export function createPendulum(canvas) {
  const doc = canvas.ownerDocument;
  const win = doc.defaultView;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const surface = (w, h) => Object.assign(canvas.ownerDocument.createElement('canvas'), { width: w, height: h });
  const PI = Math.PI,
    rad = PI / 180,
    { sin, cos, min, max, abs } = Math;
  const clamp = (x) => min(1, max(0, x)),
    smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x)),
    fade = (a, b, x) => smooth((x - a) / (b - a)),
    mix = (a, b, t) => a + (b - a) * t;
  let c, W, H, X, Y, R, B, S, phone, base, head, grain;
  const cold = [114, 198, 255],
    warm = [255, 198, 104],
    white = [239, 242, 251],
    muted = [143, 165, 189];
  const blend = (a, b, t) => a.map((v, i) => Math.round(mix(v, b[i], t))),
    ink = (a, t = 1) => 'rgba(' + a.join(',') + ',' + clamp(t) + ')';
  const use = (g, arr) => {
    arr.forEach((col, i) => g.addColorStop(...(Array.isArray(col) ? col : [i / (arr.length - 1), col])));
    return g;
  };
  const linear = (x, y, a, b, ...s) => use(c.createLinearGradient(x, y, a, b), s);
  function dot(x, y, r, f, stroke, l = 1) {
    c.beginPath();
    c.arc(x, y, r, 0, PI * 2);
    if (f) {
      c.fillStyle = f;
      c.fill();
    }
    if (stroke) {
      c.strokeStyle = stroke;
      c.lineWidth = l;
      c.stroke();
    }
  }
  function line(x, y, a, b, col, l = 1, d = []) {
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(a, b);
    c.strokeStyle = col;
    c.lineWidth = l;
    c.setLineDash(d);
    c.stroke();
    c.setLineDash([]);
  }
  function arc(x, y, r, a, b, col, l = 1, d = []) {
    if (b <= a) return;
    c.beginPath();
    c.arc(x, y, r, PI / 2 - b * rad, PI / 2 - a * rad);
    c.strokeStyle = col;
    c.lineWidth = l;
    c.setLineDash(d);
    c.stroke();
    c.setLineDash([]);
  }
  function path(pts, f, st, l = 1) {
    c.beginPath();
    pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
    c.closePath();
    if (f) {
      c.fillStyle = f;
      c.fill();
    }
    if (st) {
      c.strokeStyle = st;
      c.lineWidth = l;
      c.stroke();
    }
  }
  function halo(x, y, r, col, a, wide = 1, h = 1) {
    c.save();
    c.translate(x, y);
    c.scale(wide, h);
    const g = use(c.createRadialGradient(0, 0, 0, 0, 0, r), [
      [0, ink(col, a)],
      [0.29, ink(col, a * 0.54)],
      [0.62, ink(col, a * 0.17)],
      [1, ink(col, 0)],
    ]);
    dot(0, 0, r, g);
    c.restore();
  }
  function txt(str, x, y, size, color, w = 400, align = 'center', serif = false, space = 0) {
    c.fillStyle = color;
    c.font =
      w +
      ' ' +
      size +
      'px ' +
      (serif
        ? '"Noto Serif CJK SC","Songti SC","STSong","SimSun",serif'
        : '"Noto Sans CJK SC","PingFang SC","Microsoft YaHei",sans-serif');
    c.textBaseline = 'alphabetic';
    c.textAlign = align;
    if (!space) c.fillText(str, x, y + size * 0.36);
    else {
      const n = str.length;
      Array.from(str).forEach((v, i) => c.fillText(v, x + (i - (n - 1) / 2) * (size + space), y + size * 0.36));
    }
  }
  function at(a, r = R) {
    return [X + sin(a * rad) * r, Y + cos(a * rad) * r];
  }
  function ray(a, r, s, col, l = 1, d = []) {
    line(...at(a, r), ...at(a, s), col, l, d);
  }
  function diamond(x, y, r, col) {
    path(
      [
        [x - r, y],
        [x, y - r],
        [x + r, y],
        [x, y + r],
      ],
      col,
    );
  }
  function seed(n = 8877) {
    return () => (n = (Math.imul(n, 1664525) + 1013904223) >>> 0) / 4294967296;
  }
  function init(mobile, scale) {
    phone = mobile;
    W = phone ? 760 : 1260;
    H = phone ? 838 : 746;
    X = W / 2;
    Y = 90;
    R = phone ? 270 : 337;
    B = phone ? 44 : 51;
    S = scale;
    base = surface(Math.round(W * S), Math.round(H * S));
    c = base.getContext('2d');
    c.scale(S, S);
    c.lineCap = 'round';
    c.fillStyle = linear(0, 0, 0, H, '#0c1626', '#0a1220', '#070d16');
    c.fillRect(0, 0, W, H);
    halo(X, Y + 60, 635, [51, 80, 111], 0.25, 1.5, 1);
    for (let side of [-1, 1]) {
      let color = side === 1 ? [158, 90, 26] : [26, 97, 170];
      halo(...at(55 * side, R + 28), phone ? 369 : 530, color, 0.135, 1.2, 0.95);
    }
    const rand = seed();
    for (let i = 0; i < 1550; i++) {
      let x = rand() * W,
        y = rand() * H;
      dot(x, y, 0.32 + rand() * 0.68, ink(white, rand() ** 3 * 0.16));
    }
    // graduated dial
    const outer = R + (phone ? 52 : 75);
    for (let k = 0; k < 3; k++) {
      let q = R * (0.42 + 0.211 * k);
      arc(X, Y, q, -74, 74, ink(muted, k === 0 ? 0.12 : 0.095), 1, k === 1 ? [1, 7] : []);
    }
    for (let a = -60; a <= 60; a += 15)
      ray(a, 66, outer - 4, ink(muted, a === 0 ? 0.32 : 0.105), 1, a === 0 ? [3, 7] : [1, 6]);
    for (let a of [-54, 54]) ray(a, 75, outer - 8, ink(a > 0 ? warm : cold, 0.23), 1, [3, 7]);
    for (let side of [-1, 1]) {
      let co = side === 1 ? warm : cold;
      let a = side === 1 ? 0 : -69,
        b = side === 1 ? 69 : 0;
      let g = linear(X, Y, X + side * R * 0.96, Y, ink(co, 0.08), ink(co, 0.42), ink(co, 0.59));
      arc(X, Y, R, a, b, g, 1.4);
      let h = linear(X, Y, X + side * R * 0.98, Y, ink(co, 0.12), ink(co, 0.48), ink(co, 0.25));
      arc(X, Y, outer, a, b, h, 1.1);
      arc(X, Y, outer + 33, a, b, ink(co, 0.13), 1, [1, 6]);
      for (let j = 1; j <= 69; j++) {
        let ma = j % 9 === 0,
          mid = j % 3 === 0,
          ang = side * j;
        let len = ma ? 20 : mid ? 12 : 5;
        ray(
          ang,
          outer + 5,
          outer + 5 + len,
          ink(co, (ma ? 0.81 : mid ? 0.45 : 0.245) * (1 - 0.55 * max(0, (j - 56) / 13))),
          ma ? 1.8 : 1.1,
        );
      }
      for (let r of [R, outer]) dot(...at(69 * side, r), 2.45, ink(co, 0.73));
      let p = at(side * 54, outer + 36);
      diamond(...p, 4.2, ink(co, 0.89));
      dot(...at(side * 54), 9, '#0d1827', ink(co, 0.53), 1.6);
      dot(...at(side * 54), 3.5, ink(co, 0.93));
    }
    ray(0, outer + 4, outer + 26, '#adbbce', 2);
    diamond(...at(0, outer + 34), 3.7, '#d6d7cf');
    arc(X, Y, 68, -77, 77, ink(muted, 0.46), 1.1);
    for (let a = -72; a <= 72; a += 6) ray(a, 57 + (a % 18 ? 5 : 0), 67, ink(muted, 0.45), 1);
    for (let side of [-1, 1]) {
      let start = side * 82,
        end = side * (phone ? 243 : 385);
      line(X + start, Y, X + end, Y, linear(X + start, Y, X + end, Y, '#42556b', '#24334800'));
      diamond(X + start, Y, 3, '#6e8295');
    }
    let cy = phone ? 620 : 586;
    txt('年度结论', X, cy, phone ? 32 : 24, '#afbecd', 400, 'center', false, 7);
    for (let side of [-1, 1]) {
      let left = X + side * (phone ? 103 : 85),
        right = left + side * 106;
      line(left, cy, right, cy, linear(left, cy, right, cy, '#768397', '#43516400'));
      diamond(left, cy, 3.2, '#93a0b2');
    }
    // etched central pivot
    head = surface(Math.round(140 * S), Math.round(140 * S));
    c = head.getContext('2d');
    c.scale(S, S);
    c.translate(70, 70);
    halo(0, 6, 57, [0, 0, 0], 0.93);
    dot(0, 0, 40, '#101d2b', '#435468', 1);
    dot(0, 0, 35, '#0b1522', '#1d3448', 1);
    const steel = linear(-16, -27, 16, 27, '#c8ad80', '#f9e8c8', '#897249', '#493b28', '#af926b', '#efe1c6');
    dot(0, 0, 29, steel);
    dot(0, 0, 26, '#162233', '#080f19', 1);
    dot(0, 0, 21, null, '#647080', 1);
    for (let i = 0; i < 36; i++) dot(sin((i * PI) / 18) * 23.5, cos((i * PI) / 18) * 23.5, 0.65, '#b2926d');
    dot(0, 0, 14, linear(-10, -11, 8, 11, '#fff3d0', '#e4ca9e', '#857051', '#5a482f', '#f4dfb5'), '#d2b98c', 1);
    dot(0, 0, 7, '#1a2230', '#57432f', 1);
    dot(0, 0, 3.5, '#ffe6af');
    // subtle noise layer
    grain = surface(210, 210);
    let gg = grain.getContext('2d'),
      im = gg.createImageData(210, 210);
    for (let i = 0; i < im.data.length; i += 4) {
      let v = rand() > 0.5 ? 255 : 0;
      im.data[i] = im.data[i + 1] = im.data[i + 2] = v;
      im.data[i + 3] = Math.floor(rand() * 4);
    }
    gg.putImageData(im, 0, 0);
  }
  function bob(x, y, t, ang) {
    c.save();
    c.translate(x, y);
    c.scale(B / 51, B / 51);
    const co = blend(cold, warm, t),
      deep = blend([17, 71, 135], [144, 72, 14], t),
      snow = blend([208, 247, 255], [255, 239, 187], t),
      rich = blend([47, 145, 218], [230, 145, 43], t);

    halo(1, 9, 79, [0, 0, 0], 0.95);
    dot(0, 0, 52, '#0b121a', ink(co, 0.53), 1.4);
    let mt = linear(-30, -40, 30, 40, ink(co), '#ffffff', ink(rich), ink(deep), ink(snow));
    dot(0, 0, 50.5, mt);
    dot(0, 0, 47.4, ink(deep), '#151925', 1);
    // curved metallic surface
    let g = use(c.createRadialGradient(-16, -20, 1, -5, -8, 55), [
      [0, '#fffef3'],
      [0.17, ink(snow)],
      [0.42, ink(co)],
      [0.74, ink(rich)],
      [0.92, ink(deep)],
      [1, ink(co)],
    ]);
    dot(0, 0, 45.5, g, ink(snow, 0.88), 1);
    c.save();
    c.beginPath();
    c.arc(0, 0, 45, 0, 2 * PI);
    c.clip();
    c.rotate(ang * rad * 0.37);
    for (let j = 0; j < 50; j++) {
      let a = j * 7.2 * rad;
      path(
        [
          [0, 0],
          [48 * cos(a), 48 * sin(a)],
          [48 * cos(a + 0.11), 48 * sin(a + 0.11)],
        ],
        ink(snow, 0.04 + 0.032 * sin(6 * a)),
      );
    }
    c.restore();
    for (let j = 3; j < 45; j += 1.7) dot(0, 0, j, null, ink(deep, 0.135), 0.56);
    dot(0, 0, 37, null, ink(snow, 0.65), 0.85);
    dot(0, 0, 36, null, ink(deep, 0.37), 0.85);
    // relief compass
    c.save();
    c.rotate(ang * rad * 0.18);
    for (let j = 0; j < 8; j++) {
      c.rotate(PI / 4);
      let l = j % 2 ? 28 : 17;
      path(
        [
          [0, 0],
          [0, -l],
          [-5.2, -5.6],
        ],
        ink([255, 255, 246], 0.8),
      );
      path(
        [
          [0, 0],
          [0, -l],
          [5.2, -5.6],
        ],
        ink(deep, 0.64),
      );
    }
    dot(0, 0, 4.6, ink(deep), ink(snow), 1.6);
    c.restore();
    arc(0, 0, 49, 117, 168, '#fffce8', 1.65);
    halo(-25, -38, 13, [255, 254, 236], 0.75, 1.45, 0.63);
    c.restore();
  }
  function frame(ctx, angle, energy, title, lit, v = 0, impact = 0, tm = 0) {
    c = ctx;
    c.save();
    c.scale(S, S);
    c.lineCap = 'round';
    c.drawImage(base, 0, 0, W, H);
    let t = fade(-33, 33, angle),
      co = blend(cold, warm, t),
      col = blend([143, 211, 255], [255, 211, 138], t),
      [x, y] = at(angle),
      outer = R + (phone ? 52 : 75);
    halo(x, y, phone ? 244 : 328, co, 0.102 + 0.045 * energy);
    for (let side of [-1, 1]) {
      let f = clamp(side * lit),
        color = side > 0 ? warm : cold;
      let a = 54 * side;
      let [lx, ly] = phone ? [X + side * 181, 505] : at(a, 564);
      if (!phone) ly = Y + 253;
      if (f > 0) halo(lx, ly, 133, color, 0.11 * f, 1, 0.64);
      let active = blend([155, 173, 195], color, f);
      txt(quadrant ? (side > 0 ? '强预期' : '弱预期') : (side > 0 ? '乐观' : '悲观'), lx, ly, quadrant ? 29 : phone ? 40 : 34, ink(active), 700, 'center', false, 4);
      let yy = ly + (phone ? 45 : 37);
      line(lx - 31, yy, lx + 31, yy, ink(color, 0.22), 1.4);
      line(lx - (6 + 24 * f), yy, lx + 6 + 24 * f, yy, ink(color, 0.7 + f * 0.3), 2.8);
      if (f > 0) {
        arc(X, Y, outer, min(0, side * 54 * f), max(0, side * 54 * f), ink(color, 0.83), 2);
        for (let j = 1; j <= 54 * f; j++) {
          let len = j % 9 === 0 ? 20 : j % 3 === 0 ? 12 : 5;
          ray(side * j, outer + 5, outer + 5 + len, ink(color, j % 3 === 0 ? 0.93 : 0.55), j % 3 === 0 ? 1.7 : 1.2);
        }
        a *= Math.abs(target);
        let pt = at(a, outer + 36);
        halo(...pt, 28, color, 0.8 * f);
        diamond(...pt, 5, ink(color, f));
        ray(a, R + 16, outer, ink(color, 0.65 * f), 1.6);
      }
    }
    // a very short fading wake, constrained to the exact orbit
    if (abs(v) > 5) {
      let len = min(36, abs(v) * 0.186),
        dir = Math.sign(v);
      for (let j = 1; j <= 32; j++) {
        let a = angle - (dir * len * (j - 1)) / 32,
          b = angle - (dir * len * j) / 32,
          p = 1 - j / 33;
        arc(X, Y, R, min(a, b), max(a, b), ink(co, 0.17 * p), p * 25 + 1);
        arc(X, Y, R, min(a, b), max(a, b), ink(col, 0.63 * p), p * 4 + 0.5);
      }
    }
    let rand = seed(3642);
    for (let i = 0; i < 38; i++) {
      let a = rand() * PI * 2,
        rr = B + 11 + rand() * 92;
      let aa = (0.5 + 0.5 * sin(tm * 2 + rand() * 6)) * 0.65 * (1 - (rr - B) / 105);
      dot(x + rr * sin(a), y + rr * cos(a), 0.5 + rand() * 0.94, ink(col, aa * energy));
    }
    halo(x, y, 140, co, 0.26 * energy);
    halo(x, y, 79, co, 0.44 * energy);
    if (impact > 0 && impact < 1)
      dot(x, y, B + 54 * (1 - (1 - impact) ** 2), null, ink(col, 0.75 * (1 - impact) ** 2), 1.6);
    c.save();
    c.translate(X, Y);
    c.rotate(-angle * rad);
    let rod = linear(-5, 0, 5, 0, '#2e302e', ink(col), '#fff6d9', '#9b835e', '#433e32', ink(col));
    c.fillStyle = rod;
    c.fillRect(-5, 20, 10, R - 44);
    c.fillStyle = '#211b19';
    c.fillRect(-1.5, 58, 3, R - 140);
    for (let [j, k, w] of [
      [29, 17, 9],
      [46, 4, 7],
      [53, 3, 6],
      [R - B - 18, 6, 8],
      [R - B - 10, 17, 11],
    ]) {
      c.fillStyle = linear(-w, 0, w, 0, '#645843', '#f9ebc9', ink(col), '#674a29', '#ba9b73');
      c.fillRect(-w, j, w * 2, k);
      line(-w, j, w, j, '#ffeaca', 0.8);
    }
    c.restore();
    c.drawImage(head, X - 70, Y - 70, 140, 140);
    bob(x, y, t, angle);
    let ty = phone ? 734 : 666;
    if (title > 0.001) {
      halo(X, ty, 195, co, 0.09 * title, 1.35, 0.47);
      c.save();
      c.globalAlpha = title;
      c.translate(X, ty + 14 * (1 - title));
      let sc = 0.962 + 0.038 * title;
      c.scale(sc, sc);
      const light = blend([211, 241, 255], [255, 241, 204], t);
      let g = linear(0, -40, 0, 46, ink(light), ink(col), ink(co));
      txt(quadrant?.[0] ?? (lit > 0 ? '乐观' : '悲观'), 0, 0, quadrant ? 66 : phone ? 88 : 76, g, 700, 'center', true, phone ? 12 : 10);
      c.restore();
    }
    c.fillStyle = c.createPattern(grain, 'repeat');
    c.fillRect(0, 0, W, H);
    c.restore();
  }

  const preference = win.matchMedia('(prefers-reduced-motion: reduce)');
  let quadrant, source = 0,
    target = 0,
    start = 0,
    raf = 0,
    visible = true;
  function settle() {
    win.cancelAnimationFrame(raf);
    raf = 0;
    if (base && target && visible && !doc.hidden) frame(ctx, 54 * target, 1, 1, target);
  }
  function paint(now) {
    const elapsed = (now - start) / 1000;
    if (elapsed >= 1.62 || !visible || doc.hidden) return settle();
    const angle = pendulumAngle(elapsed, source, target);
    const speed = (angle - pendulumAngle(elapsed - 0.01, source, target)) * 100;
    const impactAt = source === 0 ? 0.9 : 0.85;
    const lit =
      target * fade(impactAt - 0.28, impactAt + 0.3, elapsed) + Math.sign(source) * (1 - fade(0, 0.18, elapsed));
    frame(
      ctx,
      angle,
      0.75 + 0.25 * fade(0, impactAt, elapsed),
      fade(impactAt + 0.23, impactAt + 0.65, elapsed),
      lit,
      speed,
      clamp((elapsed - impactAt) / 0.64),
      elapsed,
    );
    raf = win.requestAnimationFrame(paint);
  }
  function fit() {
    const width = canvas.clientWidth;
    if (!width) return;
    const mobile = width < 490;
    const scale = Math.min(
      2,
      Math.max(0.65, Math.ceil(((width * win.devicePixelRatio) / (mobile ? 760 : 1260)) * 4) / 4),
    );
    if (base && mobile === phone && scale === S) return;
    init(mobile, scale);
    canvas.width = base.width;
    canvas.height = base.height;
    if (!raf) settle();
  }
  function show(judgment, { replay = false } = {}) {
    const side = pendulumSide(judgment);
    if (!replay && target === side && quadrant === P2_STATES[judgment]) return;
    quadrant = P2_STATES[judgment];
    canvas.dataset.angle = String(side * 54);
    const now = win.performance.now();
    source = replay ? 0 : raf ? pendulumAngle((now - start) / 1000, source, target) : target * 54;
    win.cancelAnimationFrame(raf);
    target = side;
    start = now;
    if (!base || !visible || reducedMotion(canvas)) settle();
    else paint(now);
  }
  const resize = new win.ResizeObserver(fit);
  const visibility = new win.IntersectionObserver(([entry]) => {
    if (visible !== entry.isIntersecting) {
      visible = entry.isIntersecting;
      settle();
    }
  });
  resize.observe(canvas);
  visibility.observe(canvas);
  preference.addEventListener('change', settle);
  doc.addEventListener('visibilitychange', settle);
  fit();
  return {
    show,
    destroy() {
      resize.disconnect();
      visibility.disconnect();
      win.cancelAnimationFrame(raf);
      preference.removeEventListener('change', settle);
      doc.removeEventListener('visibilitychange', settle);
    },
  };
}
