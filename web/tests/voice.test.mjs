import test from 'node:test';
import assert from 'node:assert/strict';
import { player, analyseSpeech, captionPhrases, captionUnits, sentenceEnd } from '../dist/echo.mjs';
import { AudioDevice } from '../dist/audio.mjs';

function loadVoice() {
  const frames = new Map(),
    starts = [],
    errors = [],
    progress = [];
  let serial = 0;
  class Context {
    currentTime = 0;
    state = 'running';
    async resume() {
      this.state = 'running';
    }
    async suspend() {
      this.state = 'suspended';
    }
    createBuffer(channels, length, rate) {
      const samples = new Float32Array(length);
      return { duration: length / rate, getChannelData: () => samples };
    }
    createGain() {
      return {
        gain: {
          value: 1,
          setValueAtTime() {},
          linearRampToValueAtTime() {},
          cancelScheduledValues() {},
        },
        connect() {},
        disconnect() {},
      };
    }
    createBufferSource() {
      return {
        start(time, offset, duration) {
          starts.push({ time, offset, duration });
        },
        stop() {
          this.stopped = true;
        },
        connect() {},
        disconnect() {},
      };
    }
  }
  Object.assign(globalThis, {
    document: { hidden: false },
    AudioContext: Context,
    requestAnimationFrame: (fn) => {
      frames.set(++serial, fn);
      return serial;
    },
    cancelAnimationFrame: (key) => frames.delete(key),
  });
  const device = new AudioDevice();
  const voice = player(
    device,
    (err) => errors.push(err),
    () => {},
    (index) => progress.push(index),
  );
  function step(time) {
    device.ctx.currentTime = time;
    const callbacks = [...frames.values()];
    frames.clear();
    callbacks.forEach((fn) => fn());
  }
  voice.unlock();
  voice.begin();
  return { voice, device, errors, progress, step, starts };
}

function audio(blocks) {
  const samples = new Float32Array(480 * blocks.length);
  for (let i = 0; i < samples.length; i++) {
    const freq = blocks[Math.floor(i / 480)];
    samples[i] = 0.22 * Math.sin((2 * Math.PI * freq * i) / 24000);
  }
  return { duration: samples.length / 24000, getChannelData: () => samples };
}
const tone = (frequency, n = 12) => Array(n).fill(frequency);
const flush = () => new Promise((resolve) => setImmediate(resolve));

test('caption layout avoids short tails and preserves mixed-language content', () => {
  const lines = captionPhrases('我是 Yorkie，写代码的，习惯先做能跑的小东西再谈宏大设计。');
  assert.equal(lines.length, 2);
  assert.equal(lines[0].text, '我是 Yorkie，写代码的，');
  assert.ok(lines[1].text.endsWith('宏大设计。'));
  const text = '“Project Me” 的 3.14 版本，今天上线！';
  assert.equal(
    captionUnits(text)
      .map((u) => u.text)
      .join(''),
    text,
  );
  assert.equal(captionPhrases('……').length, 0);
});

test('stream boundaries keep decimals, timestamps and quoted speech together', () => {
  for (const part of [
    '从版本 3.',
    '还在用 3.14',
    '明天的产品讨论会可能需要改到 18:30',
    '我们需要把这些细节全部计算一遍 1,000',
  ]) {
    assert.equal(sentenceEnd(part, false, true), 0);
  }
  const phrase = '他说“再试一次。”';
  assert.equal(sentenceEnd(phrase + '我点点头。', false, true), phrase.length);
  assert.equal(sentenceEnd('好', true, true), 1);
});

test('a pause holds the caption and closes the mouth before the next word', () => {
  const buffer = audio([...tone(0, 8), ...tone(700), ...tone(0, 24), ...tone(320), ...tone(0, 6)]);
  const clip = analyseSpeech(buffer, '啊，乌。');
  assert.equal(clip.first, 8);
  assert.equal(clip.last, 55);
  assert.equal(clip.phrases[0].starts[1], 44);
  assert.ok(clip.frames[37].open < 0.01);
  assert.ok(clip.frames[18].open > clip.frames[53].open);
  assert.ok(clip.frames[18].round < clip.frames[53].round);
  assert.equal(analyseSpeech(audio(tone(0)), '静音'), undefined);
});

