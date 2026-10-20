# 8장. 먼저 발견한 클래스가 먼저 출력되지는 않습니다

클래스 목록을 뒤집었는데 CSS 출력은 그대로입니다. 이 결과만 보면 어딘가에서 이름을 가나다순처럼 정렬할 것이라고 예상하기 쉽습니다. 그런데 `compile.ts`의 비교 함수는 변형을 먼저 보고, 속성 순서를 보고, 선언 개수를 본 다음에야 이름을 비교합니다. 출력 순서는 문자열 목록의 정렬보다 훨씬 많은 결정을 담고 있었습니다.

앞 장들에서 후보를 구조로 나누고, 테마를 조회하고, 선언을 만들고, 변형을 적용했습니다. 이제 여러 후보의 결과를 한 스타일시트에 모아야 합니다. 이 장에서는 `compileCandidates`의 입구부터 정렬 정보 수집, 규칙 생성, 최적화와 출력 캐시까지 따라갑니다. '같은 선언을 만들었다'와 '같은 스타일시트를 만들었다'의 차이를 읽는 장입니다.

## 후보 하나는 여러 규칙이 될 수 있습니다

`compileCandidates`는 원시 후보를 받아 결과 AST와 정렬 정보를 돌려줍니다. 시작 부분의 자료구조부터 보면 이후 코드가 어떤 상황을 허용하는지 알 수 있습니다.

```ts
// =======================
// 예제 8.1: AST 노드마다 별도의 정렬 정보를 준비 (packages/tailwindcss/src/compile.ts 11~24행)
// =======================
export function compileCandidates(
  rawCandidates: Iterable<string>,
  designSystem: DesignSystem,
  {
    onInvalidCandidate,
    respectImportant,
  }: { onInvalidCandidate?: (candidate: string) => void; respectImportant?: boolean } = {},
) {
  let nodeSorting = new Map<
    AstNode,
    { properties: { order: number[]; count: number }; variants: bigint; candidate: string }
  >()
  let astNodes: AstNode[] = []
  let matches = new Map<string, Candidate[]>()
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/compile.ts#L11-L24)

`nodeSorting`의 키는 후보 문자열이 아니라 AST 노드입니다. 후보 하나가 여러 해석과 생성 함수를 거쳐 여러 규칙을 만들 수 있기 때문입니다. 각 규칙은 사용한 속성과 선언 개수가 다를 수 있으므로 같은 문자열에 정렬 정보 하나만 붙이면 충분하지 않습니다. 생성 결과의 단위와 입력의 단위를 구별한 구조입니다.

반면 `matches`는 원시 문자열을 후보 배열에 연결합니다. 이 자료는 파싱 결과를 보관하는 단계입니다. 문자열 하나에서 여러 후보 객체가 나올 수 있다는 계약이 여기에서도 유지됩니다. `Map<string, Candidate[]>`와 `Map<AstNode, ...>`는 비슷한 맵 두 개가 아니라 서로 다른 단계의 관계를 나타냅니다.

`properties` 안에 `order`와 `count`가 따로 있습니다. 어떤 속성을 사용하는지와 선언이 몇 개인지는 같은 정보가 아닙니다. 같은 속성이 두 번 나올 수도 있고, 정렬 표에 없는 사용자 정의 속성이 선언 개수에는 포함될 수도 있습니다. 뒤의 비교 함수가 두 정보를 다른 목적으로 사용하기 때문에 처음부터 구별합니다.

`variants`는 `bigint`입니다. 변형 이름 목록을 매번 비교하는 대신, 정렬 그룹을 비트 집합으로 표현합니다. 이 숫자는 스타일의 의미 자체를 담는 것이 아니라 정렬에 필요한 변형 조합을 압축한 자료입니다. 실제 적용에 쓰인 변형 객체와 정렬용 정보가 다른 형태라는 점을 기억하면 좋습니다.

## 실패한 후보는 여러 지점에서 드러납니다

첫 반복문은 이미 실패했다고 알려진 이름을 건너뛰고, 그렇지 않으면 후보를 파싱합니다.

```ts
// =======================
// 예제 8.2: 이전 실패와 현재 파싱 실패를 구분 (packages/tailwindcss/src/compile.ts 26~40행)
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

