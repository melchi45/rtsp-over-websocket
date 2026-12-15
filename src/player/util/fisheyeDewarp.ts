/**
 * Fisheye dewarp view math -- DOM/WebGL-free, so it can be unit-tested and
 * mirrored 1:1 by `FisheyeDewarpView`'s fragment shader.
 *
 * Coordinate frame (the physical fisheye camera's own): +x = image right,
 * +y = image down, +z = the optical axis. That is a right-handed frame, and
 * every virtual camera below is built as a right-handed (right, down,
 * forward) basis too, so a dewarped view is always a pure rotation of the
 * real lens -- never a mirror image of it.
 *
 * A direction d maps to the fisheye picture as
 *   theta = angle(d, +z),  phi = atan2(d.y, d.x),
 *   r     = g(theta) / g(fov / 2)            (0 at the center, 1 at the rim)
 *   uv    = circle.center + r * (cos phi * rx, sin phi * ry)
 * where g() is the lens projection (`projectionForward()`, fishEyeMesh.ts).
 */
import { DEFAULT_FISHEYE_FOV, DEFAULT_FISHEYE_PROJECTION, FISHEYE_PROJECTIONS, projectionForward, type FisheyeProjection } from './fishEyeMesh';

export type Vec3 = [number, number, number];

/** How the camera is installed; decides which way is "up" in a dewarped view. */
export type FisheyeMount = 'ceiling' | 'wall' | 'ground';
export const FISHEYE_MOUNTS: readonly FisheyeMount[] = ['ceiling', 'wall', 'ground'];

export type FisheyeDewarpMode = 'off' | 'single' | 'panorama' | 'double-panorama' | 'quad' | 'rotate' | 'hemisphere' | '1o3r' | '1o8r' | '4r';

/** Menu order and labels for the player's "Dewarp" context-menu group. */
export const FISHEYE_DEWARP_MODES: readonly { mode: FisheyeDewarpMode; label: string }[] = [
  { mode: 'off', label: 'Original' },
  { mode: 'single', label: 'Dewarp' },
  { mode: 'panorama', label: 'Panorama' },
  { mode: 'double-panorama', label: 'Double Panorama' },
  { mode: 'quad', label: 'Quad' },
  { mode: 'rotate', label: 'Rotate' },
  { mode: 'hemisphere', label: 'Hemisphere' },
  { mode: '1o3r', label: '1O + 3R' },
  { mode: '1o8r', label: '1O + 8R' },
  { mode: '4r', label: '4R' }
];

/** Where the image circle sits in the frame. cx/cy are fractions of the frame's
 *  width/height; r is the radius relative to an inscribed circle (min(w,h)/2). */
export interface FisheyeImageCircle {
  cx: number;
  cy: number;
  r: number;
}

/** What the host page tells the player about the lens (see `RTSPOverWebSocket.fisheye`). */
export interface FisheyeOptions {
  /** Full field of view in degrees (0, 360). Default 170 -- the legacy assumption. */
  fov?: number;
  projection?: FisheyeProjection;
  mount?: FisheyeMount;
  circle?: Partial<FisheyeImageCircle>;
}

export interface ResolvedFisheyeOptions {
  fov: number;
  projection: FisheyeProjection;
  mount: FisheyeMount;
  circle: FisheyeImageCircle;
}

/** Validates and fills defaults. Throws RangeError on a bad value so a typo
 *  surfaces at the assignment, not as a silently wrong picture. */
export function resolveFisheyeOptions(options: FisheyeOptions): ResolvedFisheyeOptions {
  const fov = options.fov ?? DEFAULT_FISHEYE_FOV;
  const projection = options.projection ?? DEFAULT_FISHEYE_PROJECTION;
  const mount = options.mount ?? 'ceiling';
  const circle: FisheyeImageCircle = { cx: 0.5, cy: 0.5, r: 1, ...(options.circle ?? {}) };
  if (!Number.isFinite(fov) || fov <= 0 || fov >= 360) throw new RangeError(`fisheye fov must be in (0, 360) degrees, got ${fov}`);
  if (!FISHEYE_PROJECTIONS.includes(projection)) throw new RangeError(`unknown fisheye projection: ${String(projection)}`);
  if (projection === 'orthographic' && fov > 180) throw new RangeError('an orthographic fisheye cannot exceed 180 degrees');
  if (projection === 'stereographic' && fov >= 360) throw new RangeError('a stereographic fisheye must stay below 360 degrees');
  if (!FISHEYE_MOUNTS.includes(mount)) throw new RangeError(`unknown fisheye mount: ${String(mount)}`);
  for (const key of ['cx', 'cy', 'r'] as const) {
    if (!Number.isFinite(circle[key]) || circle[key] <= 0 || circle[key] > 2) throw new RangeError(`fisheye circle.${key} out of range: ${circle[key]}`);
  }
  return { fov, projection, mount, circle };
}

