// Googleマップの表示。
// APIキーあり: ピンつきの地図と場所検索(Maps JavaScript API + Places API (New))
// APIキーなし: 選んだ場所をひとつだけ埋め込み表示

const PLACE_FIELDS = ['displayName', 'formattedAddress', 'location'];
// Googleの規約で、緯度・経度を保存しておけるのは30日まで。過ぎたら取り直す。
const LOCATION_MAX_AGE = 30 * 24 * 60 * 60 * 1000;

const PlaceMap = {
  ready: false,
  map: null,
  libs: {},
  markers: new Map(),
  token: null,

  // 成功したら ready になる。キーの誤りは後から分かることもあるので onError で伝える。
  async start(key, { onPlace, onError }) {
    const fail = (message) => {
      this.ready = false;
      document.getElementById('map').hidden = true;
      document.getElementById('embed').hidden = false;
      onError(message);
    };
    window.gm_authFailure = () => fail('APIキーが使えませんでした。キーと、サイトの制限の設定を確認してください。');
    try {
      await new Promise((resolve, reject) => {
        window.onGoogleMapsReady = resolve;
        const params = new URLSearchParams({
          key, v: 'weekly', loading: 'async', language: 'ja', region: 'JP', callback: 'onGoogleMapsReady',
        });
        const script = document.createElement('script');
        script.src = `https://maps.googleapis.com/maps/api/js?${params}`;
        script.onerror = reject;
        document.head.append(script);
      });
      const [maps, marker, places, core] = await Promise.all(
        ['maps', 'marker', 'places', 'core'].map((name) => google.maps.importLibrary(name)),
      );
      this.libs = { ...core, ...maps, ...marker, ...places };
    } catch {
      fail('Googleマップを読み込めませんでした。通信状態を確認してください。');
      return;
    }

    const element = document.getElementById('map');
    element.hidden = false;
    document.getElementById('embed').hidden = true;
    this.map = new this.libs.Map(element, {
      center: { lat: 36.5, lng: 137.5 },
      zoom: 5,
      mapId: 'DEMO_MAP_ID',
      colorScheme: 'FOLLOW_SYSTEM',
      streetViewControl: false,
      mapTypeControl: false,
      gestureHandling: 'greedy',
    });
    // 地図上のお店や駅をタップしたら、そのまま追加できるようにする。
    this.map.addListener('click', (event) => {
      if (!event.placeId) return;
      event.stop();
      onPlace(new this.libs.Place({ id: event.placeId }));
    });
    this.ready = true;
  },

  async suggest(input) {
    this.token ||= new this.libs.AutocompleteSessionToken();
    const { suggestions } = await this.libs.AutocompleteSuggestion.fetchAutocompleteSuggestions({
      input, sessionToken: this.token, language: 'ja', region: 'jp',
    });
    return suggestions.map((item) => item.placePrediction).filter(Boolean);
  },

  async details(place) {
    this.token = null; // 詳細を取ったら検索の1セッションは終わり
    await place.fetchFields({ fields: PLACE_FIELDS });
    return { name: place.displayName || '', ...this.location(place) };
  },

  location(place) {
    return {
      placeId: place.id,
      address: place.formattedAddress || '',
      lat: place.location.lat(),
      lng: place.location.lng(),
      locatedAt: Date.now(),
    };
  },

  needsLocation(place) {
    return !hasCoords(place) || (place.placeId && Date.now() - place.locatedAt > LOCATION_MAX_AGE);
  },

  // 位置が分からない(または古い)場所の位置を調べる。見つからなければ null。
  async locate(saved) {
    if (saved.placeId) {
      const place = new this.libs.Place({ id: saved.placeId });
      await place.fetchFields({ fields: PLACE_FIELDS });
      return this.location(place);
    }
    const { places } = await this.libs.Place.searchByText({
      textQuery: searchText(saved), fields: PLACE_FIELDS, maxResultCount: 1, language: 'ja', region: 'jp',
    });
    return places.length ? this.location(places[0]) : null;
  },

  draw(places, selectedId, onSelect) {
    if (!this.ready) return;
    for (const marker of this.markers.values()) marker.map = null;
    this.markers.clear();
    for (const place of places.filter(hasCoords)) {
      const pin = document.createElement('div');
      pin.className = 'pin';
      pin.classList.toggle('visited', place.visited);
      pin.classList.toggle('selected', place.id === selectedId);
      pin.textContent = CATEGORIES[place.category].icon;
      const marker = new this.libs.AdvancedMarkerElement({
        map: this.map,
        position: { lat: place.lat, lng: place.lng },
        title: place.name,
        gmpClickable: true,
        zIndex: place.id === selectedId ? 1 : 0,
      });
      marker.append(pin);
      marker.addEventListener('gmp-click', () => onSelect(place.id));
      this.markers.set(place.id, marker);
    }
  },

  showAll(places) {
    const points = places.filter(hasCoords);
    if (!this.ready || !points.length) return;
    if (points.length === 1) return this.focus(points[0]);
    const bounds = new this.libs.LatLngBounds();
    for (const { lat, lng } of points) bounds.extend({ lat, lng });
    this.map.fitBounds(bounds, 48);
  },

  focus(place) {
    if (!this.ready) {
      document.getElementById('embed').src = embedLink(place);
    } else if (place && hasCoords(place)) {
      this.map.panTo({ lat: place.lat, lng: place.lng });
      if (this.map.getZoom() < 14) this.map.setZoom(14);
    }
  },
};
