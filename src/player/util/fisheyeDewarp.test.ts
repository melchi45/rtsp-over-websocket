import { describe, expect, it } from 'vitest';
import {
  FISHEYE_DEWARP_MODES,
  FISHEYE_MOUNTS,
  type Vec3,
  clampView,
  cross,
  dewarpLayout,
  directionToPanTilt,
  directionToTexCoord,
  dot,
  hemisphereHit,
  hitViewport,
  normalize,
  orbitCamera,
  DEFAULT_ORBIT,
  panoramaRange,
  panoramaRay,
  perspectiveRay,
  perspectiveTan,
  projectToView,
  resolveFisheyeOptions,
  texCoordToDirection,
  viewBasis,
  viewForward
} from './fisheyeDewarp';
import { FISHEYE_PROJECTIONS } from './fishEyeMesh';

const close = (a: number, b: number, eps = 1e-9): void => expect(Math.abs(a - b)).toBeLessThan(eps);
const closeVec = (a: Vec3, b: Vec3, eps = 1e-9): void => a.forEach((v, i) => close(v, b[i], eps));

describe('resolveFisheyeOptions', () => {
  it('fills the legacy defaults', () => {
    expect(resolveFisheyeOptions({})).toEqual({ fov: 170, projection: 'equidistant', mount: 'ceiling', circle: { cx: 0.5, cy: 0.5, r: 1 } });
  });
  it('rejects bad values instead of drawing a silently wrong picture', () => {
    expect(() => resolveFisheyeOptions({ fov: 0 })).toThrow(RangeError);
    expect(() => resolveFisheyeOptions({ fov: 200, projection: 'orthographic' })).toThrow(RangeError);
    expect(() => resolveFisheyeOptions({ projection: 'fishy' as never })).toThrow(RangeError);
    expect(() => resolveFisheyeOptions({ mount: 'roof' as never })).toThrow(RangeError);
    expect(() => resolveFisheyeOptions({ circle: { r: 0 } })).toThrow(RangeError);
  });
});

describe('lens mapping', () => {
  for (const projection of FISHEYE_PROJECTIONS) {
    const fov = projection === 'orthographic' ? 180 : 185;
    const lens = resolveFisheyeOptions({ fov, projection });
    it(`${projection}: center, rim and round trip (square and wide frames)`, () => {
      for (const [w, h] of [
        [2560, 2560],
        [1920, 1080]
      ]) {
        expect(directionToTexCoord([0, 0, 1], lens, w, h)).toEqual([0.5, 0.5]);
        // The rim of the field of view lands on the image circle (inscribed in the short side).
        const half = (fov / 2) * (Math.PI / 180);
        const rim = directionToTexCoord([Math.sin(half), 0, Math.cos(half)], lens, w, h)!;
        close(rim[0], 0.5 + h / 2 / w, 1e-6);
        close(rim[1], 0.5);
        // Outside the field of view there is nothing to sample.
        const beyond = half + 0.05;
        if (beyond < Math.PI) expect(directionToTexCoord([Math.sin(beyond), 0, Math.cos(beyond)], lens, w, h)).toBeNull();
        for (const d of [
          [0.3, -0.2, 0.9],
          [-0.7, 0.4, 0.2],
          [0.1, 0.99, 0.05]
        ] as Vec3[]) {
          const uv = directionToTexCoord(d, lens, w, h)!;
          const back = texCoordToDirection(uv[0], uv[1], lens, w, h)!;
          closeVec(back, normalize(d), 1e-6);
        }
      }
    });
  }
  it('image +x/+y follow direction +x/+y (no mirror between the lens and the picture)', () => {
    const lens = resolveFisheyeOptions({ fov: 185, projection: 'stereographic' });
    const right = directionToTexCoord([0.5, 0, 0.8], lens, 100, 100)!;
    const down = directionToTexCoord([0, 0.5, 0.8], lens, 100, 100)!;
    expect(right[0]).toBeGreaterThan(0.5);
    expect(down[1]).toBeGreaterThan(0.5);
  });
});

