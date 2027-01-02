import { describe, expect, it } from 'vitest';
import { StallDetector } from './stallDetector';

/** Looks each second; `picture`/`data`: whether there is a new one in that second. Returns the seconds of the restarts. */
function run(detector: StallDetector, seconds: number, picture: (s: number) => boolean, data: (s: number) => boolean = () => true): number[] {
  const restarts: number[] = [];
  let [pictures, bytes] = [0, 0];
  detector.reset(0);
  for (let s = 1; s <= seconds; s++) {
    if (picture(s)) pictures++;
    if (data(s)) bytes++;
    if (detector.check(s * 1000, pictures, bytes)) {
      restarts.push(s);
      detector.reset(s * 1000);
    }
  }
  return restarts;
}
const make = (timeout: number) => Object.assign(new StallDetector(), { timeout });

describe('REQ-PLY-180: a picture that stands still', () => {
  it('is found while data comes, and not otherwise', () => {
    expect(run(make(5000), 60, () => true)).toEqual([]);
    expect(run(make(5000), 24, (s) => s < 20)).toEqual([24]);
    expect(run(make(5000), 60, (s) => s < 20, (s) => s < 20)).toEqual([]); // nothing comes: not this
    expect(run(make(0), 600, () => false)).toEqual([]);
  });
  it('also without a first picture', () => {
    expect(run(make(5000), 6, () => false)[0]).toBe(5);
  });
  it('waits longer each time when a restart does not help', () => {
    expect(run(make(5000), 200, () => false)).toEqual([5, 15, 35, 75, 155]);
    const often = run(make(5000), 4000, () => false);
    expect(often.at(-1)! - often.at(-2)!).toBe(300);
  });
  it('starts from the beginning after a picture', () => {
    expect(run(make(5000), 40, (s) => s === 20)).toEqual([5, 15, 25, 35]);
  });
});
