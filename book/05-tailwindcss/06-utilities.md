# 6장. flex는 사전이고 p-4는 함수입니다

`flex`와 `p-4`는 마크업에서 똑같이 클래스 이름 하나로 보입니다. `utilities.ts`를 열기 전에는 두 이름 모두 거대한 객체의 키로 들어 있으리라 예상하기 쉽습니다. 그런데 원본의 중심은 완성된 CSS 사전이 아니라 함수를 등록하는 구조입니다. 어떤 이름은 고정 선언을 만드는 함수를, 어떤 이름은 후보의 값과 테마를 읽는 함수를 가리킵니다.

이 차이를 이해하면 파일의 크기 때문에 겁먹을 필요가 줄어듭니다. 수천 줄의 유틸리티를 모두 외우기보다 등록 방식과 공통 값 해석 경로를 읽으면 됩니다. 이 장에서는 `Utilities`에서 출발해 정적 선언, 함수형 값, 간격, 색과 수정자 순서로 따라가겠습니다. 마지막에는 왜 후보 하나가 여러 생성 함수를 만날 수 있는지도 확인합니다.

## 이름 하나가 함수 하나를 뜻하지 않습니다

먼저 등록 저장소를 읽습니다. 값이 함수 하나가 아니라 `Utility[]`라는 배열입니다.

```ts
// =======================
// 예제 6.1: 종류와 생성 함수를 이름별 배열로 등록 (packages/tailwindcss/src/utilities.ts 94~119행)
// =======================
  types: string[]
}

export type Utility = {
  kind: 'static' | 'functional'
  compileFn: CompileFn<any>
  options?: UtilityOptions
}

export class Utilities {
  private utilities = new DefaultMap<string, Utility[]>(() => [])

  private completions = new Map<string, () => SuggestionGroup[]>()

  static(name: string, compileFn: CompileFn<'static'>) {
    this.utilities.get(name).push({ kind: 'static', compileFn })
  }

  functional(name: string, compileFn: CompileFn<'functional'>, options?: UtilityOptions) {
    this.utilities.get(name).push({ kind: 'functional', compileFn, options })
  }

  has(name: string, kind: 'static' | 'functional') {
    return this.utilities.has(name) && this.utilities.get(name).some((fn) => fn.kind === kind)
  }

```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utilities.ts#L94-L119)

**정적 유틸리티(static utility)**는 값 인자를 갖지 않는 완성된 이름이고, **함수형 유틸리티(functional utility)**는 후보의 값이나 수정자를 읽어 결과를 만드는 이름입니다. `static`과 `functional`은 각각 종류를 붙여 같은 저장소에 등록합니다. 등록 시점에 CSS 문자열을 완성해 넣는 것이 아니라 나중에 호출할 생성 함수를 보관합니다.

배열에 추가하는 방식이므로 같은 루트에 여러 생성 함수를 둘 수 있습니다. 원본의 기본 기능과 확장 기능이 같은 이름 공간을 사용하거나, 값 종류에 따라 다른 선언을 만들어야 할 수 있습니다. 앞 장의 후보 파서가 여러 해석을 내보내던 구조와 맞물립니다. 문자열 하나에서 가능한 후보들을 얻고, 각 후보에 맞는 생성 함수들을 검토하는 것입니다.

`has`는 이름의 존재뿐 아니라 종류도 확인합니다. 어떤 이름이 정적으로 등록되었다는 사실만으로 함수형 값도 받을 수 있는 것은 아닙니다. `flex`라는 고정 이름과 `flex-1`처럼 값을 받는 이름을 구별할 수 있어야 합니다. 단순히 맵에 키가 있다는 확인을 문법의 허가로 삼지 않습니다.

이 타입에서 생성 함수의 결과가 배열, `undefined`, `null`일 수 있다는 점도 기억해 두면 좋습니다. 값이 맞지 않으면 결과를 만들지 않을 수 있고, 그 실패의 의미는 호출하는 컴파일 경로에서 해석합니다. 무조건 빈 선언을 반환해서 출력 단계까지 끌고 가지 않습니다. 생성할 수 없다는 상태를 자료의 형태로 표현합니다.

## 정적 유틸리티도 새 노드를 만듭니다

정적 유틸리티 등록을 돕는 함수는 짧습니다.

