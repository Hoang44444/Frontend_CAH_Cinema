import { describe, expect, it } from 'vitest';
import type { SeatDTO } from '@/api/types';
import { buildSeatMap, estimateSeatTotal, getShowtimeMultiplier, seatNames } from './seatmap';

const seat = (seatId: number, row: number, col: number, typeName = 'NORMAL', extra: Partial<SeatDTO> = {}): SeatDTO => ({
  seatId,
  row,
  col,
  rowLabel: Number.isInteger(row) ? String.fromCharCode(64 + row) : null,
  colLabel: Number.isInteger(col) ? String(col) : null,
  seatType: { seatTypeId: 1, typeName, priceMultiplier: typeName === 'COUPLE' ? 1.8 : 1 },
  status: 'ACTIVE',
  isLocked: false,
  isSold: false,
  occupancyStatus: 'AVAILABLE',
  ...extra,
});

describe('ghế đôi', () => {
  const row = [1, 2, 3, 4].map((col) => seat(col, 8, col, 'COUPLE'));

  it('gộp hai ghế liền nhau thành một ô mang đúng số ghế', () => {
    const { cells } = buildSeatMap(row).rows[0];
    expect(cells.map((cell) => [cell.name, cell.span, cell.seats.map((s) => s.seatId)])).toEqual([
      ['H1-2', 2, [1, 2]],
      ['H3-4', 2, [3, 4]],
    ]);
    expect(buildSeatMap(row).seatCount).toBe(4);
  });

  it('một nửa đã bán hoặc bị giữ thì cả cặp không chọn được', () => {
    const seats = [row[0], { ...row[1], isSold: true }, row[2], { ...row[3], isLocked: true }];
    expect(buildSeatMap(seats).rows[0].cells.map((cell) => cell.state)).toEqual(['sold', 'locked']);
  });

  it('không ghép qua lối đi hoặc khác hàng', () => {
    expect(seatNames([seat(1, 8, 1, 'COUPLE'), seat(2, 8, 3, 'COUPLE'), seat(3, 9, 4, 'COUPLE')])).toEqual([
      'H1',
      'H3',
      'I4',
    ]);
  });

  it('đọc tên theo thứ tự chọn', () => {
    expect(seatNames([row[2], row[3], seat(9, 1, 5), row[0], row[1]])).toEqual(['H3-4', 'A5', 'H1-2']);
  });
});

describe('giá', () => {
  it('dùng price của backend khi có, thiếu thì tự ước tính', () => {
    const seats = [seat(1, 1, 1, 'NORMAL', { price: 123_000 }), seat(2, 1, 2, 'NORMAL', { price: null }), seat(3, 1, 3)];
    expect(estimateSeatTotal(100_000, seats, 1.2)).toBeCloseTo(123_000 + 120_000 + 120_000);
    expect(buildSeatMap(seats).types[0].price).toBe(123_000);
  });

  // 2026-12-23 là thứ Tư, 2026-12-26 là thứ Bảy.
  it.each([
    ['2D', '2026-12-23T06:00:00', 0.9],
    ['2D', '2026-12-23T12:00:00', 1],
    ['2D', '2026-12-23T18:00:00', 1.15],
    ['2D', '2026-12-23T00:30:00', 1.15],
    ['3D', '2026-12-23T13:00:00', 1.2],
    ['IMAX', '2026-12-23T13:00:00', 1.45],
    ['2D', '2026-12-26T08:00:00', 1.2],
    ['IMAX', '2026-12-26T20:00:00', 1.45 * 1.2],
  ])('hệ số %s lúc %s là %d', (format, start, expected) => {
    expect(getShowtimeMultiplier(format, start)).toBeCloseTo(expected);
  });
});
