import { compile } from 'tailwindcss'
import { describe, expect, it } from 'vitest'

describe('실제 Tailwind의 CSS 파싱', () => {
  it('문자열 안의 세미콜론과 중괄호는 선언을 끊지 않습니다', async () => {
    const builder = await compile('@tailwind utilities; .card { content: "a;}:b"; &:focus { color: red } }')

    const css = builder.build([])

    expect(css).toContain('content: "a;}:b";')
    expect(css).toContain('&:focus {')
    expect(css).toContain('color: red;')
  })

  it('사용자 정의 속성 안의 균형 잡힌 중괄호와 세미콜론을 보존합니다', async () => {
    const builder = await compile('@tailwind utilities; .card { --payload: { a: b; c: d }; color: red }')

    const css = builder.build([])

    expect(css).toContain('--payload: { a: b; c: d };')
    expect(css).toContain('color: red;')
  })

  it('마지막 세미콜론이 없어도 일반 선언과 사용자 정의 속성을 마칩니다', async () => {
    const builder = await compile('@tailwind utilities; .a { color: red } .b { --value: blue }')

    const css = builder.build([])

    expect(css).toContain('color: red;')
    expect(css).toContain('--value: blue;')
  })

  it('일반 주석을 제거하면서 라이선스 주석은 보존합니다', async () => {
    const builder = await compile('/* ordinary */ /*! retained */ @tailwind utilities; .a { color: red; }')

    const css = builder.build([])

    expect(css).not.toContain('ordinary')
    expect(css).toContain('/*! retained */')
  })

  it('구조가 닫히지 않은 CSS는 후보 생성 전에 실패합니다', async () => {
    await expect(compile('.a { color: red;', { from: 'input.css' })).rejects.toThrow('input.css')
  })

  it('부모 규칙에 직접 선언이 없으면 중첩 선택자를 합칩니다', async () => {
    const builder = await compile('@tailwind utilities; .a { &[data-active] { color: red; &:hover { color: blue; } } }')

    const css = builder.build([])

    expect(css).toContain('.a[data-active] {')
    expect(css).toContain('&:hover {')
  })
})
