import { type ColorFormat, type GL, Program, type Target, createTarget, deleteTarget, pickColorFormat } from './gl';
import * as SH from './shaders';

export const FLOATS_PER_PARTICLE = 9; // голова xy, хвост xy, rgb, размер, ореол
export const FLOATS_PER_HAZE = 4; // x, y, радиус, сила

export interface RenderSettings {
  /** Общая яркость. */
  exposure: number;
  /** Сила свечения вокруг ярких искр. */
  bloom: number;
  /** Максимальное затемнение «ночной дымки» за взрывом, 0…1. */
  haze: number;
  /** Постоянное затемнение всего экрана, 0…1. */
  dim: number;
  /** Послесвечение, секунды (0 — выключено). */
  persistence: number;
}

/** Выше этого салют не считаем: разницы на глаз нет, а видеокарте легче. */
const MAX_SCENE_HEIGHT = 900;
const MIN_SCENE_HEIGHT = 560;
const MAX_BLOOM_LEVELS = 7;

export class Renderer {
  readonly gl: GL;
  readonly format: ColorFormat;
  /** Размер кадра в физических пикселях. */
  width = 0;
  height = 0;

  private scenes: Target[] = [];
  private mips: Target[] = [];
  private current = 0;

  private readonly particleProg: Program;
  private readonly hazeProg: Program;
  private readonly decayProg: Program;
  private readonly downProg: Program;
  private readonly upProg: Program;
  private readonly compositeProg: Program;

