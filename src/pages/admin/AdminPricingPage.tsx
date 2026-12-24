import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { holidayApi, priceConfigApi } from '@/api/endpoints';
import type { DayType, MovieFormat, PriceConfigResponse, TimeSlot } from '@/api/types';
import { AdminTopbar } from '@/components/layout/RoleShells';
import {
  Button,
  Card,
  EmptyState,
  ErrorState,
  Field,
  Input,
  Loading,
  Modal,
  Toggle,
} from '@/components/ui';
import { ddmmyyyy, isoDate, vnd } from '@/lib/format';
import { useToast } from '@/store/toast';
import './admin.css';

const FORMATS: MovieFormat[] = ['2D', '3D', 'IMAX'];
const DAY_TYPES: Array<{ value: DayType; label: string }> = [
  { value: 'WEEKDAY', label: 'Ngày thường' },
  { value: 'WEEKEND', label: 'Cuối tuần' },
  { value: 'HOLIDAY', label: 'Ngày lễ' },
];
const SLOTS: Array<{ value: TimeSlot; label: string }> = [
  { value: 'MORNING', label: 'Sáng' },
  { value: 'AFTERNOON', label: 'Chiều' },
  { value: 'EVENING', label: 'Tối' },
];

/** Reference ticket price used to preview what a multiplier means in đồng. */
const SAMPLE_BASE = 85_000;

/** Số chiều (loại ngày, khung giờ, định dạng) mà một dòng cấu hình đặt giá trị. */
const dimensionCount = (config: PriceConfigResponse) =>
  [config.dayType, config.timeSlot, config.movieFormat].filter(Boolean).length;

