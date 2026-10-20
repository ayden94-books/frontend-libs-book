# 1장. CSS를 준비하는 시간과 클래스를 받는 시간

처음 `compile`의 반환 타입을 읽었을 때 저는 이름을 한 번 더 확인했습니다. 컴파일 함수라면 CSS를 돌려줄 것 같은데, 실제로는 `build`라는 함수를 가진 객체가 나옵니다. 더구나 `compile`은 비동기이고 `build`는 동기입니다. 클래스 이름 하나를 CSS로 바꾸는 데 왜 두 번의 호출이 필요할까요?

이 질문을 따라가면 Tailwind CSS 4.3.3이 어떤 프로그램인지 보입니다. 파일에서 문자열을 찾는 일, 그 문자열의 의미를 정하는 일, 필요한 규칙을 모아 출력하는 일은 서로 다른 시점에 일어납니다. 우리가 화면에서 `p-4` 하나를 추가하는 것과 테마의 간격 기준을 바꾸는 것도 같은 변경이 아닙니다. 원본은 이 차이를 함수의 경계로 드러냅니다.

## 유틸리티 하나의 뜻은 어디에서 올까요

**유틸리티 CSS(utility CSS)**는 작은 스타일 규칙에 이름을 붙여 조합하는 방식입니다. `flex`에는 배치 방식이, `p-4`에는 여백을 구하는 규칙이 들어 있습니다. 그런데 이 둘은 같은 방식으로 만들어지지 않습니다. `flex`는 고정된 선언을 만들 수 있지만, `p-4`의 숫자를 실제 길이로 바꾸려면 테마가 필요합니다. 클래스 목록만 보고 모든 의미가 이미 완성되어 있다고 생각하면 이 차이를 놓치기 쉽습니다.

예를 들어 간격 기준을 `0.25rem`으로 둔 환경과 `1rem`으로 둔 환경에서 같은 `p-4`를 사용해 봅니다. 이름은 같아도 그 이름이 가리키는 계산은 서로 다른 변수 값에 기대게 됩니다. 반대로 같은 환경에서 `flex`를 쓰는 요소가 열 개가 되었다고 `display: flex` 규칙을 열 번 생성할 이유는 없습니다. 이름의 의미를 준비하는 일과 이름이 필요하다는 사실을 수집하는 일을 분리할 수 있습니다.

이 구분은 클래스를 미리 모두 적어 둔 사전과도 다릅니다. `w-[23px]`처럼 사용자가 직접 쓴 값은 정해진 이름 목록에서 찾는 것만으로 처리할 수 없습니다. 문자열을 읽고 구조를 알아낸 뒤 선언을 만들어야 합니다. 여기서 **컴파일러(compiler)**라는 말은 비유가 아니라 실제 작업을 설명합니다. 입력에 문법이 있고, 중간 자료가 있으며, 최종 CSS로 내려가는 변환 단계가 있습니다.

그렇다고 브라우저 대신 CSS 전체의 의미를 결정한다는 뜻은 아닙니다. Tailwind는 자신이 맡은 지시문과 후보를 해석하고, 최종 CSS의 계산과 적용은 브라우저에 남깁니다. 일반 테마 값에 `var(--spacing)` 같은 참조를 남기는 이유도 이 경계와 연결됩니다. 빌드할 때 정해야 하는 것과 실행할 때 값이 정해져도 되는 것을 구별하는 셈입니다.

## 공개 진입점에는 소스 파일 목록이 없습니다

먼저 `packages/tailwindcss/src/index.ts`에서 문자열을 받는 진입점을 읽겠습니다. 반환 타입과 준비 부분을 하나의 연속된 블록으로 보면 입력과 출력의 경계가 드러납니다.

