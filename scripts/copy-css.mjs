// swc only emits JS, so the stylesheets the admin control imports are copied to `dist/`
// by hand. Replaces `copyfiles`, unmaintained since 2020 and stuck on a vulnerable glob 7.
import { copyFile, mkdir, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'

const SOURCE = 'src'
const TARGET = 'dist'

const stylesheets = (await readdir(SOURCE, { recursive: true })).filter(file =>
  file.endsWith('.css'),
)

for (const file of stylesheets) {
  const target = join(TARGET, file)
  await mkdir(dirname(target), { recursive: true })
  await copyFile(join(SOURCE, file), target)
}
