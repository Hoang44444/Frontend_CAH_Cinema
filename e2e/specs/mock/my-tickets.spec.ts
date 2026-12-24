import { expect, test } from '../../fixtures/mock';
import { ok } from '../../fixtures/mock-api';
import { anInvoice, emptyPage } from '../../mocks/factories';

test('TIX-09 vé đã hủy: nói rõ đã hủy, không mời đưa mã QR @P1', async ({ page, mockApi, loginAs }) => {
  await loginAs('ROLE_USER');
  mockApi.on(
    'GET',
    '/api/v1/users/me/bookings',
    ok({ ...emptyPage(), content: [anInvoice({ bookingId: 42, bookingStatus: 'CANCELLED' })], totalElements: 1 }),
  );

  await page.goto('/my-tickets');
  await page.getByRole('button', { name: 'Đã hủy', exact: true }).click();

  await expect(page.getByTestId('booking-42')).toContainText('ĐÃ HỦY');
  await expect(page.getByText('Vé này đã hủy nên không còn mã QR.')).toBeVisible();
  await expect(page.getByText('CANCELLED')).toBeHidden();
  await expect(page.getByText(/^Đưa mã QR/)).toBeHidden();
});

test('Trang tài khoản chỉ hiện 5 hóa đơn gần nhất khi API trả nhiều hơn @P2', async ({ page, mockApi, loginAs }) => {
  const user = await loginAs('ROLE_USER');
  const recentInvoices = Array.from({ length: 7 }, (_, i) =>
    anInvoice({ bookingId: 50 - i, movieTitle: `Phim ${i + 1}` }),
  );
  mockApi.on('GET', '/api/v1/users/me', ok({ user, recentInvoices }));

  await page.goto('/account');

  await expect(page.getByText('Phim 5 · 2D')).toBeVisible();
  await expect(page.getByText('Phim 6 · 2D')).toBeHidden();
});

for (const width of [1440, 393]) {
  test(`Bấm vé ở cuối danh sách dài thì thấy ngay chi tiết (${width}px) @P1`, async ({ page, mockApi, loginAs }) => {
    await page.setViewportSize({ width, height: 851 });
    await loginAs('ROLE_USER');
    const content = Array.from({ length: 10 }, (_, i) => anInvoice({ bookingId: 50 - i, bookingStatus: 'CANCELLED' }));
    mockApi.on('GET', '/api/v1/users/me/bookings', ok({ ...emptyPage(), content, totalElements: 10 }));

    await page.goto('/my-tickets');
    await page.getByTestId('booking-41').click();

    await expect(page.getByText('#BK-41')).toBeInViewport();
  });
}