```ts
// =======================
// 예제 1.1: CSS 문자열을 AST 빌더로 연결 (packages/tailwindcss/src/index.ts 820~833행)
// =======================
export async function compile(
  css: string,
  opts: CompileOptions = {},
): Promise<{
  sources: { base: string; pattern: string; negated: boolean }[]
  root: Root
  features: Features
  build(candidates: string[]): string
  buildSourceMap(): DecodedSourceMap
}> {
  let ast = CSS.parse(css, { from: opts.from })
  let api = await compileAst(ast, opts)
  let compiledAst = ast
  let compiledCss = css
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.ts#L820-L833)

입력은 `css`와 `opts`입니다. 여기에는 React 컴포넌트나 DOM 요소가 없습니다. `CSS.parse`는 CSS 문자열을 트리로 바꾸고, `compileAst`는 그 트리에서 컴파일 환경을 준비합니다. 같은 이름의 '파싱'으로 묶어 부르기 쉽지만, 문자에서 노드를 만드는 작업과 그 노드의 Tailwind 지시문을 해석하는 작업은 다른 층에 놓여 있습니다.

반환 타입의 `sources`와 `root`도 눈여겨볼 만합니다. 코어는 CSS에서 읽은 소스 설정을 바깥으로 돌려줍니다. 이 정보가 있다고 해서 코어 자신이 여기에서 폴더를 순회한다는 뜻은 아닙니다. 후보를 얻는 쪽이 어떤 경로를 살펴야 하는지 알려주는 계약입니다. 입력 CSS가 소스 탐색 정책을 표현하고, 실제 파일 처리는 그 정책을 이해하는 다른 층이 수행할 수 있습니다.

`from`은 원본 위치를 추적하는 데 쓰입니다. 파일명을 알고 있으면 오류와 소스 맵을 원본에 연결할 수 있지만, 메모리에 있는 CSS를 컴파일하는 데 반드시 파일이 필요한 것은 아닙니다. 따라서 이 부의 테스트는 파일 로딩 없이 작은 문자열만 넘길 수 있습니다. 환경 의존 기능이 선택적인 옵션으로 분리되어 있기 때문입니다.

이제 바로 이어지는 반환 객체를 봅니다. 준비해 둔 `api` 위에 문자열 출력용 `build`를 씌웁니다.

```ts
// =======================
// 예제 1.2: AST가 달라졌을 때만 CSS를 다시 출력 (packages/tailwindcss/src/index.ts 835~855행)
// =======================
  return {
    ...api,
    build(newCandidates) {
      let newAst = api.build(newCandidates)

      if (newAst === compiledAst) {
        return compiledCss
      }

      compiledCss = toCss(newAst, !!opts.from)
      compiledAst = newAst

      return compiledCss
    },

    buildSourceMap() {
      return createSourceMap({
        ast: compiledAst,
      })
    },
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.ts#L835-L855)

여기서 `build`가 받는 것은 새 후보 배열입니다. 파일 내용 전체를 다시 파싱하지도 않고, CSS에서 테마를 다시 읽지도 않습니다. 이미 만든 `api`에 후보를 전달하고, 돌아온 AST를 문자열로 바꿉니다. 공개 함수가 두 단계인 이유가 이제 조금 보입니다. CSS가 정하는 환경은 상대적으로 오래 유지하고, 그 환경에 새 이름을 계속 추가하려는 구조입니다.

`newAst === compiledAst`라는 비교에는 더 작은 약속도 들어 있습니다. 내부 빌더가 이전과 같은 참조를 돌려주면 문자열 출력도 다시 하지 않습니다. 두 트리를 깊게 비교하는 대신 내부에서 '출력이 달라지지 않았다'는 사실을 참조로 전달합니다. 이 비교가 안전하려면 내부 빌더가 그 참조 계약을 지켜야 합니다. 캐시는 바깥에서 임의로 붙인 장식이 아니라, 층 사이에서 주고받는 정보의 일부입니다.

`buildSourceMap`도 마지막으로 만들어진 `compiledAst`를 읽습니다. 최초 입력의 트리만 기억했다면 변환된 출력 위치를 설명할 수 없었을 것입니다. CSS 문자열과 소스 맵은 서로 다른 결과이지만 같은 최신 트리에 기대고 있습니다. 상태를 어디에 보관해야 두 결과가 어긋나지 않는지 보여 주는 작은 예입니다.

## 기다려야 하는 것은 후보가 아니라 환경입니다

왜 `compile`에는 `await`가 있고 `build`에는 없을까요? 단지 구현자가 비동기를 선호해서는 아닙니다. CSS를 준비하는 동안 외부 스타일시트나 모듈을 읽어야 할 수 있습니다. 그 경계는 `CompileOptions`에 명시되어 있습니다.

```ts
// =======================
// 예제 1.3: 외부 로딩을 호출자에게 맡기는 옵션 (packages/tailwindcss/src/index.ts 55~84행)
// =======================
type CompileOptions = {
  base?: string
  from?: string
  polyfills?: Polyfills
  loadModule?: (
    id: string,
    base: string,
    resourceHint: 'plugin' | 'config',
  ) => Promise<{
    path: string
    base: string
    module: Plugin | Config
  }>
  loadStylesheet?: (
    id: string,
    base: string,
  ) => Promise<{
    path: string
    base: string
    content: string
  }>
}

function throwOnLoadModule(): never {
  throw new Error('No `loadModule` function provided to `compile`')
}

function throwOnLoadStylesheet(): never {
  throw new Error('No `loadStylesheet` function provided to `compile`')
}
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.ts#L55-L84)

`loadStylesheet`는 식별자와 기준 경로를 받아 `path`, `base`, `content`를 돌려줍니다. 실제 내용만 있으면 충분해 보이지만, 불러온 파일 안에 다시 상대 경로 import가 있을 수 있습니다. 그래서 다음 해석의 기준인 `base`도 필요합니다. `path`는 어떤 파일에서 왔는지를 알리고, `content`는 파서가 읽을 입력을 제공합니다. 비슷해 보이는 세 필드가 서로 다른 질문에 답하고 있습니다.

기본 함수는 파일 시스템을 임의로 뒤지지 않고 오류를 냅니다. 로더를 주지 않았는데 `@import`를 넣으면 '알아서' 환경을 추측하는 대신 필요한 기능이 빠졌다고 알려줍니다. 이 선택 덕분에 코어는 특정 작업 디렉터리나 패키지 해석 정책을 자기 규칙으로 삼지 않습니다. 메모리에서 CSS를 공급하는 테스트도, 실제 파일을 읽는 통합도 같은 컴파일 경로를 사용할 수 있습니다.

`loadModule`에는 `plugin`과 `config`라는 자원 힌트도 있습니다. 두 종류의 모듈이 있다는 사실만 여기서 알아두면 됩니다. 코어는 호환 계층이 필요로 하는 외부 코드를 부를 통로를 제공하지만, 이 장의 클래스 생성 경로를 이해하기 위해 그 전체 호환 계층부터 읽을 필요는 없습니다. 경계의 타입을 먼저 읽으면 지금 따라가야 할 코드와 잠시 남겨둘 코드를 구별할 수 있습니다.

환경 준비가 끝나면 후보는 이미 메모리에 있는 테마와 등록 목록을 사용합니다. 이 경로에는 로더를 기다리는 호출이 없으므로 `build`는 동기식으로 결과를 반환할 수 있습니다. 비동기 여부를 함수 이름이나 크기로 판단하기보다, 어떤 외부 자원을 필요로 하는지로 판단한 설계입니다. 다른 도구를 만들 때도 초기 준비와 반복 작업의 수명을 나누는 데 옮겨 쓸 수 있습니다.

## CSS-first는 설정을 읽는 순서를 바꿉니다

**CSS-first 설정(CSS-first configuration)**이라는 말을 파일 확장자 취향으로만 받아들이면 중요한 부분을 놓칩니다. 원본에서는 CSS 안의 지시문을 읽어서 테마, 유틸리티, 변형, 소스 경로를 준비합니다. 그 환경이 만들어진 다음에 클래스 후보가 해석됩니다. 입력 언어 안에 환경을 만드는 구문이 들어 있다는 뜻입니다.

내부 `parseCss`의 시작에는 그 환경을 담을 자료들이 모여 있습니다.

```ts
// =======================
// 예제 1.4: import를 처리하고 컴파일 환경을 모을 자리 준비 (packages/tailwindcss/src/index.ts 151~167행)
// =======================
  let features = Features.None
  ast = [contextNode({ base }, ast)] as AstNode[]

  features |= await substituteAtImports(ast, base, loadStylesheet, 0, from !== undefined)

  let important = null as boolean | null
  let theme = new Theme()
  let customVariants = new Map<string, (designSystem: DesignSystem) => void>()
  let customVariantDependencies = new Map<string, Set<string>>()
  let customUtilities: ((designSystem: DesignSystem) => void)[] = []
  let firstThemeRule = null as StyleRule | null
  let utilitiesNode = null as AtRule | null
  let variantNodes: AtRule[] = []
  let sources: { base: string; pattern: string; negated: boolean }[] = []
  let inlineCandidates: string[] = []
  let ignoredCandidates: string[] = []
  let root = null as Root
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.ts#L151-L167)

첫 번째 `await`는 import를 대체하는 데 쓰입니다. import로 들어온 CSS 안에도 `@theme`나 `@utility`가 있을 수 있으므로, 환경을 모으기 전에 그 내용을 같은 처리 흐름 안으로 가져와야 합니다. 순서를 뒤집으면 현재 파일에 직접 쓴 정의는 보이는데 불러온 정의는 늦게 나타나는 문제가 생깁니다. 코드는 먼저 입력을 펼치고 그다음 의미를 모으는 순서를 택했습니다.

`theme` 하나만 만드는 것이 아니라 `customVariants`, `customUtilities`, `sources`, `inlineCandidates`, `ignoredCandidates`를 따로 만듭니다. 모두 CSS에서 읽은 정보이지만 나중에 쓰이는 시점과 방식이 다릅니다. 사용자 정의 유틸리티는 등록 함수로, 인라인 후보는 이름 목록으로, 소스는 기준 경로가 있는 패턴으로 보관합니다. 입력이 같다는 이유로 결과 자료까지 한 종류로 뭉치지 않습니다.

`firstThemeRule`과 `utilitiesNode`는 값 저장소가 아니라 나중에 출력을 끼워 넣을 위치입니다. 테마의 의미를 모으는 것과 테마 변수의 출력 위치를 기억하는 것도 분리되어 있습니다. 스타일시트에서 지시문이 사라진 뒤 결과가 어디에 있어야 하는지는 CSS의 다른 규칙과도 연결되므로, 단순히 문자열 끝에 결과를 붙일 수 없습니다.

이 부분을 읽으면 CSS-first의 의미가 조금 더 구체적이 됩니다. 사용자 정의 정보를 읽을 문법이 CSS와 나란히 있고, 그 정보는 컴파일 환경으로 옮겨집니다. 지시문의 원래 텍스트가 최종 출력까지 그대로 남을 필요는 없습니다. 우리가 `@theme`를 적었다고 브라우저가 Tailwind 테마를 실행하는 것이 아니라, 빌드 과정에서 그 지시문을 이해한 결과를 브라우저에 보내는 것입니다.

여기에서 일반 CSS 변수와 테마 변수도 구별해야 합니다. `:root`에 변수를 선언하는 것만으로는 그 이름이 자동으로 모든 유틸리티의 토큰이 되는 계약을 읽을 수 없습니다. 유틸리티가 어떤 네임스페이스를 조회하는지는 테마 등록과 생성 함수가 정합니다. 5장에서 이 구분을 자세히 읽겠습니다. 지금은 브라우저가 읽는 선언과 컴파일러가 등록하는 환경이 겹치면서도 같지는 않다는 점을 기억하면 됩니다.

## 디자인 시스템은 해석의 수명입니다

테마를 모으면 `buildDesignSystem`이 유틸리티와 변형을 준비합니다. 이름만 보면 거대한 전역 객체처럼 느껴지지만, 시작 부분은 함수 호출마다 새 환경을 만드는 코드입니다.

```ts
// =======================
// 예제 1.5: 한 테마에 묶인 등록 목록과 파싱 캐시 (packages/tailwindcss/src/design-system.ts 70~80행)
// =======================
export function buildDesignSystem(
  theme: Theme,
  utilitiesSrc?: SourceLocation | undefined,
): DesignSystem {
  let utilities = createUtilities(theme)
  let variants = createVariants(theme)

  let parsedVariants = new DefaultMap((variant) => parseVariant(variant, designSystem))
  let parsedCandidates = new DefaultMap((candidate) =>
    Array.from(parseCandidate(candidate, designSystem)),
  )
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/design-system.ts#L70-L80)

`createUtilities(theme)`와 `createVariants(theme)`가 같은 테마를 받습니다. 색과 간격은 유틸리티 쪽에서, 중단점은 변형 쪽에서 필요하지만 둘 다 같은 환경의 일부입니다. 그 아래의 `parsedVariants`와 `parsedCandidates`도 함수 안에 만들어집니다. 따라서 후보 문자열만 캐시 키로 쓰더라도 다른 테마를 가진 디자인 시스템과 결과를 공유하지 않습니다.

여기서 **캐시(cache)**의 안전성은 키 목록만 읽어서 판단할 수 없다는 사실을 배울 수 있습니다. '키가 문자열 하나니까 테마가 바뀌면 틀리지 않을까'라는 질문은 맞는 출발점입니다. 하지만 이 캐시가 어떤 객체 안에 있고, 그 객체를 언제 새로 만드는지를 함께 봐야 답할 수 있습니다. 원본은 해석 환경과 캐시의 수명을 맞춥니다. 환경이 달라진 두 빌더가 서로의 실패 결과를 물려받지 않습니다.

또 하나 눈에 띄는 점은 후보 파싱 결과를 `Array.from`으로 받는다는 것입니다. 파서가 하나의 객체만 돌려준다는 가정이 없습니다. 이름과 값의 경계가 여러 등록 루트와 맞을 수 있으므로 여러 후보를 검토할 여지를 남깁니다. 처음부터 `parse`를 '문자열 하나에서 정답 하나를 고르는 함수'로 생각하면 나중의 배열과 반복문이 불필요해 보일 수 있습니다.

생성 결과의 캐시는 한 단계 더 안쪽에 있습니다. 이 부분도 짧게 읽어 두겠습니다.

```ts
// =======================
// 예제 1.6: 후보로 만든 AST에 남은 함수와 변형 처리 (packages/tailwindcss/src/design-system.ts 82~106행)
// =======================
  let compiledAstNodes = new DefaultMap<number>((flags) => {
    return new DefaultMap<Candidate>((candidate) => {
      let ast = compileAstNodes(candidate, designSystem, flags)

      try {
        let nodes = ast.map((value) => value.node)

        // Arbitrary values (`text-[theme(--color-red-500)]`) and arbitrary
        // properties (`[--my-var:theme(--color-red-500)]`) can contain function
        // calls so we need evaluate any functions we find there that weren't in
        // the source CSS.
        substituteFunctions(nodes, designSystem)

        // JS plugins might contain an `@variant` inside a generated utility
        substituteAtVariant(nodes, designSystem)
      } catch (err) {
        // If substitution fails then the candidate likely contains a call to
        // `theme()` that is invalid which may be because of incorrect usage,
        // invalid arguments, or a theme key that does not exist.
        return []
      }

      return ast
    })
  })
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/design-system.ts#L82-L106)

후보를 AST로 바꾼 뒤에도 `substituteFunctions`가 한 번 더 등장합니다. 입력 CSS의 함수는 이미 처리했을 수 있지만, 임의 값 안의 `theme(...)`는 후보를 읽는 순간에야 새로 만들어집니다. 같은 종류의 변환이 두 군데 있다고 바로 중복으로 볼 수 없는 이유입니다. 노드가 태어난 시점이 다르기 때문에 필요한 처리 시점도 달라집니다.

이 안의 `catch`는 모든 오류를 감추자는 일반 규칙이 아닙니다. 주석이 설명하듯 후보 안의 함수가 잘못 사용되었거나 필요한 테마 키가 없을 수 있습니다. 그 후보를 생성할 수 없다는 뜻으로 빈 배열을 반환합니다. 뒤에서 볼 `@apply`는 이 실패를 다시 명시적인 오류로 바꿀 수 있습니다. 같은 내부 실패라도 호출자가 갖고 있는 의도에 따라 바깥의 처리 방식이 달라집니다.

## 클래스처럼 보이는 단어를 믿지 않습니다

소스 탐색과 컴파일을 한 함수로 합치지 않은 이유는 실패 경로에서 더 분명해집니다. Rust 추출기는 클래스 속성의 최종 값을 계산하지 않고 텍스트에서 후보를 찾습니다. 어떤 단어가 스타일 이름인지 확신할 수 없는 단계입니다. 그러므로 코어가 받은 후보에는 처음부터 무효한 이름이 섞여 있습니다.

원본은 이를 예외적인 시스템 고장으로 취급하지 않습니다. `compileCandidates`의 첫 반복문은 이전에 실패한 후보와 이번에 해석하지 못한 후보를 건너뜁니다.

```ts
// =======================
// 예제 1.7: 후보 검토와 실패 통지의 분리 (packages/tailwindcss/src/compile.ts 26~40행)
// =======================
  // Parse candidates and variants
  for (let rawCandidate of rawCandidates) {
    if (designSystem.invalidCandidates.has(rawCandidate)) {
      onInvalidCandidate?.(rawCandidate)
      continue // Bail, invalid candidate
    }

    let candidates = designSystem.parseCandidate(rawCandidate)
    if (candidates.length === 0) {
      onInvalidCandidate?.(rawCandidate)
      continue // Bail, invalid candidate
    }

    matches.set(rawCandidate, candidates)
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/compile.ts#L26-L40)

`onInvalidCandidate`는 선택적 콜백입니다. 컴파일러는 어떤 이름이 실패했는지 알려줄 수 있지만, 그 이름 때문에 전체 처리를 중단할지는 이 코드만으로 정하지 않습니다. 소스에서 넓게 모은 단어라면 무시할 수 있고, 사용자가 명시적으로 요구한 이름이라면 오류로 만들 수 있습니다. 검증과 실패 정책을 분리하면 같은 컴파일 함수를 여러 진입점에서 쓸 수 있습니다.

이 코드는 스캐너가 느슨하니 컴파일러도 무엇이든 허용한다는 뜻이 아닙니다. 오히려 앞에서 정보를 넓게 보존했으므로 뒤에서는 등록된 루트와 문법, 값, 변형을 확인해야 합니다. `bg-missing`은 색 이름처럼 생겨도 값이 없으면 CSS를 만들지 못합니다. 형태를 읽었다는 성공과 실제 선언을 생성했다는 성공을 구별해야 합니다.

실습의 `01-utility-css-and-v4/reading-pipeline.test.ts`는 실제 패키지에 `flex`와 알 수 없는 단어를 함께 넣습니다. 기대하는 것은 정상 후보의 규칙이 남고, 알 수 없는 이름의 규칙이 생기지 않는다는 것입니다. 이 테스트를 미니 컴파일러가 아니라 실제 패키지로 실행하면, '발견된 모든 단어가 출력되어야 한다'는 잘못된 가정을 바로 확인할 수 있습니다.

## build는 교체가 아니라 추가입니다

처음의 질문으로 돌아가 보겠습니다. 빌더가 준비한 환경 안에서 무엇을 기억하는지 보면 두 호출의 관계가 완성됩니다.

```ts
// =======================
// 예제 1.8: 빌더가 기억하는 후보와 출력 상태 (packages/tailwindcss/src/index.ts 726~744행)
// =======================
  // Track all invalid candidates
  function onInvalidCandidate(candidate: string) {
    designSystem.invalidCandidates.add(candidate)
  }

  // Track all valid candidates, these are the incoming `rawCandidate` that
  // resulted in a generated AST Node. All the other `rawCandidates` are invalid
  // and should be ignored.
  let allValidCandidates = new Set<string>()
  let compiled = null as AstNode[] | null
  let previousAstNodeCount = 0
  let defaultDidChange = false

  for (let candidate of inlineCandidates) {
    if (!designSystem.invalidCandidates.has(candidate)) {
      allValidCandidates.add(candidate)
      defaultDidChange = true
    }
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.ts#L726-L744)

실패한 후보는 디자인 시스템의 집합에, 들어온 후보는 `allValidCandidates`에 기억합니다. 이 변수 이름만 보고 집합에 들어가는 순간 모든 후보가 검증되었다고 읽지는 않아야 합니다. 실제 추가는 컴파일 전에도 일어나고, 뒤에서 실패하면 별도의 무효 집합이 그 이름을 거릅니다. 이름보다 삽입 시점과 사용 시점을 함께 읽는 편이 정확합니다.

반환된 `build`의 핵심 추가 경로는 다음과 같습니다.

```ts
// =======================
// 예제 1.9: 새 이름과 외부 CSS 변수 사용을 누적 (packages/tailwindcss/src/index.ts 760~784행)
// =======================
      let didChange = defaultDidChange
      let didAddExternalVariable = false
      defaultDidChange = false

      // Add all new candidates unless we know that they are invalid.
      let prevSize = allValidCandidates.size
      for (let candidate of newRawCandidates) {
        if (!designSystem.invalidCandidates.has(candidate)) {
          if (candidate[0] === '-' && candidate[1] === '-') {
            let didMarkVariableAsUsed = designSystem.theme.markUsedVariable(candidate)
            didChange ||= didMarkVariableAsUsed
            didAddExternalVariable ||= didMarkVariableAsUsed
          } else {
            allValidCandidates.add(candidate)
            didChange ||= allValidCandidates.size !== prevSize
          }
        }
      }

      // If no new candidates were added, we can return the original CSS. This
      // currently assumes that we only add new candidates and never remove any.
      if (!didChange) {
        compiled ??= optimizeAst(ast, designSystem, opts.polyfills)
        return compiled
      }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.ts#L760-L784)

이 반복문에는 삭제가 없습니다. `build(['flex'])` 다음에 `build(['grid'])`를 호출하면 두 번째 배열이 전체 목록을 대체하지 않습니다. 새 후보가 누적됩니다. `build([])` 역시 비우라는 명령이 아니라 추가할 후보가 없다는 뜻입니다. 주석도 새 후보를 추가하기만 하고 제거하지 않는다는 가정을 명시합니다.

이 계약을 놓치면 개발 도구에서 이상한 버그를 만들기 쉽습니다. 화면에서 클래스를 지운 뒤 빈 배열을 넣고 CSS가 비워지기를 기대할 수 있기 때문입니다. 하지만 이 함수는 문서의 현재 상태를 완전히 동기화하는 API가 아닙니다. 계속 들어오는 후보를 모으는 빌더입니다. 제거까지 반영한 새로운 결과가 필요하면 새 환경에서 전체 후보를 넣는 경계를 생각해야 합니다.

반복문 안에서 `--`로 시작하는 문자열은 또 다르게 처리됩니다. 이것은 유틸리티 이름이 아니라 외부에서 사용된 CSS 변수일 수 있습니다. 해당 변수를 사용했다고 테마에 표시하고, 출력이 바뀔 필요가 있는지 기록합니다. 클래스 하나가 새로 생기지 않아도 남겨야 할 변수 집합이 바뀔 수 있습니다. '출력 변경은 규칙 개수 변경뿐'이라는 단순한 판단을 피하기 위한 분기입니다.

이미 있던 후보만 들어오면 `didChange`가 거짓으로 남고, 준비된 AST를 반환합니다. 앞에서 본 공개 `build`의 참조 비교가 이 결과를 받아 문자열 출력도 건너뜁니다. 안쪽에서는 변화가 없다는 사실을 알고, 바깥에서는 그 사실을 참조로 전달받습니다. 서로 다른 층이 같은 후보를 다시 검사하지 않으면서 각자의 비용을 줄입니다.

실제 패키지 테스트는 첫 호출에서 `flex`, 다음 호출에서 `grid`를 넣고 마지막에 빈 배열을 넣습니다. 최종 결과에 두 선언이 남고 빈 호출이 결과를 지우지 않는지 확인합니다. 미니 컴파일러의 `compiler.test.ts`에도 같은 추가 흐름을 손으로 따라가는 테스트가 있습니다. 짧은 경로에서 집합이 커지는 모습을 확인한 뒤 이 원본으로 돌아오면, 변수 사용 추적과 캐시를 포함한 실제 계약이 더 잘 보입니다.

## 생성 위치가 없으면 무엇을 해야 할까요

빌더에는 후보를 처리하기 전에 확인하는 조건이 두 개 더 있습니다. 이름 목록이 들어왔다고 언제나 유틸리티를 출력하는 것은 아닙니다.

```ts
// =======================
// 예제 1.10: 기능과 유틸리티 삽입 위치에 따른 빠른 반환 (packages/tailwindcss/src/index.ts 746~758행)
// =======================
  return {
    sources,
    root,
    features,
    build(newRawCandidates: string[]) {
      if (features === Features.None) {
        return input
      }

      if (!utilitiesNode) {
        compiled ??= optimizeAst(ast, designSystem, opts.polyfills)
        return compiled
      }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.ts#L746-L758)

Tailwind 기능이 전혀 없는 입력이면 처음 AST를 반환합니다. 일반 CSS를 받았다는 이유만으로 불필요한 변환 결과를 만들 필요가 없습니다. `Features`는 어떤 기능을 사용했는지 기록한 비트 집합이며, 여기에서는 처리할 일이 있었는지를 빠르게 판단하는 데 쓰입니다. 등록된 기능의 종류를 숫자 하나로 함께 기록하되, 출력 정책은 필요한 지점에서 정합니다.

다음 조건은 `utilitiesNode`의 유무입니다. `@tailwind utilities`가 없으면 후보를 새로 생성해 넣을 자리가 없으므로 준비된 AST를 최적화해서 반환합니다. 그렇다고 CSS 안의 `@apply`까지 무시하는 것은 아닙니다. `@apply` 대체는 빌더가 반환되기 전의 준비 단계에서 이미 수행됩니다. '후보를 생성할 위치가 없다'와 '아무 Tailwind 기능도 처리하지 않는다'는 다른 상황입니다.

따라서 `.button { @apply flex; }`라는 입력은 명시적으로 요구한 선언을 펼칠 수 있으면서, 나중에 `build(['grid'])`로 들어온 후보는 별도 규칙으로 넣지 않을 수 있습니다. 이 차이는 실제 패키지 테스트에서 확인합니다. 함수 하나를 읽을 때도 반환 직전의 상태가 어떻게 만들어졌는지 거슬러 올라가야 한다는 예입니다.

이제 `compile`과 `build`의 경계는 단순한 성능 요령 이상으로 보입니다. 앞 단계는 CSS 지시문을 해석하고 환경과 위치를 준비합니다. 뒤 단계는 그 환경에 들어온 후보와 변수 사용을 누적해 필요한 출력만 갱신합니다. 두 단계의 책임이 달라서 오류를 보고하는 시점도, 캐시의 수명도, 동기와 비동기의 경계도 달라집니다.

## 정리하면

- `compile(css)`는 CSS를 파싱하고 해석 환경을 준비하며, `build(candidates)`는 그 환경에 후보를 추가합니다.
- 외부 스타일시트와 모듈 로딩은 옵션으로 주입됩니다. 그래서 환경 준비는 비동기이고 후보 빌드는 동기입니다.
- 테마와 등록 목록, 후보 캐시는 한 디자인 시스템의 수명을 공유합니다.
- 무효한 후보를 알리는 일과 전체 작업을 실패시키는 정책은 분리되어 있습니다.
- 빌더는 후보를 누적하고, 같은 AST 참조로 출력이 변하지 않았다는 사실을 전달합니다.

제가 이 진입점에서 배운 것은 빠른 코드를 만드는 방법보다, 무엇을 다시 해야 하는지 정확히 나누는 방법입니다. 입력이 조금 바뀌었다고 모든 것을 처음부터 할 필요는 없지만, 환경이 바뀌었는데 후보 캐시만 믿어도 안 됩니다. 두 종류의 변화를 다른 함수 호출로 표현한 덕분에 그 구분이 코드 밖에서도 보입니다.

다음 장에서는 가장 먼저 호출된 `CSS.parse` 안으로 들어갑니다. 세미콜론 하나가 언제 선언의 끝이고 언제 값의 일부인지, 그 판단이 어떻게 이후의 모든 변환을 지탱하는지 읽겠습니다.
