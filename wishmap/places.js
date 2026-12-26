// 場所データの保存と、Googleマップのリンクの読み取り・組み立て。
// 画面には触らないので、Node.js からもテストできる(places.test.js)。

const CATEGORIES = {
  food: { label: 'ごはん', icon: '🍜' },
  cafe: { label: 'カフェ', icon: '☕' },
  sight: { label: '観光', icon: '⛩️' },
  nature: { label: '自然', icon: '🏔️' },
  stay: { label: '宿・温泉', icon: '♨️' },
  shop: { label: '買い物', icon: '🛍️' },
  other: { label: 'その他', icon: '📍' },
};

const STORAGE_KEY = 'wishmap.places';
const DELETED_KEY = 'wishmap.deleted'; // 削除した場所の id → 削除した時刻

function isMapsUrl(value) {
  let url;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  const host = url.hostname;
  if (host === 'maps.app.goo.gl' || host === 'share.google') return true;
  if (host === 'goo.gl') return url.pathname.startsWith('/maps');
  if (/^maps\.google\.(com|co\.[a-z]{2}|[a-z]{2})$/.test(host)) return true;
  return /^(www\.)?google\.(com|co\.[a-z]{2}|[a-z]{2})$/.test(host) && url.pathname.startsWith('/maps');
}

function toCoords(lat, lng) {
  if (lat == null || lng == null || lat === '' || lng === '') return {};
  lat = Number(lat);
  lng = Number(lng);
  const ok = Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  return ok ? { lat, lng } : {};
}

function decode(text) {
  try { return decodeURIComponent(text.replace(/\+/g, ' ')); } catch { return text; }
}

// 入力された文字(名前・リンク・共有された「名前+リンク」)から場所の情報を取り出す。
function parseInput(text) {
  const found = text.match(/https?:\/\/[^\s]+/);
  const url = found && isMapsUrl(found[0]) ? found[0] : '';
  const words = url ? text.replace(url, '\n') : text;
  const lines = words.split('\n').map((line) => line.trim()).filter(Boolean);
  const result = { name: lines[0] || '', address: lines[1] || '', url };
  if (!url) return result;

  const parsed = new URL(url);
  const latLng = /^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/;
  const query = parsed.searchParams.get('query') || parsed.searchParams.get('q') || '';
  const inPath = parsed.pathname.match(/\/maps\/(?:place|search)\/([^/@]+)/);
  const label = inPath ? decode(inPath[1]) : query;
  if (!result.name && !latLng.test(label)) result.name = label.trim();

  // !3d…!4d… は場所そのもの、@… は画面の中心。正確な方を優先する。
  const point = url.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/)
    || label.match(latLng)
    || url.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (point) Object.assign(result, toCoords(point[1], point[2]));
  return result;
}

function hasCoords(place) {
  return typeof place.lat === 'number' && typeof place.lng === 'number';
}

// 2地点の直線距離(メートル)。地球を球とみなす haversine の式。
function distance(a, b) {
  const rad = (degree) => (degree * Math.PI) / 180;
  const h = Math.sin(rad(b.lat - a.lat) / 2) ** 2
    + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function formatDistance(meters) {
  if (meters < 995) return `${Math.round(meters / 10) * 10}m`;
  const km = meters / 1000;
  return `${km < 9.95 ? km.toFixed(1) : Math.round(km).toLocaleString('ja-JP')}km`;
}

// 近い順。位置が分からない場所は最後に、元の順番のまま並べる。
function sortByDistance(places, from) {
  const far = (place) => (hasCoords(place) ? distance(from, place) : Infinity);
  return [...places].sort((a, b) => {
    const [x, y] = [far(a), far(b)];
    return x === y ? 0 : x - y;
  });
}

function searchText(place) {
  return [place.name, place.address].filter(Boolean).join(' ');
}

function mapsLink(place) {
  if (place.url) return place.url;
  const params = new URLSearchParams({ api: '1', query: searchText(place) });
  if (place.placeId) params.set('query_place_id', place.placeId);
  return `https://www.google.com/maps/search/?${params}`;
}

function directionsLink(place) {
  const destination = hasCoords(place) ? `${place.lat},${place.lng}` : searchText(place);
  const params = new URLSearchParams({ api: '1', destination });
  if (place.placeId) params.set('destination_place_id', place.placeId);
  return `https://www.google.com/maps/dir/?${params}`;
}

function embedLink(place) {
  const q = !place ? '日本' : hasCoords(place) ? `${place.lat},${place.lng}` : searchText(place);
  const params = new URLSearchParams({ q, z: place ? '15' : '5', hl: 'ja', output: 'embed' });
  return `https://www.google.com/maps?${params}`;
}

function isId(value) {
  return typeof value === 'string' && /^[A-Za-z0-9][\w-]{0,63}$/.test(value);
}

// 読み込んだファイルの中身は信用せず、知っている項目だけを正しい型で受け取る。
function cleanPlace(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const text = (value) => (typeof value === 'string' ? value.trim() : '');
  const name = text(raw.name);
  if (!name) return null;
  return {
    // 同期先(Firestore)の文書名にもなるので、使える文字だけにする
    id: isId(raw.id) ? raw.id : crypto.randomUUID(),
    name,
    address: text(raw.address),
    category: Object.hasOwn(CATEGORIES, raw.category) ? raw.category : 'other',
    memo: text(raw.memo),
    visited: raw.visited === true,
    url: isMapsUrl(raw.url) ? raw.url : '',
    placeId: text(raw.placeId),
    ...toCoords(raw.lat, raw.lng),
    locatedAt: Number(raw.locatedAt) || 0,
    createdAt: Number(raw.createdAt) || Date.now(),
    updatedAt: Number(raw.updatedAt) || 0,
  };
}

function loadPlaces() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return data.map(cleanPlace).filter(Boolean);
  } catch {
    // 壊れたデータを上書きで失わないよう、別名で残しておく。
    localStorage.setItem(`${STORAGE_KEY}.broken`, localStorage.getItem(STORAGE_KEY));
    return [];
  }
}