test('out-of-order responses play in order, pause freezes the clock, replay reuses clips', async () => {
  const { voice, device, starts, step, progress, errors } = loadVoice();
  const loads = [];
  const buffer = audio([...tone(0, 8), ...tone(650, 20), ...tone(0, 12)]);
  device.load = async () => new Promise((resolve) => loads.push(() => resolve(buffer)));
  const a = '我们先尝试把第一个能跑起来的版本做出来，',
    b = '再继续。';
  voice.append(a, false);
  voice.append(b, true);
  assert.equal(loads.length, 2);
  loads[1]();
  await flush();
  assert.equal(starts.length, 0);
  loads[0]();
  await flush();
  assert.equal(starts.length, 2);
  assert.ok(starts[0].offset > 0);
  assert.ok(starts[1].time > starts[0].time + starts[0].duration);
  step(0.12);
  assert.equal(voice.phase(), 'speaking');
  assert.ok(a.startsWith(voice.caption()));
  await voice.pause();
  assert.equal(voice.phase(), 'paused');
  assert.equal(device.ctx.state, 'suspended');
  assert.equal(voice.sample().open, 0);
  const count = progress.length;
  step(0.12);
  assert.equal(progress.length, count);
  await voice.pause();
  assert.equal(device.ctx.state, 'running');
  step(0.94);
  assert.equal(voice.caption(), b);
  step(2);
  assert.equal(voice.phase(), 'idle');
  voice.replay(a + b);
  await flush();
  assert.equal(starts.length, 4);
  assert.equal(loads.length, 2);
  assert.equal(errors.length, 0);
  voice.reset(true);
  assert.equal(device.nodes.size, 0);
  assert.deepEqual(voice.queue(), [0, 0]);
  voice.replay(a + b);
  assert.ok(loads.length > 2);
});

test('interrupting generation invalidates late speech responses', async () => {
  const { voice, device, starts, errors } = loadVoice();
  let finish, signal;
  device.load = (_, s) => {
    signal = s;
    return new Promise((resolve) => {
      finish = resolve;
    });
  };
  voice.append('旧问题。', true);
  voice.reset(true);
  voice.begin();
  finish(null);
  await flush();
  assert.ok(signal.aborted);
  assert.equal(starts.length, 0);
  assert.equal(errors.length, 0);
  assert.equal(voice.phase(), 'thinking');
});

test('bad audio returns to text and never schedules a source', async () => {
  const { voice, device, starts, errors } = loadVoice();
  globalThis.fetch = async () => ({ ok: true, arrayBuffer: async () => new ArrayBuffer(1) });
  voice.append('失败时保留文字。', true);
  await flush();
  assert.equal(voice.phase(), 'idle');
  assert.match(errors[0], /音频不完整/);
  assert.equal(starts.length, 0);
});

test('device output latency controls both the rendered jaw and the subtitle', async () => {
  const { voice, device, step, progress } = loadVoice();
  const buffer = audio([...tone(740, 10), ...tone(0, 16), ...tone(310, 10)]);
  let playhead = 0;
  device.ctx.getOutputTimestamp = () => ({ contextTime: playhead, performanceTime: 1 });
  device.load = async () => buffer;
  voice.append('啊，乌。', true);
  await flush();
  playhead = 0.14;
  step(0.6);
  assert.ok(voice.sample().open > 0.7);
  assert.equal(progress.at(-1), 0);
  playhead = 0.44;
  step(0.7);
  assert.ok(voice.sample().open < 0.01);
  assert.equal(progress.at(-1), 0);
  playhead = 0.66;
  step(0.9);
  assert.equal(progress.at(-1), 1);
  assert.equal(voice.phase(), 'speaking');
  playhead = 0.82;
  step(1.2);
  assert.equal(voice.phase(), 'idle');
});

test('a long response keeps the synthesis queue bounded even with cached clips', async () => {
  const { voice, device, step, starts } = loadVoice();
  const buffer = audio(tone(720));
  device.load = async () => buffer;
  voice.append('一。二。三。四。五。六。七。', true);
  await flush();
  assert.equal(starts.length, 3);
  assert.equal(voice.queue()[0], 4);
  for (let i = 0; i < 7; i++) {
    step(voice.queue()[2] + 0.001);
    await flush();
    assert.ok(voice.queue().length - 2 <= 3);
  }
  assert.equal(voice.phase(), 'idle');
  assert.equal(starts.length, 7);
});
