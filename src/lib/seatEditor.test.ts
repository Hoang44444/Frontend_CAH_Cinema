import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cinemaApi, seatApi } from '@/api/endpoints';
import type { SeatDTO } from '@/api/types';
import { defaultGrid, gridAxes, gridFromSeats, loadSeatTypes, rowName, toSeatPayload } from './seatEditor';

vi.mock('@/api/endpoints', () => ({
  cinemaApi: { list: vi.fn(), rooms: vi.fn() },
  seatApi: { adminTypes: vi.fn(), adminByRoom: vi.fn() },
}));

const IDS = new Map([['NORMAL', 11], ['VIP', 12], ['COUPLE', 13], ['AISLE', 14]]);

function seat(row: number, col: number, typeName = 'NORMAL'): SeatDTO {
  return { row, col, seatType: { seatTypeId: IDS.get(typeName), typeName, priceMultiplier: 1 } } as SeatDTO;
}
const places = (seats: SeatDTO[]) =>
  toSeatPayload(gridFromSeats(seats), 5, IDS).map(({ row, col, seatTypeId }) => [row, col, seatTypeId]);

describe('sơ đồ ghế', () => {
  it('giữ hàng 9+, cột 13+ và lối đi lẻ khi lưu', () => {
    const seats = [seat(10, 14), seat(4.5, 2, 'AISLE'), seat(2, 6.5, 'AISLE'), seat(2, 7, 'VIP'), seat(2, 6)];
    expect(places(seats)).toEqual([[2, 6, 11], [2, 6.5, 14], [2, 7, 12], [4.5, 2, 14], [10, 14, 11]]);
    const { rows, cols } = gridAxes(seats);
    expect(rows).toEqual([1, 2, 3, 4, 4.5, 5, 6, 7, 8, 9, 10]);
    expect(cols).toEqual([1, 2, 3, 4, 5, 6, 6.5, 7, 8, 9, 10, 11, 12, 13, 14]);
  });

  it('khung tối thiểu 8x12, sơ đồ mẫu lưu được ngay', () => {
    expect(gridAxes([]).rows).toHaveLength(8);
    expect(gridAxes([]).cols).toHaveLength(12);
    expect(toSeatPayload(defaultGrid(), 5, IDS)).toHaveLength(96);
  });

  it('hai ghế của một cặp đôi nằm liền nhau trong mảng dù có lối đi xen giữa', () => {
    expect(places([seat(8, 6, 'COUPLE'), seat(8, 6.5, 'AISLE'), seat(8, 7, 'COUPLE'), seat(8, 8)])).toEqual([
      [8, 6, 13], [8, 7, 13], [8, 6.5, 14], [8, 8, 11],
    ]);
  });

  it('báo rõ chỗ thiếu cặp', () => {
    const seats = [1, 2, 3].map((col) => seat(8, col, 'COUPLE')).concat(seat(9, 5, 'COUPLE'), seat(10, 6, 'COUPLE'));
    expect(() => places(seats)).toThrow('Còn thiếu cặp: hàng H cột 3, hàng I cột 5, hàng J cột 6.');
  });

  it('không cho lưu sơ đồ không có ghế', () => {
    expect(() => places([seat(1, 1, 'AISLE')])).toThrow('ít nhất một ghế');
  });

  it('đặt tên hàng như backend', () => {
    expect([1, 26, 27, 52, 53, 4.5].map(rowName)).toEqual(['A', 'Z', 'AA', 'AZ', 'BA', 'D–E']);
  });
});

describe('loadSeatTypes', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(cinemaApi.list).mockResolvedValue([{ cinemaId: 1 }, { cinemaId: 2 }] as never);
    vi.mocked(cinemaApi.rooms).mockImplementation(async (id) => [{ roomId: id * 10 }, { roomId: id * 10 + 1 }] as never);
  });

  it('dùng danh sách của backend khi có', async () => {
    const types = [{ seatTypeId: 1, typeName: 'VIP', priceMultiplier: 1 }];
    vi.mocked(seatApi.adminTypes).mockResolvedValue(types);
    expect(await loadSeatTypes()).toBe(types);
    expect(cinemaApi.list).not.toHaveBeenCalled();
  });

  it('đọc từ các phòng khác khi backend chưa có, bỏ qua phòng lỗi, dừng khi đủ loại', async () => {
    vi.mocked(seatApi.adminTypes).mockRejectedValue(new Error('405'));
    vi.mocked(seatApi.adminByRoom).mockImplementation(async (id) => {
      if (id === 10) throw new Error('hỏng');
      if (id === 11) return [seat(1, 1)];
      return [seat(1, 1, 'VIP'), seat(1, 2, 'COUPLE'), seat(1, 3, 'AISLE')];
    });
    const ids = (await loadSeatTypes()).map((type) => type.seatTypeId);
    expect(ids).toEqual([11, 12, 13, 14]);
    expect(seatApi.adminByRoom).not.toHaveBeenCalledWith(21);
  });
});