export const PROJECTION_ID: Record<FisheyeProjection, number> = { equidistant: 0, stereographic: 1, equisolid: 2, orthographic: 3 };
export const MOUNT_ID: Record<FisheyeMount, number> = { ceiling: 0, wall: 1, ground: 2 };

const DEG = Math.PI / 180;

// ---------------------------------------------------------------- vectors

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function normalize(a: Vec3): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
}
function scale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
function add(...vs: Vec3[]): Vec3 {
  return vs.reduce<Vec3>((acc, v) => [acc[0] + v[0], acc[1] + v[1], acc[2] + v[2]], [0, 0, 0]);
}

// ---------------------------------------------------------------- lens

/** Texture-space ellipse of the image circle for a given frame size. */
export function circleInTexture(circle: FisheyeImageCircle, width: number, height: number): { cx: number; cy: number; rx: number; ry: number } {
  const inscribed = Math.min(width, height) / 2;
  return { cx: circle.cx, cy: circle.cy, rx: (circle.r * inscribed) / width, ry: (circle.r * inscribed) / height };
}

/** Direction -> texture coordinate, or null when it falls outside the lens's field of view. */
export function directionToTexCoord(d: Vec3, lens: ResolvedFisheyeOptions, width: number, height: number): [number, number] | null {
  const n = normalize(d);
  const halfFov = (lens.fov / 2) * DEG;
  const theta = Math.acos(Math.max(-1, Math.min(1, n[2])));
  if (theta > halfFov) return null;
  const r = projectionForward(lens.projection, theta) / projectionForward(lens.projection, halfFov);
  const len = Math.hypot(n[0], n[1]);
  const c = circleInTexture(lens.circle, width, height);
  if (len < 1e-9) return [c.cx, c.cy];
  return [c.cx + (r * c.rx * n[0]) / len, c.cy + (r * c.ry * n[1]) / len];
}

function projectionInverse(projection: FisheyeProjection, value: number): number {
  switch (projection) {
    case 'stereographic':
      return 2 * Math.atan(value);
    case 'equisolid':
      return 2 * Math.asin(Math.min(1, value));
    case 'orthographic':
      return Math.asin(Math.min(1, value));
    default:
      return value;
  }
}

/** Texture coordinate -> direction, or null outside the image circle (used to aim a view by clicking the original picture). */
export function texCoordToDirection(u: number, v: number, lens: ResolvedFisheyeOptions, width: number, height: number): Vec3 | null {
  const c = circleInTexture(lens.circle, width, height);
  const px = (u - c.cx) / c.rx;
  const py = (v - c.cy) / c.ry;
  const r = Math.hypot(px, py);
  if (r > 1) return null;
  const halfFov = (lens.fov / 2) * DEG;
  const theta = projectionInverse(lens.projection, r * projectionForward(lens.projection, halfFov));
  if (r < 1e-9) return [0, 0, 1];
  const s = Math.sin(theta);
  return [(s * px) / r, (s * py) / r, Math.cos(theta)];
}

// ---------------------------------------------------------------- virtual cameras

export interface ViewBasis {
  right: Vec3;
  down: Vec3;
  forward: Vec3;
}

/**
 * Forward direction for pan/tilt (degrees).
 *  - ceiling/ground: tilt = angle from the optical axis (0 = straight at the
 *    floor/sky, 90 = the horizon); pan = azimuth around the axis.
 *  - wall: pan = yaw left/right of the axis, tilt = elevation (+ = up).
 */
export function viewForward(mount: FisheyeMount, pan: number, tilt: number): Vec3 {
  const p = pan * DEG;
  const t = tilt * DEG;
  if (mount === 'wall') return [Math.sin(p) * Math.cos(t), -Math.sin(t), Math.cos(p) * Math.cos(t)];
  return [Math.sin(t) * Math.cos(p), Math.sin(t) * Math.sin(p), Math.cos(t)];
}