```ts
// =======================
// 예제 6.2: 고정 선언 목록에서 생성할 때마다 노드 만들기 (packages/tailwindcss/src/utilities.ts 369~378행)
// =======================
  /**
   * Register a static utility class like `justify-center`.
   */
  function staticUtility(className: string, declarations: ([string, string] | (() => AstNode))[]) {
    utilities.static(className, () => {
      return declarations.map((node) => {
        return typeof node === 'function' ? node() : decl(node[0], node[1])
      })
    })
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utilities.ts#L369-L378)

선언은 속성과 값의 쌍으로 적을 수 있고, 필요한 경우 노드를 만드는 함수를 넣을 수도 있습니다. 실제 후보가 필요할 때 `map`으로 선언 노드를 만듭니다. 단순한 고정 규칙이라도 AST 객체를 모든 후보가 하나씩 공유하도록 저장하지 않습니다. 뒤의 중요 표시나 변형 적용이 노드를 수정할 수 있으므로 생성 시점이 중요합니다.

예를 들어 `flex`와 `flex!`는 같은 기본 선언에서 출발하지만 중요 표시는 달라야 합니다. 고정 AST 객체 하나를 공유한 채 한쪽에 `important = true`를 적용하면 다른 후보도 오염될 수 있습니다. 정적이라는 말은 선언 내용이 고정되어 있다는 뜻이지, 수정 가능한 객체를 무조건 전역으로 공유해도 된다는 뜻은 아닙니다.

실제 등록은 다음과 같이 읽힙니다.

```ts
// =======================
// 예제 6.3: display 계열의 고정된 이름과 선언 (packages/tailwindcss/src/utilities.ts 970~977행)
// =======================
  staticUtility('table-row-group', [['display', 'table-row-group']])
  staticUtility('table-row', [['display', 'table-row']])
  staticUtility('flow-root', [['display', 'flow-root']])
  staticUtility('flex', [['display', 'flex']])
  staticUtility('grid', [['display', 'grid']])
  staticUtility('inline-grid', [['display', 'inline-grid']])
  staticUtility('contents', [['display', 'contents']])
  staticUtility('list-item', [['display', 'list-item']])
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utilities.ts#L970-L977)

`flex`, `grid`, `inline-grid`는 값의 일부를 테마에서 찾지 않습니다. 이런 이름은 테마가 비어 있어도 고정 선언을 만들 수 있습니다. 반면 뒤에서 볼 간격 배수는 기준 변수가 없으면 값을 만들 수 없습니다. 'Tailwind에는 테마가 필요하다'라는 한 문장으로 모든 유틸리티를 설명할 수 없는 이유입니다.

한 유틸리티가 반드시 선언 하나만 만든다는 약속도 없습니다. 이 보조 함수는 선언 목록을 받고, 다른 생성 함수는 규칙이나 부가 노드를 포함하는 배열을 반환할 수 있습니다. 사용자가 보는 클래스 단위와 AST의 선언 개수는 별개입니다. 뒤의 정렬이 선언 개수를 따로 세는 이유도 이 사실과 연결됩니다.

## 공통 해석과 속성 선택을 분리합니다

함수형 유틸리티를 등록하는 `functionalUtility`는 `UtilityDescription`을 받습니다. 이 자료는 어떤 값을 지원하고, 어떤 테마 키를 찾아야 하며, 최종 값을 어떻게 선언으로 바꿀지 설명합니다.

