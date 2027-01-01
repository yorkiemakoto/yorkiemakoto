///|
#external
pub type Device

///|
extern "js" fn Device::reset(self : Device) -> Unit =
  #| d => d.reset()

///|
extern "js" fn Device::unlock(self : Device, fail : (String) -> Unit) -> Bool =
  #| (d,fail) => d.unlock(fail)

///|
extern "js" fn Device::pause(
  self : Device,
  pause : Bool,
  done : () -> Unit,
  fail : (String) -> Unit,
) -> Unit =
  #| (d,p,done,fail) => d.pause(p,done,fail)

///|
extern "js" fn Device::now(self : Device) -> Double =
  #| d => d.ctx.currentTime

///|
extern "js" fn Device::output(self : Device) -> Double =
  #| d => d.outputTime()

///|
extern "js" fn Device::running(self : Device) -> Bool =
  #| d => d.ctx.state === 'running'

///|
extern "js" fn Device::load(
  self : Device,
  text : String,
  done : (AudioBuffer) -> Unit,
  fail : (String) -> Unit,
) -> Unit =
  #| (d,s,done,fail) => d.load(s,d.controller.signal).then(done).catch(e=>fail(e.message))

///|
extern "js" fn Device::schedule(
  self : Device,
  buffer : AudioBuffer,
  start : Double,
  offset : Double,
  duration : Double,
  ended : () -> Unit,
) -> Unit =
  #| (d,b,s,o,t,end) => d.schedule(b,s,o,t,end)

///|
extern "js" fn Device::wake(self : Device, callback : () -> Unit) -> Unit =
  #| (d,cb) => d.wake(cb)

///|
extern "js" fn Device::gap(self : Device, callback : () -> Unit) -> Unit =
  #| (d,cb) => d.gap(cb)

///|
#derive(Eq)
priv enum Phase {
  Idle
  Thinking
  Speaking
  Paused
}

///|
priv struct Job {
  text : String
  mut clip : Clip?
}

///|
priv struct Voice {
  device : Device
  changed : () -> Unit
  progress : (Int32, Motion) -> Unit
  report : (String) -> Unit
  mut serial : Int32
  mut ready : Bool
  mut phase : Phase
  mut caption : String
  mut pending : String
  mut finished : Bool
  mut next : Double
  mut cursor : Int32
  chunks : Array[String]
  loading : Array[Job]
  cues : Array[Cue]
  mut plan : Array[String]?
  cache : Map[String, Clip]
  mut cached : Double
}

///|
fn Voice::reset(self : Voice, forget : Bool) -> Unit {
  self.serial += 1
  self.device.reset()
  self.phase = Idle
  self.caption = ""
  self.pending = ""
  self.finished = false
  self.next = 0
  self.cursor = 0
  self.chunks.clear()
  self.loading.clear()
  self.cues.clear()
  if forget {
    self.plan = None
    self.cache.clear()
    self.cached = 0
  }
}

///|
fn Voice::failure(self : Voice) -> (String) -> Unit {
  let serial = self.serial
  fn(message) {
    if self.serial == serial {
      self.reset(false)
      (self.changed)()
      (self.report)(message)
    }
  }
}

///|
fn Voice::unlock(self : Voice) -> Unit {
  self.ready = self.device.unlock(self.failure())
}

///|
fn Voice::begin(self : Voice) -> Unit {
  if self.ready {
    self.phase = Thinking
    (self.changed)()
  }
}

///|
fn Voice::toggle(self : Voice) -> Unit {
  if self.phase != Speaking && self.phase != Paused {
    return
  }
  let serial = self.serial
  let pause = self.phase == Speaking
  if pause {
    self.phase = Paused
    (self.changed)()
  }
  self.device.pause(
    pause,
    fn() {
      if !pause && serial == self.serial {
        self.phase = Speaking
        (self.changed)()
        self.tick()
      }
    },
    self.failure(),
  )
}

///|
fn Voice::append(self : Voice, delta : String, complete : Bool) -> Unit {
  if self.phase == Idle {
    return
  }
  self.pending += delta
  while self.pending != "" {
    let cut = sentence_end(self.pending, complete, self.chunks.is_empty())
    if cut == 0 {
      break
    }
    let text = self.pending[:cut].trim().to_owned()
    self.pending = self.pending[cut:].to_owned()
    if readable(text) {
      self.chunks.push(text)
    }
  }
  self.finished = complete
  if complete {
    self.plan = Some(self.chunks.copy())
  }
  self.pump()
}

///|
fn Voice::replay(self : Voice, text : String) -> Unit {
  self.reset(false)
  self.unlock()
  self.begin()
  if self.phase == Idle {
    return
  }
  match self.plan {
    None => self.append(text, true)
    Some(chunks) => {
      self.chunks.append(chunks)
      self.finished = true
      self.pump()
    }
  }
}

// Two concurrent requests, three scheduled or in-flight clips at most.
// Even during replay a cache hit waits for all earlier clips.

