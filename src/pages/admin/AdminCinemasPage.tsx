import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { cinemaApi, seatApi } from '@/api/endpoints';
import type { CreateSeatDTO, RoomResponseDTO, SeatTypeName } from '@/api/types';
import { AdminTopbar } from '@/components/layout/RoleShells';
import {
  Button,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Loading,
  Modal,
} from '@/components/ui';
import {
  cellKey,
  colName,
  defaultGrid,
  gridAxes,
  gridFromSeats,
  loadSeatTypes,
  rowName,
  seatTypeIdsOf,
  toSeatPayload,
  type Grid,
} from '@/lib/seatEditor';
import { seatTypeLabel } from '@/lib/seatmap';
import { useToast } from '@/store/toast';
import '@/components/seat/seatmap.css';
import './admin.css';

/** Cọ xóa ghế; ô trống không được lưu xuống backend. */
const EMPTY = 'EMPTY';
type Brush = SeatTypeName | typeof EMPTY;

/** Brush styling, matching the design's seat-type palette. */
const BRUSHES: Array<{ type: Brush; border: string; fill: string; style: 'solid' | 'dashed' | 'dotted' }> = [
  { type: 'NORMAL', border: 'var(--seat-normal)', fill: 'transparent', style: 'solid' },
  { type: 'VIP', border: 'var(--seat-vip)', fill: 'transparent', style: 'solid' },
  { type: 'COUPLE', border: 'var(--seat-couple)', fill: 'transparent', style: 'solid' },
  { type: 'AISLE', border: 'var(--line)', fill: 'transparent', style: 'dotted' },
  { type: EMPTY, border: 'transparent', fill: 'var(--line-soft)', style: 'solid' },
];

function typeLabel(type: string): string {
  return type === EMPTY ? 'Ô trống' : seatTypeLabel(type);
}

/** Phòng tạo sau cùng trong các phòng trùng tên. */
function newestRoomId(rooms: RoomResponseDTO[], room: RoomResponseDTO): number {
  const sameName = rooms.filter((item) => item.roomName === room.roomName).map((item) => item.roomId);
  return Math.max(room.roomId, ...sameName);
}

/** Thay sơ đồ để lại phòng cũ cùng tên cho tới khi chiếu xong, nên cần phân biệt hai thẻ. */
function roomLabel(rooms: RoomResponseDTO[], room: RoomResponseDTO): string {
  if (rooms.filter((item) => item.roomName === room.roomName).length < 2) return room.roomName;
  return `${room.roomName} (${newestRoomId(rooms, room) === room.roomId ? 'mới nhất' : 'cũ hơn'})`;
}

