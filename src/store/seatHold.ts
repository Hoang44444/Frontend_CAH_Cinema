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

function createSeatHoldStore(key: string) {
  /** The live hold of this account, whatever its showtime, or null. */
  function getAny(userId: number | undefined): SeatHold | null {
    try {
      const raw = sessionStorage.getItem(key);
      if (!raw) return null;
      const hold = JSON.parse(raw) as SeatHold;
      return hold.userId === userId && hold.expiresAt > Date.now() && hold.seats.length > 0 ? hold : null;
    } catch {
      return null;
    }
  }

  return {
    save(hold: SeatHold) {
      try {
        sessionStorage.setItem(key, JSON.stringify(hold));
      } catch {
        // Private mode / full quota: picking still works, it just can't survive a reload.
      }
    },
    getAny,
    /** The live hold for this showtime and account, or null. */
    getFor(showtimeId: number, userId: number | undefined): SeatHold | null {
      const hold = getAny(userId);
      return hold?.showtimeId === showtimeId ? hold : null;
    },
    clear() {
      try {
        sessionStorage.removeItem(key);
      } catch {
        // ignore
      }
    },
  };
}

export type SeatHoldStore = ReturnType<typeof createSeatHoldStore>;

/** Customer seat map. */
export const seatHoldStore = createSeatHoldStore('cah.seatHold');
/** Staff counter, kept apart so the two screens never overwrite each other. */
export const counterHoldStore = createSeatHoldStore('cah.counterSeatHold');
