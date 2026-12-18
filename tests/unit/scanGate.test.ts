import { describe, it, expect } from 'vitest';
import { shouldProcess, NO_SCAN, GREEN_SAME_CODE_MS, RED_SAME_CODE_MS, MIN_RESULT_MS, type LastScan } from '@/lib/scanGate';

const red = (at: number, closedAt: number | null = null): LastScan => ({ code: 'A', at, green: false, closedAt });
const green = (at: number): LastScan => ({ code: 'A', at, green: true, closedAt: null });

describe('gate scan rules', () => {
  it('acts on the first code', () => {
    expect(shouldProcess('A', 1000, 'scanning', NO_SCAN)).toBe(true);
  });
  it('ignores everything while a scan is being checked', () => {
    expect(shouldProcess('B', 1000, 'checking', red(0))).toBe(false);
  });
  it('lets the same pass be re-checked right after a red screen is closed', () => {
    expect(shouldProcess('A', 5000 + RED_SAME_CODE_MS - 1, 'scanning', red(0, 5000))).toBe(false);
    expect(shouldProcess('A', 5000 + RED_SAME_CODE_MS, 'scanning', red(0, 5000))).toBe(true);
  });
  it('keeps ignoring an admitted pass that is still in view', () => {
    expect(shouldProcess('A', GREEN_SAME_CODE_MS - 1, 'scanning', green(0))).toBe(false);
    expect(shouldProcess('A', GREEN_SAME_CODE_MS, 'scanning', green(0))).toBe(true);
  });
  it('a different pass is handled at once while scanning', () => {
    expect(shouldProcess('B', 10, 'scanning', green(0))).toBe(true);
    expect(shouldProcess('B', 10, 'scanning', red(0, 5))).toBe(true);
  });
  it('the next person replaces a result on screen, but not instantly and never with the same pass', () => {
    expect(shouldProcess('B', MIN_RESULT_MS - 1, 'result', red(0))).toBe(false);
    expect(shouldProcess('B', MIN_RESULT_MS, 'result', red(0))).toBe(true);
    expect(shouldProcess('A', 60_000, 'result', red(0))).toBe(false);
  });
});
