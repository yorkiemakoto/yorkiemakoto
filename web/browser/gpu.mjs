import { trailPoints } from './echo.mjs';
import { portraitVertex, currentVertex, particleFragment } from './shaders.mjs';

function particleProgram(gl, vertex, attributes, data) {
  const program = gl.createProgram();
  for (const [type, source] of [
    [gl.VERTEX_SHADER, vertex],
    [gl.FRAGMENT_SHADER, particleFragment],
  ]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader));
    gl.attachShader(program, shader);
    gl.deleteShader(shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
  const loc = attributes.map((name) => gl.getAttribLocation(program, name));
  const uniforms = [
    'scale',
    'rotation',
    'clock',
    'assembly',
    'pixelSize',
    'expression',
    'waves',
    'sound',
    'focus',
    'pulse',
    'center',
    'gesture',
  ];
  const u = Object.fromEntries(uniforms.map((name) => [name, gl.getUniformLocation(program, name)]));
  const bytes = 16 * attributes.length;
  return (state) => {
    const { w, h, r, d, pitch, yaw, time, thinking, speaking, blink, motion, waves, field, center } =
      state;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    loc.forEach((index, i) => {
      gl.enableVertexAttribArray(index);
      gl.vertexAttribPointer(index, 4, gl.FLOAT, false, bytes, i * 16);
    });
    gl.uniform2f(u.scale, (2 * r) / w, (2 * r) / h);
    gl.uniform1f(u.center, center);
    gl.uniform1f(u.clock, time);
    gl.uniform1f(u.assembly, state.assembly ?? 1);
    gl.uniform1f(u.pixelSize, Math.max(1.65, r * 0.047) * d);
    gl.uniform3f(u.expression, thinking, speaking, blink);
    gl.uniform4fv(u.waves, waves);
    gl.uniform4fv(u.focus, field.focus);
    gl.uniform4fv(u.pulse, field.pulse);
    if (u.sound) {
      gl.uniform2f(u.rotation, yaw, pitch);
      gl.uniform4f(u.sound, motion.level, motion.open, motion.round, motion.air);
      gl.uniform3fv(u.gesture, state.gesture);
    }
    gl.drawArrays(gl.POINTS, 0, data.byteLength / bytes);
  };
}

export function gpuPortrait(gl, points) {
  const trails = trailPoints(Math.random);
  const drawTrails = particleProgram(gl, currentVertex, ['path'], trails);
  const drawHead = particleProgram(
    gl,
    portraitVertex,
    ['point', 'surface', 'mouth', 'eyes', 'kinetics'],
    points,
  );
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  return (state) => {
    gl.viewport(0, 0, gl.canvas.width, gl.canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    drawTrails(state);
    drawHead(state);
  };
}
