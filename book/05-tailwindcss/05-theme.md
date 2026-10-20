# 5장. 테마는 값뿐 아니라 값을 쓰는 방법을 저장합니다

`bg-brand`를 만들었는데 어떤 때는 `var(--color-brand)`가 나오고, 어떤 때는 색 값 자체가 나옵니다. 이 차이만 보면 출력 최적화의 결과라고 생각하기 쉽습니다. 그러나 `theme.ts`를 읽어 보니 결정은 훨씬 앞에서 내려집니다. 테마의 각 항목은 값만 저장하는 것이 아니라, 그 값을 참조할지 직접 넣을지, 기본값으로 취급할지, 출력에 남길지도 함께 기록하고 있었습니다.

앞 장에서 후보는 루트와 이름 붙은 값으로 나뉘었습니다. 이제 그 짧은 이름을 실제 값으로 연결해야 합니다. `brand`라는 이름 하나만으로는 부족합니다. 색을 찾는지 간격을 찾는지 알아야 하고, 찾은 결과를 어떤 형태로 CSS에 넣을지도 정해야 합니다. 이 장에서는 등록에서 조회, 변수 사용 추적까지 원본의 테마를 따라갑니다.

## Map의 값이 문자열 하나가 아닙니다

`Theme`의 시작은 익숙한 `Map`이지만, 저장된 값의 모양을 보면 단순한 색상표가 아니라는 것을 알 수 있습니다.

```ts
// =======================
// 예제 5.1: 값과 옵션과 출처를 함께 가진 테마 (packages/tailwindcss/src/theme.ts 41~54행)
// =======================
export class Theme {
  public prefix: string | null = null

  constructor(
    private values = new Map<
      string,
      {
        value: string
        options: ThemeOptions
        src: Declaration['src']
      }
    >(),
    private keyframes = new Set<AtRule>([]),
  ) {}
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/theme.ts#L41-L54)

키는 `--color-brand` 같은 이름이고, 항목에는 `value`, `options`, `src`가 있습니다. 값 자체가 같더라도 옵션이 다르면 조회 결과나 출력 여부가 달라질 수 있습니다. 따라서 문자열 값이 같다는 이유로 두 항목이 같은 의미라고 단정할 수 없습니다. 저장소가 유지하는 계약은 값 이상의 정보에 달려 있습니다.

`src`는 원래 선언의 위치입니다. 테마 변수가 나중에 한 곳으로 모여 출력되어도 어디에서 정의되었는지 연결할 수 있습니다. 값의 출처를 버렸다가 오류나 소스 맵을 만들 때 다시 찾는 대신, 처음 등록할 때 함께 전달합니다. 컴파일 과정에서 위치가 바뀌는 자료일수록 출처를 일찍 보존하는 편이 낫습니다.

`keyframes`는 별도 집합입니다. 테마 안에 들어온 애니메이션 규칙을 문자열 값과 같은 맵에 억지로 넣지 않습니다. 변수는 이름과 값을 조회하고, 키프레임은 규칙 트리로 보관해 나중에 출력합니다. 같은 지시문 안에서 발견했다고 모두 같은 종류의 자료가 되는 것은 아닙니다.

`prefix`는 값 항목마다 중복 저장하지 않고 테마 전체의 상태로 둡니다. 내부 키를 그대로 유지하면서 외부에 내보낼 이름을 바꾸는 데 사용합니다. 앞 장의 후보 접두사 검사와 같은 환경에 연결된 설정입니다. 클래스 이름의 접두사와 변수 이름의 접두사가 따로 놀지 않도록 같은 테마 객체를 통해 연결됩니다.

## 옵션은 서로 배타적인 종류가 아닙니다

테마 옵션은 문자열 하나를 고르는 열거형이 아니라 비트 조합입니다.

```ts
// =======================
// 예제 5.2: 함께 설정할 수 있는 테마 옵션 (packages/tailwindcss/src/theme.ts 4~12행)
// =======================
export const enum ThemeOptions {
  NONE = 0,
  INLINE = 1 << 0,
  REFERENCE = 1 << 1,
  DEFAULT = 1 << 2,

  STATIC = 1 << 3,
  USED = 1 << 4,
}
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/theme.ts#L4-L12)

**비트 플래그(bit flag)**는 여러 독립적인 성질을 한 값에 함께 기록할 때 사용합니다. `INLINE`은 조회 결과의 형태와 관계가 있고, `DEFAULT`는 기존 값과의 우선 관계에 쓰이며, `USED`는 사용 추적에 쓰입니다. 이 성질들은 같은 질문에 대한 답이 아니므로 하나만 고르도록 제한할 필요가 없습니다.

