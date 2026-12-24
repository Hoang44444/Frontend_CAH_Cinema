import { useCallback, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { staffApi } from '@/api/endpoints';
import type { CancellationQuoteDTO, RefundStatus, StaffRefundDTO } from '@/api/types';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Input,
  Loading,
  Modal,
  StatusBadge,
  describeError,
} from '@/components/ui';
import { hhmm, percent, vnd } from '@/lib/format';
import { ApiError } from '@/lib/http';
import { useAuth } from '@/store/auth';
import { useToast } from '@/store/toast';
import './staff.css';

/**
 * A refund as the table and the detail panel show it. Rows come from
 * GET /staff/refunds; the same shape also keeps what this terminal was just told
 * by cancel / claim / payout, so it can be shown before the list catches up, when
 * the list is unreachable, or after a paid refund has left the list.
 */
interface RefundView {
  refundId: number;
  bookingId: number;
  amount: number;
  status: RefundStatus;
  cause: string | null;
  customerName: string | null;
  actorStaffId: number | null;
  actorStaffName: string | null;
  /** Cash was handed over at this terminal. */
  paidHere?: boolean;
}

const REFUNDS_KEY = ['staff', 'refunds'];

const CAUSE_LABEL: Record<string, string> = {
  CUSTOMER_CANCELLED: 'Khách hủy vé',
  SHOWTIME_CANCELLED: 'Suất chiếu bị hủy',
  EXPIRED_LATE_PAYMENT: 'Thanh toán sau khi đơn hết hạn',
  DUPLICATE_CHARGE: 'Khách bị trừ tiền hai lần',
  SEAT_ALLOCATION_FAILED: 'Không xếp được ghế',
  MANUAL_STAFF: 'Nhân viên tạo',
  /** Local only: cancelled here, before the list says why. */
  COUNTER: 'Hủy tại quầy',
};

const causeLabel = (cause: string | null) => CAUSE_LABEL[cause ?? ''] ?? 'Lý do khác';

const isListed = (status: RefundStatus): status is StaffRefundDTO['status'] =>
  status === 'REQUESTED' || status === 'PROCESSING';

const STEPS: Array<{ label: string; reached: (status: RefundStatus) => boolean }> = [
  { label: 'Yêu cầu hoàn tiền', reached: () => true },
  {
    label: 'Nhân viên nhận xử lý',
    reached: (status) => status === 'PROCESSING' || status === 'SUCCEEDED',
  },
  { label: 'Đã chi tiền mặt', reached: (status) => status === 'SUCCEEDED' },
];

