// 実行: node --test wishmap/
const test = require('node:test');
const assert = require('node:assert/strict');
const { isMapsUrl, parseInput, mapsLink, directionsLink, cleanPlace, mergePlaces, distance, formatDistance, sortByDistance, stampChanges, cleanRecord, mergeRecords } = require('./places.js');

test('名前だけの入力', () => {
  assert.deepEqual(parseInput('清水寺'), { name: '清水寺', address: '', url: '' });
});

test('場所のリンクから名前と正確な位置を読む', () => {
  const url = 'https://www.google.com/maps/place/%E6%B8%85%E6%B0%B4%E5%AF%BA/@34.99,135.78,17z/data=!3m1!4b1!8m2!3d34.9946662!4d135.7846605';
  assert.deepEqual(parseInput(url), { name: '清水寺', address: '', url, lat: 34.9946662, lng: 135.7846605 });
});

test('共有された「名前+短縮リンク」', () => {
  const url = 'https://maps.app.goo.gl/AbCd123';
  assert.deepEqual(parseInput(`喫茶ソワレ\n${url}`), { name: '喫茶ソワレ', address: '', url });
  assert.equal(parseInput(url).name, '');
});

test('座標だけのリンクは座標を名前にしない', () => {
  const parsed = parseInput('https://www.google.com/maps?q=35.1,-139.2');
  assert.deepEqual([parsed.name, parsed.lat, parsed.lng], ['', 35.1, -139.2]);
});

test('Googleマップ以外のURLはリンクとして扱わない', () => {
  for (const url of ['javascript:alert(1)', 'https://google.com.evil.example/maps', 'https://www.google.com/search?q=a', undefined]) {
    assert.equal(isMapsUrl(url), false);
  }
  assert.equal(isMapsUrl('https://www.google.co.jp/maps/place/x'), true);
});

test('Googleマップと経路のリンク', () => {
  const place = { name: 'A&B', address: '東京', placeId: 'abc', lat: 0, lng: 1 };
  const link = new URL(mapsLink(place)).searchParams;
  assert.deepEqual([link.get('query'), link.get('query_place_id')], ['A&B 東京', 'abc']);
  const route = new URL(directionsLink(place)).searchParams;
  assert.deepEqual([route.get('destination'), route.get('destination_place_id')], ['0,1', 'abc']);
});

test('読み込みデータの掃除と合体', () => {
  assert.equal(cleanPlace({ name: ' ' }), null);
  assert.equal(cleanPlace(null), null);
  const place = cleanPlace({ id: '1', name: 'x', category: 'constructor', url: 'javascript:alert(1)', lat: 999, lng: 0 });
  assert.deepEqual([place.category, place.url, 'lat' in place], ['other', '', false]);
  assert.equal(mergePlaces([place], [{ ...place, name: 'y' }, { id: '2' }]).length, 2);
});

test('距離の計算と表示', () => {
  const tokyo = { lat: 35.681236, lng: 139.767125 };
  const osaka = { lat: 34.702485, lng: 135.495951 };
  assert.ok(Math.abs(distance(tokyo, osaka) - 403000) < 3000);
  assert.equal(distance(tokyo, tokyo), 0);
  assert.deepEqual([0, 123, 994, 996, 9940, 9960, 1234567].map(formatDistance), ['0m', '120m', '990m', '1.0km', '9.9km', '10km', '1,235km']);
});

test('近い順。位置不明は最後で、元の順番を保つ', () => {
  const list = [{ id: 'x' }, { id: 'far', lat: 34, lng: 135 }, { id: 'y' }, { id: 'near', lat: 35, lng: 139 }];
  const sorted = sortByDistance(list, { lat: 35, lng: 139.1 });
  assert.deepEqual(sorted.map((place) => place.id), ['near', 'far', 'x', 'y']);
  assert.equal(list[0].id, 'x');
});

test('変更・追加・削除に時刻がつく', () => {
  const [a, b] = [{ id: 'a', updatedAt: 5 }, { id: 'b', updatedAt: 500 }];
  const edited = stampChanges([a, b], [a, { ...b, name: 'x' }, { id: 'c' }], { c: 900 }, 100);
  assert.deepEqual(edited.places.map((place) => place.updatedAt), [5, 501, 901]);
  assert.deepEqual(edited.deleted, {});
  assert.deepEqual(stampChanges([a, b], [a], {}, 100), { places: [a], deleted: { b: 501 } });
});

test('突き合わせ: 新しい方が残り、端末が新しいものだけ送る', () => {
  const remote = new Map([
    ['old', { id: 'old', updatedAt: 1 }], ['new', { id: 'new', updatedAt: 9, name: 'cloud' }],
    ['gone', { id: 'gone', deleted: true, updatedAt: 9 }], ['added', { id: 'added', updatedAt: 1 }],
    ['mine', { id: 'mine', updatedAt: 1 }],
  ]);
  const local = ['old', 'new', 'gone', 'only'].map((id) => ({ id, updatedAt: 5 }));
  const { places, deleted, upload } = mergeRecords(local, { mine: 5, never: 5 }, remote);
  assert.deepEqual(places.map((place) => place.id).sort(), ['added', 'new', 'old', 'only']);
  assert.equal(places.find((place) => place.id === 'new').name, 'cloud');
  assert.deepEqual(deleted, { mine: 5, never: 5, gone: 9 });
  assert.deepEqual(upload.map((record) => record.id).sort(), ['mine', 'old', 'only']);
});

test('クラウドの記録の掃除', () => {
  assert.deepEqual(cleanRecord({ id: 'a', deleted: true, updatedAt: 3, x: 1 }), { id: 'a', deleted: true, updatedAt: 3 });
  assert.equal(cleanRecord({ id: 'a/b', name: 'x' }), null);
  assert.equal(cleanRecord({ id: 'a' }), null);
});

test('idがない・使えない場所には新しいidをつける', () => {
  for (const id of [undefined, null, '', 'a/b', '__x__', 5]) {
    assert.match(cleanPlace({ id, name: 'x' }).id, /^[0-9a-f-]{36}$/);
  }
  assert.equal(cleanPlace({ id: 'k1', name: 'x' }).id, 'k1');
});
