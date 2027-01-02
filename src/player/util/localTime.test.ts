import { expect, it } from 'vitest';
import { localTimeString } from './localTime';

it('is the time in the time zone of the browser', () => {
  expect(localTimeString(new Date(2027, 0, 1, 0, 4, 5, 900).getTime() / 1000)).toBe('20270101000405');
  expect(localTimeString(new Date(2026, 6, 15, 23, 59, 59).getTime() / 1000)).toBe('20260715235959');
  expect(localTimeString(NaN)).toBe('Invalid date');
});
