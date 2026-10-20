import { compile, Polyfills } from 'tailwindcss'
import { describe, expect, it } from 'vitest'

describe('실제 Tailwind 유틸리티 값 해석', () => {
  it('고정 유틸리티와 픽셀 간격은 테마가 없어도 생성됩니다', async () => {
    const builder = await compile('@tailwind utilities;')

    const css = builder.build(['flex', 'p-px', 'p-4'])

    expect(css).toContain('display: flex;')
    expect(css).toContain('padding: 1px;')
    expect(css).not.toContain('.p-4')
  })

  it('패딩 전용 토큰은 공통 간격 토큰과 숫자 배수보다 우선합니다', async () => {
    const builder = await compile('@theme { --spacing: 1px; --spacing-4: 5px; --padding-4: 9px; } @tailwind utilities;')

    const css = builder.build(['p-4', 'm-4'])

    expect(css).toContain('padding: var(--padding-4);')
    expect(css).toContain('margin: var(--spacing-4);')
  })

  it('간격의 0과 1은 길이 영과 기준 변수로 줄입니다', async () => {
    const builder = await compile('@theme { --spacing: 1px; } @tailwind utilities;')

    const css = builder.build(['p-0', 'p-1', 'p-4'])

    expect(css).toContain('padding: 0px;')
    expect(css).toContain('padding: var(--spacing);')
    expect(css).toContain('padding: calc(var(--spacing) * 4);')
  })

  it('임의 길이는 테마 없이도 해당 속성의 값으로 사용합니다', async () => {
    const builder = await compile('@tailwind utilities;')

    const css = builder.build(['p-[23px]', 'w-[17px]'])

    expect(css).toContain('padding: 23px;')
    expect(css).toContain('width: 17px;')
  })

  it('마진은 음수를 지원하지만 패딩 음수와 미소비 수정자는 거절합니다', async () => {
    const builder = await compile('@theme { --spacing: 1px; } @tailwind utilities;')

    const css = builder.build(['-m-4', '-p-4', 'p-4/50', 'p-0.3'])

    expect(css).toContain('margin: calc(var(--spacing) * -4);')
    expect(css).not.toContain('padding:')
  })

  it('간격 배수는 사분의 일 단위를 허용합니다', async () => {
    const builder = await compile('@theme { --spacing: 1px; } @tailwind utilities;')

    const css = builder.build(['p-0.25'])

    expect(css).toContain('padding: calc(var(--spacing) * 0.25);')
  })

  it('색의 특별 값은 테마 조회 없이 의미를 가지며 백 퍼센트는 혼합하지 않습니다', async () => {
    const builder = await compile('@tailwind utilities;', { polyfills: Polyfills.None })

    const css = builder.build(['bg-current', 'text-transparent', 'bg-[red]/100'])

    expect(css).toContain('background-color: currentcolor;')
    expect(css).toContain('color: transparent;')
    expect(css).toContain('background-color: red;')
    expect(css).not.toContain('color-mix(')
  })

  it('이름 붙은 불투명도와 임의 숫자는 같은 비율로 해석됩니다', async () => {
    const builder = await compile('@theme { --color-brand: red; } @tailwind utilities;', { polyfills: Polyfills.None })

    const css = builder.build(['bg-brand/50', 'bg-brand/[0.5]'])

    expect(css.match(/background-color: color-mix\(in oklab, var\(--color-brand\) 50%, transparent\);/g)).toHaveLength(2)
  })
})
