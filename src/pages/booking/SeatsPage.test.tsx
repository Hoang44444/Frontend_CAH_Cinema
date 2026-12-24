import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { seatApi, userApi } from '@/api/endpoints';
import type { SeatDTO } from '@/api/types';
import { tokenStore } from '@/lib/http';
import { bookingDraftStore } from '@/store/bookingDraft';
import { counterHoldStore, seatHoldStore } from '@/store/seatHold';
import { renderWithProviders } from '@/test/test-utils';
import SeatsPage from './SeatsPage';

vi.mock('@/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/endpoints')>();
  return {
    ...actual,
    seatApi: { ...actual.seatApi, byShowtime: vi.fn(), preLock: vi.fn(), unlock: vi.fn() },
    userApi: { ...actual.userApi, me: vi.fn() },
  };
});

const user = { userId: 3, name: 'Khách', email: 'k@example.com', role: 'ROLE_USER' };
const couple = (seatId: number, col: number): SeatDTO => ({
  seatId, row: 8, col, rowLabel: 'H', colLabel: String(col), status: 'ACTIVE',
  seatType: { seatTypeId: 3, typeName: 'COUPLE', priceMultiplier: 1.8 },
  isLocked: false, isSold: false, occupancyStatus: 'AVAILABLE', price: 180_000,
});

function renderSeats() {
  return renderWithProviders(
    <Routes>
      <Route path="/booking/showtimes/:showtimeId/seats" element={<SeatsPage />} />
      <Route path="/booking/showtimes/:showtimeId/checkout" element={<p>Trang thanh toán</p>} />
    </Routes>,
    { initialEntries: ['/booking/showtimes/7/seats'] },
  );
}

describe('SeatsPage', () => {
  beforeEach(() => {
    tokenStore.set('access', 'refresh', user);
    vi.mocked(userApi.me).mockResolvedValue({ user } as never);
    vi.mocked(seatApi.byShowtime).mockResolvedValue([couple(1, 1), couple(2, 2)]);
    vi.mocked(seatApi.preLock).mockResolvedValue(undefined);
    vi.mocked(seatApi.unlock).mockResolvedValue(undefined);
  });

  it('ghế đôi: giữ, tính tiền, đi tiếp và nhả theo cả cặp', async () => {
    const view = renderSeats();
    fireEvent.click(await screen.findByRole('button', { name: /^Ghế H1-2 — số 1-2 — Đôi — còn trống/ }));
    await waitFor(() => expect(seatApi.preLock).toHaveBeenCalledWith(7, [1, 2]));
    expect(await screen.findByText('Giữ ghế còn')).toBeInTheDocument();
    expect(document.querySelector('.subtotal')).toHaveTextContent('Tạm tính (2 ghế)360.000đ');
    expect(document.querySelectorAll('.seat-chip')).toHaveLength(1);

    // Tải lại trang: ghế vẫn được giữ, không nhả.
    view.unmount();
    expect(seatApi.unlock).not.toHaveBeenCalled();
    expect(counterHoldStore.getAny(3)).toBeNull();
    renderSeats();
    await waitFor(() => expect(document.querySelectorAll('.seat-chip')).toHaveLength(1));

    fireEvent.click(document.querySelector('.seat-chip')!);
    await waitFor(() => expect(seatApi.unlock).toHaveBeenCalledTimes(2));
    expect(seatHoldStore.getAny(3)).toBeNull();
  });

  it('chuyển cả hai ghế của cặp sang bước thanh toán', async () => {
    renderSeats();
    fireEvent.click(await screen.findByRole('button', { name: /^Ghế H1-2/ }));
    const next = screen.getByRole('button', { name: /Tiếp tục/ });
    await waitFor(() => expect(next).toBeEnabled());
    fireEvent.click(next);
    await screen.findByText('Trang thanh toán');
    expect(bookingDraftStore.getFor(7)).toMatchObject({
      seatIds: [1, 2], seatNames: ['H1-2'], estimatedSeatTotal: 360_000,
    });
  });
});
