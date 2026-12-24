import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { foodApi } from '@/api/endpoints';
import { renderWithProviders } from '@/test/test-utils';
import AdminFoodsPage from './AdminFoodsPage';

vi.mock('@/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/endpoints')>();
  return { ...actual, foodApi: { ...actual.foodApi, adminList: vi.fn() } };
});

const food = (foodId: number, name: string, category: string) => ({
  foodId, name, description: null, price: 30_000, category, available: true, imageUrl: null,
});

describe('AdminFoodsPage', () => {
  beforeEach(() => {
    vi.mocked(foodApi.adminList).mockResolvedValue([food(1, 'Bắp', 'Food'), food(2, 'Coca', 'Drink')] as never);
  });

  it('ghi chú và phân loại bằng tiếng Việt, không lộ tên API', async () => {
    renderWithProviders(<AdminFoodsPage />);
    await screen.findByText('Coca');

    expect(screen.getByText('Tắt công tắc để ẩn món khỏi danh sách khách hàng thấy.')).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\/api\/|\bGET\b|Drink|Food/);
  });

  it('lọc theo phân loại và form vẫn dùng đúng giá trị gửi đi', async () => {
    renderWithProviders(<AdminFoodsPage />);
    await screen.findByText('Coca');

    fireEvent.click(screen.getByRole('button', { name: 'Thức uống' }));
    expect(screen.queryByText('Bắp')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Coca' }));
    const select = screen.getByLabelText('Phân loại *');
    expect(select).toHaveValue('Drink');
    expect(select).toHaveDisplayValue('Thức uống');
  });

  it('món đang ẩn không làm mờ cả thẻ, và hộp thoại có tên', async () => {
    vi.mocked(foodApi.adminList).mockResolvedValue([{ ...food(1, 'Bắp', 'Food'), available: false }] as never);
    renderWithProviders(<AdminFoodsPage />);

    const card = (await screen.findByText('Bắp')).closest('.food-admin') as HTMLElement;
    expect(card.style.opacity).toBe('');
    expect(card).toHaveClass('food-admin--off');
    fireEvent.click(screen.getByRole('button', { name: '+ Thêm món' }));
    expect(screen.getByRole('dialog', { name: 'Thêm món' })).toBeInTheDocument();
  });
});
