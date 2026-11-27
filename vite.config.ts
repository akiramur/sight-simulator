import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import cesium from 'vite-plugin-cesium'
import tailwindcss from '@tailwindcss/vite'
import { summarize, type LogRecord } from './src/core/pricing'

const LOG = 'logs/usage-log.jsonl'

function readLog(): LogRecord[] {
  if (!existsSync(LOG)) return []
  return readFileSync(LOG, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as LogRecord)
}

// 利用量ログ (logs/usage-log.jsonl) の追記・集計エンドポイント。dev 専用。
function usageLog(): Plugin {
  return {
    name: 'usage-log',
    configureServer(server) {
      server.middlewares.use('/__usage', (req, res) => {
        if (req.method === 'GET') {
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(summarize(readLog())))
          return
        }
        let body = ''
        req.on('data', (c) => (body += c))
        req.on('end', () => {
          try {
            JSON.parse(body)
            mkdirSync('logs', { recursive: true })
            appendFileSync(LOG, body + '\n')
            res.statusCode = 204
          } catch {
            res.statusCode = 400
          }
          res.end()
        })
      })
    },
  }
}

// vite-plugin-cesium が index.html に入れる widgets.css の <link> を除く。
// 同じ CSS は core/viewer.ts が import しており、遅延ロードされる SightView チャンクに含まれる。
// 残すと探索画面 (Mapbox のみ) の起動時にも Cesium の CSS を読んでしまう。
function stripCesiumHtml(): Plugin {
  return {
    name: 'strip-cesium-html',
    transformIndexHtml: {
      order: 'post',
      handler: (html) => html.replace(/<link[^>]*cesium\/Widgets\/widgets\.css[^>]*>\s*/g, ''),
    },
  }
}

export default defineConfig({
  plugins: [
    // rebuildCesium: false だと build 時に index.html へ <script src="cesium/Cesium.js"> が入り、起動時に全読み込みされる。
    // true にして Cesium を通常バンドル化し、動的 import でチャンク分離する
    cesium({ rebuildCesium: true }),
    stripCesiumHtml(),
    tailwindcss(),
    usageLog(),
  ],
  // ion トークンの Allowed URLs (http://localhost:5173) と一致させるためポート固定。
  // 使用中なら別ポートに逃げず、エラーで止まる。
  server: {
    port: 5173,
    strictPort: true,
    // 利用量ログへの追記を検知してページが自動リロードされると、
    // リロード→ログ追記→リロードの無限ループになり Google の root リクエストが課金対象で増え続ける。
    watch: { ignored: ['**/logs/usage-log.jsonl'] },
  },
})
