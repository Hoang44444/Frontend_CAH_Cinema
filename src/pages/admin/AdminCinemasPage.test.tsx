import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { cinemaApi, seatApi } from '@/api/endpoints';
import { renderWithProviders } from '@/test/test-utils';
import AdminCinemasPage from './AdminCinemasPage';

vi.mock('@/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/endpoints')>();
  return {
    ...actual,
    cinemaApi: { ...actual.cinemaApi, list: vi.fn(), rooms: vi.fn() },
    seatApi: { ...actual.seatApi, adminTypes: vi.fn(), adminByRoom: vi.fn(), adminCreate: vi.fn(), adminReplace: vi.fn() },
  };
});

const TYPES = ['NORMAL', 'VIP', 'COUPLE', 'AISLE'].map((typeName, index) => ({
  seatTypeId: 40 + index, typeName, priceMultiplier: 1,
}));
const seat = (row: number, col: number, type = 0) => ({ seatId: row * 100 + col, row, col, seatType: TYPES[type] });
const cell = (name: string) => screen.findByRole('button', { name });
const save = () => screen.getByRole('button', { name: 'Lưu sơ đồ' });

describe('AdminCinemasPage: sơ đồ ghế', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(cinemaApi.list).mockResolvedValue([{ cinemaId: 1, name: 'Rạp', address: 'HCM' }] as never);
    vi.mocked(cinemaApi.rooms).mockResolvedValue([{ roomId: 7, cinemaId: 1, roomName: 'P1' }]);
    vi.mocked(seatApi.adminTypes).mockResolvedValue(TYPES);
  });

  it('phòng trống lưu ngay sơ đồ mẫu bằng lệnh tạo, không thay phòng', async () => {
    vi.mocked(seatApi.adminByRoom).mockResolvedValue([]);
    renderWithProviders(<AdminCinemasPage />);
    await cell('Hàng A cột 1 — Thường');
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());
    await waitFor(() => expect(seatApi.adminCreate).toHaveBeenCalledTimes(1));
    const [seats] = vi.mocked(seatApi.adminCreate).mock.calls[0];
    expect(seats).toHaveLength(96);
    expect(seats[0]).toEqual({ roomId: 7, row: 1, col: 1, seatTypeId: 40 });
    expect(seatApi.adminReplace).not.toHaveBeenCalled();
  });

  it('vẽ thêm, xóa ghế rồi chuyển sang phòng mới sau khi thay sơ đồ', async () => {
    vi.mocked(seatApi.adminByRoom).mockResolvedValue([seat(2, 2), seat(2, 3), seat(9, 6.5, 3)] as never);
    vi.mocked(seatApi.adminReplace).mockImplementation(async () => {
      vi.mocked(cinemaApi.rooms).mockResolvedValue([
        { roomId: 7, cinemaId: 1, roomName: 'P1' },
        { roomId: 8, cinemaId: 1, roomName: 'P1' },
      ]);
    });
    renderWithProviders(<AdminCinemasPage />);
    await cell('Hàng B cột 2 — Thường');
    expect(await cell('Hàng A cột 1 — Ô trống')).toBeInTheDocument();
    expect(await cell('Hàng I cột 6–7 — Lối đi')).toBeInTheDocument();

    fireEvent.click(await cell('Hàng A cột 1 — Ô trống'));
    fireEvent.click(await cell('Ô trống'));
    fireEvent.click(await cell('Hàng B cột 3 — Thường'));
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());

    await waitFor(() =>
      expect(seatApi.adminReplace).toHaveBeenCalledWith({
        roomId: 7,
        seats: [
          { roomId: 7, row: 1, col: 1, seatTypeId: 41 },
          { roomId: 7, row: 2, col: 2, seatTypeId: 40 },
          { roomId: 7, row: 9, col: 6.5, seatTypeId: 43 },
        ],
      }),
    );
    await waitFor(async () => expect(await cell('P1 (mới nhất)')).toHaveAttribute('data-active', 'true'));
    expect(await cell('P1 (cũ hơn)')).toHaveAttribute('data-active', 'false');
  });

  it('vẫn chọn phòng mới khi phòng cũ không còn trong danh sách', async () => {
    const other = { roomId: 3, cinemaId: 1, roomName: 'P0' };
    vi.mocked(cinemaApi.rooms).mockResolvedValue([other, { roomId: 7, cinemaId: 1, roomName: 'P1' }]);
    vi.mocked(seatApi.adminByRoom).mockResolvedValue([seat(2, 2)] as never);
    vi.mocked(seatApi.adminReplace).mockImplementation(async () => {
      vi.mocked(cinemaApi.rooms).mockResolvedValue([other, { roomId: 8, cinemaId: 1, roomName: 'P1' }]);
    });
    renderWithProviders(<AdminCinemasPage />);
    fireEvent.click(await cell('P1'));
    fireEvent.click(await cell('Hàng C cột 4 — Ô trống'));
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());
    await waitFor(() => expect(seatApi.adminByRoom).toHaveBeenCalledWith(8));
    expect(await cell('P1')).toHaveAttribute('data-active', 'true');
  });

  it('báo chỗ thiếu cặp ghế đôi và không gửi', async () => {
    vi.mocked(seatApi.adminByRoom).mockResolvedValue([seat(2, 2)] as never);
    renderWithProviders(<AdminCinemasPage />);
    fireEvent.click(await cell('Đôi'));
    fireEvent.click(await cell('Hàng C cột 4 — Ô trống'));
    await waitFor(() => expect(save()).toBeEnabled());
    fireEvent.click(save());
    expect(await screen.findByText(/Còn thiếu cặp: hàng C cột 4\./)).toBeInTheDocument();
    expect(seatApi.adminReplace).not.toHaveBeenCalled();
  });
});

describe('AdminCinemasPage: hộp thoại', () => {
  it('hộp thoại thêm rạp và thêm phòng được đặt tên theo tiêu đề', async () => {
    vi.mocked(cinemaApi.list).mockResolvedValue([{ cinemaId: 1, name: 'Rạp', address: 'HCM' }] as never);
    vi.mocked(cinemaApi.rooms).mockResolvedValue([]);
    renderWithProviders(<AdminCinemasPage />);
    await screen.findByText('HCM');

    fireEvent.click(screen.getByRole('button', { name: '+ Thêm rạp' }));
    expect(screen.getByRole('dialog', { name: 'Thêm rạp' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Hủy' }));
    fireEvent.click(screen.getByRole('button', { name: '+ Phòng' }));
    expect(screen.getByRole('dialog', { name: 'Thêm phòng' })).toBeInTheDocument();
  });
});
