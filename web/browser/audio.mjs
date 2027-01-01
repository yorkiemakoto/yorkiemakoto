// Browser I/O only. The player in MoonBit owns ordering, timing and replay.
export class AudioDevice {
  nodes = new Map();
  controller = new AbortController();
  frame = 0;
  timer = 0;
  unlock(fail) {
    try {
      this.ctx ??= new AudioContext();
      this.ctx.resume().catch(() => fail('请点「重播」启用声音'));
      return true;
    } catch {
      fail('当前浏览器无法播放语音');
      return false;
    }
  }
  pause(value, done, fail) {
    this.cancelFrame();
    (value ? this.ctx.suspend() : this.ctx.resume()).then(done, () =>
      fail('播放状态切换失败，可以重播'),
    );
  }
  cancelFrame() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }
  wake(callback) {
    if (!this.frame)
      this.frame = requestAnimationFrame(() => {
        this.frame = 0;
        callback();
      });
  }
  gap(callback) {
    if (!this.timer)
      this.timer = setTimeout(() => {
        this.timer = 0;
        callback();
      }, 480);
  }
  outputTime() {
    const stamp = this.ctx.getOutputTimestamp?.();
    return !document.hidden && stamp?.performanceTime > 0 ? stamp.contextTime : this.ctx.currentTime;
  }
  reset() {
    this.controller.abort();
    this.controller = new AbortController();
    this.cancelFrame();
    clearTimeout(this.timer);
    this.timer = 0;
    for (const [node, gain] of this.nodes) {
      const now = this.ctx.currentTime;
      if (this.ctx.state === 'running') {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value, now);
        gain.gain.linearRampToValueAtTime(0, now + 0.012);
        node.stop(now + 0.012);
      } else {
        node.stop();
        node.disconnect();
        gain.disconnect();
      }
    }
    this.nodes.clear();
  }
  async load(text, signal) {
    const res = await fetch('/api/speech', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, previous: this.previous }),
      signal,
    });
    if (!res.ok) throw Error((await res.json()).error || '合成失败，可以重播');
    const bytes = await res.arrayBuffer();
    signal.throwIfAborted();
    if (!bytes.byteLength || bytes.byteLength % 2) throw Error('音频不完整，可以重播');
    const pcm = new Int16Array(bytes);
    const buffer = this.ctx.createBuffer(1, pcm.length, 24000);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 32768;
    return buffer;
  }
  schedule(buffer, start, offset, duration, ended) {
    clearTimeout(this.timer);
    this.timer = 0;
    const node = this.ctx.createBufferSource(),
      gain = this.ctx.createGain();
    node.buffer = buffer;
    node.connect(gain);
    gain.connect(this.ctx.destination);
    this.nodes.set(node, gain);
    node.onended = () => {
      this.nodes.delete(node);
      node.disconnect();
      gain.disconnect();
      if (document.hidden) ended();
    };
    const end = start + duration,
      fade = Math.min(0.006, duration / 3);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(1, start + fade);
    gain.gain.setValueAtTime(1, end - fade);
    gain.gain.linearRampToValueAtTime(0, end);
    node.start(start, offset, duration);
  }
}
