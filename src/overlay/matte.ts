import { type GL, Program } from '../engine/gl';

// «Матовый» слой: то, что не светится, а заслоняет — снежинки, конфетти,
// провод и стекло гирлянды, сугроб. Рисуется поверх готового кадра салюта
// обычным смешиванием в предумноженной альфе.

export const FLOATS_PER_SHAPE = 12;

/** Вид фигуры. */
export const Shape = { Disc: 0, Crystal: 1, Rect: 2, Bulb: 3, Segment: 4 } as const;

const SHAPE_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_a; // центр.xy, полуразмер.xy | отрезок: p1.xy, p2.xy
layout(location = 2) in vec4 a_b; // поворот, параметр 1, параметр 2, вид
layout(location = 3) in vec4 a_c; // цвет rgb, непрозрачность
uniform vec2 u_res;
uniform float u_unit;
out vec2 v_local;
out vec2 v_half;
out vec4 v_b;
out vec4 v_c;
out float v_len;
flat out int v_type;
void main() {
  int type = int(a_b.w + 0.5);
  vec2 p;
  if (type == 4) {
    vec2 p1 = a_a.xy * u_unit;
    vec2 p2 = a_a.zw * u_unit;
    float r = max(a_b.y * u_unit, 0.6);
    vec2 d = p2 - p1;
    float len = length(d);
    vec2 dir = len > 1e-4 ? d / len : vec2(1.0, 0.0);
    vec2 n = vec2(-dir.y, dir.x);
    float m = r + 1.5;
    float along = a_corner.x < 0.0 ? -m : len + m;
    float across = a_corner.y * m;
    p = p1 + dir * along + n * across;
    v_local = vec2(along, across);
    v_len = len;
    v_half = vec2(r);
  } else {
    vec2 c = a_a.xy * u_unit;
    vec2 h = a_a.zw * u_unit;
    vec2 hq = h * (type == 0 ? 1.7 : (type == 1 ? 1.25 : 1.0)) + 1.5;
    vec2 local = a_corner * hq;
    float cr = cos(a_b.x), sr = sin(a_b.x);
    p = c + vec2(local.x * cr - local.y * sr, local.x * sr + local.y * cr);
    v_local = local;
    v_half = h;
    v_len = 0.0;
  }
  v_b = a_b;
  v_c = a_c;
  v_type = type;
  vec2 clip = p / u_res * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const SHAPE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_local;
in vec2 v_half;
in vec4 v_b;
in vec4 v_c;
in float v_len;
flat in int v_type;
out vec4 o;

float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}

