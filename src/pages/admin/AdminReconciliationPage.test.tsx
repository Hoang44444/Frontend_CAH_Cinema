import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { staffApi } from '@/api/endpoints';
import { renderWithProviders } from '@/test/test-utils';
import AdminReconciliationPage from './AdminReconciliationPage';

vi.mock('@/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/endpoints')>();
  return {
    ...actual,
    staffApi: { ...actual.staffApi, cancellationQuote: vi.fn(), claimRefund: vi.fn() },
  };
});

const TECH = /backend|endpoint|\bAPI\b|\/api\/|\b(GET|POST) |outbox|controller|atomic|\bnet\b|refund|PENDING|FAILED|RETRY|SENT/i;
const visibleText = () =>
  [
    document.body.textContent,
    ...[...document.querySelectorAll('[aria-label],[placeholder],[title]')].flatMap((element) =>
      ['aria-label', 'placeholder', 'title'].map((name) => element.getAttribute(name) ?? ''),
    ),
  ].join('\n');

describe('AdminReconciliationPage', () => {
  beforeEach(() => vi.clearAllMocks());

  it('không lộ chữ kỹ thuật, nói rõ việc trang chưa làm được và bỏ các ô trống', () => {
    renderWithProviders(<AdminReconciliationPage />);

    expect(visibleText()).not.toMatch(TECH);
    expect(
      screen.getByText(
        'Trang này chưa liệt kê được các khoản cần đối soát và email gửi lỗi. Hãy tra theo mã booking hoặc mã hoàn tiền.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('—')).not.toBeInTheDocument();
    expect(screen.queryByText(/Hàng đợi email/)).not.toBeInTheDocument();
  });

  it('tra booking vẫn hiện số tiền, dùng chữ tiếng Việt', async () => {
    vi.mocked(staffApi.cancellationQuote).mockResolvedValue({
      bookingId: 501, showtimeStartTime: '2026-12-25T19:00:00', hoursUntilShowtime: 29, ticketRefundRate: 0.8,
      netSeatAmount: 170_000, netFoodAmount: 50_000, totalRefundAmount: 186_000, canCancel: true, reason: null,
    } as never);
    renderWithProviders(<AdminReconciliationPage />);

    fireEvent.change(screen.getByLabelText('Mã booking'), { target: { value: '501' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tra cứu' }));

    expect(await screen.findByText('Tiền vé sau giảm giá')).toBeInTheDocument();
    expect(screen.getByText('Tiền đồ ăn sau giảm giá')).toBeInTheDocument();
    expect(visibleText()).not.toMatch(TECH);
  });

  it('nhận xử lý theo mã hoàn tiền, trạng thái lạ không hiện mã nội bộ', async () => {
    vi.mocked(staffApi.claimRefund).mockResolvedValue({
      refundId: 11, bookingId: 501, amount: 170_000, status: 'REVIEW_REQUIRED', message: null,
    } as never);
    renderWithProviders(<AdminReconciliationPage />);

    fireEvent.change(screen.getByLabelText('Mã hoàn tiền'), { target: { value: '11' } });
    fireEvent.click(screen.getByRole('button', { name: 'Nhận xử lý' }));

    expect(await screen.findByText(/cần đối soát thủ công với cổng thanh toán/)).toBeInTheDocument();
    expect(screen.getByText('CẦN RÀ SOÁT')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/REVIEW_REQUIRED|refund/i);
    expect(staffApi.claimRefund).toHaveBeenCalledWith(11);
  });
});
