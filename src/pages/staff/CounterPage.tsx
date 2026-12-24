import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { bookingApi, cinemaApi, foodApi, showtimeApi, staffApi } from '@/api/endpoints';
import type {
  BookingPaymentMethod,
  CreateBookingResponseDTO,
  CustomerLookupResponseDTO,
  CustomerType,
} from '@/api/types';
import { SeatMap } from '@/components/seat/SeatMap';
import {
  Avatar,
  Button,
  EmptyState,
  ErrorState,
  Input,
  Loading,
  RankBadge,
  Segmented,
  describeError,
} from '@/components/ui';
import { EMAIL_ERROR, isValidEmail } from '@/lib/email';
import { hhmm, isoDate, mmss, startOfToday, toMovieFormat, vnd } from '@/lib/format';
import { ApiError } from '@/lib/http';
import { PHONE_ERROR, isValidPhone, normalizePhone } from '@/lib/phone';
import { estimateSeatTotal, getShowtimeMultiplier, seatNames } from '@/lib/seatmap';
import { bookingClosesAt, isBookable } from '@/lib/showtime';
import { unlockSeats, useSeatHold } from '@/lib/useSeatHold';
import { useAuth } from '@/store/auth';
import { counterOrdersStore } from '@/store/counterOrders';
import type { CashOrder, QrOrder } from '@/store/counterOrders';
import { counterHoldStore } from '@/store/seatHold';
import { useToast } from '@/store/toast';
import { QrPayment } from './QrPayment';
import { qrOutcome } from './QrPayment';
import type { QrResult } from './QrPayment';
import './staff.css';

const METHODS: Array<{ value: BookingPaymentMethod; label: string }> = [
  { value: 'CASH', label: 'Tiền mặt' },
  { value: 'VNPAY', label: 'VNPay QR' },
  { value: 'MOMO', label: 'MoMo' },
];

/** Confirming again can't succeed after these: the booking no longer stands. */
const DEAD_ORDER_CODES = ['BOOKING_EXPIRED', 'BOOKING_INVALID_STATUS', 'SEAT_ALREADY_BOOKED'];

interface CounterShow {
  showtimeId: number;
  movieTitle: string;
  startTime: string;
  endTime: string;
  roomName: string;
  format: string;
  basePrice: number;
  status: string;
}

/** Keeps its own showtime: the day's schedule may no longer return it after a reload. */
type UnpaidOrder = CashOrder & { show?: CounterShow };