`invalidCandidates`는 같은 환경에서 다시 처리할 필요가 없는 이름을 기억합니다. 소스 스캐너가 일반 단어도 전달할 수 있으므로 실패 결과 역시 반복될 수 있습니다. 성공한 CSS만 캐시하면 같은 무효 단어를 계속 파싱하게 됩니다. 실패를 데이터로 남기는 이유는 예외적인 오류를 숨기려는 것이 아니라, 이 파이프라인에서 실패 후보가 정상적으로 많이 나타날 수 있기 때문입니다.

파싱 결과가 비면 콜백을 부르고 다음 이름으로 넘어갑니다. 반대로 후보 객체가 생겨도 아직 생성에 실패할 수 있습니다. 테마 값이 없거나 유틸리티가 수정자를 받아들이지 않거나 변형이 적용되지 않으면 결과 규칙이 없습니다. 그래서 뒤의 생성 반복에는 `found`라는 별도 표시가 있습니다.

```ts
// =======================
// 예제 8.3: 여러 해석 중 실제 규칙이 나온 경우만 성공 (packages/tailwindcss/src/compile.ts 50~59행)
// =======================
  // Create the AST
  for (let [rawCandidate, candidates] of matches) {
    let found = false

    for (let candidate of candidates) {
      let rules = designSystem.compileAstNodes(candidate, flags)
      if (rules.length === 0) continue

      found = true

```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/compile.ts#L50-L59)

하나의 해석이 실패했다고 다른 해석까지 즉시 버리지 않습니다. 모든 후보를 검토하면서 규칙이 하나라도 만들어졌는지 기록합니다. 마지막까지 결과가 없으면 그 원시 문자열을 무효 후보로 알립니다. 구문 분석 성공과 실제 코드 생성 성공을 하나의 불리언으로 합치지 않은 구조입니다.

이 구분은 오류를 찾을 때도 유용합니다. `bg-missing`이 출력되지 않는다면 먼저 루트와 값으로 해석되었는지, 그다음 색을 찾았는지, 마지막으로 변형이 적용되었는지 나누어 볼 수 있습니다. '클래스가 안 된다'는 하나의 증상을 서로 다른 단계의 실패로 좁힐 수 있습니다. 파이프라인의 자료구조가 디버깅의 질문 순서도 만들어 줍니다.

## 선택자는 해석한 값이 아니라 원문에서 만듭니다

`compileAstNodes`는 기본 유틸리티의 선언들을 얻은 다음 클래스 선택자를 만듭니다. 이때 사용하는 것은 해석된 값이 아니라 `candidate.raw`입니다.

```ts
// =======================
// 예제 8.4: 원래 클래스 이름과 선언 정렬 정보를 연결 (packages/tailwindcss/src/compile.ts 141~157행)
// =======================
  let selector = `.${escape(candidate.raw)}`

  for (let nodes of asts) {
    let propertySort = getPropertySort(nodes)

    // If the candidate itself is important then we want to always mark
    // the utility as important. However, at a design system level we want
    // to be able to opt-out when using things like `@apply`
    if (candidate.important || respectImportant) {
      applyImportant(nodes)
    }

    let node: StyleRule = {
      kind: 'rule',
      selector,
      nodes,
    }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/compile.ts#L141-L157)

`bg-[red]`의 값은 `red`가 되었어도 HTML에 붙은 이름은 여전히 `bg-[red]`입니다. 선택자에서 그 원문을 잃으면 만든 선언을 실제 요소에 연결할 수 없습니다. 콜론과 대괄호 같은 문자는 CSS 선택자 문법에 맞게 이스케이프합니다. 값의 디코딩과 클래스 이름의 이스케이프는 서로 다른 방향의 변환입니다.

`getPropertySort`는 변형을 적용하기 전에 기본 선언 쪽에서 정렬 정보를 모읍니다. 유틸리티가 어떤 속성들을 다루는지와 변형이 어떤 조건을 더하는지는 별개의 정렬 축입니다. 두 정보를 따로 계산한 뒤 나중에 합칩니다. 선택자 문자열을 통째로 분석해 두 종류의 정보를 다시 추론하지 않습니다.

중요 표시도 여기에서 선언에 적용합니다. 후보 자체에 `!`가 있으면 항상 반영하지만, 디자인 시스템 전체의 important 정책은 `RespectImportant` 플래그에 따라 달라질 수 있습니다. `@apply`처럼 선언을 다른 규칙 안에 넣는 경로는 전역 정책을 따로 취급할 필요가 있습니다. 같은 후보 생성 함수를 여러 용도로 쓰기 위해 적용 범위를 명시합니다.

중요 표시를 붙이는 순회는 `at-root` 노드를 건너뜁니다. 유틸리티의 부가 키프레임이나 `@property`까지 일반 선언처럼 중요하게 만들면 의미가 달라질 수 있기 때문입니다. '모든 선언에 적용한다'는 설명도 어느 하위 트리가 해당 유틸리티의 직접 선언인지 구별해야 정확합니다.

## 변형을 비트 집합으로 바꿉니다

이제 생성한 각 규칙에 변형 순서를 붙입니다. 디자인 시스템이 변형 비교 결과를 정렬 그룹 인덱스로 만들었다는 점은 앞 장에서 읽었습니다.

```ts
// =======================
// 예제 8.5: 사용한 변형 그룹을 bigint 비트로 기록 (packages/tailwindcss/src/compile.ts 60~75행)
// =======================
      for (let { node, propertySort } of rules) {
        // Track the variant order which is a number with each bit representing a
        // variant. This allows us to sort the rules based on the order of
        // variants used.
        let variantOrder = 0n
        for (let variant of candidate.variants) {
          variantOrder |= 1n << BigInt(variantOrderMap.get(variant)!)
        }

        nodeSorting.set(node, {
          properties: propertySort,
          variants: variantOrder,
          candidate: rawCandidate,
        })
        astNodes.push(node)
      }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/compile.ts#L60-L75)