/** Right-handed (right, down, forward) basis whose "up" is the world's up for that mount. */
export function viewBasis(mount: FisheyeMount, pan: number, tilt: number): ViewBasis {
  const p = pan * DEG;
  const t = tilt * DEG;
  const forward = viewForward(mount, pan, tilt);
  let up: Vec3;
  if (mount === 'wall') {
    // d(forward)/d(tilt): tilting up raises the view, so this is screen-up.
    up = [-Math.sin(p) * Math.sin(t), -Math.cos(t), -Math.cos(p) * Math.sin(t)];
  } else {
    // d(forward)/d(tilt) points away from the axis toward the horizon, i.e. toward
    // the ceiling side for a ceiling mount; a ground mount looks the other way.
    const d: Vec3 = [Math.cos(t) * Math.cos(p), Math.cos(t) * Math.sin(p), -Math.sin(t)];
    up = mount === 'ceiling' ? d : scale(d, -1);
  }
  const down = scale(up, -1);
  const right = cross(down, forward);
  return { right, down, forward };
}

/** Pan/tilt (degrees) that would point a view at direction d -- inverse of viewForward(). */
export function directionToPanTilt(mount: FisheyeMount, d: Vec3): { pan: number; tilt: number } {
  const n = normalize(d);
  if (mount === 'wall') {
    return { pan: Math.atan2(n[0], n[2]) / DEG, tilt: Math.asin(Math.max(-1, Math.min(1, -n[1]))) / DEG };
  }
  return { pan: Math.atan2(n[1], n[0]) / DEG, tilt: Math.acos(Math.max(-1, Math.min(1, n[2]))) / DEG };
}

/** Horizontal FOV -> (tanX, tanY) half-extents for a viewport aspect (w/h). */
export function perspectiveTan(hfov: number, aspect: number): [number, number] {
  const tx = Math.tan((hfov / 2) * DEG);
  return [tx, tx / aspect];
}

/** Ray through screen point (sx, sy) in [-1, 1], sy pointing down. */
export function perspectiveRay(basis: ViewBasis, tan: [number, number], sx: number, sy: number): Vec3 {
  return normalize(add(basis.forward, scale(basis.right, sx * tan[0]), scale(basis.down, sy * tan[1])));
}

/** Screen point of a direction in a view, or null if it is behind the camera. */
export function projectToView(basis: ViewBasis, tan: [number, number], d: Vec3): [number, number] | null {
  const z = dot(d, basis.forward);
  if (z <= 1e-6) return null;
  return [dot(d, basis.right) / z / tan[0], dot(d, basis.down) / z / tan[1]];
}

export interface PerspectiveView {
  pan: number;
  tilt: number;
  /** Horizontal field of view, degrees. */
  fov: number;
}

export const VIEW_FOV_MIN = 20;
export const VIEW_FOV_MAX = 120;

/** Keeps a view's center inside the lens's field of view. */
export function clampView(view: PerspectiveView, mount: FisheyeMount, lensFov: number): PerspectiveView {
  const half = lensFov / 2;
  const fov = Math.max(VIEW_FOV_MIN, Math.min(VIEW_FOV_MAX, view.fov));
  if (mount === 'wall') {
    const lim = Math.max(0, Math.min(89, half - 5));
    return { pan: Math.max(-lim, Math.min(lim, view.pan)), tilt: Math.max(-lim, Math.min(lim, view.tilt)), fov };
  }
  const pan = ((((view.pan + 180) % 360) + 360) % 360) - 180;
  return { pan, tilt: Math.max(0, Math.min(half - 5, view.tilt)), fov };
}

// ---------------------------------------------------------------- panoramas

export interface PanoramaRange {
  /** Pan (degrees) at the left edge, and how far the strip spans to the right (negative = reversed). */
  panStart: number;
  panSpan: number;
  /** Tilt (degrees, viewForward()'s meaning) at the top and bottom edges. */
  tiltTop: number;
  tiltBottom: number;
}

/**
 * The 360/180-degree strip for one panorama viewport.
 * `part` = which half of a double panorama (0 or 1); undefined = the whole strip.
 */
