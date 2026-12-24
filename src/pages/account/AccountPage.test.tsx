import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/test-utils';
import type { UserDTO } from '@/api/types';
import { userApi } from '@/api/endpoints';
import AccountPage from './AccountPage';

vi.mock('@/api/endpoints', () => ({
  authApi: {},
  voucherApi: { mine: vi.fn() },
  userApi: { me: vi.fn() },
}));

const user = (extra: Partial<UserDTO>): UserDTO => ({
  userId: 1,
  name: 'Tester',
  email: 'test@example.com',
  phone: null,
  avatarUrl: null,
  authProvider: 'LOCAL',
  role: 'ROLE_USER',
  totalPaid: 0,
  totalPoint: 0,
  rankLevel: 'SILVER',
  nextRankLevel: null,
  nextRankMinTotalPaid: null,
  ...extra,
});

describe('AccountPage: hạng thành viên (DEF-UI-63)', () => {
  it('dùng mốc hạng kế tiếp do API trả về', async () => {
    vi.mocked(userApi.me).mockResolvedValue({
      user: user({ totalPaid: 5_060_250, nextRankLevel: 'GOLD', nextRankMinTotalPaid: 10_000_000 }),
      recentInvoices: [],
    });
    renderWithProviders(<AccountPage />);
    expect(await screen.findByText('Còn 4.939.750đ lên GOLD')).toBeInTheDocument();
  });

  it('báo hạng cao nhất khi API không trả mốc kế tiếp', async () => {
    vi.mocked(userApi.me).mockResolvedValue({
      user: user({ rankLevel: 'DIAMOND', totalPaid: 25_000_000 }),
      recentInvoices: [],
    });
    renderWithProviders(<AccountPage />);
    expect(await screen.findByText('Hạng cao nhất')).toBeInTheDocument();
  });
});
