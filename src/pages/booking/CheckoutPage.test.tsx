import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { Route, Routes } from 'react-router-dom';
import { bookingApi, foodApi, voucherApi } from '@/api/endpoints';
import { bookingDraftStore } from '@/store/bookingDraft';
import { renderWithProviders } from '@/test/test-utils';
import CheckoutPage from './CheckoutPage';

vi.mock('@/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/endpoints')>();
  return {
    ...actual,
    foodApi: { ...actual.foodApi, list: vi.fn() },
    voucherApi: { ...actual.voucherApi, mine: vi.fn() },
    bookingApi: { ...actual.bookingApi, create: vi.fn(), stripePay: vi.fn() },
  };
});

function renderCheckout() {
  renderWithProviders(
    <Routes>
      <Route path="/booking/showtimes/:showtimeId/checkout" element={<CheckoutPage />} />
    </Routes>,
    { initialEntries: ['/booking/showtimes/7/checkout'] },
  );
}

describe('CheckoutPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    sessionStorage.clear();
    bookingDraftStore.save({ showtimeId: 7, seatIds: [1], seatNames: ['B1'], estimatedSeatTotal: 80_000, context: null });
    vi.mocked(foodApi.list).mockResolvedValue([
      { foodId: 1, name: 'Combo', price: 100_000, category: 'Combo' },
    ] as never);
    vi.mocked(voucherApi.mine).mockResolvedValue([
      {
        voucherId: 5, code: 'GIAM50', type: 'FIXED_AMOUNT', value: 50_000, minOrderValue: 150_000, quantity: 10,
        usedCount: 0, isActive: true, isDeleted: false, startAt: '2020-01-01T00:00:00', expiredAt: '2099-01-01T00:00:00',
      },
    ] as never);
  });

  it('bỏ voucher khi đơn tụt dưới mức tối thiểu', async () => {
    renderCheckout();
    fireEvent.click(await screen.findByRole('button', { name: 'Thêm Combo' }));
    fireEvent.click(await screen.findByRole('button', { name: /GIAM50/ }));
    expect(screen.getByText('Đang áp dụng')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Bớt Combo' }));
    expect(await screen.findByText('Không đủ điều kiện')).toBeInTheDocument();
    expect(screen.getByText('Voucher (chưa chọn)')).toBeInTheDocument();
    expect(document.querySelector('.summary__grand')).toHaveTextContent('80.000đ');
    expect(screen.getByText(/Đã bỏ voucher GIAM50/)).toBeInTheDocument();

    // Thêm món lại không tự áp dụng voucher cũ.
    fireEvent.click(screen.getByRole('button', { name: 'Thêm Combo' }));
    expect(screen.queryByText('Đang áp dụng')).not.toBeInTheDocument();
  });

  it('bấm thanh toán liên tiếp chỉ tạo một booking, lỗi thì bấm lại được', async () => {
    vi.mocked(bookingApi.create).mockRejectedValue(new Error('hỏng'));
    renderCheckout();
    const pay = await screen.findByRole('button', { name: /Thanh toán qua Stripe/ });
    for (let i = 0; i < 3; i++) pay.click();
    await waitFor(() => expect(bookingApi.create).toHaveBeenCalledTimes(1));
    await screen.findByText('hỏng');
    await waitFor(() => expect(pay).toBeEnabled());
    fireEvent.click(pay);
    await waitFor(() => expect(bookingApi.create).toHaveBeenCalledTimes(2));
  });
});
