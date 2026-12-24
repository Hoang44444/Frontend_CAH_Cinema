import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { movieApi } from '@/api/endpoints';
import { renderWithProviders } from '@/test/test-utils';
import AdminMoviesPage from './AdminMoviesPage';

vi.mock('@/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/endpoints')>();
  return {
    ...actual,
    movieApi: {
      ...actual.movieApi,
      genres: vi.fn(),
      search: vi.fn(),
      detail: vi.fn(),
      adminCreate: vi.fn(),
      adminUpdate: vi.fn(),
      adminDelete: vi.fn(),
    },
  };
});

function aMovie(movieId: number, title: string) {
  return {
    movieId, title, description: null, duration: 120, releaseDate: '2026-01-01', ageRating: 'T13',
    posterUrl: null, trailerUrl: null, directorName: null, actorList: null,
    genres: [{ genreId: 1, name: 'Hành động' }],
  };
}

const MOVIES = [aMovie(1, 'Phim A'), aMovie(2, 'Phim B')];

const durationInput = () => screen.getByLabelText('Thời lượng (phút) *');
const titleInput = () => screen.getByLabelText('Tên phim *');

async function renderPage() {
  renderWithProviders(<AdminMoviesPage />);
  await screen.findByDisplayValue('Phim A');
  await screen.findByRole('button', { name: 'Hành động' });
}

/** Đúng kịch bản người dùng báo: điền tên và thể loại, chưa đụng tới ô khác. */
function fillNewMovie() {
  fireEvent.click(screen.getByRole('button', { name: '+ Thêm phim' }));
  fireEvent.change(titleInput(), { target: { value: 'Phim mới' } });
  fireEvent.click(screen.getByRole('button', { name: 'Hành động' }));
}

const submitNew = () => fireEvent.click(screen.getByRole('button', { name: 'Thêm phim' }));

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(movieApi.genres).mockResolvedValue([{ genreId: 1, name: 'Hành động' }] as never);
  vi.mocked(movieApi.search).mockResolvedValue({ content: MOVIES, totalPages: 1 } as never);
  vi.mocked(movieApi.detail).mockImplementation(async (id) => (MOVIES.find((m) => m.movieId === id) ?? aMovie(id, `Phim ${id}`)) as never);
  vi.mocked(movieApi.adminCreate).mockResolvedValue(aMovie(3, 'Phim mới') as never);
  vi.mocked(movieApi.adminUpdate).mockResolvedValue(aMovie(1, 'Phim A') as never);
  vi.mocked(movieApi.adminDelete).mockResolvedValue(aMovie(2, 'Phim B') as never);
});

describe('AdminMoviesPage: thời lượng', () => {
  const INVALID = 'Nhập thời lượng là số nguyên dương (phút).';

  it.each(['', '0', '-5', '90.5', '1e2'])(
    'thời lượng "%s" thì báo lỗi tại ô và không gọi API',
    async (value) => {
      await renderPage();
      fillNewMovie();
      fireEvent.change(durationInput(), { target: { value } });
      submitNew();

      expect(await screen.findByText(INVALID)).toBeInTheDocument();
      expect(durationInput()).toHaveAttribute('aria-invalid', 'true');
      expect(movieApi.adminCreate).not.toHaveBeenCalled();
    },
  );

  it('thời lượng dưới 15 phút thì báo lỗi tối thiểu tại ô và không gọi API', async () => {
    await renderPage();
    fillNewMovie();
    fireEvent.change(durationInput(), { target: { value: '14' } });
    submitNew();

    expect(await screen.findByText('Thời lượng tối thiểu 15 phút.')).toBeInTheDocument();
    expect(movieApi.adminCreate).not.toHaveBeenCalled();
  });

  it('sửa phim rồi xóa trống thời lượng thì không gọi API cập nhật', async () => {
    await renderPage();
    fireEvent.change(durationInput(), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));

    expect(await screen.findByText(INVALID)).toBeInTheDocument();
    expect(movieApi.adminUpdate).not.toHaveBeenCalled();
  });

  it('sửa lại thời lượng hợp lệ thì lỗi biến mất và gửi được', async () => {
    await renderPage();
    fillNewMovie();
    submitNew();
    expect(await screen.findByText(INVALID)).toBeInTheDocument();

    fireEvent.change(durationInput(), { target: { value: '15' } });
    expect(screen.queryByText(INVALID)).not.toBeInTheDocument();
    expect(durationInput()).not.toHaveAttribute('aria-invalid');
    submitNew();

    await waitFor(() =>
      expect(movieApi.adminCreate).toHaveBeenCalledWith(expect.objectContaining({ duration: 15 })),
    );
  });
});
