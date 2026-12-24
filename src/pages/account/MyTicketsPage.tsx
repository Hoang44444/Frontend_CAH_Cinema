import { useEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QRCodeSVG } from 'qrcode.react';
import { bookingApi, userApi } from '@/api/endpoints';
import type { CancellationQuoteDTO, FullInvoiceDTO } from '@/api/types';
import {
  Button,
  EmptyState,
  ErrorState,
  Loading,
  Modal,
  Pill,
  PosterBox,
  StatusBadge,
} from '@/components/ui';
import { ddmm, dowDate, hhmm, percent, vnd } from '@/lib/format';
import { posterTint } from '@/lib/palette';
import { isOnlineMethod, requestPayUrl } from '@/lib/payment';
import { pendingPaymentStore } from '@/store/pendingPayment';
import { useToast } from '@/store/toast';
import './account.css';

const BOOKINGS_KEY = ['my-bookings'];
const PAGE_SIZE = 10;

type Filter = 'all' | 'upcoming' | 'watched' | 'cancelled';

const FILTERS: Array<{ value: Filter; label: string }> = [
  { value: 'all', label: 'Tất cả' },
  { value: 'upcoming', label: 'Sắp chiếu' },
  { value: 'watched', label: 'Đã xem' },
  { value: 'cancelled', label: 'Đã hủy' },
];

/** The refund-rate ladder the backend applies (docs/api/05-bookings.md). */
const TIERS = [
  { pct: '100%', when: '≥ 24 giờ', min: 24 },
  { pct: '80%', when: '6–24 giờ', min: 6 },
  { pct: '50%', when: '2–6 giờ', min: 2 },
  { pct: '—', when: '< 2 giờ: không hủy', min: 0 },
];

function matchesFilter(invoice: FullInvoiceDTO, filter: Filter): boolean {
  const status = invoice.bookingStatus;
  const start = invoice.startTime ? new Date(invoice.startTime).getTime() : 0;
  switch (filter) {
    case 'upcoming':
      return (status === 'PAID' || status === 'PENDING') && start > Date.now();
    case 'watched':
      return status === 'CHECKED_IN' || (status === 'PAID' && start <= Date.now());
    case 'cancelled':
      return status === 'CANCELLED' || status === 'EXPIRED' || status === 'REFUNDED';
    default:
      return true;
  }
}

/** Only SUCCEEDED means the money is back; every other status is still in progress. */
function refundLabel(status: string): string {
  return status === 'SUCCEEDED' ? 'Đã hoàn' : 'Đang xử lý';
}

/** One-line explanation under the ticket facts. */
function statusNote(invoice: FullInvoiceDTO, canResumePayment: boolean): string {
  if (invoice.bookingStatus === 'PAID') return 'Bạn có thể xem số tiền được hoàn trước khi xác nhận hủy vé.';
  if (canResumePayment) return 'Hoàn tất thanh toán trong 15 phút kể từ lúc đặt để giữ ghế.';
  if (invoice.refundStatus === 'SUCCEEDED') return 'Tiền đã được hoàn về phương thức thanh toán gốc.';
  if (invoice.refundStatus) return 'Yêu cầu hoàn tiền đang được xử lý. Tiền sẽ về phương thức thanh toán gốc.';
  if (invoice.bookingStatus === 'CANCELLED') return 'Booking đã hủy, không có khoản tiền nào phải hoàn.';
  return `Trạng thái hiện tại: ${invoice.bookingStatus}.`;
}

function seatLabels(invoice: FullInvoiceDTO): string {
  const seats = invoice.seats ?? [];
  if (seats.length === 0) return '—';
  return seats
    .map((seat) => {
      // row/col are raw grid coordinates; A=1, B=2, ...
      const rowLetter = String.fromCharCode(64 + Math.trunc(Number(seat.seatRow)));
      return `${rowLetter}${Math.trunc(Number(seat.seatCol))}`;
    })
    .join(', ');
}

