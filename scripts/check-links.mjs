// 본문의 원본 링크와 실습 경로를 검사한다.
// - GitHub 링크는 sources.lock에 적힌 커밋 SHA로 고정되어야 한다.
// - 링크가 가리키는 파일이 sources/ 아래에 실제로 있어야 하고, 줄 번호가 파일 길이 안에 있어야 한다.
// - 본문에 적힌 labs/ 경로가 실제로 있어야 한다.
// - 본문에 날짜(연도)를 쓰지 않는다.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const lock = readFileSync(join(root, 'sources.lock'), 'utf8')
  .split('\n')
  .filter((line) => line && !line.startsWith('#'))
  .map((line) => {
    const [name, repo, tag, sha] = line.split('\t')
    return { name, repo, tag, sha }
  })

function markdownFiles(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) return markdownFiles(path)
    return path.endsWith('.md') ? [path] : []
  })
}

const files = [join(root, 'README.md'), ...markdownFiles(join(root, 'book'))].filter(existsSync)
const errors = []
let linkCount = 0

for (const file of files) {
  const rel = relative(root, file)
  const lines = readFileSync(file, 'utf8').split('\n')

  lines.forEach((line, index) => {
    const at = `${rel}:${index + 1}`

    for (const match of line.matchAll(/https:\/\/github\.com\/([^/\s]+\/[^/\s]+)\/(?:blob|tree)\/([^/\s)]+)\/([^\s)#>"']*)(?:#L(\d+)(?:-L(\d+))?)?/g)) {
      const [, repo, ref, path, start, end] = match
      const source = lock.find((entry) => entry.repo.toLowerCase() === repo.toLowerCase())
      if (!source) continue
      linkCount++
      if (ref !== source.sha) {
        errors.push(`${at} ${repo} 링크가 기준 커밋이 아닌 '${ref}'를 가리킨다`)
        continue
      }
      const local = join(root, 'sources', source.name, decodeURIComponent(path))
      if (!existsSync(local)) {
        errors.push(`${at} 원본에 없는 경로: ${path}`)
        continue
      }
      if (start && statSync(local).isFile()) {
        const length = readFileSync(local, 'utf8').split('\n').length
        const last = Number(end ?? start)
        if (Number(start) > last || last > length) {
          errors.push(`${at} 줄 범위 L${start}-L${last}가 ${path}(${length}줄)를 벗어난다`)
        } else {
          // 링크 바로 뒤(빈 줄과 경로 표기 줄만 사이에 둔) 코드 블록은 그 범위의 발췌로 본다.
          // 발췌의 의미 있는 줄은 모두 링크한 범위 안에 있어야 한다. 생략 표시(...)와 주석은 건너뛴다.
          let next = index + 1
          while (next < lines.length && (lines[next].trim() === '' || /^\`(?!labs\/)[^\`]+\`:?$/.test(lines[next].trim()))) next++
          if (next < lines.length && /^\`\`\`\w+/.test(lines[next]) && line.trim().endsWith(':') === false && /#L\d+/.test(match[0])) {
            const range = new Set(
              readFileSync(local, 'utf8').split('\n').slice(Number(start) - 1, last).map((text) => text.trim()),
            )
            let close = next + 1
            while (close < lines.length && !lines[close].startsWith('\`\`\`')) close++
            // 캡션('// ====')이 달린 블록은 스스로 출처를 밝힌다. 원본 발췌는 check-book이 캡션의 줄 범위로, 실습 코드는 캡션의 labs/ 경로로 대조하므로 여기서는 건너뛴다.
            // 캡션 없는 블록만 그 앞 문장의 원본 링크가 가리키는 범위의 발췌로 본다.
            const isCaptioned = /^\s*\/\/ =+$/.test(lines[next + 1] ?? '')
            const missing = isCaptioned ? [] : lines
              .slice(next + 1, close)
              .map((text) => text.trim())
              .filter((text) => text && !/^(\/\/|\/\*|\*|#)/.test(text) && !/^(\.\.\.|…)/.test(text) && !text.includes('// ...'))
              .filter((text) => !range.has(text))
            if (missing.length) {
              errors.push(`${at} L${start}-L${last} 발췌 중 ${missing.length}줄이 ${path}의 그 범위에 없다: ${missing[0].slice(0, 60)}`)
            }
          }
        }
      }
    }

    for (const match of line.matchAll(/(?<![\w/.-])(labs\/[\w./-]+[\w])/g)) {
      if (!existsSync(join(root, match[1]))) errors.push(`${at} 없는 실습 경로: ${match[1]}`)
    }

    if (/(?<![\d.])20[12]\d년|(?<![\w.-])20[12]\d-\d{2}-\d{2}(?![\w-])/.test(line)) {
      errors.push(`${at} 본문에 날짜가 있다: ${line.trim().slice(0, 80)}`)
    }
  })
}

if (errors.length) {
  console.error(errors.join('\n'))
  console.error(`\n${errors.length}개 문제 (${files.length}개 파일, 원본 링크 ${linkCount}개)`)
  process.exit(1)
}
console.log(`OK: ${files.length}개 파일, 원본 링크 ${linkCount}개`)
