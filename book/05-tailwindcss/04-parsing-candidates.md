# 4장. 콜론 세 개를 같은 콜론으로 읽지 않기

`hover:[&:nth-child(2)]:[color:rgb(1,2,3)]`를 콜론으로 나누면 몇 조각이 나올까요? 콜론으로 구분된 후보라면 먼저 `split(':')`을 떠올리기 쉽습니다. 그런데 그 방법은 변형을 나누는 콜론뿐 아니라 가상 클래스의 콜론, 임의 속성의 콜론도 모두 잘라 버립니다. 문자열이 길어서 어려운 것이 아니라, 같은 문자가 서로 다른 문맥에 있기 때문에 어려운 것입니다.

앞 장의 스캐너는 이 전체 구간을 후보로 넘길 수 있습니다. 이제 `candidate.ts`는 그 문자열의 구조를 읽어야 합니다. 어느 부분이 변형이고, 어떤 루트가 등록되어 있으며, 나머지가 이름 붙은 값인지 임의 값인지 판단합니다. 다만 이 단계에서도 모든 뜻을 한 번에 확정하지 않습니다. 값의 의미는 뒤의 유틸리티 생성 함수가 알아야 하므로, 아직 남아 있는 가능성을 자료에 보존합니다.

## 먼저 밖에 있는 구분자만 찾습니다

원본은 구분자가 여러 의미로 쓰이는 문제를 `utils/segment.ts`에 모아 두었습니다. 이 함수는 지정한 문자를 찾되 괄호나 문자열 안의 구분자는 건너뜁니다. 후보 파서만을 위한 특별한 정규식이 아니라, 여러 구문에서 사용할 수 있는 작은 도구입니다.

```ts
// =======================
// 예제 4.1: 최상위 구분자에서만 문자열을 나누기 (packages/tailwindcss/src/utils/segment.ts 29~46행)
// =======================
export function segment(input: string, separator: string) {
  // SAFETY: We can use an index into a shared buffer because this function is
  // synchronous, non-recursive, and runs in a single-threaded environment.
  let stackPos = 0
  let parts: string[] = []
  let lastPos = 0
  let len = input.length

  let separatorCode = separator.charCodeAt(0)

  for (let idx = 0; idx < len; idx++) {
    let char = input.charCodeAt(idx)

    if (stackPos === 0 && char === separatorCode) {
      parts.push(input.slice(lastPos, idx))
      lastPos = idx + 1
      continue
    }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utils/segment.ts#L29-L46)

`stackPos === 0`이 핵심입니다. 지금 어떤 괄호 안에도 들어 있지 않을 때만 분리합니다. `[&:nth-child(2)]`를 읽는 동안에는 바깥 대괄호가 스택에 있으므로 안쪽 콜론을 그대로 둡니다. 대괄호를 빠져나온 뒤의 콜론은 다시 변형 구분자가 될 수 있습니다. 문자 자체가 아니라 상태와 문자를 함께 보고 뜻을 정합니다.

`lastPos`는 아직 결과로 내보내지 않은 조각의 시작입니다. 구분자를 만났을 때 그 앞까지 잘라 넣고 시작 위치를 다음 문자로 옮깁니다. 마지막에는 남은 구간을 한 번 더 넣습니다. 그래서 구분자가 없는 문자열도 조각 하나가 되고, 빈 문자열도 빈 조각 하나가 됩니다. 나중에 후보 파서가 `pop()`의 존재를 믿는 근거가 이 계약입니다.

이 함수는 구분을 담당하지 전체 문법의 적합성을 모두 판정하지는 않습니다. 결과 조각이 비어 있는지, 등록된 변형인지, 값이 허용되는지는 호출자가 다시 확인합니다. 문자열을 나눌 수 있다는 성공과 유효한 후보라는 성공을 같은 것으로 취급하면 안 됩니다. 좁은 도구는 좁은 질문에 정확하게 답해야 재사용할 수 있습니다.

## 괄호 깊이만 세면 부족합니다

괄호 처리는 세 종류의 여는 문자를 각각 대응하는 닫는 문자로 바꿔 스택에 넣습니다. 스택의 원소는 '안쪽이다'라는 불리언이 아니라 지금 기다리는 문자입니다.

```ts
// =======================
// 예제 4.2: 괄호의 종류와 깊이를 함께 기억 (packages/tailwindcss/src/utils/segment.ts 72~96행)
// =======================
      case OPEN_PAREN:
        closingBracketStack[stackPos] = CLOSE_PAREN
        stackPos++
        break
      case OPEN_BRACKET:
        closingBracketStack[stackPos] = CLOSE_BRACKET
        stackPos++
        break
      case OPEN_CURLY:
        closingBracketStack[stackPos] = CLOSE_CURLY
        stackPos++
        break
      case CLOSE_BRACKET:
      case CLOSE_CURLY:
      case CLOSE_PAREN:
        if (stackPos > 0 && char === closingBracketStack[stackPos - 1]) {
          // SAFETY: The buffer does not need to be mutated because the stack is
          // only ever read from or written to its current position. Its current
          // position is only ever incremented after writing to it. Meaning that
          // the buffer can be dirty for the next use and still be correct since
          // reading/writing always starts at position `0`.
          stackPos--
        }
        break
    }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utils/segment.ts#L72-L96)

