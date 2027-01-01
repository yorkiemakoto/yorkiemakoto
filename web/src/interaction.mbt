///|
pub(all) struct Anchor {
  u : Double
  v : Double
  time : Double
}

// Pointer events are normalized in stage space. Projection is recomputed on
// every frame, including a resize in the middle of a release wave.

///|
pub(all) struct Field {
  mut u : Double
  mut v : Double
  mut inside : Bool
  mut moved : Double
  mut down : Double?
  mut released : Double
  mut charge : Double
  mut origin_u : Double
  mut origin_v : Double
  focus : FixedArray[Double]
  pulse : FixedArray[Double]
  mut path : FixedArray[Anchor]
}

///|
#export_name("newField")
pub fn new_field() -> Field {
  {
    u: 0.5,
    v: 0.5,
    inside: false,
    moved: -1.0e10,
    down: None,
    released: -1.0e10,
    charge: 0,
    origin_u: 0,
    origin_v: 0,
    focus: float_buffer(4),
    pulse: float_buffer(4),
    path: [],
  }
}

///|
#export_name("moveField")
pub fn move_field(field : Field, u : Double, v : Double, now : Double) -> Unit {
  field.inside = u >= 0 && u <= 1 && v >= 0 && v <= 1
  if !field.inside {
    return
  }
  field.u = u
  field.v = v
  field.moved = now
  let path = field.path
  let n = path.length()
  let point : Anchor = { u, v, time: now, }
  if n == 0 || now - path[n - 1].time > 0.13 {
    field.path = [point]
    return
  }
  if n > 1 && now - path[n - 2].time < 0.012 {
    path[n - 1] = point
    return
  }
  let size = (n + 1).min(52)
  field.path = FixedArray::makei(size, fn(i) {
    if i == size - 1 {
      point
    } else {
      path[n + 1 - size + i]
    }
  })
}

///|
#export_name("pressField")
pub fn press_field(field : Field, now : Double) -> Unit {
  field.down = Some(now)
  field.released = -1.0e10
}

///|
#export_name("releaseField")
pub fn release_field(field : Field, now : Double) -> Unit {
  guard field.down is Some(start) else { return }
  if field.inside {
    field.released = now
    field.charge = edge(0, 0.75, now - start)
    field.origin_u = field.u
    field.origin_v = field.v
  }
  field.down = None
}

///|
#export_name("sampleField")
pub fn sample_field(
  field : Field,
  now : Double,
  dt : Double,
  w : Double,
  h : Double,
  radius : Double,
  center : Double,
) -> Unit {
  let focus = field.focus
  let pulse = field.pulse
  let active = field.inside
  focus[0] = (field.u - 0.5) * w / radius
  focus[1] = ((1.0 - center) * 0.5 - field.v) * h / radius
  let resting = if field.down is None {
    edge(1.2, 3.2, now - field.moved)
  } else {
    0.0
  }
  let intensity = if active { 1.0 - 0.76 * resting } else { 0.0 }
  focus[2] += (intensity - focus[2]) *
    (1.0 - @math.exp(-dt * (if active { 23.0 } else { 10.0 })))
  let target = if active && field.down is Some(start) {
    0.24 + 0.76 * edge(0, 0.75, now - start)
  } else {
    0.0
  }
  focus[3] += (target - focus[3]) * (1.0 - @math.exp(-dt * 22))
  if focus[2] < 0.002 && !active {
    focus[2] = 0
  }
  if focus[3] < 0.002 && target == 0 {
    focus[3] = 0
  }
  let age = (now - field.released).max(0.0)
  if age < 1.3 {
    pulse[0] = (field.origin_u - 0.5) * w / radius
    pulse[1] = ((1.0 - center) * 0.5 - field.origin_v) * h / radius
    pulse[2] = 0.1 + (4.8 + 1.6 * field.charge) * age * (1.0 - 0.26 * age)
    pulse[3] = (0.67 + 0.33 * field.charge) * (1.0 - edge(0.04, 1.3, age))
  } else {
    pulse[3] = 0
  }
  let path = field.path
  let mut expired = 0
  while expired < path.length() && now - path[expired].time > 0.44 {
    expired += 1
  }
  if expired > 0 {
    field.path = FixedArray::makei(path.length() - expired, fn(i) {
      path[expired + i]
    })
  }
}

///|
pub(all) struct Pose {
  mut yaw : Double
  mut pitch : Double
  mut speaking : Double
  mut thinking : Double
  mut blink : Double
  mut last_peak : Double
  mut last_level : Double
  mut quiet : Double
  mut accent_at : Double
  mut accent : Double
  launches : FixedArray[Double]
  waves : FixedArray[Double]
  gesture : FixedArray[Double]
}