export function panoramaRange(mount: FisheyeMount, lensFov: number, offset: number, part?: 0 | 1): PanoramaRange {
  const half = lensFov / 2;
  if (mount === 'wall') {
    const yaw = Math.min(half, 90);
    const elev = Math.min(half, 60);
    const start = part === undefined ? -yaw : part === 0 ? -yaw : 0;
    const span = part === undefined ? 2 * yaw : yaw;
    return { panStart: start + offset, panSpan: span, tiltTop: elev, tiltBottom: -elev };
  }
  const span = part === undefined ? 360 : 180;
  const start = offset + (part === 1 ? 180 : 0);
  // Horizon side (largest tilt) is "up" for a ceiling mount and "down" for a ground mount;
  // the pan direction flips with it so the strip is never mirrored.
  const horizon = Math.min(half, 95);
  const center = 20;
  return mount === 'ceiling'
    ? { panStart: start, panSpan: span, tiltTop: horizon, tiltBottom: center }
    : { panStart: start, panSpan: -span, tiltTop: center, tiltBottom: horizon };
}

/** Direction for panorama-local (u, v) in [0, 1] (v down). */
export function panoramaRay(mount: FisheyeMount, range: PanoramaRange, u: number, v: number): Vec3 {
  return viewForward(mount, range.panStart + u * range.panSpan, range.tiltTop + (range.tiltBottom - range.tiltTop) * v);
}

// ---------------------------------------------------------------- hemisphere

export interface OrbitView {
  /** Azimuth / elevation of the eye around the bowl, degrees. */
  azimuth: number;
  elevation: number;
  /** Eye distance from the sphere center, in sphere radii. */
  distance: number;
}

export const DEFAULT_ORBIT: OrbitView = { azimuth: 90, elevation: 35, distance: 3.2 };
export const ORBIT_HFOV = 50;

/** Eye position and right-handed basis for the hemisphere ("bowl") view. The bowl
 *  is the lens's own field of view drawn on a unit sphere, opening up the screen. */
export function orbitCamera(orbit: OrbitView): { eye: Vec3; basis: ViewBasis } {
  const a = orbit.azimuth * DEG;
  const e = orbit.elevation * DEG;
  const eye: Vec3 = scale([Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), -Math.sin(e)], orbit.distance);
  const target: Vec3 = [0, 0, 0.35];
  const forward = normalize(add(target, scale(eye, -1)));
  const worldUp: Vec3 = [0, 0, -1];
  const up = normalize(add(worldUp, scale(forward, -dot(worldUp, forward))));
  const down = scale(up, -1);
  return { eye, basis: { right: cross(down, forward), down, forward } };
}

export function clampOrbit(orbit: OrbitView): OrbitView {
  return {
    azimuth: ((orbit.azimuth % 360) + 360) % 360,
    elevation: Math.max(-10, Math.min(89, orbit.elevation)),
    distance: Math.max(1.6, Math.min(6, orbit.distance))
  };
}

/** Sphere point hit by a bowl-view ray (the sample direction), plus whether it is the outer face. */
export function hemisphereHit(eye: Vec3, d: Vec3, lensFov: number): { point: Vec3; outer: boolean } | null {
  const b = dot(eye, d);
  const c = dot(eye, eye) - 1;
  const disc = b * b - c;
  if (disc < 0) return null;
  const s = Math.sqrt(disc);
  const cosHalf = Math.cos((lensFov / 2) * DEG);
  for (const [t, outer] of [
    [-b - s, true],
    [-b + s, false]
  ] as [number, boolean][]) {
    if (t <= 0) continue;
    const p = add(eye, scale(d, t));
    if (p[2] >= cosHalf) return { point: p, outer };
  }
  return null;
}

// ---------------------------------------------------------------- layouts

export type ViewportKind = 'original' | 'perspective' | 'panorama' | 'hemisphere';

export interface ViewportSpec {
  kind: ViewportKind;
  /** Fractions of the drawing area, origin top-left. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** perspective: index into the view list. */
  view?: number;
  /** panorama: which half of a double panorama. */
  part?: 0 | 1;
}

export interface DewarpLayout {
  viewports: ViewportSpec[];
  views: PerspectiveView[];
  /** True when one perspective view is "selected" (outlined, and drawn on the original). */
  selectable: boolean;
}