/** 4a — counter sales: pick a showtime, pick seats, take payment. */
export default function CounterPage() {
  const toast = useToast();

  const { user } = useAuth();
  const [restored] = useState(() => counterOrdersStore.get(user?.userId));
  const [cinemaId, setCinemaId] = useState<number | null>(restored?.cash?.cinemaId ?? null);
  const [showtimeId, setShowtimeId] = useState<number | null>(restored?.cash?.showtimeId ?? null);
  const [customerType, setCustomerType] = useState<CustomerType>('WALK_IN');
  const [method, setMethod] = useState<BookingPaymentMethod>('CASH');
  const [quantities, setQuantities] = useState<Record<number, number>>({});
  const [unpaidCash, setUnpaidCash] = useState<UnpaidOrder | null>(restored?.cash ?? null);
  const [qrOrders, setQrOrders] = useState<QrOrder[]>(restored?.qr ?? []);
  const [openQrId, setOpenQrId] = useState<number | null>(null);

  // Walk-in contact details
  const [contactName, setContactName] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  // Set by a refused submit; from then on the errors follow what is being typed.
  const [checkContact, setCheckContact] = useState(false);
  const phoneError = checkContact && !isValidPhone(contactPhone) ? PHONE_ERROR : null;
  const emailError = checkContact && !isValidEmail(contactEmail) ? EMAIL_ERROR : null;

  // Member lookup
  const [lookupEmail, setLookupEmail] = useState('');
  const [member, setMember] = useState<CustomerLookupResponseDTO | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);

  const userId = user?.userId;
  useEffect(() => {
    if (userId !== undefined) counterOrdersStore.save({ userId, cash: unpaidCash, qr: qrOrders });
  }, [userId, unpaidCash, qrOrders]);

  const today = useMemo(() => isoDate(startOfToday()), []);

  const cinemas = useQuery({ queryKey: ['cinemas'], queryFn: cinemaApi.list });

  useEffect(() => {
    if (cinemaId === null && cinemas.data?.length) setCinemaId(cinemas.data[0].cinemaId);
  }, [cinemas.data, cinemaId]);

  const schedule = useQuery({
    queryKey: ['showtimes', 'cinema', cinemaId, today],
    queryFn: () => showtimeApi.byCinema(cinemaId!, today),
    enabled: cinemaId !== null,
    // A sold-out or cancelled showtime must leave the list while the counter stays open.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });

  // Flatten the cinema's day into one chronological list of showtimes.
  // The response nests showtimes under each movie, so de-duplicate by
  // showtimeId — a showtime belongs to exactly one movie, and repeating one
  // would collide on the React key and render the row twice.
  const shows = useMemo(() => {
    const byId = new Map<number, CounterShow>();
    for (const entry of schedule.data ?? []) {
      for (const show of entry.showtimes) {
        if (byId.has(show.showtimeId)) continue;
        byId.set(show.showtimeId, {
          showtimeId: show.showtimeId,
          movieTitle: entry.movie.title,
          startTime: show.startTime,
          endTime: show.endTime,
          roomName: show.roomName,
          format: toMovieFormat(show.format),
          basePrice: Number(show.basePrice),
          status: show.status,
        });
      }
    }
    return [...byId.values()].sort((a, b) => a.startTime.localeCompare(b.startTime));
  }, [schedule.data]);

  // Only what the backend would still accept, judged against the clock on every render.
  const openShows = shows.filter((show) => isBookable(show));
  const nextClose = openShows.length ? Math.min(...openShows.map((show) => bookingClosesAt(show)!)) : null;

  // So render again when the next one closes, and on return to the tab, where timers are held back.
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const update = () => setTick((count) => count + 1);
    const timer = nextClose === null ? undefined : window.setTimeout(update, nextClose - Date.now() + 1);
    document.addEventListener('visibilitychange', update);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [nextClose, tick]);

  const current = shows.find((show) => show.showtimeId === showtimeId) ?? unpaidCash?.show ?? null;

  const hold = useSeatHold(showtimeId, { store: counterHoldStore, keepOnLeave: false });
  const { seats } = hold;
  // While a cash order is unsettled the screen shows that order, not a new selection.
  const selected = unpaidCash?.seats ?? hold.selected;

  const foods = useQuery({ queryKey: ['foods'], queryFn: foodApi.list });

  const showtimeMultiplier = useMemo(
    () => getShowtimeMultiplier(current?.format, current?.startTime),
    [current?.format, current?.startTime],
  );
  const seatTotal =
    unpaidCash?.booking.seatSubtotal ??
    estimateSeatTotal(current?.basePrice ?? 0, selected, showtimeMultiplier);
  const foodTotal = unpaidCash?.booking.foodSubtotal ?? (foods.data ?? []).reduce(
    (sum, food) => sum + Number(food.price) * (quantities[food.foodId] ?? 0),
    0,
  );

  const lookup = useMutation({
    mutationFn: (email: string) => staffApi.lookupCustomer(email),
    onSuccess: (data) => {
      setMember(data);
      setLookupError(null);
    },
    onError: (error) => {
      setMember(null);
      setLookupError(describeError(error));
    },
  });

  function bump(foodId: number, delta: number) {
    setQuantities((current) => {
      const next = Math.max(0, Math.min(99, (current[foodId] ?? 0) + delta));
      const copy = { ...current };
      if (next === 0) delete copy[foodId];
      else copy[foodId] = next;
      return copy;
    });
  }

  function resetOrder() {
    setQuantities({});
    setContactName('');
    setContactPhone('');
    setContactEmail('');
    setCheckContact(false);
    setLookupEmail('');
    setMember(null);
  }

  async function confirmCash(order: CashOrder) {
    try {
      await staffApi.confirmPayment(order.booking.bookingId, { paymentRef: order.paymentRef, gateway: 'CASH' });
    } catch (error) {
      if (error instanceof ApiError && DEAD_ORDER_CODES.includes(error.code ?? '')) {
        setUnpaidCash(null);
        void unlockSeats(order.showtimeId, order.seats).then(() => seats.refetch());
      }
      throw error;
    }
  }

  /**
   * Creates the counter booking. For cash the sale is settled immediately with
   * confirm-payment; the QR gateways stay PENDING until their IPN lands. When only
   * the confirmation failed, running it again settles that same booking.
   */
  const createOrder = useMutation({
    mutationFn: async () => {
      if (unpaidCash) {
        await confirmCash(unpaidCash);
        return { booking: unpaidCash.booking, settled: true };
      }

      const picked = hold.selected;
      hold.freeze();
      // The backend refuses a badly stored number; null makes it use the account's phone itself.
      const memberPhone = isValidPhone(member?.phone ?? '') ? normalizePhone(member?.phone ?? '') || null : null;
      let booking: CreateBookingResponseDTO;
      try {
        booking = await staffApi.createBooking({
          showtimeId: showtimeId!,
          customerType,
          customerId: customerType === 'REGISTERED' ? member!.userId : null,
          contactName: customerType === 'WALK_IN' ? contactName.trim() || null : member!.name,
          contactEmail: customerType === 'WALK_IN' ? contactEmail.trim() || null : member!.email,
          contactPhone: customerType === 'WALK_IN' ? normalizePhone(contactPhone) || null : memberPhone,
          seatIds: picked.map((seat) => seat.seatId),
          paymentMethod: method,
          foodItems: Object.entries(quantities).map(([foodId, quantity]) => ({
            foodId: Number(foodId),
            quantity,
          })),
        });
      } catch (error) {
        void hold.release();
        throw error;
      }
      hold.handOver();

      if (method === 'CASH') {
        const order: UnpaidOrder = {
          booking,
          show: current ?? undefined,
          cinemaId: cinemaId!,
          showtimeId: showtimeId!,
          seats: picked,
          paymentRef: `CASH-${booking.bookingId}-${Date.now()}`,
        };
        setUnpaidCash(order);
        await confirmCash(order);
        return { booking, settled: true };
      }

      if (method === 'VNPAY' || method === 'MOMO') {
        setQrOrders((orders) => [...orders, { booking, method }]);
        setOpenQrId(booking.bookingId);
      }
      return { booking, settled: false };
    },
    onSuccess: ({ booking, settled }) => {
      toast.success(
        settled
          ? `Đã thu ${vnd(booking.totalAmount)} — booking #${booking.bookingId} đã thanh toán.`
          : `Đã tạo booking #${booking.bookingId} (${vnd(booking.totalAmount)}). Chờ khách thanh toán qua ${METHODS.find((item) => item.value === method)?.label ?? 'cổng thanh toán'}.`,
      );
      setUnpaidCash(null);
      resetOrder();
      void seats.refetch();
    },
    onError: (error) => toast.error(error),
    onSettled: () => {
      submitting.current = false;
    },
  });

  // The button only turns disabled after a re-render; the ref stops clicks that land before it.
  const submitting = useRef(false);
  function submitOrder() {
    if (submitting.current) return;
    if (!unpaidCash && customerType === 'REGISTERED' && !member) {
      toast.error(new Error('Chưa tra được khách thành viên. Nhập email và bấm Tìm.'));
      return;
    }
    if (!unpaidCash && customerType === 'WALK_IN') {
      const invalid = !isValidPhone(contactPhone)
        ? 'counter-phone'
        : !isValidEmail(contactEmail)
          ? 'counter-email'
          : null;
      if (invalid) {
        setCheckContact(true);
        // The button sits far below these inputs: bring the wrong one back into view.
        document.getElementById(invalid)?.focus();
        return;
      }
    }
    submitting.current = true;
    createOrder.mutate();
  }

  /** Lets staff change an order whose cash was not recorded, unless it turns out it was. */
  const dropOrder = useMutation({
    mutationFn: async (order: CashOrder) => {
      const { status } = await bookingApi.status(order.booking.bookingId);
      const paid = status === 'PAID' || status === 'CHECKED_IN';
      if (!paid) await unlockSeats(order.showtimeId, order.seats);
      return paid;
    },
    onSuccess: (paid, { booking }) => {
      setUnpaidCash(null);
      if (paid) {
        toast.success(`Đã thu ${vnd(booking.totalAmount)} — booking #${booking.bookingId} đã thanh toán.`);
        resetOrder();
      } else {
        toast.show(`Đã bỏ đơn #${booking.bookingId}, không thu tiền đơn này. Chọn lại ghế để tạo đơn mới.`);
      }
      void seats.refetch();
    },
    onError: (error) => toast.error(error),
  });

  function finishQr({ booking }: QrOrder, { status, seen }: QrResult) {
    setQrOrders((orders) => orders.filter((order) => order.booking.bookingId !== booking.bookingId));
    setOpenQrId((id) => (id === booking.bookingId ? null : id));
    if (!seen) {
      const { paid, message } = qrOutcome(status);
      toast.show(`Đơn #${booking.bookingId} (${vnd(booking.totalAmount)}): ${message}`, paid ? 'success' : 'error');
    }
    void seats.refetch();
  }

  // What is being charged must not drift from what is on screen.
  const locked = createOrder.isPending || unpaidCash !== null;

  // Unless a sale is in progress, stay on a showtime that still takes bookings.
  useEffect(() => {
    if (locked || !schedule.data || openShows.some((show) => show.showtimeId === showtimeId)) return;
    // useSeatHold releases the held seats once the showtime changes.
    if (showtimeId !== null && hold.selected.length > 0) {
      const name = current ? `Suất ${hhmm(current.startTime)} · ${current.movieTitle}` : 'Suất đang chọn';
      toast.show(`${name} đã ngừng bán vé. Ghế đã chọn được bỏ.`, 'error');
    }
    setShowtimeId(openShows[0]?.showtimeId ?? null);
    // Deps: openShows only changes along with the schedule or the next closing time.
  }, [locked, schedule.data, showtimeId, nextClose]);

  return (
    <div className="staff-counter">
      <h1 className="sr-only">Bán vé tại quầy</h1>
      {/* ---- Today's showtimes ---- */}
      <div className="staff-pane-left">
        <fieldset className="counter-lock" disabled={locked}>
          <div className="counter-shows">
            <span className="display" style={{ fontSize: 24, fontWeight: 800 }}>
              Suất hôm nay
            </span>
            <select
              className="input input--sm"
              value={cinemaId ?? ''}
              onChange={(event) => {
                setCinemaId(Number(event.target.value));
                setShowtimeId(null);
              }}
              aria-label="Chọn rạp"
            >
              {cinemas.data?.map((cinema) => (
                <option key={cinema.cinemaId} value={cinema.cinemaId}>
                  {cinema.name}
                </option>
              ))}
            </select>
          </div>

          <div className="counter-shows__list">
            {schedule.isLoading ? (
              <Loading inline />
            ) : schedule.isLoadingError ? (
              <ErrorState error={schedule.error} onRetry={() => void schedule.refetch()} />
            ) : shows.length === 0 ? (
              <EmptyState title="Không có suất hôm nay" description="Rạp này chưa có suất chiếu trong ngày." />
            ) : openShows.length === 0 ? (
              <EmptyState
                title="Đã ngừng bán vé hôm nay"
                description="Mọi suất chiếu hôm nay của rạp này đã ngừng nhận đặt vé."
              />
            ) : (
              openShows.map((show) => (
                <button
                  type="button"
                  className="show-row"
                  data-testid={`showtime-${show.showtimeId}`}
                  key={show.showtimeId}
                  data-active={show.showtimeId === showtimeId}
                  onClick={() => setShowtimeId(show.showtimeId)}
                >
                  <span className="show-row__time">{hhmm(show.startTime)}</span>
                  <span className="show-row__body">
                    <span className="show-row__movie">{show.movieTitle}</span>
                    <span className="show-row__room">
                      {show.roomName} · {show.format}
                    </span>
                  </span>
                </button>
              ))
            )}
          </div>
        </fieldset>
      </div>

      {/* ---- Seat map ---- */}
      <div className="counter-stage">
        <div className="counter-stage__head">
          <div className="stack" style={{ gap: 2 }}>
            <span className="counter-stage__title">
              {current ? `${current.movieTitle} · ${current.format}` : 'Chọn một suất'}
            </span>
            <span style={{ fontSize: 13, color: 'var(--ink-4)' }}>
              {current
                ? `${current.roomName} · ${hhmm(current.startTime)} – ${hhmm(current.endTime)}`
                : 'Danh sách suất chiếu ở cột bên trái'}
            </span>
          </div>
          <span style={{ fontSize: 13, color: 'var(--ink-4)' }}>
            {hold.secondsLeft === null ? (
              'Ghế giữ 5 phút'
            ) : (
              <>
                Giữ ghế còn <span className="counter-stage__hold">{mmss(hold.secondsLeft)}</span>
              </>
            )}
          </span>
        </div>

        {showtimeId === null ? null : seats.isLoading ? (
          <Loading label="Đang tải sơ đồ ghế…" />
        ) : seats.isError ? (
          <ErrorState error={seats.error} onRetry={() => void seats.refetch()} />
        ) : (
          <SeatMap
            seats={seats.data}
            selectedIds={selected.map((seat) => seat.seatId)}
            onToggle={(group) => void hold.toggle(group)}
            size={32}
            gap={6}
            screenWidth={520}
            basePrice={current ? current.basePrice * showtimeMultiplier : undefined}
            disabled={hold.busy || locked}
          />
        )}
      </div>

      {/* ---- Order panel ---- */}
      <aside className="staff-pane-right" aria-label="Đơn hàng">
        <fieldset className="counter-lock" disabled={locked}>
          <Segmented<CustomerType>
            accent
            value={customerType}
            onChange={setCustomerType}
            options={[
              { value: 'WALK_IN', label: 'Khách vãng lai' },
              { value: 'REGISTERED', label: 'Thành viên' },
            ]}
          />

          {customerType === 'REGISTERED' ? (
            <div className="stack" style={{ gap: 8 }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <Input
                  small
                  type="email"
                  placeholder="email@khach.com"
                  value={lookupEmail}
                  disabled={lookup.isPending}
                  onChange={(event) => {
                    setLookupEmail(event.target.value);
                    // The found member belongs to the old email.
                    setMember(null);
                  }}
                  aria-label="Email khách thành viên"
                />
                <Button
                  variant="outline"
                  size="xs"
                  style={{ flex: 'none', height: 42 }}
                  loading={lookup.isPending}
                  onClick={() => lookup.mutate(lookupEmail.trim())}
                >
                  Tìm
                </Button>
              </div>
              {member ? (
                <div className="member-card">
                  <Avatar name={member.name} size={32} />
                  <div className="stack" style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ fontWeight: 600, fontSize: 13 }}>{member.name}</span>
                    <span style={{ fontSize: 11, color: 'var(--ink-4)' }}>{member.phone ?? member.email}</span>
                  </div>
                  <RankBadge rank={member.rankLevel} />
                </div>
              ) : (
                lookupError && <span className="field__error">{lookupError}</span>
              )}
            </div>
          ) : (
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <Input
                small
                placeholder="Tên khách (tùy chọn)"
                style={{ gridColumn: 'span 2' }}
                value={contactName}
                onChange={(event) => setContactName(event.target.value)}
                aria-label="Tên khách"
              />
              <div className="field" style={{ minWidth: 0 }}>
                <Input
                  small
                  id="counter-phone"
                  inputMode="tel"
                  placeholder="Số điện thoại"
                  value={contactPhone}
                  onChange={(event) => setContactPhone(event.target.value)}
                  aria-label="Số điện thoại"
                  aria-invalid={phoneError ? true : undefined}
                  aria-describedby={phoneError ? 'counter-phone-error' : undefined}
                />
                {phoneError && (
                  <span className="field__error" id="counter-phone-error">
                    {phoneError}
                  </span>
                )}
              </div>
              <div className="field" style={{ minWidth: 0 }}>
                <Input
                  small
                  id="counter-email"
                  type="email"
                  placeholder="Email nhận vé"
                  value={contactEmail}
                  onChange={(event) => setContactEmail(event.target.value)}
                  aria-label="Email nhận vé"
                  aria-invalid={emailError ? true : undefined}
                  aria-describedby={emailError ? 'counter-email-error' : undefined}
                />
                {emailError && (
                  <span className="field__error" id="counter-email-error">
                    {emailError}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Food */}
          <div className="stack" style={{ gap: 8 }}>
            <span className="kicker">BẮP NƯỚC</span>
            {foods.isLoading ? (
              <Loading inline />
            ) : (foods.data?.length ?? 0) === 0 ? (
              <span style={{ fontSize: 13, color: 'var(--ink-5)' }}>Không có món khả dụng.</span>
            ) : (
              <div className="stack" style={{ gap: 8, maxHeight: 220, overflowY: 'auto' }}>
                {foods.data?.map((food) => (
                  <div className="food-line" key={food.foodId}>
                    <span className="grow">{food.name}</span>
                    <span style={{ color: 'var(--ink-4)' }}>{vnd(Number(food.price))}</span>
                    <button
                      type="button"
                      className="food-line__qty"
                      aria-label={`Bớt ${food.name}`}
                      disabled={!quantities[food.foodId]}
                      onClick={() => bump(food.foodId, -1)}
                    >
                      −
                    </button>
                    <span className="mono" style={{ fontWeight: 700, width: 12, textAlign: 'center' }}>
                      {quantities[food.foodId] ?? 0}
                    </span>
                    <button
                      type="button"
                      className="food-line__qty food-line__qty--add"
                      aria-label={`Thêm ${food.name}`}
                      onClick={() => bump(food.foodId, 1)}
                    >
                      +
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Payment method */}
          <div className="stack" style={{ gap: 8 }}>
            <span className="kicker">THANH TOÁN</span>
            <div className="pay-methods">
              {METHODS.map((option) => (
                <button
                  type="button"
                  key={option.value}
                  className="pay-method"
                  data-active={method === option.value}
                  aria-pressed={method === option.value}
                  onClick={() => setMethod(option.value)}
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

        </fieldset>

        <div className="grow" />

        {qrOrders.map((order) => (
          <QrPayment
            key={order.booking.bookingId}
            order={order}
            open={openQrId === order.booking.bookingId}
            onOpen={() => setOpenQrId(order.booking.bookingId)}
            onClose={() => setOpenQrId(null)}
            onDone={(result) => finishQr(order, result)}
          />
        ))}

        {unpaidCash && !createOrder.isPending && (
          <div className="counter-unpaid" role="alert">
            <span>
              Đơn #{unpaidCash.booking.bookingId} đã tạo nhưng chưa ghi nhận thu tiền. Bấm nút bên dưới để thu lại
              đúng đơn này. Muốn đổi ghế, món hoặc khách thì bỏ đơn trước.
            </span>
            <Button
              variant="outline"
              size="xs"
              loading={dropOrder.isPending}
              onClick={() => dropOrder.mutate(unpaidCash)}
            >
              Bỏ đơn này
            </Button>
          </div>
        )}

        <div className="counter-total">
          <div className="counter-total__row">
            <span style={{ color: 'var(--ink-4)' }}>
              Ghế {selected.length ? seatNames(selected).join(', ') : '—'}
            </span>
            <span>{vnd(seatTotal)}</span>
          </div>
          <div className="counter-total__row">
            <span style={{ color: 'var(--ink-4)' }}>Bắp nước</span>
            <span>{vnd(foodTotal)}</span>
          </div>
          <div className="counter-total__row" style={{ alignItems: 'baseline', marginTop: 4 }}>
            <span style={{ fontWeight: 600 }}>{unpaidCash ? 'Phải thu' : 'Tạm tính'}</span>
            <span className="counter-total__due">
              {vnd(unpaidCash?.booking.totalAmount ?? seatTotal + foodTotal)}
            </span>
          </div>
          <span className="note">Số phải thu chính thức hiện ra khi tạo đơn.</span>
        </div>

        <Button
          size="md"
          block
          style={{ height: 52, borderRadius: 12 }}
          disabled={selected.length === 0 || showtimeId === null || hold.busy || dropOrder.isPending}
          loading={createOrder.isPending}
          onClick={submitOrder}
        >
          {method === 'CASH' ? 'Tạo đơn & thu tiền mặt' : 'Tạo đơn & hiện mã thanh toán'}
        </Button>
      </aside>
    </div>
  );
}
