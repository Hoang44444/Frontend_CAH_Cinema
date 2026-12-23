import { cinemaApi, seatApi } from '@/api/endpoints';
import type { CreateSeatDTO, SeatDTO, SeatTypeDTO, SeatTypeName } from '@/api/types';

/** Khung tối thiểu của trình sửa; phòng lớn hơn thì khung giãn theo ghế thật. */
export const MIN_ROWS = 8;
export const MIN_COLS = 12;

/**
 * Sơ đồ đang sửa: "hàng,cột" -> tên loại ghế. Ô trống không có khóa.
 * Tọa độ lẻ (x.5) là lối đi, giữ nguyên như backend trả về.
 */
export type Grid = Map<string, SeatTypeName | string>;

const ALL_TYPES: SeatTypeName[] = ['NORMAL', 'VIP', 'COUPLE', 'AISLE'];

export function cellKey(row: number, col: number): string {
  return `${row},${col}`;
}

export function gridFromSeats(seats: SeatDTO[]): Grid {
  return new Map(
    seats.map((seat) => [cellKey(Number(seat.row), Number(seat.col)), seat.seatType?.typeName ?? 'NORMAL']),
  );
}

export function defaultGrid(): Grid {
  const grid: Grid = new Map();
  for (let row = 1; row <= MIN_ROWS; row += 1) {
    for (let col = 1; col <= MIN_COLS; col += 1) {
      // Rows D–G are VIP and the back row is couple seating, as in the design.
      grid.set(cellKey(row, col), row === MIN_ROWS ? 'COUPLE' : row >= 4 ? 'VIP' : 'NORMAL');
    }
  }
  return grid;
}

/** Mọi hàng/cột cần vẽ: đủ số nguyên tới ghế xa nhất, cộng các tọa độ lẻ có thật. */
export function gridAxes(seats: SeatDTO[]): { rows: number[]; cols: number[] } {
  const axis = (values: number[], min: number) => {
    const last = values.reduce((max, value) => Math.max(max, Math.floor(value)), min);
    const all = new Set([...Array.from({ length: last }, (_, index) => index + 1), ...values]);
    return [...all].sort((a, b) => a - b);
  };
  return {
    rows: axis(seats.map((seat) => Number(seat.row)), MIN_ROWS),
    cols: axis(seats.map((seat) => Number(seat.col)), MIN_COLS),
  };
}

/** 1 -> A, 27 -> AA (như backend); hàng lẻ 4.5 -> D–E. */
export function rowName(row: number): string {
  if (!Number.isInteger(row)) return `${rowName(Math.floor(row))}–${rowName(Math.ceil(row))}`;
  let label = '';
  for (let n = row; n > 0; n = Math.floor((n - 1) / 26)) {
    label = String.fromCharCode(65 + ((n - 1) % 26)) + label;
  }
  return label;
}

/** Cột lẻ 6.5 -> 6–7. */
export function colName(col: number): string {
  return Number.isInteger(col) ? String(col) : `${Math.floor(col)}–${Math.ceil(col)}`;
}

/**
 * Xếp ghế theo hàng rồi cột. Backend kiểm tra cặp ghế đôi bằng hai phần tử kề nhau
 * trong mảng, nên ghế thứ hai của cặp đi ngay sau ghế đầu dù giữa chúng có lối đi x.5.
 */
export function orderCells(grid: Grid) {
  const cells = [...grid]
    .map(([key, type]) => {
      const [row, col] = key.split(',').map(Number);
      return { row, col, type };
    })
    .sort((a, b) => a.row - b.row || a.col - b.col);

  const ordered: typeof cells = [];
  const unpaired: typeof cells = [];
  const paired = new Set<string>();
  for (const cell of cells) {
    if (paired.has(cellKey(cell.row, cell.col))) continue;
    ordered.push(cell);
    if (cell.type !== 'COUPLE') continue;
    const partner = { ...cell, col: cell.col + 1 };
    const partnerKey = cellKey(partner.row, partner.col);
    if (grid.get(partnerKey) === 'COUPLE') {
      ordered.push(partner);
      paired.add(partnerKey);
    } else {
      unpaired.push(cell);
    }
  }
  return { ordered, unpaired };
}

/** Danh sách ghế gửi lên backend. Ném lỗi tiếng Việt nếu sơ đồ chưa lưu được. */
export function toSeatPayload(grid: Grid, roomId: number, seatTypeIds: Map<string, number>): CreateSeatDTO[] {
  const { ordered, unpaired } = orderCells(grid);
  if (!ordered.some((cell) => cell.type !== 'AISLE')) throw new Error('Sơ đồ cần có ít nhất một ghế.');
  if (unpaired.length > 0) {
    const places = unpaired.map((cell) => `hàng ${rowName(cell.row)} cột ${colName(cell.col)}`).join(', ');
    throw new Error(`Ghế đôi phải gồm hai ghế liền nhau trong cùng hàng. Còn thiếu cặp: ${places}.`);
  }
  return ordered.map(({ row, col, type }) => {
    const seatTypeId = seatTypeIds.get(type);
    if (seatTypeId === undefined) throw new Error('Chưa tải được loại ghế. Vui lòng thử lại.');
    return { roomId, row, col, seatTypeId };
  });
}

export function seatTypeIdsOf(types: Array<SeatTypeDTO | null | undefined>): Map<string, number> {
  const ids = new Map<string, number>();
  for (const type of types) {
    if (type && !ids.has(type.typeName)) ids.set(type.typeName, type.seatTypeId);
  }
  return ids;
}

/**
 * Mã loại ghế. Backend chưa có danh sách loại ghế thì đọc từ sơ đồ các phòng khác,
 * dừng ngay khi đủ loại. Phòng nào lỗi thì bỏ qua.
 */
export async function loadSeatTypes(): Promise<SeatTypeDTO[]> {
  const listed = await seatApi.adminTypes().catch(() => null);
  if (Array.isArray(listed) && listed.length > 0) return listed;

  const found = new Map<string, SeatTypeDTO>();
  for (const cinema of await cinemaApi.list()) {
    for (const room of await cinemaApi.rooms(cinema.cinemaId).catch(() => [])) {
      for (const seat of await seatApi.adminByRoom(room.roomId).catch(() => [])) {
        if (seat.seatType && !found.has(seat.seatType.typeName)) found.set(seat.seatType.typeName, seat.seatType);
      }
      if (ALL_TYPES.every((type) => found.has(type))) return [...found.values()];
    }
  }
  return [...found.values()];
}
