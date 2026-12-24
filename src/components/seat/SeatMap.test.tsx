import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { SeatDTO } from '@/api/types';
import { SeatMap } from './SeatMap';

const seat = (seatId: number, col: number, typeName = 'NORMAL'): SeatDTO =>
  ({
    seatId, row: 2, col, rowLabel: 'B', colLabel: String(col), status: 'ACTIVE',
    seatType: { seatTypeId: 1, typeName, priceMultiplier: 1 }, isLocked: false, isSold: false,
    occupancyStatus: 'AVAILABLE',
  }) as SeatDTO;

describe('SeatMap', () => {
  it('tên đọc của ghế chứa nguyên chữ đang hiện trên nút (WCAG 2.5.3), kể cả ghế đôi', () => {
    render(<SeatMap seats={[seat(1, 5), seat(2, 7, 'COUPLE'), seat(3, 8, 'COUPLE')]} selectedIds={[]} onToggle={vi.fn()} />);

    for (const [name, label] of [['B5', '5'], ['B7-8', '7-8']]) {
      const button = screen.getByRole('button', { name: new RegExp(`^Ghế ${name} — số ${label} — `) });
      expect(button.textContent).toBe(label);
    }
  });

  it('đánh dấu ghế VIP bằng ký hiệu, không chỉ bằng màu viền (DEF-UI-69)', () => {
    const { container } = render(
      <SeatMap seats={[seat(1, 1), seat(2, 2, 'VIP')]} selectedIds={[]} onToggle={vi.fn()} />,
    );

    expect(screen.getByRole('button', { name: /VIP/ })).toHaveTextContent('★');
    expect(screen.getByRole('button', { name: /Thường/ })).not.toHaveTextContent('★');
    expect(container.querySelector('.seatmap__legend')).toHaveTextContent('★');
  });
});
