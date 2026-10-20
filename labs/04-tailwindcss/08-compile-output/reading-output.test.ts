import { compile, Polyfills } from 'tailwindcss'
import { describe, expect, it } from 'vitest'

describe('실제 Tailwind 출력 순서와 캐시 경계', () => {
  it('같은 후보 집합의 순서를 뒤집어도 전체 CSS는 같습니다', async () => {
    const input = '@theme { --spacing: 1px; --color-brand: red; --breakpoint-md: 48rem; } @tailwind utilities;'
    const candidates = ['hover:p-4', 'px-4', 'p-4', 'bg-brand', 'flex', 'md:flex']
    const first = await compile(input, { polyfills: Polyfills.None })
    const second = await compile(input, { polyfills: Polyfills.None })

    const outputs = [first.build(candidates), second.build(candidates.toReversed())]

    expect(outputs[0]).toBe(outputs[1])
  })

  it('속성 순서가 같은 규칙은 선언이 많은 쪽을 먼저 둡니다', async () => {
    const builder = await compile('@utility many { color: red; color: blue; } @utility single { color: green; } @tailwind utilities;')

    const css = builder.build(['single', 'many'])

    expect(css.indexOf('.many {')).toBeGreaterThanOrEqual(0)
    expect(css.indexOf('.many {')).toBeLessThan(css.indexOf('.single {'))
  })

  it('이름 비교는 같은 속성의 숫자 구간을 숫자로 정렬합니다', async () => {
    const builder = await compile('@theme { --spacing: 1px; } @tailwind utilities;')

    const css = builder.build(['p-10', 'p-2'])

    expect(css.indexOf('.p-2 {')).toBeGreaterThanOrEqual(0)
    expect(css.indexOf('.p-2 {')).toBeLessThan(css.indexOf('.p-10 {'))
  })

  it('내부 정렬 힌트는 사용하고 최종 CSS에서는 제거합니다', async () => {
    const builder = await compile('@theme { --spacing: 1px; } @tailwind utilities;')

    const css = builder.build(['size-4'])

    expect(css).toContain('width: calc(var(--spacing) * 4);')
    expect(css).toContain('height: calc(var(--spacing) * 4);')
    expect(css).not.toContain('--tw-sort')
  })

  it('중요 표시 후보가 일반 후보의 선언을 오염시키지 않습니다', async () => {
    const builder = await compile('@tailwind utilities;')

    const css = builder.build(['flex!', 'flex'])

    expect(css).toMatch(/\.flex \{\s+display: flex;/)
    expect(css).toContain('display: flex !important;')
  })

  it('무효 후보를 반복해도 출력을 바꾸지 않고 새 환경에서는 다시 해석합니다', async () => {
    const empty = await compile('@tailwind utilities;')
    const themed = await compile('@theme { --color-brand: red; } @tailwind utilities;')
    const before = empty.build(['bg-brand'])

    const repeated = empty.build(['bg-brand'])
    const fresh = themed.build(['bg-brand'])

    expect(repeated).toBe(before)
    expect(repeated).not.toContain('background-color:')
    expect(fresh).toContain('background-color: var(--color-brand);')
  })

  it('같은 후보와 빈 목록은 이미 만들어진 출력을 유지합니다', async () => {
    const builder = await compile('@tailwind utilities;')
    const first = builder.build(['flex'])

    const repeated = builder.build(['flex', 'flex'])
    const empty = builder.build([])

    expect(repeated).toBe(first)
    expect(empty).toBe(first)
  })
})
