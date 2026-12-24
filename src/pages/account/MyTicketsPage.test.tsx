import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { renderWithProviders } from '@/test/test-utils';
import type { FullInvoiceDTO, Page } from '@/api/types';
import { userApi } from '@/api/endpoints';
import MyTicketsPage from './MyTicketsPage';

vi.mock('@/api/endpoints', () => ({
  bookingApi: { tickets: vi.fn().mockResolvedValue([]) },
  userApi: { me: vi.fn(), bookings: vi.fn() },
}));

const invoice = (bookingId: number, extra: Partial<FullInvoiceDTO> = {}): FullInvoiceDTO => ({
  bookingId,
  bookingStatus: 'PAID',
  paymentMethod: 'STRIPE',
  discountAmount: 0,
  totalPrice: 90000,
  refundAmount: null,
  refundStatus: null,
  bookingCreatedAt: '2026-12-01T10:00:00',
  voucherCode: null,
  showtimeId: 1,
  movieFormat: '2D',
  startTime: '2099-12-30T19:30:00',
  endTime: null,
  movieId: 1,
  movieTitle: `Phim ${bookingId}`,
  moviePosterUrl: null,
  cinemaName: 'Movix',
  roomName: 'P1',
  foodTotalPrice: 0,
  seats: [],
  foods: [],
  ...extra,
});

/** Serves `all` the way the backend pages it. */
function serve(all: FullInvoiceDTO[], size = 10) {
  vi.mocked(userApi.bookings).mockImplementation(async ({ page = 0 } = {}) => {
    const content = all.slice(page * size, (page + 1) * size);
    const totalPages = Math.ceil(all.length / size);
    return {
      content,
      totalElements: all.length,
      totalPages,
      number: page,
      size,
      first: page === 0,
      last: page >= totalPages - 1,
      empty: content.length === 0,
    } satisfies Page<FullInvoiceDTO>;
  });
}

const rows = (container: HTMLElement) => container.querySelectorAll('.booking-row').length;

describe('MyTicketsPage', () => {
  beforeEach(() => vi.clearAllMocks());

  it('hiện toàn bộ vé, tải thêm theo trang (DEF-UI-62)', async () => {
    serve(Array.from({ length: 12 }, (_, i) => invoice(100 - i)));
    const { container } = renderWithProviders(<MyTicketsPage />);

    const more = await screen.findByRole('button', { name: /Tải thêm/ });
    expect(rows(container)).toBe(10);

    fireEvent.click(more);
    await waitFor(() => expect(rows(container)).toBe(12));
    expect(screen.queryByRole('button', { name: /Tải thêm/ })).not.toBeInTheDocument();
  });

  it('bộ lọc tự tìm ở các trang sau khi trang đã tải không có vé phù hợp (DEF-UI-62)', async () => {
    serve([
      ...Array.from({ length: 20 }, (_, i) => invoice(100 - i)),
      invoice(1, { bookingStatus: 'CANCELLED', movieTitle: 'Phim đã hủy' }),
    ]);
    renderWithProviders(<MyTicketsPage />);

    fireEvent.click(await screen.findByRole('button', { name: 'Đã hủy' }));
    expect((await screen.findAllByText(/Phim đã hủy/)).length).toBeGreaterThan(0);
  });

  it('giữ danh sách đã tải khi tải thêm bị lỗi', async () => {
    serve(Array.from({ length: 12 }, (_, i) => invoice(100 - i)));
    const { container } = renderWithProviders(<MyTicketsPage />);
    const more = await screen.findByRole('button', { name: /Tải thêm/ });

    vi.mocked(userApi.bookings).mockRejectedValueOnce(new Error('mất mạng'));
    fireEvent.click(more);
    expect(await screen.findByText(/Không tải thêm được/)).toBeInTheDocument();
    expect(rows(container)).toBe(10);
  });

  it.each([
    ['REQUESTED', 'Đang xử lý'],
    ['FAILED', 'Đang xử lý'],
    ['SUCCEEDED', 'Đã hoàn'],
  ])('hiện số tiền và trạng thái hoàn %s (DEF-UI-65)', async (refundStatus, label) => {
    serve([invoice(1, { bookingStatus: 'CANCELLED', refundAmount: 72000, refundStatus })]);
    renderWithProviders(<MyTicketsPage />);

    expect(await screen.findByText(`72.000đ · ${label}`)).toBeInTheDocument();
  });

  it('không hiện khoản hoàn khi vé hủy không có tiền phải hoàn', async () => {
    serve([invoice(1, { bookingStatus: 'CANCELLED' })]);
    renderWithProviders(<MyTicketsPage />);

    expect(await screen.findByText('Booking đã hủy, không có khoản tiền nào phải hoàn.')).toBeInTheDocument();
    expect(screen.queryByText('Hoàn tiền')).not.toBeInTheDocument();
  });
});
