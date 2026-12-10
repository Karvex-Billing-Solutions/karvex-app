import { describe, expect, it } from 'vitest';
import { fromPaise, roundDiv, toPaise, toScaled, toScaledRounded } from '@/lib/money';

describe('money', () => {
  it('rounds half away from zero', () => {
    expect(roundDiv(5n, 10n)).toBe(1n);
    expect(roundDiv(15n, 10n)).toBe(2n);
    expect(roundDiv(14n, 10n)).toBe(1n);
    expect(roundDiv(-15n, 10n)).toBe(-2n);
    expect(roundDiv(-14n, 10n)).toBe(-1n);
  });

  it('converts without floating-point drift', () => {
    expect(toPaise(1.005)).toBe(101n);
    expect(toPaise(0.1 + 0.2)).toBe(30n);
    expect(fromPaise(101n)).toBe(1.01);
    expect(fromPaise(-5n)).toBe(-0.05);
    expect(toScaled(12.345, 3)).toBe(12345n);
    expect(toScaledRounded(2.675, 2)).toBe(268n);
  });
});
