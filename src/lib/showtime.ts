import { parseLocal } from './format';

/** Booking closes once now + 15 minutes is past the middle of the showtime. */
const BOOKING_LEAD_MS = 15 * 60_000;

interface ShowtimeWindow {
  status: string;
  startTime: string;
  endTime: string;
}

/**
 * The last instant (epoch ms) this showtime still accepts a booking, mirroring the
 * backend's ShowtimeService.validateBookingWindow; null when it accepts none at all.
 */
export function bookingClosesAt({ status, startTime, endTime }: ShowtimeWindow): number | null {
  const start = parseLocal(startTime);
  const end = parseLocal(endTime);
  if (status !== 'AVAILABLE' || !start || !end) return null;
  return (start.getTime() + end.getTime()) / 2 - BOOKING_LEAD_MS;
}

export function isBookable(show: ShowtimeWindow, now = Date.now()): boolean {
  const closesAt = bookingClosesAt(show);
  return closesAt !== null && now <= closesAt;
}
