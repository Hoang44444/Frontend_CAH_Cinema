import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { userApi } from '@/api/endpoints';
import { tokenStore } from '@/lib/http';
import { renderWithProviders } from '@/test/test-utils';
import { AdminShell, RequireRole, StaffShell } from './RoleShells';

vi.mock('@/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/endpoints')>();
  return { ...actual, userApi: { ...actual.userApi, me: vi.fn() } };
});

function signIn(role: string) {
  const user = { userId: 9, name: 'Nguyễn Minh', email: 'nv@example.com', role };
  tokenStore.set('access', 'refresh', user);
  vi.mocked(userApi.me).mockResolvedValue({ user } as never);
}

describe('RoleShells', () => {
  beforeEach(() => vi.clearAllMocks());

  it('thanh bên quản trị ghi tên vai trò bằng tiếng Việt', async () => {
    signIn('ROLE_ADMIN');
    renderWithProviders(<AdminShell />);

    expect(await screen.findByText('Quản trị viên')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('ROLE_');
  });

  it.each([
    ['admin', 'ROLE_USER', 'Khu vực này chỉ dành cho quản trị viên. Tài khoản hiện tại là Khách hàng.'],
    ['staff', 'ROLE_USER', 'Khu vực này chỉ dành cho nhân viên và quản trị viên. Tài khoản hiện tại là Khách hàng.'],
    ['admin', 'ROLE_STAFF', 'Khu vực này chỉ dành cho quản trị viên. Tài khoản hiện tại là Nhân viên.'],
    ['admin', 'ROLE_X', 'Khu vực này chỉ dành cho quản trị viên. Tài khoản hiện tại là vai trò không rõ.'],
  ] as const)('trang chặn quyền (%s, %s) không lộ mã vai trò', async (need, role, message) => {
    signIn(role);
    renderWithProviders(<RequireRole role={need}>nội dung</RequireRole>);

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('ROLE_');
  });

  it('màn nhân viên có vùng header và main', async () => {
    signIn('ROLE_STAFF');
    renderWithProviders(<StaffShell />);

    expect(screen.getByRole('banner')).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
  });

  it('thanh bên quản trị có tên riêng và chữ trên avatar đủ tương phản', async () => {
    signIn('ROLE_ADMIN');
    renderWithProviders(<AdminShell />);

    expect(screen.getByRole('complementary', { name: 'Menu quản trị' })).toBeInTheDocument();
    expect(await screen.findByText('NM')).toHaveStyle({ color: '#fff' });
  });

  it('trang chặn quyền có vùng main và tiêu đề cấp một', async () => {
    signIn('ROLE_USER');
    renderWithProviders(<RequireRole role="admin">nội dung</RequireRole>);

    expect(await screen.findByRole('heading', { level: 1, name: 'Không có quyền' })).toBeInTheDocument();
    expect(screen.getByRole('main')).toBeInTheDocument();
  });
});
