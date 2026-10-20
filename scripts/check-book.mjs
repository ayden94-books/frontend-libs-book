// 원고 구성 검사: 계획한 장이 모두 있는지, 각 부 개요에 기준 버전 박스가 있는지,
// 본문 코드 블록 바로 위에 적힌 labs/ 파일의 내용이 실제 파일과 일치하는지 확인한다.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const plan = {
  '00-introduction': ['00-overview', '01-why-build', '02-versions-and-reading', '03-lab-setup', '04-subscription-model'],
  '01-zustand': ['00-overview', '01-global-state', '02-vanilla-store', '03-react-binding', '04-selectors', '05-global-state-pitfalls', '06-middleware-principle', '07-reading-middlewares', '08-middleware-types', '09-persist', '10-hydration-and-ssr'],
  '02-react-hook-form': ['00-overview', '01-why-forms-are-hard', '02-form-core', '03-nested-paths', '04-register-uncontrolled', '05-defaults-dirty-reset', '06-builtin-validation', '07-validation-timing', '08-resolver', '09-nested-state-and-errors', '10-path-types', '11-proxy-form-state', '12-watch', '13-controlled-components', '14-field-array'],
  '03-tanstack-query': ['00-overview', '01-server-state', '02-subscribable', '03-query-and-cache', '04-dedup-retry', '05-query-observer', '06-react-binding', '07-managers', '08-gc', '09-mutation-invalidation', '10-infinite', '11-suspense-errors', '12-hydration'],
  '04-base-ui': ['00-overview', '01-headless', '02-render-prop', '03-merge-props', '04-state-attributes', '05-store', '06-popup-store', '07-focus', '08-dismiss', '09-transitions'],
  '05-tailwindcss': ['00-overview', '01-utility-css-and-v4', '02-css-parser-ast', '03-scanning-candidates', '04-parsing-candidates', '05-theme', '06-utilities', '07-variants', '08-compile-output', '09-directives'],
  '99-closing': ['00-closing'],
}
const versionBox = {
  '01-zustand': 'Zustand 5.0.15',
  '02-react-hook-form': 'React Hook Form 7.90.0',
  '03-tanstack-query': 'TanStack Query 5.104.4',
  '05-tailwindcss': 'Tailwind CSS 4.3.3',
  '04-base-ui': 'Base UI 1.9.0',
}
// 예제 캡션의 원본 경로(src/...)를 어느 sources/ 아래에서 찾을지 부별로 정한다.
const sourceDirs = {
  '01-zustand': 'zustand',
  '02-react-hook-form': 'react-hook-form',
  '03-tanstack-query': 'tanstack-query',
  '05-tailwindcss': 'tailwindcss',
  '04-base-ui': 'base-ui',
}
const errors = []
let chapters = 0
let checkedBlocks = 0

for (const [part, names] of Object.entries(plan)) {
  for (const name of names) {
    const path = join(root, 'book', part, name + '.md')
    if (!existsSync(path)) {
      errors.push('없는 장: book/' + part + '/' + name + '.md')
      continue
    }
    chapters++
    const text = readFileSync(path, 'utf8')
    if (name === '00-overview' && versionBox[part] && !text.includes('기준 버전: ' + versionBox[part])) {
      errors.push('book/' + part + '/00-overview.md에 기준 버전 박스가 없다')
    }
    // 코드 블록 바로 앞(빈 줄 제외) 줄에 labs/ 경로만 단독으로 적힌 경우, 그 블록이 파일 전체와 같은지 본다.
    const lines = text.split('\n')
    for (let i = 0; i < lines.length; i++) {
      if (!/^```\w*/.test(lines[i]) || lines[i].trim() === '```') continue
      let j = i - 1
      while (j >= 0 && lines[j].trim() === '') j--
      const label = j >= 0 ? lines[j].trim().replace(/^[`*]+|[`*:]+$/g, '') : ''
      let end = i + 1
      while (end < lines.length && !lines[end].startsWith('```')) end++
      // 예제 캡션은 블록 맨 위 '// ====' 두 줄 사이에 둔다. 캡션 안의 labs/ 경로나 (src/... N~M행)이 대조 대상이다.
      let body = lines.slice(i + 1, end)
      let target = label
      let range = null
      if (body.length && /^\/\/ =+$/.test(body[0].trim())) {
        const close = body.findIndex((text, index) => index > 0 && /^\/\/ =+$/.test(text.trim()))
        if (close > 0) {
          const caption = body.slice(1, close).map((text) => text.trim().replace(/^\/\/\s*/, ''))
          const lab = caption.find((text) => /^labs\//.test(text))
          const src = caption.map((text) => text.match(/\((?:(zustand|react-hook-form|tanstack-query|tailwindcss|base-ui) )?((?:src|packages|crates|tests)\/\S+) (\d+)~(\d+)행\)/)).find(Boolean)
          if (lab) target = lab
          else if (src) {
            // 여러 라이브러리를 인용하는 0부와 맺으며는 캡션에 라이브러리 이름을 적는다: (zustand src/vanilla.ts 9~14행)
            const dir = src[1] ?? sourceDirs[part]
            if (!dir) {
              errors.push('book/' + part + '/' + name + '.md:' + (i + 1) + ' 캡션에 라이브러리 이름이 없다. 예: (zustand ' + src[2] + ' ' + src[3] + '~' + src[4] + '행)')
              i = end
              continue
            }
            target = join('sources', dir, src[2])
            range = [Number(src[3]), Number(src[4])]
          }
          body = body.slice(close + 1)
        }
      }
      if (!/^(labs|sources)\/\S+\.(ts|tsx|rs)$/.test(target)) { i = end; continue }
      const file = join(root, target)
      if (!existsSync(file)) {
        errors.push('book/' + part + '/' + name + '.md:' + (i + 1) + ' 캡션이 가리키는 파일이 없다: ' + target)
        i = end
        continue
      }
      // 발췌는 들여쓰기를 줄여 싣는 경우가 많으므로 줄마다 앞뒤 공백을 지우고 비교한다.
      const normalize = (value) => value.split('\n').map((line) => line.trim()).join('\n').trim()
      const block = normalize(body.join('\n'))
      const fileLines = readFileSync(file, 'utf8').split('\n')
      const source = normalize((range ? fileLines.slice(range[0] - 1, range[1]) : fileLines).join('\n'))
      checkedBlocks++
      if (range ? block !== source : block !== source && !source.includes(block)) {
        errors.push('book/' + part + '/' + name + '.md:' + (i + 1) + ' 코드 블록이 ' + target + (range ? ' ' + range[0] + '~' + range[1] + '행' : '') + '와 다르다')
      }
      i = end
    }
  }
}

if (errors.length) {
  console.error(errors.join('\n'))
  console.error('\n' + errors.length + '개 문제 (장 ' + chapters + '개, 대조한 코드 블록 ' + checkedBlocks + '개)')
  process.exit(1)
}
console.log('OK: 장 ' + chapters + '개, 대조한 코드 블록 ' + checkedBlocks + '개')
