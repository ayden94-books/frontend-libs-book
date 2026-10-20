import { compile, Polyfills } from 'tailwindcss'
import { describe, expect, it } from 'vitest'

describe('실제 Tailwind 후보 문법', () => {
  it('대괄호 안의 콜론은 바깥 변형을 나누지 않습니다', async () => {
    const builder = await compile('@tailwind utilities;', { polyfills: Polyfills.None })

    const css = builder.build(['hover:[&:nth-child(2)]:[color:rgb(1,2,3)]'])

    expect(css).toContain(':nth-child(2)')
    expect(css).toContain('@media (hover: hover)')
    expect(css).toContain('color: rgb(1,2,3);')
  })

  it.each(['p-[]', 'bg-red/50/20', 'hover::flex', '[color:red;display:none]', '!flex!'])('%s는 무효 후보이므로 선언을 만들지 않습니다', async (candidate) => {
    const builder = await compile('@theme { --spacing: 1px; --color-red: red; } @tailwind utilities;')

    const css = builder.build([candidate])

    expect(css).not.toContain('padding:')
    expect(css).not.toContain('background-color:')
    expect(css).not.toContain('display:')
    expect(css).not.toContain('color: red;')
  })

  it('접두사는 첫 번째 조각에 있어야 유틸리티가 생성됩니다', async () => {
    const builder = await compile('@theme prefix(tw) { --color-brand: red; } @tailwind utilities;')

    const css = builder.build(['flex', 'hover:tw:grid', 'tw:flex'])

    expect(css).toContain('.tw\\:flex {')
    expect(css).not.toContain('.flex {')
    expect(css).not.toContain('display: grid;')
  })

  it('슬래시는 폭의 분수와 색의 수정자로 각각 소비됩니다', async () => {
    const builder = await compile('@theme { --color-brand: red; } @tailwind utilities;', { polyfills: Polyfills.None })

    const css = builder.build(['w-1/2', 'bg-brand/50'])

    expect(css).toContain('width: calc(1 / 2 * 100%);')
    expect(css).toContain('background-color: color-mix(in oklab, var(--color-brand) 50%, transparent);')
  })

  it('임의 값의 밑줄은 공백으로 바꾸지만 URL과 변수 이름은 보존합니다', async () => {
    const builder = await compile('@tailwind utilities;')

    const css = builder.build(['[content:"a_b"]', 'bg-[url(my_image.png)]', 'bg-(--my_color)'])

    expect(css).toContain('content: "a b";')
    expect(css).toContain('background-image: url(my_image.png);')
    expect(css).toContain('background-color: var(--my_color);')
  })

  it('중요 표시의 앞뒤 표기는 각각 중요한 선언을 만듭니다', async () => {
    const builder = await compile('@tailwind utilities;')

    const css = builder.build(['!flex', 'grid!'])

    expect(css).toContain('display: flex !important;')
    expect(css).toContain('display: grid !important;')
  })
})
