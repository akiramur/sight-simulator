// 初期バンドル (src/main.ts から静的 import でたどれる範囲) に cesium が入っていないことを検査する。
// 動的 import() と `import type` は辿らない (前者は別チャンク、後者は実行時に消える)。
// 初期チャンクに Cesium が混入していないかの自動チェック。違反があれば import の経路を表示して exit 1。
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'

const ROOT = process.cwd()
const ENTRY = 'src/main.ts'

const isCesium = (spec) => spec === 'cesium' || spec.startsWith('cesium/')

/** 静的な値の import / re-export の指定子を列挙 (import type は除く) */
function staticImports(code) {
  const specs = []
  const from = /(?:^|\n)\s*(?:import|export)\s+(type\s+)?([^;'"]*?)\bfrom\s+['"]([^'"]+)['"]/g
  for (const m of code.matchAll(from)) if (!m[1]) specs.push(m[3])
  const bare = /(?:^|\n)\s*import\s+['"]([^'"]+)['"]/g
  for (const m of code.matchAll(bare)) specs.push(m[1])
  return specs
}

function resolveRelative(fromFile, spec) {
  const base = resolve(dirname(fromFile), spec)
  for (const c of [base, `${base}.ts`, `${base}.tsx`, join(base, 'index.ts')]) {
    if (existsSync(c) && /\.(ts|tsx|js|mjs)$/.test(c)) return c
  }
  return null // css / json / 画像などは辿らない
}

const entry = resolve(ROOT, ENTRY)
const parent = new Map([[entry, null]])
const queue = [entry]
const violations = []

while (queue.length) {
  const file = queue.shift()
  for (const spec of staticImports(readFileSync(file, 'utf8'))) {
    if (isCesium(spec)) {
      violations.push({ file, spec })
    } else if (spec.startsWith('.')) {
      const next = resolveRelative(file, spec)
      if (next && !parent.has(next)) {
        parent.set(next, file)
        queue.push(next)
      }
    }
  }
}

if (violations.length) {
  console.error(`\n✗ 初期バンドルに cesium が含まれます (${ENTRY} から静的 import でたどれる)\n`)
  for (const v of violations) {
    const chain = []
    for (let f = v.file; f; f = parent.get(f)) chain.unshift(relative(ROOT, f))
    console.error(`  ${chain.join('\n    → ')}\n    → import '${v.spec}'\n`)
  }
  console.error(
    '  対処: cesium を使う処理は components/Cesium/ 側へ置き、services/cesiumLoader.ts の動的 import 経由で呼ぶ。\n' +
      '        型だけ必要なら `import type` にする。\n',
  )
  process.exit(1)
}
console.log(`✓ cesium boundary OK (${parent.size} files reachable from ${ENTRY})`)
