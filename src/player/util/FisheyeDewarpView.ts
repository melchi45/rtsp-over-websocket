/**
 * Multi-layout fisheye dewarp overlay for `<rtsp-over-websocket>` (the
 * "Dewarp" context-menu group).
 *
 * One full-screen-quad fragment shader samples the fisheye picture per output
 * pixel: each viewport computes a viewing direction (perspective camera,
 * panorama strip, bowl surface, or the original circle itself) and maps it
 * back into the fisheye texture with the lens projection -- the same math as
 * `fisheyeDewarp.ts`, which is what the unit tests exercise. A layout is just
 * a list of viewports, each drawn with gl.viewport + one draw call.
 *
 * Deliberately independent of `Fisheye3D`/`Fisheye3DMulti` (three@0.84, mesh
 * based, single view, and both preserve legacy ReferenceErrors -- see their
 * doc comments): no three.js, WebGL1 only.
 */
import {
  type DewarpLayout,
  type FisheyeDewarpMode,
  type OrbitView,
  type PerspectiveView,
  type ResolvedFisheyeOptions,
  type ViewportSpec,
  DEFAULT_ORBIT,
  MOUNT_ID,
  ORBIT_HFOV,
  PROJECTION_ID,
  circleInTexture,
  clampOrbit,
  clampView,
  dewarpLayout,
  directionToPanTilt,
  orbitCamera,
  panoramaRange,
  perspectiveTan,
  texCoordToDirection,
  viewBasis
} from './fisheyeDewarp';
import { projectionForward } from './fishEyeMesh';
import { CANVAS_FRAME_DRAWN_EVENT } from './canvasFrameEvent';

export type FisheyeDewarpSource = HTMLVideoElement | HTMLCanvasElement;

const DEG = Math.PI / 180;
/** Degrees per second for the "Rotate" mode. */
const ROTATE_SPEED = 12;
const BACKGROUND: [number, number, number] = [0.07, 0.07, 0.08];
const SELECTED: [number, number, number] = [0.25, 0.65, 1.0];

const VERTEX_SHADER = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