export default function MyTicketsPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<Filter>('all');
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const [refundOpen, setRefundOpen] = useState(false);
  const [quote, setQuote] = useState<CancellationQuoteDTO | null>(null);

  const bookings = useInfiniteQuery({
    queryKey: BOOKINGS_KEY,
    queryFn: ({ pageParam }) => userApi.bookings({ page: pageParam, size: PAGE_SIZE }),
    initialPageParam: 0,
    getNextPageParam: (last) => (last.last ? undefined : last.number + 1),
    // A booking made or paid a moment ago has to be here.
    refetchOnMount: 'always',
  });

  // A booking made between two page loads shifts the pages, so the same row can arrive twice.
  const invoices = useMemo(() => {
    const all = bookings.data?.pages.flatMap((page) => page.content) ?? [];
    return [...new Map(all.map((invoice) => [invoice.bookingId, invoice])).values()];
  }, [bookings.data]);
  const visible = invoices.filter((invoice) => matchesFilter(invoice, filter));

  // Filtering happens here, not on the server: keep loading until the filter
  // matches something or every page has been checked.
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = bookings;
  const searching = visible.length === 0 && hasNextPage && !isFetchNextPageError;
  useEffect(() => {
    if (searching && !isFetching) void fetchNextPage();
  }, [searching, isFetching, fetchNextPage]);

  // Keep a selection in sync with whatever is currently visible.
  useEffect(() => {
    if (visible.length === 0) {
      setSelectedId(null);
      return;
    }
    if (!visible.some((invoice) => invoice.bookingId === selectedId)) {
      setSelectedId(visible[0].bookingId);
    }
  }, [visible, selectedId]);

  /** On narrow screens the detail sits below the whole list, so bring it into view. */
  function openDetail(bookingId: number) {
    setSelectedId(bookingId);
    const detail = detailRef.current;
    if (detail && detail.getBoundingClientRect().top > window.innerHeight / 2) {
      detail.scrollIntoView({ block: 'start' });
    }
  }

  const selected = invoices.find((invoice) => invoice.bookingId === selectedId) ?? null;
  const selectedHasIssuedTickets =
    selected?.bookingStatus === 'PAID' || selected?.bookingStatus === 'CHECKED_IN';
  const canResumePayment = selected?.bookingStatus === 'PENDING' && isOnlineMethod(selected.paymentMethod);
  const tickets = useQuery({
    queryKey: ['booking-tickets', selectedId],
    queryFn: () => bookingApi.tickets(selectedId!),
    enabled: selectedId !== null && selectedHasIssuedTickets,
  });

  /** Step 1 of cancelling: fetch the quote the backend will honour. */
  const openQuote = useMutation({
    mutationFn: (bookingId: number) => bookingApi.cancellationQuote(bookingId),
    onSuccess: (data) => {
      setQuote(data);
      setRefundOpen(true);
    },
    onError: (error) => toast.error(error),
  });

  /** Step 2: confirm with the quote token so the backend can detect drift. */
  const cancel = useMutation({
    mutationFn: ({ bookingId, quoteToken }: { bookingId: number; quoteToken: string | null }) =>
      bookingApi.cancel(bookingId, { quoteToken, reason: 'Khách hủy trên web' }),
    onSuccess: (result) => {
      setRefundOpen(false);
      setQuote(null);
      toast.success(
        result.refundId
          ? `Đã hủy booking. Yêu cầu hoàn tiền #${result.refundId} đang chờ xử lý.`
          : 'Đã hủy booking. Không có khoản nào cần hoàn.',
      );
      void queryClient.invalidateQueries({ queryKey: BOOKINGS_KEY });
      void queryClient.invalidateQueries({ queryKey: ['profile'] });
    },
    onError: (error) => toast.error(error),
  });

  /** Sends a PENDING booking back to its gateway. The backend enforces the 15-minute deadline. */
  const resumePayment = useMutation({
    mutationFn: async (invoice: FullInvoiceDTO) => {
      const payUrl = await requestPayUrl(invoice.bookingId, invoice.paymentMethod ?? '');
      if (!payUrl) throw new Error('Cổng thanh toán chưa sẵn sàng. Vui lòng thử lại sau.');
      return payUrl;
    },
    onSuccess: (payUrl, invoice) => {
      pendingPaymentStore.save(invoice.bookingId, {
        movieTitle: invoice.movieTitle ?? undefined,
        moviePosterUrl: invoice.moviePosterUrl,
        cinemaName: invoice.cinemaName ?? undefined,
        roomName: invoice.roomName ?? undefined,
        format: invoice.movieFormat ?? undefined,
        startTime: invoice.startTime ?? undefined,
        seatNames: seatLabels(invoice).split(', '),
        totalAmount: invoice.totalPrice ?? undefined,
        paymentMethod: invoice.paymentMethod ?? undefined,
      });
      window.location.href = payUrl;
    },
    onError: (error) => {
      toast.error(error);
      void queryClient.invalidateQueries({ queryKey: BOOKINGS_KEY });
    },
  });

  if (bookings.isLoading) return <Loading label="Đang tải vé của bạn…" />;
  // A failed "load more" must not wipe the bookings already on screen.
  if (bookings.isError && !bookings.data) {
    return <ErrorState error={bookings.error} onRetry={() => void bookings.refetch()} />;
  }

  return (
    <div className="tickets-layout">
      {/* ---- Booking list ---- */}
      <div className="stack" style={{ gap: 14 }}>
        <h1 className="display" style={{ fontSize: 44 }}>
          Vé của tôi
        </h1>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {FILTERS.map((option) => (
            <Pill key={option.value} active={filter === option.value} onClick={() => setFilter(option.value)}>
              {option.label}
            </Pill>
          ))}
        </div>

        {searching ? (
          <Loading label="Đang tìm trong các booking cũ hơn…" inline />
        ) : invoices.length === 0 ? (
          <EmptyState
            title="Chưa có booking nào"
            description="Thông tin vé sẽ xuất hiện tại đây sau khi bạn đặt vé."
          />
        ) : visible.length === 0 ? (
          !isFetchNextPageError && (
            <EmptyState title="Không có booking phù hợp" description="Thử chọn bộ lọc khác." />
          )
        ) : (
          visible.map((invoice) => (
            <button
              type="button"
              className="booking-row"
              data-testid={`booking-${invoice.bookingId}`}
              key={invoice.bookingId}
              data-selected={invoice.bookingId === selectedId}
              onClick={() => openDetail(invoice.bookingId)}
            >
              <PosterBox
                src={invoice.moviePosterUrl}
                width={48}
                height={72}
                radius={8}
                background={posterTint(invoice.movieId ?? invoice.bookingId)}
                label=""
                className="booking-row__poster"
              />
              <div className="booking-row__body">
                <span className="booking-row__title">
                  {invoice.movieTitle ?? `Booking #${invoice.bookingId}`}
                  {invoice.movieFormat ? ` · ${invoice.movieFormat}` : ''}
                </span>
                <span className="booking-row__meta">
                  {invoice.cinemaName ?? '—'}
                  {invoice.startTime ? ` · ${hhmm(invoice.startTime)} ${dowDate(invoice.startTime)}` : ''}
                </span>
                <span className="booking-row__meta">
                  Ghế {seatLabels(invoice)} · {vnd(invoice.totalPrice)}
                </span>
              </div>
              <StatusBadge status={invoice.bookingStatus} />
            </button>
          ))
        )}

        {isFetchNextPageError && (
          <span role="alert" style={{ fontSize: 13, color: 'var(--danger-ink)', textAlign: 'center' }}>
            Không tải thêm được booking. Vui lòng thử lại.
          </span>
        )}
        {hasNextPage && !searching && (
          <Button
            variant="outline"
            size="xs"
            style={{ alignSelf: 'center' }}
            loading={bookings.isFetchingNextPage}
            onClick={() => void fetchNextPage()}
          >
            Tải thêm
          </Button>
        )}
      </div>

      {/* ---- Ticket detail ---- */}
      {selected ? (
        <div className="ticket" ref={detailRef}>
          <div className="ticket__main">
            <div className="row-between">
              <StatusBadge status={selected.bookingStatus} />
              <span className="mono" style={{ fontSize: 13, fontWeight: 700, color: 'var(--ink-5)' }}>
                #BK-{selected.bookingId}
              </span>
            </div>

            <span className="ticket__title">{selected.movieTitle ?? 'Booking'}</span>

            <div className="ticket__facts">
              <div className="ticket__fact">
                <span className="ticket__k">Ngày</span>
                <span className="ticket__v">{selected.startTime ? dowDate(selected.startTime) : '—'}</span>
              </div>
              <div className="ticket__fact">
                <span className="ticket__k">Giờ</span>
                <span className="ticket__v">{selected.startTime ? hhmm(selected.startTime) : '—'}</span>
              </div>
              <div className="ticket__fact">
                <span className="ticket__k">Phòng</span>
                <span className="ticket__v">
                  {selected.roomName ?? '—'}
                  {selected.movieFormat ? ` · ${selected.movieFormat}` : ''}
                </span>
              </div>
              <div className="ticket__fact">
                <span className="ticket__k">Ghế</span>
                <span className="ticket__seats">{seatLabels(selected)}</span>
              </div>
              <div className="ticket__fact ticket__fact--wide">
                <span className="ticket__k">Rạp</span>
                <span className="ticket__v" style={{ fontSize: 15 }}>
                  {selected.cinemaName ?? '—'}
                </span>
              </div>
              <div className="ticket__fact ticket__fact--wide">
                <span className="ticket__k">Đồ ăn</span>
                <span className="ticket__v" style={{ fontSize: 15 }}>
                  {selected.foods?.length
                    ? selected.foods.map((food) => `${food.foodName} × ${food.quantity}`).join(', ')
                    : 'Không có'}
                </span>
              </div>
              <div className="ticket__fact ticket__fact--wide">
                <span className="ticket__k">Thanh toán</span>
                <span className="ticket__v" style={{ fontSize: 15 }}>
                  {vnd(selected.totalPrice)}
                  {selected.paymentMethod ? ` · ${selected.paymentMethod}` : ''}
                  {selected.voucherCode ? ` · ${selected.voucherCode}` : ''}
                </span>
              </div>
              {selected.refundStatus && (
                <div className="ticket__fact ticket__fact--wide">
                  <span className="ticket__k">Hoàn tiền</span>
                  <span className="ticket__v" style={{ fontSize: 15 }}>
                    {`${vnd(selected.refundAmount)} · ${refundLabel(selected.refundStatus)}`}
                  </span>
                </div>
              )}
            </div>

            <div className="row-between" style={{ paddingTop: 16, borderTop: '1px solid var(--line)', gap: 12 }}>
              <span style={{ fontSize: 13, color: 'var(--ink-4)', textWrap: 'pretty' }}>
                {statusNote(selected, canResumePayment)}
              </span>
              {canResumePayment && (
                <Button size="xs" loading={resumePayment.isPending} onClick={() => resumePayment.mutate(selected)}>
                  Thanh toán tiếp
                </Button>
              )}
              {selected.bookingStatus === 'PAID' && (
                <Button
                  variant="danger-outline"
                  size="xs"
                  loading={openQuote.isPending}
                  onClick={() => openQuote.mutate(selected.bookingId)}
                >
                  Hủy vé
                </Button>
              )}
            </div>
          </div>

          <div className="ticket__stub">
            {selectedHasIssuedTickets ? (
              tickets.isLoading ? (
                <Loading label="Đang tải mã QR vé…" />
              ) : tickets.isError ? (
                <div style={{ display: 'grid', gap: 10, justifyItems: 'center' }}>
                  <span style={{ fontSize: 12, color: 'var(--danger)' }}>Không tải được mã QR của booking này.</span>
                  <Button variant="outline" size="xs" onClick={() => void tickets.refetch()}>
                    Thử lại
                  </Button>
                </div>
              ) : tickets.data?.length ? (
                <div style={{ display: 'grid', gap: 14, width: '100%', justifyItems: 'center' }}>
                  {tickets.data.map((ticket) => {
                    const qrValue = ticket.qrCode || ticket.checkinCode;
                    if (!qrValue) return null;
                    return (
                      <div
                        key={ticket.ticketId}
                        style={{
                          display: 'grid',
                          justifyItems: 'center',
                          gap: 8,
                          width: '100%',
                          maxWidth: 240,
                          padding: 12,
                          border: '1px solid var(--line)',
                          borderRadius: 12,
                          background: 'var(--surface)',
                        }}
                      >
                        <strong style={{ fontSize: 14 }}>Ghế {ticket.seatName}</strong>
                        <QRCodeSVG
                          value={qrValue}
                          size={180}
                          level="L"
                          marginSize={4}
                          minVersion={1}
                          title={`QR vé ${ticket.seatName}`}
                        />
                        <code style={{ fontSize: 15, fontWeight: 800, letterSpacing: '0.08em' }}>
                          {ticket.checkinCode || qrValue}
                        </code>
                        {ticket.isCheckedIn && (
                          <span style={{ fontSize: 12, color: 'var(--ok)' }}>Đã sử dụng</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <span style={{ fontSize: 12, color: 'var(--ink-5)', textAlign: 'center' }}>
                  Booking đã thanh toán nhưng chưa có vé được phát hành. Hãy thử tải lại sau ít phút.
                </span>
              )
            ) : (
              <div className="ticket__qr">
                <span style={{ fontSize: 12, color: 'var(--ink-5)' }}>
                  {selected.bookingStatus === 'CANCELLED' ? 'Vé đã hủy' : 'Chưa phát hành vé'}
                </span>
              </div>
            )}
            {selected.bookingStatus === 'CANCELLED' ? (
              <span style={{ fontSize: 12, color: 'var(--ink-4)' }}>Vé này đã hủy nên không còn mã QR.</span>
            ) : (
              <>
                <span style={{ fontWeight: 700, fontSize: 14 }}>Đưa mã QR hoặc mã soát vé cho nhân viên</span>
                <span style={{ fontSize: 12, color: 'var(--ink-4)' }}>
                  Xuất trình mã QR hoặc đọc mã soát vé khi vào rạp.
                </span>
              </>
            )}
          </div>
        </div>
      ) : (
        <EmptyState title="Chọn một booking" description="Bấm vào booking ở danh sách bên trái để xem chi tiết." />
      )}

      {/* ---- Cancellation quote modal ---- */}
      <Modal open={refundOpen} onClose={() => setRefundOpen(false)} labelledBy="refund-title">
        {quote && (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16 }}>
              <div className="stack" style={{ gap: 4 }}>
                <span id="refund-title" className="display" style={{ fontSize: 40 }}>
                  Hủy booking?
                </span>
                <span style={{ fontSize: 14, color: 'var(--ink-4)' }}>
                  {selected?.movieTitle} · {hhmm(quote.showtimeStartTime)} {ddmm(quote.showtimeStartTime)} · còn{' '}
                  {Math.max(0, Math.round(quote.hoursUntilShowtime))} giờ
                </span>
              </div>
              <button type="button" className="modal__close" aria-label="Đóng" onClick={() => setRefundOpen(false)}>
                ×
              </button>
            </div>

            <div className="tiers">
              {TIERS.map((tier) => (
                <div
                  className="tier"
                  key={tier.when}
                  data-active={
                    quote.hoursUntilShowtime >= tier.min &&
                    !TIERS.some((other) => other.min > tier.min && quote.hoursUntilShowtime >= other.min)
                  }
                >
                  <span className="tier__pct">{tier.pct}</span>
                  <span className="tier__when">{tier.when}</span>
                </div>
              ))}
            </div>

            {quote.canCancel ? (
              <>
                <div className="quote">
                  <div className="quote__row">
                    <span style={{ color: 'var(--ink-4)' }}>
                      Tiền vé (hoàn {percent(quote.ticketRefundRate)})
                    </span>
                    <span>{vnd(quote.ticketRefundAmount)}</span>
                  </div>
                  <div className="quote__row">
                    <span style={{ color: 'var(--ink-4)' }}>Bắp nước — chưa nhận</span>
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
                </div>

                <span style={{ fontSize: 13, color: 'var(--ink-3)', lineHeight: 1.5 }}>
                  Voucher đã dùng sẽ không được hoàn lại. Tiền hoàn về phương thức thanh toán gốc; theo dõi trạng
                  thái hoàn tiền trong Vé của tôi.
                </span>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <Button variant="outline" size="md" onClick={() => setRefundOpen(false)}>
                    Giữ vé
                  </Button>
                  <Button
                    variant="danger"
                    size="md"
                    loading={cancel.isPending}
                    onClick={() =>
                      cancel.mutate({ bookingId: quote.bookingId, quoteToken: quote.quoteToken })
                    }
                  >
                    Xác nhận hủy
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="callout callout--danger">
                  {quote.reason ?? 'Booking này không thể hủy theo chính sách hiện hành.'}
                </div>
                <Button variant="outline" size="md" onClick={() => setRefundOpen(false)}>
                  Đóng
                </Button>
              </>
            )}
          </>
        )}
      </Modal>
    </div>
  );
}
