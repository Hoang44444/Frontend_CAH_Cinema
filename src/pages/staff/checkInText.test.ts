import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/http';
import { describeCheckInFailure, foodStatusLabel } from './checkInText';

const rejected = (message: string, code = 'VALIDATION_FAILED', status = 400) =>
  describeCheckInFailure(new ApiError(status, message, code, null));
const GENERIC = 'Vé không hợp lệ để vào phòng. Kiểm tra lại với khách hoặc báo quản lý.';
const SYSTEM = 'Hệ thống đang gặp lỗi nên chưa soát được vé. Vui lòng quét lại hoặc báo quản lý.';

describe('lý do từ chối vé', () => {
  const state = 'Đơn hàng không ở trạng thái hợp lệ để check-in';

  it.each([
    [`${state} (CANCELLED)`, 'Đơn đặt vé đã bị hủy nên vé không dùng được.'],
    [`${state} (REFUNDED)`, 'Đơn đặt vé đã được hoàn tiền nên vé không dùng được.'],
    [`${state} (EXPIRED)`, 'Đơn đặt vé đã hết hạn do chưa thanh toán.'],
    ['Booking không tồn tại', 'Đơn đặt vé không tồn tại'],
    ['Vé này đã được check-in trước đó', 'Vé này đã được soát trước đó'],
    [
      'Chưa đến giờ check-in (chỉ được check-in trước giờ chiếu tối đa 30 phút)',
      'Chưa đến giờ soát vé (chỉ được soát trước giờ chiếu tối đa 30 phút)',
    ],
    ['Thông tin vé trong QR không đầy đủ', 'Thông tin vé trong QR không đầy đủ'],
    ['Mã QR vé không hợp lệ hoặc đã hết hạn', 'Mã QR vé không hợp lệ hoặc đã hết hạn'],
    ['Thông tin vé không khớp với mã QR đã quét', 'Thông tin vé không khớp với mã QR đã quét'],
    ['Không tìm thấy thông tin vé trong hệ thống', 'Không tìm thấy thông tin vé trong hệ thống'],
    ['Không tìm thấy thông tin ghế', 'Không tìm thấy thông tin ghế'],
    ['Vé này không hợp lệ hoặc đã bị hủy', 'Vé này không hợp lệ hoặc đã bị hủy'],
    ['Suất chiếu của vé này đã bị hủy', 'Suất chiếu của vé này đã bị hủy'],
    ['Suất chiếu của vé này đã kết thúc', 'Suất chiếu của vé này đã kết thúc'],
    ['Ghế VIP của vé này đã đổi', 'Ghế VIP của vé này đã đổi'],
  ])('%s', (message, shown) => {
    expect(rejected(message)).toEqual({ rejected: true, message: shown });
  });

  it.each([
    `${state} (ON_HOLD)`,
    `${state} (PENDING)`,
    'Vé đang ở trạng thái FULFILLED',
    'INVALID_TICKET',
    'Ticket not found',
    'Lỗi java.lang.NullPointerException',
    'Yêu cầu thất bại (HTTP 400)',
  ])('mã lạ hoặc câu kỹ thuật thành câu chung: %s', (message) => {
    expect(rejected(message)).toEqual({ rejected: true, message: GENERIC });
  });

  it('mã lỗi về vé thì vẫn là từ chối, dù máy chủ trả trạng thái HTTP nào', () => {
    expect(rejected('Vé này đã được check-in trước đó', 'TICKET_ALREADY_USED', 410)).toEqual({
      rejected: true,
      message: 'Vé này đã được soát trước đó',
    });
  });

  it('lỗi máy chủ không bị gọi là vé không hợp lệ', () => {
    expect(rejected('Internal Server Error', 'INTERNAL_ERROR', 500)).toEqual({ rejected: false, message: SYSTEM });
    expect(describeCheckInFailure(new SyntaxError('Unexpected token'))).toEqual({ rejected: false, message: SYSTEM });
  });

  it('mất mạng, hết phiên, thiếu quyền giữ câu sẵn có và không tính là vé sai', () => {
    expect(describeCheckInFailure(new TypeError('Failed to fetch'))).toEqual({
      rejected: false,
      message: 'Không kết nối được tới máy chủ. Vui lòng kiểm tra mạng rồi thử lại.',
    });
    expect(rejected('Unauthorized', 'TOKEN_EXPIRED', 401)).toEqual({
      rejected: false,
      message: 'Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.',
    });
    expect(rejected('Forbidden', 'ACCESS_DENIED', 403)).toEqual({
      rejected: false,
      message: 'Tài khoản của bạn không có quyền thực hiện thao tác này.',
    });
  });
});

describe('tình trạng đồ ăn', () => {
  const items = [{ foodId: 1, foodName: 'Bắp', quantity: 1, price: 50_000 }];

  it.each([
    ['NOT_APPLICABLE', false, items, 'Không áp dụng'],
    ['FULFILLED', false, [], 'Không áp dụng'],
    ['PENDING', false, null, 'Không áp dụng'],
    ['FULFILLED', true, items, 'Giao ngay — lần quét đầu'],
    ['FULFILLED', false, items, 'Đã giao trước đó'],
    ['PENDING', false, items, 'Chưa giao'],
    ['SOMETHING_NEW', false, items, 'Chưa rõ tình trạng đồ ăn'],
  ])('%s, giao ngay %s → %#', (status, now, foodItems, label) => {
    expect(
      foodStatusLabel({
        foodFulfillmentStatus: status as never,
        foodDeliveredNow: now,
        foodItems: foodItems as never,
      }),
    ).toBe(label);
  });
});
