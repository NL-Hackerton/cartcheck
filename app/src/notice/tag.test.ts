import { describe, expect, it } from 'vitest';
import { armMessage, localDate } from './tag';

describe('armMessage', () => {
  it('only claims a majority when most audited carts on the route were clean', () => {
    expect(armMessage('community', 0.8)).toContain('80%');
    expect(armMessage('community', 0.2)).not.toMatch(/most|%/i);
    expect(armMessage('community', null)).not.toMatch(/%/);
  });

  it('prints nothing extra for control carts', () => {
    expect(armMessage('control', 0.9)).toBe('');
    expect(armMessage(null, 0.9)).toBe('');
  });
});

describe('localDate', () => {
  it('uses the local calendar day, not UTC', () => {
    expect(localDate(new Date(2026, 11, 20, 23, 30))).toBe('2026-12-20');
  });
});