///|
#export_name("newPose")
pub fn new_pose() -> Pose {
  {
    yaw: -0.13,
    pitch: 0,
    speaking: 0,
    thinking: 0,
    blink: 0,
    last_peak: -1,
    last_level: 0,
    quiet: 0,
    accent_at: -5,
    accent: 0,
    launches: FixedArray::make(4, -20.0),
    waves: float_buffer(4),
    gesture: float_buffer(3),
  }
}

///|
fn flag(b : Bool) -> Double {
  if b {
    1.0
  } else {
    0.0
  }
}

// Update gaze, breathing, blink and syllable onsets on the animation clock.
// The mouth is sampled independently from the audio output clock.

///|
#export_name("animate")
pub fn animate(
  p : Pose,
  field : Field,
  time : Double,
  dt : Double,
  still : Bool,
  state : String,
  attending : Bool,
  level : Double,
) -> Unit {
  let talking = state == "speaking"
  let waiting = state == "thinking"
  let ease = 1.0 - @math.exp(-dt * 5.1)
  p.speaking += (flag(talking) - p.speaking) * ease
  p.thinking += (flag(waiting) - p.thinking) * ease
  if still {
    p.speaking = flag(talking)
    p.thinking = flag(waiting)
    p.blink = 0
    p.yaw = -0.11
    p.pitch = 0
    for i in 0..<3 {
      p.gesture[i] = 0
    }
    for i in 0..<4 {
      p.waves[i] = -20
    }
    return
  }
  let speaking = p.speaking
  let thinking = p.thinking
  let attention = field.focus[2]
  let look_x = @math.tanh(field.focus[0] * 0.52) * attention
  let look_y = @math.tanh((field.focus[1] - 1.88) * 0.55) * attention
  let age = (time - field.released).max(0.0)
  let response = if age < 0.85 {
    @math.sin(age * 8.5) * @math.exp(-age * 3.6)
  } else {
    0.0
  }
  if level > 0.27 && level - p.last_level > 0.095 && time - p.last_peak > 0.19 {
    p.last_peak = time
    for i = 3; i > 0; i = i - 1 {
      p.launches[i] = p.launches[i - 1]
    }
    p.launches[0] = time
  }
  if level > 0.14 {
    if time - p.quiet > 0.22 && time - p.accent_at > 0.65 {
      p.accent_at = time
    }
    p.quiet = time
  }
  p.last_level = level
  for i in 0..<4 {
    p.waves[i] = (time - p.launches[i]) * 5.65
  }
  let beat = time - p.last_peak
  let breath = time - p.accent_at
  let nod = if beat < 0.5 {
    @math.sin(beat * 9.5) * @math.exp(-beat * 5.3) * 0.019
  } else {
    0.0
  }
  let emphasis = if breath < 1.1 {
    @math.sin(breath * 6.1) * @math.exp(-breath * 2.9)
  } else {
    0.0
  }
  p.accent += (flag(breath < 0.33 && talking) - p.accent) * ease
  p.gesture[0] = p.accent +
    (1.0 - p.accent) * (0.32 * field.focus[3] + 0.55 * response.max(0.0))
  let glance = 0.025 *
    @math.tanh(4.0 * @math.sin(time * 1.7 + 0.65 * @math.sin(time * 0.58)))
  p.gesture[1] = glance * (1.0 - 0.62 * speaking) * (1.0 - attention) -
    0.043 * thinking +
    0.066 * look_x
  p.gesture[2] = 0.034 * thinking -
    0.012 * @math.cos(time * 1.4) +
    0.038 * look_y
  let gaze = if attending { -0.045 } else { -0.13 }
  let turn = gaze * (1.0 - speaking) * (1.0 - attention) +
    look_x * (0.239 - 0.105 * speaking) +
    0.036 * @math.sin(time * 0.64) +
    0.033 * thinking
  let tilt = -look_y * (0.102 - 0.044 * speaking) + response * 0.061
  p.yaw += (turn - p.yaw) * ease
  p.pitch += (
      tilt +
      0.062 * thinking -
      0.009 * speaking +
      nod +
      0.075 * emphasis +
      0.012 * @math.sin(time * 1.1) -
      p.pitch
    ) *
    ease
  let cycle = time % 10.8
  p.blink = (1.0 -
  (cycle - 3.48).abs().min((cycle - 9.2).abs()).min((age - 0.13).abs()) / 0.113).max(
    0.0,
  )
}

///|
#export_name("isPressed")
pub fn is_pressed(field : Field) -> Bool {
  field.down is Some(_)
}
