// 원고 문체 검사: 저자가 원하는 문체에서 벗어난 흔적을 찾는다.
// - 본문 문장은 합니다체로 끝나야 한다(한다체 문장 비율 제한).
// - "이 장의 질문", "원본과의 차이" 같은 틀 소제목을 쓰지 않는다.
// - 원본 코드가 한 장에 최소 한 번은 캡션과 함께 실려야 한다(개요, 0부, 맺으며 제외).
// - 장의 마지막 소제목은 "정리하면"이다(개요와 맺으며 제외).
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const bookDir = join(root, 'book')
const bannedHeadings = [
  /^#+\s*이 장의 질문/,
  /^#+\s*원본 읽기/,
  /^#+\s*원본과의 차이/,
  /^#+\s*원본과 (이 장의 )?(실험|구현)이 다른 점/,
  /^#+\s*정리와 연습 문제/,
  /^#+\s*연습 문제/,
  /^#+\s*최소 구현/,
  /^#+\s*문제 상황/,
]

function markdownFiles(dir) {
  return readdirSync(dir).flatMap((entry) => {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) return markdownFiles(path)
    return path.endsWith('.md') ? [path] : []
  })
}

// 코드 블록, 인용, 표, 목록 머리, 제목을 빼고 문장만 남긴다.
function proseSentences(text) {
  const kept = []
  let inCode = false
  for (const line of text.split('\n')) {
    if (line.startsWith('```')) {
      inCode = !inCode
      continue
    }
    if (inCode || /^\s*(#|>|\||!\[|\[원본 보기\])/.test(line)) continue
    kept.push(line.replace(/^\s*([-*]|\d+\.)\s+/, ''))
  }
  return kept
    .join(' ')
    .replace(/`[^`]*`/g, 'CODE')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .split(/(?<=[.?])\s+/)
    .map((sentence) => sentence.trim())
    .filter((sentence) => /[가-힣]/.test(sentence) && /[.?]$/.test(sentence))
}

const errors = []
let files = 0
let sentences = 0
let haeraeche = 0

for (const file of markdownFiles(bookDir).sort()) {
  const rel = relative(root, file)
  const name = rel.split('/').pop()
  const text = readFileSync(file, 'utf8')
  const lines = text.split('\n')
  const isOverview = name === '00-overview.md' || rel.includes('99-closing')
  files++

  lines.forEach((line, index) => {
    if (bannedHeadings.some((pattern) => pattern.test(line))) {
      errors.push(`${rel}:${index + 1} 틀 소제목을 쓰지 않는다: ${line.trim()}`)
    }
  })

  const found = proseSentences(text)
  // 저자가 겪었다고 확인하지 않은 과거 경험을 1인칭으로 단정하지 않는다. 현재형 의견("제가 중요하게 보는 것은")은 허용한다.
  // 과거형은 '습니다' 바로 앞 음절의 받침이 ㅆ(종성 번호 20)인지로 판단한다: 했·놀랐·쉬웠·멈췄 등.
  const isPastSyllable = (char) => {
    const code = char.charCodeAt(0) - 0xac00
    return code >= 0 && code < 11172 && code % 28 === 20
  }
  for (const sentence of found) {
    if (!/(^|[\s"“(‘])(저는|제가|저도|제게|저에게|저를)\s/.test(sentence)) continue
    const ending = sentence.match(/(.)습니다\.$/)
    const pastExperience = (ending && isPastSyllable(ending[1])) ||
      /(배운|얻은|바뀐|바꾼|깨달은|바꾸게 된|알게 된|갖게 된|생긴) (점|것|기준|습관|질문|생각|방법)/.test(sentence)
    if (pastExperience) {
      errors.push(`${rel} 확인하지 않은 1인칭 경험담: ${sentence.slice(0, 70)}`)
    }
  }
  // 합니다체가 아닌 평서문: '다.'로 끝나지만 '니다.'로 끝나지 않는 문장.
  const plain = found.filter((sentence) => /다\.$/.test(sentence) && !/니다\.$/.test(sentence))
  sentences += found.length
  haeraeche += plain.length
  if (found.length && plain.length / found.length > 0.05) {
    errors.push(`${rel} 한다체 문장이 ${plain.length}/${found.length}개다. 예: ${plain[0].slice(-60)}`)
  }

  if (!isOverview) {
    if (!rel.includes('00-introduction') && !/\/\/ 예제 \d+\.\d+: .*\((?:\S+ )?(src|packages|crates|tests)\/\S+ \d+~\d+행\)/.test(text)) {
      errors.push(`${rel} 캡션이 달린 원본 코드 발췌가 없다`)
    }
    const headings = lines.filter((line) => /^##\s/.test(line))
    if (!headings.length || !/^##\s*정리하면/.test(headings[headings.length - 1])) {
      errors.push(`${rel} 마지막 소제목이 '정리하면'이 아니다`)
    }
  }
}

if (errors.length) {
  console.error(errors.join('\n'))
  console.error(`\n${errors.length}개 문제 (${files}개 파일, 문장 ${sentences}개 중 한다체 ${haeraeche}개)`)
  process.exit(1)
}
console.log(`OK: ${files}개 파일, 문장 ${sentences}개 중 한다체 ${haeraeche}개`)
