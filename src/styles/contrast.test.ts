import { describe, expect, it } from 'vitest';
// vitest thay nội dung file .css bằng chuỗi rỗng, nên đọc thẳng từ đĩa.
import { readFileSync } from 'node:fs';

const read = (path: string): string => readFileSync(`src/${path}`, 'utf8');
const tokens = read('styles/tokens.css');

/** Đổi `var(--x)` thành mã màu khai trong tokens.css. */
function hex(color: string): string {
  const name = /^var\((--[\w-]+)\)$/.exec(color)?.[1];
  const value = name ? new RegExp(`${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(tokens)?.[1] : color;
  if (!value) throw new Error(`Không tìm thấy màu ${color}`);
  return value;
}

function luminance(color: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((at) => parseInt(hex(color).slice(at, at + 2), 16) / 255)
    .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function ratio(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

/** Phần khai báo của luật CSS đầu tiên có đúng bộ chọn này. */
function rule(file: string, selector: string): string {
  const escaped = selector.replace(/[.[\]='*+?^${}()|\\]/g, '\\$&');
  const body = new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`).exec(read(file))?.[1];
  if (body === undefined) throw new Error(`Không tìm thấy ${selector} trong ${file}`);
  return body;
}

const declared = (file: string, selector: string, property: string) =>
  new RegExp(`(?:^|\\s|;)${property}:\\s*([^;]+);`).exec(rule(file, selector))?.[1];

describe('Tương phản chữ (WCAG 2.2 AA, tối thiểu 4,5:1)', () => {
  it.each([
    ['chữ phụ trên thanh bên quản trị', 'var(--ink-5)', 'var(--surface-sunken)'],
    ['chữ phụ trên nền đã hủy ở lịch chiếu', 'var(--ink-5)', 'var(--accent-soft)'],
    ['nút Thoát trên thanh bên', 'var(--danger-ink)', 'var(--surface-sunken)'],
    ['chữ trên nhãn xám', 'var(--ink-3)', 'var(--surface-disabled)'],
    ['chữ trắng trên nền thành công', '#ffffff', 'var(--ok)'],
    ['chữ trắng trên nền lỗi', '#ffffff', 'var(--danger)'],
    ['chữ trắng trên nền thương hiệu', '#ffffff', 'var(--accent)'],
  ])('%s', (_name, text, background) => {
    expect(ratio(text, background)).toBeGreaterThanOrEqual(4.5);
  });

  it.each(['p', 'k', 't13', 't16', 't18'])('nhãn độ tuổi %s', (rating) => {
    const text = declared('components/ui/ui.css', '.badge--rating', 'color')!;
    expect(ratio(text, `var(--rate-${rating})`)).toBeGreaterThanOrEqual(4.5);
  });

  it('chữ trên khung ảnh bìa chưa có ảnh', () => {
    // Màu nền đặt ngay trong AdminPromotionsPage.
    expect(ratio(declared('pages/admin/admin.css', '.cover-ph', 'color')!, '#c8d8ea')).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ['pages/admin/admin.css', '.timeline__block-time'],
    ['pages/admin/admin.css', '.kpi--hero .kpi__label'],
    ['components/ui/ui.css', '.toast__close'],
  ])('%s: "%s" không bị làm mờ', (file, selector) => {
    expect(declared(file, selector, 'opacity') ?? '1').toBe('1');
  });
});
