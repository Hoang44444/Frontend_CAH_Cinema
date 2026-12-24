import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { seatApi } from '@/api/endpoints';
import type { SeatDTO } from '@/api/types';
import { ApiError } from '@/lib/http';
import { useAuth } from '@/store/auth';
import type { SeatHoldStore } from '@/store/seatHold';
import { useToast } from '@/store/toast';

/** Seats are held in Redis for five minutes (SeatService's pre-lock TTL). */
const HOLD_MS = 5 * 60 * 1000;
/** Refresh availability so other people's locks show up while picking. */
const POLL_MS = 15_000;

/** Best effort: a hold that can't be released expires on its own. */
export async function unlockSeats(showtimeId: number, seats: SeatDTO[]): Promise<void> {
  await Promise.allSettled(seats.map((seat) => seatApi.unlock(seat.seatId, showtimeId)));
}

interface Session {
  showtimeId: number | null;
  active: boolean;
}

/**
 * Live seat availability of a showtime plus the seats this screen holds in it.
 *
 * `keepOnLeave`: the customer map keeps its hold across a reload and into checkout.
 * The counter releases on every way out, including what a reload left behind.
 */
export function useSeatHold(
  showtimeId: number | null,
  { store, keepOnLeave }: { store: SeatHoldStore; keepOnLeave: boolean },
) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();

  const [restored] = useState(() =>
    keepOnLeave && showtimeId !== null ? store.getFor(showtimeId, user?.userId) : null,
  );
  const [selected, setSelected] = useState<SeatDTO[]>(restored?.seats ?? []);
  const [expiresAt, setExpiresAt] = useState<number | null>(restored?.expiresAt ?? null);
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);

  // Mirrors of the state above that async code and cleanups can read right away.
  const selectedRef = useRef(selected);
  const busyRef = useRef(false);
  /** Set while a booking is being created from the held seats: nothing may release them. */
  const frozenRef = useRef(false);
  const sessionRef = useRef<Session>({ showtimeId, active: true });

  const seats = useQuery({
    queryKey: ['seats', showtimeId],
    queryFn: () => seatApi.byShowtime(showtimeId!),
    enabled: showtimeId !== null && Number.isFinite(showtimeId),
    refetchInterval: POLL_MS,
  });

  const refresh = (id: number | null) => queryClient.invalidateQueries({ queryKey: ['seats', id] });

  function select(next: SeatDTO[]) {
    selectedRef.current = next;
    setSelected(next);
  }

  /** Forgets the hold locally. A lock request still in flight sees its session closed and undoes itself. */
  function reset(id: number | null) {
    sessionRef.current.active = false;
    sessionRef.current = { showtimeId: id, active: true };
    busyRef.current = false;
    setBusy(false);
    frozenRef.current = false;
    select([]);
    setExpiresAt(null);
  }

  async function release() {
    const id = sessionRef.current.showtimeId;
    const held = selectedRef.current;
    reset(id);
    store.clear();
    if (id === null) return;
    // Refresh only once the releases are through, or our own seats come back as "người khác đang giữ".
    await unlockSeats(id, held);
    await refresh(id);
  }

  useEffect(() => {
    if (keepOnLeave) return;
    const leftover = store.getAny(user?.userId);
    store.clear();
    if (leftover) void unlockSeats(leftover.showtimeId, leftover.seats).then(() => refresh(leftover.showtimeId));
    // Deps: once, on arrival.
  }, []);

  useEffect(() => {
    if (sessionRef.current.showtimeId !== showtimeId) reset(showtimeId);
    else sessionRef.current.active = true;
    return () => {
      sessionRef.current.active = false;
      const held = selectedRef.current;
      if (keepOnLeave || frozenRef.current || showtimeId === null || held.length === 0) return;
      store.clear();
      void unlockSeats(showtimeId, held).then(() => refresh(showtimeId));
    };
    // Deps: a session is one showtime.
  }, [showtimeId]);

  // Countdown on the Redis hold; when it runs out the locks are gone server-side.
  useEffect(() => {
    if (expiresAt === null) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [expiresAt]);

  const secondsLeft = expiresAt === null ? null : Math.max(0, Math.ceil((expiresAt - now) / 1000));
  useEffect(() => {
    if (secondsLeft !== 0 || frozenRef.current) return;
    toast.show('Hết thời gian giữ ghế. Vui lòng chọn lại.', 'error');
    void release();
    // Deps: fires once, when the clock hits zero.
  }, [secondsLeft]);

  function persist(next: SeatDTO[], until: number | null) {
    if (next.length > 0 && until !== null && user && showtimeId !== null) {
      store.save({ showtimeId, userId: user.userId, seats: next, expiresAt: until });
    } else {
      store.clear();
    }
  }

  /** Holds the seats, or lets them go when they are already picked. Pass both halves of a couple. */
  async function toggle(group: SeatDTO[]) {
    if (showtimeId === null || busyRef.current || frozenRef.current) return;
    const session = sessionRef.current;
    const before = selectedRef.current;
    const ids = group.map((seat) => seat.seatId);
    const rest = before.filter((seat) => !ids.includes(seat.seatId));

    busyRef.current = true;
    setBusy(true);
    try {
      if (rest.length < before.length) {
        const until = rest.length > 0 ? expiresAt : null;
        select(rest);
        setExpiresAt(until);
        persist(rest, until);
        await unlockSeats(showtimeId, group);
        void refresh(showtimeId);
        return;
      }

      const next = [...before, ...group];
      const startedAt = Date.now();
      select(next);
      try {
        // SETNX on the backend: seats we already hold must not be sent again.
        await seatApi.preLock(showtimeId, ids);
      } catch (error) {
        // Without a clear refusal the lock may have been taken after all.
        if (!(error instanceof ApiError) || error.status >= 500) void unlockSeats(showtimeId, group);
        if (session.active) {
          select(before);
          toast.error(error);
          void refresh(showtimeId);
        }
        return;
      }
      if (!session.active) {
        await unlockSeats(showtimeId, group);
        await refresh(showtimeId);
        return;
      }
      // The first lock is the first to run out, so it sets the clock for all of them.
      const until = expiresAt ?? startedAt + HOLD_MS;
      setNow(Date.now());
      setExpiresAt(until);
      persist(next, until);
    } finally {
      if (session.active) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  }

  return {
    seats,
    selected,
    /** A hold or release is on its way to the server. */
    busy,
    secondsLeft,
    toggle,
    release,
    /** Call right before creating a booking from the selection. */
    freeze() {
      frozenRef.current = true;
      store.clear();
    },
    /** The booking exists and owns the locks now: forget them without releasing. */
    handOver() {
      const id = sessionRef.current.showtimeId;
      reset(id);
      void refresh(id);
    },
  };
}
