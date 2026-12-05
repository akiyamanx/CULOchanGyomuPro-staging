> **お試し版(staging)です。** 本番は https://akiyamanx.github.io/CULOchanGyomuPro/ 。このリポジトリは本番リポジトリのブランチ gmail-import-step1-20261028 の内容を載せた確認用で、保存データは本番と分離しています(接頭辞 `stg:`)。

# COCOMI業務Pro

画面上の名前は「COCOMI業務Pro」（ホーム画面の短い名前は「COCOMI業務(お試し)」）。リポジトリ名と保存先の名前は今までどおりです。

交通費精算×レシートスキャナー×メンテナンスマップ統合アプリ(ビルド不要の静的PWA)。

## 起動オープニング（お試し版 v130）

起動のたびに COCOMI CORE オープニング（`opening*.js` / `opening.css`、Canvas 2D・外部通信なし）を重ねて表示します。画面のどこをタップしても（Esc でも）スキップでき、音は自動再生しません。重ねるだけで、裏では保存データの確認・Gmail取り込み・連携の初期化がそのまま進みます（`body` は起動完了まで `inert` のため、重ね先は `html` 直下）。保存データの確認に失敗したときはオープニングを自動で閉じてエラー文を見せます。Canvas 2D が使えない・描画に失敗したときは何も出さずそのままアプリへ、「動きを減らす」設定では短い静止表示のあと進みます。保存キー・DB・挙動は変更なし。確認: `node --test tests/opening.test.cjs`、実機動作 `NODE_PATH=…puppeteer-core CHROME=… node tests/opening-browser.cjs`。

## 2026-10-28 本番統合

お試し版(`preview/expense-repair-20261009/`)の内容を本番ルートへ統合した。

- 保存データは旧本番と同じ場所を使う: localStorage の `mm_*` / `gyomupro_*` / `reform_app_settings` / `travelExpenseDrafts`、駐車場IndexedDB `CULOchanGyomuPro`(v1・スキーマ同一)。
- 写真付き下書き・ETC証憑・バックアップ復旧用のIndexedDBは新規(`CULOchanExpenseDrafts` / `CULOchanEtcEvidence` / `CULOchanTransfers`)。
- 旧形式(v2.4)の「訪問先バックアップ」は従来どおり「以前の訪問先バックアップ」から読み込める。
- Service Worker(`sw.js`)は Google 認証付き通信と GET 以外をキャッシュしない。お試し版(`/preview/`)には触れない。
- 旧本番は `main` の統合前のコミットにそのまま残っている(戻す場合はそこへ)。

## テスト

`node --test`(Node 20 以上)。ブラウザ確認用の検証ページは `tests/expense-tests.html`(メモリ上の保存領域のみ使い、実データには触れない)。

## 補足

`docs/` に設定画面の整理メモなど。お試し版は `preview/expense-repair-20261009/` に残してあり、保存領域は本番と分かれている。