export default function AdminCinemasPage() {
  const toast = useToast();
  const queryClient = useQueryClient();

  const [cinemaId, setCinemaId] = useState<number | null>(null);
  const [roomId, setRoomId] = useState<number | null>(null);
  const [brush, setBrush] = useState<Brush>('VIP');
  const [grid, setGrid] = useState<Grid>(() => new Map());
  const [dirty, setDirty] = useState(false);

  const [cinemaModal, setCinemaModal] = useState<'create' | 'edit' | null>(null);
  const [cinemaForm, setCinemaForm] = useState({ name: '', address: '', hotline: '', imageUrl: '' });
  const [roomModal, setRoomModal] = useState<'create' | 'edit' | null>(null);
  const [roomName, setRoomName] = useState('');

  const cinemas = useQuery({ queryKey: ['cinemas'], queryFn: cinemaApi.list });

  useEffect(() => {
    if (cinemaId === null && cinemas.data?.length) setCinemaId(cinemas.data[0].cinemaId);
  }, [cinemas.data, cinemaId]);

  const rooms = useQuery({
    queryKey: ['admin', 'rooms', cinemaId],
    queryFn: () => cinemaApi.rooms(cinemaId!),
    enabled: cinemaId !== null,
  });

  useEffect(() => {
    if (rooms.data?.length) {
      if (!rooms.data.some((room) => room.roomId === roomId)) setRoomId(rooms.data[0].roomId);
    } else if (rooms.data) {
      setRoomId(null);
    }
  }, [rooms.data, roomId]);

  const seats = useQuery({
    queryKey: ['admin', 'seats', roomId],
    queryFn: () => seatApi.adminByRoom(roomId!),
    enabled: roomId !== null,
  });

  // Reset the working grid whenever a different room's seats arrive.
  useEffect(() => {
    if (seats.data) {
      setGrid(seats.data.length ? gridFromSeats(seats.data) : defaultGrid());
      setDirty(false);
    }
  }, [seats.data]);

  const { rows, cols } = useMemo(() => gridAxes(seats.data ?? []), [seats.data]);
  const roomIsEmpty = seats.data?.length === 0;

  const seatTypes = useQuery({
    queryKey: ['admin', 'seat-types'],
    queryFn: loadSeatTypes,
    enabled: roomId !== null,
  });

  /** Seat type ids are database rows, so they are always read, never hard-coded. */
  const seatTypeIds = useMemo(
    () => seatTypeIdsOf([...(seats.data ?? []).map((seat) => seat.seatType), ...(seatTypes.data ?? [])]),
    [seats.data, seatTypes.data],
  );

  const missingTypes = useMemo(
    () => [...new Set(grid.values())].filter((type) => !seatTypeIds.has(type)),
    [grid, seatTypeIds],
  );

  const seatCount = useMemo(
    () => [...grid.values()].filter((type) => type !== 'AISLE').length,
    [grid],
  );

  function paint(row: number, col: number) {
    // Vị trí x.5 chỉ có thể là lối đi: cọ ghế nào cũng vẽ ra lối đi.
    const type = brush !== EMPTY && !(Number.isInteger(row) && Number.isInteger(col)) ? 'AISLE' : brush;
    setGrid((current) => {
      const next = new Map(current);
      if (type === EMPTY) next.delete(cellKey(row, col));
      else next.set(cellKey(row, col), type);
      return next;
    });
    setDirty(true);
  }

  const saveSeatMap = useMutation({
    mutationFn: ({ room, seats: payload, create }: {
      room: RoomResponseDTO;
      cinemaId: number | null;
      seats: CreateSeatDTO[];
      create: boolean;
    }) =>
      create ? seatApi.adminCreate(payload) : seatApi.adminReplace({ roomId: room.roomId, seats: payload }),
    onSuccess: async (_, { room, cinemaId: savedCinemaId, create }) => {
      toast.success('Đã lưu sơ đồ ghế.');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'seats', room.roomId] });
      if (create || savedCinemaId === null) return;
      // Thay sơ đồ sinh ra phòng mới cùng tên. Cập nhật danh sách và phòng đang chọn cùng lúc,
      // để phòng cũ có biến mất khỏi danh sách thì cũng không bị nhảy về phòng đầu tiên.
      const latest = await cinemaApi.rooms(savedCinemaId).catch(() => null);
      if (!latest) return;
      queryClient.setQueryData(['admin', 'rooms', savedCinemaId], latest);
      setRoomId((current) => (current === room.roomId ? newestRoomId(latest, room) : current));
    },
    onError: (error) => toast.error(error),
  });

  function submitSeatMap() {
    if (!currentRoom) return;
    try {
      const payload = toSeatPayload(grid, currentRoom.roomId, seatTypeIds);
      saveSeatMap.mutate({ room: currentRoom, cinemaId, seats: payload, create: roomIsEmpty });
    } catch (error) {
      toast.error(error);
    }
  }

  /* ---- Cinema CRUD ---- */

  const saveCinema = useMutation({
    mutationFn: () => {
      const payload = {
        name: cinemaForm.name.trim(),
        address: cinemaForm.address.trim(),
        hotline: cinemaForm.hotline.trim() || null,
        imageUrl: cinemaForm.imageUrl.trim() || null,
      };
      return cinemaModal === 'create'
        ? cinemaApi.adminCreate(payload)
        : cinemaApi.adminUpdate(cinemaId!, payload);
    },
    onSuccess: (saved) => {
      toast.success(cinemaModal === 'create' ? 'Đã thêm rạp.' : 'Đã lưu thông tin rạp.');
      setCinemaModal(null);
      setCinemaId(saved.cinemaId);
      void queryClient.invalidateQueries({ queryKey: ['cinemas'] });
    },
    onError: (error) => toast.error(error),
  });

  const removeCinema = useMutation({
    mutationFn: (id: number) => cinemaApi.adminDelete(id),
    onSuccess: () => {
      toast.success('Đã xóa rạp.');
      setCinemaId(null);
      void queryClient.invalidateQueries({ queryKey: ['cinemas'] });
    },
    onError: (error) => toast.error(error),
  });

  /* ---- Room CRUD ---- */

  const saveRoom = useMutation({
    mutationFn: () =>
      roomModal === 'create'
        ? cinemaApi.createRoom(cinemaId!, roomName.trim())
        : cinemaApi.updateRoom(roomId!, roomName.trim()),
    onSuccess: async (saved) => {
      toast.success(roomModal === 'create' ? 'Đã thêm phòng.' : 'Đã đổi tên phòng.');
      setRoomModal(null);
      // Chờ danh sách mới rồi mới chọn, nếu không phòng vừa tạo bị coi là không tồn tại.
      await queryClient.invalidateQueries({ queryKey: ['admin', 'rooms', cinemaId] });
      setRoomId(saved.roomId);
    },
    onError: (error) => toast.error(error),
  });

  const removeRoom = useMutation({
    mutationFn: (id: number) => cinemaApi.deleteRoom(id),
    onSuccess: () => {
      toast.success('Đã xóa phòng.');
      setRoomId(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'rooms', cinemaId] });
    },
    onError: (error) => toast.error(error),
  });

  const currentCinema = cinemas.data?.find((cinema) => cinema.cinemaId === cinemaId);
  const currentRoom = rooms.data?.find((room) => room.roomId === roomId);

  return (
    <>
      <AdminTopbar
        title="Rạp, phòng & sơ đồ ghế"
        actions={
          <>
            <Button
              size="xs"
              variant="outline"
              disabled={!currentCinema}
              onClick={() => {
                if (!currentCinema) return;
                setCinemaForm({
                  name: currentCinema.name,
                  address: currentCinema.address,
                  hotline: currentCinema.hotline ?? '',
                  imageUrl: currentCinema.imageUrl ?? '',
                });
                setCinemaModal('edit');
              }}
            >
              Sửa rạp
            </Button>
            <Button
              size="xs"
              onClick={() => {
                setCinemaForm({ name: '', address: '', hotline: '', imageUrl: '' });
                setCinemaModal('create');
              }}
            >
              + Thêm rạp
            </Button>
          </>
        }
      />

      <div className="rooms-split">
        {/* ---- Cinema list ---- */}
        <div className="rooms-side">
          {cinemas.isLoading ? (
            <Loading inline />
          ) : cinemas.isError ? (
            <ErrorState error={cinemas.error} onRetry={() => void cinemas.refetch()} />
          ) : (cinemas.data?.length ?? 0) === 0 ? (
            <EmptyState title="Chưa có rạp" description="Bấm “Thêm rạp” để tạo rạp đầu tiên." />
          ) : (
            cinemas.data?.map((cinema) => (
              <button
                type="button"
                key={cinema.cinemaId}
                className="cinema-item"
                data-active={cinema.cinemaId === cinemaId}
                onClick={() => {
                  setCinemaId(cinema.cinemaId);
                  setRoomId(null);
                }}
              >
                <span style={{ fontWeight: 600, fontSize: 14 }}>{cinema.name}</span>
                <span style={{ fontSize: 11, color: 'var(--ink-4)' }}>{cinema.address}</span>
              </button>
            ))
          )}

          {currentCinema && (
            <Button
              variant="danger-outline"
              size="xs"
              style={{ marginTop: 'auto' }}
              loading={removeCinema.isPending}
              onClick={() => {
                if (window.confirm(`Xóa rạp "${currentCinema.name}"?`)) removeCinema.mutate(currentCinema.cinemaId);
              }}
            >
              Xóa rạp này
            </Button>
          )}
        </div>

        {/* ---- Rooms + seat map editor ---- */}
        <div className="rooms-main">
          <div className="row-between" style={{ gap: 16, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
              {rooms.isLoading ? (
                <span style={{ fontSize: 13, color: 'var(--ink-4)' }}>Đang tải phòng…</span>
              ) : (
                rooms.data?.map((room) => (
                  <button
                    type="button"
                    key={room.roomId}
                    className="room-tab"
                    data-active={room.roomId === roomId}
                    onClick={() => setRoomId(room.roomId)}
                  >
                    {roomLabel(rooms.data, room)}
                  </button>
                ))
              )}
              <button
                type="button"
                className="room-tab room-tab--add"
                disabled={cinemaId === null}
                onClick={() => {
                  setRoomName('');
                  setRoomModal('create');
                }}
              >
                + Phòng
              </button>
              {currentRoom && (
                <>
                  <button
                    type="button"
                    className="room-tab"
                    onClick={() => {
                      setRoomName(currentRoom.roomName);
                      setRoomModal('edit');
                    }}
                  >
                    Đổi tên
                  </button>
                  <button
                    type="button"
                    className="room-tab"
                    style={{ color: 'var(--danger-ink)', borderColor: 'var(--danger-line)' }}
                    onClick={() => {
                      if (window.confirm(`Xóa phòng "${currentRoom.roomName}"?`)) removeRoom.mutate(currentRoom.roomId);
                    }}
                  >
                    Xóa phòng
                  </button>
                </>
              )}
            </div>
            <span style={{ fontSize: 13, color: 'var(--ink-4)' }}>
              {seatCount} ghế · {rows.filter(Number.isInteger).length} hàng × {cols.filter(Number.isInteger).length} cột
            </span>
          </div>

          {roomId === null ? (
            <EmptyState title="Chưa chọn phòng" description="Chọn hoặc thêm một phòng để sửa sơ đồ ghế." />
          ) : seats.isLoading ? (
            <Loading label="Đang tải sơ đồ ghế…" />
          ) : seats.isError ? (
            <ErrorState error={seats.error} onRetry={() => void seats.refetch()} />
          ) : (
            <>
              {/* Brush bar */}
              <div className="brush-bar">
                <span className="brush-bar__kicker">CỌ VẼ</span>
                {BRUSHES.map((item) => (
                  <button
                    type="button"
                    key={item.type}
                    className="brush"
                    data-active={brush === item.type}
                    onClick={() => setBrush(item.type)}
                  >
                    <span
                      className="brush__swatch"
                      style={{ borderColor: item.border, borderStyle: item.style, background: item.fill }}
                    />
                    {typeLabel(item.type)}
                  </button>
                ))}
                <span style={{ marginLeft: 'auto', fontSize: 12, color: 'var(--ink-4)', paddingRight: 6 }}>
                  Bấm vào ô để tô, chọn “Ô trống” để xóa ghế
                </span>
              </div>

              {/* Grid */}
              <div className="seat-editor">
                <div className="seat-editor__screen" />
                {rows.map((row) => (
                  <div className="seat-editor__row" key={row}>
                    <span className="seat-editor__rowlabel">{Number.isInteger(row) ? rowName(row) : ''}</span>
                    {cols.map((col) => {
                      const type = grid.get(cellKey(row, col)) ?? EMPTY;
                      const brushStyle = BRUSHES.find((item) => item.type === type) ?? BRUSHES[0];
                      const isSeat = type !== 'AISLE' && type !== EMPTY;
                      return (
                        <button
                          type="button"
                          key={col}
                          className="seat-editor__cell"
                          aria-label={`Hàng ${rowName(row)} cột ${colName(col)} — ${typeLabel(type)}`}
                          title={typeLabel(type)}
                          onClick={() => paint(row, col)}
                          style={{
                            borderColor: brushStyle.border,
                            borderStyle: brushStyle.style,
                            background: brushStyle.fill,
                            // Lối đi x.5 vẽ hẹp hơn ghế.
                            width: Number.isInteger(col) ? undefined : 16,
                            height: Number.isInteger(row) ? undefined : 16,
                          }}
                        >
                          {isSeat ? colName(col) : ''}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>

              {missingTypes.length > 0 && !seatTypes.isFetching && (
                <div className="callout callout--danger row-between" style={{ gap: 16, flexWrap: 'wrap' }}>
                  <span>
                    Chưa tải được thông tin loại ghế {missingTypes.map(typeLabel).join(', ')} nên chưa thể lưu sơ
                    đồ.
                  </span>
                  <Button size="xs" variant="outline" onClick={() => void seatTypes.refetch()}>
                    Thử lại
                  </Button>
                </div>
              )}

              <div className="callout callout--notice row-between" style={{ gap: 16, flexWrap: 'wrap' }}>
                <span style={{ textWrap: 'pretty' }}>
                  {roomIsEmpty ? (
                    'Phòng này chưa có ghế. Sơ đồ trên là mẫu gợi ý, bấm lưu để dùng cho phòng.'
                  ) : (
                    <>
                      <b>Cảnh báo:</b> lưu sơ đồ sẽ tạo một phòng mới cùng tên. Suất chiếu trong 7 ngày tới vẫn dùng
                      phòng cũ, các suất sau đó chuyển sang phòng mới.
                    </>
                  )}
                </span>
                <Button
                  size="sm"
                  style={{ flex: 'none' }}
                  disabled={!currentRoom || (!dirty && !roomIsEmpty) || missingTypes.length > 0}
                  loading={saveSeatMap.isPending}
                  onClick={submitSeatMap}
                >
                  Lưu sơ đồ
                </Button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* ---- Cinema modal ---- */}
      <Modal
        open={cinemaModal !== null}
        onClose={() => setCinemaModal(null)}
        width={520}
        labelledBy="cinema-modal-title"
      >
        <form
          className="stack"
          style={{ gap: 14 }}
          onSubmit={(event) => {
            event.preventDefault();
            saveCinema.mutate();
          }}
        >
          <span className="display" id="cinema-modal-title" style={{ fontSize: 34 }}>
            {cinemaModal === 'create' ? 'Thêm rạp' : 'Sửa rạp'}
          </span>
          <Field label="Tên rạp *">
            <Input
              small
              required
              value={cinemaForm.name}
              onChange={(event) => setCinemaForm({ ...cinemaForm, name: event.target.value })}
            />
          </Field>
          <Field label="Địa chỉ *">
            <Input
              small
              required
              value={cinemaForm.address}
              onChange={(event) => setCinemaForm({ ...cinemaForm, address: event.target.value })}
            />
          </Field>
          <Field label="Hotline">
            <Input
              small
              value={cinemaForm.hotline}
              onChange={(event) => setCinemaForm({ ...cinemaForm, hotline: event.target.value })}
            />
          </Field>
          <Field label="Ảnh (URL)">
            <Input
              small
              value={cinemaForm.imageUrl}
              onChange={(event) => setCinemaForm({ ...cinemaForm, imageUrl: event.target.value })}
            />
          </Field>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Button type="button" variant="outline" size="sm" onClick={() => setCinemaModal(null)}>
              Hủy
            </Button>
            <Button type="submit" size="sm" loading={saveCinema.isPending}>
              Lưu
            </Button>
          </div>
        </form>
      </Modal>

      {/* ---- Room modal ---- */}
      <Modal open={roomModal !== null} onClose={() => setRoomModal(null)} width={440} labelledBy="room-modal-title">
        <form
          className="stack"
          style={{ gap: 14 }}
          onSubmit={(event) => {
            event.preventDefault();
            saveRoom.mutate();
          }}
        >
          <span className="display" id="room-modal-title" style={{ fontSize: 34 }}>
            {roomModal === 'create' ? 'Thêm phòng' : 'Đổi tên phòng'}
          </span>
          <Field label="Tên phòng *" hint="Ví dụ: Phòng 01 - Standard">
            <Input small required value={roomName} onChange={(event) => setRoomName(event.target.value)} />
          </Field>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Button type="button" variant="outline" size="sm" onClick={() => setRoomModal(null)}>
              Hủy
            </Button>
            <Button type="submit" size="sm" loading={saveRoom.isPending}>
              Lưu
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