/** 4c — cancel a counter booking and pay the refund out in cash. */
export default function RefundsPage() {
  const toast = useToast();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  // Never picked automatically: a selection that moves by itself can pay the wrong refund.
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [own, setOwn] = useState<Record<number, RefundView>>({});

  const [bookingInput, setBookingInput] = useState('');
  const [refundInput, setRefundInput] = useState('');
  const [quote, setQuote] = useState<CancellationQuoteDTO | null>(null);
  const [quoteError, setQuoteError] = useState<string | null>(null);

  // The quote the confirmation dialog was opened with: what staff read is what gets sent.
  const [confirming, setConfirming] = useState<CancellationQuoteDTO | null>(null);
  // A ref, because `isPending` only turns true a tick after the first click.
  const cancelSent = useRef(false);
  const closeConfirm = useCallback(() => {
    if (!cancelSent.current) setConfirming(null);
  }, []);

  const list = useQuery({
    queryKey: REFUNDS_KEY,
    queryFn: () => staffApi.listRefunds(),
    refetchInterval: 15_000,
    staleTime: 0,
  });

  const rows: RefundView[] = (list.data ?? []).filter((row) => own[row.refundId]?.status !== 'SUCCEEDED');
  const known = selectedId === null ? undefined : own[selectedId];
  // A paid refund stays on screen; a pending one missing from a loaded list is no longer pending.
  const selected =
    known?.status === 'SUCCEEDED'
      ? known
      : (rows.find((row) => row.refundId === selectedId) ??
        (known && (!list.data || !isListed(known.status)) ? known : null));

  /** Who else is handling a refund, or null when this user may act on it. */
  const takenBy = (row: RefundView) =>
    row.status === 'PROCESSING' && row.actorStaffId != null && row.actorStaffId !== user?.userId
      ? (row.actorStaffName ?? 'Nhân viên khác')
      : null;

  const refreshList = () => void queryClient.invalidateQueries({ queryKey: REFUNDS_KEY });

  const findKnown = (refundId: number): RefundView | undefined =>
    queryClient.getQueryData<StaffRefundDTO[]>(REFUNDS_KEY)?.find((row) => row.refundId === refundId) ??
    own[refundId];

  /** Applies what the server just answered, without waiting for the next refresh. */
  async function remember(next: RefundView) {
    // A refresh sent before this answer would put the old state back.
    await queryClient.cancelQueries({ queryKey: REFUNDS_KEY });
    queryClient.setQueryData<StaffRefundDTO[]>(REFUNDS_KEY, (data) => {
      if (!data) return data;
      const { status } = next;
      if (!isListed(status)) return data.filter((row) => row.refundId !== next.refundId);
      const old = data.find((row) => row.refundId === next.refundId);
      const row: StaffRefundDTO = {
        claimedAt: null,
        createdAt: '',
        ...old,
        ...next,
        status,
        cause: next.cause ?? '',
      };
      return old ? data.map((item) => (item === old ? row : item)) : [row, ...data];
    });
    setOwn((current) => ({ ...current, [next.refundId]: next }));
  }

  /** Step 1: quote the cancellation for a booking code. */
  const getQuote = useMutation({
    mutationFn: (bookingId: number) => staffApi.cancellationQuote(bookingId),
    onSuccess: (data) => {
      setQuote(data);
      setQuoteError(null);
    },
    onError: (error) => {
      setQuote(null);
      setQuoteError(describeError(error));
    },
  });

  /** Step 2: cancel with the quote token; the response carries the refund id. */
  const cancelBooking = useMutation({
    mutationFn: (payload: { bookingId: number; quoteToken: string | null }) =>
      staffApi.cancelBooking(payload.bookingId, {
        quoteToken: payload.quoteToken,
        reason: 'Hủy tại quầy',
      }),
    onSuccess: async (result) => {
      if (result.refundId && result.refundStatus) {
        await remember({
          refundId: result.refundId,
          bookingId: result.bookingId,
          amount: Number(result.refundAmount ?? 0),
          status: result.refundStatus,
          cause: 'COUNTER',
          customerName: null,
          actorStaffId: null,
          actorStaffName: null,
        });
        setSelectedId(result.refundId);
        toast.success(`Đã hủy booking. Yêu cầu hoàn tiền #${result.refundId} đã được tạo.`);
      } else {
        toast.success('Đã hủy booking. Không có khoản nào cần hoàn tiền.');
      }
      setConfirming(null);
      setQuote(null);
      setBookingInput('');
    },
    onError: (error) => {
      setConfirming(null);
      if (error instanceof ApiError && error.code === 'QUOTE_EXPIRED_OR_CHANGED') {
        setQuote(null);
        setQuoteError(`${describeError(error)}. Bấm “Báo giá hủy” để lấy báo giá mới.`);
      } else {
        toast.error(error);
      }
    },
    onSettled: () => {
      cancelSent.current = false;
      refreshList();
    },
  });

  function confirmCancel() {
    if (!confirming || cancelSent.current) return;
    cancelSent.current = true;
    cancelBooking.mutate({ bookingId: confirming.bookingId, quoteToken: confirming.quoteToken });
  }

  /** Atomic claim: only one staff member can own a refund. */
  const claim = useMutation({
    // `from` is what was selected when asked, so a late answer never pulls the panel away.
    mutationFn: ({ refundId }: { refundId: number; from: number | null }) => staffApi.claimRefund(refundId),
    onSuccess: async (result, { from }) => {
      const before = findKnown(result.refundId);
      await remember({
        refundId: result.refundId,
        bookingId: result.bookingId,
        amount: Number(result.amount),
        status: result.status,
        cause: before?.cause ?? null,
        customerName: before?.customerName ?? null,
        actorStaffId: result.actorStaffId,
        actorStaffName: result.actorStaffId === user?.userId ? (user?.name ?? null) : null,
      });
      setSelectedId((current) => (current === from ? result.refundId : current));
      toast.success(result.message ?? 'Đã nhận xử lý yêu cầu hoàn tiền.');
    },
    // A failure often means someone else claimed it, so refresh either way.
    onError: (error) => toast.error(error),
    onSettled: refreshList,
  });

  const payout = useMutation({
    mutationFn: (refundId: number) => staffApi.confirmCashPayout(refundId),
    onSuccess: async (result) => {
      const before = findKnown(result.refundId);
      await remember({
        refundId: result.refundId,
        bookingId: result.bookingId,
        amount: Number(result.amount),
        status: result.status,
        cause: before?.cause ?? null,
        customerName: before?.customerName ?? null,
        actorStaffId: result.actorStaffId,
        actorStaffName: before?.actorStaffName ?? null,
        paidHere: result.status === 'SUCCEEDED',
      });
      toast.success(result.message ?? 'Đã xác nhận chi tiền mặt cho khách.');
    },
    onError: (error) => toast.error(error),
    onSettled: refreshList,
  });

  return (
    <div className="staff-two" style={{ gridTemplateColumns: 'minmax(0, 1fr) 400px' }}>
      <div className="refund-page">
        <div className="row-between" style={{ alignItems: 'flex-end', flexWrap: 'wrap', gap: 12 }}>
          <h1 className="display" style={{ fontSize: 44 }}>
            Hủy &amp; hoàn tiền
          </h1>
        </div>

        {/* Look a booking up and quote its cancellation */}
        <Card pad>
          <div className="stack" style={{ gap: 12 }}>
            <span style={{ fontWeight: 700, fontSize: 15 }}>Tra mã booking để báo giá hủy</span>
            <form
              style={{ display: 'flex', gap: 8 }}
              onSubmit={(event) => {
                event.preventDefault();
                const id = Number(bookingInput.replace(/\D/g, ''));
                if (Number.isFinite(id) && id > 0) getQuote.mutate(id);
              }}
            >
              <Input
                small
                inputMode="numeric"
                placeholder="Mã booking, ví dụ 20431"
                value={bookingInput}
                onChange={(event) => setBookingInput(event.target.value)}
                style={{ maxWidth: 280 }}
                aria-label="Mã booking"
              />
              <Button type="submit" variant="dark" size="xs" loading={getQuote.isPending}>
                Báo giá hủy
              </Button>
            </form>

            {quoteError && <span className="field__error">{quoteError}</span>}

            {quote && (
              <div className="quote" style={{ background: 'var(--surface-muted)' }}>
                <div className="quote__row">
                  <span style={{ color: 'var(--ink-4)' }}>Booking</span>
                  <span className="mono" style={{ fontWeight: 700 }}>
                    #BK-{quote.bookingId}
                  </span>
                </div>
                <div className="quote__row">
                  <span style={{ color: 'var(--ink-4)' }}>Suất chiếu</span>
                  <span>
                    {hhmm(quote.showtimeStartTime)} · còn {Math.max(0, Math.round(quote.hoursUntilShowtime))} giờ
                  </span>
                </div>
                <div className="quote__row">
                  <span style={{ color: 'var(--ink-4)' }}>
                    Tiền vé (hoàn {percent(quote.ticketRefundRate)})
                  </span>
                  <span>{vnd(quote.ticketRefundAmount)}</span>
                </div>
                <div className="quote__row">
                  <span style={{ color: 'var(--ink-4)' }}>Đồ ăn chưa giao</span>
                  <span>{vnd(quote.foodRefundAmount)}</span>
                </div>
                <div className="quote__row">
                  <span style={{ color: 'var(--ink-4)' }}>Giữ lại</span>
                  <span>{vnd(quote.retainedAmount)}</span>
                </div>
                <div className="divider" />
                <div className="quote__row" style={{ alignItems: 'baseline' }}>
                  <span style={{ fontWeight: 600 }}>Tổng hoàn</span>
                  <span className="quote__total">{vnd(quote.totalRefundAmount)}</span>
                </div>

                {quote.canCancel ? (
                  <Button
                    variant="danger"
                    size="sm"
                    onClick={() => setConfirming(quote)}
                  >
                    Hủy booking &amp; tạo yêu cầu hoàn tiền
                  </Button>
                ) : (
                  <div className="callout callout--danger">
                    {quote.reason ?? 'Booking này không thể hủy theo chính sách hiện hành.'}
                  </div>
                )}
              </div>
            )}
          </div>
        </Card>

        {/* Work queue */}
        {list.data && list.isError && (
          <div className="callout callout--notice row-between" style={{ gap: 12 }} role="alert">
            <span>Chưa làm mới được danh sách, đang hiện dữ liệu cũ.</span>
            <Button variant="outline" size="xs" onClick={() => void list.refetch()}>
              Thử lại
            </Button>
          </div>
        )}

        <div className="table">
          <div className="table__head" style={{ gridTemplateColumns: '110px 1.4fr 1fr 110px 140px' }}>
            <span>MÃ HOÀN</span>
            <span>KHÁCH · BOOKING</span>
            <span>LÝ DO</span>
            <span style={{ textAlign: 'right' }}>SỐ TIỀN</span>
            <span>TRẠNG THÁI</span>
          </div>

          {!list.data ? (
            // errorUpdateCount, not isError: each poll would otherwise flash the spinner again.
            list.errorUpdateCount === 0 ? (
              <Loading inline label="Đang tải yêu cầu hoàn tiền…" />
            ) : (
              <ErrorState
                error={
                  new Error(
                    'Không tải được danh sách yêu cầu hoàn tiền. Vẫn nhận xử lý được bằng mã hoàn tiền ở cột bên phải.',
                  )
                }
                onRetry={() => void list.refetch()}
              />
            )
          ) : rows.length === 0 ? (
            <EmptyState
              title="Chưa có yêu cầu hoàn tiền nào đang chờ"
              description="Yêu cầu mới sẽ tự hiện ở đây."
            />
          ) : (
            rows.map((row) => (
              <button
                type="button"
                key={row.refundId}
                className="table__row table__row--clickable"
                style={{ gridTemplateColumns: '110px 1.4fr 1fr 110px 140px' }}
                data-selected={row.refundId === selectedId}
                onClick={() => setSelectedId(row.refundId)}
              >
                <span className="mono" style={{ fontWeight: 700 }}>
                  RF-{row.refundId}
                </span>
                <div className="stack" style={{ gap: 2, minWidth: 0, textAlign: 'left' }}>
                  <span style={{ fontWeight: 600 }}>{row.customerName ?? `Booking #${row.bookingId}`}</span>
                  <span style={{ fontSize: 11, color: 'var(--ink-4)' }}>#BK-{row.bookingId}</span>
                </div>
                <span style={{ color: 'var(--ink-3)' }}>{causeLabel(row.cause)}</span>
                <span className="mono" style={{ textAlign: 'right', fontWeight: 700 }}>
                  {vnd(row.amount)}
                </span>
                <div className="stack" style={{ gap: 2, justifySelf: 'start', alignItems: 'flex-start' }}>
                  <StatusBadge status={row.status} />
                  {takenBy(row) && (
                    <span style={{ fontSize: 11, color: 'var(--ink-4)' }}>{takenBy(row)} đang xử lý</span>
                  )}
                </div>
              </button>
            ))
          )}
        </div>
      </div>

      {/* ---- Detail / actions ---- */}
      <aside className="staff-pane-right" aria-label="Chi tiết hoàn tiền">
        <div className="stack" style={{ gap: 8 }}>
          <span className="kicker">MỞ YÊU CẦU HOÀN TIỀN THEO MÃ</span>
          <form
            style={{ display: 'flex', gap: 8 }}
            onSubmit={(event) => {
              event.preventDefault();
              const id = Number(refundInput.replace(/\D/g, ''));
              if (!Number.isFinite(id) || id <= 0) return;
              // Claiming returns amount, booking and status, so it works without the list.
              claim.mutate({ refundId: id, from: selectedId });
              setRefundInput('');
            }}
          >
            <Input
              small
              inputMode="numeric"
              placeholder="Mã hoàn tiền"
              value={refundInput}
              onChange={(event) => setRefundInput(event.target.value)}
              aria-label="Mã hoàn tiền"
            />
            <Button type="submit" variant="outline" size="xs" style={{ height: 42 }} loading={claim.isPending}>
              Nhận xử lý
            </Button>
          </form>
        </div>

        <div className="divider" />

        {!selected ? (
          selectedId !== null && list.data ? (
            <EmptyState
              title={`Yêu cầu RF-${selectedId} không còn chờ xử lý`}
              description="Có thể đã được chi ở quầy khác. Kiểm tra lại trước khi đưa tiền cho khách."
            />
          ) : (
            <EmptyState title="Chọn một yêu cầu" description="Bấm vào một dòng ở bảng bên trái." />
          )
        ) : (
          <>
            <div className="stack" style={{ gap: 4 }}>
              <span className="mono" style={{ fontWeight: 700, fontSize: 13, color: 'var(--ink-4)' }}>
                RF-{selected.refundId} · #BK-{selected.bookingId}
              </span>
              <span className="display" style={{ fontSize: 34 }}>
                {selected.customerName ?? `Booking #${selected.bookingId}`}
              </span>
              <span style={{ alignSelf: 'flex-start' }}>
                <StatusBadge status={selected.status} />
              </span>
            </div>

            <div className="quote">
              <div className="quote__row">
                <span style={{ color: 'var(--ink-4)' }}>Lý do</span>
                <span>{causeLabel(selected.cause)}</span>
              </div>
              <div className="divider" />
              <div className="quote__row" style={{ alignItems: 'baseline' }}>
                <span style={{ fontWeight: 600 }}>Chi trả tiền mặt</span>
                <span className="quote__total" style={{ fontSize: 30 }}>
                  {vnd(selected.amount)}
                </span>
              </div>
            </div>

            <div className="refund-steps">
              {STEPS.map((step, index) => {
                const done = step.reached(selected.status);
                return (
                  <div className="refund-step" key={step.label} data-done={done}>
                    <span className="refund-step__n">{done ? '✓' : index + 1}</span>
                    <span className="refund-step__label">{step.label}</span>
                  </div>
                );
              })}
            </div>

            <div className="grow" />

            <span className="note">
              Mỗi yêu cầu chỉ một nhân viên được nhận xử lý. Chỉ bấm xác nhận sau khi đã đưa tiền cho khách.
            </span>

            {takenBy(selected) && (
              <div className="callout callout--notice">
                {takenBy(selected)} đang xử lý yêu cầu này. Không chi tiền ở quầy này.
              </div>
            )}

            {/* Keyed by refund, so focus never carries over to another refund's button. */}
            {(selected.status === 'REQUESTED' ||
              (selected.status === 'PROCESSING' && selected.actorStaffId == null)) && (
              <Button
                key={`claim-${selected.refundId}`}
                size="md"
                block
                style={{ height: 52, borderRadius: 12 }}
                loading={claim.isPending}
                onClick={() => claim.mutate({ refundId: selected.refundId, from: selectedId })}
              >
                Nhận xử lý
              </Button>
            )}

            {selected.status === 'PROCESSING' && selected.actorStaffId != null && !takenBy(selected) && (
              <Button
                key={`pay-${selected.refundId}`}
                size="md"
                block
                style={{ height: 52, borderRadius: 12 }}
                loading={payout.isPending}
                disabled={claim.isPending}
                onClick={() => payout.mutate(selected.refundId)}
              >
                Xác nhận đã chi tiền mặt
              </Button>
            )}

            {selected.paidHere && (
              <div className="callout callout--notice" role="status">
                Đã chi {vnd(selected.amount)} tiền mặt cho yêu cầu RF-{selected.refundId}.
              </div>
            )}

            {selected.status === 'SUCCEEDED' && (
              <Button variant="quiet" size="md" block style={{ height: 52, borderRadius: 12 }} disabled>
                Đã hoàn tất
              </Button>
            )}

            {(selected.status === 'FAILED' ||
              selected.status === 'UNKNOWN' ||
              selected.status === 'REVIEW_REQUIRED') && (
              <div className="callout callout--danger">
                Yêu cầu này cần đối soát thủ công — chuyển cho admin xử lý ở trang Đối soát.
              </div>
            )}
          </>
        )}
      </aside>

      <Modal open={confirming !== null} onClose={closeConfirm} width={440} labelledBy="cancel-confirm-title">
        {confirming && (
          <>
            <span className="display" id="cancel-confirm-title" style={{ fontSize: 26, fontWeight: 800 }}>
              Hủy booking #BK-{confirming.bookingId}?
            </span>
            <span style={{ fontSize: 14 }}>
              {confirming.totalRefundAmount > 0 ? (
                <>
                  Số tiền hoàn cho khách: <strong>{vnd(confirming.totalRefundAmount)}</strong>.
                </>
              ) : (
                'Khách không được hoàn tiền (0đ).'
              )}{' '}
              Đã hủy thì không khôi phục được booking.
            </span>
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Button variant="outline" size="sm" autoFocus disabled={cancelBooking.isPending} onClick={closeConfirm}>
                Quay lại
              </Button>
              <Button variant="danger" size="sm" loading={cancelBooking.isPending} onClick={confirmCancel}>
                Xác nhận hủy
              </Button>
            </div>
          </>
        )}
      </Modal>
    </div>
  );
}
