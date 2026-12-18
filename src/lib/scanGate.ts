/**
 * Decides whether the gate scanner should act on a QR code it just decoded.
 *
 * The camera decodes ~30 times a second, so the same pass is seen over and over while it is in
 * front of the phone. These rules stop that from flashing results, without making a volunteer
 * wait when they deliberately scan again or move on to the next person.
 */
export const GREEN_SAME_CODE_MS = 2000; // after ALLOW, the same pass still in view for 2 s is checked again (shows ALREADY ENTERED)
export const RED_SAME_CODE_MS = 1200; // after a red screen is closed, a short pause before the same code shows again
export const MIN_RESULT_MS = 900; // a result stays at least this long before the next person's pass replaces it

export type ScanMode = 'scanning' | 'checking' | 'result';

export interface LastScan {
  code: string;
  /** when its result appeared */
  at: number;
  green: boolean;
  /** when the volunteer closed its result screen (null while still showing, or for ALLOW auto-return) */
  closedAt: number | null;
}

export const NO_SCAN: LastScan = { code: '', at: 0, green: false, closedAt: null };

export function shouldProcess(code: string, now: number, mode: ScanMode, last: LastScan): boolean {
  if (!code || mode === 'checking') return false;
  if (mode === 'result') {
    // A different pass replaces the result on screen (fast queue); the same pass never re-triggers it.
    return code !== last.code && now - last.at >= MIN_RESULT_MS;
  }
  if (code !== last.code) return true;
  if (last.green) return now - last.at >= GREEN_SAME_CODE_MS;
  return last.closedAt === null || now - last.closedAt >= RED_SAME_CODE_MS;
}