const FRAGMENT_SHADER = `
precision highp float;
uniform sampler2D uTex;
uniform float uKind;     // 0 original, 1 perspective, 2 panorama, 3 hemisphere
uniform vec4 uVp;        // viewport x, y, w, h in device px (GL origin: bottom-left)
uniform vec4 uCircle;    // image circle in texture space: cx, cy, rx, ry
uniform vec4 uLens;      // projection id, half FOV (rad), g(half FOV), mount id
uniform vec3 uRight;
uniform vec3 uDown;
uniform vec3 uFwd;
uniform vec2 uTan;
uniform vec3 uEye;
uniform vec4 uPano;      // pan start, pan span, tilt top, tilt bottom (rad)
uniform float uHi;       // 1: outline the selected view on the original
uniform vec3 uHiRight;
uniform vec3 uHiDown;
uniform vec3 uHiFwd;
uniform vec2 uHiTan;
uniform vec3 uBg;
uniform vec3 uSel;

float g(float t) {
  if (uLens.x < 0.5) return t;
  if (uLens.x < 1.5) return tan(t * 0.5);
  if (uLens.x < 2.5) return sin(t * 0.5);
  return sin(t);
}
float gInv(float v) {
  if (uLens.x < 0.5) return v;
  if (uLens.x < 1.5) return 2.0 * atan(v);
  if (uLens.x < 2.5) return 2.0 * asin(min(1.0, v));
  return asin(min(1.0, v));
}
vec3 viewForward(float p, float t) {
  if (abs(uLens.w - 1.0) < 0.5) return vec3(sin(p) * cos(t), -sin(t), cos(p) * cos(t));
  return vec3(sin(t) * cos(p), sin(t) * sin(p), cos(t));
}
bool sampleDir(vec3 d, out vec3 c) {
  d = normalize(d);
  float th = acos(clamp(d.z, -1.0, 1.0));
  if (th > uLens.y) return false;
  float r = g(th) / uLens.z;
  float l = length(d.xy);
  vec2 dir = l > 1e-6 ? d.xy / l : vec2(0.0);
  c = texture2D(uTex, uCircle.xy + r * dir * uCircle.zw).rgb;
  return true;
}
void main() {
  vec2 local = (gl_FragCoord.xy - uVp.xy) / uVp.zw;
  local.y = 1.0 - local.y;
  vec3 col = uBg;
  vec3 c;
  if (uKind < 0.5) {
    float s = min(uVp.z, uVp.w);
    vec2 p = (local * uVp.zw - 0.5 * uVp.zw) / (0.5 * s);
    float r = length(p);
    if (r <= 1.0) {
      col = texture2D(uTex, uCircle.xy + p * uCircle.zw).rgb;
      if (uHi > 0.5) {
        float th = gInv(r * uLens.z);
        vec3 d = r > 1e-6 ? vec3(sin(th) * p / r, cos(th)) : vec3(0.0, 0.0, 1.0);
        float z = dot(d, uHiFwd);
        if (z > 1e-4) {
          vec2 q = vec2(dot(d, uHiRight), dot(d, uHiDown)) / z / uHiTan;
          float m = max(abs(q.x), abs(q.y));
          if (m <= 1.0) {
            col = mix(col, uSel, 0.2);
            if (m > 0.95) col = uSel;
          }
        }
      }
    }
  } else if (uKind < 1.5) {
    vec2 s = local * 2.0 - 1.0;
    if (sampleDir(uFwd + uRight * (s.x * uTan.x) + uDown * (s.y * uTan.y), c)) col = c;
  } else if (uKind < 2.5) {
    float p = uPano.x + local.x * uPano.y;
    float t = uPano.z + (uPano.w - uPano.z) * local.y;
    if (sampleDir(viewForward(p, t), c)) col = c;
  } else {
    vec2 s = local * 2.0 - 1.0;
    vec3 d = normalize(uFwd + uRight * (s.x * uTan.x) + uDown * (s.y * uTan.y));
    float b = dot(uEye, d);
    float disc = b * b - (dot(uEye, uEye) - 1.0);
    if (disc >= 0.0) {
      float sq = sqrt(disc);
      float cosHalf = cos(uLens.y);
      vec3 p0 = uEye + d * (-b - sq);
      vec3 p1 = uEye + d * (-b + sq);
      if (-b - sq > 0.0 && p0.z >= cosHalf) {
        if (sampleDir(p0, c)) col = c * 0.8;
      } else if (-b + sq > 0.0 && p1.z >= cosHalf) {
        if (sampleDir(p1, c)) col = c;
      }
    }
  }
  gl_FragColor = vec4(col, 1.0);
}
`;

const UNIFORMS = [
  'uTex',
  'uKind',
  'uVp',
  'uCircle',
  'uLens',
  'uRight',
  'uDown',
  'uFwd',
  'uTan',
  'uEye',
  'uPano',
  'uHi',
  'uHiRight',
  'uHiDown',
  'uHiFwd',
  'uHiTan',
  'uBg',
  'uSel'
] as const;
type UniformName = (typeof UNIFORMS)[number];

interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

type Drag =
  | { kind: 'perspective'; view: number; lastX: number; lastY: number; rect: PixelRect }
  | { kind: 'panorama'; lastX: number; rect: PixelRect; span: number }
  | { kind: 'hemisphere'; lastX: number; lastY: number }
  | { kind: 'original'; rect: PixelRect };

export interface FisheyeDewarpState {
  mode: FisheyeDewarpMode;
  views: PerspectiveView[];
  selected: number;
  panoramaOffset: number;
  orbit: OrbitView;
}

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (shader === null) throw new Error('FisheyeDewarpView: createShader failed');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error('FisheyeDewarpView: shader compile failed: ' + log);
  }
  return shader;
}

export class FisheyeDewarpView {
  readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGLRenderingContext;
  private readonly program: WebGLProgram;
  private readonly texture: WebGLTexture;
  private readonly quad: WebGLBuffer;
  private readonly loc: Record<UniformName, WebGLUniformLocation | null>;
  private readonly resizeObserver: ResizeObserver | null = null;

  private options: ResolvedFisheyeOptions;
  private _mode: FisheyeDewarpMode = 'single';
  private layout: DewarpLayout;
  private views: PerspectiveView[] = [];
  private selected = 0;
  private panoramaOffset = 0;
  private orbit: OrbitView = { ...DEFAULT_ORBIT };
  private rects: PixelRect[] = [];