그룹 인덱스만큼 `1n`을 이동시켜 OR로 합칩니다. 변형이 없으면 0이고, 사용한 그룹의 비트들이 켜집니다. 같은 변형 그룹이 여러 번 나타나도 같은 비트만 켜집니다. 이 자료는 변형 적용 순서를 재현하려는 목록이 아니라 어떤 정렬 그룹들이 포함되었는지를 나타냅니다.

왜 일반 숫자가 아니라 `bigint`일까요? 코드가 변형 그룹 수만큼 비트를 사용하기 때문입니다. JavaScript의 일반 비트 연산 범위에 정렬 그룹을 억지로 맞출 필요 없이 더 많은 위치를 표현할 수 있습니다. 이 선택은 변형의 실제 CSS 의미를 바꾸지 않으면서 정렬용 자료의 표현 범위를 넓힙니다.

이 비트 집합만으로 모든 후보의 순서가 결정되지는 않습니다. 같은 변형을 사용하는 여러 유틸리티는 같은 비트 집합을 가질 수 있습니다. 그때는 속성 순서와 선언 개수, 이름이 다음 기준이 됩니다. 정렬 키를 하나의 숫자로 전부 압축하지 않고 독립적인 축을 순서대로 비교합니다.

순서가 바뀐 변형 조합이 같은 비트 집합을 갖더라도 적용 트리가 같다는 뜻은 아닙니다. AST는 후보의 변형 배열대로 이미 만들어졌고, 정렬 키는 그 이후 별도로 계산됩니다. 의미의 동등성과 출력 순서의 동률은 다른 관계입니다. 이 구분이 없으면 비트 연산을 보고 변형 순서는 중요하지 않다고 잘못 결론 내릴 수 있습니다.

## 속성 순서표에는 라이브러리의 정책이 있습니다

속성 정렬은 CSS 속성 이름의 사전순이 아닙니다. `property-order.ts`의 배열이 순서표입니다. 일부 주석은 그 순서를 고른 질문을 그대로 남깁니다.