function loadDeleted() {
  try {
    const data = JSON.parse(localStorage.getItem(DELETED_KEY) || '{}');
    return Object.fromEntries(Object.entries(data).filter(([id, time]) => isId(id) && time > 0));
  } catch {
    return {};
  }
}

function savePlaces(places, deleted) {
  localStorage.setItem(DELETED_KEY, JSON.stringify(deleted));
  localStorage.setItem(STORAGE_KEY, JSON.stringify(places));
}

// 変更前と比べて、変わった場所に更新時刻をつけ、消えた場所を削除の記録に加える。
function stampChanges(before, after, deleted, now) {
  const old = new Map(before.map((place) => [place.id, place]));
  const nextDeleted = { ...deleted };
  const places = after.map((place) => {
    const previous = old.get(place.id);
    if (previous === place) return place;
    // 端末の時計が遅れていても、必ず前の変更より新しくする
    const updatedAt = Math.max(now, (previous?.updatedAt || 0) + 1, (deleted[place.id] || 0) + 1);
    return { ...place, updatedAt };
  });
  for (const { id } of places) {
    delete nextDeleted[id];
    old.delete(id);
  }
  for (const [id, place] of old) nextDeleted[id] = Math.max(now, place.updatedAt + 1);
  return { places, deleted: nextDeleted };
}

// クラウドの記録。場所そのものか、削除の記録 { id, deleted: true, updatedAt }。
function cleanRecord(raw) {
  if (raw.deleted !== true) return isId(raw.id) ? cleanPlace(raw) : null;
  return isId(raw.id) ? { id: raw.id, deleted: true, updatedAt: Number(raw.updatedAt) || 0 } : null;
}

// 端末とクラウドを突き合わせる。同じ id は新しい方を残し、端末の方が新しければ upload に入れる。
function mergeRecords(places, deleted, remote) {
  const local = new Map(places.map((place) => [place.id, place]));
  for (const [id, updatedAt] of Object.entries(deleted)) {
    if (!(local.get(id)?.updatedAt > updatedAt)) local.set(id, { id, deleted: true, updatedAt });
  }
  const upload = [...local.values()].filter((record) => {
    const other = remote.get(record.id);
    return other ? record.updatedAt > other.updatedAt : !record.deleted;
  });
  for (const [id, record] of remote) {
    if (!(local.get(id)?.updatedAt > record.updatedAt)) local.set(id, record);
  }
  const records = [...local.values()];
  return {
    places: records.filter((record) => !record.deleted),
    deleted: Object.fromEntries(records.filter((record) => record.deleted).map(({ id, updatedAt }) => [id, updatedAt])),
    upload,
  };
}

// 同じidは読み込んだ側で置き換え、それ以外は追加する。
function mergePlaces(current, incoming) {
  const merged = new Map(current.map((place) => [place.id, place]));
  for (const place of incoming) merged.set(place.id, place);
  return [...merged.values()];
}

if (typeof module !== 'undefined') {
  module.exports = {
    isMapsUrl, parseInput, mapsLink, directionsLink, embedLink, cleanPlace, mergePlaces, distance, formatDistance, sortByDistance,
    stampChanges, cleanRecord, mergeRecords,
  };
}