```ts
// =======================
// 예제 6.4: 함수형 유틸리티의 값 정책과 출력 함수 (packages/tailwindcss/src/utilities.ts 380~389행)
// =======================
  type UtilityDescription = {
    supportsNegative?: boolean
    supportsFractions?: boolean
    themeKeys?: ThemeKey[]
    defaultValue?: string | null
    staticValues?: Record<string, AstNode[]>
    handleBareValue?: (value: NamedUtilityValue) => string | null
    handleNegativeBareValue?: (value: NamedUtilityValue) => string | null
    handle: (value: string, dataType: string | null) => AstNode[] | undefined
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utilities.ts#L380-L389)

`supportsNegative`와 `supportsFractions`는 문법을 무조건 허용하지 않도록 하는 기능별 선택입니다. `themeKeys`는 값을 찾을 이름 공간과 순서를 정합니다. `handleBareValue`는 테마에 등록된 이름이 아니어도 숫자 같은 값을 직접 해석할 수 있는 경로입니다. 마지막 `handle`은 해석된 값을 실제 속성 선언으로 바꿉니다.

이렇게 나누면 여러 속성이 같은 숫자 처리와 테마 우선순위를 공유할 수 있습니다. 패딩과 마진은 최종 속성 이름은 다르지만 간격 값을 얻는 과정이 닮았습니다. 공통 과정은 보조 함수에 두고, 각 등록부는 어느 속성과 이름 공간을 사용하는지 드러냅니다. 파일이 길어도 중복된 해석 규칙을 매번 처음부터 읽을 필요는 없습니다.

반대로 모든 유틸리티를 이 보조 함수 하나로 억지로 통일하지도 않습니다. 색에는 불투명도 수정자가 필요하고, 그림자나 배경에는 여러 종류의 값과 부가 선언이 있을 수 있습니다. 원본의 공통 함수는 반복되는 계약을 묶는 곳이지 모든 CSS 기능을 추상화하는 한 가지 문법이 아닙니다. 비슷한 부분을 공유하되 서로 다른 의미는 각 생성 경로에 남깁니다.

## 값이 없는 경우도 하나의 문법입니다

함수형 후보라고 항상 값이 있는 것은 아닙니다. `rounded`처럼 기본 토큰을 찾거나 `grow`처럼 기본값을 가진 기능이 있을 수 있습니다. 생성 함수는 먼저 그 경우를 나눕니다.

```ts
// =======================
// 예제 6.5: 기본값, 임의 값, 이름 붙은 값의 세 갈래 (packages/tailwindcss/src/utilities.ts 395~420행)
// =======================
  function functionalUtility(classRoot: string, desc: UtilityDescription) {
    if (desc.staticValues) desc.staticValues = Object.assign(Object.create(null), desc.staticValues)

    function handleFunctionalUtility({ negative }: { negative: boolean }) {
      return (candidate: Extract<Candidate, { kind: 'functional' }>) => {
        let value: string | null = null
        let dataType: string | null = null

        if (!candidate.value) {
          if (candidate.modifier) return

          // If the candidate has no value segment (like `rounded`), use the
          // `defaultValue` (for candidates like `grow` that have no theme
          // values) or a bare theme value (like `--radius` for `rounded`). No
          // utility will ever support both of these.
          value =
            desc.defaultValue !== undefined
              ? desc.defaultValue
              : theme.resolve(null, desc.themeKeys ?? [])
        } else if (candidate.value.kind === 'arbitrary') {
          if (candidate.modifier) return
          value = candidate.value.value
          dataType = candidate.value.dataType
        } else {
          value = theme.resolve(
            candidate.value.fraction ?? candidate.value.value,
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utilities.ts#L395-L420)

값이 없으면 수정자는 허용하지 않고, 명시된 `defaultValue` 또는 네임스페이스의 기본 키를 사용합니다. 주석은 한 유틸리티가 두 종류의 기본값을 동시에 지원하지 않는다고 설명합니다. 어떤 쪽을 택할지 모호하게 우선순위를 늘리지 않고 등록 자료가 의미를 정하게 합니다.

임의 값이면 후보 파서가 이미 디코딩한 값을 사용합니다. 여기에서는 이름을 테마에 다시 조회하지 않습니다. `p-[23px]`의 `23px`는 토큰 이름이 아니라 값 자체입니다. 다만 이 공통 함수에서는 수정자가 있으면 결과를 만들지 않습니다. 임의 값이 있다고 모든 부가 문법까지 허용되는 것은 아닙니다.

이름 붙은 값이면 `fraction`이 있는 경우 그 전체를 먼저 조회하고, 그렇지 않으면 `value`를 조회합니다. 앞 장에서 분수 문자열을 따로 보존한 이유가 여기에서 사용됩니다. 테마에 그 이름이 명시되어 있다면 계산으로 바꾸기 전에 등록된 값을 사용할 수 있습니다. 구문 해석과 설정 우선순위가 이 지점에서 만납니다.

이 단계 순서는 실제 동작에 영향을 줍니다. `p-4`를 보자마자 숫자 4를 곱하는 것부터 시작하면, 테마에 명시적으로 등록한 `--padding-4`나 `--spacing-4`가 무시됩니다. 원본은 이름 붙은 값을 먼저 찾고 없을 때 직접 숫자 해석으로 넘어갑니다. 설정한 의미가 일반 계산 규칙보다 앞서는 것입니다.

## 분수는 지원하는 기능에서만 계산합니다

테마 조회가 실패했을 때 원본은 기능의 지원 여부를 보고 분수 계산을 시도합니다.

```ts
// =======================
// 예제 6.6: 분수와 직접 값 해석의 순서 (packages/tailwindcss/src/utilities.ts 422~449행)
// =======================
          )

          // Automatically handle things like `w-1/2` without requiring `1/2` to
          // exist as a theme value.
          if (value === null && desc.supportsFractions && candidate.value.fraction) {
            let [lhs, rhs] = segment(candidate.value.fraction, '/')
            if (!isPositiveInteger(lhs) || !isPositiveInteger(rhs)) return
            value = `calc(${lhs} / ${rhs} * 100%)`
          }

          // If there is still no value but the utility supports bare values,
          // then use the bare candidate value as the value.
          if (value === null && negative && desc.handleNegativeBareValue) {
            value = desc.handleNegativeBareValue(candidate.value)
            if (!value?.includes('/') && candidate.modifier) return
            if (value !== null) return desc.handle(value, null)
          }

          if (value === null && desc.handleBareValue) {
            value = desc.handleBareValue(candidate.value)
            if (!value?.includes('/') && candidate.modifier) return
          }

          if (value === null && !negative && desc.staticValues && !candidate.modifier) {
            let fallback = desc.staticValues[candidate.value.value]
            if (fallback) return fallback.map(cloneAstNode)
          }
        }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utilities.ts#L422-L449)

`supportsFractions`가 참이고 분수 후보가 있을 때, 양쪽 값이 0 이상 정수의 표준 표기인지 검사한 뒤 백분율 계산식을 만듭니다. 여기서 슬래시는 불투명도 수정자가 아니라 값의 일부로 소비됩니다. 같은 후보 모양을 받더라도 유틸리티의 계약이 최종 의미를 정합니다.

그다음 음수 직접 값 처리와 일반 직접 값 처리를 차례로 봅니다. 결과 값에 슬래시가 없는데 후보 수정자가 남아 있으면 받아들이지 않는 조건도 있습니다. 후보의 일부를 사용하지 않은 채 나머지만 생성하는 것을 막으려는 경로입니다. 사용자가 적은 `/50`이 해당 기능에 의미가 없다면 조용히 무시해서는 안 됩니다.

이름 붙은 정적 값 목록도 마지막에 사용할 수 있습니다. 예를 들어 특정 기능에서 `auto`나 `full` 같은 이름을 지원한다면 단순 숫자 해석과 다른 선언 배열이 필요할 수 있습니다. 이때 저장된 노드를 그대로 반환하지 않고 `cloneAstNode`로 복제합니다. 고정된 내용과 수정 가능한 AST의 소유권을 구별하는 결정이 다시 나타납니다.

이 흐름을 읽으면 지원 범위가 여러 조건의 합으로 정해진다는 사실을 알 수 있습니다. 이름이 파싱되었는지, 테마 값이 있는지, 기능이 분수를 지원하는지, 수정자가 소비되었는지가 각각 다른 질문입니다. 컴파일러의 실패가 한 함수에 몰려 있지 않은 이유입니다. 각 단계가 자신이 아는 조건을 확인합니다.

## 없는 값으로 빈 규칙을 만들지 않습니다

값 해석이 끝났어도 값이 `null`이면 결과를 생성하지 않습니다. 마지막 변환은 해석된 값에만 적용됩니다.

```ts
// =======================
// 예제 6.7: 음수 처리와 최종 생성, 음수 루트의 선택적 등록 (packages/tailwindcss/src/utilities.ts 451~466행)
// =======================
        // If there is no value, don't generate any rules.
        if (value === null) return

        // Negate the value if the candidate has a negative prefix.
        return desc.handle(
          negative ? addWhitespaceAroundMathOperators(`calc(${value} * -1)`) : value,
          dataType,
        )
      }
    }

    if (desc.supportsNegative) {
      utilities.functional(`-${classRoot}`, handleFunctionalUtility({ negative: true }))
    }
    utilities.functional(classRoot, handleFunctionalUtility({ negative: false }))

```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utilities.ts#L451-L466)

음수 지원은 최종 값 앞에 무조건 마이너스를 붙이는 방식으로 구현되지 않습니다. 일반 값은 `calc(... * -1)` 형태로 감쌀 수 있고, 숫자 간격처럼 별도 처리하는 경우는 더 앞의 전용 경로에서 결과를 만들 수 있습니다. 어떤 표현이 올바른 음수 값인지는 값의 구조와 연결됩니다.

더 중요한 것은 음수 루트의 등록 자체가 조건부라는 사실입니다. `supportsNegative`가 참일 때만 `-${classRoot}`를 등록합니다. 앞 장의 파서는 그 루트가 존재하는지 확인하므로 지원하지 않는 음수 문법을 일찍 거절할 수 있습니다. 부호를 전역적인 공통 문법으로 허용해 놓고 모든 생성 함수가 예외를 다시 처리하도록 만들지 않습니다.

패딩의 음수와 마진의 음수가 같은 계약을 갖지 않는다는 점을 이 방식으로 표현할 수 있습니다. 각 기능의 등록부가 정책을 정하고 공통 함수가 그 정책을 반영합니다. 소스에서 작은 불리언 하나를 읽을 때도 단순한 출력 옵션이 아니라 후보 파서가 보게 될 이름 공간까지 바꿀 수 있다는 점을 기억해야 합니다.

실제 패키지 테스트는 `-m-4`가 선언을 만들고 `-p-4`가 만들지 않는지 확인합니다. 두 이름의 겉모양이 비슷하다는 이유로 같은 음수 규칙을 적용하는 변경은 이 테스트에서 드러납니다. 또한 `p-4/50`처럼 소비할 수 없는 수정자도 결과를 만들지 않아야 합니다. 정상 값 테스트만으로는 이런 경계를 지킬 수 없습니다.

## p-4는 먼저 padding의 이름 공간을 봅니다

이제 실제 패딩 등록부로 내려가 보겠습니다. 많은 유틸리티 중에서 하나의 가족만 읽으면 공통 함수가 어떻게 사용되는지 알 수 있습니다.

```ts
// =======================
// 예제 6.8: 패딩 이름을 속성과 연결 (packages/tailwindcss/src/utilities.ts 3935~3949행)
// =======================
  for (let [name, property] of [
    ['p', 'padding'],
    ['px', 'padding-inline'],
    ['py', 'padding-block'],
    ['ps', 'padding-inline-start'],
    ['pe', 'padding-inline-end'],
    ['pbs', 'padding-block-start'],
    ['pbe', 'padding-block-end'],
    ['pt', 'padding-top'],
    ['pr', 'padding-right'],
    ['pb', 'padding-bottom'],
    ['pl', 'padding-left'],
  ] as const) {
    spacingUtility(name, ['--padding', '--spacing'], (value) => [decl(property, value)])
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utilities.ts#L3935-L3949)

`p`는 `padding`, `px`는 `padding-inline`, `py`는 `padding-block`으로 연결됩니다. 일부 축약 이름은 물리적인 왼쪽과 오른쪽 속성이 아니라 논리적인 축을 사용하는 속성에 대응합니다. 등록부를 읽으면 이름이 어떤 CSS 속성을 만드는지 추측하지 않아도 됩니다.

모든 항목은 `['--padding', '--spacing']`을 넘깁니다. 패딩 전용 토큰이 있으면 그것을 먼저 사용하고, 없으면 일반 간격 토큰을 봅니다. 5장에서 테마가 네임스페이스 배열을 받던 이유가 여기 있습니다. 저장소는 공통 규칙으로 조회하고, 기능은 자신에게 맞는 우선순위를 정합니다.

`handle`은 이미 해석된 값으로 선언 하나를 만듭니다. 이 함수는 숫자 문법이나 변수 옵션을 다시 처리하지 않습니다. 어떤 값이 선택되었는지 결정하는 코드와 어떤 속성으로 표현하는 코드가 분리되어 있습니다. 이 경계를 유지하면 패딩 속성 목록을 늘릴 때 간격 값 해석을 복제할 필요가 없습니다.

여기에서 `p-big` 같은 이름을 추적해 보면 `--padding-big` 또는 `--spacing-big`을 찾는 경로를 따라갑니다. `p-4`도 먼저 같은 경로를 거칩니다. 숫자처럼 보이는 값이라고 특별 대우가 처음부터 시작되는 것은 아닙니다. 등록된 토큰이 없을 때 비로소 간격 배수 경로가 열립니다.

## 간격 배수는 중간 함수로 남습니다

`spacingUtility`는 정적 `px` 값과 일반 함수형 값을 함께 등록합니다. 한 픽셀이라는 고정 길이와 테마 기준의 숫자 배수는 다른 경로입니다.

```ts
// =======================
// 예제 6.9: 간격 배수의 기준 변수와 허용 단위 확인 (packages/tailwindcss/src/utilities.ts 542~567행)
// =======================
    if (supportsNegative) {
      utilities.static(`-${name}-px`, () => handle('-1px'))
    }
    utilities.static(`${name}-px`, () => handle('1px'))
    functionalUtility(name, {
      themeKeys,
      supportsFractions,
      supportsNegative,
      defaultValue: null,
      handleBareValue: ({ value }) => {
        let multiplier = theme.resolve(null, ['--spacing'])
        if (!multiplier) return null
        if (!isValidSpacingMultiplier(value)) return null

        return `--spacing(${value})`
      },
      handleNegativeBareValue: ({ value }) => {
        let multiplier = theme.resolve(null, ['--spacing'])
        if (!multiplier) return null
        if (!isValidSpacingMultiplier(value)) return null

        return `--spacing(-${value})`
      },
      handle,
      staticValues,
    })
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utilities.ts#L542-L567)

`p-px` 같은 이름은 테마 간격 기준 없이도 한 픽셀을 만들 수 있습니다. 반면 직접 숫자 값은 `--spacing`을 찾고, `isValidSpacingMultiplier`를 통과해야 합니다. 아무 숫자나 문자열로 보였다는 이유만으로 계산식에 넣지 않습니다. 이 버전의 배수 검사는 0.25의 배수인지 확인합니다.

흥미로운 점은 이 단계의 반환이 최종 `calc`가 아니라 `--spacing(4)` 같은 중간 함수라는 것입니다. 생성된 AST에도 Tailwind가 해석할 함수가 남아 있을 수 있습니다. 1장에서 디자인 시스템이 후보 생성 뒤 `substituteFunctions`를 호출하던 이유가 여기와 연결됩니다. 입력 CSS에서 온 함수와 유틸리티가 새로 만든 함수가 같은 치환 규칙을 사용할 수 있습니다.

음수 직접 값은 `--spacing(-4)`로 표현할 수 있습니다. 이미 음수에 맞는 경로에서 값이 만들어졌으므로 바깥에서 다시 음수 계산을 씌우지 않고 처리합니다. 같은 기능의 여러 경로를 읽을 때 마지막 공통 분기만 보면 부호가 두 번 적용될 것처럼 오해할 수 있습니다. 앞에서 일찍 반환하는 조건도 함께 읽어야 합니다.

`css-functions.ts`의 `spacing`은 기준 변수를 다시 확인하고 최종 계산을 만듭니다. 이 확인이 단순한 중복이라고 볼 수 없는 이유는 이 함수를 사용자 CSS에서도 직접 사용할 수 있기 때문입니다. 유틸리티 생성 경로가 먼저 검증했더라도 함수 치환 자체의 입력 경계에는 독립적인 계약이 필요합니다.

```ts
// =======================
// 예제 6.10: 간격 함수가 기준값을 요구하는 이유 (packages/tailwindcss/src/css-functions.ts 43~64행)
// =======================
function spacing(
  designSystem: DesignSystem,
  _source: AstNode,
  value: string,
  ...rest: string[]
): string {
  if (!value) {
    throw new Error(`The --spacing(…) function requires an argument, but received none.`)
  }

  if (rest.length > 0) {
    throw new Error(
      `The --spacing(…) function only accepts a single argument, but received ${rest.length + 1}.`,
    )
  }

  let multiplier = designSystem.theme.resolve(null, ['--spacing'])
  if (!multiplier) {
    throw new Error(
      'The --spacing(…) function requires that the `--spacing` theme variable exists, but it was not found.',
    )
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/css-functions.ts#L43-L64)

인자가 없거나 둘 이상이면 오류를 냅니다. 기준 변수도 없으면 계산을 꾸며내지 않습니다. 반면 유틸리티 후보 쪽에서는 값이 없으면 해당 후보의 결과를 만들지 않는 경로로 이어질 수 있습니다. 같은 수학적 계산을 쓰더라도 명시적인 CSS 함수 사용과 넓게 모은 후보의 실패 정책은 다를 수 있습니다.

0을 다루는 주석은 작은 값에도 이유가 있음을 보여 줍니다. 원본은 간격 기준이 길이라는 전제에서 0 결과를 단위가 있는 `0px`로 줄일 수 있다고 설명합니다. 값이 나중에 사용자 정의 속성이나 계산식 안에서 쓰일 수 있으므로 숫자 0과 길이 0의 형식을 의식합니다. 단순히 문자열이 짧아지는 쪽만 고른 최적화가 아닙니다.

## 색의 수정자는 별도 해석 경로입니다

색을 만드는 기능은 공통 함수형 유틸리티와 다른 보조 함수를 사용할 수 있습니다. 불투명도 수정자를 이해해야 하기 때문입니다. `colorUtility`는 이름 붙은 색이면 테마를 찾고, 임의 색이면 값 자체를 사용한 뒤 `asColor`로 수정자를 처리합니다.

```ts
// =======================
// 예제 6.11: 색 값과 불투명도 수정자를 합치기 (packages/tailwindcss/src/utilities.ts 211~235행)
// =======================
 * Resolve a color value + optional opacity modifier to a final color.
 */
export function asColor(
  value: string,
  modifier: CandidateModifier | null,
  theme: Theme,
): string | null {
  if (!modifier) return value

  if (modifier.kind === 'arbitrary') {
    return withAlpha(value, modifier.value)
  }

  // Check if the modifier exists in the `opacity` theme configuration and use
  // that value if so.
  let alpha = theme.resolve(modifier.value, ['--opacity'])
  if (alpha) {
    return withAlpha(value, alpha)
  }

  if (!isValidOpacityValue(modifier.value)) {
    return null
  }

  // The modifier is a bare value like `50`, so convert that to `50%`.
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utilities.ts#L211-L235)

수정자가 없으면 색을 그대로 반환합니다. 임의 수정자는 값을 직접 `withAlpha`로 넘깁니다. 이름 붙은 수정자는 먼저 `--opacity` 테마에서 찾고, 없으면 허용된 숫자 형태를 확인해 백분율로 사용합니다. 여기에도 '등록된 이름을 먼저, 직접 값을 나중에'라는 순서가 있습니다.

`50`과 `[0.5]`는 표기가 다르지만 둘 다 절반의 비율을 나타내는 방향으로 해석될 수 있습니다. 이름 붙은 숫자는 `50%`로 바뀌고, 임의 숫자는 `withAlpha`에서 숫자로 읽어 백분율로 바뀝니다. 반면 이미 `50%`이거나 변수 참조인 값은 숫자 변환과 다른 경로를 탑니다. 수정자 종류를 파서에서 보존했던 것이 실제 값 해석에 사용됩니다.

```ts
// =======================
// 예제 6.12: 불투명도를 color-mix로 표현 (packages/tailwindcss/src/utilities.ts 173~189행)
// =======================
/**
 * Apply opacity to a color using `color-mix`.
 */
export function withAlpha(value: string, alpha: string): string {
  if (alpha === null) return value

  // Convert numeric values (like `0.5`) to percentages (like `50%`) so they
  // work properly with `color-mix`. Assume anything that isn't a number is
  // safe to pass through as-is, like `var(--my-opacity)`.
  let alphaAsNumber = Number(alpha)
  if (!Number.isNaN(alphaAsNumber)) {
    alpha = `${alphaAsNumber * 100}%`
  }

  // No need for `color-mix` if the alpha is `100%`
  if (alpha === '100%') {
    return value
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utilities.ts#L173-L189)

100%이면 혼합 함수를 만들지 않고 원래 값을 반환합니다. 그 밖에는 `oklab` 공간에서 투명색과 섞는 식을 만듭니다. 이 함수는 기본 선언의 값을 구성하는 역할이고, 호환용 fallback을 추가할지는 이후 최적화와 옵션에 연결됩니다. 한 함수를 읽고 최종 스타일시트의 모든 색 선언을 설명했다고 생각하면 안 됩니다.

실제 패키지와 미니 컴파일러의 기존 비교 테스트는 이 때문에 일부 사례에서 `Polyfills.None`을 사용합니다. 기본 의미를 나타내는 선언을 먼저 비교하기 위한 설정입니다. 별도 테스트는 기본 옵션에서 추가되는 색 혼합 fallback도 확인합니다. 비교 대상의 조건을 고정하고, 그 조건에서 제외한 동작은 따로 검증하는 방식입니다.

## inherit와 current도 테마에 있어야 할까요

색 조회에는 `inherit`, `transparent`, `current`를 특별히 처리하는 분기가 있습니다. 이 값들은 특정 테마의 색상표에서 이름을 찾아야 하는 값이 아니라 여러 색 속성에서 쓸 수 있는 의미를 갖습니다. 특히 `current`는 출력에서 `currentcolor`로 연결됩니다.

이 분기를 모르면 테마에 색을 하나도 등록하지 않은 상태에서 `bg-current`가 왜 동작하는지 설명하기 어렵습니다. '색 유틸리티는 전부 테마 조회'라고 일반화한 설명이 틀리는 지점입니다. 원본은 기능 공통의 특별 값을 먼저 처리하고, 그 밖의 이름을 테마에 묻습니다. 예외를 숨기지 않고 값 해석의 우선순위 안에 둡니다.

반대로 모르는 색 이름을 특별 값으로 추측하지는 않습니다. 조회 결과가 없으면 선언을 만들지 않습니다. 스캐너가 넓게 후보를 전달했더라도 여기에서 실제 의미가 없다는 결론을 내릴 수 있습니다. 발견 단계의 느슨함을 안전하게 받아 주는 생성 단계의 엄격함입니다.

`06-utilities/reading-utilities.test.ts`는 테마 없는 정적 유틸리티, 등록된 간격의 우선순위, 직접 배수, 임의 값, 음수 지원, 소비되지 않는 수정자, 색의 특별 값과 불투명도를 확인합니다. 한 유틸리티가 생성되었다는 성공만 보지 않고, 비슷해 보이지만 허용되지 않는 입력을 함께 넣습니다. 생성 함수의 정책은 경계에서 가장 분명해집니다.

## 여러 생성 함수 중 누가 결과를 만들까요

등록 저장소의 값이 배열이라는 사실로 돌아오겠습니다. `compileBaseUtility`는 후보의 루트에 해당하는 함수들을 가져와 종류가 맞는지 확인한 뒤 호출합니다. 모든 함수가 같은 값을 처리해야 하는 것은 아닙니다. 어떤 함수는 이 후보의 값을 이해하지 못해 `undefined`를 반환할 수 있습니다.

원본은 일반 유틸리티와 fallback 유틸리티를 나눕니다. 일반 경로에서 결과가 생겼으면 그 결과를 쓰고, 아무 결과도 없을 때 fallback 경로를 확인합니다. 넓은 타입을 받는 생성 함수가 더 구체적인 생성 함수의 해석을 먼저 가로채지 않도록 순서를 둔 것입니다. 등록 순서만 믿는 단순한 첫 성공 탐색과 다릅니다.

`null` 반환에는 호환 계층과 연결된 추가 의미도 있습니다. 특정 임의 값 타입을 처리하는 플러그인이 잘못된 값이라고 판단하면 다른 플러그인으로 무작정 떨어지지 않는 경우가 있습니다. 원본 주석이 그 계약을 설명합니다. 외부 확장이 들어가는 시스템에서는 실패 값 하나를 전부 같은 뜻으로 합치기 전에 호출자의 해석을 읽어야 합니다.

이 장에서 모든 플러그인 호환 규칙을 재현할 필요는 없습니다. 다만 배열 저장소와 후보 제너레이터, 여러 결과 배열이 우연히 복잡해진 것이 아니라 확장 가능한 이름 해석을 표현한다는 점은 알 수 있습니다. 단순한 클래스 몇 개만 보는 동안 보이지 않던 설계 요구가 호출 경로를 따라가면 드러납니다.

미니 컴파일러의 비교 테스트는 `flex`, `p-4`, `bg-red-500/50` 같은 작은 공통 입력으로 선언이 어떻게 생기는지 손으로 따라가게 합니다. 정적 이름은 바로 선언으로, 간격은 테마를 거쳐 계산으로, 색은 수정자를 거쳐 혼합으로 이어집니다. 그 짧은 흐름을 확인한 뒤 원본의 등록 배열과 지원 정책을 읽으면 공통 원리와 실제 확장의 책임을 구별할 수 있습니다.

## 정리하면

- 정적 유틸리티와 함수형 유틸리티는 이름과 생성 함수의 종류로 구분됩니다.
- 등록 저장소는 이름별 함수 배열을 가지며, 후보 하나에 여러 생성 경로가 대응할 수 있습니다.
- 함수형 값은 기본값, 임의 값, 테마 이름, 분수, 직접 값의 순서와 지원 정책을 따릅니다.
- 음수는 지원하는 루트만 등록하고, 사용되지 않는 수정자는 조용히 버리지 않습니다.
- 간격과 색은 각자의 값 해석을 가지며, 생성한 AST의 함수 치환과 호환 처리는 뒤 단계로 이어집니다.

제가 이 파일에서 중요하게 보는 것은 공통 함수를 크게 만드는 방법보다 공통으로 묶을 책임을 고르는 방법입니다. 패딩과 마진은 간격 해석을 공유할 수 있지만, 색의 불투명도까지 같은 분기에 넣을 이유는 없습니다. 원본은 이름 공간과 값 정책을 등록 자료로 드러내고, 최종 선언은 기능을 아는 함수가 만들도록 두었습니다.

다음 장에서는 이렇게 만든 선언을 조건 안으로 넣는 변형을 읽습니다. `hover`와 `md`, `group-hover`가 단순한 문자열 접두사가 아니라 서로 다른 AST 연산이라는 점을 확인하겠습니다.
