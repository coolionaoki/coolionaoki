// スマホとPCの同期(Firebase Authentication + Cloud Firestore)。
// 端末内の保存が基本で、ログインしている間だけクラウドと突き合わせる。
// 場所ごとに updatedAt が新しい方を採用し、削除も「削除した」という記録として同期する。

const FIREBASE_SDK = 'https://www.gstatic.com/firebasejs/13.5.1';
const SYNC_USER_STORAGE = 'wishmap.syncUser';

const Sync = {
  sdk: null,
  user: null,
  remote: null, // クラウドの内容(id → 記録)。まだ受け取っていなければ null
  sent: new Map(), // 送信済みの id → updatedAt。同じ変更を何度も送らないため
  stopListening: null,

  // getLocal: 今の { places, deleted } を返す / apply: 突き合わせた結果を反映する
  // confirmMerge: 別アカウントのとき混ぜてよいか聞く / onStatus: 状態の文を表示する
  async start(config, handlers) {
    this.handlers = handlers;
    try {
      const [app, auth, store] = await Promise.all(
        ['app', 'auth', 'firestore'].map((name) => import(`${FIREBASE_SDK}/firebase-${name}.js`)),
      );
      this.sdk = { ...auth, ...store };
      const project = app.initializeApp(config);
      this.auth = auth.getAuth(project);
      this.db = store.getFirestore(project);
    } catch {
      handlers.onStatus('同期の準備ができませんでした。通信を確認して、ページを開き直してください。', null);
      return;
    }
    this.sdk.onAuthStateChanged(this.auth, (user) => this.setUser(user));
  },

  // ポップアップがブロックされないよう、ボタンを押した処理の中で直接呼ぶ。
  signIn() {
    return this.sdk.signInWithPopup(this.auth, new this.sdk.GoogleAuthProvider());
  },

  signOut() {
    return this.sdk.signOut(this.auth);
  },

  setUser(user) {
    this.stopListening?.();
    this.stopListening = null;
    this.remote = null;
    this.sent.clear();
    this.user = null;
    if (!user) return this.handlers.onStatus('ログインしていません。', null);

    const last = localStorage.getItem(SYNC_USER_STORAGE);
    if (last && last !== user.uid && this.handlers.getLocal().places.length && !this.handlers.confirmMerge()) {
      return this.signOut();
    }
    localStorage.setItem(SYNC_USER_STORAGE, user.uid);
    this.user = user;
    this.handlers.onStatus('同期しています…', user);
    this.stopListening = this.sdk.onSnapshot(
      this.sdk.collection(this.db, 'users', user.uid, 'places'),
      { includeMetadataChanges: true },
      (snapshot) => this.receive(snapshot),
      () => this.handlers.onStatus('同期できませんでした。Firestoreのルールを確認してください。', user),
    );
  },

  receive(snapshot) {
    const { fromCache, hasPendingWrites } = snapshot.metadata;
    // サーバーの内容を一度も見ていないうちは、空に見えても「空」とは限らない。
    if (!this.remote && fromCache) {
      return this.handlers.onStatus('オフラインです。つながったら同期します。', this.user);
    }
    this.remote = new Map();
    for (const item of snapshot.docs) {
      const record = cleanRecord({ ...item.data(), id: item.id });
      if (record) this.remote.set(record.id, record);
    }
    this.reconcile();
    if (fromCache) this.handlers.onStatus('オフラインです。つながったら同期します。', this.user);
    else if (hasPendingWrites) this.handlers.onStatus('同期しています…', this.user);
    else if (!this.unsent().length) this.handlers.onStatus('同期済みです。', this.user);
  },

  unsent() {
    const { places, deleted } = this.handlers.getLocal();
    return mergeRecords(places, deleted, this.remote).upload;
  },

  // 端末とクラウドを突き合わせる。端末で変更したときにも呼ばれる。
  reconcile() {
    if (!this.user || !this.remote) return;
    const local = this.handlers.getLocal();
    const merged = mergeRecords(local.places, local.deleted, this.remote);
    if (JSON.stringify([merged.places, merged.deleted]) !== JSON.stringify([local.places, local.deleted])) {
      this.handlers.apply(merged.places, merged.deleted);
    }
    for (const record of merged.upload) this.send(record);
  },

  async send(record) {
    if (this.sent.get(record.id) === record.updatedAt) return;
    this.sent.set(record.id, record.updatedAt);
    const { user } = this;
    try {
      await this.sdk.setDoc(this.sdk.doc(this.db, 'users', user.uid, 'places', record.id), record);
    } catch {
      // ほかの端末の変更の方が新しくて断られただけなら、次の受信で直る。
      setTimeout(() => {
        if (this.user !== user || !this.remote) return;
        if (this.unsent().some(({ id }) => id === record.id)) {
          this.handlers.onStatus('一部を同期できませんでした。Firestoreのルールと使用量を確認してください。', user);
        }
      }, 2000);
    }
  },
};
