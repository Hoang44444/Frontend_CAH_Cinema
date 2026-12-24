import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { cinemaApi, movieApi, showtimeApi } from '@/api/endpoints';
import { renderWithProviders } from '@/test/test-utils';
import AdminShowtimesPage from './AdminShowtimesPage';

vi.mock('@/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/endpoints')>();
  return {
    ...actual,
    cinemaApi: { ...actual.cinemaApi, list: vi.fn(), rooms: vi.fn() },
    movieApi: { ...actual.movieApi, search: vi.fn() },
    showtimeApi: { ...actual.showtimeApi, adminByRoom: vi.fn(), adminUpdate: vi.fn() },
  };
});

describe('AdminShowtimesPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(cinemaApi.list).mockResolvedValue([{ cinemaId: 1, name: 'Rạp A' }] as never);
    vi.mocked(cinemaApi.rooms).mockResolvedValue([{ roomId: 2, roomName: 'Phòng 1' }] as never);
    vi.mocked(movieApi.search).mockResolvedValue({ content: [] } as never);
    vi.mocked(showtimeApi.adminUpdate).mockResolvedValue(undefined as never);
  });

  it.each(['TYPE_2D', '2D'])('sửa suất có định dạng "%s" thì hiển thị và gửi "2D"', async (format) => {
    vi.mocked(showtimeApi.adminByRoom).mockResolvedValue([
      {
        showtimeId: 9, movieId: 3, movieTitle: 'Phim A', roomId: 2, roomName: 'Phòng 1', cinemaId: 1,
        cinemaName: 'Rạp A', format, startTime: '2099-01-01T10:00:00', endTime: '2099-01-01T12:00:00',
        basePrice: 85_000, status: 'AVAILABLE',
      },
    ] as never);
    renderWithProviders(<AdminShowtimesPage />);

    fireEvent.click(await screen.findByRole('button', { name: /Phim A/ }));
    expect(screen.getByText('Rạp A · Phòng 1 · 2D · Đang mở bán')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Giá gốc (đ)'), { target: { value: '90000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() =>
      expect(showtimeApi.adminUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ showtimeId: 9, format: '2D', basePrice: 90_000 }),
      ),
    );
  });

  const showWith = (status: string) =>
    vi.mocked(showtimeApi.adminByRoom).mockResolvedValue([
      {
        showtimeId: 9, movieId: 3, movieTitle: 'Phim A', roomId: 2, roomName: 'Phòng 1', cinemaId: 1,
        cinemaName: 'Rạp A', format: '2D', startTime: '2099-01-01T10:00:00', endTime: '2099-01-01T12:00:00',
        basePrice: 85_000, status,
      },
    ] as never);
  const block = () => screen.findByRole('button', { name: /Phim A/ });

  it('trạng thái hiện bằng tiếng Việt, giá trị gửi đi vẫn là mã', async () => {
    showWith('AVAILABLE');
    renderWithProviders(<AdminShowtimesPage />);

    expect(await block()).toHaveAttribute('title', 'Phim A · 10:00–12:00 · Đang mở bán');
    fireEvent.click(await block());
    const select = screen.getByLabelText('Trạng thái');
    expect([...select.querySelectorAll('option')].map((option) => [option.value, option.textContent])).toEqual([
      ['AVAILABLE', 'Đang mở bán'],
      ['SOLD_OUT', 'Hết vé'],
      ['HIDDEN', 'Đang ẩn'],
      ['CANCELLED', 'Đã hủy'],
    ]);
    fireEvent.change(select, { target: { value: 'HIDDEN' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() =>
      expect(showtimeApi.adminUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: 'HIDDEN' })),
    );
  });

  it('trạng thái lạ hiện "Không rõ" và được giữ nguyên khi lưu', async () => {
    showWith('NEW_STATE');
    renderWithProviders(<AdminShowtimesPage />);

    expect(await block()).toHaveAttribute('title', 'Phim A · 10:00–12:00 · Không rõ');
    fireEvent.click(await block());
    expect(screen.getByLabelText('Trạng thái')).toHaveDisplayValue('Không rõ');
    expect(document.body.textContent).not.toContain('NEW_STATE');
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() =>
      expect(showtimeApi.adminUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: 'NEW_STATE' })),
    );
  });

  it('các ghi chú không nhắc tên hệ thống hay mã nội bộ', async () => {
    showWith('AVAILABLE');
    renderWithProviders(<AdminShowtimesPage />);
    const tech = /backend|endTime|PENDING/i;

    fireEvent.click(await block());
    expect(document.body.textContent).not.toMatch(tech);
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hủy theo phòng' }));
    expect(document.body.textContent).not.toMatch(tech);
    expect(screen.getByText(/Booking chưa thanh toán sẽ bị hủy ngay/)).toBeInTheDocument();
  });

  it('hai hộp thoại được đặt tên theo tiêu đề đang hiện', async () => {
    showWith('AVAILABLE');
    renderWithProviders(<AdminShowtimesPage />);

    fireEvent.click(await block());
    expect(screen.getByRole('dialog', { name: 'Phim A' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Đóng' }));
    fireEvent.click(screen.getByRole('button', { name: 'Hủy theo phòng' }));
    expect(screen.getByRole('dialog', { name: 'Hủy suất theo phòng' })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Thêm suất chiếu' })).toBeInTheDocument();
  });
});
