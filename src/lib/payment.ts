import { bookingApi } from '@/api/endpoints';

const ONLINE_METHODS = ['STRIPE', 'VNPAY', 'MOMO'];

export const isOnlineMethod = (method: string | null | undefined): boolean =>
  ONLINE_METHODS.includes(method ?? '');

/** Asks the backend for the gateway page of a PENDING booking. */
export async function requestPayUrl(bookingId: number, method: string): Promise<string | null> {
  // A unique id per attempt, required by the VNPay / MoMo endpoints.
  const requestId = `BK${bookingId}-${Date.now()}`;
  if (method === 'STRIPE') return (await bookingApi.stripePay(bookingId)).payUrl;
  if (method === 'VNPAY') return (await bookingApi.vnpayPay(bookingId, requestId)).payUrl;
  const checkout = await bookingApi.momoPay(bookingId, requestId);
  return checkout.payUrl ?? checkout.deeplink ?? checkout.qrCodeUrl ?? null;
}
