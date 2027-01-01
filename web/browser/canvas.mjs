import { drawFallback, smoothEdge } from './echo.mjs';

// A lightweight seed while the scan is in flight. Keep its clock running
// into the first orbit so a slow download never cuts to a different scene.
export function spark(canvas, time, progress) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  canvas.hidden = false;
  const w = canvas.clientWidth, h = canvas.clientHeight, d = Math.min(2, devicePixelRatio);
  if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(h * d);
  }
  const r = Math.min(h * .129, w * .134);
  const fade = smoothEdge(0, .25, time) * (1 - smoothEdge(.18, .54, progress));
  ctx.save();
  ctx.setTransform(d, 0, 0, d, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.translate(w / 2, h * .5855 - r * .78);
  ctx.globalCompositeOperation = 'lighter';
  ctx.globalAlpha = fade;
  const size = r * (1.04 + .17 * Math.sin(4 * time) + 1.5 * progress);
  const halo = ctx.createRadialGradient(0, 0, 0, 0, 0, size);
  halo.addColorStop(0, '#d8fbff');
  halo.addColorStop(.046, '#80cfffaa');
  halo.addColorStop(.27, '#6977ff37');
  halo.addColorStop(1, '#6740ff00');
  ctx.fillStyle = halo;
  ctx.fillRect(-size, -size, 2 * size, 2 * size);
  for (let i = 0; i < 380; i++) {
    const f = (i * .618034 + time * .21) % 1;
    const a = Math.PI * (i % 2) + time * 1.9 - f * 4.25 + .28 * Math.sin(i * 1.41);
    const distance = (.1 + 1.9 * f * f) * r * (1 + progress * 2);
    ctx.fillStyle = i % 2 ? '#88eaff' : '#c4adff';
    ctx.globalAlpha = fade * f * (1 - f) * 3.2;
    ctx.fillRect(distance * Math.cos(a), distance * (.47 * Math.sin(a) - .13 * Math.cos(a)), 1.3, 1.3);
  }
  ctx.restore();
}

export function softwarePortrait(canvas, points) {
  const ctx = canvas.getContext('2d');
  const shades = (blue) =>
    Array.from(
      { length: 32 },
      (_, i) =>
        'rgba(' +
        Math.round(115 + 3.4 * i) +
        ',' +
        Math.round((blue ? 160 : 130) + 2.9 * i) +
        ',255,' +
        i / 32 +
        ')',
    );
  const violet = shades(false),
    cyan = shades(true);
  function pixel(x, y, size, shade, blue) {
    ctx.fillStyle = (blue ? cyan : violet)[shade];
    ctx.fillRect(x, y, size, size);
  }
  return (scene) => {
    const { d, w, h } = scene;
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, w, h);
    drawFallback(points, scene, pixel);
  };
}

