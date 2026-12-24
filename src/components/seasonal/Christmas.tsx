import type { CSSProperties } from 'react';
import { useLocation } from 'react-router-dom';
import './christmas.css';

/** Công tắc cho toàn bộ trang trí Giáng sinh; đổi thành false để trả giao diện về như cũ. */
export const CHRISTMAS = true;

const SWAG_WIDTH = 220;
const SWAGS = Array.from({ length: 18 }, (_, index) => index);
const BULBS = [0.1, 0.3, 0.5, 0.7, 0.9];
const BULB_COLORS = ['#ffd166', '#ff6b4a', '#fff4d6', '#8fd3b6'];

/** Dây đèn treo ngay dưới header. */
function LightString() {
  return (
    <div className="xmas-lights">
      {SWAGS.map((swag) => (
        <svg key={swag} width={SWAG_WIDTH} height="64" viewBox={`0 0 ${SWAG_WIDTH} 64`}>
          <path d="M0 2 Q110 58 220 2" fill="none" stroke="#07201a" strokeWidth="2" />
          {BULBS.map((t, index) => {
            const n = swag * BULBS.length + index;
            return (
              <g key={t} transform={`translate(${SWAG_WIDTH * t} ${2 + 112 * t * (1 - t)})`}>
                <rect x="-3" y="-1" width="6" height="6" rx="1" fill="#07201a" />
                <g
                  className="xmas-bulb"
                  style={{ '--delay': `${-((n * 7) % 10) * 0.4}s`, color: BULB_COLORS[n % 4] } as CSSProperties}
                >
                  <circle cy="12" r="14" fill="currentColor" opacity="0.18" />
                  <path d="M-4 5 H4 C8 11 6 20 0 22 C-6 20 -8 11 -4 5Z" fill="currentColor" />
                </g>
              </g>
            );
          })}
        </svg>
      ))}
    </div>
  );
}

function Tree({ x, scale, fill, star }: { x: number; scale: number; fill: string; star?: boolean }) {
  return (
    <g transform={`translate(${x} 400) scale(${scale})`} fill={fill}>
      <rect x="-9" y="-40" width="18" height="50" fill="#0a2820" />
      <path d="M0 -300 L52 -205 H28 L78 -122 H46 L100 -30 H-100 L-46 -122 H-78 L-28 -205 H-52Z" />
      {star && (
        <path
          fill="#ffd166"
          d="M0 -330 L7 -311 L27 -310 L11 -298 L17 -278 L0 -290 L-17 -278 L-11 -298 L-27 -310 L-7 -311Z"
        />
      )}
    </g>
  );
}

/** Cảnh đêm đặt trong khối `.xmas-night`: dây đèn, hàng thông và nền tuyết nối vào thân trang. */
export function ChristmasScene() {
  return (
    <div className="xmas-scene" aria-hidden="true">
      <svg className="xmas-trees" viewBox="0 0 760 400" preserveAspectRatio="xMidYMax meet">
        <Tree x={250} scale={0.62} fill="#1d5744" />
        <Tree x={650} scale={0.8} fill="#1d5744" />
        <Tree x={130} scale={0.95} fill="#276b53" star />
        <Tree x={725} scale={0.52} fill="#276b53" />
      </svg>
      <LightString />
      <svg className="xmas-drift" viewBox="0 0 1440 90" preserveAspectRatio="none">
        <path fill="#c9dcd6" d="M0 48 C200 8 420 22 640 46 S1100 66 1440 14 V90 H0Z" />
        <path fill="var(--screen)" d="M0 66 C240 84 420 38 700 58 S1160 24 1440 52 V90 H0Z" />
      </svg>
    </div>
  );
}

/** Dải đêm Giáng sinh dưới header, cho các trang không có hero riêng. */
export function ChristmasBand() {
  return (
    <div className="xmas-night xmas-band">
      <ChristmasScene />
    </div>
  );
}

/** Tuyết rơi phủ toàn màn hình; trang quản trị và nhân viên là chỗ làm việc nên không có. */
export function Snowfall() {
  const { pathname } = useLocation();
  if (!CHRISTMAS || /^\/(admin|staff)(\/|$)/.test(pathname)) return null;
  return (
    <div className="xmas-snowfall" aria-hidden="true">
      <div className="xmas-snow xmas-snow--far" />
      <div className="xmas-snow xmas-snow--near" />
    </div>
  );
}

/** Lớp tuyết đọng trên mép poster. */
export function PosterSnow() {
  return (
    <svg className="xmas-poster-snow" viewBox="0 0 356 50" preserveAspectRatio="none" aria-hidden="true">
      <path
        fill="#fff"
        d="M4 26 C2 10 22 4 46 7 C80 -1 118 3 150 6 C196 0 240 1 280 6 C312 1 354 6 352 26 C351 38 338 37 332 29 C322 24 316 42 304 41 C292 40 294 26 280 26 C262 26 266 34 250 33 C232 31 232 24 212 25 C196 26 198 47 184 47 C170 47 174 27 156 26 C134 25 130 35 114 34 C98 33 98 25 82 26 C66 27 68 40 54 39 C42 38 44 28 30 29 C20 30 6 40 4 26Z"
      />
    </svg>
  );
}

export function FooterSnow() {
  return (
    <svg className="xmas-footer-snow" viewBox="0 0 1440 56" preserveAspectRatio="none" aria-hidden="true">
      <path fill="#c9dcd6" d="M0 0 H1440 V30 C1180 60 940 22 700 40 S240 58 0 34Z" />
      <path fill="var(--screen)" d="M0 0 H1440 V18 C1200 46 960 8 720 26 S220 44 0 20Z" />
    </svg>
  );
}

export function SantaHat() {
  return (
    <svg className="xmas-hat" viewBox="0 0 40 32" aria-hidden="true">
      <path fill="#c62828" d="M6 24 C8 10 18 2 27 4 C33 5 36 10 37 17 C33 13 30 13 29 14 C30 18 31 21 31 24Z" />
      <rect x="2" y="21" width="32" height="8" rx="4" fill="#fff" stroke="#d6ccbe" />
      <circle cx="36.500" cy="18" r="3.500" fill="#fff" stroke="#d6ccbe" />
    </svg>
  );
}
