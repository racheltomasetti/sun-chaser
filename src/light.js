// Draws sun and shade with WebGL. Building shapes go to the graphics chip once;
// moving the slider only changes the sun's direction, so all of Manhattan can redraw smoothly.
import earcut from 'earcut';
import { MAX_SHADOW_M } from './sun.js';

const CELL = 1000; // meters; buildings are grouped in squares so off-screen ones can be skipped
const SUN = [1, 0.83, 0.42];
const GOLDEN = [1, 0.72, 0.36]; // when the sun is low
const SHADE = [0.62, 0.68, 0.9];
// At night these are added to a near-black street map, so labels and streets still show through.
const NIGHT = { water: [0.06, 0.09, 0.23], land: [0.13, 0.17, 0.36], building: [0.22, 0.26, 0.48] };

const VERTEX = `#version 300 es
in vec2 pos; in float height;
uniform mat3 view; uniform vec2 dir; uniform float perMeter;
void main() {
  vec2 p = pos + dir * min(height * perMeter, ${MAX_SHADOW_M.toFixed(1)});
  gl_Position = vec4((view * vec3(p, 1.0)).xy, 0.0, 1.0);
}`;
const FRAGMENT = `#version 300 es
precision mediump float;
uniform vec4 color; out vec4 result;
void main() { result = color; }`;

function buildGeometry(buildings, land) {
  const cells = new Map();
  for (const b of buildings) {
    const key = `${Math.floor(b.cx / CELL)},${Math.floor(b.cy / CELL)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(b);
  }
  const vertices = []; // x, y, height
  const indices = [];
  const groups = [];
  const triangles = (ring, base) => earcut(ring.flat()).map((i) => base + i);
  const push = (list) => { for (const i of list) indices.push(i); };

  for (const ring of land) {
    const base = vertices.length / 3;
    for (const [x, y] of ring) vertices.push(x, y, 0);
    push(triangles(ring, base));
  }
  const landCount = indices.length;

  for (const list of cells.values()) {
    const g = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity, height: 0, shadowStart: indices.length };
    const roofs = [];
    for (const b of list) {
      const n = b.ring.length;
      const ground = vertices.length / 3, top = ground + n;
      for (const [x, y] of b.ring) vertices.push(x, y, 0);
      for (const [x, y] of b.ring) vertices.push(x, y, b.height);
      const roof = triangles(b.ring, 0);
      for (const i of roof) { indices.push(top + i); roofs.push(ground + i); }
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        indices.push(ground + i, ground + j, top + j, ground + i, top + j, top + i);
      }
      g.x0 = Math.min(g.x0, b.cx - b.radius); g.x1 = Math.max(g.x1, b.cx + b.radius);
      g.y0 = Math.min(g.y0, b.cy - b.radius); g.y1 = Math.max(g.y1, b.cy + b.radius);
      g.height = Math.max(g.height, b.height);
    }
    g.shadowCount = indices.length - g.shadowStart;
    g.roofStart = indices.length;
    push(roofs);
    g.roofCount = roofs.length;
    groups.push(g);
  }
  return { vertices: new Float32Array(vertices), indices: new Uint32Array(indices), landCount, groups };
}

export function createLight(canvas, buildings, land) {
  const geometry = buildGeometry(buildings, land);
  let gl, uniforms;

  function setup() {
    gl = canvas.getContext('webgl2', { stencil: true, antialias: true, alpha: true });
    if (!gl) throw new Error('this browser has no WebGL 2');
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, 'pos');
    gl.bindAttribLocation(program, 1, 'height');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    uniforms = Object.fromEntries(['view', 'dir', 'perMeter', 'color'].map((n) => [n, gl.getUniformLocation(program, n)]));
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, geometry.vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geometry.indices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 12, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 12, 8);
    gl.enable(gl.STENCIL_TEST);
  }
  setup();

  const triangles = (start, count) => gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, start * 4);

  // view: 3x3 matrix from meters to the canvas; bounds: visible area in meters; cast: from shadowCast()
  // up: whether to use the day colors
  function draw({ view, bounds, cast, up }) {
    if (!up) cast = null;
    if (gl.isContextLost()) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(...(up ? [0, 0, 0, 0] : [...NIGHT.water, 1]));
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    gl.uniformMatrix3fv(uniforms.view, false, view);

    // Land first, marked in the stencil so shadows stop at the water.
    gl.stencilFunc(gl.ALWAYS, 1, 255);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE);
    gl.uniform1f(uniforms.perMeter, 0);
    gl.uniform4f(uniforms.color, ...(!up ? NIGHT.land : !cast ? SHADE : cast.perMeter > 7 ? GOLDEN : SUN), 1);
    triangles(0, geometry.landCount);
    gl.stencilFunc(gl.EQUAL, 1, 255);
    gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);

    const visible = (g, pad) => g.x1 + pad > bounds.x0 && g.x0 - pad < bounds.x1 && g.y1 + pad > bounds.y0 && g.y0 - pad < bounds.y1;
    if (cast) {
      gl.uniform2f(uniforms.dir, ...cast.dir);
      gl.uniform1f(uniforms.perMeter, cast.perMeter);
      gl.uniform4f(uniforms.color, ...SHADE, 1);
      for (const g of geometry.groups) {
        if (visible(g, Math.min(g.height * cast.perMeter, MAX_SHADOW_M))) triangles(g.shadowStart, g.shadowCount);
      }
    }
    // By day, clear the tint over the buildings themselves. By night, pick them out in a lighter blue.
    gl.uniform4f(uniforms.color, ...(up ? [0, 0, 0, 0] : [...NIGHT.building, 1]));
    for (const g of geometry.groups) if (visible(g, 0)) triangles(g.roofStart, g.roofCount);
  }

  canvas.addEventListener('webglcontextlost', (e) => e.preventDefault());
  return { draw, restore: setup };
}
