# いきたいマップ

行きたい場所を貯めておく、Googleマップ連動のWebアプリです。HTML / CSS / JavaScript だけで動き、ビルドは不要です。

## 動かす

リポジトリのルートで:

```sh
python3 -m http.server 8000 --directory wishmap
```

ブラウザで http://localhost:8000 を開きます。

## できること

| | APIキーなし | APIキーあり |
|---|---|---|
| 名前やGoogleマップのリンクで追加、メモ、カテゴリ、行った/行きたい | ○ | ○ |
| 現在地から近い順に並べる(位置が分かる場所だけ) | ○ | ○ |
| Googleマップで開く、経路を調べる | ○ | ○ |
| 地図 | 選んだ1か所だけ | 保存した場所を全部ピンで表示 |
| 場所の検索候補、地図上のお店をタップして追加 | – | ○ |

`maps.app.goo.gl` の短縮リンクは、ブラウザからは中身を読めません。リンクだけを貼ったときは名前を入力してください。

近い順の距離は直線距離です。APIキーなしで位置が分かるのは、`https://www.google.com/maps/place/…` のような長いリンクから追加した場所だけです。名前や短縮リンクで追加した場所は「位置不明」として最後に並びます。APIキーがあれば自動で調べます。現在地は保存も送信もしません。

## APIキーの用意

1. [Google Cloud コンソール](https://console.cloud.google.com/)でプロジェクトを作り、請求先アカウントを設定する
2. **Maps JavaScript API** と **Places API (New)** を有効にする
3. 「認証情報」でAPIキーを作り、次の制限をかける
   - アプリケーションの制限: ウェブサイト(`http://localhost:8000/*` と、公開先のURL)
   - APIの制限: 上の2つだけ
4. アプリの「設定」に貼り付ける

使用量によっては料金がかかります。[料金表](https://developers.google.com/maps/billing-and-pricing/pricing)を確認し、割り当ての上限と予算アラートを設定しておくと安心です。

このリポジトリは公開されているので、**キーをコードに書いてコミットしないでください**。

## スマホとPCの同期(任意)

Firebase を使います。設定するまで、同期の項目は画面に出ません。

1. [Firebase コンソール](https://console.firebase.google.com/)でプロジェクトを作る(料金プランは無料の Spark のまま。Google アナリティクスは不要)
2. **Authentication** を開始し、ログイン方法で **Google** を有効にする
3. Authentication の「設定」→「承認済みドメイン」に、公開先(例: `coolionaoki.github.io`)を追加する
4. **Firestore Database** を本番環境モードで作り、「ルール」に [`firestore.rules`](firestore.rules) の中身を貼って公開する
5. プロジェクトの設定で「ウェブアプリ」を追加し、表示された `firebaseConfig` を `firebase-config.js` に書く

あとは、それぞれの端末の「設定」から同じ Google アカウントでログインします。同じ場所を両方で変更したときは、後から変更した方が残ります。



GitHub Pages などHTTPSで公開し、ブラウザのメニューから「ホーム画面に追加」します。Androidでは、Googleマップの「共有」から直接このアプリに送れます。

## データ

場所のデータもAPIキーも、使っているブラウザの中に保存されます。同期にログインすると、場所のデータは Firebase にも保存されます(APIキーは同期しません)。同期していない場合、ブラウザのデータを消すと一緒に消えるので、「設定」からときどき書き出してください。

## コード

- `places.js` データの保存、リンクの読み取り
- `map.js` Googleマップ
- `sync.js` スマホとPCの同期
- `app.js` 画面の動き
- テスト: `node --test wishmap/places.test.js`
