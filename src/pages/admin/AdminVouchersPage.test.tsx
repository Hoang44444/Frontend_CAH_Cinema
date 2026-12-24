import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { voucherApi } from '@/api/endpoints';
import { renderWithProviders } from '@/test/test-utils';
import AdminVouchersPage from './AdminVouchersPage';

vi.mock('@/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/endpoints')>();
  return {
    ...actual,
    voucherApi: { ...actual.voucherApi, adminList: vi.fn(), adminCreate: vi.fn(), adminUpdate: vi.fn() },
  };
});

function mockVoucher(minOrderValue: number | null) {
  vi.mocked(voucherApi.adminList).mockResolvedValue({
    content: [
      {
        voucherId: 5, code: 'GIAM20', type: 'FIXED_AMOUNT', value: 20_000, maxDiscount: null, minOrderValue,
        quantity: 10, usedCount: 0, isActive: true, isDeleted: false,
        startAt: '2020-01-01T00:00:00', expiredAt: '2099-01-01T00:00:00',
      },
    ],
    totalPages: 1,
  } as never);
}

describe('AdminVouchersPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(voucherApi.adminCreate).mockResolvedValue(undefined as never);
    vi.mocked(voucherApi.adminUpdate).mockResolvedValue(undefined as never);
  });

  it.each([
    [null, 0],
    [50_000, 50_000],
  ])('gạt công tắc voucher có đơn tối thiểu %s thì gửi %s', async (stored, sent) => {
    mockVoucher(stored);
    renderWithProviders(<AdminVouchersPage />);
    fireEvent.click(await screen.findByLabelText('Bật/tắt GIAM20'));
    await waitFor(() =>
      expect(voucherApi.adminUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ voucherId: 5, minOrderValue: sent, isActive: false }),
      ),
    );
  });

  it.each([null, 0])('mở form sửa voucher có đơn tối thiểu %s thì hiện 0, xóa trống vẫn gửi 0', async (stored) => {
    mockVoucher(stored);
    renderWithProviders(<AdminVouchersPage />);
    fireEvent.click(await screen.findByRole('button', { name: 'GIAM20' }));
    const input = screen.getByLabelText('Đơn tối thiểu (đ)');
    expect(input).toHaveValue(0);
    fireEvent.change(input, { target: { value: '' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() =>
      expect(voucherApi.adminUpdate).toHaveBeenCalledWith(expect.objectContaining({ minOrderValue: 0 })),
    );
  });

  it('tạo voucher để trống đơn tối thiểu thì gửi 0', async () => {
    mockVoucher(null);
    renderWithProviders(<AdminVouchersPage />);
    fireEvent.click(await screen.findByRole('button', { name: '+ Tạo voucher' }));
    fireEvent.change(screen.getByLabelText(/^Mã/), { target: { value: 'MOI' } });
    fireEvent.change(screen.getByLabelText(/^Bắt đầu/), { target: { value: '2099-01-01T00:00' } });
    fireEvent.change(screen.getByLabelText(/^Kết thúc/), { target: { value: '2099-02-01T00:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Lưu' }));
    await waitFor(() =>
      expect(voucherApi.adminCreate).toHaveBeenCalledWith(expect.objectContaining({ code: 'MOI', minOrderValue: 0 })),
    );
  });

  it('hộp thoại tạo voucher có tên', async () => {
    mockVoucher(null);
    renderWithProviders(<AdminVouchersPage />);
    fireEvent.click(await screen.findByRole('button', { name: '+ Tạo voucher' }));
    expect(screen.getByRole('dialog', { name: 'Tạo voucher' })).toBeInTheDocument();
  });

  it('nhãn HẾT HẠN trên nền xám dùng chữ đủ đậm', async () => {
    mockVoucher(null);
    const data = await voucherApi.adminList({ page: 0, size: 20 });
    vi.mocked(voucherApi.adminList).mockResolvedValue({
      ...data, content: [{ ...data.content[0], expiredAt: '2020-02-01T00:00:00' }],
    });
    renderWithProviders(<AdminVouchersPage />);

    expect((await screen.findByText('HẾT HẠN')).style.color).toBe('var(--ink-3)');
  });
});
