/** Drops the separators people type ("0901 234 567") before validating or sending. */
export const normalizePhone = (value: string): string => value.replace(/[\s.-]/g, '');

export const PHONE_ERROR = 'Số điện thoại phải gồm 9–11 chữ số.';

/** Optional field: empty is fine, otherwise 9–11 digits. */
export const isValidPhone = (value: string): boolean => {
  const phone = normalizePhone(value);
  return phone === '' || /^\d{9,11}$/.test(phone);
};