void main() {
  vec3 col = v_c.rgb;
  float op = v_c.a;
  if (v_type == 0) {
    // снежинка-пушинка: мягкий край и едва заметная тень, чтобы видно было и на белом
    float r = v_half.x;
    float d = length(v_local);
    float soft = max(1.0, r * v_b.y);
    float a = 1.0 - smoothstep(r - soft, r + 0.5, d);
    float rim = (1.0 - smoothstep(r, r * 1.6 + 1.0, d)) * (1.0 - a);
    o = vec4(col * a * op, (a + rim * 0.22) * op);
  } else if (v_type == 1) {
    // снежинка-кристалл: шесть лучей с веточками
    float r = v_half.x;
    vec2 p = v_local / r;
    float l = length(p);
    float ang = atan(p.y, p.x);
    const float SECTOR = 1.0471976; // 60°
    ang = mod(ang + SECTOR * 0.5, SECTOR) - SECTOR * 0.5;
    vec2 q = l * vec2(cos(ang), abs(sin(ang)));
    float d = sdSeg(q, vec2(0.0), vec2(0.95, 0.0));
    d = min(d, sdSeg(q, vec2(0.38, 0.0), vec2(0.58, 0.2)));
    d = min(d, sdSeg(q, vec2(0.62, 0.0), vec2(0.78, 0.14)));
    float px = 1.0 / r;
    float th = 0.06 + px * 0.4;
    float a = 1.0 - smoothstep(th - px, th + px, d);
    float glow = exp(-d * 9.0) * 0.3 * (1.0 - a);
    float rim = (1.0 - smoothstep(th, th + 3.5 * px, d)) * (1.0 - a);
    o = vec4(col * (a + glow) * op, (a + glow + rim * 0.2) * op);
  } else if (v_type == 2) {
    // конфетти: прямоугольник со скруглением; яркость от поворота, блик у фольги
    vec2 q = abs(v_local) - v_half + 0.6;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.6;
    float a = 1.0 - smoothstep(-0.5, 0.5, d);
    vec3 c = min(col * v_b.y + vec3(v_b.z), vec3(1.0));
    o = vec4(c * a * op, a * op);
  } else if (v_type == 3) {
    // стекло лампочки: цвет зависит от того, горит ли, плюс блик
    vec2 p = v_local / v_half;
    float d = length(p);
    float px = 1.0 / min(v_half.x, v_half.y);
    float a = 1.0 - smoothstep(1.0 - px, 1.0 + px, d);
    float lit = v_b.y;
    vec3 c = col * (0.3 + 0.85 * lit);
    vec2 hp = p - vec2(-0.35, -0.45);
    c += vec3(exp(-dot(hp, hp) * 14.0) * 0.6);
    c = min(c, vec3(1.0));
    o = vec4(c * a * op, a * op);
  } else {
    // отрезок (провод)
    float t = clamp(v_local.x, 0.0, v_len);
    float d = length(vec2(v_local.x - t, v_local.y));
    float a = 1.0 - smoothstep(v_half.x - 0.6, v_half.x + 0.6, d);
    o = vec4(col * a * op, a * op);
  }
}`;

const DRIFT_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec2 a_corner;
uniform vec4 u_rect; // x0, y0, x1, y1 в пикселях
uniform vec2 u_res;
out vec2 v_px;
void main() {
  vec2 t = a_corner * 0.5 + 0.5;
  vec2 p = mix(u_rect.xy, u_rect.zw, t);
  v_px = p;
  vec2 clip = p / u_res * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

const DRIFT_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_px;
uniform sampler2D u_h;
uniform int u_cols;
uniform float u_ground; // пиксели
uniform float u_unit;
uniform float u_width;  // пиксели
uniform float u_time;
uniform float u_alpha;
out vec4 o;
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
void main() {
  float u = v_px.x / u_width * float(u_cols) - 0.5;
  int i0 = clamp(int(floor(u)), 0, u_cols - 1);
  int i1 = min(i0 + 1, u_cols - 1);
  float f = smoothstep(0.0, 1.0, fract(u));
  float h = mix(texelFetch(u_h, ivec2(i0, 0), 0).r, texelFetch(u_h, ivec2(i1, 0), 0).r, f) * u_unit;
  if (h < 0.4) discard;
  h += (sin(v_px.x * 0.21) + sin(v_px.x * 0.537 + 1.3)) * 0.3 * min(1.0, h / 4.0);
  float up = u_ground - v_px.y; // сколько пикселей над землёй
  float a = 1.0 - smoothstep(h - 0.8, h + 0.8, up);
  if (a <= 0.0) discard;
  float k = clamp(up / max(h, 1.0), 0.0, 1.0);
  vec3 c = mix(vec3(0.78, 0.85, 0.96), vec3(1.0), smoothstep(0.15, 0.95, k));
  float g = hash(floor(v_px / 3.0));
  c += vec3(step(0.994, g) * (0.5 + 0.5 * sin(u_time * 3.0 + g * 100.0)));
  c = min(c, vec3(1.0));
  float alpha = a * 0.97 * u_alpha;
  o = vec4(c * alpha, alpha);
}`;

export interface DriftSource {
  readonly cols: number;
  readonly heights: Float32Array;
  groundY: number;
  /** Насколько сугроб «есть» (0…1) — для плавного появления и таяния. */
  readonly alpha: number;
}

