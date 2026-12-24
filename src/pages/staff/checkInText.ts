/** Vietnamese wording for what the check-in endpoint answers. */

import type { CheckInResponseDTO } from '@/api/types';
import { describeError } from '@/components/ui';
import { ApiError } from '@/lib/http';

const INVALID_TICKET = 'Vé không hợp lệ để vào phòng. Kiểm tra lại với khách hoặc báo quản lý.';
const SYSTEM_FAILURE = 'Hệ thống đang gặp lỗi nên chưa soát được vé. Vui lòng quét lại hoặc báo quản lý.';

/** The booking status the backend appends in brackets. */
const BOOKING_STATE: Record<string, string> = {
  CANCELLED: 'Đơn đặt vé đã bị hủy nên vé không dùng được.',
  REFUNDED: 'Đơn đặt vé đã được hoàn tiền nên vé không dùng được.',
  EXPIRED: 'Đơn đặt vé đã hết hạn do chưa thanh toán.',
};

/** Statuses the backend uses to turn a ticket away. */
const REJECTION_STATUSES = [400, 404, 409, 422];

/** Upper-case words that are ordinary text, not internal codes. */
const PLAIN_WORDS = new Set(['VIP', 'IMAX']);

function looksTechnical(message: string): boolean {
  // Whole ASCII upper-case words; the lookarounds keep Vietnamese letters from splitting one.
  const words = message.match(/(?<![\p{L}\p{N}_])[A-Z][A-Z0-9_]*(?![\p{L}\p{N}_])/gu) ?? [];
  const hasCode = words.some((word) => word.includes('_') || (word.length > 2 && !PLAIN_WORDS.has(word)));
  const vietnamese = /[À-ỹ]/.test(message);
  return hasCode || !vietnamese || /Exception/.test(message);
}

function translate(message: string): string {
  const text = message.normalize('NFC');
  const state = /\((CANCELLED|REFUNDED|EXPIRED)\)/.exec(text);
  if (state) return BOOKING_STATE[state[1]];
  if (looksTechnical(text)) return INVALID_TICKET;
  return text
    .replace(/được check-in/g, 'được soát')
    .replace(/^Check-in/, 'Soát vé')
    .replace(/check-in/gi, 'soát vé')
    .replace(/Booking/g, 'Đơn đặt vé')
    .replace(/booking/g, 'đơn đặt vé');
}

/** `rejected` is false when the ticket was never judged (network, session, server). */
export function describeCheckInFailure(error: unknown): { rejected: boolean; message: string } {
  if (error instanceof TypeError) return { rejected: false, message: describeError(error) };
  if (error instanceof ApiError) {
    if (error.status === 401 || error.status === 403) return { rejected: false, message: describeError(error) };
    if (REJECTION_STATUSES.includes(error.status) || error.code?.startsWith('TICKET_')) {
      return { rejected: true, message: translate(error.message) };
    }
  }
  return { rejected: false, message: SYSTEM_FAILURE };
}

export function foodStatusLabel(
  result: Pick<CheckInResponseDTO, 'foodItems' | 'foodDeliveredNow' | 'foodFulfillmentStatus'>,
): string {
  if (result.foodFulfillmentStatus === 'NOT_APPLICABLE' || !result.foodItems?.length) return 'Không áp dụng';
  if (result.foodDeliveredNow) return 'Giao ngay — lần quét đầu';
  if (result.foodFulfillmentStatus === 'FULFILLED') return 'Đã giao trước đó';
  if (result.foodFulfillmentStatus === 'PENDING') return 'Chưa giao';
  return 'Chưa rõ tình trạng đồ ăn';
}
