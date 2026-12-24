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

describe('AdminReportsPage: biểu đồ theo ngày', () => {
  type Value = number | string;

  async function renderChart(days: [revenue: Value, tickets: Value][]) {
    vi.mocked(reportApi.daily).mockResolvedValue(
      days.map(([revenue, ticketCount], i) => ({
        date: `2026-01-${String(i + 1).padStart(2, '0')}`, revenue, ticketCount, bookingCount: 1,
      })) as never,
    );
    renderWithProviders(<AdminReportsPage />);
    await screen.findAllByTestId('chart-bar-tickets');
  }

  const heights = (testId: string) => screen.getAllByTestId(testId).map((bar) => bar.style.height);

  it('chiều cao cột số vé tỉ lệ với số vé trên thang riêng', async () => {
    await renderChart([
      [1_000_000, 1],
      [250_000, 4],
      [0, 2],
    ]);

    expect(heights('chart-bar-revenue')).toEqual(['100%', '25%', '0%']);
    expect(heights('chart-bar-tickets')).toEqual(['25%', '100%', '50%']);
  });

  it('số liệu về dạng chuỗi vẫn so theo giá trị số', async () => {
    await renderChart([
      ['900000', '9'],
      ['1800000', '10'],
    ]);

    expect(heights('chart-bar-revenue')).toEqual(['50%', '100%']);
    expect(heights('chart-bar-tickets')).toEqual(['90%', '100%']);
  });

  it('mọi giá trị bằng 0 thì các cột cao 0', async () => {
    await renderChart([
      [0, 0],
      [0, 0],
    ]);

    expect(heights('chart-bar-revenue')).toEqual(['0%', '0%']);
    expect(heights('chart-bar-tickets')).toEqual(['0%', '0%']);
  });

  it('chú thích ghi giá trị cao nhất của từng thang', async () => {
    await renderChart([
      [1_000_000, 1],
      [250_000, 4],
    ]);

    expect(screen.getByText('Doanh thu (cao nhất 1.000.000đ)')).toBeInTheDocument();
    expect(screen.getByText('Số vé (cao nhất 4 vé)')).toBeInTheDocument();
  });
});

describe('AdminReportsPage: chữ hiển thị', () => {
  it('giá trị trung bình mỗi đơn ghi bằng tiếng Việt, không dùng "AOV"', async () => {
    vi.mocked(reportApi.overview).mockResolvedValue({ totalRevenue: 1000, averageOrderValue: 225_000 } as never);
    renderWithProviders(<AdminReportsPage />);

    expect(await screen.findByText(/^TB\/đơn /)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('AOV');
  });
});
