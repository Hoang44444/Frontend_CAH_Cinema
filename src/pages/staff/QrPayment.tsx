import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { bookingApi } from '@/api/endpoints';
import type { BookingStatus } from '@/api/types';
import { Button, Loading, Modal, describeError } from '@/components/ui';
import { mmss, secondsUntil, vnd } from '@/lib/format';
import { requestPayCode } from '@/lib/payment';
import type { QrOrder } from '@/store/counterOrders';

const POLL_MS = 3000;

export interface QrResult {
  status: BookingStatus;
  /** False when the outcome came in with the dialog closed. */
  seen: boolean;
}

export function qrOutcome(status: BookingStatus): { paid: boolean; message: string } {
  if (status === 'PAID' || status === 'CHECKED_IN') {
    return { paid: true, message: 'Khách đã thanh toán. Đơn hoàn tất.' };
  }
  if (status === 'EXPIRED') {
    return { paid: false, message: 'Đơn đã hết hạn mà chưa được thanh toán. Ghế đã được mở bán lại.' };
  }
  return { paid: false, message: 'Đơn đã bị hủy. Kiểm tra lại giao dịch trước khi trả lời khách.' };
}

const METHOD_LABEL: Record<QrOrder['method'], string> = { VNPAY: 'VNPay', MOMO: 'MoMo' };

/**
 * One counter order waiting for its QR payment: the dialog the customer scans, and a
 * line in the order panel to bring it back while staff serve somebody else.
 */
export function QrPayment({
  order: { booking, method },
  open,
  onOpen,
  onClose,
  onDone,
}: {
  order: QrOrder;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  onDone: (result: QrResult) => void;
}) {
  const { bookingId } = booking;

  const status = useQuery({
    queryKey: ['counter-payment', bookingId, 'status'],
    queryFn: () => bookingApi.status(bookingId),
    refetchInterval: (query) => ((query.state.data?.status ?? 'PENDING') === 'PENDING' ? POLL_MS : false),
    // The payment page opens in another tab, which hides this one.
    refetchIntervalInBackground: true,
  });
  const state = status.data?.status ?? 'PENDING';
  const settled = state !== 'PENDING';
  const outcome = qrOutcome(state);

  const code = useQuery({
    queryKey: ['counter-payment', bookingId, 'code'],
    queryFn: () => requestPayCode(bookingId, method),
    enabled: !settled,
    staleTime: Infinity,
    retry: false,
    refetchOnReconnect: false,
  });

  const [secondsLeft, setSecondsLeft] = useState(() => secondsUntil(booking.expiresAt));
  useEffect(() => {
    if (settled) return;
    const timer = window.setInterval(() => setSecondsLeft(secondsUntil(booking.expiresAt)), 1000);
    return () => window.clearInterval(timer);
  }, [booking.expiresAt, settled]);

  useEffect(() => {
    if (settled && !open) onDone({ status: state, seen: false });
    // Deps: only the moment it settles matters, not the parent's new callbacks.
  }, [settled]);

  const close = () => (settled ? onDone({ status: state, seen: true }) : onClose());
  const titleId = `counter-qr-${bookingId}`;

  return (
    <>
      <div className="counter-waiting">
        <span className="grow">
          Đơn #{bookingId} · {vnd(booking.totalAmount)} chờ khách trả
        </span>
        <Button variant="outline" size="xs" onClick={onOpen}>
          Hiện mã
        </Button>
      </div>

      <Modal open={open} onClose={close} width={420} labelledBy={titleId}>
        <div className="row-between" style={{ alignItems: 'flex-start' }}>
          <div className="stack" style={{ gap: 4 }}>
            <span className="display" id={titleId} style={{ fontSize: 26, fontWeight: 800 }}>
              Thanh toán {METHOD_LABEL[method]}
            </span>
            <span style={{ fontSize: 13, color: 'var(--ink-4)' }}>Đơn #{bookingId}</span>
          </div>
          <button type="button" className="modal__close" aria-label="Đóng" onClick={close}>
            ×
          </button>
        </div>

        <div className="counter-qr">
          <span className="counter-total__due">{vnd(booking.totalAmount)}</span>

          {settled ? (
            <div role="status" className="counter-qr__result" data-paid={outcome.paid}>
              {outcome.message}
            </div>
          ) : secondsLeft === 0 ? (
            <div role="status">Đã hết thời gian thanh toán. Đang kiểm tra kết quả lần cuối…</div>
          ) : (
            <>
              {code.isFetching ? (
                <Loading inline label="Đang lấy mã thanh toán…" />
              ) : code.isError ? (
                <div className="stack" role="alert" style={{ gap: 6 }}>
                  <span className="field__error">Chưa lấy được mã thanh toán.</span>
                  <span style={{ fontSize: 13, color: 'var(--ink-4)' }}>{describeError(code.error)}</span>
                </div>
              ) : code.data ? (
                <>
                  <QRCodeSVG
                    value={code.data.qr}
                    size={280}
                    level="L"
                    marginSize={4}
                    title={`Mã thanh toán ${METHOD_LABEL[method]} cho đơn #${bookingId}`}
                  />
                  <span style={{ fontSize: 13, color: 'var(--ink-3)' }}>Mời khách quét mã để trả tiền.</span>
                  {code.data.payUrl && (
                    <a className="counter-qr__link" href={code.data.payUrl} target="_blank" rel="noreferrer">
                      Mở trang thanh toán
                    </a>
                  )}
                </>
              ) : null}
              <span style={{ fontSize: 13, color: 'var(--ink-4)' }}>
                Còn <span className="mono">{mmss(secondsLeft)}</span> để thanh toán
              </span>
            </>
          )}
        </div>

        {settled ? (
          <Button block onClick={close}>
            Xong
          </Button>
        ) : (
          secondsLeft > 0 && (
            <Button variant="outline" block disabled={code.isFetching} onClick={() => void code.refetch()}>
              {code.isError ? 'Thử lại' : 'Lấy lại mã'}
            </Button>
          )
        )}
      </Modal>
    </>
  );
}
