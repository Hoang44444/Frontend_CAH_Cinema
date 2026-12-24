import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { bookingApi, cinemaApi, foodApi, seatApi, showtimeApi, staffApi, userApi } from '@/api/endpoints';
import type { SeatDTO } from '@/api/types';
import { ApiError, tokenStore } from '@/lib/http';
import { isoDateTime } from '@/lib/format';
import { counterHoldStore, seatHoldStore } from '@/store/seatHold';
import { renderWithProviders } from '@/test/test-utils';
import CounterPage from './CounterPage';

vi.mock('@/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/endpoints')>();
  return {
    ...actual,
    cinemaApi: { ...actual.cinemaApi, list: vi.fn() },
    showtimeApi: { ...actual.showtimeApi, byCinema: vi.fn() },
    foodApi: { ...actual.foodApi, list: vi.fn() },
    seatApi: { ...actual.seatApi, byShowtime: vi.fn(), preLock: vi.fn(), unlock: vi.fn() },
    staffApi: { ...actual.staffApi, createBooking: vi.fn(), confirmPayment: vi.fn(), lookupCustomer: vi.fn() },
    bookingApi: { ...actual.bookingApi, status: vi.fn(), vnpayPay: vi.fn(), momoPay: vi.fn() },
    userApi: { ...actual.userApi, me: vi.fn() },
  };
});

const staff = { userId: 9, name: 'Nhân viên', email: 'nv@example.com', role: 'ROLE_STAFF' };
const makeSeat = (seatId: number, col: number, extra: Partial<SeatDTO> = {}): SeatDTO => ({
  seatId, row: 2, col, rowLabel: 'B', colLabel: String(col), status: 'ACTIVE',
  seatType: { seatTypeId: 1, typeName: 'NORMAL', priceMultiplier: 1 },
  isLocked: false, isSold: false, occupancyStatus: 'AVAILABLE', ...extra,
});
const show = (showtimeId: number, startTime: string) => ({
  showtimeId, startTime, endTime: startTime, roomName: `Phòng ${showtimeId}`, format: '3D', basePrice: 100_000, status: 'AVAILABLE',
});
const booking = (bookingId = 55) => ({
  bookingId, status: 'PENDING', expiresAt: isoDateTime(new Date(Date.now() + 15 * 60_000)),
  seatSubtotal: 118_000, foodSubtotal: 0, discountAmount: 0, lateDiscountAmount: 0, voucherDiscountAmount: 0, totalAmount: 118_000,
});

const seatButton = (name: string) => screen.findByRole('button', { name: new RegExp(`^Ghế ${name} — `) });
const createButton = () => screen.getByRole('button', { name: /^Tạo đơn & / });
const due = () => document.querySelector('.counter-total__due');

async function pick(name: string) {
  fireEvent.click(await seatButton(name));
  await waitFor(() => expect(createButton()).toBeEnabled());
}

