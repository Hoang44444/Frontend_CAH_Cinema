import { useMemo } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { SeatMap } from '@/components/seat/SeatMap';
import { SiteHeader, Stepper } from '@/components/layout/SiteLayout';
import { Button, ErrorState, Loading, PosterBox, RatingBadge } from '@/components/ui';
import { dowDateLong, hhmm, mmss, vnd } from '@/lib/format';
import { estimateSeatTotal, getShowtimeMultiplier, groupName, groupSeats, seatNames } from '@/lib/seatmap';
import { posterTint } from '@/lib/palette';
import { useSeatHold } from '@/lib/useSeatHold';
import { bookingDraftStore, showtimeContextStore } from '@/store/bookingDraft';
import { seatHoldStore } from '@/store/seatHold';
import './booking.css';

export default function SeatsPage() {
  const { showtimeId: param } = useParams();
  const showtimeId = Number(param);
  const navigate = useNavigate();

  const context = useMemo(() => showtimeContextStore.get(showtimeId), [showtimeId]);

  // A reload (or coming back from checkout) picks up the seats this tab still holds.
  const { seats, selected, busy, secondsLeft, toggle } = useSeatHold(showtimeId, {
    store: seatHoldStore,
    keepOnLeave: true,
  });

  const showtimeMultiplier = useMemo(
    () => getShowtimeMultiplier(context?.format, context?.startTime),
    [context?.format, context?.startTime],
  );

  // Mỗi ghế đã được giữ ngay lúc bấm chọn. Quyền giữ ghế được backend kiểm tra lại
  // khi tạo booking (promoteLocksForCheckout), nên bước này chỉ cần lưu nháp rồi đi tiếp.
  function continueToCheckout() {
    bookingDraftStore.save({
      showtimeId,
      seatIds: selected.map((seat) => seat.seatId),
      seatNames: seatNames(selected),
      estimatedSeatTotal: estimateSeatTotal(context?.basePrice ?? 0, selected, showtimeMultiplier),
      context,
    });
    navigate(`/booking/showtimes/${showtimeId}/checkout`);
  }

  if (!Number.isFinite(showtimeId)) {
    return (
      <div className="screen">
        <SiteHeader center={<Stepper current={1} />} showCity={false} />
        <ErrorState error={new Error('Mã suất chiếu không hợp lệ.')} />
      </div>
    );
  }

  const seatTotal = estimateSeatTotal(context?.basePrice ?? 0, selected, showtimeMultiplier);

  return (
    <div className="screen" style={{ display: 'flex', flexDirection: 'column' }}>
      <SiteHeader center={<Stepper current={1} />} showCity={false} />

      <div className="seats-layout">
        <div className="seats-stage">
          {seats.isLoading ? (
            <Loading label="Đang tải sơ đồ ghế…" />
          ) : seats.isError ? (
            <ErrorState error={seats.error} onRetry={() => void seats.refetch()} />
          ) : (
            <SeatMap
              seats={seats.data}
              selectedIds={selected.map((seat) => seat.seatId)}
              onToggle={(group) => void toggle(group)}
              basePrice={context ? context.basePrice * showtimeMultiplier : undefined}
              disabled={busy}
            />
          )}
        </div>

        <aside className="booking-aside">
          <div className="booking-aside__movie">
            <PosterBox
              src={context?.moviePosterUrl}
              width={84}
              height={126}
              radius={10}
              background={posterTint(context?.movieId ?? showtimeId)}
              label=""
            />
            <div className="stack" style={{ gap: 8, minWidth: 0 }}>
              <span className="booking-aside__title">{context?.movieTitle ?? 'Suất chiếu'}</span>
              <span style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 13, color: 'var(--ink-3)' }}>
                <RatingBadge rating={context?.ageRating} />
                {context ? `${context.format} · ${hhmm(context.startTime)}` : `#${showtimeId}`}
              </span>
            </div>
          </div>

          <div className="booking-facts">
            <div className="booking-facts__item booking-facts__item--wide">
              <span className="booking-facts__k">Rạp</span>
              <span className="booking-facts__v">
                {context ? `${context.cinemaName} · ${context.roomName}` : '—'}
              </span>
            </div>
            <div className="booking-facts__item">
              <span className="booking-facts__k">Ngày</span>
              <span className="booking-facts__v">{context ? dowDateLong(context.startTime) : '—'}</span>
            </div>
            <div className="booking-facts__item">
              <span className="booking-facts__k">Suất</span>
              <span className="booking-facts__v">
                {context ? `${hhmm(context.startTime)} – ${hhmm(context.endTime)}` : '—'}
              </span>
            </div>
          </div>

          <div className="stack" style={{ gap: 10 }}>
            <span className="kicker">GHẾ ĐÃ CHỌN</span>
            {selected.length === 0 ? (
              <span style={{ fontSize: 13, color: 'var(--ink-5)' }}>
                Bấm vào ghế trên sơ đồ để chọn. Ghế được giữ 5 phút.
              </span>
            ) : (
              <div className="seat-chips">
                {groupSeats(selected).map((group) => (
                  <button
                    type="button"
                    className="seat-chip"
                    key={group[0].seatId}
                    disabled={busy}
                    onClick={() => void toggle(group)}
                    title="Bỏ chọn ghế này"
                  >
                    <span className="seat-chip__name">{groupName(group)}</span>
                    <span style={{ color: 'var(--ink-4)' }}>{group[0].seatType?.typeName}</span>
                    <span style={{ color: 'var(--ink-5)' }}>×</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="grow" />

          {secondsLeft !== null && (
            <div className="hold-bar">
              <span style={{ color: 'var(--ink-3)' }}>Giữ ghế còn</span>
              <span className="hold-bar__time" data-testid="seat-hold-timer">
                {mmss(secondsLeft)}
              </span>
            </div>
          )}

          <div className="subtotal">
            <span style={{ fontSize: 14, color: 'var(--ink-4)' }}>
              Tạm tính ({selected.length} ghế)
            </span>
            <span className="subtotal__amount" data-testid="seat-subtotal">
              {vnd(seatTotal)}
            </span>
          </div>

          {!context && seats.data?.every((seat) => seat.price == null) && (
            <span className="note">
              Chưa có thông tin suất chiếu. Vui lòng quay lại chọn suất để xem giá vé chính xác.
            </span>
          )}

          <Button
            size="lg"
            block
            disabled={selected.length === 0 || busy}
            onClick={continueToCheckout}
          >
            Tiếp tục — bắp nước &amp; thanh toán
          </Button>
        </aside>
      </div>
    </div>
  );
}
