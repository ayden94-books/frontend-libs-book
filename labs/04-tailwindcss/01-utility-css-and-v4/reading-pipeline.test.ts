import { compile } from 'tailwindcss'
import { describe, expect, it } from 'vitest'

describe('실제 Tailwind의 준비와 빌드 경계', () => {
  it('빌더는 새 후보를 누적하고 빈 입력으로 이전 후보를 지우지 않습니다', async () => {
    const builder = await compile('@tailwind utilities;')
    builder.build(['flex'])

    const expanded = builder.build(['grid'])
    const unchanged = builder.build([])

    expect(expanded).toContain('display: flex;')
    expect(expanded).toContain('display: grid;')
    expect(unchanged).toBe(expanded)
  })

  it('유틸리티 삽입 위치가 없어도 명시적인 apply는 펼칩니다', async () => {
    const builder = await compile('.button { @apply flex; }')

    const css = builder.build(['grid'])

    expect(css).toContain('.button')
    expect(css).toContain('display: flex;')
    expect(css).not.toContain('display: grid;')
    expect(css).not.toContain('@apply')
  })

  it('서로 다른 테마의 빌더는 같은 후보의 해석 환경을 공유하지 않습니다', async () => {
    const first = await compile('@theme inline { --spacing: 1px; } @tailwind utilities;')
    const second = await compile('@theme inline { --spacing: 2px; } @tailwind utilities;')

    const outputs = [first.build(['p-4']), second.build(['p-4'])]

    expect(outputs[0]).toContain('padding: calc(1px * 4);')
    expect(outputs[1]).toContain('padding: calc(2px * 4);')
  })

  it('알 수 없는 후보가 함께 들어와도 정상 후보를 생성합니다', async () => {
    const builder = await compile('@tailwind utilities;')

    const css = builder.build(['flex', 'missing-utility', 'className'])

    expect(css).toContain('.flex {')
    expect(css).not.toContain('.missing-utility')
    expect(css).not.toContain('.className')
  })

  it('import가 요구한 스타일시트는 주입한 로더에서 읽습니다', async () => {
    const calls: Array<[string, string]> = []
    const builder = await compile('@import "tokens.css"; @tailwind utilities;', {
      base: '/book',
      loadStylesheet: async (id, base) => {
        calls.push([id, base])
        return { path: '/book/tokens.css', base: '/book', content: '@theme { --color-brand: red; }' }
      },
    })

    const css = builder.build(['bg-brand'])

    expect(calls).toEqual([['tokens.css', '/book']])
    expect(css).toContain('background-color: var(--color-brand);')
  })

  it('로더 없이 외부 스타일시트를 요구하면 준비 단계에서 실패합니다', async () => {
    await expect(compile('@import "tokens.css";')).rejects.toThrow()
  })
})