```ts
// =======================
// 예제 8.6: 넓은 범위의 inset을 개별 방향보다 먼저 배치 (packages/tailwindcss/src/property-order.ts 1~19행)
// =======================
export default [
  'container-type',

  'pointer-events',
  'visibility',
  'position',

  // How do we make `inset-x-0` come before `top-0`?
  'inset',
  'inset-inline',
  'inset-block',
  'inset-inline-start',
  'inset-inline-end',
  'inset-block-start',
  'inset-block-end',
  'top',
  'right',
  'bottom',
  'left',
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/property-order.ts#L1-L19)

`inset`과 축 방향 속성들을 개별 `top`, `right`, `bottom`, `left`보다 앞에 둡니다. 마진 쪽에도 넓은 범위와 개별 방향의 순서를 묻는 주석이 있습니다. 스타일시트에서 여러 유틸리티가 겹칠 때 어떤 종류의 규칙을 먼저 놓을지 라이브러리가 명시한 정책입니다.

이 배열을 브라우저의 공식 속성 우선순위라고 읽어서는 안 됩니다. CSS 자체가 속성 이름 목록에 이런 전역 순서를 부여하는 것이 아니라, Tailwind가 생성 규칙을 안정적으로 배치하기 위해 정한 순서입니다. 사용자가 HTML의 클래스 순서를 바꾸는 것으로 이 정책을 덮어쓰는 구조도 아닙니다.

순서표에는 실제 CSS 속성뿐 아니라 내부 정렬 목적의 이름도 있습니다. `--tw-container-component` 같은 항목은 관련 규칙을 어느 그룹 앞뒤에 둘지 표현합니다. 최종 출력의 문법과 컴파일러가 정렬에 사용하는 어휘가 완전히 같지 않은 것입니다. AST에 내부 노드가 있듯 정렬에도 내부 정보가 있습니다.

이 정책을 이해하면 스타일 충돌을 볼 때 HTML 문자열의 마지막 이름부터 보는 습관을 줄일 수 있습니다. 클래스의 나열 순서는 선택자가 어떤 CSS 규칙에 매칭되는지의 목록이지, 여기에서 생성된 규칙의 순서 그 자체가 아닙니다. 실제 출력과 정렬 기준을 확인해야 어느 선언이 뒤에 놓이는지 알 수 있습니다.

## 사용한 속성 목록과 선언 개수는 다르게 셉니다

`getPropertySort`는 선언 트리를 순회하며 정렬표 인덱스를 집합에 넣고 선언 개수는 별도로 늘립니다.

```ts
// =======================
// 예제 8.7: 중첩 선언에서 정렬 정보를 모으는 준비 (packages/tailwindcss/src/compile.ts 349~367행)
// =======================
function getPropertySort(nodes: AstNode[]) {
  // Determine sort order based on properties used
  let order = new Set<number>()
  let count = 0
  let q: AstNode[] = nodes.slice()

  let seenTwSort = false

  while (q.length > 0) {
    // SAFETY: At this point it is safe to use TypeScript's non-null assertion
    // operator because we guarded against `q.length > 0` above.
    let node = q.shift()!
    if (node.kind === 'declaration') {
      // Empty strings should still be counted, e.g.: `--tw-foo:;` is valid
      if (node.value === undefined) continue

      count++

      if (seenTwSort) continue
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/compile.ts#L349-L367)

`nodes.slice()`로 시작한 큐는 원래 노드 배열을 직접 줄이지 않으면서 순회할 수 있게 합니다. 규칙이나 at-rule이면 자식을 큐에 추가합니다. 기본 유틸리티도 여러 중첩 규칙을 만들 수 있으므로 최상위 선언만 보는 것으로는 충분하지 않습니다. 단, 모든 내부 노드 종류를 무조건 내려가는 것은 아니며 코드가 지정한 규칙 종류를 따릅니다.

값이 `undefined`인 선언은 세지 않고 빈 문자열은 셉니다. 주석은 `--tw-foo:;` 같은 빈 사용자 정의 속성 선언이 유효하다는 예를 듭니다. 거짓 같은 값인지 한 번에 검사하면 빈 문자열까지 사라질 수 있습니다. 데이터의 '없음'과 '비어 있음'을 구별하는 결정이 정렬 정보에도 영향을 줍니다.

속성 인덱스는 집합에 넣기 때문에 같은 속성이 반복되어도 순서 목록에는 한 번만 들어갑니다. 반면 `count`는 선언마다 증가합니다. 같은 속성의 fallback 선언을 여러 개 가진 규칙과 선언 하나인 규칙은 사용 속성 집합이 같아도 개수가 다를 수 있습니다. 두 정보를 따로 수집한 이유가 여기에서 드러납니다.

## --tw-sort는 출력할 속성이 아닙니다

정렬 정보 수집에는 특별한 선언도 있습니다. `--tw-sort`가 알려진 순서표 항목을 값으로 가지면, 그 항목을 정렬 기준에 추가하고 이후 속성 인덱스 수집을 멈춥니다.

```ts
// =======================
// 예제 8.8: 내부 정렬 힌트와 자식 규칙 순회 (packages/tailwindcss/src/compile.ts 369~390행)
// =======================
      if (node.property === '--tw-sort') {
        let idx = GLOBAL_PROPERTY_ORDER.indexOf(node.value ?? '')
        if (idx !== -1) {
          order.add(idx)
          seenTwSort = true
          continue
        }
      }

      let idx = GLOBAL_PROPERTY_ORDER.indexOf(node.property)
      if (idx !== -1) order.add(idx)
    } else if (node.kind === 'rule' || node.kind === 'at-rule') {
      for (let child of node.nodes) {
        q.push(child)
      }
    }
  }

  return {
    order: Array.from(order).sort((a, z) => a - z),
    count,
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/compile.ts#L369-L390)

`seenTwSort`가 켜져도 선언 개수는 계속 셉니다. 앞에서 `count++`가 먼저 실행되기 때문입니다. 또한 힌트를 만나기 전에 이미 모은 인덱스를 지우는 코드는 없습니다. 따라서 이 기능을 '기존 목록을 언제나 하나의 값으로 완전히 대체한다'고 설명하면 정확하지 않습니다. 실제 순서와 상태 갱신을 함께 읽어야 합니다.

이 힌트가 필요한 이유는 내부 구현 속성만으로 사람이 기대하는 유틸리티 가족을 판단하기 어려운 경우가 있기 때문입니다. `size`처럼 폭과 높이를 함께 다루거나 여러 사용자 정의 변수를 사용하는 기능이 특정 위치에 정렬되어야 할 수 있습니다. 생성 함수가 내부 선언으로 정렬 의도를 전달하고, 정렬 단계가 그것을 소비합니다.

최적화는 `--tw-sort` 선언을 최종 CSS에 남기지 않습니다. 이 선언은 브라우저가 사용할 사용자 값이 아니라 컴파일 단계 사이의 정보입니다. 원본의 `optimizeAst`는 선언 변환의 시작에서 이 속성을 건너뜁니다. 임시 정보가 어디에서 생성되고 어디에서 소비·제거되는지 끝까지 따라가야 전체 설계가 보입니다.

실제 패키지 테스트에서는 내부 힌트를 사용하는 유틸리티를 빌드한 뒤 최종 출력에 `--tw-sort`가 없는지 확인합니다. 내부 정렬 정보를 직접 고정하는 대신 사용자에게 나가는 결과가 깨지지 않는지 보는 검증입니다. 정렬 기준의 존재와 출력에 남길 정보의 경계를 함께 지킵니다.

## 비교 함수는 네 단계로 읽습니다

이제 실제 `sort` 비교 함수를 읽을 차례입니다. 먼저 변형 비트 집합을 비교합니다.

```ts
// =======================
// 예제 8.9: 변형 순서가 가장 먼저 적용 (packages/tailwindcss/src/compile.ts 83~95행)
// =======================
  astNodes.sort((a, z) => {
    // SAFETY: At this point it is safe to use TypeScript's non-null assertion
    // operator because if the ast nodes didn't exist, we introduced a bug
    // above, but there is no need to re-check just to be sure. If this relied
    // on pure user input, then we would need to check for its existence.
    let aSorting = nodeSorting.get(a)!
    let zSorting = nodeSorting.get(z)!

    // Sort by variant order first
    if (aSorting.variants - zSorting.variants !== 0n) {
      return Number(aSorting.variants - zSorting.variants)
    }

```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/compile.ts#L83-L95)

주석은 `nodeSorting.get(node)!`의 단언이 왜 가능한지도 설명합니다. 바로 앞에서 모든 결과 노드에 정렬 정보를 넣었으므로, 여기에서 정보가 없으면 외부 입력 오류가 아니라 내부 구현 오류입니다. 같은 비어 있을 수 있는 맵 조회라도 어느 경계에서 쓰는지에 따라 검사 여부가 달라집니다. 사용자 입력을 믿는 것과 이미 세운 불변식을 이용하는 것은 다릅니다.

변형 순서가 같으면 두 속성 인덱스 배열의 공통 앞부분을 지나갑니다. 첫 번째 다른 인덱스에서 순서를 정하고, 같으면 선언 개수와 이름으로 내려갑니다.

```ts
// =======================
// 예제 8.10: 속성, 선언 개수, 이름으로 동률을 해소 (packages/tailwindcss/src/compile.ts 97~117행)
// =======================
    let offset = 0
    while (
      offset < aSorting.properties.order.length &&
      offset < zSorting.properties.order.length &&
      aSorting.properties.order[offset] === zSorting.properties.order[offset]
    ) {
      offset += 1
    }

    return (
      // Sort by lowest property index first
      (aSorting.properties.order[offset] ?? Infinity) -
        (zSorting.properties.order[offset] ?? Infinity) ||
      // Sort by most properties first, then by least properties
      zSorting.properties.count - aSorting.properties.count ||
      // Sort alphabetically
      compare(aSorting.candidate, zSorting.candidate)
    )
  })

  return {
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/compile.ts#L97-L117)

속성 목록이 먼저 끝나면 해당 위치를 `Infinity`로 취급합니다. 단순히 첫 속성 하나만 비교하는 것이 아니라 공유한 앞부분 다음의 차이를 찾는 구조입니다. 여러 속성을 만드는 유틸리티를 하나의 대표 속성으로만 줄이지 않습니다. 서로 겹치는 규칙의 차이를 조금 더 구체적으로 반영할 수 있습니다.

속성 순서까지 같으면 선언이 많은 규칙을 먼저 둡니다. 여러 선언을 가진 사용자 정의 유틸리티와 더 좁은 유틸리티가 같은 종류의 속성을 다루는 상황을 생각할 수 있습니다. 다만 '큰 클래스는 항상 앞'이라는 일반 규칙으로 확대해서는 안 됩니다. 선언 개수는 변형과 속성 순서가 동률일 때만 사용되는 후순위 기준입니다.

마지막은 후보 이름의 비교입니다. 앞의 의미 기반 기준들이 모두 같아도 결과가 입력 순서에 따라 바뀌지 않도록 끝 기준을 둡니다. 이 기준 덕분에 파일을 읽는 순서나 집합에 넣는 순서가 달라도 같은 후보 집합은 같은 결과 순서로 모일 수 있습니다. 결정성은 정렬 함수 하나의 존재가 아니라 동률을 어떻게 끝까지 처리하는지에 달려 있습니다.

## 이름 비교도 숫자를 의식합니다

마지막의 `compare`는 단순한 `a < b`가 아닙니다. 두 이름에서 같은 위치에 숫자 구간이 나오면 그 구간을 숫자로 비교합니다. `p-2`와 `p-10`을 문자만 비교했을 때의 순서와 다를 수 있습니다.

```ts
// =======================
// 예제 8.11: 숫자 구간의 값을 먼저 비교 (packages/tailwindcss/src/utils/compare.ts 32~47행)
// =======================
      let aNumber = a.slice(aStart, aEnd)
      let zNumber = z.slice(zStart, zEnd)

      let diff = Number(aNumber) - Number(zNumber)
      if (diff) return diff

      // Fallback case if numbers are the same but the string representation
      // is not. Fallback to string sorting. E.g.: `0123` vs `123`
      if (aNumber < zNumber) return -1
      if (aNumber > zNumber) return 1

      // Continue with the next character otherwise short strings will appear
      // after long ones when containing numbers. E.g.:
      // - bg-red-500/70
      // - bg-red-500
      continue
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utils/compare.ts#L32-L47)

숫자 값이 같지만 표기가 다르면 문자열로 동률을 풀고, 계속 같은 경우에는 다음 문자로 진행합니다. 숫자 구간을 만났다는 이유로 나머지 이름을 비교하지 않으면 `bg-red-500`과 수정자가 붙은 이름의 관계가 불안정해질 수 있습니다. 주석은 짧은 이름과 긴 이름의 사례를 들어 그 이유를 설명합니다.

이 함수도 후보의 의미를 다시 해석하는 것은 아닙니다. 이미 정렬의 마지막 기준까지 내려온 이름들을 재현 가능한 방식으로 비교합니다. 숫자 구간의 크기를 반영하지만 테마의 실제 색이나 간격 값을 조회하지 않습니다. 이름 비교와 값 비교를 구별해야 정렬이 왜 이렇게 나왔는지 설명할 수 있습니다.

이 단계의 테스트는 같은 속성과 선언 개수를 가진 숫자 이름들을 사용합니다. 입력 배열을 뒤집어도 결과가 같고, 숫자 부분이 예상 순서로 배치되는지 확인합니다. 앞선 변형이나 속성 기준이 먼저 차이를 만들면 이름 비교 자체를 검증하지 못하므로 입력을 작게 고르는 것이 중요합니다.

## 정렬된 AST를 넣을 자리는 이미 정해져 있습니다

`compileCandidates`가 규칙을 반환하면 빌더는 그 결과를 처음 기억해 둔 유틸리티 위치에 넣습니다. `@tailwind utilities`는 준비 단계에서 자식을 바로 출력하는 context 노드로 바뀌어 있으므로, 새 규칙은 그 자리에 들어갈 수 있습니다.

이 설계는 CSS 문자열 맨 끝에 생성 결과를 붙이는 것과 다릅니다. 사용자 스타일시트 안의 레이어나 다른 규칙과의 위치 관계를 보존할 수 있습니다. 의미를 만드는 단계가 출력 위치를 새로 추측하지 않도록, 입력을 읽을 때부터 위치 노드를 기억해 둔 것입니다. 1장에서 보았던 `utilitiesNode`가 이제 실제 결과를 받습니다.

그다음 `optimizeAst`는 내부 정보와 사용하지 않는 항목을 정리합니다. 테마 사용 추적, 키프레임 유지, 내부 정렬 선언 제거처럼 출력에 필요한 형태로 바꾸는 작업이 여기와 연결됩니다. 정렬이 끝났다고 곧바로 모든 노드를 그대로 문자열로 내보내는 것은 아닙니다. 생성과 정리와 직렬화는 서로 다른 단계입니다.

`toCss`는 남은 트리를 일정한 형식으로 출력합니다. 이 코어 경로에서는 중첩 규칙도 AST의 구조대로 문자열에 나타날 수 있습니다. 선언 비교 테스트가 최종 CSS 전체의 동등성을 뜻하지 않는 이유가 여기에 있습니다. 같은 값이 있어도 선택자, 조건, 레이어와 위치가 다르면 다른 스타일시트입니다.



```ts
// =======================
// 예제 8.12: 직접 선언이 있는 규칙에서는 안쪽 중첩을 남길 수 있습니다 (packages/tailwindcss/src/ast.ts 1020~1058행)
// =======================

          // Once we hit a rule that has at least one declaration, then we can
          // stop handling the nested selectors.
          //
          // This ensures that browser devtools can at least show _something_
          // for a given rule. This also means that we can leverage CSS nesting
          // which is better for gzip results due to increased repetition.
          //
          // E.g.:
          //
          // ```css
          // .a {
          //   &[b] {
          //     color: red;
          //     &:hover {
          //       color: blue;
          //     }
          //   }
          // }
          // ```
          //
          // ↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓↓
          //
          // ```css
          // .a[b] {          /* ← flattened */
          //   color: red;    /* ← saw a declaration, therefore */
          //   &:hover {      /* ← we keep this nested syntax */
          //     color: blue;
          //   }
          // }
          // ```
          if (node.nodes.some((child) => child.kind === 'declaration')) {
            // Emitting each child instead of the node itself because we do want
            // to flatten the current node and its selector that is already
            // pushed to the stack.
            for (let child of node.nodes) emit(child)
            return WalkAction.Skip
          }
          break
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/ast.ts#L1020-L1058)

원본은 선택자를 이어 붙여 평탄화하는 경로를 가지면서도, 직접 선언이 있는 규칙에서는 안쪽 중첩을 보존할 수 있습니다. 주석은 브라우저 개발자 도구에서 규칙을 확인할 수 있게 하는 목적과 반복되는 표기의 압축 효과를 설명합니다. 따라서 생성 직후의 트리를 그대로 출력한다고도, 모든 중첩을 항상 평탄화한다고도 설명할 수 없습니다. 최적화가 선택자와 선언의 배치를 함께 보고 최종 모양을 정합니다.

## 노드 수가 같으면 언제 이전 출력을 쓸까요

빌더는 새로운 후보를 받아도 출력이 달라지지 않으면 이전 결과를 재사용하려고 합니다. 후보를 컴파일한 뒤 규칙 수를 확인하는 분기에는 중요한 가정이 주석으로 적혀 있습니다.

```ts
// =======================
// 예제 8.13: 추가만 한다는 계약 아래에서 출력 재사용 (packages/tailwindcss/src/index.ts 801~814행)
// =======================
      // CSS. This currently assumes that we only add new ast nodes and never
      // remove any.
      if (!didAddExternalVariable && previousAstNodeCount === newNodes.length) {
        compiled ??= optimizeAst(ast, designSystem, opts.polyfills)
        return compiled
      }

      previousAstNodeCount = newNodes.length

      utilitiesNode.nodes = newNodes

      compiled = optimizeAst(ast, designSystem, opts.polyfills)
      return compiled
    },
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.ts#L801-L814)

새 노드 수가 이전과 같고 외부 변수 사용도 새로 추가되지 않았다면 기존 최적화 결과를 반환합니다. 이것은 아무 AST 두 개의 동등성을 노드 수로 판정해도 된다는 일반 규칙이 아닙니다. 후보와 AST를 추가만 하고 제거하지 않는다는 빌더의 계약 아래에서 사용되는 빠른 판단입니다. 환경을 바꾸지 않는다는 수명 조건도 함께 필요합니다.

같은 수의 노드라도 내용이 바뀔 수 있는 일반 편집기에서 이 방법을 쓰면 틀립니다. 하지만 이 경로는 새 후보가 유효한 규칙을 추가했는지 확인하는 상황입니다. 주석이 가정을 명시하는 이유는 최적화의 안전 범위가 그 계약에 달려 있기 때문입니다. 빠른 경로를 옮겨 쓸 때 조건도 함께 옮겨야 합니다.

외부 CSS 변수 사용은 예외입니다. 새 클래스 규칙이 없어도 테마 변수의 유지 여부가 달라질 수 있으므로 `didAddExternalVariable`이 있으면 재최적화합니다. 규칙 수만 세면 이런 출력 변화를 놓칩니다. 서로 다른 종류의 변경을 별도의 신호로 기록한 결정이 최종 캐시의 정확성을 지킵니다.

무효 후보를 여러 번 넣는 경우에는 최초의 실패 결과가 디자인 시스템에 기억됩니다. 이후 호출은 그 이름을 다시 생성하려고 하지 않을 수 있습니다. 그러나 다른 테마나 다른 사용자 유틸리티를 가진 새 빌더에서는 같은 이름이 유효할 수 있습니다. 실패 캐시는 환경에 묶여 있으며 전역적인 '금지 클래스 목록'으로 읽으면 안 됩니다.

## 정렬 검증은 같은 입력 집합을 비교합니다

`08-compile-output/reading-output.test.ts`는 실제 패키지에 같은 후보 집합을 서로 다른 순서로 넣고 전체 CSS를 비교합니다. 선택자와 조건을 포함한 결과가 같아야 입력 순서 독립성을 확인할 수 있습니다. 선언 값만 정렬해서 비교하면 규칙 순서가 뒤집혀도 테스트가 통과할 수 있으므로 이 주장에는 충분하지 않습니다.

다른 테스트는 정적 유틸리티와 중요 표시 후보를 함께 생성해 선언 객체가 서로 오염되지 않는지 확인합니다. 숫자 이름의 동률 해소, 내부 정렬 속성 제거, 빈 후보 추가 시 기존 결과 유지도 각각 검증합니다. 하나의 큰 비교에 모든 정책을 묻기보다 어떤 분기가 막는 실패인지에 맞춰 관찰을 나눕니다.

미니 컴파일러의 `sort.ts`는 속성 인덱스를 모으고 비교 기준을 차례로 적용하는 과정을 손으로 따라가기 좋습니다. 작은 후보 목록을 뒤집어도 순서가 같은지 확인한 뒤 원본의 배열과 비트 집합으로 돌아옵니다. 여기에서 중요한 것은 작은 구현의 순서를 원본 정책으로 외우는 것이 아니라, 원본의 각 기준이 어떤 정보를 사용하고 어떤 동률을 남기는지 읽는 것입니다.

## 정리하면

- 후보와 생성 규칙은 일대일이 아니므로 AST 노드마다 정렬 정보를 붙입니다.
- 파싱 실패와 값·변형 적용 실패를 구별하고, 환경 안에서 무효 후보도 기억합니다.
- 출력 순서는 변형 비트 집합, 속성 순서 목록, 선언 개수, 후보 이름을 차례로 비교합니다.
- 내부 정렬 힌트는 생성과 정렬에 쓰인 뒤 최종 CSS에서 제거됩니다.
- 출력 캐시는 추가만 하는 빌더의 계약과 변수 사용 변화 신호에 기대어 동작합니다.

제가 이 정렬 코드에서 중요하게 보는 것은 결정적인 결과를 만들려면 마지막 동률까지 설명할 수 있어야 한다는 점입니다. 파일을 먼저 읽은 순서나 배열에 먼저 들어온 순서가 빈자리를 채우게 두면 실행 환경에 따라 결과가 흔들릴 수 있습니다. 원본은 어떤 의미를 먼저 비교하고 어디에서 이름 비교로 끝낼지를 코드로 적어 두었습니다.

다음 장에서는 사용자가 CSS 안에서 새 유틸리티와 변형을 정의하거나 기존 유틸리티를 펼칠 때를 읽습니다. 지금까지의 생성 파이프라인을 재사용하면서도, 명시적인 요청에는 왜 더 엄격하게 오류를 보고하는지 확인하겠습니다.
