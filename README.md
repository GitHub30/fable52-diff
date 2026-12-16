# DiffLens

テキスト・コード・画像・表計算・フォルダの差分を **リアルタイム** に比較する、無料のオンライン差分ツールです。
ビルド済みの静的サイト（PWA）として GitHub Pages で動作します。

**公開URL:** https://github30.github.io/fable52-diff/

## 機能

| 分類 | 内容 |
| --- | --- |
| テキスト差分 | 入力と同時に更新 / 左右分割・統合表示 / 単語・文字単位のハイライト / 30言語のシンタックスハイライト / 変更なし行の折りたたみ |
| 無視ルール | 大文字小文字・空白・空行、正規表現によるカスタムルール（タイムスタンプ、UUID など） |
| マージ | 変更ごとに採用 / 取り消し、元に戻す |
| AI要約 | 無料枠は Gemini 3.5 Flash Lite（Cloudflare Worker 経由）。自分の Gemini API キーも利用可能 |
| 共有・保存 | 圧縮した内容を URL フラグメントに埋め込む共有リンク、ブラウザ内保存 |
| エクスポート | 印刷 / PDF、unified `.diff`、単体 HTML レポート |
| その他のツール | 画像（スライダー / フェード / ピクセル差分）、Excel・CSV（セル単位）、フォルダ、PDF・Word（.docx）の本文比較 |
| アプリ | フルスクリーン PWA（オフライン動作）、ライト / ダークテーマ、5言語（English / 日本語 / 中文 / 한국어 / Tiếng Việt） |

比較処理はすべてブラウザ内（Web Worker）で行われ、入力内容はサーバーに送信されません。
外部に送信されるのは、ユーザーが AI要約を実行したときの差分だけです。

## 開発

```bash
npm ci
```

```bash
npm test
```

```bash
npm run dev
```

`npm run dev` は `dist/` をビルドし、GitHub Pages と同じパス（`http://localhost:4173/fable52-diff/`）で配信します。

| パス | 役割 |
| --- | --- |
| `src/js/diff-core.js` | Myers O(ND) 差分、行のペアリング、単語 / 文字単位の差分、unified パッチ生成 |
| `src/js/diff-worker.js` | 差分とシンタックスハイライトを実行する Web Worker |
| `src/js/*-tool.js` | テキスト / 画像 / 表 / フォルダの各ツール |
| `src/page.mjs`, `src/i18n/` | 言語ごとに事前レンダリングする HTML テンプレートと翻訳 |
| `src/sw.js` | Service Worker（アプリシェルのプリキャッシュ） |
| `build.mjs` | esbuild によるバンドル、HTML / manifest / sitemap / robots / llms.txt の生成 |
| `worker/` | AI要約用の Cloudflare Worker（Gemini へのプロキシ） |

配置先を変える場合は環境変数で指定します。

```bash
SITE_ORIGIN=https://example.com SITE_BASE=diff API_URL=https://my-worker.example.workers.dev npm run build
```

## デプロイ

- **サイト:** `.github/workflows/deploy.yml` がテスト・ビルドを行い、GitHub Pages に公開します（Pages のソースは「GitHub Actions」）。
- **AI プロキシ:** 共有の Gemini API キーは Cloudflare Worker のシークレットとしてのみ保持し、リポジトリやクライアントのコードには含めません。

```bash
CF_ACCOUNT_ID=... CLOUDFLARE_API_TOKEN=... FREE_GEMINI_API_KEY=... npm run deploy:worker
```

Worker は許可したオリジン（`ALLOWED_ORIGINS`）からの `POST /v1/summarize` だけを受け付け、
リクエストサイズの上限とレート制限をかけたうえで Gemini のストリーミング応答を中継します。

アイコン・OGP 画像・スクリーンショットは `node scripts/gen-assets.mjs` で再生成できます（Playwright が必要）。

## ライセンス

MIT License（`LICENSE`）。同梱している Prism（MIT）と PDF.js（Apache-2.0）のライセンスは、ビルド時に `licenses.txt` と `vendor/pdfjs/LICENSE` として出力されます。