  private readonly particleVao: WebGLVertexArrayObject;
  private readonly hazeVao: WebGLVertexArrayObject;
  private readonly emptyVao: WebGLVertexArrayObject;
  private readonly particleBuf: WebGLBuffer;
  private readonly hazeBuf: WebGLBuffer;
  private particleBufBytes = 0;
  private hazeBufBytes = 0;
  /** В 8-битном режиме пишем в буфер уменьшенные значения, чтобы не упереться в 1.0. */
  private readonly enc: number;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'high-performance',
    });
    if (!gl) throw new Error('WebGL2 недоступен');
    this.gl = gl;
    this.format = pickColorFormat(gl);
    this.enc = this.format.hdr ? 1 : 1 / 12;

    this.particleProg = new Program(gl, SH.PARTICLE_VS, SH.PARTICLE_FS);
    this.hazeProg = new Program(gl, SH.HAZE_VS, SH.HAZE_FS);
    this.decayProg = new Program(gl, SH.FULLSCREEN_VS, SH.DECAY_FS);
    this.downProg = new Program(gl, SH.FULLSCREEN_VS, SH.DOWN_FS);
    this.upProg = new Program(gl, SH.FULLSCREEN_VS, SH.UP_FS);
    this.compositeProg = new Program(gl, SH.FULLSCREEN_VS, SH.COMPOSITE_FS);

    const corners = new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]);
    const cornerBuf = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);

    // искры: углы квадрата + данные на экземпляр
    this.particleBuf = gl.createBuffer()!;
    this.particleVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.particleVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.particleBuf);
    const stride = FLOATS_PER_PARTICLE * 4;
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, stride, 0);
    gl.vertexAttribDivisor(1, 1);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, stride, 16);
    gl.vertexAttribDivisor(2, 1);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribPointer(3, 1, gl.FLOAT, false, stride, 32);
    gl.vertexAttribDivisor(3, 1);

    // дымка
    this.hazeBuf = gl.createBuffer()!;
    this.hazeVao = gl.createVertexArray()!;
    gl.bindVertexArray(this.hazeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, cornerBuf);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.hazeBuf);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, FLOATS_PER_HAZE * 4, 0);
    gl.vertexAttribDivisor(1, 1);

    this.emptyVao = gl.createVertexArray()!;
    gl.bindVertexArray(null);
  }

  private maxScene = MAX_SCENE_HEIGHT;

  /** Видеокарта не успевает: уменьшить разрешение салюта на ступень. */
  lowerQuality(): void {
    if (this.maxScene <= MIN_SCENE_HEIGHT) return;
    this.maxScene = Math.max(MIN_SCENE_HEIGHT, this.maxScene * 0.8);
    const { width, height } = this;
    this.width = 0;
    this.resize(width, height);
  }

  resize(width: number, height: number): void {
    width = Math.max(1, Math.floor(width));
    height = Math.max(1, Math.floor(height));
    if (width === this.width && height === this.height) return;
    const gl = this.gl;
    this.width = width;
    this.height = height;
    this.canvas.width = width;
    this.canvas.height = height;

    for (const t of this.scenes) deleteTarget(gl, t);
    for (const t of this.mips) deleteTarget(gl, t);
    // салют светится, лишние пиксели в нём не видны: на больших мониторах
    // считаем его в меньшем разрешении, а снег и гирлянду рисуем в полном
    const k = Math.min(1, this.maxScene / height);
    const sw = Math.max(1, Math.round(width * k));
    const sh = Math.max(1, Math.round(height * k));
    this.scenes = [createTarget(gl, sw, sh, this.format), createTarget(gl, sw, sh, this.format)];
    this.mips = [];
    let w = sw >> 1;
    let h = sh >> 1;
    while (this.mips.length < MAX_BLOOM_LEVELS && Math.min(w, h) >= 8) {
      this.mips.push(createTarget(gl, w, h, this.format));
      w >>= 1;
      h >>= 1;
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  /**
   * @param particles данные искр, FLOATS_PER_PARTICLE на штуку
   * @param unit сколько физических пикселей в одной единице мира
   */
  render(
    particles: Float32Array,
    particleCount: number,
    hazes: Float32Array,
    hazeCount: number,
    unit: number,
    s: RenderSettings,
    dt: number,
  ): void {
    const gl = this.gl;
    const prev = this.scenes[this.current];
    const next = this.scenes[1 - this.current];
    const sceneUnit = (unit * next.h) / this.height;

    // 1. Сцена в HDR
    gl.bindFramebuffer(gl.FRAMEBUFFER, next.fbo);
    gl.viewport(0, 0, next.w, next.h);
    gl.disable(gl.BLEND);
    const decay = s.persistence > 0 ? Math.exp(-dt / s.persistence) : 0;
    if (decay > 0.01) {
      this.decayProg.use().i1('u_src', 0).f1('u_decay', decay);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, prev.tex);
      this.fullscreen();
    } else {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);

    if (hazeCount > 0) {
      this.hazeProg.use().f2('u_res', next.w, next.h).f1('u_unit', sceneUnit);
      gl.bindVertexArray(this.hazeVao);
      this.hazeBufBytes = upload(gl, this.hazeBuf, hazes, hazeCount * FLOATS_PER_HAZE, this.hazeBufBytes);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, hazeCount);
    }

    if (particleCount > 0) {
      this.particleProg
        .use()
        .f2('u_res', next.w, next.h)
        .f1('u_unit', sceneUnit)
        .f1('u_minPx', 0.85)
        .f1('u_enc', this.enc);
      gl.bindVertexArray(this.particleVao);
      this.particleBufBytes = upload(
        gl,
        this.particleBuf,
        particles,
        particleCount * FLOATS_PER_PARTICLE,
        this.particleBufBytes,
      );
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, particleCount);
    }
    gl.disable(gl.BLEND);

    // 2. Свечение: цепочка уменьшений и обратно
    const mips = this.mips;
    this.downProg.use().i1('u_src', 0);
    gl.activeTexture(gl.TEXTURE0);
    let src: Target = next;
    for (let i = 0; i < mips.length; i++) {
      const m = mips[i];
      gl.bindFramebuffer(gl.FRAMEBUFFER, m.fbo);
      gl.viewport(0, 0, m.w, m.h);
      gl.bindTexture(gl.TEXTURE_2D, src.tex);
      this.downProg.f2('u_texel', 1 / src.w, 1 / src.h).i1('u_karis', i === 0 ? 1 : 0);
      this.fullscreen();
      src = m;
    }
    this.upProg.use().i1('u_src', 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = mips.length - 1; i > 0; i--) {
      const from = mips[i];
      const to = mips[i - 1];
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo);
      gl.viewport(0, 0, to.w, to.h);
      gl.bindTexture(gl.TEXTURE_2D, from.tex);
      this.upProg.f2('u_texel', 1 / from.w, 1 / from.h);
      this.fullscreen();
    }
    gl.disable(gl.BLEND);

    // 3. Итог на экран
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    this.compositeProg
      .use()
      .i1('u_scene', 0)
      .i1('u_bloom', 1)
      .f1('u_bloomK', mips.length ? s.bloom / mips.length : 0)
      .f1('u_exposure', s.exposure)
      .f1('u_hazeMax', s.haze)
      .f1('u_dim', s.dim)
      .f1('u_dec', 1 / this.enc);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, next.tex);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, mips.length ? mips[0].tex : next.tex);
    this.fullscreen();
    gl.activeTexture(gl.TEXTURE0);

    this.current = 1 - this.current;
  }

  /** Полностью прозрачный кадр (когда показывать нечего). */
  clear(): void {
    const gl = this.gl;
    for (const t of this.scenes) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    this.clearScreen();
  }

  /** Очистить только экран, не трогая буферы свечения. */
  clearScreen(): void {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.width, this.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
  }

  private fullscreen(): void {
    this.gl.bindVertexArray(this.emptyVao);
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }
}

function upload(gl: GL, buf: WebGLBuffer, data: Float32Array, floats: number, capacityBytes: number): number {
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  const bytes = floats * 4;
  if (bytes > capacityBytes) {
    const grow = Math.max(bytes, capacityBytes * 2, 64 * 1024);
    gl.bufferData(gl.ARRAY_BUFFER, grow, gl.DYNAMIC_DRAW);
    capacityBytes = grow;
  }
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, floats);
  return capacityBytes;
}