function grid(cols: number, rows: number, cells: (Omit<ViewportSpec, 'x' | 'y' | 'w' | 'h'> & { col: number; row: number })[]): ViewportSpec[] {
  return cells.map(({ col, row, ...rest }) => ({ ...rest, x: col / cols, y: row / rows, w: 1 / cols, h: 1 / rows }));
}

/** Default views spread evenly around the axis (ceiling/ground) or across the frame (wall). */
function ring(count: number, mount: FisheyeMount, lensFov: number, start = 0): PerspectiveView[] {
  if (mount === 'wall') {
    const lim = Math.min(lensFov / 2 - 20, 70);
    return Array.from({ length: count }, (_, i) => ({ pan: count === 1 ? 0 : -lim + (2 * lim * i) / (count - 1), tilt: 0, fov: 70 }));
  }
  return Array.from({ length: count }, (_, i) => ({ pan: start + (360 * i) / count, tilt: Math.min(55, lensFov / 2 - 10), fov: 80 }));
}

export function dewarpLayout(mode: FisheyeDewarpMode, mount: FisheyeMount, lensFov: number): DewarpLayout {
  switch (mode) {
    case 'single':
    case 'rotate':
      return { viewports: [{ kind: 'perspective', x: 0, y: 0, w: 1, h: 1, view: 0 }], views: ring(1, mount, lensFov), selectable: false };
    case 'panorama':
      return { viewports: [{ kind: 'panorama', x: 0, y: 0, w: 1, h: 1 }], views: [], selectable: false };
    case 'double-panorama':
      return {
        viewports: [
          { kind: 'panorama', x: 0, y: 0, w: 1, h: 0.5, part: 0 },
          { kind: 'panorama', x: 0, y: 0.5, w: 1, h: 0.5, part: 1 }
        ],
        views: [],
        selectable: false
      };
    case 'quad':
      return {
        viewports: grid(2, 2, [0, 1, 2, 3].map((i) => ({ kind: 'perspective' as const, view: i, col: i % 2, row: Math.floor(i / 2) }))),
        views: ring(4, mount, lensFov),
        selectable: true
      };
    case 'hemisphere':
      return { viewports: [{ kind: 'hemisphere', x: 0, y: 0, w: 1, h: 1 }], views: [], selectable: false };
    case '1o3r':
      return {
        viewports: grid(2, 2, [
          { kind: 'original', col: 0, row: 0 },
          { kind: 'perspective', view: 0, col: 1, row: 0 },
          { kind: 'perspective', view: 1, col: 0, row: 1 },
          { kind: 'perspective', view: 2, col: 1, row: 1 }
        ]),
        views: ring(3, mount, lensFov),
        selectable: true
      };
    case '1o8r': {
      const cells: (Omit<ViewportSpec, 'x' | 'y' | 'w' | 'h'> & { col: number; row: number })[] = [{ kind: 'original', col: 1, row: 1 }];
      // Clockwise from the top-left, matching each view's pan order around the original.
      const around: [number, number][] = [
        [0, 0],
        [1, 0],
        [2, 0],
        [2, 1],
        [2, 2],
        [1, 2],
        [0, 2],
        [0, 1]
      ];
      around.forEach(([col, row], i) => cells.push({ kind: 'perspective', view: i, col, row }));
      return { viewports: grid(3, 3, cells), views: ring(8, mount, lensFov, -135), selectable: true };
    }
    case '4r': {
      const quad = grid(2, 2, [0, 1, 2, 3].map((i) => ({ kind: 'perspective' as const, view: i, col: i % 2, row: Math.floor(i / 2) })));
      // The original sits on top, centered, sized in drawFrame() to stay square.
      return { viewports: [...quad, { kind: 'original', x: 1 / 3, y: 1 / 3, w: 1 / 3, h: 1 / 3 }], views: ring(4, mount, lensFov, -135), selectable: true };
    }
    default:
      return { viewports: [{ kind: 'original', x: 0, y: 0, w: 1, h: 1 }], views: [], selectable: false };
  }
}

/** Topmost viewport index under a point (fractions of the drawing area), or -1. */
export function hitViewport(viewports: readonly ViewportSpec[], fx: number, fy: number): number {
  for (let i = viewports.length - 1; i >= 0; i--) {
    const v = viewports[i];
    if (fx >= v.x && fx < v.x + v.w && fy >= v.y && fy < v.y + v.h) return i;
  }
  return -1;
}
