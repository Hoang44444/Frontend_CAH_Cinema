import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { staffApi, userApi } from '@/api/endpoints';
import type { CancellationQuoteDTO, StaffRefundDTO } from '@/api/types';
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
      listRefunds: vi.fn(),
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

const refund = (refundId: number, extra: Partial<StaffRefundDTO> = {}): StaffRefundDTO => ({
  refundId, bookingId: refundId + 1000, amount: 90_000, status: 'REQUESTED', cause: 'SHOWTIME_CANCELLED',
  customerName: `Khách ${refundId}`, actorStaffId: null, actorStaffName: null, claimedAt: null,
  createdAt: '2026-12-24T09:00:00', ...extra,
});
const mine = (refundId: number, extra: Partial<StaffRefundDTO> = {}) =>
  refund(refundId, { status: 'PROCESSING', actorStaffId: 9, actorStaffName: 'Nhân viên A', ...extra });
const claimed = (refundId: number) => ({
  refundId, bookingId: refundId + 1000, status: 'PROCESSING' as const, actorStaffId: 9,
  claimedAt: '2026-12-24T10:00:00', amount: 90_000, message: null,
});
const paidOut = (refundId: number) => ({
  refundId, bookingId: refundId + 1000, status: 'SUCCEEDED' as const, actorStaffId: 9,
  processedAt: '2026-12-24T10:00:00', amount: 90_000, message: null,
});

const row = (refundId: number) => screen.findByRole('button', { name: new RegExp(`^RF-${refundId}\\b`) });
const queryRow = (refundId: number) => screen.queryByRole('button', { name: new RegExp(`^RF-${refundId}\\b`) });
const detail = () => within(screen.getByRole('complementary'));
const payButton = () => screen.queryByRole('button', { name: 'Xác nhận đã chi tiền mặt' });
// Nút "Nhận xử lý" ở phần chi tiết, không tính nút gửi của ô nhập mã.
const claimButton = () =>
  screen.queryAllByRole('button', { name: 'Nhận xử lý' }).find((b) => b.getAttribute('type') !== 'submit');
function claimByCode(code: string) {
  fireEvent.change(screen.getByLabelText('Mã hoàn tiền'), { target: { value: code } });
  fireEvent.submit(screen.getByLabelText('Mã hoàn tiền').closest('form')!);
}