describe('virtual cameras', () => {
  const cases: [number, number][] = [
    [0, 0],
    [30, 45],
    [-120, 80],
    [200, 92],
    [45, -30]
  ];
  for (const mount of FISHEYE_MOUNTS) {
    it(`${mount}: every view is a proper rotation of the lens (orthonormal, right-handed => never mirrored)`, () => {
      for (const [pan, tilt] of cases) {
        if (mount !== 'wall' && tilt < 0) continue;
        const b = viewBasis(mount, pan, tilt);
        for (const v of [b.right, b.down, b.forward]) close(dot(v, v), 1, 1e-9);
        close(dot(b.right, b.down), 0, 1e-9);
        close(dot(b.right, b.forward), 0, 1e-9);
        close(dot(b.down, b.forward), 0, 1e-9);
        closeVec(cross(b.right, b.down), b.forward, 1e-9);
        closeVec(b.forward, viewForward(mount, pan, tilt));
      }
    });
    it(`${mount}: pan/tilt <-> direction round trip`, () => {
      for (const [pan, tilt] of cases) {
        if (mount !== 'wall' && (tilt <= 0 || tilt >= 180)) continue;
        if (mount === 'wall' && Math.abs(pan) > 90) continue;
        const pt = directionToPanTilt(mount, viewForward(mount, pan, tilt));
        closeVec(viewForward(mount, pt.pan, pt.tilt), viewForward(mount, pan, tilt), 1e-9);
      }
    });
  }
  it('ceiling: screen-up points toward the ceiling side (-z) at the horizon', () => {
    const b = viewBasis('ceiling', 0, 90);
    closeVec(b.down, [0, 0, 1]);
    const g = viewBasis('ground', 0, 90);
    closeVec(g.down, [0, 0, -1]);
  });
  it('perspective ray and projection are inverses', () => {
    const b = viewBasis('ceiling', 40, 60);
    const tan = perspectiveTan(80, 16 / 9);
    closeVec(perspectiveRay(b, tan, 0, 0), b.forward);
    const p = projectToView(b, tan, perspectiveRay(b, tan, 0.4, -0.7))!;
    close(p[0], 0.4, 1e-9);
    close(p[1], -0.7, 1e-9);
    expect(projectToView(b, tan, [-b.forward[0], -b.forward[1], -b.forward[2]])).toBeNull();
  });
  it('clampView keeps views inside the lens and the zoom range', () => {
    expect(clampView({ pan: 190, tilt: 120, fov: 5 }, 'ceiling', 185)).toEqual({ pan: -170, tilt: 87.5, fov: 20 });
    expect(clampView({ pan: 120, tilt: -100, fov: 500 }, 'wall', 185)).toEqual({ pan: 87.5, tilt: -87.5, fov: 120 });
  });
});

