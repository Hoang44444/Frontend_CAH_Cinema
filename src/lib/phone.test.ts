import { describe, expect, it } from 'vitest';
import { isValidPhone, normalizePhone } from './phone';

describe('số điện thoại', () => {
  it.each(['', '090123456', '09012345678', '0901 234 567'])('chấp nhận "%s"', (value) => {
    expect(isValidPhone(value)).toBe(true);
  });
  it.each(['09012345', '090123456789', '0901abc123'])('từ chối "%s"', (value) => {
    expect(isValidPhone(value)).toBe(false);
  });
  it('bỏ dấu cách trước khi gửi', () => expect(normalizePhone('0901 234 567')).toBe('0901234567'));
});
