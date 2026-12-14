// Шейдеры движка. Всё рисуется в HDR-буфер (значения ярче 1.0 допустимы),
// затем свечение (bloom) и тонмаппинг, как у камеры: яркие звёзды
// «выгорают» в белое ядро, а ореол остаётся цветным.

/** Полноэкранный треугольник без вершинных буферов. */
export const FULLSCREEN_VS = /* glsl */ `#version 300 es
out vec2 v_uv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  v_uv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

/**
 * Искра — вытянутая по скорости «капсула»: ядро по Гауссу плюс мягкий ореол.
 * Хвост тусклее головы, как смаз на фото с выдержкой.
 */
export const PARTICLE_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_seg;   // голова.xy, хвост.xy (в единицах мира)
layout(location = 2) in vec4 a_col;   // rgb * яркость, размер (единицы)
layout(location = 3) in float a_glow; // сила ореола

uniform vec2 u_res;
uniform float u_unit;
uniform float u_minPx;

out vec2 v_local;
out float v_len;
out vec3 v_col;
out float v_sigma;
out float v_glow;
out float v_r;

void main() {
  vec2 head = a_seg.xy * u_unit;
  vec2 tail = a_seg.zw * u_unit;
  float sizePx = a_col.w * u_unit;
  float sigma = max(sizePx, u_minPx);
  // если искра тоньше пикселя — рисуем пиксель, но тусклее (энергия сохраняется)
  float energy = (sizePx * sizePx) / (sigma * sigma);

  vec2 d = head - tail;
  float len = length(d);
  vec2 dir = len > 1e-4 ? d / len : vec2(1.0, 0.0);
  vec2 nrm = vec2(-dir.y, dir.x);

  float r = sigma * (a_glow > 0.0 ? 11.0 : 3.2);
  float along = a_corner.x < 0.0 ? -r : len + r;
  float across = a_corner.y * r;
  vec2 p = tail + dir * along + nrm * across;

  v_local = vec2(along, across);
  v_len = len;
  v_sigma = sigma;
  v_glow = a_glow;
  v_r = r;
  float streak = 1.0 / (1.0 + len / (sigma * 5.0));
  v_col = a_col.rgb * energy * streak;

  vec2 clip = p / u_res * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

export const PARTICLE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_local;
in float v_len;
in vec3 v_col;
in float v_sigma;
in float v_glow;
in float v_r;
uniform float u_enc;
out vec4 o;
void main() {
  float t = clamp(v_local.x, 0.0, v_len);
  vec2 q = vec2(v_local.x - t, v_local.y);
  float d2 = dot(q, q);
  float d = sqrt(d2);
  float core = exp(-d2 / (2.0 * v_sigma * v_sigma));
  float halo = v_glow * 0.22 * exp(-d / (v_sigma * 2.6));
  // плавно гасим к краю квадрата, иначе хвост ореола обрезается и виден квадрат
  float window = 1.0 - smoothstep(0.45 * v_r, v_r, d);
  float headFade = v_len > 1e-3 ? mix(0.2, 1.0, t / v_len) : 1.0;
  o = vec4(v_col * (core + halo) * window * headFade * u_enc, 0.0);
}`;

/** «Ночная дымка» за взрывом: пишет только в альфу, композит затемняет под ней рабочий стол. */
export const HAZE_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec2 a_corner;
layout(location = 1) in vec4 a_blob; // x, y, радиус, сила
uniform vec2 u_res;
uniform float u_unit;
out vec2 v_p;
out float v_amount;
void main() {
  vec2 c = a_blob.xy * u_unit;
  vec2 p = c + a_corner * a_blob.z * u_unit;
  v_p = a_corner;
  v_amount = a_blob.w;
  vec2 clip = p / u_res * 2.0 - 1.0;
  gl_Position = vec4(clip.x, -clip.y, 0.0, 1.0);
}`;

export const HAZE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_p;
in float v_amount;
out vec4 o;
void main() {
  float d = length(v_p);
  float f = 1.0 - smoothstep(0.0, 1.0, d);
  o = vec4(0.0, 0.0, 0.0, v_amount * f * f);
}`;

