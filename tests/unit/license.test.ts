import { describe, expect, it } from 'vitest';
import { daysLeft, describeLeft, fmtDateTime, msLeft } from '@/lib/license';

const HOUR = 3_600_000;

describe('time left on a plan', () => {
  it('counts from the server time, not the device clock', () => {
    // The device clock is a year ahead; only the time elapsed since the status was read matters.
    const deviceNow = new Date('2027-12-10T10:00:00Z').getTime();
    const left = msLeft('2026-12-13T10:00:00Z', '2026-12-10T10:00:00Z', deviceNow, deviceNow + 2 * HOUR);
    expect(left).toBe(70 * HOUR);
  });

  it('never goes below zero', () => {
    expect(msLeft('2026-12-10T09:00:00Z', '2026-12-10T10:00:00Z', 0, 0)).toBe(0);
    expect(msLeft(null, '2026-12-10T10:00:00Z', 0, 0)).toBe(0);
  });

  it('describes what is left in days and hours', () => {
    expect(describeLeft(72 * HOUR)).toBe('3 days left');
    expect(describeLeft(49 * HOUR)).toBe('2 days 1 hour left');
    expect(describeLeft(5 * HOUR + 59 * 60_000)).toBe('5 hours left');
    expect(describeLeft(30 * 60_000)).toBe('less than an hour left');
    expect(describeLeft(0)).toBe('ended');
    expect(daysLeft(29.9 * 24 * HOUR)).toBe(29);
  });

  it('shows dates in Indian time', () => {
    expect(fmtDateTime('2026-02-28T19:00:00Z')).toMatch(/1 Mar 2026/);
  });
});
