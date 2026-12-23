import { bookingApi } from '@/api/endpoints';
import type { MomoPayResponse } from '@/api/types';

const ONLINE_METHODS = ['STRIPE', 'VNPAY', 'MOMO'];

export const isOnlineMethod = (method: string | null | undefined): boolean =>
  ONLINE_METHODS.includes(method ?? '');

export interface PayCode {
  /** Text to encode as a QR image. */
  qr: string;
  /** Page where the customer can pay instead of scanning. */
  payUrl: string | null;
}

/** Asks the backend for something the customer can scan at the counter. */
export async function requestPayCode(bookingId: number, method: 'VNPAY' | 'MOMO'): Promise<PayCode> {
  const requestId = `BK${bookingId}-${Date.now()}`;
  const checkout: MomoPayResponse =
    method === 'VNPAY'
      ? await bookingApi.vnpayPay(bookingId, requestId)
      : await bookingApi.momoPay(bookingId, requestId);
  // MoMo's qrCodeUrl is the QR payload itself, not the address of an image.
  const qr = checkout.qrCodeUrl || checkout.payUrl;
  if (!qr) throw new Error('Cổng thanh toán chưa trả về mã. Vui lòng thử lại.');
  return { qr, payUrl: checkout.payUrl || null };
}

/** Asks the backend for the gateway page of a PENDING booking. */
export async function requestPayUrl(bookingId: number, method: string): Promise<string | null> {
  // A unique id per attempt, required by the VNPay / MoMo endpoints.
  const requestId = `BK${bookingId}-${Date.now()}`;
  if (method === 'STRIPE') return (await bookingApi.stripePay(bookingId)).payUrl;
  if (method === 'VNPAY') return (await bookingApi.vnpayPay(bookingId, requestId)).payUrl;
  const checkout = await bookingApi.momoPay(bookingId, requestId);
  return checkout.payUrl ?? checkout.deeplink ?? checkout.qrCodeUrl ?? null;
}
