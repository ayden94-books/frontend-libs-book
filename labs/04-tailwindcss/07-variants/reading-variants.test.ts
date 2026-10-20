import { compile, Polyfills } from 'tailwindcss'
import { describe, expect, it } from 'vitest'

describe('실제 Tailwind 변형의 조건과 합성', () => {
  it('hover는 상태 선택자와 hover 미디어 조건을 함께 만듭니다', async () => {
    const builder = await compile('@tailwind utilities;', { polyfills: Polyfills.None })

    const css = builder.build(['hover:flex'])

    expect(css).toContain('@media (hover: hover)')
    expect(css).toContain('.hover\\:flex:hover')
    expect(css).toContain('display: flex;')
  })

  it('오른쪽 중단점 변형이 먼저 적용되어 hover 조건 안에 들어갑니다', async () => {
    const builder = await compile('@theme { --breakpoint-md: 48rem; } @tailwind utilities;')

    const css = builder.build(['hover:md:flex'])

    expect(css).toMatch(/@media \(hover: hover\) \{\s+@media \(width >= 48rem\)/)
    expect(css).toContain('display: flex;')
  })

  it('group은 자기 상태만 변환하고 안쪽 후손 선택자를 보존합니다', async () => {
    const builder = await compile('@tailwind utilities;')

    const css = builder.build(['group-hover:[&_p]:flex'])

    expect(css).toContain(':is(:where(.group):hover *) p {')
    expect(css).toContain('@media (hover: hover)')
  })

  it('상대 선택자는 단독 변형으로 거절하지만 has의 안쪽에서는 허용합니다', async () => {
    const invalid = await compile('@tailwind utilities;')
    const valid = await compile('@tailwind utilities;')

    const outputs = [invalid.build(['[>img]:flex']), valid.build(['has-[>img]:flex'])]

    expect(outputs[0]).not.toContain('display: flex;')
    expect(outputs[1]).toMatch(/:has\(\s*>\s*img\)/)
    expect(outputs[1]).toContain('display: flex;')
  })

  it('group과 미디어 전용 변형의 호환되지 않는 조합은 선언을 만들지 않습니다', async () => {
    const builder = await compile('@theme { --breakpoint-md: 48rem; } @tailwind utilities;')

    const css = builder.build(['group-md:flex'])

    expect(css).not.toContain('display: flex;')
  })

  it('중단점은 테마나 후보의 입력 순서가 아니라 크기 그룹의 순서를 따릅니다', async () => {
    const input = '@theme { --breakpoint-lg: 64rem; --breakpoint-sm: 40rem; } @tailwind utilities;'
    const first = await compile(input)
    const second = await compile(input)

    const outputs = [first.build(['lg:flex', 'sm:flex']), second.build(['sm:flex', 'lg:flex'])]

    expect(outputs[0]).toBe(outputs[1])
    expect(outputs[0].indexOf('(width >= 40rem)')).toBeLessThan(outputs[0].indexOf('(width >= 64rem)'))
  })

  it('max 변형의 같은 단위 값은 큰 값부터 배치합니다', async () => {
    const builder = await compile('@tailwind utilities;')

    const css = builder.build(['max-[40rem]:flex', 'max-[60rem]:flex'])

    expect(css.indexOf('(width < 60rem)')).toBeGreaterThanOrEqual(0)
    expect(css.indexOf('(width < 60rem)')).toBeLessThan(css.indexOf('(width < 40rem)'))
  })
})