중요한 것은 숫자를 외우는 일이 아니라 각 옵션을 누가 읽는지 찾는 일입니다. `DEFAULT`는 `add`가, `INLINE`은 `resolve`가, `REFERENCE`는 변수 참조와 최종 출력이, `STATIC`과 `USED`는 유지 여부 판단이 사용합니다. 옵션을 한곳에 정의해도 의미가 실현되는 지점은 여러 단계에 나뉘어 있습니다.

`USED`는 사용자가 선언문에 적는 옵션과도 성격이 다릅니다. 후보를 생성하거나 외부 CSS 변수 사용을 발견한 뒤 내부에서 붙는 상태입니다. 처음 등록할 때 완성되는 정보와 빌드 중에 추가되는 정보가 같은 항목에 함께 있습니다. 그러므로 테마를 무조건 불변의 설정 사전이라고 생각하면 사용 추적의 변화가 보이지 않습니다.

반대로 테마 값의 의미를 빌드 중 아무 때나 바꾸어도 된다는 뜻은 아닙니다. 후보 캐시는 그 테마와 함께 만들어진 디자인 시스템 안에 있습니다. 사용했다는 표시를 늘리는 일과 색이나 간격의 정의를 바꾸는 일은 다른 변경입니다. 1장에서 본 환경의 수명 구분을 여기에서도 유지해야 합니다.

## default는 나중에 적었다고 이기지 않습니다

등록 함수 `add`는 먼저 와일드카드 삭제를 처리하고, 다음으로 기본값 우선순위를 확인합니다. 여기서는 뒤쪽의 짧은 분기를 먼저 읽겠습니다.