describe('CounterPage', () => {
  beforeEach(() => {
    tokenStore.set('access', 'refresh', staff);
    vi.mocked(userApi.me).mockResolvedValue({ user: staff } as never);
    vi.mocked(cinemaApi.list).mockResolvedValue([{ cinemaId: 1, name: 'Rạp 1' }] as never);
    vi.mocked(showtimeApi.byCinema).mockResolvedValue([
      // Thứ Tư, 13h: chỉ còn hệ số 3D.
      { movie: { title: 'Phim A' }, showtimes: [show(7, '2026-12-23T13:00:00'), show(8, '2026-12-23T15:00:00')] },
    ] as never);
    vi.mocked(foodApi.list).mockResolvedValue([{ foodId: 1, name: 'Combo', price: 50_000 }] as never);
    vi.mocked(seatApi.byShowtime).mockResolvedValue([makeSeat(1, 2, { price: 118_000 }), makeSeat(2, 3)]);
    vi.mocked(seatApi.preLock).mockResolvedValue(undefined);
    vi.mocked(seatApi.unlock).mockResolvedValue(undefined);
    vi.mocked(staffApi.createBooking).mockResolvedValue(booking() as never);
    vi.mocked(staffApi.confirmPayment).mockResolvedValue({ bookingId: 55, status: 'PAID' });
    vi.mocked(bookingApi.status).mockResolvedValue({ bookingId: 55, status: 'PENDING' });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('giữ từng ghế mới chọn, bỏ chọn thì nhả, giá theo price rồi mới tới ước tính', async () => {
    renderWithProviders(<CounterPage />);
    await pick('B2');
    expect(seatApi.preLock).toHaveBeenLastCalledWith(7, [1]);
    expect(screen.getByText('Giữ ghế còn')).toBeInTheDocument();
    expect(due()).toHaveTextContent('118.000đ');
    await pick('B3');
    expect(seatApi.preLock).toHaveBeenLastCalledWith(7, [2]);
    expect(due()).toHaveTextContent('238.000đ');
    expect(counterHoldStore.getAny(9)?.seats).toHaveLength(2);
    expect(seatHoldStore.getAny(9)).toBeNull();

    fireEvent.click(await seatButton('B2'));
    await waitFor(() => expect(seatApi.unlock).toHaveBeenCalledWith(1, 7));
    expect(due()).toHaveTextContent('120.000đ');
  });

  it('đang giữ thì không bấm thêm được; giữ hỏng thì bỏ chọn và tải lại', async () => {
    let fail: (error: Error) => void = () => {};
    vi.mocked(seatApi.preLock).mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    renderWithProviders(<CounterPage />);
    const first = await seatButton('B2');
    first.click();
    first.click();
    await waitFor(() => expect(first).toBeDisabled());
    expect(createButton()).toBeDisabled();
    expect(seatApi.preLock).toHaveBeenCalledTimes(1);

    const loads = vi.mocked(seatApi.byShowtime).mock.calls.length;
    await act(async () => fail(new ApiError(400, 'Ghế đang được người khác giữ', 'SEAT_ALREADY_BOOKED', null)));
    expect(screen.getByText('Ghế đang được người khác giữ')).toBeInTheDocument();
    expect(due()).toHaveTextContent('0đ');
    await waitFor(() => expect(vi.mocked(seatApi.byShowtime).mock.calls.length).toBeGreaterThan(loads));
    expect(seatApi.unlock).not.toHaveBeenCalled();
  });

  it('đổi suất và rời trang đều nhả ghế, kể cả ghế còn đang giữ dở', async () => {
    const view = renderWithProviders(<CounterPage />);
    await pick('B2');
    fireEvent.click(screen.getByText('Phòng 8 · 3D'));
    await waitFor(() => expect(seatApi.unlock).toHaveBeenCalledWith(1, 7));
    expect(createButton()).toBeDisabled();

    let done: () => void = () => {};
    vi.mocked(seatApi.preLock).mockReturnValueOnce(new Promise((resolve) => { done = () => resolve(undefined); }));
    fireEvent.click(await seatButton('B3'));
    view.unmount();
    vi.mocked(seatApi.unlock).mockClear();
    await act(async () => done());
    expect(seatApi.unlock).toHaveBeenCalledWith(2, 8);
  });

  it('tải lại trang thì nhả ghế lần trước còn sót', async () => {
    counterHoldStore.save({ showtimeId: 7, userId: 9, seats: [makeSeat(4, 5)], expiresAt: Date.now() + 60_000 });
    renderWithProviders(<CounterPage />);
    await waitFor(() => expect(seatApi.unlock).toHaveBeenCalledWith(4, 7));
    expect(counterHoldStore.getAny(9)).toBeNull();
  });

  it('hết 5 phút thì bỏ chọn, nhả ghế và báo', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    renderWithProviders(<CounterPage />);
    await pick('B2');
    await act(async () => vi.advanceTimersByTimeAsync(5 * 60_000 + 1000));
    expect(screen.getByText('Hết thời gian giữ ghế. Vui lòng chọn lại.')).toBeInTheDocument();
    expect(seatApi.unlock).toHaveBeenCalledWith(1, 7);
    expect(createButton()).toBeDisabled();
  });

  it('bán tiền mặt xong thì không nhả ghế của đơn', async () => {
    const view = renderWithProviders(<CounterPage />);
    await pick('B2');
    fireEvent.click(createButton());
    expect(await screen.findByText('Đã thu 118.000đ — booking #55 đã thanh toán.')).toBeInTheDocument();
    view.unmount();
    expect(seatApi.unlock).not.toHaveBeenCalled();
  });

  it('tạo đơn lỗi thì nhả ghế và bỏ chọn', async () => {
    vi.mocked(staffApi.createBooking).mockRejectedValue(new Error('hỏng'));
    renderWithProviders(<CounterPage />);
    await pick('B2');
    fireEvent.click(createButton());
    await screen.findByText('hỏng');
    expect(seatApi.unlock).toHaveBeenCalledWith(1, 7);
    await waitFor(() => expect(createButton()).toBeDisabled());
  });

  it('thu tiền lỗi thì khóa đơn và thu lại đúng đơn đó', async () => {
    vi.mocked(staffApi.confirmPayment).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    renderWithProviders(<CounterPage />);
    await pick('B2');
    fireEvent.click(createButton());
    await screen.findByText(/Đơn #55 đã tạo nhưng chưa ghi nhận/);
    expect(await seatButton('B2')).toBeDisabled();
    expect(await screen.findByRole('button', { name: 'Thêm Combo' })).toBeDisabled();
    expect(screen.getByLabelText('Tên khách')).toBeDisabled();

    fireEvent.click(createButton());
    await screen.findByText(/Đã thu 118.000đ/);
    expect(staffApi.createBooking).toHaveBeenCalledTimes(1);
    const calls = vi.mocked(staffApi.confirmPayment).mock.calls;
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual(calls[0]);
    expect(seatApi.unlock).not.toHaveBeenCalled();
  });

  it('rời quầy rồi quay lại vẫn thu tiếp được đơn đang dở và đơn chờ quét mã', async () => {
    vi.mocked(bookingApi.vnpayPay).mockResolvedValue({ payUrl: 'https://vnpay.test/pay' });
    vi.mocked(staffApi.createBooking).mockResolvedValueOnce(booking(54) as never);
    vi.mocked(staffApi.confirmPayment).mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const view = renderWithProviders(<CounterPage />);
    await pick('B2');
    fireEvent.click(screen.getByRole('button', { name: 'VNPay QR' }));
    fireEvent.click(createButton());
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Đóng' }));
    fireEvent.click(screen.getByRole('button', { name: 'Tiền mặt' }));
    await pick('B3');
    fireEvent.click(createButton());
    await screen.findByText(/Đơn #55 đã tạo nhưng/);
    view.unmount();

    renderWithProviders(<CounterPage />);
    expect(screen.getByText(/Đơn #54 .* chờ khách trả/)).toBeInTheDocument();
    await waitFor(() => expect(createButton()).toBeEnabled());
    fireEvent.click(createButton());
    await screen.findByText(/booking #55 đã thanh toán/);
    expect(staffApi.createBooking).toHaveBeenCalledTimes(2);
    expect(vi.mocked(staffApi.confirmPayment).mock.calls.map(([id]) => id)).toEqual([55, 55]);
  });

  it('bỏ đơn chưa thu thì nhả ghế; đơn thật ra đã thu thì báo đã thu', async () => {
    vi.mocked(staffApi.confirmPayment).mockRejectedValue(new TypeError('Failed to fetch'));
    renderWithProviders(<CounterPage />);
    await pick('B2');
    fireEvent.click(createButton());
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ đơn này' }));
    await screen.findByText(/Đã bỏ đơn #55/);
    expect(seatApi.unlock).toHaveBeenCalledWith(1, 7);
    expect(screen.getByLabelText('Tên khách')).toBeEnabled();

    vi.mocked(seatApi.unlock).mockClear();
    vi.mocked(bookingApi.status).mockResolvedValue({ bookingId: 55, status: 'PAID' });
    await pick('B2');
    fireEvent.click(createButton());
    fireEvent.click(await screen.findByRole('button', { name: 'Bỏ đơn này' }));
    await screen.findByText(/Đã thu 118.000đ/);
    expect(seatApi.unlock).not.toHaveBeenCalled();
  });

  it('đơn hết hạn lúc thu lại thì mở khóa để tạo đơn mới', async () => {
    vi.mocked(staffApi.confirmPayment).mockRejectedValue(new ApiError(409, 'Đơn đã hết hạn', 'BOOKING_EXPIRED', null));
    renderWithProviders(<CounterPage />);
    await pick('B2');
    fireEvent.click(createButton());
    await screen.findByText('Đơn đã hết hạn');
    await waitFor(() => expect(screen.getByLabelText('Tên khách')).toBeEnabled());
    expect(screen.queryByText(/chưa ghi nhận/)).not.toBeInTheDocument();
  });

  it('VNPay: hiện mã từ payUrl rồi báo khi khách đã trả', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(bookingApi.vnpayPay).mockResolvedValue({ payUrl: 'https://vnpay.test/pay?x=1' });
    renderWithProviders(<CounterPage />);
    await pick('B2');
    fireEvent.click(screen.getByRole('button', { name: 'VNPay QR' }));
    fireEvent.click(createButton());
    expect(await screen.findByTitle('Mã thanh toán VNPay cho đơn #55')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Mở trang thanh toán' })).toHaveAttribute('href', 'https://vnpay.test/pay?x=1');
    expect(screen.getByRole('dialog')).toHaveTextContent('118.000đ');
    expect(staffApi.confirmPayment).not.toHaveBeenCalled();

    vi.mocked(bookingApi.status).mockResolvedValue({ bookingId: 55, status: 'PAID' });
    await act(async () => vi.advanceTimersByTimeAsync(3500));
    expect(await screen.findByText('Khách đã thanh toán. Đơn hoàn tất.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Xong' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByText(/chờ khách trả/)).not.toBeInTheDocument();
  });

  it('MoMo: lấy mã lỗi thì thử lại đúng đơn, đóng hộp thoại vẫn mở lại được', async () => {
    vi.mocked(bookingApi.momoPay)
      .mockRejectedValueOnce(new Error('Cổng lỗi'))
      .mockResolvedValue({ qrCodeUrl: 'momo://qr', payUrl: 'https://momo.test/pay' });
    renderWithProviders(<CounterPage />);
    await pick('B2');
    fireEvent.click(screen.getByRole('button', { name: 'MoMo' }));
    fireEvent.click(createButton());
    await screen.findByText('Cổng lỗi');
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByTitle('Mã thanh toán MoMo cho đơn #55')).toBeInTheDocument();
    expect(vi.mocked(bookingApi.momoPay).mock.calls.map(([id]) => id)).toEqual([55, 55]);
    expect(staffApi.createBooking).toHaveBeenCalledTimes(1);

    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Đóng' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hiện mã' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('SĐT hoặc email sai định dạng thì báo ngay tại ô và không tạo đơn', async () => {
    renderWithProviders(<CounterPage />);
    await pick('B2');
    const phone = screen.getByLabelText('Số điện thoại');
    const email = screen.getByLabelText('Email nhận vé');
    fireEvent.change(phone, { target: { value: '09abc' } });
    fireEvent.change(email, { target: { value: 'khach@' } });
    fireEvent.click(createButton());
    expect(phone).toHaveAttribute('aria-invalid', 'true');
    expect(phone).toHaveAccessibleDescription('Số điện thoại phải gồm 9–11 chữ số.');
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(email).toHaveAccessibleDescription('Email không đúng định dạng.');
    expect(staffApi.createBooking).not.toHaveBeenCalled();

    // Sửa ô nào thì lỗi ô đó tự hết; còn một ô sai thì vẫn chưa gửi.
    fireEvent.change(phone, { target: { value: '0901234567' } });
    expect(phone).not.toHaveAttribute('aria-invalid');
    expect(screen.queryByText('Số điện thoại phải gồm 9–11 chữ số.')).not.toBeInTheDocument();
    fireEvent.click(createButton());
    expect(email).toHaveFocus();
    expect(staffApi.createBooking).not.toHaveBeenCalled();

    fireEvent.change(email, { target: { value: 'khach@test.local' } });
    expect(screen.queryByText('Email không đúng định dạng.')).not.toBeInTheDocument();
    fireEvent.click(createButton());
    await screen.findByText(/Đã thu 118.000đ/);
    expect(staffApi.createBooking).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['bỏ trống', '', '', null],
    ['chỉ có khoảng trắng', '   ', '   ', null],
    ['SĐT có dấu cách, dấu chấm', ' 0901 234.567 ', '', '0901234567'],
  ])('SĐT và email %s vẫn tạo được đơn', async (_, phone, email, sentPhone) => {
    renderWithProviders(<CounterPage />);
    await pick('B2');
    fireEvent.change(screen.getByLabelText('Số điện thoại'), { target: { value: phone } });
    fireEvent.change(screen.getByLabelText('Email nhận vé'), { target: { value: email } });
    fireEvent.click(createButton());
    await screen.findByText(/Đã thu 118.000đ/);
    expect(staffApi.createBooking).toHaveBeenCalledWith(
      expect.objectContaining({ contactPhone: sentPhone, contactEmail: null }),
    );
  });

  it('ô khách vãng lai đang sai không chặn đơn của thành viên', async () => {
    vi.mocked(staffApi.lookupCustomer).mockResolvedValue({
      userId: 3, name: 'Thành Viên', email: 'tv@test.local', phone: '0900000000', rankLevel: 'GOLD',
    } as never);
    renderWithProviders(<CounterPage />);
    await pick('B2');
    fireEvent.change(screen.getByLabelText('Số điện thoại'), { target: { value: 'abc' } });
    fireEvent.click(createButton());
    fireEvent.click(screen.getByRole('tab', { name: 'Thành viên' }));
    fireEvent.change(screen.getByLabelText('Email khách thành viên'), { target: { value: 'tv@test.local' } });
    fireEvent.click(screen.getByRole('button', { name: 'Tìm' }));
    await screen.findByText('Thành Viên');
    fireEvent.click(createButton());
    await screen.findByText(/Đã thu 118.000đ/);
    expect(staffApi.createBooking).toHaveBeenCalledWith(
      expect.objectContaining({ customerType: 'REGISTERED', customerId: 3, contactPhone: '0900000000' }),
    );
  });
});
