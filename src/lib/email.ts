export const EMAIL_ERROR = 'Email không đúng định dạng.';

/** Optional field: empty is fine, otherwise name@domain.tld. */
export const isValidEmail = (value: string): boolean => {
  const email = value.trim();
  return email === '' || /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/.test(email);
};
