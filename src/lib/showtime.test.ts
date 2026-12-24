import { describe, expect, it } from 'vitest';
import { bookingClosesAt, isBookable } from './showtime';

// Chiếu 19:00–21:00: giữa suất là 20:00, nên còn nhận đặt vé tới đúng 19:45.
const show = { status: 'AVAILABLE', startTime: '2026-12-23T19:00:00', endTime: '2026-12-23T21:00:00' };
const at = (hours: number, minutes: number, seconds = 0) => new Date(2026, 11, 23, hours, minutes, seconds).getTime();

describe('suất còn nhận đặt vé', () => {
  it('còn nhận tới đúng 15 phút trước giữa suất', () => {
    expect(bookingClosesAt(show)).toBe(at(19, 45));
    expect(isBookable(show, at(18, 0))).toBe(true);
    expect(isBookable(show, at(19, 45))).toBe(true);
  });

  it('quá mốc 1 giây thì ngừng nhận', () => {
    expect(isBookable(show, at(19, 45, 1))).toBe(false);
  });

  it.each(['SOLD_OUT', 'HIDDEN', 'CANCELLED'])('trạng thái %s thì không nhận', (status) => {
    expect(isBookable({ ...show, status }, at(18, 0))).toBe(false);
  });

  it.each([
    { startTime: '' },
    { endTime: '' },
    { startTime: 'không rõ' },
    { endTime: 'không rõ' },
  ])('thiếu hoặc sai giờ %o thì không nhận', (broken) => {
    expect(isBookable({ ...show, ...broken }, at(18, 0))).toBe(false);
  });
});
