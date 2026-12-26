// スマホとPCの同期に使う Firebase プロジェクトの設定。null の間、同期機能は表示されない。
// Firebase の apiKey はプロジェクトの目印で、公開してよいもの。データは firestore.rules が守る。
// (「設定」に入れる Google Maps の APIキーは別物なので、ここには書かないこと)
const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyABLwy1pxgk4jQasM-qef_c0uhmMeIzUuw',
  authDomain: 'my-places-to-go.firebaseapp.com',
  projectId: 'my-places-to-go',
  storageBucket: 'my-places-to-go.firebasestorage.app',
  messagingSenderId: '176934334958',
  appId: '1:176934334958:web:72284de66edc9740295eff',
};
