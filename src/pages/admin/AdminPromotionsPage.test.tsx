import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { promotionApi } from '@/api/endpoints';
import { renderWithProviders } from '@/test/test-utils';
import AdminPromotionsPage from './AdminPromotionsPage';

vi.mock('@/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/endpoints')>();
  return {
    ...actual,
    promotionApi: {
      ...actual.promotionApi,
      adminList: vi.fn(),
      adminDetail: vi.fn(),
      adminCreate: vi.fn(),
      adminUpdate: vi.fn(),
    },
  };
});

function anArticle(promotionId: number, title: string) {
  return {
    promotionId, title, shortDescription: 'Mô tả', startDate: '2026-01-10', endDate: '2026-01-20',
    conditions: null, imageUrl: null, note: null, isActive: true, createdAt: '2026-01-01T00:00:00',
  };
}

const ARTICLES = [anArticle(1, 'Bài A'), anArticle(2, 'Bài B')];
const DATE_ERROR = 'Ngày kết thúc không được trước ngày bắt đầu.';

const startInput = () => screen.getByLabelText('Bắt đầu');
const endInput = () => screen.getByLabelText('Kết thúc');
const save = () => screen.getByRole('button', { name: 'Lưu bài viết' });

/** Điền bài mới đủ trường bắt buộc, kèm hai ngày cho trước. */
async function fillNewArticle(startDate: string, endDate: string) {
  renderWithProviders(<AdminPromotionsPage />);
  await screen.findByRole('button', { name: /Bài A/ });
  fireEvent.change(screen.getByLabelText('Tiêu đề *'), { target: { value: 'Mới' } });
  fireEvent.change(screen.getByLabelText('Mô tả ngắn *'), { target: { value: 'Mô tả' } });
  fireEvent.change(startInput(), { target: { value: startDate } });
  fireEvent.change(endInput(), { target: { value: endDate } });
}

describe('AdminPromotionsPage: khoảng ngày khuyến mãi', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(promotionApi.adminList).mockResolvedValue({ content: ARTICLES, totalPages: 1 } as never);
    vi.mocked(promotionApi.adminDetail).mockImplementation(
      async (id) => (ARTICLES.find((a) => a.promotionId === id) ?? anArticle(id, 'Mới')) as never,
    );
    vi.mocked(promotionApi.adminCreate).mockResolvedValue(anArticle(3, 'Mới') as never);
    vi.mocked(promotionApi.adminUpdate).mockResolvedValue(anArticle(1, 'Bài A') as never);
  });

  it('ngày kết thúc trước ngày bắt đầu thì báo lỗi tại ô và không gửi', async () => {
    await fillNewArticle('2026-05-10', '2026-05-09');

    expect(screen.getByText(DATE_ERROR)).toBeInTheDocument();
    expect(endInput()).toHaveAttribute('aria-invalid', 'true');
    expect(save()).toBeDisabled();
    fireEvent.submit(save().closest('form')!);
    // Mutation chạy bất đồng bộ, chờ một nhịp rồi mới kết luận là không gửi.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(promotionApi.adminCreate).not.toHaveBeenCalled();
  });

  it.each([
    ['2026-05-10', '2026-05-10'],
    ['2026-05-10', ''],
    ['', '2026-05-09'],
  ])('bắt đầu "%s", kết thúc "%s" là hợp lệ', async (startDate, endDate) => {
    await fillNewArticle(startDate, endDate);

    expect(screen.queryByText(DATE_ERROR)).not.toBeInTheDocument();
    fireEvent.click(save());
    await waitFor(() =>
      expect(promotionApi.adminCreate).toHaveBeenCalledWith(
        expect.objectContaining({ startDate: startDate || null, endDate: endDate || null }),
      ),
    );
  });

  it.each([
    ['ngày kết thúc', endInput, '2026-05-11'],
    ['ngày bắt đầu', startInput, '2026-05-01'],
  ])('sửa %s cho đúng thì lỗi biến mất', async (_name, input, value) => {
    await fillNewArticle('2026-05-10', '2026-05-09');
    expect(screen.getByText(DATE_ERROR)).toBeInTheDocument();

    fireEvent.change(input(), { target: { value } });

    expect(screen.queryByText(DATE_ERROR)).not.toBeInTheDocument();
    expect(endInput()).not.toHaveAttribute('aria-invalid');
    expect(save()).toBeEnabled();
  });

  it('lỗi ngày không theo sang bài khác hay bài mới', async () => {
    await fillNewArticle('2026-05-10', '2026-05-09');
    expect(screen.getByText(DATE_ERROR)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Bài B/ }));
    await screen.findByDisplayValue('Bài B');
    expect(screen.queryByText(DATE_ERROR)).not.toBeInTheDocument();

    fireEvent.change(endInput(), { target: { value: '2026-01-01' } });
    expect(screen.getByText(DATE_ERROR)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '+ Bài viết mới' }));
    expect(screen.queryByText(DATE_ERROR)).not.toBeInTheDocument();
  });
});

describe('AdminPromotionsPage: khả năng tiếp cận', () => {
  it('khung soạn bài có tên riêng', async () => {
    renderWithProviders(<AdminPromotionsPage />);
    expect(screen.getByRole('complementary', { name: 'Bài viết mới' })).toBeInTheDocument();
  });
});