  private source: FisheyeDewarpSource | null = null;
  private sourceWidth = 0;
  private sourceHeight = 0;
  private hasFrame = false;
  private frameDirty = true;
  private videoFrameHandle: number | null = null;
  /** True once the canvas source has signalled a drawn frame: uploads then happen only on that signal. */
  private canvasSignalled = false;
  private readonly onCanvasFrame = (): void => {
    // Runs in the renderer's own task, before compositing, while a non-preserved WebGL buffer is still readable.
    this.canvasSignalled = true;
    this.frameDirty = true;
    this.upload();
  };
  private raf: number | null = null;
  private lastTime = 0;
  private drag: Drag | null = null;
  private uploadErrorReported = false;
  private destroyed = false;

  private readonly onPointerDown = (e: PointerEvent): void => this.handlePointerDown(e);
  private readonly onPointerMove = (e: PointerEvent): void => this.handlePointerMove(e);
  private readonly onPointerUp = (e: PointerEvent): void => this.handlePointerUp(e);
  private readonly onWheel = (e: WheelEvent): void => this.handleWheel(e);
  private readonly onDoubleClick = (e: MouseEvent): void => this.handleDoubleClick(e);
  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
    this.stopLoop();
  };

  constructor(host: HTMLElement, options: ResolvedFisheyeOptions, mode: FisheyeDewarpMode = 'single') {
    this.options = options;
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'fisheye-dewarp-view';
    // z-index 1: above the video/canvas and `.video-container` (both earlier
    // siblings), below the statistics/minimap panels (1000) and the context
    // menu (10000), so the menu and its own panels stay usable on top.
    this.canvas.style.cssText = 'position:absolute;left:0;top:0;width:100%;height:100%;display:block;z-index:1;cursor:grab;touch-action:none;';
    const gl = this.canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (gl === null) throw new Error('FisheyeDewarpView: WebGL is not available');
    this.gl = gl;

    const program = gl.createProgram();
    if (program === null) throw new Error('FisheyeDewarpView: createProgram failed');
    gl.attachShader(program, compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER));
    gl.attachShader(program, compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error('FisheyeDewarpView: link failed: ' + gl.getProgramInfoLog(program));
    this.program = program;
    gl.useProgram(program);

    const quad = gl.createBuffer();
    if (quad === null) throw new Error('FisheyeDewarpView: createBuffer failed');
    this.quad = quad;
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const aPos = gl.getAttribLocation(program, 'aPos');
    gl.enableVertexAttribArray(aPos);
    gl.vertexAttribPointer(aPos, 2, gl.FLOAT, false, 0, 0);

    const texture = gl.createTexture();
    if (texture === null) throw new Error('FisheyeDewarpView: createTexture failed');
    this.texture = texture;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    // NPOT-safe (WebGL1): no mipmaps, clamp to edge.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));

    this.loc = Object.fromEntries(UNIFORMS.map((name) => [name, gl.getUniformLocation(program, name)])) as Record<UniformName, WebGLUniformLocation | null>;
    gl.uniform1i(this.loc.uTex, 0);

    this.layout = dewarpLayout(mode, options.mount, options.fov);
    this.setMode(mode);

    this.canvas.addEventListener('pointerdown', this.onPointerDown);
    this.canvas.addEventListener('pointermove', this.onPointerMove);
    this.canvas.addEventListener('pointerup', this.onPointerUp);
    this.canvas.addEventListener('pointercancel', this.onPointerUp);
    this.canvas.addEventListener('wheel', this.onWheel, { passive: false });
    this.canvas.addEventListener('dblclick', this.onDoubleClick);
    this.canvas.addEventListener('webglcontextlost', this.onContextLost);

    host.appendChild(this.canvas);
    if (typeof ResizeObserver === 'function') {
      this.resizeObserver = new ResizeObserver(() => this.resize());
      this.resizeObserver.observe(this.canvas);
    }
    this.resize();
    this.startLoop();
  }

  get mode(): FisheyeDewarpMode {
    return this._mode;
  }

  /** Switches layout and resets every view to that layout's defaults. */
  setMode(mode: FisheyeDewarpMode): void {
    this._mode = mode;
    this.layout = dewarpLayout(mode, this.options.mount, this.options.fov);
    this.views = this.layout.views.map((v) => clampView(v, this.options.mount, this.options.fov));
    this.selected = 0;
    this.panoramaOffset = 0;
    this.orbit = { ...DEFAULT_ORBIT };
    this.drag = null;
    this.computeRects();
    this.draw();
  }

  setOptions(options: ResolvedFisheyeOptions): void {
    this.options = options;
    this.setMode(this._mode);
  }

  setSource(source: FisheyeDewarpSource | null): void {
    if (this.source === source) return;
    this.cancelVideoFrameCallback();
    this.source?.removeEventListener(CANVAS_FRAME_DRAWN_EVENT, this.onCanvasFrame);
    this.source = source;
    this.hasFrame = false;
    this.frameDirty = true;
    this.canvasSignalled = false;
    this.watchVideoFrames();
    if (source !== null && source.tagName === 'CANVAS') source.addEventListener(CANVAS_FRAME_DRAWN_EVENT, this.onCanvasFrame);
  }

  getState(): FisheyeDewarpState {
    return {
      mode: this._mode,
      views: this.views.map((v) => ({ ...v })),
      selected: this.selected,
      panoramaOffset: this.panoramaOffset,
      orbit: { ...this.orbit }
    };
  }

  /** Replaces a view (clamped); for programmatic aiming and tests. */
  setView(index: number, view: PerspectiveView): void {
    if (index < 0 || index >= this.views.length) throw new RangeError(`no view ${index} in mode ${this._mode}`);
    this.views[index] = clampView(view, this.options.mount, this.options.fov);
    this.draw();
  }

  /** Uploads the current source frame and draws synchronously. */
  renderNow(): void {
    this.frameDirty = true;
    this.upload();
    this.draw();
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.stopLoop();
    this.cancelVideoFrameCallback();
    this.source?.removeEventListener(CANVAS_FRAME_DRAWN_EVENT, this.onCanvasFrame);
    this.resizeObserver?.disconnect();
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.canvas.removeEventListener('pointercancel', this.onPointerUp);
    this.canvas.removeEventListener('wheel', this.onWheel);
    this.canvas.removeEventListener('dblclick', this.onDoubleClick);
    this.canvas.removeEventListener('webglcontextlost', this.onContextLost);
    const gl = this.gl;
    gl.deleteTexture(this.texture);
    gl.deleteBuffer(this.quad);
    gl.deleteProgram(this.program);
    this.canvas.remove();
    this.source = null;
  }

  // ------------------------------------------------------------ frame loop

  private startLoop(): void {
    if (this.raf !== null || typeof requestAnimationFrame !== 'function') return;
    const tick = (now: number): void => {
      this.raf = requestAnimationFrame(tick);
      const dt = this.lastTime === 0 ? 0 : Math.min(0.1, (now - this.lastTime) / 1000);
      this.lastTime = now;
      if (this._mode === 'rotate' && this.drag === null && this.views.length > 0) {
        this.views[0] = clampView({ ...this.views[0], pan: this.views[0].pan + ROTATE_SPEED * dt }, this.options.mount, this.options.fov);
      }
      this.upload();
      this.draw();
    };
    this.raf = requestAnimationFrame(tick);
  }

  private stopLoop(): void {
    if (this.raf !== null) cancelAnimationFrame(this.raf);
    this.raf = null;
    this.lastTime = 0;
  }

  /** For a <video> source, only re-upload when the browser reports a new frame. */
  private watchVideoFrames(): void {
    const video = this.source as (HTMLVideoElement & { requestVideoFrameCallback?: (cb: () => void) => number }) | null;
    if (video === null || video.tagName !== 'VIDEO' || typeof video.requestVideoFrameCallback !== 'function') return;
    const onFrame = (): void => {
      if (this.source !== video || this.destroyed) return;
      this.frameDirty = true;
      this.videoFrameHandle = video.requestVideoFrameCallback!(onFrame);
    };
    this.videoFrameHandle = video.requestVideoFrameCallback(onFrame);
  }

  private cancelVideoFrameCallback(): void {
    const video = this.source as (HTMLVideoElement & { cancelVideoFrameCallback?: (h: number) => void }) | null;
    if (this.videoFrameHandle !== null && video !== null && typeof video.cancelVideoFrameCallback === 'function') {
      video.cancelVideoFrameCallback(this.videoFrameHandle);
    }
    this.videoFrameHandle = null;
  }

  private upload(): void {
    const src = this.source;
    if (src === null) return;
    let w: number;
    let h: number;
    if (src.tagName === 'VIDEO') {
      const video = src as HTMLVideoElement;
      if (video.readyState < 2 || video.videoWidth === 0) return;
      w = video.videoWidth;
      h = video.videoHeight;
      // Without requestVideoFrameCallback there is no new-frame signal: upload every tick.
      if (this.videoFrameHandle !== null && !this.frameDirty && this.hasFrame) return;
    } else {
      const canvas = src as HTMLCanvasElement;
      if (canvas.width === 0 || canvas.height === 0) return;
      // A renderer canvas signals each drawn frame (CANVAS_FRAME_DRAWN_EVENT); reading it from rAF
      // instead could catch an already-composited, cleared WebGL buffer and flash black. A canvas that
      // never signals (e.g. a 2D canvas drawn by the page) is read every tick.
      if (this.canvasSignalled && !this.frameDirty) return;
      w = canvas.width;
      h = canvas.height;
    }
    const gl = this.gl;
    try {
      gl.bindTexture(gl.TEXTURE_2D, this.texture);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
      this.sourceWidth = w;
      this.sourceHeight = h;
      this.hasFrame = true;
      this.frameDirty = false;
    } catch (error) {
      if (!this.uploadErrorReported) {
        this.uploadErrorReported = true;
        console.warn('FisheyeDewarpView: cannot read the video frame (cross-origin source?)', error);
      }
    }
  }

  // ------------------------------------------------------------ drawing

  private resize(): void {
    const dpr = typeof window !== 'undefined' && window.devicePixelRatio ? window.devicePixelRatio : 1;
    const w = Math.max(1, Math.round(this.canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.computeRects();
    this.draw();
  }

  /** Device-pixel rectangles (top-left origin) for the current layout. */
  private computeRects(): void {
    const W = this.canvas.width;
    const H = this.canvas.height;
    this.rects = this.layout.viewports.map((v) => {
      if (this._mode === '4r' && v.kind === 'original') {
        const side = Math.round(Math.min(W, H) / 3);
        return { x: Math.round((W - side) / 2), y: Math.round((H - side) / 2), w: side, h: side };
      }
      const x0 = Math.round(v.x * W);
      const y0 = Math.round(v.y * H);
      return { x: x0, y: y0, w: Math.round((v.x + v.w) * W) - x0, h: Math.round((v.y + v.h) * H) - y0 };
    });
  }

  private draw(): void {
    if (this.destroyed || this.rects.length !== this.layout.viewports.length) return;
    const gl = this.gl;
    const W = this.canvas.width;
    const H = this.canvas.height;
    gl.disable(gl.SCISSOR_TEST);
    gl.viewport(0, 0, W, H);
    gl.clearColor(BACKGROUND[0], BACKGROUND[1], BACKGROUND[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!this.hasFrame) return;

    gl.useProgram(this.program);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);
    const o = this.options;
    const halfFov = (o.fov / 2) * DEG;
    const c = circleInTexture(o.circle, this.sourceWidth, this.sourceHeight);
    gl.uniform4f(this.loc.uCircle, c.cx, c.cy, c.rx, c.ry);
    gl.uniform4f(this.loc.uLens, PROJECTION_ID[o.projection], halfFov, projectionForward(o.projection, halfFov), MOUNT_ID[o.mount]);
    gl.uniform3f(this.loc.uBg, BACKGROUND[0], BACKGROUND[1], BACKGROUND[2]);
    gl.uniform3f(this.loc.uSel, SELECTED[0], SELECTED[1], SELECTED[2]);

    const multi = this.layout.viewports.length > 1;
    const gap = multi ? Math.max(1, Math.round((window.devicePixelRatio || 1) * 1)) : 0;
    const border = Math.max(2, Math.round((window.devicePixelRatio || 1) * 2));

    this.layout.viewports.forEach((spec, i) => {
      let r = this.rects[i];
      r = { x: r.x + gap, y: r.y + gap, w: r.w - 2 * gap, h: r.h - 2 * gap };
      if (r.w <= 0 || r.h <= 0) return;
      const isSelected = this.layout.selectable && spec.kind === 'perspective' && spec.view === this.selected;
      if (isSelected || (this._mode === '4r' && spec.kind === 'original')) {
        // Selected view frame (and the 4R inset's frame, which separates it from the views under it).
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(r.x, H - r.y - r.h, r.w, r.h);
        const fc = isSelected ? SELECTED : BACKGROUND;
        gl.clearColor(fc[0], fc[1], fc[2], 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.disable(gl.SCISSOR_TEST);
        r = { x: r.x + border, y: r.y + border, w: r.w - 2 * border, h: r.h - 2 * border };
        if (r.w <= 0 || r.h <= 0) return;
      }
      this.drawViewport(spec, r, H);
    });
  }

  private drawViewport(spec: ViewportSpec, r: PixelRect, H: number): void {
    const gl = this.gl;
    const glY = H - r.y - r.h;
    gl.viewport(r.x, glY, r.w, r.h);
    gl.uniform4f(this.loc.uVp, r.x, glY, r.w, r.h);
    gl.uniform1f(this.loc.uHi, 0);
    const kind = { original: 0, perspective: 1, panorama: 2, hemisphere: 3 }[spec.kind];
    gl.uniform1f(this.loc.uKind, kind);

    if (spec.kind === 'perspective') {
      const view = this.views[spec.view ?? 0];
      const b = viewBasis(this.options.mount, view.pan, view.tilt);
      const tan = perspectiveTan(view.fov, r.w / r.h);
      gl.uniform3fv(this.loc.uRight, b.right);
      gl.uniform3fv(this.loc.uDown, b.down);
      gl.uniform3fv(this.loc.uFwd, b.forward);
      gl.uniform2f(this.loc.uTan, tan[0], tan[1]);
    } else if (spec.kind === 'panorama') {
      const range = panoramaRange(this.options.mount, this.options.fov, this.panoramaOffset, spec.part);
      gl.uniform4f(this.loc.uPano, range.panStart * DEG, range.panSpan * DEG, range.tiltTop * DEG, range.tiltBottom * DEG);
    } else if (spec.kind === 'hemisphere') {
      const cam = orbitCamera(this.orbit);
      const tan = perspectiveTan(ORBIT_HFOV, r.w / r.h);
      gl.uniform3fv(this.loc.uEye, cam.eye);
      gl.uniform3fv(this.loc.uRight, cam.basis.right);
      gl.uniform3fv(this.loc.uDown, cam.basis.down);
      gl.uniform3fv(this.loc.uFwd, cam.basis.forward);
      gl.uniform2f(this.loc.uTan, tan[0], tan[1]);
    } else if (this.layout.selectable && this.views.length > 0) {
      // Outline of the selected view on the original circle.
      const view = this.views[this.selected];
      const selRect = this.rectOfView(this.selected);
      const b = viewBasis(this.options.mount, view.pan, view.tilt);
      const tan = perspectiveTan(view.fov, selRect !== null && selRect.h > 0 ? selRect.w / selRect.h : 1);
      gl.uniform1f(this.loc.uHi, 1);
      gl.uniform3fv(this.loc.uHiRight, b.right);
      gl.uniform3fv(this.loc.uHiDown, b.down);
      gl.uniform3fv(this.loc.uHiFwd, b.forward);
      gl.uniform2f(this.loc.uHiTan, tan[0], tan[1]);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  private rectOfView(view: number): PixelRect | null {
    const i = this.layout.viewports.findIndex((v) => v.kind === 'perspective' && v.view === view);
    return i < 0 ? null : this.rects[i];
  }

  // ------------------------------------------------------------ interaction

  private eventToPixel(e: MouseEvent): { x: number; y: number } {
    const box = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - box.left) / (box.width || 1)) * this.canvas.width,
      y: ((e.clientY - box.top) / (box.height || 1)) * this.canvas.height
    };
  }

  /** Topmost viewport under a device-pixel point. */
  private hit(x: number, y: number): number {
    for (let i = this.rects.length - 1; i >= 0; i--) {
      const r = this.rects[i];
      if (x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h) return i;
    }
    return -1;
  }

  /** Aims the selected view at the point clicked on the original circle. */
  private aimAt(rect: PixelRect, x: number, y: number): void {
    if (!this.layout.selectable || this.views.length === 0 || this.sourceWidth === 0) return;
    const s = Math.min(rect.w, rect.h);
    const px = (x - rect.x - rect.w / 2) / (s / 2);
    const py = (y - rect.y - rect.h / 2) / (s / 2);
    const c = circleInTexture(this.options.circle, this.sourceWidth, this.sourceHeight);
    const d = texCoordToDirection(c.cx + px * c.rx, c.cy + py * c.ry, this.options, this.sourceWidth, this.sourceHeight);
    if (d === null) return;
    const { pan, tilt } = directionToPanTilt(this.options.mount, d);
    this.views[this.selected] = clampView({ ...this.views[this.selected], pan, tilt }, this.options.mount, this.options.fov);
  }

  private handlePointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    const { x, y } = this.eventToPixel(e);
    const i = this.hit(x, y);
    if (i < 0) return;
    const spec = this.layout.viewports[i];
    const rect = this.rects[i];
    if (spec.kind === 'perspective') {
      if (this.layout.selectable) this.selected = spec.view ?? 0;
      this.drag = { kind: 'perspective', view: spec.view ?? 0, lastX: x, lastY: y, rect };
    } else if (spec.kind === 'panorama') {
      if (this.options.mount === 'wall') return;
      const range = panoramaRange(this.options.mount, this.options.fov, 0, spec.part);
      this.drag = { kind: 'panorama', lastX: x, rect, span: range.panSpan };
    } else if (spec.kind === 'hemisphere') {
      this.drag = { kind: 'hemisphere', lastX: x, lastY: y };
    } else {
      if (!this.layout.selectable) return;
      this.aimAt(rect, x, y);
      this.drag = { kind: 'original', rect };
    }
    this.canvas.style.cursor = 'grabbing';
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      // synthetic events in tests have no active pointer; capture is optional.
    }
    e.preventDefault();
    this.draw();
  }

  private handlePointerMove(e: PointerEvent): void {
    const drag = this.drag;
    if (drag === null) return;
    const { x, y } = this.eventToPixel(e);
    if (drag.kind === 'perspective') {
      const view = this.views[drag.view];
      const degPerPx = view.fov / Math.max(1, drag.rect.w);
      // "Grab" feel: the picture follows the pointer. A ground mount's up/right are flipped.
      const sign = this.options.mount === 'ground' ? -1 : 1;
      this.views[drag.view] = clampView(
        { ...view, pan: view.pan - sign * (x - drag.lastX) * degPerPx, tilt: view.tilt + sign * (y - drag.lastY) * degPerPx },
        this.options.mount,
        this.options.fov
      );
      drag.lastX = x;
      drag.lastY = y;
    } else if (drag.kind === 'panorama') {
      this.panoramaOffset = (this.panoramaOffset - ((x - drag.lastX) / Math.max(1, drag.rect.w)) * drag.span) % 360;
      drag.lastX = x;
    } else if (drag.kind === 'hemisphere') {
      this.orbit = clampOrbit({ ...this.orbit, azimuth: this.orbit.azimuth - (x - drag.lastX) * 0.4, elevation: this.orbit.elevation + (y - drag.lastY) * 0.3 });
      drag.lastX = x;
      drag.lastY = y;
    } else {
      this.aimAt(drag.rect, x, y);
    }
    this.draw();
  }

  private handlePointerUp(e: PointerEvent): void {
    if (this.drag === null) return;
    this.drag = null;
    this.canvas.style.cursor = 'grab';
    try {
      this.canvas.releasePointerCapture(e.pointerId);
    } catch {
      // not captured
    }
  }

  private handleWheel(e: WheelEvent): void {
    // Keep the player's own wheel digital zoom (scrolled()) out of the dewarped picture.
    e.preventDefault();
    e.stopPropagation();
    const { x, y } = this.eventToPixel(e);
    const i = this.hit(x, y);
    if (i < 0) return;
    const spec = this.layout.viewports[i];
    const factor = Math.exp(e.deltaY * 0.001);
    if (spec.kind === 'perspective') {
      const view = this.views[spec.view ?? 0];
      this.views[spec.view ?? 0] = clampView({ ...view, fov: view.fov * factor }, this.options.mount, this.options.fov);
    } else if (spec.kind === 'hemisphere') {
      this.orbit = clampOrbit({ ...this.orbit, distance: this.orbit.distance * factor });
    }
    this.draw();
  }

  private handleDoubleClick(e: MouseEvent): void {
    // The player toggles fullscreen on double-click; here it resets the layout's views instead.
    e.preventDefault();
    e.stopPropagation();
    this.setMode(this._mode);
  }
}