// The fine light filaments are drawn above the points, also in the 2D
// fallback. They share the scene clock; there is no separate animation loop.
export function pointerLight(canvas) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};
  const tau = 2 * Math.PI;
  const ice = '142,246,255',
    violet = '184,151,255',
    white = '228,252,255';
  const color = (rgb, a) => 'rgba(' + rgb + ',' + a + ')';

  function bloom(x, y, size, rgb, alpha) {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, size);
    gradient.addColorStop(0, color(rgb, alpha));
    gradient.addColorStop(0.32, color(rgb, alpha * 0.36));
    gradient.addColorStop(1, color(rgb, 0));
    ctx.fillStyle = gradient;
    ctx.fillRect(x - size, y - size, size * 2, size * 2);
  }

  function tail(path, time, w, h, power, tone) {
    if (path.length < 2) return;
    const end = path.at(-1);
    let distance = 0;
    for (let i = 1; i < path.length; i++) {
      distance += Math.hypot((path[i].u - path[i - 1].u) * w, (path[i].v - path[i - 1].v) * h);
    }
    if (distance < 2) return;
    const speed = Math.min(1, distance / Math.max(0.01, end.time - path[0].time) / 900);
    const gain = Math.min(1, distance / 70) * (1 - smoothEdge(0, 0.4, time - end.time));
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // A wide transparent core, then two narrower interweaving strands.
    for (let band = 0; band < 3; band++) {
      ctx.beginPath();
      let x = end.u * w,
        y = end.v * h;
      ctx.moveTo(x, y);
      for (let i = path.length - 2; i >= 0; i--) {
        const p = path[i],
          next = path[i + 1];
        const dx = (next.u - p.u) * w,
          dy = (next.v - p.v) * h;
        const age = Math.max(0, Math.min(1, (time - p.time) / 0.44));
        const sway =
          (band === 2 ? -1 : 1) *
          Math.sin(17 * age + time * 3) *
          (2 + 7 * power + 6 * speed) *
          Math.sin(age * Math.PI);
        const step = sway / Math.max(1, Math.hypot(dx, dy));
        const px = p.u * w - dy * step,
          py = p.v * h + dx * step;
        ctx.quadraticCurveTo(x, y, (x + px) / 2, (y + py) / 2);
        x = px;
        y = py;
      }
      ctx.lineTo(x, y);
      const gradient = ctx.createLinearGradient(end.u * w, end.v * h, x, y);
      gradient.addColorStop(0, color(white, 0.95));
      gradient.addColorStop(0.3, color(band === 2 ? violet : tone, 0.7));
      gradient.addColorStop(1, color(violet, 0));
      ctx.strokeStyle = gradient;
      ctx.globalAlpha = gain * (band === 0 ? 0.11 : band === 1 ? 0.94 : 0.68);
      ctx.lineWidth = band === 0 ? 6 + power * 4 + speed * 3 : band === 1 ? 1.15 + speed * 0.4 : 0.84;
      ctx.stroke();
    }
    // Fast swipes shed sparks along the normal to the trail.
    ctx.fillStyle = color(tone, 0.85);
    for (let i = 1; i < path.length; i++) {
      const p = path[i],
        prev = path[i - 1];
      const dx = (p.u - prev.u) * w,
        dy = (p.v - prev.v) * h;
      const age = Math.max(0, (time - p.time) / 0.44);
      const seed = p.time * 1725;
      const drift = ((7 + 25 * power) * Math.sin(seed) * age) / Math.max(1, Math.hypot(dx, dy));
      ctx.globalAlpha = gain * speed * (1 - age);
      const size = 1.35 + 0.59 * Math.cos(seed);
      ctx.fillRect(p.u * w + drift * dy, p.v * h - drift * dx, size, size);
    }
    ctx.restore();
  }

  function orbit(x, y, size, time, power, alpha, tone) {
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = alpha;
    bloom(0, 0, size * 2.7, tone, 0.16 + power * 0.12);
    bloom(0, 0, 11 + power * 9, ice, 0.68);
    // Tilted, precessing orbits. The near side casts the brightest light.
    for (let i = 0; i < 2; i++) {
      const dir = i === 0 ? 1 : -1;
      const theta = dir * (0.53 + 0.19 * Math.sin(time * 1.2 + i)) + 0.24 * Math.sin(time * 0.7);
      const phase = dir * time * (i ? 2.63 : 3.47) + i;
      const a = size * (i ? 0.78 : 1),
        b = a * (0.34 + 0.13 * Math.sin(time * 1.8 + i));
      const rgb = i ? violet : tone;
      ctx.save();
      ctx.rotate(theta);
      ctx.lineWidth = 0.8;
      for (let j = 0; j < 14; j++) {
        const u = phase - j * 0.37;
        ctx.beginPath();
        ctx.ellipse(0, 0, a, b, 0, u - 0.38, u);
        ctx.strokeStyle = color(rgb, (0.8 - j * 0.054) * (0.72 + 0.26 * Math.sin(u)));
        ctx.stroke();
      }
      const px = Math.cos(phase) * a,
        py = Math.sin(phase) * b;
      bloom(px, py, 5.5, rgb, 0.8);
      ctx.fillStyle = color(white, 0.99);
      ctx.fillRect(px - 1, py - 1, 2, 2);
      ctx.restore();
    }
    // Flecks spiral in from different depths while the button is held.
    const count = 28 + Math.round(power * 90);
    for (let i = 0; i < count; i++) {
      const t = (i * 0.618034 + time * (0.26 + 0.13 * Math.sin(i))) % 1;
      const angle = i * 2.4 + t * 4.7 + time * 0.6;
      const radius = size * (0.23 + (1 - t) ** 2 * (2.25 + 0.96 * power));
      const px = Math.cos(angle) * radius,
        py = Math.sin(angle) * radius * (0.74 + 0.19 * Math.sin(i));
      const s = 0.75 + 1.12 * t;
      ctx.fillStyle = color(i % 3 ? tone : violet, (0.5 + 0.4 * power) * Math.sin(t * Math.PI));
      ctx.fillRect(px, py, s, s);
    }
    ctx.fillStyle = color(white, 0.95);
    ctx.beginPath();
    ctx.arc(0, 0, 2.1 + power * 1.4, 0, tau);
    ctx.fill();
    ctx.restore();
  }

  function wave(x, y, radius, alpha, charge, tone) {
    ctx.save();
    ctx.translate(x, y);
    ctx.globalAlpha = alpha;
    ctx.strokeStyle = color(tone, 0.13);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, tau);
    ctx.stroke();
    for (let i = 0; i < 4; i++) {
      const a = (i * tau) / 4 + radius * 0.004;
      ctx.beginPath();
      ctx.arc(0, 0, radius, a, a + 0.66);
      ctx.strokeStyle = color(i % 2 ? violet : ice, 0.43);
      ctx.stroke();
    }
    // Translucent inner edge and small ionized streaks shed by the front.
    const scatter = 1 - smoothEdge(0.1, 1, 1 - alpha);
    const ring = ctx.createRadialGradient(0, 0, radius * 0.62, 0, 0, radius);
    ring.addColorStop(0, color(violet, 0));
    ring.addColorStop(0.91, color(tone, 0.035 + 0.024 * charge));
    ring.addColorStop(1, color(ice, 0.11));
    ctx.fillStyle = ring;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, tau);
    ctx.fill();
    ctx.strokeStyle = color(ice, 0.55 * scatter);
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let i = 0; i < 34; i++) {
      const a = i * 2.4 + radius * 0.00095;
      const d = radius * (0.58 + 0.24 * Math.cos(i * 8.4));
      const length = (8 + charge * 10) * (0.5 + 0.5 * Math.sin(i * 1.72));
      ctx.moveTo(d * Math.cos(a), d * Math.sin(a));
      ctx.lineTo((d + length) * Math.cos(a), (d + length) * Math.sin(a));
    }
    ctx.stroke();
    // The shock front shares its radius with the illuminated scan points.
    const count = 96 + Math.round(charge * 68);
    for (let i = 0; i < count; i++) {
      const a = i * 2.4,
        l = radius * (0.95 + 0.07 * Math.sin(i * 27.3));
      const s = 1 + 0.64 * Math.sin(i);
      ctx.fillStyle = color(i % 2 ? violet : tone, 0.64 + 0.3 * Math.cos(i * 12.8));
      ctx.fillRect(Math.cos(a) * l, Math.sin(a) * l, s, s);
    }
    ctx.restore();
  }

  return (field, time, w, h, d, r, center, thinking, speaking) => {
    const { focus, pulse, path } = field;
    if (!focus[2] && !pulse[3] && !path.length) {
      if (!canvas.hidden) canvas.hidden = true;
      return;
    }
    if (canvas.hidden) canvas.hidden = false;
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(h * d);
    }
    ctx.setTransform(d, 0, 0, d, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    const tone = thinking > 0.5 ? violet : ice;
    const power = focus[3];
    tail(path, time, w, h, power, tone);
    if (pulse[3] > 0)
      wave(
        w * 0.5 + pulse[0] * r,
        h * (1 - center) * 0.5 - pulse[1] * r,
        pulse[2] * r,
        pulse[3],
        field.charge,
        tone,
      );
    if (focus[2] > 0) {
      const onFace = 1 - smoothEdge(0.5, 1.5, Math.hypot(focus[0], focus[1] - 0.84));
      const opacity = focus[2] * (1 - onFace * (0.2 + speaking * 0.36));
      const size = Math.min(18, Math.max(12, 0.21 * r)) * (1 + power * 1.44);
      orbit(field.u * w, field.v * h, size, time, power, opacity, tone);
    }
  };
}

