import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { staffApi, userApi } from '@/api/endpoints';
import type { CancellationQuoteDTO } from '@/api/types';
import { ApiError, tokenStore } from '@/lib/http';
import { renderWithProviders } from '@/test/test-utils';
import RefundsPage from './RefundsPage';

vi.mock('@/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/endpoints')>();
  return {
    ...actual,
    staffApi: {
      ...actual.staffApi,
      cancellationQuote: vi.fn(),
      cancelBooking: vi.fn(),
      claimRefund: vi.fn(),
      confirmCashPayout: vi.fn(),
    },
    userApi: { ...actual.userApi, me: vi.fn() },
  };
});

const staff = { userId: 9, name: 'Nhân viên A', email: 'nv@example.com', role: 'ROLE_STAFF' };
const quote = (extra: Partial<CancellationQuoteDTO> = {}): CancellationQuoteDTO => ({
  bookingId: 20431, showtimeStartTime: '2026-12-25T19:00:00', quoteTime: '2026-12-24T10:00:00', hoursUntilShowtime: 33,
  ticketRefundRate: 1, netSeatAmount: 118_000, ticketRefundAmount: 118_000, netFoodAmount: 0, foodRefundAmount: 0,
  totalRefundAmount: 118_000, retainedAmount: 0, canCancel: true, reason: null, quoteToken: 'tok-1', ...extra,
});
const cancelled = (extra = {}) => ({
  bookingId: 20431, status: 'CANCELLED' as const, cancelledAt: '2026-12-24T10:00:00', refundId: 77, refundAmount: 118_000,
  retainedAmount: 0, refundStatus: 'REQUESTED' as const, paymentMethod: 'CASH' as const, message: null, ...extra,
});

beforeEach(() => {
  tokenStore.set('access', 'refresh', staff);
  vi.mocked(userApi.me).mockResolvedValue({ user: staff } as never);
  vi.mocked(staffApi.cancellationQuote).mockResolvedValue(quote());
  vi.mocked(staffApi.cancelBooking).mockResolvedValue(cancelled());
});

async function getQuote() {
  fireEvent.change(screen.getByLabelText('Mã booking'), { target: { value: '20431' } });
  fireEvent.click(screen.getByRole('button', { name: 'Báo giá hủy' }));
  return screen.findByRole('button', { name: 'Hủy booking & tạo yêu cầu hoàn tiền' });
}

async function openConfirm() {
  fireEvent.click(await getQuote());
  return screen.getByRole('dialog');
}

const confirmButton = () => within(screen.getByRole('dialog')).getByRole('button', { name: 'Xác nhận hủy' });

describe('RefundsPage — xác nhận hủy (STF-27)', () => {
  it('bấm hủy thì hỏi xác nhận, nêu mã booking và số tiền hoàn; quay lại thì không hủy', async () => {
    renderWithProviders(<RefundsPage />);
    const dialog = await openConfirm();
    expect(dialog).toHaveTextContent('#BK-20431');
    expect(dialog).toHaveTextContent('118.000đ');
    expect(staffApi.cancelBooking).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Quay lại' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(staffApi.cancelBooking).not.toHaveBeenCalled();
  });

  it('xác nhận thì gửi đúng báo giá, bấm hai lần chỉ gửi một lần, đang gửi thì không đóng được', async () => {
    let done: () => void = () => {};
    vi.mocked(staffApi.cancelBooking).mockReturnValue(
      new Promise((resolve) => { done = () => resolve(cancelled()); }),
    );
    renderWithProviders(<RefundsPage />);
    await openConfirm();
    const confirm = confirmButton();
    fireEvent.click(confirm);
    fireEvent.click(confirm);
    await waitFor(() => expect(confirm).toBeDisabled());
    fireEvent.keyDown(window, { key: 'Escape' });
    fireEvent.click(document.querySelector('.modal__scrim')!);
    expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Quay lại' })).toBeDisabled();
    expect(staffApi.cancelBooking).toHaveBeenCalledTimes(1);
    expect(staffApi.cancelBooking).toHaveBeenCalledWith(20431, { quoteToken: 'tok-1', reason: 'Hủy tại quầy' });

    await act(async () => done());
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('báo giá hết hạn thì bỏ báo giá cũ và yêu cầu lấy lại', async () => {
    vi.mocked(staffApi.cancelBooking).mockRejectedValue(
      new ApiError(409, 'Báo giá đã thay đổi', 'QUOTE_EXPIRED_OR_CHANGED', null),
    );
    renderWithProviders(<RefundsPage />);
    await openConfirm();
    fireEvent.click(confirmButton());
    expect(await screen.findByText(/Báo giá đã thay đổi.*Bấm “Báo giá hủy”/)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Hủy booking & tạo yêu cầu hoàn tiền' })).not.toBeInTheDocument();
  });

  it('lỗi khác thì báo lỗi và vẫn mở lại để thử tiếp được', async () => {
    vi.mocked(staffApi.cancelBooking).mockRejectedValueOnce(new ApiError(400, 'Không hủy được lúc này', null, null));
    renderWithProviders(<RefundsPage />);
    await openConfirm();
    fireEvent.click(confirmButton());
    expect(await screen.findByText('Không hủy được lúc này')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Hủy booking & tạo yêu cầu hoàn tiền' }));
    fireEvent.click(confirmButton());
    await waitFor(() => expect(staffApi.cancelBooking).toHaveBeenCalledTimes(2));
  });

  it('số tiền hoàn bằng 0 thì nói rõ là không hoàn tiền', async () => {
    vi.mocked(staffApi.cancellationQuote).mockResolvedValue(quote({ totalRefundAmount: 0, ticketRefundAmount: 0 }));
    renderWithProviders(<RefundsPage />);
    expect(await openConfirm()).toHaveTextContent('Khách không được hoàn tiền (0đ)');
  });
});
