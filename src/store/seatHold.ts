/**
 * The seats this tab is holding on the seat map, kept in sessionStorage so a
 * reload brings the selection and the remaining time back instead of dropping
 * them. The Redis locks themselves outlive the page and expire on their own.
 */

import type { SeatDTO } from '@/api/types';

export interface SeatHold {
  showtimeId: number;
  /** Locks belong to an account, so another login in this tab must not inherit them. */
  userId: number;
  seats: SeatDTO[];
  /** Epoch ms at which the first lock runs out. */
  expiresAt: number;
}

const KEY = 'cah.seatHold';

export const seatHoldStore = {
  save(hold: SeatHold) {
    try {
      sessionStorage.setItem(KEY, JSON.stringify(hold));
    } catch {
      // Private mode / full quota: picking still works, it just can't survive a reload.
    }
  },
  /** The live hold for this showtime and account, or null. */
  getFor(showtimeId: number, userId: number | undefined): SeatHold | null {
    try {
      const raw = sessionStorage.getItem(KEY);
      if (!raw) return null;
      const hold = JSON.parse(raw) as SeatHold;
      const mine = hold.showtimeId === showtimeId && hold.userId === userId;
      return mine && hold.expiresAt > Date.now() && hold.seats.length > 0 ? hold : null;
    } catch {
      return null;
    }
  },
  clear() {
    try {
      sessionStorage.removeItem(KEY);
    } catch {
      // ignore
    }
  },
};
