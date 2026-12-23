/**
 * Counter bookings that exist but are not settled, kept in sessionStorage so opening
 * another staff screen or reloading does not lose an order the customer is paying for.
 */

import type { CreateBookingResponseDTO, SeatDTO } from '@/api/types';

/** A cash booking whose money is not recorded yet. */
export interface CashOrder {
  booking: CreateBookingResponseDTO;
  cinemaId: number;
  showtimeId: number;
  seats: SeatDTO[];
  /** Reused on every attempt, so a confirmation whose reply got lost is not made twice. */
  paymentRef: string;
}

export interface QrOrder {
  booking: CreateBookingResponseDTO;
  method: 'VNPAY' | 'MOMO';
}

interface CounterOrders {
  /** Another login in this tab must not inherit them. */
  userId: number;
  cash: CashOrder | null;
  qr: QrOrder[];
}

const KEY = 'cah.counterOrders';

export const counterOrdersStore = {
  save(orders: CounterOrders) {
    try {
      if (orders.cash || orders.qr.length > 0) sessionStorage.setItem(KEY, JSON.stringify(orders));
      else sessionStorage.removeItem(KEY);
    } catch {
      // Private mode / full quota: the orders just can't survive leaving the page.
    }
  },
  get(userId: number | undefined): CounterOrders | null {
    try {
      const raw = sessionStorage.getItem(KEY);
      const orders = raw ? (JSON.parse(raw) as CounterOrders) : null;
      return orders?.userId === userId ? orders : null;
    } catch {
      return null;
    }
  },
};
