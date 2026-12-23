import { describe, expect, it } from 'vitest';
import { toMovieFormat } from './format';

describe('toMovieFormat', () => {
  it.each([
    ['TYPE_2D', '2D'],
    ['TYPE_3D', '3D'],
    ['TYPE_IMAX', 'IMAX'],
    ['2D', '2D'],
    ['IMAX', 'IMAX'],
  ])('đổi "%s" thành "%s"', (value, expected) => {
    expect(toMovieFormat(value)).toBe(expected);
  });
});
