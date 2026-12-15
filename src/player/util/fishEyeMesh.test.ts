import { describe, expect, it } from 'vitest';
import { FisheyeConfig, FisheyeMeshGenerator, FISHEYE_PROJECTIONS } from './fishEyeMesh';

const DEG = Math.PI / 180;
const R = 1280;

describe('FisheyeConfig projections', () => {
  it('defaults to the legacy equidistant model with the original linear expression', () => {
    const cfg = new FisheyeConfig(R, R, 170, 170, R);
    expect(cfg.GetProjection()).toBe('equidistant');
    for (const r of [0, 1, 320, 640, 999.5, R]) {
      expect(cfg.GetFOV(r)).toBe((170 / R) * r);
    }
    expect(cfg.GetRadius(85)).toBe((R / 170) * 85);
    expect(cfg.GetFOV(R + 1)).toBe(-1);
    expect(cfg.GetRadius(171)).toBe(-1);
  });

  it('maps radius to angle per projection, pinning the circle edge to half the FOV', () => {
    // stereographic 185 deg (e.g. XNF-A8014R per its product page): r/R = tan(t/2) / tan(92.5deg/2)
    const st = new FisheyeConfig(R, R, 185, 185, R, 'stereographic');
    expect(st.GetFOV(R)).toBeCloseTo(185, 9);
    expect(st.GetFOV(R / 2) / 2).toBeCloseTo((2 * Math.atan(0.5 * Math.tan(46.25 * DEG))) / DEG, 9);
    expect(st.GetFOV(0)).toBe(0);

    const es = new FisheyeConfig(R, R, 180, 180, R, 'equisolid');
    expect(es.GetFOV(R / 2) / 2).toBeCloseTo((2 * Math.asin(0.5 * Math.sin(45 * DEG))) / DEG, 9);

    const or = new FisheyeConfig(R, R, 180, 180, R, 'orthographic');
    expect(or.GetFOV(R / 2) / 2).toBeCloseTo(30, 9); // asin(0.5)
  });

  it('GetRadius inverts GetFOV for every projection', () => {
    for (const projection of FISHEYE_PROJECTIONS) {
      const fov = projection === 'orthographic' ? 180 : 190;
      const cfg = new FisheyeConfig(R, R, fov, fov, R, projection);
      for (const r of [10, 400, 800, 1200]) {
        expect(cfg.GetRadius(cfg.GetFOV(r))).toBeCloseTo(r, 6);
      }
    }
  });

  it('rejects invalid lenses', () => {
    expect(() => new FisheyeConfig(R, R, 200, 200, R, 'orthographic')).toThrow(RangeError);
    expect(() => new FisheyeConfig(R, R, 0, 0, R)).toThrow(RangeError);
    expect(() => new FisheyeConfig(R, R, 360, 360, R, 'stereographic')).toThrow(RangeError);
    expect(() => new FisheyeConfig(R, R, 170, 170, R, 'cylindrical' as never)).toThrow(RangeError);
  });
});

describe('FisheyeMeshGenerator lens options', () => {
  const RESOL = 2992;

  it('produces the same mesh with no options as with the explicit legacy lens', () => {
    const a = new FisheyeMeshGenerator();
    a.generateVertices(RESOL);
    const b = new FisheyeMeshGenerator();
    b.generateVertices(RESOL, { fov: 170, projection: 'equidistant' });
    expect(a.mNumTriangles).toBeGreaterThan(0);
    expect(b.mNumTriangles).toBe(a.mNumTriangles);
    expect(Array.from(b.position)).toEqual(Array.from(a.position));
    expect(Array.from(b.textureCoords)).toEqual(Array.from(a.textureCoords));
  });

  it('changes only the 3D ray directions, not the texture coordinates, and reaches past the equator above 180 deg', () => {
    const legacy = new FisheyeMeshGenerator();
    legacy.generateVertices(RESOL);
    const st = new FisheyeMeshGenerator();
    st.generateVertices(RESOL, { fov: 185, projection: 'stereographic' });

    expect(st.mNumTriangles).toBe(legacy.mNumTriangles);
    expect(Array.from(st.textureCoords)).toEqual(Array.from(legacy.textureCoords));
    expect(Array.from(st.position)).not.toEqual(Array.from(legacy.position));

    let minZLegacy = Infinity;
    let minZ = Infinity;
    for (let i = 2; i < st.position.length; i += 3) {
      minZLegacy = Math.min(minZLegacy, legacy.position[i]);
      minZ = Math.min(minZ, st.position[i]);
      // every vertex stays on the unit sphere
      const len = Math.hypot(st.position[i - 2], st.position[i - 1], st.position[i]);
      expect(len).toBeCloseTo(1, 5);
    }
    expect(minZLegacy).toBeGreaterThan(0); // 85 deg rim
    expect(minZ).toBeLessThan(0); // 92.5 deg rim
    expect(minZ).toBeCloseTo(Math.cos(92.5 * DEG), 2);
  });
});
