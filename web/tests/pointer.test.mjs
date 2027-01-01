import test from 'node:test';
import assert from 'node:assert/strict';
import { PortraitField } from '../dist/renderer.mjs';
import { isPressed } from '../dist/echo.mjs';

function fixture() {
  const window = new EventTarget(),
    document = new EventTarget();
  let now = 0;
  Object.assign(globalThis, { window, document, performance: { now: () => now } });
  const field = new PortraitField(),
    stage = new EventTarget(),
    reduced = new EventTarget();
  const captured = new Set();
  stage.getBoundingClientRect = () => ({ left: 100, top: 60, width: 800, height: 400 });
  stage.setPointerCapture = (id) => captured.add(id);
  stage.hasPointerCapture = (id) => captured.has(id);
  stage.releasePointerCapture = (id) => captured.delete(id);
  field.bind(stage, reduced);
  function emit(type, props = {}) {
    const event = Object.assign(
      new Event(type, { cancelable: true }),
      {
        pointerId: 1,
        pointerType: 'mouse',
        isPrimary: true,
        clientX: 700,
        clientY: 160,
        button: 0,
        buttons: 0,
      },
      props,
    );
    stage.dispatchEvent(event);
    return event;
  }
  function step(ms) {
    field.sample(ms / 1000, Math.min(0.1, (ms - now) / 1000), 800, 400, 50, -0.2);
    now = ms;
  }
  return { field, window, document, reduced, emit, step, captured };
}

test('pointer and release wave use the same projected location after resize', () => {
  const { field, emit, step } = fixture();
  emit('pointermove');
  step(50);
  assert.equal(field.focus[0], 4);
  assert.ok(Math.abs(field.focus[1] - 2.8) < 0.0001);
  assert.ok(emit('pointerdown').defaultPrevented);
  step(300);
  emit('pointerup');
  step(320);
  assert.ok(field.pulse[3] > 0);
  const radius = field.pulse[2];
  field.sample(0.45, 0.1, 400, 500, 55, -0.2);
  assert.equal(field.focus[0], field.pulse[0]);
  assert.equal(field.focus[1], field.pulse[1]);
  assert.ok(field.pulse[2] > radius);
  step(1800);
  assert.equal(field.pulse[3], 0);
});

test('holding gathers more energy than a tap and releasing outside cancels it', () => {
  function press(ms) {
    const { field, emit, step } = fixture();
    emit('pointerdown');
    step(ms);
    emit('pointerup');
    step(ms + 20);
    return field.pulse[3];
  }
  assert.ok(press(900) > press(80));
  const { field, emit, step } = fixture();
  emit('pointerdown');
  step(500);
  emit('pointermove', { clientY: 520, buttons: 1 });
  emit('pointerup', { clientY: 520 });
  step(550);
  assert.equal(isPressed(field), false);
  assert.equal(field.inside, false);
  assert.equal(field.pulse[3], 0);
});

test('fast mice retain a bounded trail that clears after leaving', () => {
  for (const hz of [60, 120, 240, 1000]) {
    const { field } = fixture();
    for (let i = 0; i < hz; i++) field.move(i / hz, 0.5, i / hz);
    field.sample(1, 0.016, 800, 400, 50, -0.2);
    assert.ok(field.path.length >= 16 && field.path.length <= 52);
    assert.ok(field.path.at(-1).time - field.path[0].time > 0.33);
    field.inside = false;
    for (let i = 1; i <= 9; i++) field.sample(1 + i * 0.1, 0.1, 800, 400, 50, -0.2);
    assert.equal(field.path.length, 0);
    assert.equal(field.focus[2], 0);
  }
});

test('a resting pointer dims, but a sustained press stays illuminated', () => {
  const { field, emit, step } = fixture();
  emit('pointermove');
  step(150);
  assert.ok(field.focus[2] > 0.85);
  step(3400);
  step(3500);
  assert.ok(field.focus[2] > 0.2 && field.focus[2] < 0.3);
  emit('pointerdown');
  step(3600);
  step(8000);
  assert.ok(field.focus[2] > 0.96 && field.focus[3] > 0.85);
});

test('blur, page hide, lost capture and reduced motion remove stale input', () => {
  for (const cause of ['blur', 'visibilitychange', 'lostpointercapture', 'pointercancel', 'change']) {
    const { window, document, reduced, field, emit, step, captured } = fixture();
    emit('pointerdown');
    step(600);
    assert.ok(field.focus[3] > 0.4);
    if (cause === 'change') reduced.matches = true;
    const target = { blur: window, visibilitychange: document, change: reduced }[cause];
    if (target) target.dispatchEvent(new Event(cause));
    else emit(cause);
    assert.equal(isPressed(field), false);
    assert.equal(captured.size, 0);
    assert.equal(field.path.length, 0);
    assert.ok(field.focus.every((n) => n === 0));
    if (reduced.matches) {
      emit('pointermove');
      emit('pointerdown');
      step(1200);
      assert.equal(field.inside, false);
      assert.equal(isPressed(field), false);
    }
  }
});

test('right-click and secondary touches do not take control, a tap has no stuck hover', () => {
  const { field, emit, step } = fixture();
  assert.ok(!emit('pointerdown', { button: 2 }).defaultPrevented);
  emit('pointerdown', { isPrimary: false, pointerId: 2 });
  assert.equal(isPressed(field), false);
  const touch = { pointerId: 3, pointerType: 'touch' };
  assert.ok(!emit('pointerdown', touch).defaultPrevented);
  step(200);
  emit('pointerup', { pointerId: 2, pointerType: 'touch', isPrimary: false });
  assert.equal(isPressed(field), true);
  emit('pointerup', touch);
  step(250);
  assert.equal(field.inside, false);
  assert.ok(field.pulse[3] > 0);
});
