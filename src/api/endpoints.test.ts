import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cinemaApi, staffApi } from './endpoints';

const fetchMock = vi.fn();

beforeEach(() => {
  fetchMock.mockReset().mockImplementation(async () => new Response('{"data":{}}', { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

it('gửi id trong body khi sửa rạp, thêm phòng và đổi tên phòng', async () => {
  await cinemaApi.adminUpdate(3, { name: 'Rạp', address: 'HCM', hotline: null, imageUrl: null });
  await cinemaApi.createRoom(3, 'Phòng 1');
  await cinemaApi.updateRoom(9, 'Phòng 2');
  expect(fetchMock.mock.calls.map(([, init]) => JSON.parse(init.body))).toEqual([
    { name: 'Rạp', address: 'HCM', hotline: null, imageUrl: null, cinemaId: 3 },
    { cinemaId: 3, roomName: 'Phòng 1' },
    { roomId: 9, roomName: 'Phòng 2' },
  ]);
});

it('lấy danh sách yêu cầu hoàn tiền cho quầy', async () => {
  await staffApi.listRefunds();
  expect(fetchMock.mock.calls.map(([url, init]) => [init.method, url])).toEqual([['GET', '/api/v1/staff/refunds']]);
});
