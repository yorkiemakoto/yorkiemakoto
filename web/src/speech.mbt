// DeepSeek returns mono PCM at 24 kHz. Every analysis frame covers 20 ms.

///|
#external
pub type AudioBuffer

///|
extern "js" fn AudioBuffer::channel(self : AudioBuffer) -> FixedArray[Double] =
  #| buffer => buffer.getChannelData(0)

///|
extern "js" fn AudioBuffer::duration(self : AudioBuffer) -> Double =
  #| buffer => buffer.duration

///|
pub(all) struct Motion {
  level : Double
  open : Double
  round : Double
  air : Double
}

///|
let silence : Motion = { level: 0, open: 0, round: 0, air: 0, }

///|
pub(all) struct Clip {
  buffer : AudioBuffer
  frames : FixedArray[Motion]
  phrases : FixedArray[Phrase]
  first : Int32
  last : Int32
}

///|
fn bandpass(frequency : Double, q : Double) -> (Double) -> Double {
  let omega = 2.0 * @math.PI * frequency / 24000
  let alpha = @math.sin(omega) / (2.0 * q)
  let gain = alpha / (1.0 + alpha)
  let a = 2.0 * @math.cos(omega) / (1.0 + alpha)
  let b = (1.0 - alpha) / (1.0 + alpha)
  let mut x1 = 0.0
  let mut x2 = 0.0
  let mut y1 = 0.0
  let mut y2 = 0.0
  fn(x) {
    let y = gain * (x - x2) + a * y1 - b * y2
    x2 = x1
    x1 = x
    y2 = y1
    y1 = y
    y
  }
}

///|
fn clamp(x : Double) -> Double {
  x.max(0.0).min(1.0)
}

///|
#export_name("analyseSpeech")
pub fn analyse(buffer : AudioBuffer, text : String) -> Clip? {
  let samples = buffer.channel()
  let count = (samples.length() + 479) / 480
  if count == 0 {
    return None
  }
  let rms = FixedArray::make(count, 0.0)
  let brightness = FixedArray::make(count, 0.0)
  let aperture = FixedArray::make(count, 0.0)
  let rounding = FixedArray::make(count, 0.0)
  let body = bandpass(700, 1.6)
  let front = bandpass(2300, 1.9)
  let mut previous = 0.0
  for i in 0..<count {
    let start = i * 480
    let end = (start + 480).min(samples.length())
    let mut energy = 0.0
    let mut changes = 0.0
    let mut mid = 0.0
    let mut high = 0.0
    for k in start..<end {
      let sample = samples[k]
      energy += sample * sample
      let diff = sample - previous
      previous = sample
      changes += diff * diff
      let low = body(diff)
      let hi = front(diff)
      mid += low * low
      high += hi * hi
    }
    rms[i] = (energy / (end - start).to_double()).sqrt()
    brightness[i] = (changes / (energy + 1.0e-8)).sqrt()
    let m = (mid / (changes + 1.0e-9)).sqrt()
    let h = (high / (changes + 1.0e-9)).sqrt()
    aperture[i] = clamp((m - 0.12) * 1.86)
    rounding[i] = clamp((0.33 - h) * 4.45) * (1.0 - 0.48 * aperture[i]) -
      clamp((h - m) * 3)
  }
  let sorted = rms.copy()
  sorted.sort()
  let reference = sorted[count * 91 / 100].max(0.025)
  let threshold = (reference * 0.046).min(0.006)
  let mut first = 0
  while first < count && rms[first] <= threshold {
    first += 1
  }
  if first == count {
    return None
  }
  let mut last = count - 1
  while last > first && rms[last] < threshold {
    last -= 1
  }
  let clock = FixedArray::make(count + 1, 0.0)
  let mut mouth = 0.0
  let mut round = 0.0
  let frames = FixedArray::makei(count, fn(i) {
    let level = ((rms[i] - threshold * 0.55).max(0.0) / reference)
      .sqrt()
      .min(1.0)
    let air = level * clamp((brightness[i] - 0.25) * 1.9)
    let vowel = level - 0.82 * air
    let target = clamp((vowel - 0.09) / 0.91) * (0.27 + 0.73 * aperture[i])
    mouth += (target - mouth) * (if target > mouth { 0.53 } else { 0.37 })
    round += (vowel * rounding[i] - round) * 0.39
    clock[i + 1] = clock[i] + (level * 2.8).min(1.0)
    Motion::{ level, open: mouth, round, air, }
  })
  Some({
    buffer,
    frames,
    phrases: time_captions(text, first, last, rms, threshold, clock),
    first,
    last,
  })
}

///|
priv struct Cue {
  clip : Clip
  origin : Double
  end : Double
}

///|
fn Cue::motion(self : Cue, now : Double) -> Motion {
  let position = (now - self.origin) * 50
  let frame = @math.floor(position)
  let t = position - frame
  let frames = self.clip.frames
  fn read(index : Int32) -> Motion {
    if index < 0 || index >= frames.length() {
      silence
    } else {
      frames[index]
    }
  }
  let a = read(frame.to_int() + 1)
  let b = read(frame.to_int() + 2)
  {
    level: a.level + (b.level - a.level) * t,
    open: a.open + (b.open - a.open) * t,
    round: a.round + (b.round - a.round) * t,
    air: a.air + (b.air - a.air) * t,
  }
}
