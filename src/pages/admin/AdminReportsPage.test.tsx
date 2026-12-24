import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { reportApi } from '@/api/endpoints';
import { renderWithProviders } from '@/test/test-utils';
import AdminReportsPage from './AdminReportsPage';

vi.mock('@/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/endpoints')>();
  return {
    ...actual,
    reportApi: { ...actual.reportApi, overview: vi.fn(), daily: vi.fn(), byMovie: vi.fn(), byCinema: vi.fn() },
  };
});

const APIS = () => [reportApi.overview, reportApi.daily, reportApi.byMovie, reportApi.byCinema];

const fromInput = () => screen.getByLabelText('Từ ngày');
const toInput = () => screen.getByLabelText('Đến ngày');
const setDate = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(reportApi.overview).mockResolvedValue({ totalRevenue: 1000, totalTicketsSold: 7 } as never);
  vi.mocked(reportApi.daily).mockResolvedValue([] as never);
  vi.mocked(reportApi.byMovie).mockResolvedValue([] as never);
  vi.mocked(reportApi.byCinema).mockResolvedValue([] as never);
});

async function renderLoaded() {
  renderWithProviders(<AdminReportsPage />);
  await screen.findByText('Doanh thu thuần');
  vi.clearAllMocks();
}

/** Chờ một nhịp để query (nếu có) kịp gọi API. */
const tick = () => new Promise((resolve) => setTimeout(resolve, 20));

describe('AdminReportsPage: khoảng ngày', () => {
  it.each([
    ['Từ ngày', fromInput],
    ['Đến ngày', toInput],
  ])('xóa ô "%s" thì không gọi API và nhắc chọn ngày', async (_label, input) => {
    await renderLoaded();
    setDate(input(), '');
    await tick();

    for (const api of APIS()) expect(api).not.toHaveBeenCalled();
    expect(screen.getByText('Chọn khoảng ngày')).toBeInTheDocument();
    expect(screen.queryByText('Doanh thu thuần')).not.toBeInTheDocument();
    expect(screen.queryByText('Đang tải báo cáo…')).not.toBeInTheDocument();
  });

  it('chọn lại ngày thì tải báo cáo tiếp', async () => {
    await renderLoaded();
    setDate(fromInput(), '');
    setDate(fromInput(), '2026-01-01');

    await waitFor(() => {
      for (const api of APIS()) expect(api).toHaveBeenCalledWith('2026-01-01', expect.any(String));
    });
    expect(await screen.findByText('Doanh thu thuần')).toBeInTheDocument();
    expect(screen.queryByText('Chọn khoảng ngày')).not.toBeInTheDocument();
  });

  it('ngày bắt đầu sau ngày kết thúc thì không gọi API và báo khoảng ngày chưa hợp lệ', async () => {
    await renderLoaded();
    setDate(toInput(), '2026-01-01');
    await tick();

    for (const api of APIS()) expect(api).not.toHaveBeenCalled();
    expect(screen.getByText('Khoảng ngày chưa hợp lệ')).toBeInTheDocument();
  });
});
