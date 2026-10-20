import { compile } from 'tailwindcss'
import { describe, expect, it } from 'vitest'

describe('후보 추출 뒤 실제 컴파일러의 경계', () => {
  it('일반 단어가 섞인 후보 목록에서 등록된 유틸리티만 생성합니다', async () => {
    const builder = await compile('@tailwind utilities;')

    const css = builder.build(['class', 'true', 'underline', 'flex'])

    expect(css).toContain('display: flex;')
    expect(css).toContain('text-decoration-line: underline;')
    expect(css).not.toContain('.class {')
    expect(css).not.toContain('.true {')
  })

  it('완성되지 않은 보간 문자열에서 색상 클래스 이름을 합성하지 않습니다', async () => {
    const builder = await compile('@theme { --color-red-500: red; } @tailwind utilities;')

    const css = builder.build(['bg-${color}-500'])

    expect(css).not.toContain('background-color:')
    expect(css).not.toContain('.bg-red-500')
  })

  it('외부 변수 사용 후보는 클래스 없이도 필요한 테마 변수를 남깁니다', async () => {
    const builder = await compile('@theme { --color-brand: red; --color-unused: blue; } @tailwind utilities;')
    const before = builder.build([])

    const after = builder.build(['--color-brand'])

    expect(before).not.toContain('--color-brand:')
    expect(after).toContain('--color-brand: red;')
    expect(after).not.toContain('--color-unused:')
    expect(builder.build(['--color-brand'])).toBe(after)
  })
})