export class MatteRenderer {
  private readonly shapeProg: Program;
  private readonly driftProg: Program;
  private readonly shapeVao: WebGLVertexArrayObject;
  private readonly driftVao: WebGLVertexArrayObject;
  private readonly shapeBuf: WebGLBuffer;
  private readonly driftTex: WebGLTexture;
  private shapeBytes = 0;
  private driftCols = 0;
  private time = 0;

  constructor(private readonly gl: GL) {
    this.shapeProg = new Program(gl, SHAPE_VS, SHAPE_FS);
    this.driftProg = new Program(gl, DRIFT_VS, DRIFT_FS);

    const corners = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    this.shapeBuf = gl.createBuffer()!;
    this.shapeVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.shapeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.shapeBuf);
    const stride = FLOATS_PER_SHAPE * 4;
    for (let k = 0; k < 3; k++) {
      gl.enableVertexAttribArray(1 + k);
      gl.vertexAttribPointer(1 + k, 4, gl.FLOAT, false, stride, k * 16);
      gl.vertexAttribDivisor(1 + k, 1);
    }

    this.driftVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.driftVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, corners);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.driftTex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.driftTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Рисует сугроб и фигуры поверх текущего кадра. */
  draw(
    drift: DriftSource | null,
    shapes: Float32Array,
    count: number,
    width: number,
    height: number,
    unit: number,
    dt: number,
  ): void {
    const gl = this.gl;
    this.time += dt;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, width, height);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    if (drift && drift.alpha > 0.005) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.driftTex);
      if (this.driftCols !== drift.cols) {
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, drift.cols, 1, 0, gl.RED, gl.FLOAT, drift.heights);
        this.driftCols = drift.cols;
      } else {
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, drift.cols, 1, gl.RED, gl.FLOAT, drift.heights);
      }
      const ground = drift.groundY * unit;
      let maxH = 0;
      for (let i = 0; i < drift.cols; i++) maxH = Math.max(maxH, drift.heights[i]);
      const top = ground - (maxH + 3) * unit;
      this.driftProg
        .use()
        .i1('u_h', 0)
        .i1('u_cols', drift.cols)
        .f1('u_ground', ground)
        .f1('u_unit', unit)
        .f1('u_width', width)
        .f1('u_time', this.time)
        .f1('u_alpha', drift.alpha)
        .f2('u_res', width, height);
      gl.uniform4f(gl.getUniformLocation(this.driftProg.handle, 'u_rect'), 0, top, width, ground + 1);
      gl.bindVertexArray(this.driftVao);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    if (count > 0) {
      this.shapeProg.use().f2('u_res', width, height).f1('u_unit', unit);
      gl.bindVertexArray(this.shapeVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.shapeBuf);
      const bytes = count * FLOATS_PER_SHAPE * 4;
      if (bytes > this.shapeBytes) {
        this.shapeBytes = Math.max(bytes, this.shapeBytes * 2, 64 * 1024);
        gl.bufferData(gl.ARRAY_BUFFER, this.shapeBytes, gl.DYNAMIC_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, shapes, 0, count * FLOATS_PER_SHAPE);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    }

    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }
}

/** Записать одну фигуру в буфер; возвращает новое число фигур. */
export function putShape(
  out: Float32Array,
  n: number,
  type: number,
  ax: number,
  ay: number,
  az: number,
  aw: number,
  rot: number,
  p1: number,
  p2: number,
  r: number,
  g: number,
  b: number,
  alpha: number,
): number {
  const o = n * FLOATS_PER_SHAPE;
  if (o + FLOATS_PER_SHAPE > out.length) return n;
  out[o] = ax;
  out[o + 1] = ay;
  out[o + 2] = az;
  out[o + 3] = aw;
  out[o + 4] = rot;
  out[o + 5] = p1;
  out[o + 6] = p2;
  out[o + 7] = type;
  out[o + 8] = r;
  out[o + 9] = g;
  out[o + 10] = b;
  out[o + 11] = alpha;
  return n + 1;
}