// Sample the outgoing caption's glyphs at their wrapped DOM positions.
export class CaptionDust {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.mask = document.createElement('canvas');
    this.ink = this.mask.getContext('2d', { willReadFrequently: true });
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)');
  }
  clear() {
    cancelAnimationFrame(this.frame);
    this.canvas.hidden = true;
  }
  dissolve(line) {
    this.clear();
    if (!this.ctx || !this.ink || this.reduced.matches || !line.firstChild) return;
    const box = line.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const w = Math.ceil(box.width),
      h = Math.ceil(box.height);
    this.mask.width = w;
    this.mask.height = h;
    const style = getComputedStyle(line),
      ink = this.ink;
    ink.font = style.fontWeight + ' ' + style.fontSize + ' ' + style.fontFamily;
    ink.textBaseline = 'middle';
    const range = document.createRange();
    const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const node = walker.currentNode;
      let index = 0;
      for (const glyph of node.data) {
        range.setStart(node, index);
        index += glyph.length;
        range.setEnd(node, index);
        if (!glyph.trim()) continue;
        const rect = range.getBoundingClientRect();
        ink.fillText(glyph, rect.left - box.left, rect.top - box.top + rect.height * 0.5);
      }
    }
    const pixels = ink.getImageData(0, 0, w, h).data,
      dots = [];
    for (let y = 1; y < h; y += 2)
      for (let x = 1; x < w; x += 2) {
        if (pixels[(y * w + x) * 4 + 3] < 72) continue;
        const drift = (x / w - 0.5) * 42;
        dots.push({
          x,
          y,
          dx: drift + Math.random() * 29 - 11,
          dy: 16 + Math.random() * 30,
          size: 0.65 + Math.random() * 1.1,
        });
      }
    if (!dots.length) return;
    const canvas = this.canvas,
      ctx = this.ctx;
    canvas.style.top = line.offsetTop - 48 + 'px';
    canvas.style.left = line.offsetLeft + 'px';
    canvas.width = w;
    canvas.height = h + 48;
    canvas.hidden = false;
    const start = performance.now(),
      stride = Math.max(1, Math.ceil(dots.length / 490));
    const paint = (now) => {
      const t = Math.max(0, (now - start) / 480);
      if (t >= 1 || this.reduced.matches) {
        this.clear();
        return;
      }
      ctx.clearRect(0, 0, w, h + 48);
      ctx.fillStyle = 'rgba(167,224,255,' + (1 - t) * 0.8 + ')';
      for (let i = 0; i < dots.length; i += stride) {
        const dot = dots[i];
        ctx.fillRect(dot.x + dot.dx * t * t, dot.y + 48 - dot.dy * Math.sqrt(t), dot.size, dot.size);
      }
      this.frame = requestAnimationFrame(paint);
    };
    this.frame = requestAnimationFrame(paint);
  }
}
