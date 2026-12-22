import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { userApi } from '@/api/endpoints';
import { ApiError, tokenStore } from '@/lib/http';
import { AuthProvider, useAuth } from './auth';

vi.mock('@/api/endpoints', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/api/endpoints')>();
  return { ...actual, userApi: { ...actual.userApi, me: vi.fn() } };
});

function Probe() {
  const { loading, isAuthenticated } = useAuth();
  return <p>{loading ? 'đang tải' : isAuthenticated ? 'còn phiên' : 'hết phiên'}</p>;
}

describe('kiểm tra lại phiên khi mở trang', () => {
  beforeEach(() => {
    localStorage.clear();
    tokenStore.set('a', 'r', { userId: 1, name: 'An' });
  });

  it.each([
    ['mất mạng', new TypeError('Failed to fetch'), 'còn phiên'],
    ['backend 502', new ApiError(502, 'x', null, null), 'còn phiên'],
    ['token bị từ chối', new ApiError(401, 'x', null, null), 'hết phiên'],
  ])('%s', async (_name, error, expected) => {
    vi.mocked(userApi.me).mockRejectedValue(error);
    render(
      <AuthProvider>
        <Probe />
      </AuthProvider>,
    );
    await waitFor(() => expect(screen.getByText(expected)).toBeInTheDocument());
  });
});
