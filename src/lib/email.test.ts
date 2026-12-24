import { describe, expect, it } from 'vitest';
import { isValidEmail } from './email';

describe('email', () => {
  it.each(['', '   ', 'khach@test.local', 'a.b+ve@mail.example.com', ' khach@test.local '])('chấp nhận "%s"', (value) => {
    expect(isValidEmail(value)).toBe(true);
  });
  it.each(['abc', 'abc@', '@test.com', 'abc@test', 'a b@test.com', 'a@@test.com', 'abc@test.', 'abc@.com', 'abc@test..com'])(
    'từ chối "%s"',
    (value) => {
      expect(isValidEmail(value)).toBe(false);
    },
  );
});
