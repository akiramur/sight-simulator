# sight-simulator

[English README](README.md)

住所・地点から「その階の窓からの眺望」をブラウザ上で再現するシミュレーター。Mapbox の地図で場所を選び、CesiumJS の 3D 都市データ上の水平目線視点 (Sight Mode) へシームレスに切り替えます。

## セットアップ

```bash
npm install
cp .env.example .env.local   # 初回のみ。値を入力する
npm run dev
```

表示された URL (通常 http://localhost:5173) をブラウザで開きます。

### Mapbox のアクセストークンを取得する

Mapbox にログインし、[Access Tokens](https://console.mapbox.com/account/access-tokens/) を開きます。用途に応じて次のどちらかを選びます。

- **ローカルで手早く試す。** **Default public token** をコピーします。トライアル中で追加トークンを作れない場合も、このトークンを使います。
- **専用トークンを作る。** **Create a token** を選び、名前を付けて `styles:read`、`fonts:read` などの公開スコープで作成します。**URL restrictions** を使う場合は、ブラウザで開く URL（ローカルなら `http://localhost:5173`、デプロイ先ならそのサイトの URL）を許可します。 [Mapbox 公式トークン管理ガイド](https://docs.mapbox.com/accounts/guides/tokens/)

取得した公開トークン（`pk.` で始まる値）を、プロジェクト直下の `.env.local` の `VITE_MAPBOX_ACCESS_TOKEN` に設定します。起動中の開発サーバーは再起動します。

### PLATEAU で東京駅を開く

1. Cesium ion の **My Assets** に **Japan 3D Buildings（`2602291`）** を追加し、**Cesium World Terrain（`1`）** と **Bing Maps Aerial（`2`）** もあることを確認します。PLATEAU の建物・地形・航空画像を表示するには、3つすべてを `assets:read` で読み取れるトークンを `.env.local` の `VITE_CESIUM_ION_TOKEN` に設定します。トークンに URL 制限がある場合は、アプリを開く URL（既定は `http://localhost:5173`）を許可します。 [Japan 3D Buildings](https://cesium.com/platform/cesium-ion/content/japan-3d-buildings/)
2. `.env.local` に `VITE_SIGHT_DEFAULT_TILES=plateau` を設定して `npm run dev` を実行します。起動中なら再起動します。
3. **Preset location** から **Tokyo Station area** を選び、**Open in Sight Mode** を押します。**3D data** に **PLATEAU (buildings and terrain)** と表示されることを確認します。

### 環境変数 (`.env.local`)

| 変数 | 用途 |
|---|---|
| `VITE_MAPBOX_ACCESS_TOKEN` | 地図・検索・ミニマップ |
| `VITE_GOOGLE_MAPS_API_KEY` | Google 3D Tiles (写真ベースの 3D) |
| `VITE_CESIUM_ION_TOKEN` | Cesium ion (PLATEAU・地形・航空画像) |
| `VITE_SIGHT_DEFAULT_TILES` | Sight Mode の既定データ (`google` または `plateau`) |
| `VITE_ENABLE_MINIMAP` | Sight Mode 内のミニマップ表示 (`true` / `false`) |

各 API キー・トークンは自分で取得したものを使います。`.env.local` はコミットしないでください。

## 使い方

1. **場所を探す (Explore)**
   - 住所・駅名・施設名を検索するか、**Preset location** から地点を選びます。地図が移動してピンが立ちます。
   - 地図をクリックして地点を選べます。建物やプリセットを選ぶと地図が斜め表示に切り替わります。ハイライト中の建物をクリックすると選択色が残ります。
2. **眺望を見る (Sight Mode)**
   - ポップアップの **Open in Sight Mode** を押します。
   - 初回のみ Cesium を読み込むため、ロード中は進捗が表示されます。
3. **視点を調整する** (左上のパネル)
   - 地点: プリセットまたは「地図で指定した地点」
   - データ: Google 3D Tiles (写真) / PLATEAU (白モデル＋地形)
   - 階数: 1〜150F (目線の高さは地上から `(階数 - 1) × 3m + 1.5m`)
   - 方位: 0〜360°
   - FOV: 視野角
   - **Move outside buildings automatically** を有効にすると、表示中の 3D タイルを使って視点を建物の外へ移動します。
   - リアルタイムの影、日時 (JST)、季節プリセット、時刻スライダー: 日照・影の確認用
4. **ミニマップ**
   - 視点マーカーが方位に追従します。クリック・ドラッグで視点位置を移動できます。
5. **Explore に戻る**
   - 最後の視点位置を中心に、真上からの地図に戻ります。

### 共有リンク

Sight Mode 中の URL は `#sight=<緯度>,<経度>,<階数>,<方位>` に自動で更新されます。この URL を開くと地点・階数・方位が復元されます。

### 単体版

`/sight.html` を開くと、地図なしで Sight Mode だけを使えます。

## コマンド

| コマンド | 内容 |
|---|---|
| `npm run dev` | 開発サーバー起動 |
| `npm run build` | Cesium 境界チェック + 型チェック + 本番ビルド |
| `npm run preview` | 本番ビルドのプレビュー |
| `npm test` | テスト (Vitest) |
| `npm run check:boundary` | 初期チャンクに Cesium が混入していないかの検査 |
| `npm run usage` | API 利用量の集計 (本番ビルドでは利用量の記録は無効) |

## 構成

```
src/
  main.ts                 エントリ (Mapbox の Explore を起動)
  sight-entry.ts          単体版 (sight.html) のエントリ
  components/
    AppShell.ts           全体のシェル・モード遷移
    Mapbox/               Explore 地図、検索、ピン、ポップアップ、ミニマップ
    Cesium/SightView.ts   Sight Mode (Cesium は遅延ロード)
  core/                   視点・日照・影・建物内部回避・地面高などのロジック
  services/               Cesium ローダー、国土地理院 DEM、Mapbox 検索
  state/                  Zustand (vanilla) のストアと URL 同期
  ui/                     設定パネル、利用量表示
  utils/                  標高計算、ジオイド、建物判定などの純粋関数
```

設計上の要点:

- 初期表示では Cesium を読み込みません。Sight Mode に入るときに初めてロードします。
- Mapbox と Cesium の共有状態は `src/state/store.ts` の単一ストアに集約します。
- 地面高は国土地理院 DEM の標高にジオイド高を加えた楕円体高として扱います。

## ライセンス

[MIT License](LICENSE)

Google 3D Tiles、Cesium ion、Mapbox、PLATEAU、国土地理院データを利用する場合は、それぞれの利用規約・帰属表示に従ってください。
