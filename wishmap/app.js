// 画面の動き。データは places.js、地図は map.js が担当する。

const KEY_STORAGE = 'wishmap.googleMapsKey';
const $ = (id) => document.getElementById(id);

let places = loadPlaces();
let deleted = loadDeleted();
let status = 'want';
let selectedId = null;
let here = null; // 現在地。近い順のときだけ使い、保存はしない
let draft = null; // 追加・編集中の場所

// ---- 一覧 ----

function visiblePlaces() {
  const category = $('filter-category').value;
  const text = $('filter-text').value.trim().toLowerCase();
  const shown = places
    .filter((place) => place.visited === (status === 'visited'))
    .filter((place) => !category || place.category === category)
    .filter((place) => !text || `${place.name} ${place.address} ${place.memo}`.toLowerCase().includes(text))
    .sort((a, b) => b.createdAt - a.createdAt);
  return here ? sortByDistance(shown, here) : shown;
}

function make(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text) element.textContent = text;
  return element;
}

function makeLink(text, href) {
  const link = make('a', '', text);
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}

function makeItem(place) {
  const item = make('li', 'place');
  item.dataset.id = place.id;
  item.classList.toggle('selected', place.id === selectedId);

  const main = make('button', 'place-main');
  main.type = 'button';
  main.setAttribute('aria-pressed', String(place.id === selectedId));
  const icon = make('span', 'icon', CATEGORIES[place.category].icon);
  icon.setAttribute('aria-hidden', 'true');
  const body = make('span', 'place-body');
  body.append(make('strong', '', place.name));
  if (here) {
    const label = hasCoords(place) ? `直線で${formatDistance(distance(here, place))}` : '位置不明';
    body.append(make('span', 'distance', label));
  }
  if (place.address) body.append(make('span', 'address', place.address));
  if (place.memo) body.append(make('span', 'memo', place.memo));
  main.append(icon, body);
  main.onclick = () => select(place.id);

  const actions = make('div', 'place-actions');
  const toggle = make('button', '', place.visited ? '行きたいに戻す' : '行った!');
  toggle.type = 'button';
  toggle.onclick = () => setVisited(place.id, !place.visited);
  const edit = make('button', '', '編集');
  edit.type = 'button';
  edit.onclick = () => openPlace(place);
  actions.append(
    makeLink('Googleマップ', mapsLink(place)),
    makeLink('経路', directionsLink(place)),
    toggle,
    edit,
  );
  item.append(main, actions);
  return item;
}

function render() {
  const shown = visiblePlaces();
  const visited = places.filter((place) => place.visited).length;
  $('count-want').textContent = places.length - visited;
  $('count-visited').textContent = visited;
  for (const tab of document.querySelectorAll('[data-status]')) {
    tab.setAttribute('aria-pressed', String(tab.dataset.status === status));
  }
  $('list').replaceChildren(...shown.map(makeItem));
  $('empty').hidden = shown.length > 0;
  if ($('filter-text').value || $('filter-category').value) {
    $('empty').textContent = '条件に合う場所はありません。';
  } else if (status === 'visited') {
    $('empty').textContent = '行った場所はまだありません。「行った!」を押すとここに移ります。';
  } else {
    $('empty').textContent = '上の欄に場所の名前か、Googleマップで共有したリンクを入れて「追加」を押してください。';
  }
  PlaceMap.draw(shown, selectedId, select);
}

function commit(next) {
  const stamped = stampChanges(places, next, deleted, Date.now());
  if (!store(stamped.places, stamped.deleted)) return false;
  Sync.reconcile();
  return true;
}

function store(nextPlaces, nextDeleted) {
  try {
    savePlaces(nextPlaces, nextDeleted);
  } catch {
    toast('保存できませんでした。ブラウザの空き容量や設定を確認してください。');
    return false;
  }
  places = nextPlaces;
  deleted = nextDeleted;
  render();
  return true;
}

function update(id, changes) {
  return commit(places.map((place) => (place.id === id ? { ...place, ...changes } : place)));
}

