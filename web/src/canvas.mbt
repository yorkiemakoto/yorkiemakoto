// Software equivalent of the vertex programs. The browser provides only the
// pixel sink, so this path also runs in headless tests without a canvas.

///|
pub(all) struct Scene {
  w : Double
  h : Double
  r : Double
  center : Double
  time : Double
  assembly : Double
  yaw : Double
  pitch : Double
  thinking : Double
  speaking : Double
  blink : Double
  motion : Motion
  field : Field
  waves : FixedArray[Double]
  gesture : FixedArray[Double]
}

///|
#export_name("drawFallback")
pub fn draw_fallback(
  points : FixedArray[Double],
  scene : Scene,
  pixel : (Double, Double, Double, Int32, Bool) -> Unit,
) -> Unit {
  let grain : Grain = { x: 0, y: 0, z: 0, glimmer: 0, airborne: 0, packet: 0, }
  let cy = @math.cos(scene.yaw)
  let sy = @math.sin(scene.yaw)
  let cx = @math.cos(scene.pitch)
  let sx = @math.sin(scene.pitch)
  let middle = scene.h * (1.0 - scene.center) * 0.5
  let focus = scene.field.focus
  let pulse = scene.field.pulse
  let motion = scene.motion
  let time = scene.time
  let base = (scene.r * 0.031).max(0.98)
  let t = scene.assembly
  let spread = (0.495 * scene.w / scene.r).min(10.0)
  let gathered = edge(0, 0.265, t)
  let shrink = 1.0 - 0.42 * edge(0.12, 0.72, t)
  let cool = 1.0 - edge(0.94, 1, t)
  for i = 0; i + 19 < points.length(); i = i + 20 {
    let nx = points[i + 4]
    let ny = points[i + 5]
    let nz = points[i + 6]
    let facing = (nz * cy - nx * sy) * cx + ny * sx
    if facing < 0.025 {
      continue
    }
    let mut x = points[i]
    let mut y = points[i + 1]
    let mut z = points[i + 2]
    let seed = points[i + 3]
    let free = points[i + 7]
    let lip = points[i + 9]
    y += points[i + 8] * motion.open +
      points[i + 12] * scene.blink +
      points[i + 14] * scene.gesture[2]
    x += points[i + 14] * scene.gesture[1]
    x *= 1.0 +
      lip *
      (
        motion.air * 0.10 -
        (motion.round * 0.39).max(motion.round * 0.18) +
        motion.open * 0.04
      )
    z += lip * (motion.round * 0.136 + motion.open * 0.044) -
      points[i + 10] * motion.open * 0.063
    let scan = scene.thinking *
      @math.exp(-square(y - 2.45)) *
      (0.55 + 0.45 * @math.sin(x * 4.1 + y * 2.4 + time * 3))
    let ring = if scene.speaking > 0.05 {
      (1.0 - (@math.hypot(x, y - 0.44) - scene.waves[0]).abs() * 2).max(0.0)
    } else {
      0.0
    }
    sample_particle(points, i, time, scan, ring, grain)
    x += grain.x
    y += grain.y
    z += grain.z
    let mut vx = x * cy + z * sy
    let mut vy = y * cx - (z * cy - x * sy) * sx
    let mut vz = (z * cy - x * sy) * cx + y * sx
    let mut incoming = 0.0
    let mut flash = 0.0
    let mut reveal = 1.0
    let mut arm = 1.0
    // Same two 3D streams and landing times as portrait.vert. Blend before
    // perspective division so the near arc sweeps across the foreground.
    if t < 1.0 {
      let ring = points[i + 16]
      let rate = points[i + 17]
      let lane = points[i + 18] * 5.0
      let strand = @math.floor(lane) - 2.0
      let dust = lane - @math.floor(lane) - 0.5
      let width = 0.09 + 1.9 * seed * seed
      let distance = @math.hypot(points[i].abs() - 0.57, points[i + 1] - 1.73)
      let land = 0.47 +
        0.27 * edge(0, 4.85, distance) +
        0.235 * ring +
        0.02 * seed
      let start = rate * 57.0 % 1.0 * 0.13
      reveal = edge(start, start + 0.135, t)
      if reveal == 0.0 {
        continue
      }
      let fly = edge(land - 0.43, land, t)
      incoming = 1.0 - edge(land - 0.12, land, t)
      let arrival = @math.exp(-square((t - land + 0.025) * 22))
      let ignite = @math.exp(-square((distance - (t - 0.605) * 15) * 2.5)) *
        edge(land - 0.08, land, t)
      flash = cool * (0.35 * arrival + 0.25 * ignite)
      if fly < 1 {
        arm = if rate < 0.895 { -1.0 } else { 1.0 }
        let radius = (0.10 + 0.89 * ring + 0.16 * dust * seed) * shrink
        let angle = ring * 4.65 -
          t * (5.7 + 2.4 * (1 - ring)) +
          0.115 * strand +
          dust * (width + 4.4 * (1 - gathered))
        let u = arm * @math.cos(angle) * radius
        let v = arm * @math.sin(angle) * radius
        let orbit_y = 0.78 +
          v * 2.45 +
          u * 1.12 +
          0.19 * strand +
          1.55 * width * dust +
          0.35 * @math.sin(2 * angle + t * 4) +
          (1 - gathered) * (seed - 0.5) * 3.9
        let arc = @math.sin(3.141593 * fly)
        vx = u * spread * (1 - fly) + vx * fly
        vy = orbit_y * (1 - fly) +
          vy * fly +
          arm * 1.35 * arc * @math.cos(angle)
        vz = (v * 4.25 + width * dust) * (1 - fly) + vz * fly + 3.3 * arc * seed
      }
    }
    let scale = 17.0 / (17.0 - vz)
    let mut px = vx * scale
    let mut py = vy * scale
    let mut energy = 0.0
    if focus[2] > 0 || pulse[3] > 0 {
      let dx = px - focus[0]
      let dy = py - focus[1]
      let power = focus[3]
      let loose = (
          0.03 + 0.1 * free + (0.24 + 0.57 * free) * edge(0.77, 1, seed)
        ) *
        (1.0 - lip.max(points[i + 13]))
      let influence = focus[2] *
        square((1.0 - (dx * dx + dy * dy) / square(1.5 + power * 1.3)).max(0.0))
      let orbit = (0.12 + power * 0.48) * influence * (0.5 + seed)
      let pull = influence * (0.085 + power * 0.8) * (0.28 + 0.72 * seed)
      let rx = px - pulse[0]
      let ry = py - pulse[1]
      let distance = (rx * rx + ry * ry).sqrt()
      let front = pulse[3] * (1.0 - (distance - pulse[2]).abs() * 3).max(0.0)
      let push = front * (0.13 + 0.25 * seed) / distance.max(0.15)
      px += loose * (push * rx - orbit * dy - pull * dx)
      py += loose * (push * ry + orbit * dx - pull * dy)
      if power > 0.01 && influence > 0.01 {
        let angle = time * (2.6 + seed * 2.3) + seed * 133
        let spiral = power * influence * loose * seed
        px += spiral * 0.49 * @math.cos(angle)
        py += spiral * (0.27 * @math.sin(angle) + 0.19 * @math.cos(angle))
      }
      energy = influence * 0.33 + front * 0.48
    }
    let light = (-0.58 * nx + 0.66 * ny + 0.54 * nz).max(0.0)
    let fade = edge(-3.78, -1.38, y)
    let gain = (
        0.13 +
        0.79 * light +
        0.2 * (1.0 - facing) +
        0.28 * scan +
        ring * 0.22 +
        energy
      ) *
      fade *
      (0.7 + 0.3 * seed)
    let glint = grain.glimmer
    let skin = gain *
      (0.81 + 0.20 * grain.packet + 0.17 * glint) *
      (1.0 - 0.6 * points[i + 14]) +
      points[i + 15] * 0.55 * (1.0 - scene.blink)
    let mut intensity = skin * (1.0 - grain.airborne) +
      grain.airborne * (0.16 + 0.43 * glint) * fade
    let mut size = base *
      (0.7 + 0.37 * seed + 0.35 * glint - 0.19 * grain.airborne)
    let mut blue = energy > 0.1 ||
      glint > 0.82 ||
      (scene.speaking > 0.4 && scan < 0.4)
    if t < 1.0 {
      let gem = edge(0.91, 0.995, seed)
      let thread = 1.0 - edge(0.08, 0.36, seed)
      let density = (
          0.115 + 0.135 * points[i + 16] + 0.45 * gem + 0.43 * thread
        ) *
        (0.76 + 0.24 * @math.sin(seed * 132 + t * 17))
      intensity = (intensity * (1 - incoming) + density * incoming) * reveal +
        flash * fade
      size = size * (1 - incoming) +
        incoming *
        base *
        (0.5 + 0.45 * seed + 0.35 * thread + 0.65 * gem) *
        scale
      if incoming > 0.5 {
        blue = arm < 0
      }
    }
    pixel(
      scene.w / 2 + px * scene.r,
      middle - py * scene.r,
      size,
      (intensity * 30 + 0.5).to_int().min(31).max(0),
      blue,
    )
  }
}

///|
#export_name("trailPoints")
pub fn trail_points(random : () -> Double) -> FixedArray[Double] {
  let points = float_buffer(7200 * 4)
  for i = 0; i < points.length(); i = i + 4 {
    points[i] = random()
    points[i + 1] = if i % 8 == 0 { 1.0 } else { -1.0 }
    points[i + 2] = @math.floor(random() * 6) / 2.5 - 1
    let offset = random() - 0.5
    let density = random()
    points[i + 3] = offset * (0.16 + density * density * density * 4.4)
  }
  points
}