beforeEach(() => {
  tokenStore.set('access', 'refresh', staff);
  vi.mocked(userApi.me).mockResolvedValue({ user: staff } as never);
  vi.mocked(staffApi.listRefunds).mockResolvedValue([]);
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

describe('RefundsPage — danh sách yêu cầu hoàn tiền (STF-29)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('hiện đang tải rồi trống', async () => {
    renderWithProviders(<RefundsPage />);
    expect(screen.getByText('Đang tải yêu cầu hoàn tiền…')).toBeInTheDocument();
    expect(await screen.findByText('Chưa có yêu cầu hoàn tiền nào đang chờ')).toBeInTheDocument();
  });

  it('hiện yêu cầu do quầy khác tạo, lý do bằng tiếng Việt và không lộ mã nội bộ', async () => {
    vi.mocked(staffApi.listRefunds).mockResolvedValue([
      refund(1),
      refund(2, { cause: 'DUPLICATE_CHARGE', customerName: null }),
      refund(3, { cause: 'SOMETHING_NEW' }),
    ]);
    renderWithProviders(<RefundsPage />);
    expect(await row(1)).toHaveTextContent('Khách 1');
    expect(await row(1)).toHaveTextContent('Suất chiếu bị hủy');
    expect(await row(2)).toHaveTextContent('Booking #1002');
    expect(await row(2)).toHaveTextContent('Khách bị trừ tiền hai lần');
    expect(await row(3)).toHaveTextContent('Lý do khác');
    expect(document.body.textContent).not.toMatch(/SHOWTIME_CANCELLED|DUPLICATE_CHARGE|SOMETHING_NEW|endpoint/);
    expect(payButton()).not.toBeInTheDocument();
  });

  it('khoản người khác đang xử lý thì ghi tên và không cho nhận hay chi', async () => {
    vi.mocked(staffApi.listRefunds).mockResolvedValue([
      refund(1, { status: 'PROCESSING', actorStaffId: 5, actorStaffName: 'Trần B' }),
      refund(2, { status: 'PROCESSING', actorStaffId: 6 }),
    ]);
    renderWithProviders(<RefundsPage />);
    expect(await row(1)).toHaveTextContent('Trần B đang xử lý');
    fireEvent.click(await row(1));
    expect(detail().getByText(/Trần B đang xử lý yêu cầu này/)).toBeInTheDocument();
    expect(claimButton()).toBeUndefined();
    expect(payButton()).not.toBeInTheDocument();
    fireEvent.click(await row(2));
    expect(detail().getByText(/Nhân viên khác đang xử lý yêu cầu này/)).toBeInTheDocument();
    expect(claimButton()).toBeUndefined();
    expect(payButton()).not.toBeInTheDocument();
  });

  it('đang xử lý mà chưa rõ người nhận thì cho nhận, không cho chi', async () => {
    vi.mocked(staffApi.listRefunds).mockResolvedValue([refund(1, { status: 'PROCESSING' })]);
    renderWithProviders(<RefundsPage />);
    fireEvent.click(await row(1));
    expect(claimButton()).toBeDefined();
    expect(payButton()).not.toBeInTheDocument();
  });

  it('chi xong thì vẫn hiện kết quả dù khoản đó đã biến khỏi danh sách', async () => {
    vi.mocked(staffApi.listRefunds).mockResolvedValueOnce([mine(1), mine(2)]).mockResolvedValue([mine(2)]);
    vi.mocked(staffApi.confirmCashPayout).mockResolvedValue(paidOut(1));
    const { queryClient } = renderWithProviders(<RefundsPage />);
    fireEvent.click(await row(1));
    fireEvent.click(payButton()!);
    expect(await detail().findByText(/Đã chi 90\.000đ .* RF-1/)).toBeInTheDocument();
    await waitFor(() => expect(staffApi.listRefunds).toHaveBeenCalledTimes(2));
    await act(async () => queryClient.invalidateQueries());
    expect(staffApi.listRefunds).toHaveBeenCalledTimes(3);
    expect(queryRow(1)).not.toBeInTheDocument();
    expect(detail().getByText(/Đã chi 90\.000đ .* RF-1/)).toBeInTheDocument();
    expect(payButton()).not.toBeInTheDocument();
    expect(sessionStorage.setItem).not.toHaveBeenCalled();

    fireEvent.click(await row(2));
    expect(detail().queryByText(/Đã chi 90\.000đ/)).not.toBeInTheDocument();
    expect(payButton()).toBeInTheDocument();
  });

  it('khoản đang chọn bị quầy khác chi thì báo không còn chờ, không tự nhảy sang khoản khác', async () => {
    vi.mocked(staffApi.listRefunds).mockResolvedValueOnce([mine(1), mine(2)]).mockResolvedValue([mine(2)]);
    const { queryClient } = renderWithProviders(<RefundsPage />);
    fireEvent.click(await row(1));
    await act(async () => queryClient.invalidateQueries());
    expect(await detail().findByText('Yêu cầu RF-1 không còn chờ xử lý')).toBeInTheDocument();
    expect(payButton()).not.toBeInTheDocument();
    expect(await row(2)).toHaveAttribute('data-selected', 'false');
  });

  it('tự tải lại sau mỗi 15 giây', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(staffApi.listRefunds).mockResolvedValueOnce([]).mockResolvedValue([refund(4)]);
    renderWithProviders(<RefundsPage />);
    await screen.findByText('Chưa có yêu cầu hoàn tiền nào đang chờ');
    await act(async () => vi.advanceTimersByTimeAsync(15_000));
    expect(await row(4)).toBeInTheDocument();
  });

  it('danh sách lỗi thì có nút thử lại và vẫn nhập mã để nhận xử lý rồi chi được', async () => {
    vi.mocked(staffApi.listRefunds).mockRejectedValue(
      new ApiError(404, 'No static resource api/v1/staff/refunds.', 'RESOURCE_NOT_FOUND', null),
    );
    vi.mocked(staffApi.claimRefund).mockResolvedValue(claimed(8));
    vi.mocked(staffApi.confirmCashPayout).mockResolvedValue(paidOut(8));
    renderWithProviders(<RefundsPage />);
    expect(await screen.findByText(/Không tải được danh sách yêu cầu hoàn tiền/)).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/api\/v1|RESOURCE_NOT_FOUND/);
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => expect(staffApi.listRefunds).toHaveBeenCalledTimes(2));

    claimByCode('8');
    expect(await detail().findByText('RF-8 · #BK-1008')).toBeInTheDocument();
    fireEvent.click(payButton()!);
    expect(await detail().findByText(/Đã chi 90\.000đ .* RF-8/)).toBeInTheDocument();
    expect(staffApi.confirmCashPayout).toHaveBeenCalledWith(8);
  });

  it('tải lại nền bị lỗi thì giữ danh sách cũ và cho thử lại', async () => {
    vi.mocked(staffApi.listRefunds).mockResolvedValueOnce([refund(1)]).mockRejectedValueOnce(new TypeError('x'));
    vi.mocked(staffApi.listRefunds).mockResolvedValue([refund(1), refund(2)]);
    const { queryClient } = renderWithProviders(<RefundsPage />);
    await row(1);
    await act(async () => queryClient.invalidateQueries());
    expect(await screen.findByText(/Chưa làm mới được danh sách/)).toBeInTheDocument();
    expect(await row(1)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await row(2)).toBeInTheDocument();
    expect(screen.queryByText(/Chưa làm mới được danh sách/)).not.toBeInTheDocument();
  });

  it('nhận xử lý từ một dòng thì chi được ngay, giữ tên khách, rồi tải lại danh sách', async () => {
    vi.mocked(staffApi.listRefunds).mockResolvedValueOnce([refund(1)]).mockReturnValue(new Promise(() => {}));
    vi.mocked(staffApi.claimRefund).mockResolvedValue(claimed(1));
    renderWithProviders(<RefundsPage />);
    fireEvent.click(await row(1));
    fireEvent.click(claimButton()!);
    expect(await screen.findByRole('button', { name: 'Xác nhận đã chi tiền mặt' })).toBeInTheDocument();
    expect(await row(1)).toHaveTextContent('Khách 1');
    await waitFor(() => expect(staffApi.listRefunds).toHaveBeenCalledTimes(2));
  });

  it('nhận xử lý thất bại vì người khác đã nhận thì tải lại và hiện tên người đó', async () => {
    vi.mocked(staffApi.listRefunds)
      .mockResolvedValueOnce([refund(1)])
      .mockResolvedValue([refund(1, { status: 'PROCESSING', actorStaffId: 5, actorStaffName: 'Trần B' })]);
    vi.mocked(staffApi.claimRefund).mockRejectedValue(
      new ApiError(409, 'Yêu cầu đã có người nhận', 'REFUND_ALREADY_CLAIMED', null),
    );
    renderWithProviders(<RefundsPage />);
    fireEvent.click(await row(1));
    fireEvent.click(claimButton()!);
    expect(await detail().findByText(/Trần B đang xử lý yêu cầu này/)).toBeInTheDocument();
    expect(claimButton()).toBeUndefined();
  });

  it('chi lỗi thì cũng tải lại danh sách', async () => {
    vi.mocked(staffApi.listRefunds)
      .mockResolvedValueOnce([mine(1)])
      .mockResolvedValue([refund(1, { status: 'PROCESSING', actorStaffId: 5, actorStaffName: 'Trần B' })]);
    vi.mocked(staffApi.confirmCashPayout).mockRejectedValue(
      new ApiError(409, 'Không phải người đã nhận', 'REFUND_STAFF_MISMATCH', null),
    );
    renderWithProviders(<RefundsPage />);
    fireEvent.click(await row(1));
    fireEvent.click(payButton()!);
    expect(await detail().findByText(/Trần B đang xử lý yêu cầu này/)).toBeInTheDocument();
    expect(payButton()).not.toBeInTheDocument();
  });

  it('nhận theo mã mà đã bấm sang dòng khác thì không kéo màn hình đi', async () => {
    vi.mocked(staffApi.listRefunds).mockResolvedValue([mine(1), mine(2)]);
    let done: () => void = () => {};
    vi.mocked(staffApi.claimRefund).mockReturnValue(new Promise((resolve) => { done = () => resolve(claimed(8)); }));
    renderWithProviders(<RefundsPage />);
    fireEvent.click(await row(1));
    claimByCode('8');
    await waitFor(() => expect(payButton()).toBeDisabled());
    fireEvent.click(await row(2));
    await act(async () => done());
    expect(detail().getByText('RF-2 · #BK-1002')).toBeInTheDocument();
  });

  it('hủy xong thì chọn ngay yêu cầu mới, chưa cần danh sách tải lại', async () => {
    vi.mocked(staffApi.listRefunds).mockResolvedValueOnce([mine(1)]).mockReturnValue(new Promise(() => {}));
    renderWithProviders(<RefundsPage />);
    fireEvent.click(await row(1));
    await openConfirm();
    fireEvent.click(confirmButton());
    expect(await detail().findByText('RF-77 · #BK-20431')).toBeInTheDocument();
    expect(await row(77)).toHaveAttribute('data-selected', 'true');
    expect(claimButton()).toBeDefined();
    await waitFor(() => expect(staffApi.listRefunds).toHaveBeenCalledTimes(2));
  });

  it('hủy xong mà danh sách đang lỗi thì yêu cầu mới vẫn hiện', async () => {
    vi.mocked(staffApi.listRefunds).mockRejectedValue(new Error('hỏng'));
    renderWithProviders(<RefundsPage />);
    await openConfirm();
    fireEvent.click(confirmButton());
    expect(await detail().findByText('RF-77 · #BK-20431')).toBeInTheDocument();
    expect(claimButton()).toBeDefined();
  });

  it('hoàn tiền online cần rà soát thì hướng dẫn sang đối soát, không hiện mã trạng thái', async () => {
    vi.mocked(staffApi.cancelBooking).mockResolvedValue(cancelled({ refundStatus: 'REVIEW_REQUIRED' }));
    renderWithProviders(<RefundsPage />);
    await openConfirm();
    fireEvent.click(confirmButton());
    expect(await detail().findByText(/cần đối soát thủ công/)).toBeInTheDocument();
    expect(detail().getByText('CẦN RÀ SOÁT')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('REVIEW_REQUIRED');
    expect(claimButton()).toBeUndefined();
    expect(queryRow(77)).not.toBeInTheDocument();
  });
});
