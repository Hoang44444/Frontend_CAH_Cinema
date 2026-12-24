import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { staffApi, userApi } from '@/api/endpoints';
import type { CheckInResponseDTO } from '@/api/types';
import { ApiError, tokenStore } from '@/lib/http';
import { renderWithProviders } from '@/test/test-utils';
import CheckInPage from './CheckInPage';

vi.mock('@/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/endpoints')>();
  return {
    ...actual,
    staffApi: { ...actual.staffApi, checkIn: vi.fn() },
    userApi: { ...actual.userApi, me: vi.fn() },
  };
});

const staff = { userId: 9, name: 'Nhân viên', email: 'nv@example.com', role: 'ROLE_STAFF' };
const ticket = (extra: Partial<CheckInResponseDTO> = {}): CheckInResponseDTO => ({
  ticketId: 3, bookingId: 55, movieTitle: 'Phim A', cinemaName: 'Rạp 1', roomName: 'Phòng 1',
  showtimeStart: '2026-12-24T19:00:00', seatName: 'B2', foodFulfillmentStatus: 'FULFILLED', foodDeliveredNow: false,
  foodItems: [{ foodId: 1, foodName: 'Bắp', quantity: 1, price: 50_000 }], ...extra,
});

function scan() {
  renderWithProviders(<CheckInPage />);
  fireEvent.change(screen.getByLabelText('Mã QR vé'), { target: { value: 'qr-token' } });
  fireEvent.click(screen.getByRole('button', { name: 'Soát' }));
}

describe('CheckInPage', () => {
  beforeEach(() => {
    tokenStore.set('access', 'refresh', staff);
    vi.mocked(userApi.me).mockResolvedValue({ user: staff } as never);
  });

  it('không hiện chữ kỹ thuật khi chờ quét', () => {
    renderWithProviders(<CheckInPage />);
    expect(document.body.textContent).not.toMatch(/TICKET_QR|purpose|backend|endpoint/i);
  });

  it('đồ ăn đã giao trước đó không kèm mã nội bộ', async () => {
    vi.mocked(staffApi.checkIn).mockResolvedValue(ticket());
    scan();
    expect(await screen.findByText('Đã giao trước đó')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('FULFILLED');
  });

  it('vé của đơn đã hủy: lý do tiếng Việt ở thẻ kết quả và ở lượt quét gần đây', async () => {
    vi.mocked(staffApi.checkIn).mockRejectedValue(
      new ApiError(400, 'Đơn hàng không ở trạng thái hợp lệ để check-in (CANCELLED)', 'VALIDATION_FAILED', null),
    );
    scan();
    expect(await screen.findByText('Không hợp lệ')).toBeInTheDocument();
    expect(screen.getAllByText('Đơn đặt vé đã bị hủy nên vé không dùng được.')).toHaveLength(2);
    expect(screen.getByText('— · Từ chối')).toHaveTextContent('Từ chối');
    expect(document.body.textContent).not.toMatch(/CANCELLED|check-in/i);
  });

  it('mất mạng thì báo chưa soát được, không gọi là vé không hợp lệ', async () => {
    vi.mocked(staffApi.checkIn).mockRejectedValue(new TypeError('Failed to fetch'));
    scan();
    expect(await screen.findByText('Chưa soát được', { selector: '.scan-card__title' })).toBeInTheDocument();
    expect(screen.getAllByText(/Không kết nối được tới máy chủ/)).toHaveLength(2);
    expect(screen.getByText('— · Chưa soát được')).toBeInTheDocument();
    expect(screen.queryByText('Không hợp lệ')).not.toBeInTheDocument();
  });

  it('nhãn đồ ăn trên nền xám dùng chữ đủ đậm và cột lịch sử có tên', async () => {
    vi.mocked(staffApi.checkIn).mockResolvedValue(ticket());
    scan();

    expect((await screen.findByText('Đã giao trước đó')).style.color).toBe('var(--ink-3)');
    expect(screen.getByRole('complementary', { name: 'Lượt quét gần đây' })).toBeInTheDocument();
  });
});
