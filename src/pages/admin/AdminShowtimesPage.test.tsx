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
    expect(screen.getByText('Rạp A · Phòng 1 · 2D · AVAILABLE')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Giá gốc (đ)'), { target: { value: '90000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() =>
      expect(showtimeApi.adminUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ showtimeId: 9, format: '2D', basePrice: 90_000 }),
      ),
    );
  });
});