function combinedLabel(config: PriceConfigResponse): string {
  const parts = [
    DAY_TYPES.find((item) => item.value === config.dayType)?.label,
    SLOTS.find((item) => item.value === config.timeSlot)?.label,
    config.movieFormat,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(' ') : 'Áp dụng chung';
}

/** Lý do hệ số không lưu được, hoặc null nếu hợp lệ. */
function multiplierError(value: string): string | null {
  const text = value.trim();
  if (text === '' || !Number.isFinite(Number(text))) return 'Hãy nhập hệ số giá.';
  if (Number(text) <= 0) return 'Hệ số giá phải lớn hơn 0.';
  if (Number(text) > 99.99) return 'Hệ số giá không được vượt quá 99,99.';
  if (!/^\d*(\.\d{0,2})?$/.test(text)) return 'Hệ số giá chỉ được có tối đa 2 chữ số thập phân.';
  return null;
}

/** 5e — price multipliers per day type / time slot / format, plus holidays. */
export default function AdminPricingPage() {
  const toast = useToast();
  const queryClient = useQueryClient();

  const [draft, setDraft] = useState<Record<number, string>>({});
  const [configErrors, setConfigErrors] = useState<Record<number, string>>({});
  const [holidayModal, setHolidayModal] = useState<'create' | number | null>(null);
  const [holidayForm, setHolidayForm] = useState({ date: isoDate(new Date()), name: '', isRecurring: true });

  const configs = useQuery({ queryKey: ['admin', 'price-config'], queryFn: priceConfigApi.all });
  const holidays = useQuery({ queryKey: ['admin', 'holidays'], queryFn: holidayApi.all });

  const rows = configs.data ?? [];
  const singles = rows.filter((config) => dimensionCount(config) === 1);
  const combined = rows.filter((config) => dimensionCount(config) !== 1);
  const configGroups = [
    {
      title: 'Loại ngày',
      cells: DAY_TYPES.map(({ value, label }) => ({ label, config: singles.find((c) => c.dayType === value) })),
    },
    {
      title: 'Khung giờ',
      cells: SLOTS.map(({ value, label }) => ({ label, config: singles.find((c) => c.timeSlot === value) })),
    },
    {
      title: 'Định dạng',
      cells: FORMATS.map((value) => ({ label: value, config: singles.find((c) => c.movieFormat === value) })),
    },
    { title: 'Cấu hình kết hợp', cells: combined.map((config) => ({ label: combinedLabel(config), config })) },
  ].filter((group) => group.cells.length > 0);

  const clearDraft = (configId: number) =>
    setDraft((current) => {
      const copy = { ...current };
      delete copy[configId];
      return copy;
    });

  const setConfigError = (configId: number, message: string | null) =>
    setConfigErrors((current) => {
      const copy = { ...current };
      if (message) copy[configId] = message;
      else delete copy[configId];
      return copy;
    });

  const updateConfig = useMutation({
    mutationFn: (payload: { config: PriceConfigResponse; multiplier: number }) =>
      priceConfigApi.update({
        configId: payload.config.configId,
        dayType: payload.config.dayType,
        timeSlot: payload.config.timeSlot,
        movieFormat: payload.config.movieFormat,
        multiplier: payload.multiplier,
      }),
    onSuccess: (_, variables) => {
      toast.success('Đã cập nhật hệ số giá.');
      // Giữ lại giá trị mới hơn nếu ô đã được sửa tiếp trong lúc đang lưu.
      setDraft((current) => {
        const copy = { ...current };
        if (Number(copy[variables.config.configId]) === variables.multiplier) delete copy[variables.config.configId];
        return copy;
      });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'price-config'] });
    },
    onError: (error) => toast.error(error),
  });

  const saveHoliday = useMutation({
    mutationFn: () =>
      holidayModal === 'create'
        ? holidayApi.create({
            date: holidayForm.date,
            name: holidayForm.name.trim(),
            isRecurring: holidayForm.isRecurring,
          })
        : holidayApi.update({
            holidayId: holidayModal as number,
            date: holidayForm.date,
            name: holidayForm.name.trim(),
            isRecurring: holidayForm.isRecurring,
          }),
    onSuccess: () => {
      toast.success(holidayModal === 'create' ? 'Đã thêm ngày lễ.' : 'Đã cập nhật ngày lễ.');
      setHolidayModal(null);
      void queryClient.invalidateQueries({ queryKey: ['admin', 'holidays'] });
    },
    onError: (error) => toast.error(error),
  });

  const toggleRecurring = useMutation({
    mutationFn: (payload: { holidayId: number; date: string; name: string; isRecurring: boolean }) =>
      holidayApi.update(payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'holidays'] });
    },
    onError: (error) => toast.error(error),
  });

  const removeHoliday = useMutation({
    mutationFn: (holidayId: number) => holidayApi.remove(holidayId),
    onSuccess: () => {
      toast.success('Đã xóa ngày lễ.');
      void queryClient.invalidateQueries({ queryKey: ['admin', 'holidays'] });
    },
    onError: (error) => toast.error(error),
  });

  return (
    <>
      <AdminTopbar title="Cấu hình giá & ngày lễ" />

      <div
        className="admin-page"
        style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.5fr) minmax(0, 1fr)', gap: 20, alignItems: 'start' }}
      >
        {/* ---- Price multipliers ---- */}
        <Card flat style={{ padding: '20px 22px' }}>
          <div className="stack" style={{ gap: 16 }}>
            <span style={{ fontWeight: 700, fontSize: 16 }}>Hệ số giá</span>

            {configs.isLoading ? (
              <Loading inline />
            ) : configs.isError ? (
              <ErrorState error={configs.error} onRetry={() => void configs.refetch()} />
            ) : (configs.data?.length ?? 0) === 0 ? (
              <EmptyState
                title="Chưa có cấu hình giá"
                description="Hệ thống chưa có hệ số giá nào để chỉnh sửa."
              />
            ) : (
              configGroups.map((group) => (
                <div className="price-grid" key={group.title} role="group" aria-label={group.title}>
                  <span className="price-grid__title">{group.title}</span>
                  {group.cells.map(({ label, config }) => {
                    if (!config) {
                      return (
                        <div className="price-cell price-cell--empty" key={label}>
                          <span className="price-cell__label">{label}</span>
                          <span className="price-cell__m">—</span>
                          <span className="price-cell__p">chưa cấu hình</span>
                        </div>
                      );
                    }
                    const { configId } = config;
                    const pending = draft[configId];
                    const value = pending ?? String(config.multiplier);
                    const numeric = Number(value);
                    const error = configErrors[configId];
                    const unused = config.dayType === 'WEEKDAY' && dimensionCount(config) === 1;
                    return (
                      <div className="price-cell" key={configId} data-high={Number(config.multiplier) >= 1.5}>
                        <span className="price-cell__label">{label}</span>
                        <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span className="price-cell__m">×</span>
                          <input
                            className="price-cell__input"
                            type="number"
                            step="0.01"
                            min="0.01"
                            max="99.99"
                            value={value}
                            aria-label={`Hệ số ${label}`}
                            aria-invalid={error ? true : undefined}
                            aria-describedby={`price-hint-${configId}`}
                            onChange={(event) => {
                              setDraft({ ...draft, [configId]: event.target.value });
                              setConfigError(configId, null);
                            }}
                            onBlur={(event) => {
                              // Ô số chứa ký tự lạ trả về chuỗi rỗng, có thể không kích hoạt onChange.
                              const typed = event.target.validity.badInput ? '' : value;
                              const message = multiplierError(typed);
                              setConfigError(configId, message);
                              if (message || pending === undefined) return;
                              if (numeric === Number(config.multiplier)) clearDraft(configId);
                              else updateConfig.mutate({ config, multiplier: numeric });
                            }}
                          />
                        </span>
                        <span id={`price-hint-${configId}`} className="price-cell__p">
                          {error ? (
                            <span role="alert" className="price-cell__error">
                              {error}
                            </span>
                          ) : unused ? (
                            'Không tính vào giá'
                          ) : (
                            vnd(Math.round((SAMPLE_BASE * (Number.isFinite(numeric) ? numeric : 1)) / 1000) * 1000)
                          )}
                        </span>
                      </div>
                    );
                  })}
                </div>
              ))
            )}

            <span className="note">
              Giá vé = giá gốc của suất × hệ số loại ghế × hệ số thời điểm × hệ số định dạng. Hệ số thời điểm chỉ lấy
              một giá trị: ngày lễ dùng hệ số Ngày lễ, thứ Bảy và Chủ nhật dùng hệ số Cuối tuần, các ngày còn lại dùng
              hệ số theo khung giờ. Vì vậy ngày lễ và cuối tuần không tính thêm khung giờ, còn hệ số Ngày thường không
              ảnh hưởng đến giá vé.
            </span>
            <span className="note">
              Số tiền trong mỗi ô là {vnd(SAMPLE_BASE)} nhân riêng với hệ số đó. Vé đã đặt giữ nguyên giá cũ. Sửa ô rồi
              rời khỏi ô để lưu.
            </span>

            <div className="mult-grid">
              {[
                { label: 'Thường', m: '1.00', border: 'var(--seat-normal)' },
                { label: 'VIP', m: '1.25', border: 'var(--seat-vip)' },
                { label: 'Đôi', m: '1.80', border: 'var(--seat-couple)' },
                { label: 'Lối đi', m: '0.00', border: 'var(--line-strong)' },
              ].map((item) => (
                <div className="mult" key={item.label} style={{ borderColor: item.border }}>
                  <span style={{ fontSize: 12, color: 'var(--ink-4)' }}>Ghế {item.label}</span>
                  <span className="mono" style={{ fontWeight: 700, fontSize: 17 }}>
                    ×{item.m}
                  </span>
                </div>
              ))}
            </div>
            <span className="note">
              Hệ số loại ghế ở trên là giá trị mặc định và hiện chưa chỉnh sửa được tại đây.
            </span>
          </div>
        </Card>

        {/* ---- Holidays ---- */}
        <Card flat style={{ padding: '20px 22px' }}>
          <div className="stack" style={{ gap: 6 }}>
            <div className="row-between" style={{ paddingBottom: 8 }}>
              <span style={{ fontWeight: 700, fontSize: 16 }}>Ngày lễ</span>
              <button
                type="button"
                style={{ minHeight: 24, fontSize: 13, fontWeight: 600, color: 'var(--accent)' }}
                onClick={() => {
                  setHolidayForm({ date: isoDate(new Date()), name: '', isRecurring: true });
                  setHolidayModal('create');
                }}
              >
                + Thêm
              </button>
            </div>

            {holidays.isLoading ? (
              <Loading inline />
            ) : holidays.isError ? (
              <ErrorState error={holidays.error} onRetry={() => void holidays.refetch()} />
            ) : (holidays.data?.length ?? 0) === 0 ? (
              <EmptyState title="Chưa có ngày lễ" description="Thêm ngày lễ để áp hệ số giá ngày lễ." />
            ) : (
              holidays.data?.map((holiday) => (
                <div className="holiday-row" key={holiday.holidayId}>
                  <span className="mono" style={{ fontWeight: 700, fontSize: 13, width: 92, flex: 'none' }}>
                    {ddmmyyyy(holiday.date)}
                  </span>
                  <button
                    type="button"
                    className="grow hit-24"
                    style={{ fontSize: 14, textAlign: 'left' }}
                    onClick={() => {
                      setHolidayForm({
                        date: holiday.date,
                        name: holiday.name,
                        isRecurring: holiday.isRecurring,
                      });
                      setHolidayModal(holiday.holidayId);
                    }}
                  >
                    {holiday.name}
                  </button>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'var(--ink-4)' }}>
                    Hằng năm
                    <Toggle
                      on={holiday.isRecurring}
                      label={`Hằng năm — ${holiday.name}`}
                      onToggle={() =>
                        toggleRecurring.mutate({
                          holidayId: holiday.holidayId,
                          date: holiday.date,
                          name: holiday.name,
                          isRecurring: !holiday.isRecurring,
                        })
                      }
                    />
                  </span>
                  <button
                    type="button"
                    className="hit-24"
                    aria-label={`Xóa ${holiday.name}`}
                    style={{ color: 'var(--danger-ink)', fontSize: 16, flex: 'none' }}
                    onClick={() => {
                      if (window.confirm(`Xóa ngày lễ "${holiday.name}"?`)) removeHoliday.mutate(holiday.holidayId);
                    }}
                  >
                    ×
                  </button>
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      {/* ---- Holiday modal ---- */}
      <Modal
        open={holidayModal !== null}
        onClose={() => setHolidayModal(null)}
        width={440}
        labelledBy="holiday-modal-title"
      >
        <form
          className="stack"
          style={{ gap: 14 }}
          onSubmit={(event) => {
            event.preventDefault();
            saveHoliday.mutate();
          }}
        >
          <span className="display" id="holiday-modal-title" style={{ fontSize: 34 }}>
            {holidayModal === 'create' ? 'Thêm ngày lễ' : 'Sửa ngày lễ'}
          </span>

          <Field label="Ngày *">
            <Input
              small
              type="date"
              required
              value={holidayForm.date}
              onChange={(event) => setHolidayForm({ ...holidayForm, date: event.target.value })}
            />
          </Field>
          <Field label="Tên *">
            <Input
              small
              required
              placeholder="Quốc khánh"
              value={holidayForm.name}
              onChange={(event) => setHolidayForm({ ...holidayForm, name: event.target.value })}
            />
          </Field>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14 }}>
            Lặp lại hằng năm
            <Toggle
              on={holidayForm.isRecurring}
              label="Lặp lại hằng năm"
              onToggle={() => setHolidayForm({ ...holidayForm, isRecurring: !holidayForm.isRecurring })}
            />
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <Button type="button" variant="outline" size="sm" onClick={() => setHolidayModal(null)}>
              Hủy
            </Button>
            <Button type="submit" size="sm" loading={saveHoliday.isPending}>
              Lưu
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
