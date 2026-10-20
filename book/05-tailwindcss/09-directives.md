# 9장. 지시문은 같은 컴파일러를 다른 의도로 부릅니다

소스에서 우연히 발견한 `missing`은 무시할 수 있는데, `@apply missing`은 왜 오류일까요? 이 차이만 보면 오류 처리의 불일치로 생각하기 쉽습니다. 그러나 호출 경로를 따라가 보니 같은 후보 생성 함수를 쓰면서도 호출자의 의도가 달랐습니다. 앞의 단어는 클래스일 가능성이 있는 문자열이고, 뒤의 단어는 작성자가 반드시 펼쳐 달라고 요구한 이름입니다.

이 부의 마지막 장에서는 `@utility`, `@apply`, `@custom-variant`, `@variant`, `@source`를 읽습니다. 각각 별개의 문자열 치환 기능으로 보기보다, 지금까지 본 디자인 시스템과 AST 생성 경로에 어떤 정보를 더하는지 따라가겠습니다. 특히 정의를 먼저 모으고, 의존성을 정렬하고, 마지막에 사용 위치로 옮기는 순서에 주목합니다.

## 지시문을 만났다고 즉시 출력하지 않습니다

`index.ts`는 `@utility`를 만나면 중첩 여부와 내용의 존재를 먼저 확인합니다. CSS 규칙 안에 어디든 정의를 허용하면 등록의 범위와 시점을 별도로 정해야 합니다. 원본은 최상위 정의라는 계약을 둡니다.

