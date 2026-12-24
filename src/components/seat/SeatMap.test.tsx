import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { SeatDTO } from '@/api/types';
import { SeatMap } from './SeatMap';

const seat = (seatId: number, seatCol: number, typeName: string) =>
  ({
    seatId,
    row: 1,
    col: seatCol,
    rowLabel: 'A',
    colLabel: String(seatCol),
    seatType: { typeName, priceMultiplier: 1 },
    status: 'ACTIVE',
    isLocked: false,
    isSold: false,
    occupancyStatus: null,
  }) as SeatDTO;

describe('SeatMap', () => {
  it('đánh dấu ghế VIP bằng ký hiệu, không chỉ bằng màu viền (DEF-UI-69)', () => {
    const { container } = render(
      <SeatMap seats={[seat(1, 1, 'NORMAL'), seat(2, 2, 'VIP')]} selectedIds={[]} onToggle={vi.fn()} />,
    );

    expect(screen.getByRole('button', { name: /VIP/ })).toHaveTextContent('★');
    expect(screen.getByRole('button', { name: /Thường/ })).not.toHaveTextContent('★');
    expect(container.querySelector('.seatmap__legend')).toHaveTextContent('★');
  });
});