///|
fn Voice::pump(self : Voice) -> Unit {
  let serial = self.serial
  while self.phase != Idle {
    if !self.loading.is_empty() && self.loading[0].clip is Some(clip) {
      ignore(self.loading.remove(0))
      if !self.device.running() && self.phase != Paused {
        self.failure()("请点「重播」启用声音")
        return
      }
      let offset = (clip.first - 3).max(0).to_double() * 0.02
      let stop = clip.buffer.duration().min((clip.last + 6).to_double() * 0.02)
      let start = (self.device.now() + 0.025).max(self.next)
      let end = start + stop - offset
      self.next = end + 0.055
      self.cues.push({ clip, origin: start - offset, end, })
      self.device.schedule(clip.buffer, start, offset, stop - offset, fn() {
        if serial == self.serial {
          self.tick()
        }
      })
      continue
    }
    if self.cursor >= self.chunks.length() ||
      self.loading.length() >= 2 ||
      self.cues.length() + self.loading.length() >= 3 {
      break
    }
    let text = self.chunks[self.cursor]
    self.cursor += 1
    let job : Job = { text, clip: self.cache.get(text), }
    self.loading.push(job)
    if job.clip is None {
      self.device.load(
        text,
        fn(buffer) {
          if serial != self.serial {
            return
          }
          match analyse(buffer, job.text) {
            None => self.failure()("这段语音没有声音，可以重播")
            Some(clip) => {
              if !self.cache.contains(job.text) &&
                self.cached + buffer.duration() <= 120 {
                self.cache[job.text] = clip
                self.cached += buffer.duration()
              }
              job.clip = Some(clip)
              self.pump()
            }
          }
        },
        self.failure(),
      )
    }
  }
  self.tick()
}

///|
fn Voice::sample(self : Voice) -> Motion {
  if self.phase != Speaking {
    return silence
  }
  let now = self.device.output()
  for cue in self.cues {
    if now < cue.end {
      return cue.motion(now)
    }
  }
  silence
}

///|
fn Voice::tick(self : Voice) -> Unit {
  if self.phase == Idle || self.phase == Paused {
    return
  }
  let serial = self.serial
  if self.cues.is_empty() {
    if self.finished &&
      self.loading.is_empty() &&
      self.cursor == self.chunks.length() {
      self.reset(false)
      (self.changed)()
    } else if self.phase == Speaking {
      (self.progress)(2147483647, silence)
      self.device.gap(fn() {
        if self.serial == serial &&
          self.phase == Speaking &&
          self.cues.is_empty() {
          self.phase = Thinking
          (self.changed)()
        }
      })
    }
    return
  }
  if !self.device.running() {
    self.failure()("语音播放已中断，可以重播")
    return
  }
  let now = self.device.output()
  let cue = self.cues[0]
  if now >= cue.end {
    ignore(self.cues.remove(0))
    self.pump()
    return
  }
  let frame = @math.floor((now - cue.origin) * 50).to_int()
  if frame >= cue.clip.first && cue.clip.phrases.length() > 0 {
    let mut line = cue.clip.phrases[0]
    for candidate in cue.clip.phrases {
      if candidate.starts[0] > frame {
        break
      }
      line = candidate
    }
    if self.phase != Speaking || self.caption != line.text {
      self.phase = Speaking
      self.caption = line.text
      (self.changed)()
    }
    let mut word = 0
    while word + 1 < line.starts.length() && line.starts[word + 1] <= frame {
      word += 1
    }
    (self.progress)(
      if frame > cue.clip.last {
        2147483647
      } else {
        word
      },
      cue.motion(now),
    )
  }
  self.device.wake(fn() { if self.serial == serial { self.tick() } })
}

///|
pub(all) struct Playback {
  unlock : () -> Unit
  begin : () -> Unit
  append : (String, Bool) -> Unit
  pause : () -> Unit
  reset : (Bool) -> Unit
  replay : (String) -> Unit
  sample : () -> Motion
  phase : () -> String
  caption : () -> String
  queue : () -> FixedArray[Double]
}

///|
#export_name("player")
pub fn player(
  device : Device,
  report : (String) -> Unit,
  changed : () -> Unit,
  progress : (Int32, Motion) -> Unit,
) -> Playback {
  let v : Voice = {
    device,
    report,
    changed,
    progress,
    serial: 0,
    ready: false,
    phase: Idle,
    caption: "",
    pending: "",
    finished: false,
    next: 0,
    cursor: 0,
    chunks: [],
    loading: [],
    cues: [],
    plan: None,
    cache: Map([]),
    cached: 0,
  }
  {
    unlock: fn() { v.unlock() },
    begin: fn() { v.begin() },
    append: fn(s, b) { v.append(s, b) },
    pause: fn() { v.toggle() },
    reset: fn(b) { v.reset(b) },
    replay: fn(s) { v.replay(s) },
    sample: fn() { v.sample() },
    phase: fn() {
      match v.phase {
        Idle => "idle"
        Thinking => "thinking"
        Speaking => "speaking"
        Paused => "paused"
      }
    },
    caption: fn() { v.caption },
    queue: fn() {
      FixedArray::from_array(
        [
          (v.chunks.length() - v.cursor).to_double(),
          v.cached,
          ..v.cues.map(fn(c) { c.end }),
        ],
      )
    },
  }
}
