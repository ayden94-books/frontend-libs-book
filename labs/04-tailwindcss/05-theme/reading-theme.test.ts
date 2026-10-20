import { compile } from 'tailwindcss'
import { describe, expect, it } from 'vitest'

describe('실제 Tailwind 테마 정책', () => {
  it('일반 테마는 변수를 참조하고 인라인 테마는 원래 값을 직접 사용합니다', async () => {
    const normal = await compile('@theme { --color-brand: var(--brand-source); } @tailwind utilities;')
    const inline = await compile('@theme inline { --color-brand: var(--brand-source); } @tailwind utilities;')

    const outputs = [normal.build(['bg-brand']), inline.build(['bg-brand'])]

    expect(outputs[0]).toContain('background-color: var(--color-brand);')
    expect(outputs[1]).toContain('background-color: var(--brand-source);')
  })

  it('참조 테마는 변수 선언 없이 fallback을 가진 참조를 만듭니다', async () => {
    const builder = await compile('@theme reference { --color-brand: red; } @tailwind utilities;')

    const css = builder.build(['bg-brand'])

    expect(css).toContain('background-color: var(--color-brand, red);')
    expect(css).not.toContain('--color-brand:')
  })

  it('뒤에 있는 기본 테마 값은 앞의 명시적인 값을 덮지 않습니다', async () => {
    const builder = await compile('@theme { --color-brand: red; } @theme default { --color-brand: blue; } @tailwind utilities;')

    const css = builder.build(['bg-brand'])

    expect(css).toContain('--color-brand: red;')
    expect(css).not.toContain('--color-brand: blue;')
  })

  it('네임스페이스를 초기화하면 이전 이름은 사라지고 이후 등록만 남습니다', async () => {
    const builder = await compile('@theme { --color-old: red; --color-*: initial; --color-new: blue; } @tailwind utilities;')

    const css = builder.build(['bg-old', 'bg-new'])

    expect(css).not.toContain('.bg-old')
    expect(css).toContain('.bg-new')
    expect(css).toContain('--color-new: blue;')
  })

  it('사용하지 않은 일반 변수는 제거하지만 정적 변수는 남깁니다', async () => {
    const normal = await compile('@theme { --color-unused: blue; } @tailwind utilities;')
    const fixed = await compile('@theme static { --color-unused: blue; } @tailwind utilities;')

    const outputs = [normal.build([]), fixed.build([])]

    expect(outputs[0]).not.toContain('--color-unused:')
    expect(outputs[1]).toContain('--color-unused: blue;')
  })

  it('사용된 테마 변수가 의존하는 기본 변수도 남깁니다', async () => {
    const builder = await compile('@theme { --color-base: red; --color-brand: var(--color-base); --color-unused: blue; } @tailwind utilities;')

    const css = builder.build(['bg-brand'])

    expect(css).toContain('--color-base: red;')
    expect(css).toContain('--color-brand: var(--color-base);')
    expect(css).not.toContain('--color-unused:')
  })

  it('글자 크기와 그 토큰에 연결된 줄 높이를 함께 해석합니다', async () => {
    const builder = await compile('@theme { --text-note: 13px; --text-note--line-height: 1.4; } @tailwind utilities;')

    const css = builder.build(['text-note'])

    expect(css).toContain('font-size: var(--text-note);')
    expect(css).toContain('var(--text-note--line-height)')
  })

  it('와일드카드 네임스페이스에는 초기화 이외의 값을 허용하지 않습니다', async () => {
    await expect(compile('@theme { --color-*: red; }')).rejects.toThrow()
  })
})
