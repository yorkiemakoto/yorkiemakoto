// Infinite by Lee Perry-Smith (CC BY 3.0). Each scan point has six Int16
// components. Both rendering paths consume five vec4s per visible point.

///|
extern "js" fn float_buffer(n : Int32) -> FixedArray[Double] =
  #| n => new Float32Array(n)

///|
extern "js" fn truncate(
  points : FixedArray[Double],
  n : Int32,
) -> FixedArray[Double] =
  #| (a,n) => a.subarray(0,n)

///|
#export_name("smoothEdge")
pub fn edge(a : Double, b : Double, x : Double) -> Double {
  let t = clamp((x - a) / (b - a))
  t * t * (3.0 - 2.0 * t)
}

///|
fn square(x : Double) -> Double {
  x * x
}

///|
fn sign(x : Double) -> Double {
  if x > 0 {
    1.0
  } else if x < 0 {
    -1.0
  } else {
    0.0
  }
}

///|
#export_name("preparePortrait")
pub fn prepare(scan : FixedArray[Int32]) -> FixedArray[Double] {
  let points = float_buffer(scan.length() / 6 * 20)
  // Discard the rear shell at the lip seam and the eyes.
  let depth : Map[Int32, Int32] = Map([])
  fn cell(i : Int32) -> Int32 {
    @math.floor(scan[i].to_double() / 400).to_int() +
    256 * @math.floor(scan[i + 1].to_double() / 400).to_int()
  }
  for i = 0; i + 5 < scan.length(); i = i + 6 {
    let key = cell(i)
    depth[key] = scan[i + 2].max(depth.get(key).unwrap_or(-32768))
  }
  let mut seed = 1621.0
  fn random() -> Double {
    seed = seed * 16807 % 2147483647.0
    seed / 2147483647.0
  }
  let mut j = 0
  for i = 0; i + 5 < scan.length(); i = i + 6 {
    let x = scan[i].to_double() / 4096 + 0.09
    let y = scan[i + 1].to_double() / 4096
    let z = scan[i + 2].to_double() / 4096
    let side = x.abs()
    if side < 1.32 &&
      y > -0.72 &&
      y < 3.3 &&
      depth[cell(i)].to_double() / 4096 - z > 0.32 {
      continue
    }
    let front = edge(1.3, 1.85, z)
    let seam = y - (0.449 - 0.18 * x * x)
    let jaw = edge(-1.65, -0.46, y) *
      (1.0 - edge(0.22, 0.78, y)) *
      edge(0.48, 1.95, z) *
      (1.0 - edge(0.74, 1.38, side))
    let lip = front *
      (1.0 - edge(0.1, 0.56, side)) *
      (1.0 - edge(0.09, 0.36, seam.abs()))
    let lower = if seam.abs() < 0.039 { scan[i + 4] > 0 } else { seam < 0 }
    let travel = -0.134 * jaw * (1.0 - lip) +
      (if lower { -0.192 } else { 0.038 }) * lip
    let line = front *
      (1.0 - edge(0.29, 0.53, side)) *
      (1.0 - edge(0.022, 0.119, seam.abs()))
    let ex = side - 0.607
    let ey = y - 1.739 - 0.029 * x
    let eye = front *
      (1.0 - edge(0.32, 1.2, square(ex / 0.37) + square(ey / 0.19)))
    let iris = eye *
      (1.0 - edge(0.42, 1.12, square(ex / 0.132) + square(ey / 0.128)))
    let lids = eye * (if ey > 0 { -ey } else { -0.36 * ey })
    let glint = eye *
      @math.exp(
        -square((ex + 0.041 * sign(x)) / 0.073) - square((ey - 0.043) / 0.061),
      )
    let protect = front *
      (1.0 - edge(0.85, 1.42, side)) *
      edge(-0.72, -0.2, y) *
      (1.0 - edge(2.1, 2.95, y))
    let freedom = (1.0 - protect)
      .max(edge(0.44, 1.45, side))
      .max(edge(1.96, 2.76, y))
      .max(1.0 - edge(-0.91, 0.05, y))
    points[j] = x
    points[j + 1] = y
    points[j + 2] = z
    points[j + 3] = random()
    for k in 0..<3 {
      points[j + 4 + k] = scan[i + 3 + k].to_double() / 4096
    }
    points[j + 7] = 1.0 - protect
    points[j + 8] = travel
    points[j + 9] = lip
    points[j + 10] = jaw
    points[j + 11] = line
    points[j + 12] = lids
    points[j + 13] = eye
    points[j + 14] = iris
    points[j + 15] = glint
    points[j + 16] = random()
    points[j + 17] = 0.48 + 0.83 * random()
    points[j + 18] = random()
    points[j + 19] = (0.235 + 0.765 * freedom) *
      (1.0 - 0.81 * lip.max(line).max(eye))
    j += 20
  }
  truncate(points, j)
}