여는 괄호를 만나면 현재 위치에 닫는 문자를 쓰고 깊이를 늘립니다. 닫는 문자가 마지막으로 기다리던 문자와 맞으면 깊이를 줄입니다. 따라서 안쪽 함수의 괄호를 닫았다고 바깥 대괄호까지 닫힌 것으로 보지 않습니다. `[calc(...)]`처럼 종류가 섞인 입력을 읽으려면 이 구별이 필요합니다.

원본의 버퍼는 함수 바깥에 있는 `Uint8Array(256)`입니다. 호출마다 새 배열을 만들지 않으려는 선택인데, 바로 위 주석은 안전하게 공유할 수 있는 이유를 적어 둡니다. 함수가 동기적이고, 재귀적으로 자신을 부르지 않으며, 단일 스레드 환경에서 실행된다는 조건입니다. 공유 버퍼라는 최적화만 베끼고 이 전제를 빼면 다른 맥락에서는 틀릴 수 있습니다.

스택을 줄일 때 이전 값을 지우지 않는 것도 주석으로 설명합니다. 읽거나 쓰는 위치는 언제나 현재 스택 위치이며, 새 깊이로 올라갈 때 먼저 새 값을 씁니다. 다음 호출은 `stackPos = 0`부터 시작하므로 예전 내용이 남아 있어도 사용 중인 구간을 침범하지 않습니다. 버퍼를 비우지 않아도 된다는 결론은 '어차피 괜찮다'가 아니라 접근 순서에서 나옵니다.

여기서 고정 버퍼를 쓴다는 사실만으로 무제한 깊이의 모든 입력을 처리한다고 설명해서는 안 됩니다. 코드가 다루는 도구의 목적과 조건을 그대로 읽어야 합니다. 이 장에서 배울 것은 특정 크기 숫자보다, 공유 상태를 도입할 때 재진입 여부와 읽기 전에 쓰는 순서까지 근거로 남긴 방식입니다.

## 문자열 안의 괄호는 스택에 넣지 않습니다

괄호만 추적해도 여전히 부족합니다. `[content:'a:b']` 안의 콜론은 문자열의 일부이고, 따옴표 안에 괄호가 있어도 바깥 균형에는 영향을 주지 않아야 합니다. 원본은 문자열을 만나면 닫는 따옴표까지 내부 반복으로 소비합니다.

