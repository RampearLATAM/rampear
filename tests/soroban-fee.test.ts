import { describe, expect, it } from 'vitest';
import { inclusionFeeFrom } from '@/lib/soroban';

describe('inclusionFeeFrom', () => {
  it('offers twice what nearly every recent transaction paid', () => {
    expect(inclusionFeeFrom('200')).toBe('400');
  });

  it('never goes below the network minimum', () => {
    expect(inclusionFeeFrom('10')).toBe('100');
    expect(inclusionFeeFrom(undefined)).toBe('100');
    expect(inclusionFeeFrom('not a number')).toBe('100');
  });

  it('never goes above 0.01 XLM', () => {
    expect(inclusionFeeFrom('5000000')).toBe('100000');
  });
});