///|
pub(all) struct Grain {
  mut x : Double
  mut y : Double
  mut z : Double
  mut glimmer : Double
  mut airborne : Double
  mut packet : Double
}

// Mirror the GPU flight function for the Canvas renderer. Elapsed time
// determines the trajectory even when frames are skipped.

///|
#export_name("sampleParticle")
pub fn sample_particle(
  points : FixedArray[Double],
  i : Int32,
  time : Double,
  thought : Double,
  wave : Double,
  out : Grain,
) -> Unit {
  let x = points[i]
  let y = points[i + 1]
  let z = points[i + 2]
  let seed = points[i + 3]
  let nx = points[i + 4]
  let ny = points[i + 5]
  let nz = points[i + 6]
  let start = points[i + 16]
  let rate = points[i + 17]
  let azimuth = points[i + 18]
  let mobility = points[i + 19]
  let cycle = time * rate + start
  let launch = @math.floor(cycle)
  let t = cycle - launch
  let variation = (azimuth + launch * 0.618034) % 1.0
  let spring = edge(0, 0.31, t) * (1.0 - edge(0.31, 1, t))
  let angle = azimuth * 6.283185 + launch * 2.399963 + t * 2.85
  let phase = time * (2.57 + 2.29 * azimuth) + seed * 32
  let swell = @math.sin(
    2.95 * x + 1.77 * y + time * 2.87 + 1.31 * @math.sin(z + time * 1.13),
  )
  let eddy = @math.sin(3.25 * y - 1.28 * x - time * 2.17)
  let packet = edge(0.32, 0.89, 0.5 + 0.31 * swell + 0.19 * eddy)
  let high = edge(0.76, 1, variation)
  let height = 0.024 + 0.059 * variation + 0.68 * mobility * high * high * high
  let jump = spring *
    height *
    mobility *
    (0.53 + 0.9 * packet + 0.55 * wave + 0.65 * thought)
  let drift = 0.004 + 0.018 * mobility
  let normal = 0.68 + 0.34 * seed
  let fx = 0.036 * eddy
  let fy = 0.051 * swell + 0.054 * packet
  let fz = 0.031 * eddy
  let flow = mobility * (0.41 + 0.59 * seed)
  let push = mobility * (0.012 * swell + 0.008 * eddy + 0.032 * wave) -
    (nx * fx + ny * fy + nz * fz) * flow
  let dx = nx * normal + 0.68 * @math.cos(angle) + 0.16 * sign(x)
  let dy = (ny * normal + 0.54 + 0.44 * @math.sin(angle) + 0.27 * thought) *
    (1.0 - 0.58 * edge(2.81, 3.8, y))
  let dz = nz * normal + 0.33 * @math.sin(angle + 0.9)
  out.x = drift * @math.sin(phase) + dx * jump + fx * flow + nx * push
  out.y = drift * @math.cos(phase * 0.83 + start * 12) +
    dy * jump +
    fy * flow +
    ny * push
  out.z = drift * @math.sin(phase * 0.71 + seed * 9) +
    dz * jump +
    fz * flow +
    nz * push
  out.glimmer = spring * (0.34 + 0.66 * variation)
  out.airborne = edge(0.032, 0.4, jump)
  out.packet = packet
}

///|
#export_name("advanceAssembly")
pub fn advance_assembly(
  progress : Double,
  dt : Double,
  still : Bool,
  state : String,
) -> Double {
  if still || progress >= 1 {
    return 1
  }
  let speed = match state {
    "speaking" => 2.8
    "thinking" | "writing" => 1.1
    _ => 0.30
  }
  (progress + dt.max(0.0).min(0.1) * speed).min(1.0)
}