```ts
// =======================
// 예제 4.3: 이스케이프와 문자열을 건너뛰는 순서 (packages/tailwindcss/src/utils/segment.ts 48~71행)
// =======================
    switch (char) {
      case BACKSLASH:
        // The next character is escaped, so we skip it.
        idx += 1
        break
      // Strings should be handled as-is until the end of the string. No need to
      // worry about balancing parens, brackets, or curlies inside a string.
      case SINGLE_QUOTE:
      case DOUBLE_QUOTE:
        // Ensure we don't go out of bounds.
        while (++idx < len) {
          let nextChar = input.charCodeAt(idx)

          // The next character is escaped, so we skip it.
          if (nextChar === BACKSLASH) {
            idx += 1
            continue
          }

          if (nextChar === char) {
            break
          }
        }
        break
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utils/segment.ts#L48-L71)

역슬래시는 다음 문자를 함께 건너뛰게 합니다. 문자열 안에서도 역슬래시 뒤 따옴표를 종료 표시로 착각하지 않도록 같은 규칙을 적용합니다. 이 순서가 없다면 값 안의 따옴표 하나 때문에 그 뒤의 콜론이나 슬래시가 갑자기 최상위 구분자로 보일 수 있습니다. 작은 어휘 규칙의 오류가 후보 전체의 구조를 바꿉니다.

파서에 긴 정규식 대신 이런 순회가 등장하는 이유도 여기에 있습니다. 단순히 콜론 앞뒤 패턴을 맞추는 것이 아니라 지금 열린 여러 종류의 괄호와 문자열을 기억해야 합니다. 원본의 주석도 JavaScript 정규식의 재귀 한계를 언급하며 작은 상태 기계를 택한 이유를 설명합니다. 사용하는 도구가 표현할 수 있는 문제의 범위를 먼저 확인한 선택입니다.

`segment`는 콜론뿐 아니라 슬래시, 쉼표, 공백을 나눌 때도 사용됩니다. 구분자를 매개변수로 받고 나머지 문맥 처리를 공유하기 때문입니다. 다만 호출자는 어떤 구분자를 어느 언어 층에서 사용하는지 알아야 합니다. 슬래시를 나누는 규칙을 재사용한다고 슬래시의 의미까지 공통이라는 뜻은 아닙니다. 그 의미 차이가 잠시 뒤 분수와 수정자에서 드러납니다.

## prefix는 처음에 떼어 냅니다

이제 `parseCandidate`의 시작으로 돌아갑니다. 함수는 제너레이터이며, 디자인 시스템을 함께 받습니다. 문자열의 모양만이 아니라 현재 등록된 문법을 알아야 한다는 뜻입니다.

```ts
// =======================
// 예제 4.4: 최상위 변형을 나누고 접두사 계약을 확인 (packages/tailwindcss/src/candidate.ts 317~337행)
// =======================
export function* parseCandidate(input: string, designSystem: DesignSystem): Iterable<Candidate> {
  // hover:focus:underline
  // ^^^^^ ^^^^^^           -> Variants
  //             ^^^^^^^^^  -> Base
  let rawVariants = segment(input, ':')

  // A prefix is a special variant used to prefix all utilities. When present,
  // all utilities must start with that variant which we will then remove from
  // the variant list so no other part of the codebase has to know about it.
  if (designSystem.theme.prefix) {
    if (rawVariants.length === 1) return null
    if (rawVariants[0] !== designSystem.theme.prefix) return null

    rawVariants.shift()
  }

  // Safety: At this point it is safe to use TypeScript's non-null assertion
  // operator because even if the `input` was an empty string, splitting an
  // empty string by `:` will always result in an array with at least one
  // element.
  let base = rawVariants.pop()!
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/candidate.ts#L317-L337)

`theme.prefix`가 있으면 첫 조각이 그 접두사여야 합니다. 맞는 접두사를 제거한 다음에는 나머지 코드가 그것을 일반 변형처럼 다시 처리하지 않습니다. 주석은 이 제거 덕분에 다른 부분이 접두사를 알 필요가 없어진다고 설명합니다. 여러 함수에 같은 조건문을 흩뿌리기보다 입구에서 특별한 구문을 정리합니다.

접두사는 아무 위치에 붙여도 되는 표식이 아닙니다. `tw`를 접두사로 정했다면 `tw:hover:flex`의 첫 조각을 확인하는 계약입니다. 같은 글자가 뒤쪽에 있다는 것만으로 충분하지 않습니다. 순서를 입구에서 확정해 두면 뒤의 변형 목록은 접두사가 제거된 순수한 적용 목록이 됩니다. 출력할 원래 이름은 별도의 `raw`에 남아 있으므로 정보를 잃지는 않습니다.

`rawVariants.pop()`은 마지막 조각을 기본 유틸리티 부분으로 꺼냅니다. 앞의 콜론들이 바깥 구분자라는 사실은 `segment`가 보장했습니다. 그래서 여기에서는 괄호 안의 콜론을 다시 걱정하지 않습니다. 단계별 계약이 맞물리면 뒤의 코드는 앞에서 끝낸 판단을 반복할 필요가 없습니다.

## 변형은 오른쪽부터 기록합니다

변형 목록을 해석하는 반복문은 뒤에서 앞으로 이동합니다. 클래스 문자열에 보이는 순서와 배열에 담는 순서가 반대입니다.

```ts
// =======================
// 예제 4.5: 적용할 순서로 변형을 저장 (packages/tailwindcss/src/candidate.ts 339~346행)
// =======================
  let parsedCandidateVariants: Variant[] = []

  for (let i = rawVariants.length - 1; i >= 0; --i) {
    let parsedVariant = designSystem.parseVariant(rawVariants[i])
    if (parsedVariant === null) return

    parsedCandidateVariants.push(parsedVariant)
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/candidate.ts#L339-L346)

`hover:md:flex`라면 먼저 `md`, 다음에 `hover`를 파싱합니다. 뒤의 컴파일러는 이 배열 순서대로 기존 노드를 감쌀 수 있습니다. 안쪽 조건을 먼저 만들고 바깥 조건을 나중에 씌우는 방식입니다. 문자열의 읽기 순서와 AST를 구성하는 순서가 다르다는 점을 자료구조에서 미리 반영했습니다.

어떤 변형 하나가 파싱되지 않으면 후보 전체를 끝냅니다. 알 수 없는 변형을 지우고 나머지 `flex`만 생성하면 조건부로 적용하려던 스타일이 무조건 적용되는 결과가 됩니다. 실패한 조건을 버리는 것이 안전한 축소처럼 보여도 실제로는 의미를 바꾸는 셈입니다. 원본은 부분 성공을 만들어 내지 않고 그 후보를 내보내지 않습니다.

변형의 파싱 성공도 최종 적용 성공을 모두 보장하지는 않습니다. 등록된 형태로 읽었더라도 실제 노드에 적용할 수 없는 조합이 있을 수 있습니다. 그때는 `compile.ts`의 적용 경로가 다시 실패할 수 있습니다. 이 장의 반복문은 '어떤 변형인가'를 확인하고, 7장의 코드는 '이 노드에 어떻게 적용할 수 있는가'를 확인합니다.

## important와 정적 이름은 따로 봅니다

기본 부분에서 중요 표시를 떼어내는 코드는 짧습니다. 뒤에 붙은 `!`를 먼저 보고, 그렇지 않을 때 앞쪽의 기존 표기를 확인합니다.

```ts
// =======================
// 예제 4.6: 중요 표시를 읽고 정적 이름을 먼저 내보내기 (packages/tailwindcss/src/candidate.ts 348~373행)
// =======================
  let important = false

  // Candidates that end with an exclamation mark are the important version with
  // higher specificity of the non-important candidate, e.g. `mx-4!`.
  if (base[base.length - 1] === '!') {
    important = true
    base = base.slice(0, -1)
  }

  // Legacy syntax with leading `!`, e.g. `!mx-4`.
  else if (base[0] === '!') {
    important = true
    base = base.slice(1)
  }

  // Check for an exact match of a static utility first as long as it does not
  // look like an arbitrary value.
  if (designSystem.utilities.has(base, 'static') && !base.includes('[')) {
    yield {
      kind: 'static',
      root: base,
      variants: parsedCandidateVariants,
      important,
      raw: input,
    }
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/candidate.ts#L348-L373)

한쪽을 읽은 다음 `else if`로 다른 쪽을 건너뜁니다. 양 끝의 표시를 모두 느슨하게 지워 주는 정규화가 아닙니다. 중요 여부는 불리언에 담고, 선택자에 써야 하는 원래 문자열은 `raw`에 보존합니다. 같은 선언을 만들더라도 어떤 클래스 이름으로 접근해야 하는지가 다르므로 원문을 잃으면 안 됩니다.

정적 유틸리티는 전체 이름이 정확히 등록되어 있는지 확인합니다. `flex`와 `items-center`처럼 이름 안에 하이픈이 있다고 반드시 값이 달린 함수형 유틸리티는 아닙니다. 등록 목록에 있는 종류가 판단 기준입니다. 문자의 겉모양만으로 `items`와 `center`를 먼저 나누면 원본이 약속한 정적 이름을 놓칠 수 있습니다.

그런데 이 분기의 끝은 `return`이 아니라 `yield`입니다. 정적 해석을 하나 내보냈다고 나머지 가능성을 모두 닫지 않습니다. 이 선택이 함수의 제너레이터 형태와 연결됩니다. 한 문자열에서 가능한 해석들을 내보내고, 뒤의 생성 단계가 등록된 함수들과 함께 실제 결과를 검토할 수 있습니다.

우리가 보통 사용하는 클래스 대부분이 결과 하나를 만든다고 해서 내부 타입까지 하나로 줄일 수는 없습니다. 플러그인이나 사용자 정의 유틸리티가 이름 공간을 확장하면 루트와 값의 경계가 겹칠 수 있습니다. 원본은 그 가능성을 자료의 형태에 포함합니다. 흔한 입력만 보고 일반 계약을 좁히지 않는 예입니다.

## 슬래시는 값을 바꾸기도 하고 분수를 만들기도 합니다

다음으로 원본은 기본 유틸리티와 **수정자(modifier)**를 슬래시로 나눕니다. 여기에서도 대괄호 안의 슬래시는 바깥 구분자가 아니어야 합니다.

```ts
// =======================
// 예제 4.7: 수정자 조각과 해석 실패를 확인 (packages/tailwindcss/src/candidate.ts 384~400행)
// =======================
  let [baseWithoutModifier, modifierSegment = null, additionalModifier] = segment(base, '/')

  // If there's more than one modifier, the utility is invalid.
  //
  // E.g.:
  //
  // - `bg-red-500/50/50`
  if (additionalModifier) return

  let parsedModifier = modifierSegment === null ? null : parseModifier(modifierSegment)

  // Empty arbitrary values are invalid. E.g.: `[color:red]/[]` or `[color:red]/()`.
  //                                                        ^^                  ^^
  //                                           `bg-[#0088cc]/[]` or `bg-[#0088cc]/()`.
  //                                                         ^^                   ^^
  if (modifierSegment !== null && parsedModifier === null) return

```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/candidate.ts#L384-L400)

`bg-red-500/50`에서 `50`은 색의 불투명도 수정자가 될 수 있습니다. 추가 수정자가 있는 일반적인 잘못된 입력이나, 비어 있는 임의 수정자를 해석하지 못하면 후보를 내보내지 않습니다. 이름을 가능한 데까지 잘라서 정상인 것처럼 생성하면 사용자가 적은 나머지 구문을 조용히 무시하게 됩니다. 후보의 여러 부분은 최종 생성에 모두 의미 있게 쓰여야 합니다.

하지만 `w-1/2`의 슬래시는 다릅니다. `1`이라는 폭에 `2`라는 불투명도를 적용하는 것이 아니라 전체가 분수 값입니다. 구문 단계에서 슬래시를 봤다는 이유만으로 수정자의 최종 의미를 확정하면 이 경우를 잃습니다. 그래서 이름 붙은 값에는 분수 후보를 별도로 저장합니다.

```ts
// =======================
// 예제 4.8: 슬래시의 두 해석을 named value에 보존 (packages/tailwindcss/src/candidate.ts 593~607행)
// =======================
        // Some utilities support fractions as values, e.g. `w-1/2`. Since it's
        // ambiguous whether the slash signals a modifier or not, we store the
        // fraction separately in case the utility matcher is interested in it.
        let fraction =
          modifierSegment === null || candidate.modifier?.kind === 'arbitrary'
            ? null
            : `${value}/${modifierSegment}`

        if (!IS_VALID_NAMED_VALUE.test(value)) continue

        candidate.value = {
          kind: 'named',
          value,
          fraction,
        }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/candidate.ts#L593-L607)

`value`와 `fraction`이 함께 있습니다. 유틸리티 생성 함수는 자신이 분수를 지원하는지에 따라 `fraction`을 사용할 수 있고, 색 유틸리티는 수정자를 해석할 수 있습니다. 파서가 의미를 끝까지 정하지 않은 것이 불완전해서가 아니라, 어느 유틸리티가 처리하는지 알아야 정할 수 있는 문제이기 때문입니다.

이런 자료를 읽을 때 '왜 중복 문자열을 저장할까'라는 질문이 생길 수 있습니다. 여기에서는 중복을 줄이는 것보다 서로 다른 가능한 의미를 보존하는 편이 중요합니다. 뒤 단계가 원문을 다시 조립하고 슬래시를 재해석하지 않아도 됩니다. 작은 문자열 하나를 더 보관하는 비용으로 책임의 경계를 분명하게 만듭니다.

## 임의 속성은 등록된 루트가 없어도 됩니다

`[color:red]`는 `color`라는 유틸리티 루트의 값이 아닙니다. 사용자가 속성과 값을 직접 적은 **임의 속성(arbitrary property)**입니다. 원본은 기본 부분이 대괄호로 시작하면 별도의 경로로 읽습니다.

대괄호가 닫혔는지 확인하고, 속성 부분의 첫 문자가 소문자나 하이픈인지 확인한 다음, 콜론 위치를 찾습니다. 속성과 값이 모두 있어야 하므로 콜론이 처음이나 끝에 있는 경우를 거절합니다. 그 다음 값은 임의 값 디코더를 거칩니다. 같은 대괄호 표기를 쓰더라도 등록된 루트가 필요한 함수형 임의 값과 계약이 다릅니다.

```ts
// =======================
// 예제 4.9: 임의 속성의 경계와 값 검증 (packages/tailwindcss/src/candidate.ts 425~445행)
// =======================
    let idx = baseWithoutModifier.indexOf(':')
    if (idx === -1 || idx === 0 || idx === baseWithoutModifier.length - 1) return

    let property = baseWithoutModifier.slice(0, idx)
    let value = decodeArbitraryValue(baseWithoutModifier.slice(idx + 1))

    // Values can't contain `;` or `}` characters at the top-level.
    if (!isValidArbitrary(value)) return

    yield {
      kind: 'arbitrary',
      property,
      value,
      modifier: parsedModifier,
      variants: parsedCandidateVariants,
      important,
      raw: input,
    }

    return
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/candidate.ts#L425-L445)

`isValidArbitrary`는 값이 최상위 세미콜론이나 닫는 중괄호를 통해 다른 선언이나 규칙으로 빠져나가는 형태인지 확인하는 데 사용됩니다. `[color:red;display:none]`처럼 하나의 속성 값 자리에 여러 선언을 넣으려는 후보는 이 경로에서 받아들이지 않습니다. 임의라는 말이 CSS 트리의 경계를 마음대로 바꾸어도 된다는 뜻은 아닙니다.

다만 이 검사를 CSS 전체의 의미 검증기나 범용 보안 필터로 설명할 수는 없습니다. 원본이 확인하는 구문 경계와 브라우저가 최종적으로 허용하는 속성 값은 다른 문제입니다. 특정 값이 문법상 후보에 들어갈 수 있다는 사실만으로 모든 속성에서 원하는 효과를 낸다고 보장되지는 않습니다. 이 단계의 보장은 결과 노드의 모양과 연결해서 읽어야 합니다.

임의 속성도 변형과 중요 표시, 수정자를 함께 가질 수 있습니다. 그래서 공통 필드는 정적·함수형 후보와 닮았지만, 루트 대신 `property`와 `value`가 직접 들어 있습니다. 뒤의 컴파일러는 이 종류를 보고 유틸리티 등록 함수를 찾는 대신 선언을 바로 만들 수 있습니다. 판별자가 서로 다른 생성 경로를 드러냅니다.

## 하이픈의 첫 번째 위치가 정답은 아닙니다

함수형 후보에서는 어디까지가 루트인지 찾아야 합니다. `bg-red-500`을 첫 하이픈에서 자르면 흔한 경우에는 맞지만, `border-l-red-500`처럼 루트 자체에 하이픈이 들어갈 수 있습니다. 원본은 등록 목록에 물어보며 여러 경계를 시도합니다.

```ts
// =======================
// 예제 4.10: 등록된 루트를 뒤쪽 하이픈부터 찾기 (packages/tailwindcss/src/candidate.ts 862~880행)
// =======================
function* findRoots(input: string, exists: (input: string) => boolean): Iterable<Root> {
  // If there is an exact match, then that's the root.
  if (exists(input)) {
    yield [input, null]
  }

  // Otherwise test every permutation of the input by iteratively removing
  // everything after the last dash.
  let idx = input.lastIndexOf('-')

  // Determine the root and value by testing permutations of the incoming input.
  //
  // In case of a candidate like `bg-red-500`, this looks like:
  //
  // `bg-red-500` -> No match
  // `bg-red`     -> No match
  // `bg`         -> Match
  while (idx > 0) {
    let maybeRoot = input.slice(0, idx)
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/candidate.ts#L862-L880)

우선 전체 이름이 루트로 등록되어 있으면 값이 없는 해석을 내보냅니다. 이어서 가장 뒤의 하이픈부터 잘라 앞부분이 등록된 루트인지 확인합니다. 긴 이름을 먼저 확인하지만 첫 성공에서 전체 탐색을 끝내지는 않습니다. 뒤에서 더 짧은 등록 루트와 나머지 값의 조합도 나올 수 있습니다.

```ts
// =======================
// 예제 4.11: 값이 비어 있는 경계를 거르고 다른 루트도 확인 (packages/tailwindcss/src/candidate.ts 881~905행)
// =======================

    if (exists(maybeRoot)) {
      let root: Root = [maybeRoot, input.slice(idx + 1)]

      // If the leftover value is an empty string, it means that the value is an
      // invalid named value, e.g.: `bg-`. This makes the candidate invalid and we
      // can skip any further parsing.
      if (root[1] === '') break

      // Edge case: `@-…` is not valid as a variant or a utility so we want to
      // skip if an `@` is followed by a `-`. Otherwise `@-2xl:flex` and
      // `@-2xl:flex` would be considered the same.
      if (root[0] === '@' && exists('@') && input[idx] === '-') break

      yield root
    }

    idx = input.lastIndexOf('-', idx - 1)
  }

  // Try '@' variant after permutations. This allows things like `@max` of `@max-foo-bar`
  // to match before looking for `@`.
  if (input[0] === '@' && exists('@')) {
    yield ['@', input.slice(1)]
  }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/candidate.ts#L881-L905)

남은 값이 빈 문자열이면 정상적인 이름 붙은 값이 아니므로 멈춥니다. 컨테이너 계열의 `@`에 관한 예외도 이 경계 안에 있습니다. 이런 예외를 단순히 하이픈 문자열 분리로 해결하려고 하면 루트 등록 정책과 특수 이름을 각 유틸리티 함수에 다시 나누어 넣어야 합니다. 원본은 가능한 루트의 탐색을 파서에 모읍니다.

중요한 점은 루트가 실제로 등록되어 있어야 한다는 것입니다. `totally-new-[10px]`처럼 괄호 형식을 맞춰도 해당 기능을 처리할 함수가 없으면 유효한 함수형 후보가 아닙니다. 임의 값은 기존 유틸리티에 직접 값을 주는 구문이지 임의의 유틸리티 이름을 발명하는 구문은 아닙니다. 임의 속성과 구별해야 하는 이유입니다.

반대로 음수 유틸리티는 문자열 앞의 마이너스를 모든 곳에서 공통으로 떼는 방식이 아닙니다. 원본의 유틸리티 등록 단계는 지원하는 경우 `-m` 같은 별도 함수형 루트를 등록합니다. 후보 파서는 그 등록 여부를 조회합니다. 그래서 여백의 모든 종류에 무조건 음수 문법을 허락하지 않고, 기능이 지원하는 이름 공간 안에서 판단할 수 있습니다.

## 임의 값의 타입 힌트는 유틸리티에게 주는 정보입니다

`bg-[color:var(--brand)]`에서 `color`는 CSS 값의 일부로 그대로 출력할 문자열이 아닙니다. **타입 힌트(type hint)**로 분리되어 생성 함수가 값의 성격을 판단하는 데 사용할 수 있습니다. 같은 루트가 여러 종류의 값을 처리할 때 문자열의 겉모양만으로 판단하기 어려운 경우가 있기 때문입니다.

원본은 디코딩한 임의 값의 앞부분을 읽으며 소문자와 하이픈을 지나가고, 콜론이 나타나면 그 앞을 타입 힌트로 잡습니다. 다른 종류의 문자를 먼저 만나면 타입 힌트가 없는 것으로 읽습니다. 값 안의 모든 콜론을 무조건 힌트 경계로 보지 않는 이유입니다. 이미 값의 함수나 숫자 표현에 들어갔다면 그 콜론은 다른 의미일 수 있습니다.

타입 힌트를 떼어낸 결과가 비거나, 공백뿐인 임의 값이라면 후보를 내보내지 않습니다. `p-[]`를 선언의 빈 값으로 만들어 버리지 않는 것입니다. 타입 힌트는 값을 보완하는 정보이지 빈 값 대신 쓰는 정보가 아닙니다. 파서가 필드를 나누는 것에서 끝나지 않고 그 조합이 최소한의 구조를 만족하는지 확인합니다.

괄호로 CSS 변수를 줄여 적는 `bg-(--brand)`도 별도 경로로 처리합니다. 안의 값이 `--`로 시작하는지 확인한 다음 `var(...)`를 담은 임의 값 형태로 바꿉니다. 이 정규화 뒤의 유틸리티 함수는 괄호 축약 문법을 다시 알 필요가 없습니다. 접두사를 입구에서 제거했던 것과 같은 방식으로 표기 차이를 이른 단계에서 정리합니다.

## 밑줄은 언제 공백이고 언제 이름일까요

임의 값에서 밑줄을 공백으로 쓰는 규칙도 단순한 전체 치환으로 끝나지 않습니다. `decode-arbitrary-value.ts`는 함수가 없는 값이면 빠르게 변환하고, 함수가 있으면 값 AST를 만들어 재귀적으로 처리합니다. `url()`과 `var()`에는 이름을 보존해야 하는 예외가 있기 때문입니다.

```ts
// =======================
// 예제 4.12: 함수가 없는 값의 빠른 경로와 함수 값 파싱 (packages/tailwindcss/src/utils/decode-arbitrary-value.ts 4~17행)
// =======================
export function decodeArbitraryValue(input: string): string {
  // There are definitely no functions in the input, so bail early
  if (input.indexOf('(') === -1) {
    return convertUnderscoresToWhitespace(input)
  }

  let ast = ValueParser.parse(input)
  recursivelyDecodeArbitraryValues(ast)
  input = ValueParser.toCss(ast)

  input = addWhitespaceAroundMathOperators(input)

  return input
}
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utils/decode-arbitrary-value.ts#L4-L17)

`hello_world`의 밑줄과 파일 경로 `my_image.png`의 밑줄은 같은 방식으로 다루면 안 됩니다. URL 안의 밑줄을 공백으로 바꾸면 다른 자원을 가리키게 됩니다. CSS 변수 이름 `--my_color`에서도 밑줄은 식별자의 일부일 수 있습니다. 값의 위치를 알아야 표기 변환이 원래 의미를 보존합니다.

```ts
// =======================
// 예제 4.13: URL과 변수 첫 인자의 밑줄을 보존 (packages/tailwindcss/src/utils/decode-arbitrary-value.ts 51~75행)
// =======================
      case 'function': {
        if (node.value === 'url' || node.value.endsWith('_url')) {
          // Don't decode underscores in url() but do decode the function name
          node.value = convertUnderscoresToWhitespace(node.value)
          break
        }

        if (
          node.value === 'var' ||
          node.value.endsWith('_var') ||
          node.value === 'theme' ||
          node.value.endsWith('_theme')
        ) {
          node.value = convertUnderscoresToWhitespace(node.value)
          for (let i = 0; i < node.nodes.length; i++) {
            // Don't decode underscores to spaces in the first argument of var()
            if (i == 0 && node.nodes[i].kind === 'word') {
              node.nodes[i].value = convertUnderscoresToWhitespace(node.nodes[i].value, true)
              continue
            }
            recursivelyDecodeArbitraryValues([node.nodes[i]])
          }
          break
        }

```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utils/decode-arbitrary-value.ts#L51-L75)

`url` 함수에서는 내부를 변환하지 않고, `var`나 `theme` 계열에서는 첫 단어 인자를 특별히 처리합니다. 그 밖의 인자에는 다시 재귀 변환을 적용합니다. 함수 전체를 무조건 건너뛰는 것도 아니고 모든 밑줄을 공백으로 바꾸는 것도 아닙니다. 같은 함수 안에서도 인자의 역할에 따라 정책이 다릅니다.

이스케이프된 밑줄은 밑줄 자체로 남습니다. 따라서 작성자는 공백 표기와 실제 밑줄을 구분할 수 있습니다. 이 과정은 후보 표기를 CSS 값의 표기로 옮기는 단계입니다. 원래 클래스 선택자를 만들 때는 디코딩한 값이 아니라 `raw`를 사용해야 하므로, 원문 보존과 값 해석이 함께 필요하다는 점이 다시 보입니다.

## 후보 객체가 생겼다고 CSS가 생긴 것은 아닙니다

이제 파싱 결과에는 종류, 루트 또는 속성, 값, 수정자, 변형, 중요 표시, 원문이 들어갑니다. 하지만 `bg-missing`이 함수형 후보로 분해되었다고 색상 선언까지 만들어진 것은 아닙니다. 테마에 실제 색이 있는지는 유틸리티 생성 함수가 조회합니다. 문법적으로 가능한 구조와 의미적으로 생성할 수 있는 규칙은 구별됩니다.

`04-parsing-candidates/reading-candidates.test.ts`는 실제 패키지에 괄호 안 콜론이 있는 후보, 임의 속성, 변수 축약, 중요 표시, 잘못된 값 경계를 넣습니다. 정상 후보가 원하는 선언을 만들고 잘못된 후보는 규칙을 만들지 않는지 확인합니다. 파서 내부의 사소한 지역 변수 이름보다 바깥으로 드러나는 문법 계약을 검증하는 테스트입니다.

분수와 수정자의 구별도 실제 결과로 확인합니다. `w-1/2`는 폭 계산으로, `bg-brand/50`은 색 혼합으로 이어져야 합니다. 두 값 모두 슬래시가 있다는 이유로 같은 의미를 강제하면 이 검증에서 드러납니다. 또한 URL과 변수 이름의 밑줄이 유지되는지를 확인해 단순 치환으로 바꾸었을 때 생기는 회귀를 잡습니다.

미니 컴파일러의 `segment` 테스트는 괄호 깊이에 따라 콜론을 건너뛰는 경로를 짧게 손으로 따라가게 합니다. 먼저 각 문자에서 깊이가 어떻게 바뀌는지 적고, 최상위 콜론에서만 조각이 만들어지는지 봅니다. 그 작은 추적 뒤 원본의 후보 제너레이터로 돌아오면, 분리된 조각에 등록 정보와 의미를 조금씩 더하는 흐름을 읽기 쉬워집니다.

## 정리하면

- `segment`는 괄호와 문자열 문맥을 기억해 최상위 구분자만 나눕니다.
- 접두사는 입구에서 확인해 제거하고, 변형은 AST를 감쌀 적용 순서로 저장합니다.
- 정적 이름과 함수형 루트는 등록 목록을 기준으로 판단하며, 하나의 문자열에서 여러 해석이 나올 수 있습니다.
- 슬래시의 분수 가능성, 임의 값의 타입 힌트처럼 뒤 단계가 판단할 정보는 후보에 보존합니다.
- 임의 값 디코딩은 URL과 변수 이름을 구별하며, 파싱 성공과 CSS 생성 성공은 같지 않습니다.

제가 이 파일에서 중요하게 보는 것은 모호함을 너무 빨리 없애지 않는 태도입니다. 콜론이나 슬래시 하나를 봤다고 즉시 한 뜻으로 고정하면 다음 단계가 필요한 정보를 잃습니다. 먼저 문맥을 보존해서 조각을 나누고, 등록된 루트를 확인하고, 그 기능을 아는 코드에 최종 결정을 넘기는 편이 더 정확합니다.

다음 장에서는 후보 안의 이름 붙은 값이 테마에서 무엇을 찾는지 읽습니다. `brand`라는 짧은 이름이 어떤 네임스페이스에 연결되는지, 같은 토큰도 옵션에 따라 왜 값 자체가 되거나 CSS 변수 참조가 되는지 살펴보겠습니다.