```ts
// =======================
// 예제 5.3: 명시적인 값을 기본값으로 덮지 않기 (packages/tailwindcss/src/theme.ts 76~86행)
// =======================
    if (options & ThemeOptions.DEFAULT) {
      let existing = this.values.get(key)
      if (existing && !(existing.options & ThemeOptions.DEFAULT)) return
    }

    if (value === 'initial') {
      this.values.delete(key)
    } else {
      this.values.set(key, { value, options, src })
    }
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/theme.ts#L76-L86)

새 값에 `DEFAULT`가 붙었고 기존 값에는 그 옵션이 없다면, 함수는 그대로 반환합니다. 기본값은 명시적인 값을 덮지 못합니다. 단순히 마지막 선언이 이긴다는 맵 갱신 규칙보다 한 단계 더 강한 정책입니다. 기본 테마와 사용자가 정한 값을 합칠 때 로딩 순서만으로 의도가 사라지지 않게 합니다.

기존 항목도 기본값이라면 뒤의 기본값이 갱신될 수 있고, 새 항목이 일반 값이라면 그대로 저장됩니다. 여기에서 우선순위는 값의 내용이 아니라 등록 당시의 옵션으로 판단합니다. 색 문자열이 같아도 '이 값을 사용자가 직접 정했는가'라는 역할이 달라질 수 있습니다. 값만 보관했다면 나중에 이 구분을 복원할 수 없습니다.

실제 패키지 테스트에서는 먼저 일반 테마에 `--color-brand`를 넣고, 뒤의 `@theme default`에 다른 값을 넣습니다. `bg-brand`의 참조가 가리키는 변수 값은 앞의 명시적인 값이어야 합니다. 이 한 사례만으로도 선언 순서와 기본값 정책이 다르다는 점을 실행으로 확인할 수 있습니다.

이 패턴은 테마에만 쓰이는 요령이 아닙니다. 설정 파일, 환경별 기본값, 명령행 옵션을 합칠 때도 값의 출처나 우선순위가 필요합니다. 덮어쓰기 전에 우선순위 정보를 함께 보관하면 '나중에 실행된 코드가 무조건 이긴다'는 우연에 기대지 않을 수 있습니다. 원본의 항목 구조가 정책을 가능하게 한 셈입니다.

## initial은 여기에서 삭제 명령입니다

일반 CSS에서 익숙한 `initial`도 테마 등록 안에서는 특별한 의미를 갖습니다. 원본의 `add`는 그 값을 저장하기보다 항목을 제거합니다. 와일드카드 이름과 함께 쓰면 한 네임스페이스를 비울 수 있습니다.

```ts
// =======================
// 예제 5.4: 네임스페이스와 전체 테마를 비우는 등록 경로 (packages/tailwindcss/src/theme.ts 60~74행)
// =======================
  add(key: string, value: string, options = ThemeOptions.NONE, src?: Declaration['src']): void {
    if (key.endsWith('-*')) {
      if (value !== 'initial') {
        throw new Error(`Invalid theme value \`${value}\` for namespace \`${key}\``)
      }
      if (key === '--*') {
        this.values.clear()
      } else {
        this.clearNamespace(
          key.slice(0, -2),
          // `--${key}-*: initial;` should clear _all_ theme values
          ThemeOptions.NONE,
        )
      }
    }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/theme.ts#L60-L74)

`--color-*: initial`은 별표가 붙은 CSS 변수를 하나 만드는 것이 아닙니다. 해당 이름 공간을 비우라는 컴파일 단계의 지시입니다. `--*: initial`은 맵 전체를 비웁니다. 와일드카드에 다른 값을 주면 오류를 내므로, 삭제 구문과 일반 값 선언을 같은 방식으로 느슨하게 처리하지 않습니다.

그 뒤 `value === 'initial'`이면 개별 키도 삭제합니다. 따라서 테마에서 지운 이름을 사용하는 후보는 조회 결과를 얻지 못할 수 있습니다. `bg-old`가 파싱은 되지만 생성되지 않는 상황이 여기에서 만들어집니다. 삭제는 출력 CSS 변수 하나를 숨기는 일만이 아니라 클래스 이름의 해석 환경을 바꾸는 일입니다.

이 처리는 보통 CSS의 계단식 우선순위와 별개로, 컴파일러가 테마를 수집하는 순서에서 일어납니다. 먼저 색들을 넣고 네임스페이스를 지운 다음 새 색을 넣으면 최종 맵에는 새 등록이 남습니다. 브라우저에 여러 `@theme` 블록을 보내 나중에 판단시키는 구조가 아닙니다. 지시문을 소비하는 시점에 이름 공간이 정리됩니다.

실습에서는 작은 테마에 이전 색과 삭제 구문, 새 색을 차례로 넣고 실제 패키지를 빌드합니다. 새 이름은 선언을 만들고 지워진 이름은 만들지 않아야 합니다. 기본 테마 전체를 불러오지 않는 이유가 여기에서도 드러납니다. 어떤 값이 어디서 들어왔는지 분명해야 삭제의 영향을 정확히 관찰할 수 있습니다.

## 네임스페이스는 단순한 startsWith가 아닙니다

**네임스페이스(namespace)**는 같은 짧은 값을 어떤 종류의 토큰에서 찾을지 정하는 이름 공간입니다. `brand`를 색으로 찾을 때와 간격으로 찾을 때의 전체 키는 다릅니다. 그런데 CSS 변수 이름에는 접두사가 겹치는 경우가 있습니다. `--font`와 `--font-weight`를 모두 단순한 같은 이름 공간으로 보면 안 됩니다.

원본은 겹치는 접두사를 제외하는 표를 갖고 있습니다.

```ts
// =======================
// 예제 5.5: 겹치는 테마 접두사에서 다른 의미를 제외 (packages/tailwindcss/src/theme.ts 14~39행)
// =======================
// In the future we may want to replace this with just a `Set` of known theme
// keys and let the computer sort out which keys should ignored which other keys
// based on overlapping prefixes.
const ignoredThemeKeyMap = new Map([
  ['--font', ['--font-weight', '--font-size']],
  ['--inset', ['--inset-shadow', '--inset-ring']],
  [
    '--text',
    [
      '--text-color',
      '--text-decoration-color',
      '--text-decoration-thickness',
      '--text-indent',
      '--text-shadow',
      '--text-underline-offset',
    ],
  ],
  ['--grid-column', ['--grid-column-start', '--grid-column-end']],
  ['--grid-row', ['--grid-row-start', '--grid-row-end']],
])

function isIgnoredThemeKey(themeKey: ThemeKey, namespace: ThemeKey) {
  return (ignoredThemeKeyMap.get(namespace) ?? []).some(
    (ignoredThemeKey) => themeKey === ignoredThemeKey || themeKey.startsWith(`${ignoredThemeKey}-`),
  )
}
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/theme.ts#L14-L39)

`--text`를 읽을 때 `--text-color`나 `--text-shadow` 같은 이름까지 동일한 텍스트 크기 계열로 취급하지 않도록 구분합니다. 이 표가 있다는 것은 이름의 문자열 접두사만으로 의미 관계를 완전히 알 수 없다는 뜻입니다. 겉으로는 비슷한 이름이지만 실제로는 서로 다른 기능이 소비합니다.

주석에는 언젠가 알려진 키 집합으로 이 관계를 처리할 수 있다는 생각도 적혀 있습니다. 현재 구현은 명시적인 예외 표를 선택했습니다. 이 주석을 근거로 아직 다른 구조로 바뀌었다고 말할 수는 없지만, 저자가 어떤 중복과 확장 문제를 의식했는지는 읽을 수 있습니다. 현재 동작과 미래 아이디어를 구분하며 주석을 읽는 것이 중요합니다.

`keysInNamespaces`는 자동 완성 등에 필요한 짧은 이름을 모읍니다. 네임스페이스 접두사를 제거하고, 중첩 부가 변수처럼 두 번의 하이픈으로 이어진 이름은 별도로 걸러 냅니다. `--text-sm--line-height`를 독립적인 `text-sm--line-height` 후보처럼 제안하지 않으려는 구조입니다. 값을 조회하는 API와 제안 목록을 만드는 API는 같은 맵을 다른 관점으로 읽습니다.

이 차이를 모르고 '테마 키를 전부 순회해 클래스 이름으로 만들면 된다'고 생각하면 부가 정보까지 독립 유틸리티처럼 노출할 수 있습니다. 저장소의 모든 항목이 같은 방식으로 외부에 공개되는 것은 아닙니다. 어떤 소비자가 어떤 이름을 요구하는지를 함께 읽어야 이름 공간의 의미가 완성됩니다.

## 조회 순서는 호출자가 정합니다

값을 찾는 핵심은 `#resolveKey`입니다. 이 함수는 하나의 네임스페이스가 아니라 배열을 받습니다.

```ts
// =======================
// 예제 5.6: 여러 이름 공간에서 첫 번째로 맞는 키 찾기 (packages/tailwindcss/src/theme.ts 168~191행)
// =======================
  #resolveKey(candidateValue: string | null, themeKeys: ThemeKey[]): string | null {
    for (let namespace of themeKeys) {
      let themeKey =
        candidateValue !== null ? (`${namespace}-${candidateValue}` as ThemeKey) : namespace

      if (!this.values.has(themeKey)) {
        // If the exact theme key is not found, we might be trying to resolve a key containing a dot
        // that was registered with an underscore instead:
        if (candidateValue !== null && candidateValue.includes('.')) {
          themeKey = `${namespace}-${candidateValue.replaceAll('.', '_')}` as ThemeKey

          if (!this.values.has(themeKey)) continue
        } else {
          continue
        }
      }

      if (isIgnoredThemeKey(themeKey, namespace)) continue

      return themeKey
    }

    return null
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/theme.ts#L168-L191)

후보 값이 있으면 네임스페이스와 하이픈으로 이어 붙이고, `null`이면 네임스페이스 자체를 키로 사용합니다. `--spacing`처럼 기본 단위 하나를 찾는 경우와 `--spacing-large`처럼 이름 붙은 값을 찾는 경우를 같은 함수로 표현합니다. `null`은 실수로 빠진 값만이 아니라 기본 키를 요청하는 명시적인 상태입니다.

네임스페이스 배열은 우선순위를 가집니다. 예를 들어 패딩 유틸리티가 `['--padding', '--spacing']`을 넘기면 패딩 전용 값을 먼저 보고 일반 간격 값을 봅니다. 테마 자체가 모든 유틸리티의 우선순위를 하드코딩하지 않습니다. 어떤 값이 더 구체적인지는 그 기능을 아는 호출자가 지정합니다.

정확한 키가 없고 후보 값에 점이 있으면 밑줄로 바꾼 키를 한 번 더 찾습니다. 원본 주석은 과거에 점을 밑줄로 등록하던 표기를 설명합니다. 중요한 순서는 정확한 키를 먼저 찾는다는 것입니다. 호환 표기를 지원한다고 새 표기의 값을 뒤로 밀지 않습니다. 호환 분기가 일반 경로를 가리지 않도록 배치되어 있습니다.

찾은 키가 제외해야 할 접두사 관계에 해당하면 다음 네임스페이스로 넘어갑니다. 결과가 없으면 `null`입니다. 빈 문자열이나 임의의 기본 색으로 바꾸지 않으므로, 호출자는 '값이 없다'는 사실을 받아 그 후보를 생성하지 않을 수 있습니다. 없는 토큰을 조용히 대체하는 정책은 이 조회 함수에 들어 있지 않습니다.

## 같은 키를 찾아도 반환 형태는 다릅니다

키를 찾은 다음 값으로 돌려주는 `resolve`는 옵션을 확인합니다. 여기에서 장을 열었던 두 출력의 차이가 생깁니다.

```ts
// =======================
// 예제 5.7: inline이면 값을, 아니면 변수 참조를 반환 (packages/tailwindcss/src/theme.ts 219~243행)
// =======================
  resolve(
    candidateValue: string | null,
    themeKeys: ThemeKey[],
    options: ThemeOptions = ThemeOptions.NONE,
  ): string | null {
    let themeKey = this.#resolveKey(candidateValue, themeKeys)

    if (!themeKey) return null

    let value = this.values.get(themeKey)!

    if ((options | value.options) & ThemeOptions.INLINE) {
      return value.value
    }

    return this.#var(themeKey)
  }

  resolveValue(candidateValue: string | null, themeKeys: ThemeKey[]): string | null {
    let themeKey = this.#resolveKey(candidateValue, themeKeys)

    if (!themeKey) return null

    return this.values.get(themeKey)!.value
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/theme.ts#L219-L243)

호출 옵션이나 저장된 옵션 중 하나라도 `INLINE`이면 `value.value`를 그대로 반환합니다. 그렇지 않으면 `#var`로 갑니다. 따라서 `@theme inline`의 핵심은 모든 변수 선언을 무조건 지우는 명령이라기보다, 그 토큰을 사용하는 선언에 값을 직접 넣는 조회 정책입니다. 변수 출력 여부는 사용 추적과 최적화 단계까지 연결해서 봐야 합니다.

일반 `@theme`에 `--color-brand: red`를 등록하면 `bg-brand`는 보통 `var(--color-brand)`를 사용합니다. `inline`으로 등록하면 생성된 배경색 선언에 `red`가 들어갑니다. 두 결과가 지금은 같은 색을 보여도 CSS 변수 참조를 남겼는지에 따라 이후 계산의 연결 구조가 다릅니다. 문자열이 조금 짧아지는 최적화로만 설명할 수 없는 이유입니다.

값 자체가 `var(--brand-source)`라면 차이는 더 분명합니다. 일반 테마는 중간 변수 `--color-brand`를 거쳐 참조하고, 인라인 테마는 사용하는 선언에서 원래 참조를 직접 사용합니다. 어느 위치에서 어떤 변수를 참조하게 만드는지가 바뀝니다. 이 장의 테스트는 두 출력 문자열의 참조 경로를 확인하며, 브라우저의 모든 상속 상황을 추측해서 대신 설명하지 않습니다.

`resolveValue`는 같은 키 탐색을 사용하지만 원시 값을 바로 반환합니다. 중단점처럼 미디어 조건을 만들 때는 테마 변수 참조보다 설정된 값을 알아야 하는 경우가 있습니다. 같은 저장소라도 소비 목적에 따라 다른 조회 함수를 제공합니다. 어느 API를 불렀는지가 이후 출력의 뜻을 결정합니다.

## reference는 출력하지 않아도 해석할 수 있게 합니다

`REFERENCE`는 또 다른 질문에 답합니다. 어떤 테마를 현재 스타일시트에서 다시 출력하지 않으면서도 그 이름을 이용해 유틸리티를 해석하고 싶을 수 있습니다. 참조 모드에서는 값이 맵에 존재하지만 변수 선언을 그대로 출력하는 경로에서는 건너뜁니다.

그런데 생성한 선언이 `var(--color-brand)`만 사용하고 실제 변수가 없는 환경이면 값이 사라질 수 있습니다. 원본의 `#var`는 이 상황을 고려합니다.

```ts
// =======================
// 예제 5.8: 참조 모드의 변수 참조에 fallback을 추가 (packages/tailwindcss/src/theme.ts 193~208행)
// =======================
  #var(themeKey: string) {
    let value = this.values.get(themeKey)
    if (!value) {
      return null
    }

    // Since @theme blocks in reference mode do not emit the CSS variables, we can not assume that
    // the values will eventually be set up in the browser (e.g. when using `@apply` inside roots
    // that use `@reference`). Ensure we set up a fallback in these cases.
    let fallback = null
    if (value.options & ThemeOptions.REFERENCE) {
      fallback = value.value
    }

    return `var(${escape(this.prefixKey(themeKey))}${fallback ? `, ${fallback}` : ''})`
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/theme.ts#L193-L208)

일반 모드와 달리 참조 모드에서는 저장된 값을 fallback으로 넣습니다. `var(--color-brand, red)`처럼 변수 자체를 먼저 참조하되 없으면 등록된 값을 사용할 수 있습니다. 테마 정보를 이용할 수 있다는 사실과 그 변수가 이 출력에 선언된다는 사실은 다르므로, 그 차이를 참조 문자열에 반영합니다.

이 코드를 읽으면 `reference`와 `inline`을 같은 옵션으로 묶을 수 없는 이유도 보입니다. 인라인은 조회에서 원시 값을 선택하고, 참조 모드는 변수를 출력하지 않는 상황에서 fallback을 가진 참조를 만들 수 있습니다. 둘은 서로 다른 문제를 해결하며 비트 조합으로 함께 존재할 수도 있습니다. 옵션 이름을 짧은 구호로 외우기보다 읽히는 분기를 찾아야 합니다.

실제 테스트에서는 `@theme reference`로 작은 색을 등록하고 `bg-brand`를 빌드합니다. 색 변수 선언은 출력되지 않지만 생성 선언에는 fallback을 가진 참조가 있어야 합니다. 이 결과는 '출력되지 않은 테마는 유틸리티를 만들 수 없다'는 잘못된 추론을 막아 줍니다. 등록된 의미와 출력된 문장을 분리했기 때문에 가능한 동작입니다.

## 하나의 토큰에 딸린 값도 함께 찾습니다

글자 크기처럼 하나의 이름에 여러 값이 따라오는 경우가 있습니다. 기본 크기와 줄 높이, 글자 간격을 함께 지정할 수 있다면 각각을 완전히 별개의 후보로 해석할 필요가 없습니다. 원본의 `resolveWith`는 기본 값과 중첩 키들을 함께 읽습니다.

```ts
// =======================
// 예제 5.9: 기본 토큰에 붙은 부가 변수들을 함께 해석 (packages/tailwindcss/src/theme.ts 245~279행)
// =======================
  resolveWith(
    candidateValue: string,
    themeKeys: ThemeKey[],
    nestedKeys: `--${string}`[] = [],
  ): [string, Record<string, string>] | null {
    let themeKey = this.#resolveKey(candidateValue, themeKeys)

    if (!themeKey) return null

    let extra = {} as Record<string, string>
    for (let name of nestedKeys) {
      let nestedKey = `${themeKey}${name}`
      let nestedValue = this.values.get(nestedKey)!
      if (!nestedValue) continue

      if (nestedValue.options & ThemeOptions.INLINE) {
        extra[name] = nestedValue.value
      } else {
        extra[name] = this.#var(nestedKey)!
      }
    }

    let value = this.values.get(themeKey)!

    if (value.options & ThemeOptions.INLINE) {
      return [value.value, extra]
    }

    return [this.#var(themeKey)!, extra]
  }

  namespace(namespace: string) {
    let values = new Map<string | null, string>()
    let prefix = `${namespace}-`

```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/theme.ts#L245-L279)

먼저 기본 키를 찾고, 요청된 중첩 이름을 그 뒤에 이어 붙입니다. 부가 값이 없으면 그냥 건너뜁니다. 기본 값은 반드시 있어야 하지만 모든 부가 값이 필수는 아니라는 계약입니다. 호출자는 결과로 기본 값과 보조 값의 레코드를 함께 받을 수 있습니다.

각 부가 값의 인라인 여부도 따로 확인합니다. 같은 토큰 묶음 안에서도 저장된 항목의 옵션은 독립적입니다. 기본 값의 옵션 하나로 모든 부가 값의 의미를 덮어쓰지 않습니다. 정보를 저장할 때 항목별 옵션을 두었던 결정이 이 조회에서도 사용됩니다.

이 구조에서 배울 점은 관련된 값을 반드시 하나의 거대한 객체로 저장해야 하는 것은 아니라는 사실입니다. 이름 규칙으로 관계를 표현하고 필요한 소비자가 그 관계를 조회할 수도 있습니다. 대신 그 이름 규칙과 누락 처리, 옵션 적용 방식이 명확해야 합니다. `resolveWith`는 그 계약을 한 함수에 모읍니다.

## 선언을 읽는 위치와 출력하는 위치는 다릅니다

테마 맵은 어디에서 채워질까요? `index.ts`는 `@theme`의 자식을 순회하며 사용자 정의 속성과 키프레임을 수집합니다. 일반 선언이나 예상하지 못한 구조는 오류로 보고합니다. 테마 블록이 모든 CSS를 담는 일반 선택자 블록은 아니기 때문입니다.

```ts
// =======================
// 예제 5.10: 테마 선언을 저장소로 옮기기 (packages/tailwindcss/src/index.ts 562~575행)
// =======================
      // Record all custom properties in the `@theme` declaration
      walk(node.nodes, (child) => {
        // Collect `@keyframes` rules to re-insert with theme variables later,
        // since the `@theme` rule itself will be removed.
        if (child.kind === 'at-rule' && child.name === '@keyframes') {
          theme.addKeyframes(child)
          return WalkAction.Skip
        }

        if (child.kind === 'comment') return
        if (child.kind === 'declaration' && child.property.startsWith('--')) {
          theme.add(unescape(child.property), child.value ?? '', themeOptions, child.src)
          return
        }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.ts#L562-L575)

사용자 정의 속성 이름은 `unescape`한 뒤 등록합니다. CSS 문법에 맞게 이스케이프된 이름과 내부에서 조회할 키를 구분합니다. 값과 옵션뿐 아니라 원본 위치도 전달되므로, 나중에 새 출력 노드를 만들 때 출처를 이어갈 수 있습니다. 2장에서 보았던 위치 필드가 여기까지 살아 있습니다.

첫 번째 테마 블록의 자리는 `:root, :host` 규칙으로 바꾸고 다른 테마 블록은 제거합니다. 이후 전체 테마의 최종 항목들을 그 첫 위치에 넣습니다. 여러 블록에서 수집한 의미는 하나의 저장소로 합쳐지지만, 출력은 임의의 맨 끝이 아니라 기억해 둔 위치를 사용합니다. 의미 수집과 배치가 분리된 구조입니다.

키프레임은 테마 블록이 사라져도 잃지 않도록 따로 모았다가 `at-root` 안에 넣습니다. 변수 규칙의 자식으로 보관한 채 그대로 출력하면 키프레임이 잘못된 문맥에 들어갈 수 있으므로 최상위로 옮길 의도를 내부 노드에 기록합니다. 앞 장의 임시 AST 노드가 실제로 필요한 이유를 여기에서 확인할 수 있습니다.

## 사용했다는 표시는 한 번만 변합니다

일반 테마의 모든 변수를 무조건 출력에 남기는 것은 아닙니다. 사용된 변수는 `markUsedVariable`로 표시할 수 있습니다.

```ts
// =======================
// 예제 5.11: 사용 여부의 변화 자체를 반환 (packages/tailwindcss/src/theme.ts 210~217행)
// =======================
  markUsedVariable(themeKey: string): boolean {
    let key = unescape(this.#unprefixKey(themeKey))
    let value = this.values.get(key)
    if (!value) return false
    let isUsed = value.options & ThemeOptions.USED
    value.options |= ThemeOptions.USED
    return !isUsed
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/theme.ts#L210-L217)

먼저 외부 이름의 접두사와 이스케이프를 내부 키로 되돌립니다. 등록된 값이 없으면 거짓을 반환하고, 있으면 `USED` 비트를 켭니다. 반환값은 '이 변수가 존재한다'가 아니라 '이번 호출로 사용 상태가 처음 바뀌었다'입니다. 이미 사용된 변수를 다시 표시하면 새로운 출력 변경의 근거가 되지 않습니다.

이 반환 계약은 빌더의 `didChange`와 직접 연결됩니다. 새 클래스 규칙은 없더라도 외부에서 처음 사용한 테마 변수가 발견되면 최적화 결과를 다시 만들어야 할 수 있습니다. 반대로 같은 변수 사용을 반복해서 알려도 매번 CSS를 재출력할 필요는 없습니다. 불리언이 무엇을 뜻하는지 정확히 정한 덕분에 호출자가 변화만 누적할 수 있습니다.

`STATIC`은 사용 여부와 관계없이 남길 근거가 됩니다. 그래서 정적 테마 옵션과 사용 추적은 같은 판단 함수에서 함께 검사됩니다. 처음부터 모든 값을 정적으로 남기면 사용 추적은 단순해지지만 불필요한 출력도 늘어납니다. 원본은 필요한 경우에만 그 정책을 명시할 수 있게 합니다.

## 참조의 참조도 남겨야 합니다

`--color-brand`가 `var(--color-base)`를 사용하고 유틸리티는 `--color-brand`만 직접 참조한다면, `--color-base`도 필요합니다. 직접 사용된 이름만 남기는 정리는 의존 변수의 값을 끊어 버릴 수 있습니다. 그래서 최적화는 테마 변수 사이의 참조 관계를 별도로 기록합니다.

테마 선언 안에서 다른 변수를 발견하면 `variableDependencies`에 관계를 넣고, 일반 선언에서 발견한 사용은 디자인 시스템에 표시합니다. 같은 `var(...)`라도 테마 정의 안에서의 의존과 실제 스타일에서의 사용을 구분하는 것입니다. 무조건 모든 참조 대상을 즉시 사용 중으로 표시하면 쓰이지 않는 테마 가지까지 살아남을 수 있습니다.

```ts
// =======================
// 예제 5.12: 직접 사용과 의존 사용으로 변수 유지 판단 (packages/tailwindcss/src/ast.ts 1552~1578행)
// =======================
function isVariableUsed(
  variable: string,
  theme: Theme,
  variableDependencies: Map<string, Set<string>>,
  alreadySeenVariables: Set<string> = new Set(),
): boolean {
  // Break recursions when visiting a variable twice
  if (alreadySeenVariables.has(variable)) {
    return true
  } else {
    alreadySeenVariables.add(variable)
  }

  let options = theme.getOptions(variable)
  if (options & (ThemeOptions.STATIC | ThemeOptions.USED)) {
    return true
  } else {
    let dependencies = variableDependencies.get(variable) ?? []
    for (let dependency of dependencies) {
      if (isVariableUsed(dependency, theme, variableDependencies, alreadySeenVariables)) {
        return true
      }
    }
  }

  return false
}
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/ast.ts#L1552-L1578)

이 함수는 해당 변수가 정적이거나 직접 사용되었으면 참을 반환하고, 그렇지 않으면 그 변수에 의존하는 변수들이 사용되는지 확인합니다. 관계의 방향을 주의해서 읽어야 합니다. 기본 변수를 남길지 물을 때는 그것을 참조하는 상위 토큰의 사용 여부를 따라갑니다. 그 토큰이 필요하면 기본 변수도 필요하기 때문입니다.

이미 본 변수를 다시 만나면 참으로 처리해 재귀를 끊습니다. 이 분기는 순환 관계를 여기에서 무조건 제거하기보다 보존하는 방향으로 동작합니다. 사용 여부를 판정하는 도중 무한히 도는 일을 막으면서 정보를 성급하게 버리지 않습니다. 순환 참조의 최종 CSS 계산 의미 전체를 이 함수가 해결한다고 확대해서 읽지는 않아야 합니다.

`05-theme/reading-theme.test.ts`는 일반 참조와 인라인, 참조 모드 fallback, 기본값 우선순위, 네임스페이스 삭제, 사용되지 않은 값 제거와 정적 유지, 의존 변수 보존을 실제 패키지로 확인합니다. 각각 다른 분기의 주장이라 작은 입력을 나누어 둡니다. 하나의 커다란 스타일시트 스냅샷보다 어떤 정책이 깨졌는지 바로 알 수 있습니다.

미니 컴파일러의 테마 조회 테스트는 `brand`와 `--color`를 합쳐 값을 찾고, 참조와 원시 값의 차이를 손으로 확인하는 짧은 도구입니다. 그 흐름을 따라간 뒤 원본의 옵션과 사용 추적을 읽으면 단순한 맵 조회에서 어떤 요구가 더해졌는지 이해하기 쉽습니다. 이 장의 중심은 그 요구를 실제 코드가 어디에 기록했는지에 있습니다.

## 정리하면

- 테마 항목은 값, 옵션, 원본 위치를 함께 저장합니다.
- 기본값의 우선순위와 `initial` 삭제는 등록 단계에서 처리됩니다.
- 네임스페이스 목록의 순서는 호출자가 정하며, 겹치는 이름과 호환 표기를 별도로 다룹니다.
- 인라인은 조회 결과의 형태를 바꾸고, 참조 모드는 출력되지 않는 변수에 대한 fallback을 준비합니다.
- 최종 유지 여부는 직접 사용, 정적 옵션, 테마 변수 사이의 의존성을 함께 봅니다.

제가 이 저장소에서 중요하게 보는 것은 '값을 찾았다'는 말만으로는 결과를 설명할 수 없다는 점입니다. 어떤 역할로 등록했고, 어디에서 사용하며, 어떤 형태로 참조해야 하는지까지 알아야 합니다. 원본은 그 차이를 문자열 처리의 우연으로 남기지 않고 옵션과 조회 함수, 사용 관계로 표현했습니다.

다음 장에서는 이 테마를 소비하는 `utilities.ts`를 읽겠습니다. 같은 `4`라도 어떤 기능에서는 간격 배수가 되고, 어떤 기능에서는 허용되지 않는 값이 됩니다. 그 마지막 의미를 정하는 생성 함수들의 구조를 살펴보겠습니다.