describe('panoramas', () => {
  it('ceiling: full 360 strip, horizon at the top, and moving right on screen turns right (not mirrored)', () => {
    const r = panoramaRange('ceiling', 185, 0);
    expect(r).toEqual({ panStart: 0, panSpan: 360, tiltTop: 92.5, tiltBottom: 20 });
    const a = panoramaRay('ceiling', r, 0.25, 0.3);
    const b = panoramaRay('ceiling', r, 0.2501, 0.3);
    const step = normalize([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    const basis = viewBasis('ceiling', 90, r.tiltTop + (r.tiltBottom - r.tiltTop) * 0.3);
    expect(dot(step, basis.right)).toBeGreaterThan(0.99);
  });
  it('ground: same check with the flipped up direction', () => {
    const r = panoramaRange('ground', 185, 0);
    const a = panoramaRay('ground', r, 0.6, 0.5);
    const b = panoramaRay('ground', r, 0.6001, 0.5);
    const step = normalize([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    const pan = r.panStart + 0.6 * r.panSpan;
    const basis = viewBasis('ground', pan, r.tiltTop + (r.tiltBottom - r.tiltTop) * 0.5);
    expect(dot(step, basis.right)).toBeGreaterThan(0.99);
  });
  it('double panorama halves cover 360 degrees between them', () => {
    const top = panoramaRange('ceiling', 185, 30, 0);
    const bottom = panoramaRange('ceiling', 185, 30, 1);
    expect(top.panStart + top.panSpan).toBe(bottom.panStart);
    expect(top.panSpan + bottom.panSpan).toBe(360);
  });
  it('wall: a 180-degree strip centred on the optical axis', () => {
    const r = panoramaRange('wall', 185, 0);
    expect(r.panStart).toBe(-90);
    expect(r.panSpan).toBe(180);
    closeVec(panoramaRay('wall', r, 0.5, 0.5), [0, 0, 1]);
  });
});

describe('hemisphere (bowl) view', () => {
  it('the center of the default orbit looks into the bowl, and a ray away from it misses', () => {
    const cam = orbitCamera(DEFAULT_ORBIT);
    const hit = hemisphereHit(cam.eye, cam.basis.forward, 185);
    expect(hit).not.toBeNull();
    expect(hemisphereHit(cam.eye, normalize([-cam.basis.forward[0], -cam.basis.forward[1], -cam.basis.forward[2]]), 185)).toBeNull();
    const b = cam.basis;
    closeVec(cross(b.right, b.down), b.forward, 1e-9);
  });
});

describe('layouts', () => {
  const expected: Record<string, { viewports: number; views: number; original: number }> = {
    off: { viewports: 1, views: 0, original: 1 },
    single: { viewports: 1, views: 1, original: 0 },
    panorama: { viewports: 1, views: 0, original: 0 },
    'double-panorama': { viewports: 2, views: 0, original: 0 },
    quad: { viewports: 4, views: 4, original: 0 },
    rotate: { viewports: 1, views: 1, original: 0 },
    hemisphere: { viewports: 1, views: 0, original: 0 },
    '1o3r': { viewports: 4, views: 3, original: 1 },
    '1o8r': { viewports: 9, views: 8, original: 1 },
    '4r': { viewports: 5, views: 4, original: 1 }
  };
  for (const { mode } of FISHEYE_DEWARP_MODES) {
    it(`${mode}: viewports fit the area and reference every view exactly once`, () => {
      for (const mount of FISHEYE_MOUNTS) {
        const layout = dewarpLayout(mode, mount, 185);
        expect(layout.viewports.length).toBe(expected[mode].viewports);
        expect(layout.views.length).toBe(expected[mode].views);
        expect(layout.viewports.filter((v) => v.kind === 'original').length).toBe(expected[mode].original);
        for (const v of layout.viewports) {
          expect(v.x).toBeGreaterThanOrEqual(0);
          expect(v.y).toBeGreaterThanOrEqual(0);
          expect(v.x + v.w).toBeLessThanOrEqual(1 + 1e-12);
          expect(v.y + v.h).toBeLessThanOrEqual(1 + 1e-12);
        }
        const used = layout.viewports.filter((v) => v.kind === 'perspective').map((v) => v.view);
        expect([...used].sort()).toEqual(layout.views.map((_, i) => i));
        for (const view of layout.views) {
          // Default views are already inside the lens: clamping changes at most the pan's 360-degree wrap.
          const c = clampView(view, mount, 185);
          expect([c.tilt, c.fov]).toEqual([view.tilt, view.fov]);
          close((((c.pan - view.pan) % 360) + 360) % 360, 0, 1e-9);
        }
      }
    });
  }
  it('4R: the original sits on top of the four views', () => {
    const layout = dewarpLayout('4r', 'ceiling', 185);
    expect(layout.viewports[hitViewport(layout.viewports, 0.5, 0.5)].kind).toBe('original');
    expect(layout.viewports[hitViewport(layout.viewports, 0.1, 0.1)].kind).toBe('perspective');
  });
});
