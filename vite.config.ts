import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { defineConfig, type Plugin } from 'vite'
import cesium from 'vite-plugin-cesium'
import tailwindcss from '@tailwindcss/vite'
import { summarize, type LogRecord } from './src/core/pricing.ts'

const LOG = 'logs/usage-log.jsonl'

function readLog(): LogRecord[] {
  if (!existsSync(LOG)) return []
  return readFileSync(LOG, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => JSON.parse(l) as LogRecord)
}

// Dev-only endpoints for appending to and summarizing the usage log (logs/usage-log.jsonl).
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

// Remove the widgets.css <link> that vite-plugin-cesium adds to index.html.
// core/viewer.ts imports the same CSS into the lazily loaded SightView chunk.
// Leaving the link would also load Cesium CSS on startup of the Mapbox-only Explore screen.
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
// With rebuildCesium: false, the build adds <script src="cesium/Cesium.js"> to index.html and loads everything at startup.
// Set true to bundle Cesium normally and split it into a separate chunk via dynamic import.
    cesium({ rebuildCesium: true }),
    stripCesiumHtml(),
    tailwindcss(),
    usageLog(),
  ],
// Pin the port to match the ion token's Allowed URLs (http://localhost:5173).
// If it is occupied, stop with an error instead of switching ports.
  server: {
    port: 5173,
    strictPort: true,
// If appending to the usage log triggers a page reload, it creates an infinite reload → log append → reload loop,
// continuously increasing billable Google root requests.
    watch: { ignored: ['**/logs/usage-log.jsonl'] },
  },
})