async function select(id) {
  selectedId = id;
  render();
  document.querySelector('.place.selected')?.scrollIntoView({ block: 'nearest' });
  const place = places.find((item) => item.id === id);
  PlaceMap.focus(place);
  if (!PlaceMap.ready || !PlaceMap.needsLocation(place)) return;
  try {
    const found = await PlaceMap.locate(place);
    const current = places.find((item) => item.id === id);
    if (!current) return;
    if (!found) return toast('地図で見つかりませんでした。住所を足すと見つかりやすくなります。');
    update(id, { ...found, address: current.address || found.address });
    if (selectedId === id) PlaceMap.focus(places.find((item) => item.id === id));
  } catch {
    toast('位置を調べられませんでした。Places API (New) が有効か確認してください。');
  }
}

function setVisited(id, visited) {
  const place = places.find((item) => item.id === id);
  if (!update(id, { visited })) return;
  toast(visited ? `「${place.name}」を行った場所に移しました` : `「${place.name}」を行きたい場所に戻しました`,
    () => update(id, { visited: !visited }));
}

// ---- 近い順 ----

const triedToLocate = new Set();

function getPosition() {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('unsupported'));
    navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 15000, maximumAge: 60000 });
  });
}

async function sortNear() {
  toast('現在地を調べています…');
  try {
    const { coords } = await getPosition();
    if ($('sort').value !== 'near') return; // 待っている間に並び順が戻された
    here = { lat: coords.latitude, lng: coords.longitude };
  } catch (error) {
    if ($('sort').value !== 'near') return;
    $('sort').value = 'new';
    toast(error.code === 1
      ? '現在地の利用が許可されていません。ブラウザの設定で、このサイトの位置情報を許可してください。'
      : '現在地を取得できませんでした。少し待ってからもう一度お試しください。');
    return;
  }
  render();
  $('list').parentElement.scrollTop = 0;
  await locateMissing();
  const unknown = visiblePlaces().filter((place) => !hasCoords(place)).length;
  if (here) toast(unknown ? `近い順に並べました。位置が分からない${unknown}件は最後にあります。` : '近い順に並べました');
}

// 位置が分からない場所をGoogleで調べる(APIキーがあるとき)。同じ場所は一度だけ。
async function locateMissing() {
  if (!PlaceMap.ready) return;
  for (const place of places.filter((item) => !hasCoords(item))) {
    const query = searchText(place);
    if (!here || triedToLocate.has(query)) continue;
    triedToLocate.add(query);
    try {
      const found = await PlaceMap.locate(place);
      const current = places.find((item) => item.id === place.id);
      if (found && current && searchText(current) === query) {
        update(place.id, { ...found, address: current.address || found.address });
      }
    } catch {
      return; // 通信やキーの問題なら、残りも失敗するのでやめる
    }
  }
}

$('sort').onchange = () => {
  if ($('sort').value === 'near') return sortNear();
  here = null;
  render();
};

// ---- 追加・編集 ----

function openPlace(place) {
  const form = $('place-form');
  draft = place;
  const editing = Boolean(place.id);
  $('place-title').textContent = editing ? '場所を編集' : '場所を追加';
  $('delete-place').hidden = !editing;
  form.elements.name.value = place.name || '';
  form.elements.address.value = place.address || '';
  form.elements.category.value = place.category || $('filter-category').value || 'other';
  form.elements.memo.value = place.memo || '';
  $('place-dialog').showModal();
  if (editing || place.name) form.elements.memo.focus();
}

function openFromText(text) {
  const parsed = parseInput(text);
  openPlace(parsed);
  if (parsed.url && !parsed.name) toast('このリンクからは名前を読み取れません。名前を入力してください。');
}

$('place-form').onsubmit = (event) => {
  event.preventDefault();
  const fields = Object.fromEntries(new FormData(event.target));
  const next = { ...draft, ...fields };
  // リンクも placeId もない場所は、名前や住所を直したら位置を調べ直す。
  if (draft.id && !draft.url && !draft.placeId && searchText(next) !== searchText(draft)) {
    delete next.lat;
    delete next.lng;
  }
  const place = cleanPlace(next);
  if (!place) return toast('名前を入力してください。');
  if (!commit(mergePlaces(places, [place]))) return;
  $('place-dialog').close();
  if (!draft.id) {
    status = 'want';
    $('filter-category').value = '';
    $('filter-text').value = '';
    $('add-input').value = '';
    closeSuggestions();
  }
  select(place.id);
};

$('delete-place').onclick = () => {
  const removed = places.find((place) => place.id === draft.id);
  if (!removed) return $('place-dialog').close(); // ほかの端末で先に削除された
  if (!commit(places.filter((place) => place.id !== removed.id))) return;
  $('place-dialog').close();
  toast(`「${removed.name}」を削除しました`, () => commit(mergePlaces(places, [removed])));
};

