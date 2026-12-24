import type { SeatDTO, SeatTypeName } from '@/api/types';

/**
 * Turns the flat SeatDTO list from GET /public/seats into the row/cell model the
 * seat map renders.
 *
 * Backend conventions (see SeatDTO javadoc): `row`/`col` are raw grid
 * coordinates and a fractional value (x.5) marks an aisle, in which case
 * `rowLabel` / `colLabel` are null.
 */

export type SeatState = 'available' | 'selected' | 'sold' | 'locked' | 'prepare';

export interface SeatCell {
  kind: 'seat' | 'aisle';
  /** One seat, both halves of a couple, or empty for an aisle. */
  seats: SeatDTO[];
  /** Stable React key. */
  id: string;
  /** Label shown on the seat, e.g. "1" or "1-2" for a couple seat. */
  label: string;
  /** Full seat name used in summaries, e.g. "A1" or "H1-2". */
  name: string;
  state: SeatState;
  typeName: SeatTypeName | string;
  /** Couple seats render two columns wide. */
  span: number;
}

export interface SeatRow {
  label: string;
  rowValue: number;
  cells: SeatCell[];
}

export interface SeatTypeInfo {
  typeName: SeatTypeName | string;
  priceMultiplier: number;
  /** Per-seat price for this showtime, when the backend sends it. */
  price: number | null;
}

export interface SeatMapModel {
  rows: SeatRow[];
  /** Seat types present in this room, for the legend. */
  types: SeatTypeInfo[];
  seatCount: number;
}

function isAisle(seat: SeatDTO): boolean {
  if (seat.seatType?.typeName === 'AISLE') return true;
  return !Number.isInteger(Number(seat.row)) || !Number.isInteger(Number(seat.col));
}

/**
 * Splits seats into the units a customer can pick: a couple seat is two adjacent
 * COUPLE seats of one row, which the backend only accepts together.
 */
export function groupSeats(seats: SeatDTO[]): SeatDTO[][] {
  const couples = seats
    .filter((seat) => seat.seatType?.typeName === 'COUPLE' && !isAisle(seat))
    .sort((a, b) => Number(a.row) - Number(b.row) || Number(a.col) - Number(b.col));
  const pairOf = new Map<number, SeatDTO[]>();
  for (let i = 0; i + 1 < couples.length; i += 1) {
    const [left, right] = [couples[i], couples[i + 1]];
    if (Number(left.row) !== Number(right.row) || Number(right.col) - Number(left.col) !== 1) continue;
    const pair = [left, right];
    pairOf.set(left.seatId, pair);
    pairOf.set(right.seatId, pair);
    i += 1;
  }
  // Set drops the second visit to a pair and keeps the original order.
  return [...new Set(seats.map((seat) => pairOf.get(seat.seatId) ?? [seat]))];
}

/** "A1", or "H1-2" for a couple. */
export function groupName(group: SeatDTO[]): string {
  const name = `${group[0].rowLabel ?? ''}${group[0].colLabel ?? ''}`;
  return group.length > 1 ? `${name}-${group[group.length - 1].colLabel ?? ''}` : name;
}

export const seatNames = (seats: SeatDTO[]): string[] => groupSeats(seats).map(groupName);

function stateOf(seat: SeatDTO, selected: Set<number>): SeatState {
  if (selected.has(seat.seatId)) return 'selected';
  if (seat.status === 'PREPARE') return 'prepare';
  if (seat.isSold || seat.occupancyStatus === 'SOLD') return 'sold';
  if (seat.isLocked || seat.occupancyStatus === 'LOCKED') return 'locked';
  return 'available';
}

/** A couple is only free when both halves are. */
function groupState(group: SeatDTO[], selected: Set<number>): SeatState {
  const states = group.map((seat) => stateOf(seat, selected));
  return (['selected', 'prepare', 'sold', 'locked'] as const).find((state) => states.includes(state)) ?? 'available';
}

