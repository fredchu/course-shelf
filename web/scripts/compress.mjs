// build 後把 JS、CSS 先壓成 .br 與 .gz，後台依瀏覽器支援直接回壓好的檔（字型本身已壓縮，不必再壓）
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { brotliCompressSync, constants, gzipSync } from 'node:zlib'

const dir = new URL('../dist/assets/', import.meta.url)
for (const name of readdirSync(dir)) {
  if (!/\.(js|css)$/.test(name)) continue
  const data = readFileSync(new URL(name, dir))
  writeFileSync(new URL(`${name}.br`, dir), brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }))
  writeFileSync(new URL(`${name}.gz`, dir), gzipSync(data, { level: 9 }))
}
