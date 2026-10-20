import { compile, Polyfills } from 'tailwindcss'
import { describe, expect, it } from 'vitest'

describe('실제 Tailwind 지시문의 정의와 사용', () => {
  it('앞에서 적용한 이름도 뒤의 정의와 그 의존성을 먼저 해결합니다', async () => {
    const builder = await compile('.button { @apply badge; } @utility badge { @apply base; color: red; } @utility base { @apply flex; }')

    const css = builder.build([])

    expect(css).toContain('.button {')
    expect(css).toContain('display: flex;')
    expect(css).toContain('color: red;')
    expect(css).not.toContain('@utility')
    expect(css).not.toContain('@apply')
  })

  it('완료된 기반 정의를 여러 유틸리티가 공유해도 순환으로 오해하지 않습니다', async () => {
    const builder = await compile('@utility base { display: flex; } @utility first { @apply base; color: red; } @utility second { @apply base; color: blue; } @tailwind utilities;')

    const css = builder.build(['first', 'second'])

    expect(css.match(/display: flex;/g)).toHaveLength(2)
    expect(css).toContain('color: red;')
    expect(css).toContain('color: blue;')
  })

  it('서로를 적용하는 정의는 준비 단계에서 순환을 보고합니다', async () => {
    await expect(compile('@utility a { @apply b; } @utility b { @apply a; }')).rejects.toThrow(/circular/i)
  })

  it('명시적인 apply의 무효 이름은 일반 후보와 달리 오류입니다', async () => {
    await expect(compile('.button { @apply absent; }')).rejects.toThrow()
  })

  it.each([
    '.button { @utility badge { color: red; } }',
    '@utility badge {}',
    '@keyframes turn { to { @apply flex; } }',
    '@source unquoted;',
  ])('잘못된 정의 위치나 지시문 구조는 실패합니다: %s', async (input) => {
    await expect(compile(input)).rejects.toThrow()
  })

  it('사용자 유틸리티의 중요 표시와 변형은 다른 후보를 오염시키지 않습니다', async () => {
    const builder = await compile('@utility badge { display: flex; } @tailwind utilities;')

    const css = builder.build(['badge!', 'badge', 'hover:badge'])

    expect(css).toMatch(/\.badge \{\s+display: flex;/)
    expect(css).toContain('display: flex !important;')
    expect(css).toContain('@media (hover: hover)')
  })

  it('함수형 정의는 숫자와 임의 값을 해석하고 미소비 수정자는 거절합니다', async () => {
    const builder = await compile('@utility tab-size-* { tab-size: --value(integer); tab-size: --value([integer]); } @tailwind utilities;')

    const css = builder.build(['tab-size-4', 'tab-size-[7]', 'tab-size-4/2'])

    expect(css).toContain('tab-size: 4;')
    expect(css).toContain('tab-size: 7;')
    expect(css.match(/tab-size: 4;/g)).toHaveLength(1)
    expect(css).not.toContain('--value(')
  })

  it('사용자 변형 정의는 클래스 변형과 명시적 variant에 모두 쓰입니다', async () => {
    const builder = await compile('@custom-variant hocus (&:hover, &:focus); .button { @variant hocus { color: red; } } @tailwind utilities;', { polyfills: Polyfills.None })

    const css = builder.build(['hocus:flex'])

    expect(css).toContain('.button:hover')
    expect(css).toContain('.button:focus')
    expect(css).toContain('display: flex;')
    expect(css).not.toContain('@custom-variant')
    expect(css).not.toContain('@variant')
  })

  it('인라인 후보는 빈 빌드에도 생성되고 제외 후보는 직접 넣어도 생성되지 않습니다', async () => {
    const builder = await compile('@source inline("flex grid"); @source not inline("grid"); @tailwind utilities;')

    const first = builder.build([])
    const second = builder.build(['grid'])

    expect(first).toContain('display: flex;')
    expect(second).not.toContain('display: grid;')
    expect(second).toBe(first)
  })

  it('경로형 source는 기준 경로와 패턴을 반환합니다', async () => {
    const builder = await compile('@source "./components"; @tailwind utilities;', { base: '/book' })

    const sources = builder.sources

    expect(sources).toEqual([{ base: '/book', pattern: './components', negated: false }])
  })

  it('대시 이름만 쓰는 apply는 보존하고 유틸리티와 섞으면 거절합니다', async () => {
    const builder = await compile('.button { @apply --card; }')

    const css = builder.build([])

    expect(css).toContain('@apply --card;')
    await expect(compile('.button { @apply --card flex; }')).rejects.toThrow()
  })

  it('전역 중요 정책은 apply에서 강제하지 않지만 후보의 중요 표시는 남깁니다', async () => {
    const builder = await compile('@media important { @tailwind utilities; } .a { @apply flex; } .b { @apply grid!; }')

    const css = builder.build([])

    expect(css).toMatch(/\.a \{\s+display: flex;/)
    expect(css).toContain('display: grid !important;')
  })
})
