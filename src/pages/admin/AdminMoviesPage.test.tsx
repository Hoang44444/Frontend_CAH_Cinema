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

describe('AdminMoviesPage: lỗi cũ không theo sang form khác', () => {
  const TRAILER_ERROR = 'URL trailer chưa hợp lệ.';
  const trailerInput = () => screen.getByLabelText('Trailer URL');
  const typeBadTrailer = () => {
    fireEvent.change(trailerInput(), { target: { value: 'abc' } });
    expect(screen.getByText(TRAILER_ERROR)).toBeInTheDocument();
  };

  async function openMovie(title: string) {
    fireEvent.click(screen.getByRole('button', { name: new RegExp(title) }));
    await screen.findByDisplayValue(title);
  }

  function expectNoTrailerError() {
    expect(screen.queryByText(TRAILER_ERROR)).not.toBeInTheDocument();
    expect(trailerInput()).not.toHaveAttribute('aria-invalid');
  }

  it('bấm "+ Thêm phim" thì form mới không còn lỗi trailer của phim trước', async () => {
    await renderPage();
    typeBadTrailer();
    fireEvent.click(screen.getByRole('button', { name: '+ Thêm phim' }));

    expect(trailerInput()).toHaveValue('');
    expectNoTrailerError();
  });

  it('chuyển sang phim khác, kể cả phim đã tải rồi, thì không còn lỗi trailer', async () => {
    await renderPage();
    typeBadTrailer();
    await openMovie('Phim B');
    expectNoTrailerError();

    typeBadTrailer();
    await openMovie('Phim A');
    expectNoTrailerError();
  });

  it('xóa phim thì không còn lỗi trailer của phim vừa xóa', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await renderPage();
    await openMovie('Phim B');
    typeBadTrailer();
    fireEvent.click(screen.getByRole('button', { name: 'Xóa' }));

    await screen.findByDisplayValue('Phim A');
    expectNoTrailerError();
  });

  it('lỗi thời lượng không theo sang phim khác hay form mới', async () => {
    const durationError = 'Nhập thời lượng là số nguyên dương (phút).';
    await renderPage();
    fireEvent.change(durationInput(), { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(screen.getByText(durationError)).toBeInTheDocument();

    await openMovie('Phim B');
    expect(screen.queryByText(durationError)).not.toBeInTheDocument();
    fireEvent.change(durationInput(), { target: { value: '' } });
    expect(screen.queryByText(durationError)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
    expect(screen.getByText(durationError)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '+ Thêm phim' }));
    expect(screen.queryByText(durationError)).not.toBeInTheDocument();
  });

  it('bấm lại đúng phim đang chọn thì vẫn giữ giá trị sai và lỗi của nó', async () => {
    await renderPage();
    typeBadTrailer();
    fireEvent.click(screen.getByRole('button', { name: /Phim A/ }));

    expect(trailerInput()).toHaveValue('abc');
    expect(screen.getByText(TRAILER_ERROR)).toBeInTheDocument();
  });
});

describe('AdminMoviesPage: khả năng tiếp cận', () => {
  it('nút độ tuổi và thể loại báo trạng thái chọn', async () => {
    await renderPage();

    expect(screen.getByRole('button', { name: 'T13', pressed: true })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'P', pressed: false })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Hành động', pressed: true })).toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: 'Sửa phim' })).toBeInTheDocument();
  });

  it('gửi thiếu thời lượng thì đưa con trỏ về ô đó để câu lỗi được đọc', async () => {
    await renderPage();
    fillNewMovie();
    submitNew();

    await screen.findByText(/^Nhập thời lượng/);
    expect(durationInput()).toHaveFocus();
    expect(durationInput()).toHaveAccessibleDescription(/^Nhập thời lượng/);
  });
});