```ts
// =======================
// 예제 9.1: 사용자 유틸리티의 정의 위치와 내용 확인 (packages/tailwindcss/src/index.ts 224~236행)
// =======================
    if (node.name === '@utility') {
      if (ctx.parent !== null) {
        throw new Error('`@utility` cannot be nested.')
      }

      if (node.nodes.length === 0) {
        throw new Error(
          `\`@utility ${node.params}\` is empty. Utilities should include at least one property.`,
        )
      }

      let utility = createCssUtility(node)
      if (utility === null) {
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.ts#L224-L236)

비어 있는 정의도 거절합니다. 이름만 등록하고 실제 선언이 하나도 없다면 사용자가 문법을 잘못 적었는지 판단하기 어렵습니다. 소스에서 넓게 모은 후보를 조용히 버리는 경로와 달리, 명시적인 정의 자체가 잘못되었을 때는 준비 단계에서 오류를 보고합니다. 요청의 강도가 다른 것입니다.

`createCssUtility`가 반환하는 것은 바로 완성된 규칙이 아니라 디자인 시스템에 등록할 함수입니다. 현재 AST를 읽으면서 정의를 모아 두고, 테마와 기본 유틸리티가 준비된 뒤 등록할 수 있습니다. 소스에서 정의가 등장하는 시점과 실제 등록 함수가 실행되는 시점을 분리합니다.

이렇게 모아 두면 뒤에 정의된 이름을 앞에서 사용할 수도 있습니다. `.button { @apply badge; }`가 먼저 나오고 `@utility badge`가 뒤에 있더라도, 정의를 전부 수집한 뒤 적용하면 이름을 찾을 수 있습니다. 문서를 한 줄씩 읽으면서 그 자리에서 모두 펼치는 구현은 이런 앞쪽 사용을 처리하기 어렵습니다.

## 정적 사용자 유틸리티도 등록된 생성 함수입니다

정적 `@utility`를 처리하는 마지막 분기는 짧습니다.

```ts
// =======================
// 예제 9.2: 사용자 정의 본문을 복제하는 정적 생성 함수 (packages/tailwindcss/src/utilities.ts 6429~6436행)
// =======================
  if (isValidStaticUtilityName(name)) {
    return (designSystem: DesignSystem) => {
      designSystem.utilities.static(name, () => node.nodes.map(cloneAstNode))
    }
  }

  return null
}
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utilities.ts#L6429-L6436)

원본은 사용자 정의 본문을 별도의 클래스 문자열 치환 사전에 넣지 않습니다. 기본 `flex`와 같은 `designSystem.utilities`에 정적 생성 함수를 등록합니다. 따라서 후보 파서와 정렬, 변형 적용이 같은 경로를 사용할 수 있습니다. 사용자 정의라는 이유로 다른 출력 파이프라인을 새로 만들지 않습니다.

생성할 때 `cloneAstNode`를 쓰는 것도 중요합니다. `badge`와 `hover:badge`, `badge!`는 같은 정의에서 출발해도 각자의 변형과 중요 표시를 가집니다. 하나의 본문 객체를 그대로 공유하면 한 후보의 변환이 다른 후보에 남을 수 있습니다. 등록된 정의는 재사용하되 생성된 AST는 필요에 맞게 분리합니다.

이 구조 덕분에 `@utility badge { display: flex; color: red; }`는 여러 선언을 가진 유틸리티가 됩니다. 8장의 선언 개수 정렬도 같은 방식으로 적용됩니다. 일반 CSS 선택자 블록을 하나 추가하는 것과 사용자 유틸리티를 등록하는 것의 차이는 여기 있습니다. 등록된 정의는 후보와 변형, 컴파일 순서의 일부가 됩니다.

## 함수형 정의는 값의 모든 부분을 소비해야 합니다

`@utility tab-size-*`처럼 끝에 `-*`가 있는 정의는 함수형 유틸리티가 될 수 있습니다. 본문에는 `--value(integer)`, `--value([integer])`, 테마 이름 공간 같은 값 해석 요청을 둘 수 있습니다. 이 표기는 브라우저가 그대로 실행할 함수가 아니라 생성 단계에서 후보 값으로 대체할 구문입니다.

원본의 주석은 값이 해석되지 않으면 해당 선언을 제거하고, 슬래시를 분수로 소비할지 값과 수정자로 나눌지 일관되게 결정해야 한다고 설명합니다. 같은 후보의 일부를 두 가지 의미로 동시에 사용하는 것을 막는 규칙입니다. 앞 장들의 분수와 수정자 구분이 사용자 정의 문법에도 이어집니다.

실제 생성 함수는 먼저 정의의 AST를 복제하고 사용 여부와 해석 성공 여부를 따로 기록합니다.

```ts
// =======================
// 예제 9.3: 값 함수의 존재와 실제 해석 성공을 분리 (packages/tailwindcss/src/utilities.ts 6270~6298행)
// =======================
        let atRule = cloneAstNode(node)

        let value = candidate.value
        let modifier = candidate.modifier

        // Functional CSS utilities must resolve at least one `--value(…)`.
        // Use `--default(…)` inside `--value(…)` for the omitted-value case.

        // Whether `--value(…)` was used
        let usedValueFn = false

        // Whether any of the declarations successfully resolved a `--value(…)`.
        // E.g:
        // ```css
        // @utility tab-size-* {
        //   tab-size: --value(integer);
        //   tab-size: --value(--tab-size);
        //   tab-size: --value([integer]);
        // }
        // ```
        // Any of these `tab-size` declarations have to resolve to a valid in
        // order to make the utility valid.
        let resolvedValueFn = false

        // Whether `--modifier(…)` was used
        let usedModifierFn = false

        // Whether any of the declarations successfully resolved a `--modifier(…)`
        let resolvedModifierFn = false
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utilities.ts#L6270-L6298)

`usedValueFn`과 `resolvedValueFn`은 다른 질문에 답합니다. 본문에 값 함수가 쓰였다는 사실만으로 현재 후보의 값을 처리할 수 있는 것은 아닙니다. 여러 선언이 서로 다른 형태를 시도할 수 있으며, 그중 적어도 하나가 실제 값으로 바뀌어야 함수형 유틸리티가 유효합니다.

수정자도 같은 방식으로 추적합니다. 후보에 `/2`가 붙었는데 어떤 선언도 그 값을 사용하지 않는다면 정상 결과로 남기지 않습니다. 사용자가 쓴 문법의 일부를 조용히 버리고 그럴듯한 CSS를 내보내는 것을 막습니다. 실패한 선언을 제거하는 국소 정책과 후보 전체의 유효성을 판단하는 정책이 따로 있습니다.

```ts
// =======================
// 예제 9.4: 값과 수정자, 분수 해석의 전체 일관성 확인 (packages/tailwindcss/src/utilities.ts 6363~6386행)
// =======================
        // Functional CSS utilities require `--value(…)`, and one of those
        // branches must resolve for the candidate to be valid.
        if (!usedValueFn || !resolvedValueFn) return null

        // Used `--modifier(…)` but nothing resolved
        if (usedModifierFn && !resolvedModifierFn && modifier !== null) return null

        // Resolved `--value(ratio)` and `--modifier(…)`, which is invalid
        if (resolvedRatioValue && resolvedModifierFn) return null

        // When a candidate has a modifier, then the `--modifier(…)` must
        // resolve correctly or the `--value(ratio)` must resolve correctly.
        if (modifier && !resolvedRatioValue && !resolvedModifierFn) return null

        // Resolved `--value(ratio)`, so all other declarations that didn't use
        // `--value(ratio)` should be removed. E.g.: `--value(number)` would
        // otherwise resolve for `foo-1/2`.
        if (resolvedRatioValue) {
          for (let [declaration, parent] of resolvedDeclarations) {
            let idx = parent.nodes.indexOf(declaration)
            if (idx !== -1) parent.nodes.splice(idx, 1)
          }
        }

```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utilities.ts#L6363-L6386)

값 함수가 없거나 하나도 해결되지 않으면 실패합니다. 분수와 수정자를 동시에 해결한 경우도 거절합니다. 분수가 해결되었다면 일반 숫자 해석으로 남아 있던 선언을 제거합니다. 하나의 문자열 조각을 두 방식으로 소비한 결과가 함께 남지 않도록 정리하는 것입니다.

실제 패키지 테스트는 작은 `tab-size-*` 정의로 숫자 값과 임의 숫자를 확인하고, 소비할 방법이 없는 수정자를 넣으면 결과가 없어야 함을 확인합니다. 이는 단순히 사용자 CSS가 출력에 복사되는지 보는 테스트가 아닙니다. 정의가 같은 후보 생성 계약에 들어왔는지 확인하는 테스트입니다.

## apply를 읽기 전에 정의부터 모읍니다

이제 `apply.ts`의 `substituteAtApply`로 들어갑니다. 함수의 시작에는 가상 루트와 세 가지 수집 자료가 있습니다.

```ts
// =======================
// 예제 9.5: apply 대체를 위한 부모, 의존성, 정의 목록 (packages/tailwindcss/src/apply.ts 10~28행)
// =======================
export function substituteAtApply(ast: AstNode[], designSystem: DesignSystem) {
  let features = Features.None

  // Wrap the whole AST in a root rule to make sure there is always a parent
  // available for `@apply` at-rules. In some cases, the incoming `ast` just
  // contains `@apply` at-rules which means that there is no proper parent to
  // rely on.
  let root = rule('&', ast)

  // Track all nodes containing `@apply`
  let parents = new Set<AstNode>()

  // Track all the dependencies of an `AstNode`
  let dependencies = new DefaultMap<AstNode, Set<string>>(() => new Set<string>())

  // Track all `@utility` definitions by its root (name)
  let definitions = new DefaultMap(() => new Set<AstNode>())

  // Collect all new `@utility` definitions and all `@apply` rules first
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/apply.ts#L10-L28)

입력 AST 전체를 `&` 규칙으로 감싸 항상 부모를 갖도록 합니다. 실제 최상위 입력에 `@apply`만 들어 있는 경우도 일관된 부모 경로를 사용하기 위한 장치입니다. 이 가상 루트가 반드시 최종 CSS에 새 선택자로 출력된다는 뜻은 아닙니다. 원래 AST를 수정할 때 순회 문맥을 안정적으로 만들기 위한 내부 구조입니다.

`parents`는 적용할 지시문을 포함한 노드, `dependencies`는 그 노드가 요구하는 유틸리티 이름, `definitions`는 이름에 대응하는 정의 노드들을 저장합니다. 세 자료는 비슷한 집합처럼 보여도 서로 다른 관계를 나타냅니다. 누가 일을 해야 하는지, 무엇을 먼저 필요로 하는지, 그 이름의 정의가 어디인지가 나뉘어 있습니다.

`@utility`를 읽을 때는 함수형 이름 끝의 `-*`를 제거해 루트 이름으로 정의를 모읍니다. `@apply`의 의존성도 후보 파서를 거쳐 루트로 찾습니다. 원시 문자열 전체를 정의 이름과 직접 비교하면 값과 변형이 붙은 후보를 찾기 어렵습니다. 앞 장에서 만든 구조화된 후보가 의존성 분석에도 재사용됩니다.

임의 속성은 등록된 유틸리티 정의를 조회할 필요가 없으므로 같은 의존 관계를 만들지 않습니다. `[color:red]`는 그 자리에서 선언을 만들 수 있지만 `badge`는 정의를 찾아야 합니다. 후보 종류가 생성 경로뿐 아니라 의존성의 존재 여부도 정합니다. 구조를 먼저 만들면 여러 단계가 그 구분을 다시 추측하지 않아도 됩니다.

## 의존하는 쪽보다 의존받는 쪽이 먼저입니다

`badge`가 `base`를 적용하고 `base`가 `flex`를 적용한다면, 바깥 `badge`를 펼치기 전에 안쪽 정의의 `@apply`를 해결해야 합니다. 원본은 **위상 정렬(topological sort)**로 이 순서를 만듭니다. 단순히 소스에서 먼저 등장한 정의부터 처리하지 않습니다.

```ts
// =======================
// 예제 9.6: 완료한 노드와 현재 경로의 노드를 구분 (packages/tailwindcss/src/apply.ts 81~96행)
// =======================
  // Topological sort before substituting `@apply`
  let seen = new Set<AstNode>()
  let sorted: AstNode[] = []
  let wip = new Set<AstNode>()

  function visit(node: AstNode, path: AstNode[] = []) {
    if (seen.has(node)) {
      return
    }

    // Circular dependency detected
    if (wip.has(node)) {
      // Next node in the path is the one that caused the circular dependency
      let next = path[(path.indexOf(node) + 1) % path.length]

      if (
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/apply.ts#L81-L96)

`seen`은 처리가 끝난 노드이고, `wip`는 현재 방문 중인 경로에 들어 있는 노드입니다. 이미 완료한 정의를 또 만나면 재사용하면 되지만, 아직 방문 중인 정의를 다시 만나면 순환입니다. 두 집합을 하나의 '방문함' 표시로 합치면 공유 의존성과 순환을 구분할 수 없습니다.

의존하는 정의들을 먼저 방문한 뒤 현재 노드를 완료 목록에 넣습니다.

```ts
// =======================
// 예제 9.7: 의존 정의를 먼저 끝내고 현재 노드를 기록 (packages/tailwindcss/src/apply.ts 136~154행)
// =======================
    wip.add(node)

    for (let dependencyId of dependencies.get(node)) {
      for (let dependency of definitions.get(dependencyId)) {
        path.push(node)
        visit(dependency, path)
        path.pop()
      }
    }

    seen.add(node)
    wip.delete(node)

    sorted.push(node)
  }

  for (let node of parents) {
    visit(node)
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/apply.ts#L136-L154)

`sorted.push(node)`가 재귀 방문 뒤에 있다는 점이 핵심입니다. `a`가 `b`를 필요로 한다면 `b`가 먼저 목록에 들어가고, 그 다음 `a`가 들어갑니다. 정의의 등장 순서를 바꾸더라도 의존 관계가 같으면 필요한 처리 순서는 유지될 수 있습니다. 문서의 배치와 실행해야 하는 변환 순서가 분리됩니다.

여러 정의가 같은 기반 유틸리티를 사용해도 `seen`이 완료한 노드를 다시 처리하지 않도록 합니다. 이 경우는 순환이 아닙니다. 같은 곳으로 들어오는 간선이 여러 개 있는 의존 그래프와 자기 경로로 되돌아오는 순환은 다릅니다. 실습에서 두 유틸리티가 같은 기반을 공유하는 사례와 서로를 적용하는 사례를 나누어 확인하는 이유입니다.

순환이 발견되면 원본은 단순히 최대 재귀 횟수에 도달하기를 기다리지 않습니다. 현재 경로에서 어떤 다음 정의가 순환을 만들었는지 찾아 구체적인 오류를 구성합니다. 정보가 가장 풍부한 지점에서 실패를 알리므로, 사용자는 출력이 비었다는 결과보다 문제의 원인을 가까이에서 볼 수 있습니다.

## 같은 후보 생성 함수를 다시 사용합니다

의존 순서를 정했으면 각 `@apply`의 후보들을 `compileCandidates`에 넘깁니다. 새로운 CSS 생성기를 만들지 않고 지금까지 읽은 파이프라인을 재사용합니다.

```ts
// =======================
// 예제 9.8: apply의 의도를 오류 정책으로 전달 (packages/tailwindcss/src/apply.ts 213~225행)
// =======================
      {
        // Parse the candidates to an AST that we can replace the `@apply` rule
        // with.
        let candidates = Object.keys(candidateOffsets)
        let compiled = compileCandidates(candidates, designSystem, {
          respectImportant: false,
          onInvalidCandidate: (candidate) => {
            // When using prefix, make sure prefix is used in candidate
            if (designSystem.theme.prefix && !candidate.startsWith(designSystem.theme.prefix)) {
              throw new Error(
                `Cannot apply unprefixed utility class \`${candidate}\`. Did you mean \`${designSystem.theme.prefix}:${candidate}\`?`,
              )
            }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/apply.ts#L213-L225)

여기에서는 `respectImportant: false`를 넘깁니다. 디자인 시스템 전체에 설정된 중요 표시를 적용 위치에 그대로 강제하지 않으려는 계약입니다. 그러나 후보 자체에 붙은 중요 표시까지 무조건 없애는 것은 아닙니다. 8장에서 `candidate.important`와 전역 정책의 플래그가 나뉘어 있던 이유가 이 호출부에서 드러납니다.

더 큰 차이는 `onInvalidCandidate`입니다. 일반 빌드에서는 무효 이름을 기억하고 넘어갈 수 있지만, 여기서는 후보를 왜 적용할 수 없는지 오류를 만듭니다. 접두사가 필요한 환경에서 빠졌는지, 명시적으로 제외된 이름인지, 변형이 없는지, 테마가 빠졌는지 등을 살펴 더 구체적인 메시지를 고릅니다.

이런 분기가 있다고 모든 실패 원인이 완벽히 진단된다고 약속하는 것은 아닙니다. 마지막에는 알 수 없는 유틸리티라는 일반 오류로 내려갈 수 있습니다. 그래도 후보를 사용한 맥락과 현재 환경을 이용해 가능한 원인을 더 가깝게 설명합니다. 핵심 생성기는 실패를 통지하고, 명시적인 적용을 요구한 호출자는 그 실패를 사용자 오류로 해석합니다.

이 구분이 장을 열었던 질문의 답입니다. 스캐너가 찾은 `missing`은 실제 클래스인지 확신할 수 없으므로 무시할 수 있습니다. `@apply missing`은 작성자가 그 이름으로 선언을 넣으라고 분명히 요청한 것이므로 조용히 사라지면 안 됩니다. 같은 내부 동작을 쓰면서도 바깥 계약은 다릅니다.

## 선택자 껍질은 버리고 내용만 넣습니다

후보 컴파일러가 만든 결과에는 클래스 선택자가 있습니다. 하지만 `.button { @apply flex; }` 안에 `.flex` 규칙을 그대로 넣고 싶은 것은 아닙니다. 적용 위치에 필요한 것은 그 규칙의 선언과 안쪽 조건입니다. 원본은 바깥 선택자를 벗겨 자식들을 삽입합니다.

```ts
// =======================
// 예제 9.9: 생성한 클래스 규칙의 자식을 적용 위치에 삽입 (packages/tailwindcss/src/apply.ts 319~335행)
// =======================
        // Collect the nodes to insert in place of the `@apply` rule. When a rule
        // was used, we want to insert its children instead of the rule because we
        // don't want the wrapping selector.
        let newNodes: AstNode[] = []
        for (let candidateNode of candidateAst) {
          if (candidateNode.kind === 'rule') {
            for (let child of candidateNode.nodes) {
              newNodes.push(child)
            }
          } else {
            newNodes.push(candidateNode)
          }
        }

        return WalkAction.Replace(newNodes)
      }
    })
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/apply.ts#L319-L335)

스타일 규칙이면 그 자식들을 넣고, 다른 종류의 노드이면 노드 자체를 넣습니다. 따라서 `hover:flex`처럼 안쪽 조건을 가진 후보를 적용할 때는 단순한 최상위 선언만 꺼내는 것으로 설명할 수 없습니다. 클래스 선택자 껍질을 제거한 뒤 남은 중첩 구조가 적용 위치에 들어갑니다.

삽입 전에 생성된 노드들은 복제됩니다. 후보 컴파일 결과는 캐시될 수 있으므로, 적용 위치의 소스 정보를 붙이거나 변환하면서 캐시 원본을 수정하면 다른 사용처가 영향을 받습니다. 정의를 재사용하고 결과를 각 위치에 맞게 분리하는 소유권 문제가 여기에서도 반복됩니다.

소스 위치는 원래 유틸리티 정의만 가리키지 않도록 조정합니다. 최종 선언이 이 자리에 생긴 직접적인 이유는 `@apply`이기 때문입니다. 원본은 후보별 오프셋을 기억해 해당 사용 구간에 위치를 연결하려고 합니다. 변환된 코드의 출처는 '어디에서 내용을 가져왔는가'와 '왜 여기에서 출력되었는가' 두 질문을 함께 고려해야 합니다.

이 부분은 단순한 문자열 치환으로 돌아가면 특히 어려워집니다. 중첩 조건을 보존하고, 캐시를 오염시키지 않고, 사용 위치를 기록하려면 트리와 노드 단위가 필요합니다. 2장에서 CSS를 먼저 AST로 만든 결정이 마지막 지시문 처리까지 지탱하는 셈입니다.

## keyframes와 mixin 표기는 다른 계약입니다

`@apply`를 어디에서나 같은 뜻으로 펼치지는 않습니다. 원본은 `@keyframes` 아래에 있는 `@apply`를 찾아 오류를 냅니다. 키프레임 안의 선언과 선택자 기반 유틸리티의 조건을 무조건 섞지 않겠다는 명시적인 제한입니다. 잘못된 위치를 나중의 출력 단계까지 넘기지 않습니다.

또한 이 버전의 `apply.ts`는 `--`로 시작하는 이름들을 별도로 모읍니다. 그런 이름만 있는 `@apply`는 CSS mixin을 의도한 것으로 보고 그대로 남기는 경로가 있습니다. 따라서 '최종 출력에는 어떤 `@apply`도 남지 않는다'고 일반화하면 이 실제 분기와 충돌합니다. Tailwind 유틸리티를 적용하는 지시문과 다른 CSS 구문이 같은 철자를 사용할 수 있습니다.

두 종류를 한 `@apply`에 섞으면 오류를 냅니다. 유틸리티 이름에 본문이 붙은 경우도 허용하지 않습니다. 구문이 겹친다고 어느 쪽 의미인지 추측해서 일부만 처리하지 않고, 분리해서 쓰도록 요구하는 계약입니다. 이 설명은 현재 원본의 처리 방식에 대한 것이며 다른 제안이나 브라우저 지원 상태를 확인한 주장으로 확대하지 않습니다.

실제 테스트는 `@apply --card;`가 그대로 남는 경우와 `@apply --card flex;`가 실패하는 경우를 나누어 봅니다. 일반적인 유틸리티 적용 테스트만으로는 이 경계를 놓칠 수 있습니다. 새로운 문법과 같은 이름을 공유하는 도구를 읽을 때는 익숙한 이름도 전체 분기를 다시 확인해야 합니다.

## 사용자 변형은 정의 순서와 의존 순서를 함께 가집니다

`@custom-variant`도 먼저 수집한 뒤 등록합니다. 선택자만 있는 형식은 그 선택자들로 노드를 감싸는 정적 변형을 만들고, 본문이 있는 형식은 `@slot`을 가진 트리를 이용합니다. 두 형식을 동시에 쓰면 오류를 냅니다. 무엇이 사용될 본문인지 모호하게 만들지 않습니다.

본문 안에 `@variant`가 있으면 다른 변형에 대한 의존성이 생깁니다. 원본은 그 이름들을 모아 위상 정렬합니다. 그런데 변형의 출력 순서는 CSS에서 정의한 순서에도 연결되어 있습니다. 의존성 때문에 실제 등록 순서를 바꾸면서 사용자에게 보이는 정렬 순서까지 바뀌면 안 될 수 있습니다.

```ts
// =======================
// 예제 9.10: 정렬 위치를 먼저 예약하는 사용자 변형 (packages/tailwindcss/src/index.ts 623~630행)
// =======================
  for (let name of customVariants.keys()) {
    // Pre-register the variant to ensure its position in the variant list is
    // based on the order we see them in the CSS.
    designSystem.variants.static(name, () => {})
  }

  // Register custom variants in order
  for (let variant of topologicalSort(customVariantDependencies, {
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.ts#L623-L630)

빈 함수로 이름을 먼저 등록해 정렬 위치를 확보합니다. 그 다음 의존성 순서대로 실제 함수를 등록합니다. 정렬상의 위치와 초기화가 가능한 순서라는 두 종류의 순서를 분리한 것입니다. 단순히 '정의는 순서대로 처리한다'고 설명하면 이 두 요구가 충돌하는 이유를 놓칩니다.

순환 의존성이 있으면 원본은 정의들의 관계를 CSS 조각으로 만들어 오류를 보고합니다. 유틸리티의 `@apply` 순환과 세부 구현은 다르지만 같은 원리가 적용됩니다. 서로를 필요로 하는 정의들을 한 번의 소스 순회로 즉시 완성할 수 없으므로 그래프와 완료 순서가 필요합니다.

정의용 `@custom-variant`는 최종 출력에서 제거됩니다. 반면 사용 위치의 `@variant`는 등록된 변형을 현재 노드에 적용하는 요청입니다. 이름이 비슷해도 하나는 환경을 만들고 다른 하나는 환경을 사용합니다. `@utility`와 `@apply`의 관계처럼 정의와 사용의 역할을 나누어 볼 수 있습니다.

## source는 파일을 읽는 명령이면서 코어의 반환 정보입니다

`@source`는 클래스 후보를 어디에서 얻을지 표현합니다. 그런데 코어가 지시문을 읽는 자리에서 모든 파일을 직접 탐색하는 것은 아닙니다. 경로 형태는 기준 경로와 패턴, 제외 여부를 모아 반환할 자료에 넣습니다. 실제 파일 탐색은 3장에서 읽은 스캐너와 통합 경계로 이어집니다.

```ts
// =======================
// 예제 9.11: 인라인 후보와 경로 정보를 서로 다른 곳에 수집 (packages/tailwindcss/src/index.ts 289~308행)
// =======================
      let source = path.slice(1, -1)

      if (inline) {
        let destination = not ? ignoredCandidates : inlineCandidates
        let sources = segment(source, ' ')
        for (let source of sources) {
          for (let candidate of expand(source)) {
            destination.push(candidate)
          }
        }
      } else {
        sources.push({
          base: ctx.context.base as string,
          pattern: source,
          negated: not,
        })
      }

      return WalkAction.ReplaceSkip([])
    }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.ts#L289-L308)

`inline`이면 후보 문자열을 공백으로 나누고 중괄호 확장으로 얻은 이름들을 목록에 넣습니다. 제외 표기가 있으면 `ignoredCandidates` 쪽으로 보냅니다. 파일을 읽어야 하는 패턴과 이미 완성된 이름 목록은 다르므로 같은 배열에 섞지 않습니다. 입력 문법의 종류가 나중의 처리 비용과 단계까지 정합니다.

일반 경로에는 `base`가 함께 저장됩니다. import된 CSS 안에 상대 경로 `@source`가 있을 수 있으므로 루트 작업 디렉터리 하나로 모든 패턴을 해석할 수 없습니다. 1장에서 로더가 내용뿐 아니라 기준 경로를 돌려주던 계약이 여기와 이어집니다. 파일을 불러온 문맥이 소스 탐색의 의미에도 영향을 줍니다.

지시문은 따옴표와 중첩, 본문 여부를 검증한 뒤 AST에서 제거합니다. 브라우저가 파일 탐색을 실행하도록 남기는 구문이 아니기 때문입니다. 다만 그 의미는 사라지지 않고 반환된 소스 정보나 인라인 후보 목록으로 옮겨갑니다. 지시문 제거를 단순 삭제로 읽지 말고 어디로 정보가 이동했는지 찾아야 합니다.

`@source not inline`으로 제외한 이름은 디자인 시스템의 무효 후보 집합에 먼저 넣습니다. 일반 스캔에서 발견된 실패 이름과 같은 자료구조를 사용하지만, 처리 시점은 더 이릅니다. `@apply`가 실행될 때 이 집합에는 명시적으로 제외된 이름이 들어 있으므로, 사용자가 금지한 유틸리티라는 구체적인 오류를 낼 수 있습니다. 집합의 내용도 수명에 따라 뜻이 달라질 수 있습니다.

## 모든 등록을 마친 뒤 적용합니다

여러 지시문을 읽고 나면 `index.ts`는 등록된 변형과 유틸리티를 이용해 사용 위치를 변환합니다. 순서가 짧은 몇 줄로 모여 있습니다.

```ts
// =======================
// 예제 9.12: 변형, 함수, apply를 대체한 뒤 삽입 노드를 준비 (packages/tailwindcss/src/index.ts 672~683행)
// =======================

  features |= substituteAtVariant(ast, designSystem)
  features |= substituteFunctions(ast, designSystem)
  features |= substituteAtApply(ast, designSystem)

  // Replace the `@tailwind utilities` node with a context since it prints
  // children directly.
  if (utilitiesNode) {
    let node = utilitiesNode as AstNode as Context
    node.kind = 'context'
    node.context = {}
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.ts#L672-L683)

`@variant`와 함수 치환을 처리한 뒤 `@apply`를 대체합니다. 그 다음 유틸리티 삽입 지점은 자식들을 직접 출력하는 context 노드로 바뀝니다. 후보 빌드가 나중에 새 규칙을 만들었을 때 이 위치에 넣을 수 있도록 준비하는 것입니다. `compile`이 단순히 파서만 호출하고 끝나지 않는 이유가 이제 전체적으로 보입니다.

`@utility` 정의는 그보다 더 뒤에서 제거됩니다. 주석은 내부의 `@apply`를 먼저 처리해야 해서 일찍 지울 수 없었다고 설명합니다. 정의를 등록하는 데 필요한 정보만 복사했다고 바로 원래 노드를 버리면, 의존성 분석과 본문 변환이 아직 필요한 경우를 놓칠 수 있습니다. 어떤 노드가 더 이상 필요 없는지는 마지막 소비자가 끝난 뒤에 판단해야 합니다.

이 순서에는 여러 장의 결정이 연결되어 있습니다. 파서는 구조와 위치를 보존하고, 수집 단계는 환경과 의존성을 만들고, 생성 함수는 후보를 AST로 바꾸고, 변형은 범위를 더하며, 정렬과 최적화가 최종 결과를 준비합니다. 지시문은 그 옆에 붙은 특별 기능이 아니라 같은 경로에 정보를 넣고 사용하는 다른 진입점입니다.

## 실행 검증은 정의 순서와 실패 의도를 바꿔 봅니다

`09-directives/reading-directives.test.ts`는 실제 `tailwindcss`를 호출합니다. 앞에서 사용하고 뒤에서 정의한 정적 유틸리티, 여러 단계의 `@apply`, 같은 기반을 공유하는 정의, 순환하는 정의를 따로 확인합니다. 정상 결과와 실패를 함께 보아야 의존성 정렬이 단순한 우연한 순회 순서에 기대지 않는지 알 수 있습니다.

정적 정의에 변형과 중요 표시를 각각 적용해 본문이 서로 오염되지 않는지도 확인합니다. 알 수 없는 명시적 적용은 오류여야 하지만 일반 후보 목록의 알 수 없는 이름은 전체 빌드를 중단하지 않아야 합니다. 같은 내부 함수에 어떤 실패 정책을 붙였는지 검증하는 사례입니다.

인라인 소스와 제외 후보는 파일 시스템을 만들지 않고 확인할 수 있습니다. 빈 후보 배열로 빌드해도 인라인 이름이 생성되고, 제외한 이름은 직접 전달해도 생기지 않아야 합니다. 경로형 `@source`는 반환된 `sources`의 기준 경로와 패턴을 확인합니다. 실제 Rust 파일 탐색을 실행한 검증과 혼동하지 않도록 코어의 반환 계약만 검사합니다.

미니 컴파일러에 남아 있는 사용자 유틸리티와 `@apply` 비교 테스트는 정의를 모으고 내용을 펼치는 짧은 손 추적입니다. 두 유틸리티가 서로를 참조할 때 완료된 집합과 현재 경로 집합이 왜 다른지 직접 적어 볼 수 있습니다. 그 작은 흐름을 확인한 뒤 원본의 위치 추적과 함수형 값, 사용자 변형 등록으로 돌아오면 각 단계가 추가로 책임지는 정보가 보입니다.

## 정리하면

- 정의 지시문은 먼저 수집하고 등록하며, 사용 지시문은 준비된 환경에서 처리합니다.
- 사용자 유틸리티도 기본 유틸리티와 같은 후보 생성과 정렬 경로를 사용합니다.
- 함수형 정의는 값과 수정자를 실제로 소비했는지 확인해 부분적인 성공을 남기지 않습니다.
- `@apply`는 의존성을 정렬하고 본문을 복제해 넣으며, 명시적 요청의 실패를 오류로 보고합니다.
- 사용자 변형의 정렬 위치와 의존 초기화 순서는 다르고, 소스 지시문의 정보는 스캐너 경계로 전달됩니다.

제가 이 마지막 연결부에서 중요하게 보는 것은 재사용이 같은 동작을 어디서나 같은 정책으로 호출한다는 뜻은 아니라는 점입니다. 후보를 CSS로 만드는 핵심은 공유하지만, 우연히 발견한 단어와 작성자가 요구한 적용은 다르게 실패해야 합니다. 공통 함수가 정보를 충분히 돌려주고 호출자가 의도를 더했을 때 두 요구를 함께 만족할 수 있었습니다.

이제 이 부에서 읽은 한 클래스의 여정을 다시 이어 볼 수 있습니다. 소스 텍스트의 구간이 후보가 되고, 후보는 환경 안에서 뜻을 얻고, 선언과 조건의 트리가 되어 일정한 순서로 출력됩니다. 다음 부의 맺음말에서는 이런 경계와 수명, 실패 정책을 상태 관리와 폼, 서버 상태 라이브러리에서 읽은 결정들과 함께 돌아보겠습니다.
