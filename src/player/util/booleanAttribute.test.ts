import { describe, expect, it } from 'vitest';
import { parseBooleanAttribute } from './booleanAttribute';

describe('parseBooleanAttribute', () => {
  it('treats a bare attribute and "true" as on', () => {
    expect(parseBooleanAttribute('')).toBe(true);
    expect(parseBooleanAttribute('true')).toBe(true);
  });

  it('treats "false", a removed attribute and anything else as off', () => {
    expect(parseBooleanAttribute('false')).toBe(false);
    expect(parseBooleanAttribute(null)).toBe(false);
    expect(parseBooleanAttribute('0')).toBe(false);
    expect(parseBooleanAttribute('TRUE')).toBe(false);
  });
});
