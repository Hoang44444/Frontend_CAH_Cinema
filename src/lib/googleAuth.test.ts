import { beforeEach, describe, expect, it } from 'vitest';
import { googleAuthUrl, readGoogleReturn } from './googleAuth';

const token = (nonce: string) => `h.${btoa(JSON.stringify({ nonce }))}.s`;

describe('đăng nhập Google', () => {
  beforeEach(() => sessionStorage.clear());

  function start() {
    const query = new URL(googleAuthUrl('client-1', '/my-tickets')).searchParams;
    return { state: query.get('state')!, nonce: query.get('nonce')!, query };
  }

  it('nhận token khi state và nonce khớp, và chỉ dùng được một lần', () => {
    const { state, nonce, query } = start();
    expect(query.get('client_id')).toBe('client-1');
    const hash = `#id_token=${token(nonce)}&state=${state}`;
    expect(readGoogleReturn(hash)).toEqual({ redirect: '/my-tickets', idToken: token(nonce) });
    expect(readGoogleReturn(hash)?.idToken).toBeUndefined();
  });

  it('từ chối token có state hoặc nonce lạ', () => {
    const first = start();
    expect(readGoogleReturn(`#id_token=${token(first.nonce)}&state=khac`)?.invalid).toBe(true);
    const second = start();
    expect(readGoogleReturn(`#id_token=${token('khac')}&state=${second.state}`)?.invalid).toBe(true);
  });

  it('khách hủy ở trang Google thì không coi là lỗi', () => {
    start();
    expect(readGoogleReturn('#error=access_denied')).toEqual({ redirect: '/my-tickets' });
    expect(readGoogleReturn('')).toBeNull();
  });
});
