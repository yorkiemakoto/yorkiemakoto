// Each clip is analysed once. Audio, facial motion and captions all use the
// same output clock, including the device's playback latency.
const SAMPLE_RATE = 24000;
const BLOCK_SIZE = 480;
const BLOCK_TIME = BLOCK_SIZE / SAMPLE_RATE;
const silentMotion = {level:0, open:0, round:0, air:0};

function sentenceEnd(text, final, first) {
  const stop = /[。！？!?；;\n]+[”’」』）】"]*|\.(?=\s|$)/u.exec(text);
  // A period at the end of a packet might be part of a decimal or a URL.
  if (stop && stop.index < 150 && (final || stop[0] !== '.' || stop.index + 1 < text.length)) {
    return stop.index + stop[0].length;
  }
  // Start the first breath early. Keep short clauses together for natural prosody.
  const clause = /[，,、：:]\s*/gu;
  for (const part of text.matchAll(clause)) {
    if (part.index >= 150) break;
    if (part.index < (first ? 16 : 32)) continue;
    if (!final && part.index+1===text.length && /[:,]/.test(part[0])) continue;
    if (/[0-9]/.test(text[part.index-1]) && /[0-9]/.test(text[part.index+1])) continue;
    if (part[0] === ':' && text[part.index+1] === '/') continue;
    return part.index + part[0].length;
  }
  if (text.length <= 150) return final ? text.length : 0;
  const end = text.lastIndexOf(' ', 150);
  if (end > 75) return end + 1;
  return /[\uD800-\uDBFF]/.test(text[149]) ? 149 : 150;
}

// Use the same units for estimating a phrase's duration and for lighting it.
// Latin words take roughly a syllable per 3–4 letters. Punctuation rides with
// its neighbour, keeping quotation marks and commas off the next line.
function captionUnits(text) {
  const tokens = text.match(/[A-Za-z]+(?:['’\-][A-Za-z]+)*|[^\s]\p{M}*|\s+/gu) || [];
  const units = [];
  let prefix = '';
  for (const token of tokens) {
    if (/[\p{L}\p{N}]/u.test(token)) {
      const weight = /^[A-Za-z]/.test(token) ? Math.max(1,token.length/3.6) : 1;
      units.push({text:prefix+token,weight});
      prefix = '';
    } else if (prefix || !units.length || /^[“‘「『（(《【]$/u.test(token)) prefix += token;
    else units.at(-1).text += token;
  }
  if (prefix && units.length) units.at(-1).text += prefix;
  return units;
}

const wordBreaks = typeof Intl.Segmenter === 'function' && new Intl.Segmenter('zh',{granularity:'word'});
function captionPhrases(text) {
  const units = captionUnits(text);
  const boundaries = new Set();
  if (wordBreaks) for (const word of wordBreaks.segment(text)) boundaries.add(word.index);
  let offset = 0;
  for (const unit of units) {
    offset += unit.text.length;
    unit.width = 0;
    for (const ch of unit.text) unit.width += ch.charCodeAt(0)<128 ? .53 : 1;
    unit.penalty = /[，、：；。！？,!?:;]\s*$/u.test(unit.text) ? 0 :
      (!wordBreaks || boundaries.has(offset) ? 14 : 62);
  }
  // Score the entire clip so a short tail can borrow words from the previous
  // caption. Favor breath groups, then word boundaries, then character breaks.
  const scores = new Array(units.length+1).fill(Infinity);
  const next = [];
  scores[units.length] = 0;
  for (let i=units.length-1; i>=0; i--) {
    let width = 0, weight = 0;
    for (let j=i; j<units.length; j++) {
      width += units[j].width;
      weight += units[j].weight;
      if (width>20 && j>i) break;
      const cost = scores[j+1] + 14 + (width-13)**2*.36 + Math.max(0,6-weight)**2*4
        + (j===units.length-1 ? 0 : units[j].penalty);
      if (cost < scores[i]) {
        scores[i] = cost;
        next[i] = {end:j+1,weight};
      }
    }
  }
  const phrases = [];
  for (let i=0; i<units.length; i=next[i].end) {
    const {end,weight} = next[i];
    phrases.push({text:units.slice(i,end).map(unit=>unit.text).join('').trim(),weight});
  }
  return phrases;
}

// Compare two broad frequency bands after pre-emphasis. Vowel quality
// changes lip shape even when two syllables have the same loudness.
function bandpass(freq, q){
  const omega = 2*Math.PI*freq/SAMPLE_RATE;
  const alpha = Math.sin(omega)/(2*q);
  const gain = alpha/(1+alpha), a = 2*Math.cos(omega)/(1+alpha), b = (1-alpha)/(1+alpha);
  let x1=0, x2=0, y1=0, y2=0;
  return x => {
    const y = gain*(x-x2) + a*y1 - b*y2;
    x2=x1; x1=x; y2=y1; y1=y;
    return y;
  };
}

// Match punctuation to real pauses first. Interpolate the words between
// those anchors using voiced time, so even a long silence holds the line.
function timeCaptions(text, first, last, rms, floor, spokenTime) {
  const phrases = captionPhrases(text);
  const units = phrases.flatMap(phrase => {
    phrase.starts = [];
    return captionUnits(phrase.text).map(unit=>({...unit,phrase}));
  });
  if (!units.length) return [];
  const gaps = [];
  for (let i=first; i<last; i++) {
    if (rms[i]>=floor) continue;
    const start = i;
    while (i<last && rms[i]<floor) i++;
    if (i-start>=4) gaps.push(i);
  }
  const total = units.reduce((sum,unit)=>sum+unit.weight,0);
  let from = first, weight = 0, previous = 0, startUnit = 0;
  for (let i=0; i<units.length; i++) {
    weight += units[i].weight;
    const final = i===units.length-1;
    if (!final && !/[，、：；。！？,!?:;.]\s*[”’」』）】"]?\s*$/u.test(units[i].text)) continue;
    let to = last+1;
    if (!final) {
      const rate = (spokenTime[last+1]-spokenTime[from])/(total-previous);
      const target = spokenTime[from]+rate*(weight-previous);
      let distance = Math.min(16,rate*1.65);
      for (const gap of gaps) {
        const error = Math.abs(spokenTime[gap]-target);
        if (gap>from && error<distance) {
          to=gap;
          distance=error;
        }
      }
      if (to===last+1) continue;
    }
    const rate = (spokenTime[to]-spokenTime[from])/(weight-previous);
    let elapsed = 0, frame = from;
    for (let j=startUnit; j<=i; j++) {
      const {phrase,weight:duration} = units[j];
      const target = spokenTime[from]+elapsed*rate;
      while (frame<to-1 && spokenTime[frame]<target) frame++;
      while (frame<to-1 && rms[frame]<floor) frame++;
      phrase.starts.push(frame);
      elapsed+=duration;
    }
    from=to;
    previous=weight;
    startUnit=i+1;
  }
  return phrases;
}

function analyseSpeech(buffer, text) {
  const samples = buffer.getChannelData(0);
  const count = Math.ceil(samples.length / BLOCK_SIZE);
  const rms = new Float32Array(count);
  const brightness = new Float32Array(count);
  const aperture = new Float32Array(count), rounding = new Float32Array(count);
  const body = bandpass(700,1.6), front = bandpass(2300,1.9);
  const clamp = x => Math.max(0,Math.min(1,x));
  for (let i=0; i<count; i++) {
    const start = i * BLOCK_SIZE, end = Math.min(start + BLOCK_SIZE, samples.length);
    let energy = 0, changes = 0, mid = 0, high = 0;
    for (let k=start; k<end; k++) {
      const sample = samples[k];
      energy += sample * sample;
      const diff = sample - (samples[k-1] || 0);
      changes += diff * diff;
      mid += body(diff)**2;
      high += front(diff)**2;
    }
    rms[i] = Math.sqrt(energy / (end-start));
    brightness[i] = Math.sqrt(changes / (energy + 1e-8));
    const m = Math.sqrt(mid/(changes+1e-9)), h = Math.sqrt(high/(changes+1e-9));
    aperture[i] = clamp((m-.12)*1.86);
    // Negative rounding widens the corners on brighter, front vowels.
    rounding[i] = clamp((.33-h)*4.45)*(1-.48*aperture[i]) - clamp((h-m)*3);
  }
  const reference = Math.max(.025, rms.slice().sort()[Math.floor(count * .91)]);
  const floor = Math.min(.006, reference * .046);
  const first = rms.findIndex(value => value > floor);
  if (first < 0) throw Error('这段语音没有声音，可以重播');
  let last = count - 1;
  while (last > first && rms[last] < floor) last--;

  const frames = [];
  const spokenTime = new Float32Array(count+1);
  let mouth = 0, round = 0;
  for (let i=0; i<count; i++) {
    const level = Math.min(1, Math.sqrt(Math.max(0, rms[i]-floor*.55) / reference));
    // High-frequency consonants move air with less jaw travel. Softer vowels
    // narrow the corners. A small look-ahead lets the lips lead the sound.
    const air = level * Math.min(1, Math.max(0, (brightness[i]-.25)*1.9));
    const vowel = level - .82 * air;
    const target = clamp((vowel-.09)/.91)*(.27+.73*aperture[i]);
    mouth += (target-mouth) * (target > mouth ? .53 : .37);
    round += (vowel*rounding[i] - round)*.39;
    frames.push({level, open:mouth, round, air});
    // Time advances at near-constant speed through voiced blocks and holds
    // across silence. Word times are estimates within the clip.
    spokenTime[i+1] = spokenTime[i] + Math.min(1, level*2.8);
  }

  const phrases = timeCaptions(text, first, last, rms, floor, spokenTime);
  return {buffer, frames, phrases, first, last};
}

class ReplyVoice {
  constructor(report, changed, progress) {
    this.report = report;
    this.changed = changed;
    this.progress = progress;
    this.enabled = localStorage.getItem('echo.voice') !== 'off';
    this.nodes = new Map();
    this.reset(true);
  }

  reset(forget = false) {
    this.controller?.abort();
    this.controller = new AbortController();
    for (const [node,gain] of this.nodes) {
      const now = this.ctx.currentTime;
      // A short release avoids a click when the user speaks over a vowel.
      if (this.ctx.state === 'running') {
        gain.gain.cancelScheduledValues(now);
        gain.gain.setValueAtTime(gain.gain.value,now);
        gain.gain.linearRampToValueAtTime(0,now+.012);
        node.stop(now+.012);
      } else {
        node.stop();
        node.disconnect();
        gain.disconnect();
      }
    }
    clearTimeout(this.gapTimer);
    this.gapTimer = 0;
    this.nodes.clear();
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.cues = [];
    this.waiting = [];
    this.chunks = [];
    this.loading = [];
    this.pending = '';
    this.nextTime = 0;
    this.sealed = false;
    this.phase = 'idle';
    this.caption = '';
    this.motion = silentMotion;
    if (forget) {
      this.plan = null;
      this.cache = new Map();
      this.cacheSeconds = 0;
    }
  }

  fail(message) {
    this.reset();
    this.changed();
    this.report(message);
  }

  unlock() {
    if (!this.enabled) return;
    const signal = this.controller.signal;
    try {
      this.ctx ??= new AudioContext();
      this.ctx.resume().catch(() => {
        if (!signal.aborted) this.fail('请点「重播」启用声音');
      });
    } catch { this.report('当前浏览器无法播放语音') }
  }

  begin() {
    if (!this.enabled || !this.ctx) return;
    this.phase = 'thinking';
    this.changed();
  }

  async togglePause() {
    const signal = this.controller.signal;
    if (this.phase === 'speaking') {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.phase = 'paused';
      this.motion = silentMotion;
      this.changed();
      try { await this.ctx.suspend() }
      catch { if (!signal.aborted) this.fail('暂停失败，可以重播') }
    } else if (this.phase === 'paused') {
      try { await this.ctx.resume() }
      catch { if (!signal.aborted) this.fail('无法继续播放，可以重播'); return }
      if (signal.aborted) return;
      this.phase = 'speaking';
      this.changed();
      this.tick();
    }
  }

  replay(text) {
    this.reset();
    this.unlock();
    this.begin();
    if (this.phase === 'idle') return;
    // Streaming may have split on a comma before a full stop arrived.
    // Reuse those exact clips when replaying the completed turn.
    if (!this.plan) return this.append(text,true);
    this.waiting = this.plan.slice();
    this.sealed = true;
    this.pump();
  }

  append(delta, final = false) {
    if (this.phase === 'idle') return;
    this.pending += delta;
    while (this.pending) {
      const cut = sentenceEnd(this.pending, final, !this.chunks.length);
      if (!cut) break;
      const text = this.pending.slice(0,cut).trim();
      this.pending = this.pending.slice(cut);
      if (/[\p{L}\p{N}]/u.test(text)) {
        this.chunks.push(text);
        this.waiting.push(text);
      }
    }
    if (final) this.plan = this.chunks;
    this.sealed = final;
    this.pump();
  }

  // Overlap synthesis with playback, but keep the playback order stable even
  // if a later clip finishes first. Limit advance synthesis on long answers.
  pump() {
    const signal = this.controller.signal;
    while (this.waiting.length && this.loading.length < 2 && this.cues.length + this.loading.length < 3) {
      const job = {text:this.waiting.shift()};
      this.loading.push(job);
      this.load(job.text,signal).then(clip => {
        if (signal.aborted) return;
        job.clip = clip;
        while (this.loading[0]?.clip) this.schedule(this.loading.shift().clip);
        this.pump();
      }).catch(error => {
        if (!signal.aborted) this.fail(error.message);
      });
    }
    this.tick();
  }

  async load(text,signal) {
    if (this.cache.has(text)) return this.cache.get(text);
    const res = await fetch('/api/speech', {
      method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({text}), signal
    });
    if (!res.ok) throw Error((await res.json()).error || '合成失败，可以重播');
    const bytes = await res.arrayBuffer();
    if (signal.aborted) return;
    if (!bytes.byteLength || bytes.byteLength%2) throw Error('音频不完整，可以重播');
    const pcm = new Int16Array(bytes);
    const buffer = this.ctx.createBuffer(1, pcm.length, SAMPLE_RATE);
    const channel = buffer.getChannelData(0);
    for (let i=0; i<pcm.length; i++) channel[i] = pcm[i]/32768;
    const clip = analyseSpeech(buffer, text);
    if (!this.cache.has(text) && this.cacheSeconds + buffer.duration <= 120) {
      this.cache.set(text,clip);
      this.cacheSeconds += buffer.duration;
    }
    return clip;
  }

  schedule(clip) {
    const ctx = this.ctx;
    if (ctx.state !== 'running' && this.phase !== 'paused') throw Error('请点「重播」启用声音');
    clearTimeout(this.gapTimer);
    this.gapTimer = 0;
    const node = ctx.createBufferSource(), gain = ctx.createGain();
    node.buffer = clip.buffer;
    node.connect(gain);
    gain.connect(ctx.destination);
    const signal = this.controller.signal;
    this.nodes.set(node,gain);
    node.onended = () => {
      this.nodes.delete(node);
      node.disconnect();
      gain.disconnect();
      if (signal.aborted) return;
      // Browsers suspend animation frames on background tabs. Keep feeding
      // the audio queue there, without advancing to a new cue while paused.
      if (document.hidden && this.phase !== 'paused') {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
        this.tick();
      }
    };
    const offset = Math.max(0, (clip.first-3) * BLOCK_TIME);
    const stop = Math.min(clip.buffer.duration, (clip.last+6) * BLOCK_TIME);
    const start = Math.max(ctx.currentTime+.025, this.nextTime);
    const end = start + stop - offset;
    const fade = Math.min(.006,(end-start)/3);
    gain.gain.setValueAtTime(0,start);
    gain.gain.linearRampToValueAtTime(1,start+fade);
    gain.gain.setValueAtTime(1,end-fade);
    gain.gain.linearRampToValueAtTime(0,end);
    this.nextTime = end + .055;
    this.cues.push({clip, origin:start-offset, end});
    node.start(start, offset, stop-offset);
  }

  outputTime() {
    const stamp = this.ctx.getOutputTimestamp?.();
    return !document.hidden && stamp?.performanceTime > 0 ? stamp.contextTime : this.ctx.currentTime;
  }

  // Rendering and caption updates can land in either order on a slow frame.
  // Sample directly from the device clock instead of displaying the last pose.
  sampleMotion(now) {
    if (this.phase === 'paused' || !this.cues.length) return silentMotion;
    now ??= this.outputTime();
    const cue = this.cues.find(c=>now<c.end);
    if (!cue) return silentMotion;
    const {clip,origin} = cue;
    const position = (now-origin)/BLOCK_TIME;
    const frame = Math.floor(position), fraction = position-frame;
    const from = clip.frames[frame+1] || silentMotion, to = clip.frames[frame+2] || silentMotion;
    return {
      level:from.level+(to.level-from.level)*fraction,
      open:from.open+(to.open-from.open)*fraction,
      round:from.round+(to.round-from.round)*fraction,
      air:from.air+(to.air-from.air)*fraction
    };
  }

  tick() {
    if (this.frame || this.phase === 'idle' || this.phase === 'paused') return;
    const now = this.outputTime();
    if (this.cues.length && this.ctx.state !== 'running') {
      this.fail('语音播放已中断，可以重播');
      return;
    }
    if (this.cues.length && now >= this.cues[0].end) {
      this.cues.shift();
      this.pump();
      return;
    }
    const cue = this.cues[0];
    if (!cue && this.sealed && !this.loading.length && !this.waiting.length) {
      this.reset();
      this.changed();
      return;
    }

    this.motion = silentMotion;
    if (!cue) {
      if (this.phase === 'speaking') {
        this.progress(Infinity);
        if (!this.gapTimer) this.gapTimer = setTimeout(() => {
          this.gapTimer = 0;
          if (this.phase === 'speaking' && !this.cues.length) {
            this.phase = 'thinking';
            this.changed();
          }
        },480);
      }
      return;
    }
    const {clip,origin} = cue;
    const frame = Math.floor((now-origin)/BLOCK_TIME);
    this.motion = this.sampleMotion(now);
    if (frame >= clip.first) {
      let phrase = clip.phrases[0];
      for (const candidate of clip.phrases) {
        if (candidate.starts[0] > frame) break;
        phrase = candidate;
      }
      if (phrase) {
        if (this.phase !== 'speaking' || this.caption !== phrase.text) {
          this.phase = 'speaking';
          this.caption = phrase.text;
          this.changed();
        }
        let word = 0;
        while (word+1<phrase.starts.length && phrase.starts[word+1]<=frame) word++;
        this.progress(frame>clip.last ? Infinity : word);
      }
    }
    this.frame = requestAnimationFrame(() => { this.frame = 0; this.tick() });
  }
}
