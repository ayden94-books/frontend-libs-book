// book/ 아래 각 장의 첫 번째 제목을 읽어 README.md의 <!-- TOC --> 아래에 목차를 다시 쓴다.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const bookDir = join(root, 'book')
const readmePath = join(root, 'README.md')
const marker = '<!-- TOC -->'

const title = (path) => {
  const heading = readFileSync(path, 'utf8')
    .split('\n')
    .find((line) => line.startsWith('# '))
  if (!heading) throw new Error(`${path}에 '# ' 제목이 없다`)
  return heading.slice(2).trim()
}

const sections = readdirSync(bookDir)
  .filter((dir) => !dir.startsWith('.'))
  .sort()
  .map((dir) => {
    const chapters = readdirSync(join(bookDir, dir))
      .filter((file) => file.endsWith('.md'))
      .sort()
    const [overview, ...rest] = chapters
    const lines = [`- [${title(join(bookDir, dir, overview))}](book/${dir}/${overview})`]
    for (const file of rest) {
      lines.push(`  - [${title(join(bookDir, dir, file))}](book/${dir}/${file})`)
    }
    return lines.join('\n')
  })

const readme = readFileSync(readmePath, 'utf8')
const index = readme.indexOf(marker)
if (index === -1) throw new Error(`README.md에 ${marker} 표시가 없다`)
writeFileSync(readmePath, `${readme.slice(0, index + marker.length)}\n\n${sections.join('\n')}\n`)
console.log(`목차: ${sections.length}개 부`)
