import {
  preparePortrait,
  newPose,
  animate,
  advanceAssembly,
  newField,
  moveField,
  pressField,
  releaseField,
  sampleField,
} from './echo.mjs';
import { gpuPortrait } from './gpu.mjs';
import { softwarePortrait, pointerLight, spark } from './canvas.mjs';

const silentMotion = { level: 0, open: 0, round: 0, air: 0 };

export class PortraitField {
  constructor() {
    this.clear();
  }
  clear() {
    Object.assign(this, newField());
  }
  move(u, v, now) {
    moveField(this, u, v, now);
  }
  press(now) {
    pressField(this, now);
  }
  release(now) {
    releaseField(this, now);
  }
  sample(now, dt, w, h, r, center) {
    sampleField(this, now, dt, w, h, r, center);
  }

  bind(stage, reduced) {
    let owner = null;
    const reset = () => {
      const id = owner;
      owner = null;
      this.clear();
      if (id !== null && stage.hasPointerCapture(id)) stage.releasePointerCapture(id);
    };
    const track = (event, now) => {
      const box = stage.getBoundingClientRect();
      if (box.width && box.height)
        this.move((event.clientX - box.left) / box.width, (event.clientY - box.top) / box.height, now);
    };
    stage.addEventListener('pointermove', (event) => {
      if (reduced.matches || !event.isPrimary || (owner !== null && event.pointerId !== owner)) return;
      if (owner === null && (event.pointerType === 'touch' || event.buttons)) return;
      track(event, performance.now() / 1000);
    });
    stage.addEventListener('pointerdown', (event) => {
      if (reduced.matches || !event.isPrimary || owner !== null || event.button !== 0) return;
      const now = performance.now() / 1000;
      track(event, now);
      if (!this.inside) return;
      // Keep an in-progress draft focused when the portrait is clicked.
      if (event.pointerType === 'mouse') event.preventDefault();
      owner = event.pointerId;
      stage.setPointerCapture(owner);
      this.press(now);
    });
    stage.addEventListener('pointerup', (event) => {
      if (event.pointerId !== owner) return;
      const now = performance.now() / 1000;
      track(event, now);
      this.release(now);
      owner = null;
      if (event.pointerType !== 'mouse') this.inside = false;
    });
    stage.addEventListener('pointerleave', (event) => {
      if (event.isPrimary && owner === null) this.inside = false;
    });
    const cancel = (event) => {
      if (event.pointerId === owner) reset();
    };
    stage.addEventListener('pointercancel', cancel);
    stage.addEventListener('lostpointercapture', cancel);
    window.addEventListener('blur', reset);
    document.addEventListener('visibilitychange', reset);
    reduced.addEventListener('change', reset);
  }
}

export async function drawCore(readMotion) {
  let canvas = document.querySelector('#core');
  const stage = canvas.parentElement;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const lightCanvas = stage.querySelector('#pointerLight');
  const start = performance.now();
  let loading = 0;
  function preview(ms) {
    if (reduced.matches) return;
    spark(lightCanvas, (ms - start) / 1000, 0);
    loading = requestAnimationFrame(preview);
  }
  loading = requestAnimationFrame(preview);
  let points;
  try {
    const response = await fetch('/portrait.bin');
    if (!response.ok) throw Error('数字人形象未能载入');
    points = preparePortrait(new Int16Array(await response.arrayBuffer()));
  } catch (error) {
    lightCanvas.hidden = true;
    throw error;
  } finally {
    cancelAnimationFrame(loading);
  }
  let draw,
    hardware = false,
    lost = false;
  function initialize() {
    try {
      const gl = canvas.getContext('webgl', { alpha: true, antialias: false, depth: false });
      if (!gl) throw Error('WebGL unavailable');
      draw = gpuPortrait(gl, points);
      hardware = true;
    } catch (error) {
      console.info('Using software portrait:', error.message);
      const replacement = canvas.cloneNode();
      canvas.replaceWith(replacement);
      canvas = replacement;
      draw = softwarePortrait(canvas, points);
      hardware = false;
    }
  }
  initialize();
  let last = 0,
    frame = 0,
    visible = true;
  const pose = newPose();
  const field = new PortraitField();
  const drawLight = pointerLight(lightCanvas);
  let assembly = 0;
  field.bind(stage, reduced);
  const radius = (w, h) => Math.min(h * 0.129, w * 0.134);
  const center = -0.171;

  function schedule() {
    if (!frame && visible && !document.hidden && !lost) frame = requestAnimationFrame(render);
  }
  canvas.addEventListener('webglcontextlost', (event) => {
    event.preventDefault();
    lost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => {
    lost = false;
    initialize();
    schedule();
  });
  function render(ms) {
    frame = 0;
    if (!visible || document.hidden || lost) return;
    const still = reduced.matches;
    const state = stage.dataset.state;
    const talking = state === 'speaking';
    const interval = hardware ? 16 : 50;
    if (!still && ms - last < interval - 0.5) {
      schedule();
      return;
    }
    const dt = last ? Math.max(0, Math.min(0.1, (ms - last) / 1000)) : 0;
    last = ms;
    const w = canvas.clientWidth,
      h = canvas.clientHeight;
    const d = Math.min(devicePixelRatio, 2);
    if (!w || !h) return;
    if (canvas.width !== Math.round(w * d) || canvas.height !== Math.round(h * d)) {
      canvas.width = Math.round(w * d);
      canvas.height = Math.round(h * d);
    }
    const time = still ? 0 : ms / 1000;
    const r = radius(w, h);
    field.sample(time, dt, w, h, r, center);
    const motion = talking && !still ? readMotion() : silentMotion;
    animate(pose, field, time, dt, still, state, document.activeElement?.id === 'message', motion.level);
    // Start on the first drawable frame. Never restart on resize, tab
    // changes or context recovery. A fast first question takes priority.
    assembly = advanceAssembly(assembly, dt, still, state);
    draw({ w, h, d, r, center, time, assembly, motion, field, ...pose });
    if (assembly < 0.54 && !field.focus[2] && !field.pulse[3]) {
      spark(lightCanvas, (ms - start) / 1000, assembly);
    } else {
      drawLight(field, time, w, h, d, r, center, pose.thinking, pose.speaking);
    }
    if (!still) schedule();
  }
  new MutationObserver(schedule).observe(stage, { attributes: true, attributeFilter: ['data-state'] });
  new ResizeObserver(schedule).observe(stage);
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    schedule();
  }).observe(stage);
  reduced.addEventListener('change', schedule);
  document.addEventListener('visibilitychange', schedule);
  schedule();
}