// ---- 場所の検索候補(APIキーがあるとき) ----

let searchTimer = 0;
let searchCount = 0;
let predictions = [];
let activeOption = -1;

function closeSuggestions() {
  clearTimeout(searchTimer);
  searchCount += 1; // 返ってくる途中の結果を無効にする
  predictions = [];
  activeOption = -1;
  $('suggestions').hidden = true;
  $('add-input').setAttribute('aria-expanded', 'false');
  $('add-input').removeAttribute('aria-activedescendant');
}

function showSuggestions(found) {
  predictions = found;
  activeOption = -1;
  $('suggestions').replaceChildren(...found.map((prediction, index) => {
    const option = make('li');
    option.id = `option-${index}`;
    option.setAttribute('role', 'option');
    option.append(
      make('strong', '', prediction.mainText?.text || prediction.text.text),
      make('span', 'address', prediction.secondaryText?.text),
    );
    option.onpointerdown = (event) => event.preventDefault(); // 入力欄のフォーカスを保つ
    option.onclick = () => addFromGoogle(prediction.toPlace());
    return option;
  }));
  $('suggestions').hidden = !found.length;
  $('add-input').setAttribute('aria-expanded', String(found.length > 0));
}

async function addFromGoogle(googlePlace) {
  closeSuggestions();
  try {
    const details = await PlaceMap.details(googlePlace);
    const saved = places.find((place) => place.placeId === details.placeId);
    if (!saved) return openPlace(details);
    toast(`「${saved.name}」はもう保存されています`);
    status = saved.visited ? 'visited' : 'want';
    $('add-input').value = '';
    select(saved.id);
  } catch {
    toast('場所の情報を取得できませんでした。Places API (New) が有効か確認してください。');
  }
}

