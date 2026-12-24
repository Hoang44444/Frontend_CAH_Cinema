import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { holidayApi, priceConfigApi } from '@/api/endpoints';
import type { PriceConfigResponse } from '@/api/types';
import { renderWithProviders } from '@/test/test-utils';
import AdminPricingPage from './AdminPricingPage';

vi.mock('@/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/endpoints')>();
  return {
    ...actual,
    priceConfigApi: { all: vi.fn(), update: vi.fn() },
    holidayApi: { ...actual.holidayApi, all: vi.fn() },
  };
});

const row = (configId: number, multiplier: number, dimension: Partial<PriceConfigResponse>): PriceConfigResponse => ({
  configId,
  dayType: null,
  timeSlot: null,
  movieFormat: null,
  ...dimension,
  multiplier,
});

const CONFIGS = [
  row(1, 1, { dayType: 'WEEKDAY' }),
  row(2, 1.2, { dayType: 'WEEKEND' }),
  row(3, 1.5, { dayType: 'HOLIDAY' }),
  row(4, 0.9, { timeSlot: 'MORNING' }),
  row(5, 1, { timeSlot: 'AFTERNOON' }),
  row(6, 1.15, { timeSlot: 'EVENING' }),
  row(7, 1, { movieFormat: '2D' }),
  row(8, 1.2, { movieFormat: '3D' }),
  row(9, 1.45, { movieFormat: 'IMAX' }),
];

function edit(input: HTMLElement, value: string) {
  fireEvent.change(input, { target: { value } });
  fireEvent.blur(input);
}

describe('AdminPricingPage', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(priceConfigApi.all).mockResolvedValue(CONFIGS);
    vi.mocked(priceConfigApi.update).mockResolvedValue(CONFIGS[0]!);
    vi.mocked(holidayApi.all).mockResolvedValue([]);
  });

  it('hiện đủ chín hệ số theo ba nhóm', async () => {
    renderWithProviders(<AdminPricingPage />);
    const expected: Record<string, Record<string, number>> = {
      'Loại ngày': { 'Ngày thường': 1, 'Cuối tuần': 1.2, 'Ngày lễ': 1.5 },
      'Khung giờ': { Sáng: 0.9, Chiều: 1, Tối: 1.15 },
      'Định dạng': { '2D': 1, '3D': 1.2, IMAX: 1.45 },
    };
    await screen.findByRole('group', { name: 'Loại ngày' });
    for (const [group, cells] of Object.entries(expected)) {
      const scope = within(screen.getByRole('group', { name: group }));
      expect(scope.getAllByRole('spinbutton')).toHaveLength(3);
      for (const [label, value] of Object.entries(cells)) {
        expect(scope.getByLabelText(`Hệ số ${label}`)).toHaveValue(value);
      }
    }
    expect(screen.queryByText('chưa cấu hình')).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Cấu hình kết hợp' })).not.toBeInTheDocument();
    expect(screen.getByText('Không tính vào giá')).toBeInTheDocument();
  });

  it.each([
    ['Cuối tuần', { configId: 2, dayType: 'WEEKEND', timeSlot: null, movieFormat: null }],
    ['Tối', { configId: 6, dayType: null, timeSlot: 'EVENING', movieFormat: null }],
    ['IMAX', { configId: 9, dayType: null, timeSlot: null, movieFormat: 'IMAX' }],
  ])('lưu %s khi rời ô và giữ nguyên các chiều null', async (label, dimensions) => {
    renderWithProviders(<AdminPricingPage />);
    edit(await screen.findByLabelText(`Hệ số ${label}`), '1.35');
    await waitFor(() => expect(priceConfigApi.update).toHaveBeenCalledTimes(1));
    expect(vi.mocked(priceConfigApi.update).mock.calls[0]![0]).toEqual({ ...dimensions, multiplier: 1.35 });
    expect(await screen.findByText('Đã cập nhật hệ số giá.')).toBeInTheDocument();
  });

  it.each([
    ['', 'Hãy nhập hệ số giá.'],
    ['-1', 'Hệ số giá phải lớn hơn 0.'],
    ['0', 'Hệ số giá phải lớn hơn 0.'],
    ['1.234', 'Hệ số giá chỉ được có tối đa 2 chữ số thập phân.'],
    ['100', 'Hệ số giá không được vượt quá 99,99.'],
  ])('báo lỗi và không gửi giá trị "%s"', async (value, message) => {
    renderWithProviders(<AdminPricingPage />);
    const input = await screen.findByLabelText('Hệ số Cuối tuần');
    edit(input, value);
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(input).toBeInvalid();
    expect(priceConfigApi.update).not.toHaveBeenCalled();

    edit(input, '1.2');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(priceConfigApi.update).not.toHaveBeenCalled();
  });

  it('hiện dòng gộp nhiều chiều và gửi lại đủ các chiều', async () => {
    vi.mocked(priceConfigApi.all).mockResolvedValue([
      ...CONFIGS,
      row(10, 2, { dayType: 'WEEKEND', timeSlot: 'EVENING', movieFormat: 'IMAX' }),
    ]);
    renderWithProviders(<AdminPricingPage />);
    const group = await screen.findByRole('group', { name: 'Cấu hình kết hợp' });
    edit(within(group).getByLabelText('Hệ số Cuối tuần Tối IMAX'), '2.5');
    await waitFor(() => expect(priceConfigApi.update).toHaveBeenCalledTimes(1));
    expect(vi.mocked(priceConfigApi.update).mock.calls[0]![0]).toEqual({
      configId: 10, dayType: 'WEEKEND', timeSlot: 'EVENING', movieFormat: 'IMAX', multiplier: 2.5,
    });
  });
});

describe('AdminPricingPage: khả năng tiếp cận', () => {
  it('ô chưa cấu hình không bị làm mờ, hộp thoại ngày lễ có tên', async () => {
    vi.mocked(priceConfigApi.all).mockResolvedValue([row(1, 1, { dayType: 'WEEKDAY' })]);
    vi.mocked(holidayApi.all).mockResolvedValue([]);
    renderWithProviders(<AdminPricingPage />);

    const cell = (await screen.findAllByText('chưa cấu hình'))[0].closest('.price-cell') as HTMLElement;
    expect(cell.style.opacity).toBe('');
    expect(cell).toHaveClass('price-cell--empty');
    fireEvent.click(screen.getByRole('button', { name: '+ Thêm' }));
    expect(screen.getByRole('dialog', { name: 'Thêm ngày lễ' })).toBeInTheDocument();
  });
});