export function buildSeatMap(seats: SeatDTO[] | undefined, selectedIds: number[] = []): SeatMapModel {
  if (!seats?.length) return { rows: [], types: [], seatCount: 0 };

  const selected = new Set(selectedIds);
  const byRow = new Map<number, SeatDTO[]>();
  for (const seat of seats) {
    const rowValue = Number(seat.row);
    const bucket = byRow.get(rowValue);
    if (bucket) bucket.push(seat);
    else byRow.set(rowValue, [seat]);
  }

  const typeMap = new Map<string, SeatTypeInfo>();
  let seatCount = 0;

  const rows: SeatRow[] = [...byRow.entries()]
    // Fractional rows are horizontal walkways; drop them, the row gap conveys it.
    .filter(([rowValue]) => Number.isInteger(rowValue))
    .sort((a, b) => a[0] - b[0])
    .map(([rowValue, rowSeats]) => {
      const sorted = [...rowSeats].sort((a, b) => Number(a.col) - Number(b.col));
      const cells: SeatCell[] = groupSeats(sorted).map((group) => {
        const [seat] = group;
        const aisle = isAisle(seat);
        const typeName = seat.seatType?.typeName ?? 'NORMAL';
        if (!aisle) {
          seatCount += group.length;
          const known = typeMap.get(typeName);
          if (!known) {
            typeMap.set(typeName, {
              typeName,
              priceMultiplier: Number(seat.seatType?.priceMultiplier ?? 1),
              price: seat.price ?? null,
            });
          } else {
            known.price ??= seat.price ?? null;
          }
        }
        const name = groupName(group);
        return {
          kind: aisle ? 'aisle' : 'seat',
          seats: aisle ? [] : group,
          id: `s${seat.seatId}`,
          label: aisle ? '' : name.replace(seat.rowLabel ?? '', ''),
          name,
          state: aisle ? 'prepare' : groupState(group, selected),
          typeName,
          span: group.length,
        };
      });

      return {
        label: sorted.find((s) => s.rowLabel)?.rowLabel ?? String(rowValue),
        rowValue,
        cells,
      };
    });

  const order: Record<string, number> = { NORMAL: 0, VIP: 1, COUPLE: 2, AISLE: 3 };
  const types = [...typeMap.values()].sort(
    (a, b) => (order[a.typeName] ?? 9) - (order[b.typeName] ?? 9),
  );

  return { rows, types, seatCount };
}

export const SEAT_TYPE_VI: Record<string, string> = {
  NORMAL: 'Thường',
  VIP: 'VIP',
  COUPLE: 'Đôi',
  AISLE: 'Lối đi',
};

export const seatTypeLabel = (typeName: string): string => SEAT_TYPE_VI[typeName] ?? 'Loại khác';

/**
 * Calculates showtime price multiplier based on format and time slot.
 * Fallback for when the backend sends no seat price: mirrors PriceConfigService
 * with the seeded price_configs. A weekend replaces the time slot, never stacks.
 */
export function getShowtimeMultiplier(format?: string | null, startTime?: string | null): number {
  let formatMul = 1.0;
  if (format) {
    const f = format.toUpperCase();
    if (f.includes('IMAX')) formatMul = 1.45;
    else if (f.includes('3D')) formatMul = 1.2;
    else if (f.includes('2D')) formatMul = 1.0;
  }

  let timeMul = 1.0;
  if (startTime) {
    const d = new Date(startTime);
    if (!Number.isNaN(d.getTime())) {
      const day = d.getDay(); // 0 is Sunday, 6 is Saturday
      if (day === 0 || day === 6) {
        timeMul = 1.2;
      } else {
        const hour = d.getHours();
        if (hour >= 6 && hour < 12) timeMul = 0.9;
        else if (hour >= 12 && hour < 18) timeMul = 1.0;
        else timeMul = 1.15;
      }
    }
  }

  return formatMul * timeMul;
}

/**
 * Estimated seat price for the live subtotal while picking seats:
 * the backend's price, else showtime base price x seat type multiplier x
 * showtime format/time multiplier.
 */
export function estimateSeatPrice(basePrice: number, seat: SeatDTO, showtimeMultiplier: number = 1.0): number {
  if (seat.price !== null && seat.price !== undefined) return Number(seat.price);
  // Not rounded: the backend adds up exact amounts, and vnd() rounds for display.
  return basePrice * Number(seat.seatType?.priceMultiplier ?? 1) * showtimeMultiplier;
}

export function estimateSeatTotal(basePrice: number, seats: SeatDTO[], showtimeMultiplier: number = 1.0): number {
  return seats.reduce((sum, seat) => sum + estimateSeatPrice(basePrice, seat, showtimeMultiplier), 0);
}