$('add-input').oninput = () => {
  closeSuggestions();
  const text = $('add-input').value.trim();
  if (!PlaceMap.ready || !text || /https?:\/\//.test(text)) return;
  const count = searchCount;
  searchTimer = setTimeout(async () => {
    try {
      const found = await PlaceMap.suggest(text);
      if (count === searchCount) showSuggestions(found);
    } catch {
      if (count === searchCount) toast('場所を検索できませんでした。Places API (New) が有効か確認してください。');
    }
  }, 300);
};

$('add-input').onkeydown = (event) => {
  if (event.key === 'Escape') return closeSuggestions();
  if (!predictions.length || event.isComposing) return;
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  event.preventDefault();
  const step = event.key === 'ArrowDown' ? 1 : -1;
  activeOption = activeOption < 0 && step < 0
    ? predictions.length - 1
    : (activeOption + step + predictions.length) % predictions.length;
  [...$('suggestions').children].forEach((option, index) => {
    option.setAttribute('aria-selected', String(index === activeOption));
  });
  $('add-input').setAttribute('aria-activedescendant', `option-${activeOption}`);
};

$('add-input').onblur = closeSuggestions;

$('add-form').onsubmit = (event) => {
  event.preventDefault();
  if (activeOption >= 0) return addFromGoogle(predictions[activeOption].toPlace());
  const text = $('add-input').value.trim();
  if (!text) return $('add-input').focus();
  closeSuggestions();
  openFromText(text);
};

// ---- 設定・バックアップ ----

$('open-settings').onclick = () => {
  $('settings-form').elements.key.value = localStorage.getItem(KEY_STORAGE) || '';
  $('settings-dialog').showModal();
};

$('settings-form').onsubmit = (event) => {
  event.preventDefault();
  const key = event.target.elements.key.value.trim();
  if (key) localStorage.setItem(KEY_STORAGE, key);
  else localStorage.removeItem(KEY_STORAGE);
  location.reload(); // Googleマップは1ページで1回しか読み込めない
};

$('export').onclick = () => {
  const blob = new Blob([JSON.stringify(places, null, 2)], { type: 'application/json' });
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = `wishmap-${new Date().toLocaleDateString('sv-SE')}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};

$('import').onclick = () => $('import-file').click();
$('import-file').onchange = async (event) => {
  const [file] = event.target.files;
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const incoming = data.map(cleanPlace).filter(Boolean);
    const ids = new Set(incoming.map((place) => place.id));
    const replaced = places.filter((place) => ids.has(place.id));
    if (!commit(mergePlaces(places, incoming))) return;
    $('settings-dialog').close();
    PlaceMap.showAll(visiblePlaces());
    toast(`${incoming.length}件を読み込みました`, () => {
      commit([...places.filter((place) => !ids.has(place.id)), ...replaced]);
    });
  } catch {
    $('settings-dialog').close();
    toast('このファイルは読み込めませんでした。書き出したJSONファイルを選んでください。');
  } finally {
    event.target.value = '';
  }
};

// ---- 同期 ----

function showSyncStatus(message, user) {
  $('sync-status').textContent = user ? `${message}(${user.email})` : message;
  $('sign-in').hidden = Boolean(user) || !Sync.sdk;
  $('sign-out').hidden = !user;
}

$('sign-in').onclick = async () => {
  try {
    await Sync.signIn();
  } catch (error) {
    const messages = {
      'auth/popup-closed-by-user': '',
      'auth/cancelled-popup-request': '',
      'auth/popup-blocked': 'ログイン画面がブロックされました。ブラウザの設定でポップアップを許可してください。',
      'auth/unauthorized-domain': 'このURLはFirebaseの「承認済みドメイン」に登録されていません。',
      'auth/operation-not-allowed': 'FirebaseでGoogleログインが有効になっていません。',
    };
    const message = messages[error.code] ?? 'ログインできませんでした。通信を確認してもう一度お試しください。';
    if (message) toast(message);
  }
};
$('sign-out').onclick = () => Sync.signOut();

// ---- 共通 ----

let toastTimer = 0;
function toast(message, undo) {
  const box = $('toast');
  const button = box.querySelector('button');
  box.querySelector('span').textContent = message;
  button.hidden = !undo;
  button.onclick = () => { box.hidden = true; undo(); };
  // モーダルは最前面に出るので、開いているダイアログの中に移して見えるようにする。
  (document.querySelector('dialog[open]') || document.body).append(box);
  box.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { box.hidden = true; }, 6000);
}

for (const button of document.querySelectorAll('[data-close]')) {
  button.onclick = () => button.closest('dialog').close();
}
for (const dialog of document.querySelectorAll('dialog')) {
  dialog.addEventListener('close', () => document.body.append($('toast')));
}
for (const tab of document.querySelectorAll('[data-status]')) {
  tab.onclick = () => { status = tab.dataset.status; render(); };
}
$('filter-category').onchange = render;
$('filter-text').oninput = render;

// 別のタブで変更されたら、古い内容で上書きしないように読み直す。
window.addEventListener('storage', (event) => {
  if (event.key !== STORAGE_KEY) return;
  places = loadPlaces();
  deleted = loadDeleted();
  render();
  Sync.reconcile();
});

function start() {
  $('filter-category').add(new Option('すべてのカテゴリ', ''));
  for (const [value, { label, icon }] of Object.entries(CATEGORIES)) {
    $('filter-category').add(new Option(`${icon} ${label}`, value));
    $('place-form').elements.category.add(new Option(`${icon} ${label}`, value));
  }
  render();

  const key = localStorage.getItem(KEY_STORAGE);
  if (key) {
    PlaceMap.start(key, {
      onPlace: addFromGoogle,
      onError: (message) => {
        $('map-notice').textContent = message;
        $('map-notice').hidden = false;
        PlaceMap.focus(places.find((place) => place.id === selectedId));
      },
    }).then(() => {
      render();
      PlaceMap.showAll(visiblePlaces());
    });
  } else {
    PlaceMap.focus(null);
  }

  if (FIREBASE_CONFIG) {
    $('sync').hidden = false;
    Sync.start(FIREBASE_CONFIG, {
      getLocal: () => ({ places, deleted }),
      apply: store,
      confirmMerge: () => confirm('前回とは別のアカウントです。この端末にある場所を、このアカウントにも追加しますか?'),
      onStatus: showSyncStatus,
    });
  }

  // Androidの共有メニューから開かれたとき(manifest の share_target)
  const params = new URLSearchParams(location.search);
  const shared = ['title', 'text', 'url'].map((name) => params.get(name)).filter(Boolean);
  if (shared.length) {
    history.replaceState(null, '', location.pathname);
    openFromText([...new Set(shared)].join('\n'));
  }
  navigator.storage?.persist?.();
}

start();
