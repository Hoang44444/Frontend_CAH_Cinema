import { expect, test } from '../../fixtures/mock';
import { ok } from '../../fixtures/mock-api';

test.use({ viewport: { width: 393, height: 851 } });

test('STAFF-01 màn hủy vé dùng được trên điện thoại @P1', async ({ page, mockApi, loginAs }) => {
  await loginAs('ROLE_STAFF');
  mockApi.on('GET', '/api/v1/staff/refunds', ok([]));
  mockApi.on(
    'GET',
    '/api/v1/staff/bookings/:bookingId/cancellation-quote',
    ok({
      bookingId: 501,
      showtimeStartTime: '2030-01-10T19:00:00',
      quoteTime: '2030-01-09T14:00:00',
      hoursUntilShowtime: 29,
      ticketRefundRate: 0.8,
      netSeatAmount: 170_000,
      ticketRefundAmount: 136_000,
      netFoodAmount: 0,
      foodRefundAmount: 0,
      totalRefundAmount: 136_000,
      retainedAmount: 34_000,
      canCancel: true,
      reason: null,
      quoteToken: 'q',
    }),
  );

  await page.goto('/staff/refunds');
  await page.getByLabel('Mã booking').fill('501');
  // Click thật: thất bại nếu cột bên phải đè lên nút.
  await page.getByRole('button', { name: 'Báo giá hủy' }).click();

  await expect(page.getByRole('button', { name: /^Hủy booking/ })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, 'trang bị cuộn ngang').toBeLessThanOrEqual(0);
});