/** Послесвечение: прошлый кадр, чуть угасший. */
export const DECAY_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_src;
uniform float u_decay;
out vec4 o;
void main() {
  o = vec4(texture(u_src, v_uv).rgb * u_decay, 0.0);
}`;

/** Bloom: 13-точечное уменьшение (Jimenez, CoD:AW) с усреднением Кариса на первом шаге. */
export const DOWN_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_src;
uniform vec2 u_texel;
uniform int u_karis;
out vec4 o;
vec3 s(float x, float y) { return texture(u_src, v_uv + vec2(x, y) * u_texel).rgb; }
float w(vec3 c) { return 1.0 / (1.0 + dot(c, vec3(0.2126, 0.7152, 0.0722))); }
void main() {
  vec3 a = s(-2.0, 2.0), b = s(0.0, 2.0), c = s(2.0, 2.0);
  vec3 d = s(-2.0, 0.0), e = s(0.0, 0.0), f = s(2.0, 0.0);
  vec3 g = s(-2.0, -2.0), h = s(0.0, -2.0), i = s(2.0, -2.0);
  vec3 j = s(-1.0, 1.0), k = s(1.0, 1.0), l = s(-1.0, -1.0), m = s(1.0, -1.0);
  vec3 col;
  if (u_karis == 1) {
    vec3 g0 = (a + b + d + e) * 0.25;
    vec3 g1 = (b + c + e + f) * 0.25;
    vec3 g2 = (d + e + g + h) * 0.25;
    vec3 g3 = (e + f + h + i) * 0.25;
    vec3 g4 = (j + k + l + m) * 0.25;
    float w0 = w(g0) * 0.125, w1 = w(g1) * 0.125, w2 = w(g2) * 0.125, w3 = w(g3) * 0.125, w4 = w(g4) * 0.5;
    col = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / (w0 + w1 + w2 + w3 + w4);
  } else {
    col = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  }
  o = vec4(max(col, 0.0), 1.0);
}`;

/** Bloom: увеличение палаточным фильтром 3×3, складывается с более крупным уровнем. */
export const UP_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_src;
uniform vec2 u_texel;
out vec4 o;
vec3 s(float x, float y) { return texture(u_src, v_uv + vec2(x, y) * u_texel).rgb; }
void main() {
  vec3 col = s(0.0, 0.0) * 4.0
    + (s(-1.0, 0.0) + s(1.0, 0.0) + s(0.0, -1.0) + s(0.0, 1.0)) * 2.0
    + (s(-1.0, -1.0) + s(1.0, -1.0) + s(-1.0, 1.0) + s(1.0, 1.0));
  o = vec4(col / 16.0, 1.0);
}`;

/**
 * Итог: HDR + свечение → ACES по каналам (яркое уходит в белое) → sRGB.
 * Выход в «предумноженной» альфе: свет ложится поверх окон, дымка затемняет под ним.
 */
export const COMPOSITE_FS = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_scene;
uniform sampler2D u_bloom;
uniform float u_bloomK;
uniform float u_exposure;
uniform float u_hazeMax;
uniform float u_dim;
uniform float u_dec;
out vec4 o;

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
float hash(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
void main() {
  vec4 sc = texture(u_scene, v_uv);
  vec3 bl = texture(u_bloom, v_uv).rgb;
  vec3 hdr = (sc.rgb + bl * u_bloomK) * u_dec * u_exposure;
  vec3 c = pow(aces(hdr), vec3(1.0 / 2.2));
  float a = max(c.r, max(c.g, c.b));
  c = clamp(c + (hash(gl_FragCoord.xy) - 0.5) / 255.0 * min(1.0, a * 40.0), 0.0, 1.0);
  a = max(c.r, max(c.g, c.b));
  float haze = u_hazeMax * (1.0 - exp(-sc.a * 2.0));
  float dark = 1.0 - (1.0 - haze) * (1.0 - u_dim);
  o = vec4(c, a + dark * (1.0 - a));
}`;
