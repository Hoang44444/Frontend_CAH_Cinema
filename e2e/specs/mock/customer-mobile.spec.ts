import type { Page } from '@playwright/test';
import { expect, test } from '../../fixtures/mock';
import { ok } from '../../fixtures/mock-api';
import { seedStorage } from '../../fixtures/storage';
import { aSeat, aShowtimeContext } from '../../mocks/factories';

const SHOWTIME_ID = 77;
/** Rộng hơn mọi điện thoại: 10 ghế một hàng. */
const SEATS = Array.from({ length: 10 }, (_, i) => aSeat({ seatId: i + 1, row: 1, col: i + 1 }));

async function expectNoPageOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'trang bị cuộn ngang').toBeLessThanOrEqual(0);
}

for (const width of [320, 393, 768]) {
  test.describe(`màn hình rộng ${width}px`, () => {
    test.use({ viewport: { width, height: 851 } });

    test(`SEAT-GUI-02 cuộn tới và bấm được cả ghế đầu lẫn ghế cuối hàng (${width}px) @P1`, async ({
      page,
      mockApi,
      loginAs,
    }) => {
      await loginAs('ROLE_USER');
      await seedStorage(page, {
        session: { [`cah.showtime.${SHOWTIME_ID}`]: JSON.stringify(aShowtimeContext({ showtimeId: SHOWTIME_ID })) },
      });
      mockApi.on('GET', '/api/v1/public/seats', ok(SEATS));
      mockApi.on('POST', '/api/v1/seats/pre-lock', ok(null));

      await page.goto(`/booking/showtimes/${SHOWTIME_ID}/seats`);
      for (const name of ['A1', 'A10']) {
        const seat = page.getByRole('button', { name: new RegExp(`^Ghế ${name} `) });
        // Click thật: ghế nằm ngoài mép trái vùng cuộn thì không bấm được.
        await seat.click({ timeout: 5_000 });
        await expect(seat).toHaveAttribute('aria-pressed', 'true');
      }
      await expectNoPageOverflow(page);
    });

    test(`ACS-GUI-03 trang danh sách phim không cuộn ngang (${width}px) @P1`, async ({ page }) => {
      await page.goto('/movies');

      await expect(page.locator('section').getByRole('button', { name: 'Tìm' })).toBeInViewport({ ratio: 1 });
      await expectNoPageOverflow(page);
    });

    for (const role of ['guest', 'ROLE_USER', 'ROLE_ADMIN'] as const) {
      test(`ACS-GUI-03 trang chủ không cuộn ngang, đủ lối đi trên header: ${role} (${width}px) @P1`, async ({
        page,
        loginAs,
      }) => {
        if (role !== 'guest') await loginAs(role);
        await page.goto('/');

        const header = page.getByRole('banner');
        const account = role === 'guest' ? 'Đăng nhập' : /^Tài khoản/;
        for (const name of ['Phim', 'Rạp', 'Ưu đãi', 'Thành viên', account]) {
          await expect(header.getByRole('link', { name })).toBeInViewport({ ratio: 1 });
        }
        if (role !== 'guest') await expect(header.getByRole('link', { name: 'Vé của tôi' })).toBeInViewport({ ratio: 1 });
        await expect(header.getByLabel('Tìm phim')).toBeInViewport({ ratio: 1 });
        await expectNoPageOverflow(page);
      });
    }
  });
}
