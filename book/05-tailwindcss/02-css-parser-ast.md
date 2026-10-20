# 2장. 세미콜론을 만나도 멈추지 않는 파서

CSS 파서를 읽기 전에는 `@apply`를 처리하는 일이 문자열 치환에 가까울 것이라고 예상하기 쉽습니다. 지시문 뒤의 클래스들을 찾고, 대응하는 선언을 넣으면 될 것 같습니다. 그런데 `content: "a;}:b"`라는 선언 하나를 놓고 보면 첫 단계부터 경계를 어디서 나눌지 물어야 합니다. 세미콜론에서 자르면 문자열이 끊기고, 닫는 중괄호에서 멈추면 규칙이 너무 일찍 끝납니다. 우리가 찾던 문자가 값 안에도 들어 있습니다.

Tailwind의 `css-parser.ts`는 이 문제를 해결한 뒤에야 다른 단계로 넘어갑니다. 문자마다 의미를 정하는 대신, 그 문자가 지금 어느 문맥 안에 있는지를 기억합니다. 이 장에서는 실제 파서의 상태와 AST의 모양을 읽고, 그 트리를 수정하는 순회기까지 따라가겠습니다. `@theme`와 `@apply`의 의미를 아직 몰라도 그 변환들이 기대는 토대를 이해할 수 있습니다.

## AST는 원문을 보관하는 상자가 아닙니다

먼저 **추상 구문 트리(abstract syntax tree, AST)**가 담는 자료부터 봅니다. Tailwind의 AST는 나중에 CSS를 만들고 변환하는 데 필요한 노드들로 이루어져 있습니다. 원문의 공백과 줄바꿈을 모두 보관하는 문서 편집용 구조와는 목적이 다릅니다.

```ts
// =======================
// 예제 2.1: 선택자 규칙과 at-rule의 공통 구조 (packages/tailwindcss/src/ast.ts 16~33행)
// =======================
export type StyleRule = {
  kind: 'rule'
  selector: string
  nodes: AstNode[]

  src?: SourceLocation
  dst?: SourceLocation
}

export type AtRule = {
  kind: 'at-rule'
  name: string
  params: string
  nodes: AstNode[]

  src?: SourceLocation
  dst?: SourceLocation
}
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/ast.ts#L16-L33)

두 노드 모두 자식 배열인 `nodes`를 가집니다. 스타일 규칙은 `selector`를, at-rule은 `name`과 `params`를 갖습니다. `@media`의 조건 문자열과 `.button:hover`라는 선택자를 하나의 `text` 필드에 몰아넣지 않습니다. 이후 변환은 `kind`를 보고 어떤 필드를 읽을 수 있는지 알 수 있습니다.

선택자의 모든 세부 문법이 여기에서 다시 타입으로 나뉘지는 않습니다. AST의 이 층은 CSS 규칙의 큰 구조를 나타내고, 선택자 내부를 바꾸는 작업이 필요하면 선택자 파서를 따로 사용합니다. 한 트리에 모든 언어의 세부 구조를 처음부터 넣지 않아도 됩니다. 어떤 변환이 어느 깊이까지 이해해야 하는지에 따라 표현의 경계를 정할 수 있습니다.

선언은 또 다른 모양입니다.

```ts
// =======================
// 예제 2.2: 값과 중요 표시를 나누어 보관하는 선언 (packages/tailwindcss/src/ast.ts 35~43행)
// =======================
export type Declaration = {
  kind: 'declaration'
  property: string
  value: string | undefined
  important: boolean

  src?: SourceLocation
  dst?: SourceLocation
}
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/ast.ts#L35-L43)

`important`가 값 문자열과 떨어져 있습니다. 나중에 `flex!`를 만들 때 모든 값을 다시 파싱하거나 끝에 문자열을 붙이지 않고 이 필드를 바꿀 수 있습니다. 이미 중요 표시가 있는 선언에 다시 `!important`를 덧붙이는 문제도 구조적으로 줄어듭니다. 자주 수정하는 정보를 별도 필드로 꺼내는 것이 중간 표현의 역할입니다.

`value`는 `undefined`일 수도 있습니다. 이것을 CSS의 빈 값과 혼동하면 안 됩니다. 뒤에서 읽을 정렬 코드는 값이 `undefined`인 선언을 세지 않지만 빈 문자열은 유효한 선언으로 셉니다. 타입에 두 상태가 따로 있다는 것은 이후 단계가 그 차이를 사용할 수 있다는 뜻입니다. 단순한 출력 예시만 보고 두 값을 같은 것으로 정리해 버리면 컴파일러의 내부 계약을 잃습니다.

`src`와 `dst`는 각각 원본과 출력의 위치를 연결할 수 있게 합니다. 파싱할 때는 원본 범위를 알고, 출력할 때는 새로 생긴 텍스트의 범위를 압니다. 노드가 복제되거나 다른 위치로 옮겨져도 의미와 위치를 함께 전달할 수 있도록 노드 자체에 두 정보를 둘 자리가 있습니다. 위치를 별도 문자열 인덱스 목록으로만 관리했다면 트리 변환과 동기화하기 훨씬 어려웠을 것입니다.

## CSS에 없는 노드도 필요한 이유

AST에 있는 모든 종류가 CSS 문법의 한 항목인 것은 아닙니다. 원본에는 `context`와 `at-root`라는 내부 노드가 있습니다.

```ts
// =======================
// 예제 2.3: 변환 중의 문맥과 출력 위치를 나타내는 노드 (packages/tailwindcss/src/ast.ts 53~71행)
// =======================
export type Context = {
  kind: 'context'
  context: Record<string, string | boolean>
  nodes: AstNode[]

  src?: undefined
  dst?: undefined
}

export type AtRoot = {
  kind: 'at-root'
  nodes: AstNode[]

  src?: undefined
  dst?: undefined
}

export type Rule = StyleRule | AtRule
export type AstNode = StyleRule | AtRule | Declaration | Comment | Context | AtRoot
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/ast.ts#L53-L71)

`context`는 자식에게 전달할 정보를 담습니다. import된 파일의 기준 경로나 참조 모드처럼 하위 노드를 해석하는 데 필요한 정보입니다. 이 정보는 최종 CSS 선택자나 속성이 아니므로 문자열로 그대로 출력하면 안 됩니다. 그럼에도 변환 도중에는 부모와 자식의 관계를 따라 전달되어야 하니 트리 안에 들어 있습니다.

`at-root`는 현재 위치에서 만들어졌지만 최종적으로 바깥으로 옮겨야 하는 노드를 표현합니다. 유틸리티를 생성하는 함수가 `@property`나 키프레임 같은 부가 규칙을 만들 때, 그 함수가 전체 스타일시트의 출력 위치까지 직접 수정할 필요를 줄여 줍니다. 먼저 필요한 노드를 만들고, 정리 단계가 알맞은 위치로 옮기는 방식입니다.

이런 노드가 있다고 해서 AST가 복잡하기만 한 것은 아닙니다. 오히려 각 생성 함수가 전역 출력 배열을 찾아다니며 삽입하는 일을 피할 수 있습니다. 생성은 필요한 규칙을 표현하고, 정리는 그 규칙을 배치합니다. 임시 노드가 하나 늘어나는 대신 여러 변환 함수에 흩어질 위치 조작이 줄어듭니다.

두 타입의 `src`와 `dst`가 `undefined`라는 점도 이 역할과 맞습니다. 이 노드 자체에 해당하는 CSS 문법이 없으므로 직접 대응하는 원본 구간을 꾸며낼 필요가 없습니다. 실제 선언과 규칙의 위치는 자식들이 갖습니다. 자료를 더 많이 저장하는 것이 항상 더 정확한 것은 아니며, 존재하지 않는 위치를 타입에서 제외하는 것도 정확성을 지키는 방법입니다.

저는 AST를 '파싱한 결과'라는 한 시점의 산물보다 컴파일 과정의 결정을 담는 중간 표현으로 봅니다. 컴파일 과정에서는 새로운 노드가 생기고, 문맥이 붙고, 출력할 필요가 없는 정보가 사라집니다. 처음 파싱한 트리와 출력 직전의 트리가 같은 노드 종류를 모두 포함해야 할 이유는 없습니다. 그 사이의 결정을 표현할 수 있어야 중간 표현이라고 할 수 있습니다.

## 첫 줄부터 위치 정보의 제약이 있습니다

이제 `css-parser.ts`의 `parse`로 들어가겠습니다. 함수의 시작에는 예상보다 먼저 위치 정보에 관한 주석이 나옵니다.

```ts
// =======================
// 예제 2.4: 입력 길이를 지키는 정규화와 파서 상태 (packages/tailwindcss/src/css-parser.ts 63~86행)
// =======================

export function parse(input: string, opts?: ParseOptions) {
  let source: Source | null = opts?.from ? { file: opts.from, code: input } : null

  // Note: it is important that any transformations of the input string
  // *before* processing do NOT change the length of the string. This
  // would invalidate the mechanism used to track source locations.
  if (input[0] === '\uFEFF') input = ' ' + input.slice(1)

  let ast: AstNode[] = []
  let licenseComments: Comment[] = []

  let stack: (Rule | null)[] = []

  let parent = null as Rule | null
  let node = null as AstNode | null

  let buffer = ''
  let closingBracketStack = ''

  // The start of the first non-whitespace character in the buffer
  let bufferStart = 0

  let peekChar
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/css-parser.ts#L63-L86)

입력 맨 앞에 BOM이 있으면 삭제하지 않고 공백으로 바꿉니다. 눈으로는 제거와 비슷해 보여도 문자열 길이를 유지한다는 차이가 있습니다. 이 뒤에서 기록하는 위치는 원래 입력의 인덱스와 맞아야 합니다. 한 글자를 지우면 이후 모든 위치가 한 칸씩 어긋납니다. 의미를 바꾸지 않는 전처리라도 위치 추적이 있으면 지켜야 할 계약이 생깁니다.

그 아래에는 두 종류의 스택이 있습니다. `stack`은 부모 규칙을 기억하고, `closingBracketStack`은 지금 기다리는 닫는 괄호를 기억합니다. 중첩 규칙의 부모로 돌아가는 일과 값 안의 괄호 균형을 맞추는 일은 다른 문제이므로 같은 스택에 섞지 않습니다. 중첩이라는 말 하나로 둘을 묶기보다 스택의 원소가 무엇인지 확인하면 역할이 분명해집니다.

`buffer`는 아직 노드로 확정하지 않은 텍스트입니다. 같은 텍스트라도 뒤에 `{`가 나오면 선택자나 at-rule의 머리가 될 수 있고, 선언을 끝내는 문자가 나오면 속성과 값으로 읽힐 수 있습니다. 앞부분만 보고 너무 일찍 종류를 정하지 않고 경계 문자가 나타날 때까지 보관합니다. 파서의 상태는 이미 읽은 것과 아직 결정하지 않은 것의 경계를 나타냅니다.

`bufferStart`는 버퍼에서 첫 의미 있는 문자의 원본 위치를 기억합니다. 버퍼의 문자열 길이만으로 원본 위치를 복원할 수 없는 이유는 파서가 중간 공백을 줄이기도 하기 때문입니다. 출력에 필요한 텍스트를 다듬는 일과 오류를 원본에 연결하는 일을 동시에 하려면, 가공된 버퍼와 원본 인덱스를 따로 추적해야 합니다.

## 이스케이프를 먼저 소비해야 합니다

문자 처리는 원래 입력을 왼쪽에서 오른쪽으로 순회합니다. 원본은 역슬래시를 만나면 다음 문자까지 함께 소비합니다. `.hover\:flex`에서 콜론이 선택자의 일부로 남아야 하는 경우를 생각하면 왜 필요한지 알 수 있습니다. 역슬래시를 버린 뒤 다음 반복에서 콜론을 새 구분자로 판단하면 이미 의미가 달라집니다.

문자열의 시작도 별도 분기에서 처리합니다.

```ts
// =======================
// 예제 2.5: 문자열 내부는 종료 따옴표까지 한 번에 소비 (packages/tailwindcss/src/css-parser.ts 164~171행)
// =======================
    // Start of a string.
    else if (currentChar === SINGLE_QUOTE || currentChar === DOUBLE_QUOTE) {
      let end = parseString(input, i, currentChar, source)

      // Adjust `buffer` to include the string.
      buffer += input.slice(i, end + 1)
      i = end
    }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/css-parser.ts#L164-L171)

`parseString`이 찾은 끝까지 원래 문자열을 잘라 버퍼에 넣고, 바깥 반복문의 위치를 그 끝으로 옮깁니다. 이 사이에 세미콜론이나 중괄호가 있어도 바깥 구조 분기가 다시 검사하지 않습니다. '문자열 안에서는 구분자를 무시한다'는 규칙이 단순한 설명이 아니라 실제 커서 이동으로 구현되어 있습니다.

이 방식에서 중요한 것은 검사의 순서입니다. 먼저 세미콜론을 찾아 선언을 끝낸 다음 문자열 여부를 확인해서는 늦습니다. 잘못 잘라 낸 내용을 뒤에서 합치는 복구 코드가 필요해집니다. 원본은 더 강한 문맥인 문자열과 이스케이프를 앞에서 소비해, 바깥 규칙이 그 문자들을 보지 않도록 만듭니다. 조건문 순서 자체가 문법의 우선순위를 표현합니다.

주석도 비슷하게 처리하지만 결과는 다릅니다. 일반 주석은 노드로 남기지 않고, `/*! ... */` 형태의 주석은 `licenseComments`에 모읍니다. 값 안에 주석이 끼어 있을 때 그 내용을 CSS 값으로 포함하지 않으면서, 라이선스 표시는 별도로 보존하려는 구분입니다. 입력 텍스트의 모든 부분이 최종 트리에서 같은 대우를 받지는 않습니다.

그렇다면 파싱한 뒤 다시 출력하면 원래 CSS가 글자 단위로 같아야 할까요? 이 코드가 약속하는 것은 그런 편집기식 왕복이 아닙니다. 연속 공백은 줄어들 수 있고, 라이선스 주석은 위로 모일 수 있으며, 출력기는 일정한 들여쓰기를 사용합니다. 검증에서도 원문의 바이트가 같은지와 의미 있는 선언이 보존되는지를 구별해야 합니다. 무엇을 보존하도록 만든 파서인지를 먼저 읽어야 올바른 테스트를 쓸 수 있습니다.

## 사용자 정의 속성은 왜 별도 길로 갈까요

파서에서 가장 길게 눈에 들어오는 분기 중 하나가 사용자 정의 속성입니다. `--`로 시작하는 이름을 만나면 별도의 내부 순회로 들어갑니다. 일반 선언 처리에 예외 몇 줄을 덧붙이는 대신, 값의 끝을 찾는 과정을 따로 갖고 있습니다.

```ts
// =======================
// 예제 2.6: 사용자 정의 속성의 끝을 따로 찾기 (packages/tailwindcss/src/css-parser.ts 198~222행)
// =======================
    // Start of a custom property.
    //
    // Custom properties are very permissive and can contain almost any
    // character, even `;` and `}`. Therefore we have to make sure that we are
    // at the correct "end" of the custom property by making sure everything is
    // balanced.
    else if (currentChar === DASH && input.charCodeAt(i + 1) === DASH && buffer.length === 0) {
      let closingBracketStack = ''

      let start = i
      let colonIdx = -1

      for (let j = i + 2; j < input.length; j++) {
        peekChar = input.charCodeAt(j)

        // Current character is a `\` therefore the next character is escaped.
        if (peekChar === BACKSLASH) {
          j += 1
        }

        // Start of a string.
        else if (peekChar === SINGLE_QUOTE || peekChar === DOUBLE_QUOTE) {
          j = parseString(input, j, peekChar, source)
        }

```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/css-parser.ts#L198-L222)

주석은 이유를 직접 설명합니다. 사용자 정의 속성의 값은 매우 넓은 형태를 허용하며 세미콜론과 닫는 중괄호도 균형 잡힌 구간 안에 들어갈 수 있습니다. 따라서 바깥 규칙이 쓰는 종료 문자와 값 내부 문자를 구별해야 합니다. `--payload: { a: b; c: d };` 같은 값을 하나의 선언으로 보관해야 한다고 생각하면 별도 경로가 자연스럽습니다.

여기에서도 문자열과 이스케이프를 먼저 처리합니다. 괄호 종류만 세는 것으로는 문자열 안의 `}`가 균형을 깨는 것처럼 보일 수 있습니다. 값 내부의 문맥을 먼저 소비하고 그 밖에서만 괄호를 스택에 반영합니다. 동일한 원리가 다른 구문 안에서 다시 쓰이지만, 이 분기는 사용자 정의 속성의 종료 조건을 따로 갖습니다.

콜론을 처음 만났을 때 속성과 값의 경계 위치를 기록합니다. 그 뒤의 콜론들은 값의 일부일 수 있습니다. 이미 확인한 경계를 계속 갱신하지 않기 위해 `colonIdx === -1` 조건을 둡니다. 파서에서 '처음'이라는 정보가 중요한 경우에는 이렇게 상태로 남겨야 합니다. 문자열 전체의 마지막 콜론으로 나누면 값 안의 구조가 속성 이름 쪽으로 넘어가 버립니다.

```ts
// =======================
// 예제 2.7: 최상위 세미콜론과 값 안의 괄호 구분 (packages/tailwindcss/src/css-parser.ts 240~259행)
// =======================
        // End of the "property" of the property-value pair.
        else if (colonIdx === -1 && peekChar === COLON) {
          colonIdx = buffer.length + j - start
        }

        // End of the custom property.
        else if (peekChar === SEMICOLON && closingBracketStack.length === 0) {
          buffer += input.slice(start, j)
          i = j
          break
        }

        // Start of a block.
        else if (peekChar === OPEN_PAREN) {
          closingBracketStack += ')'
        } else if (peekChar === OPEN_BRACKET) {
          closingBracketStack += ']'
        } else if (peekChar === OPEN_CURLY) {
          closingBracketStack += '}'
        }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/css-parser.ts#L240-L259)

세미콜론은 스택이 비었을 때만 값을 끝냅니다. `(`, `[`, `{`를 만나면 해당 닫는 문자를 스택에 쌓습니다. 깊이 숫자만 늘리는 것과 달리 어떤 문자를 기다리는지도 기억합니다. 따라서 '몇 겹 안쪽인가'뿐 아니라 '지금 닫아야 하는 것은 무엇인가'까지 나타낼 수 있습니다.

종료 문자가 아닌 닫는 괄호는 스택의 마지막과 맞을 때 한 단계 빠집니다. 여기서 이 분기를 일반적인 CSS 유효성 검사 전체로 확대해서 설명해서는 안 됩니다. 원본이 하고 있는 일은 사용자 정의 속성의 경계를 잃지 않으면서 내용을 보관하는 것입니다. 모든 CSS 값의 의미를 판정하는 것은 이 작은 스택의 책임이 아닙니다.

값의 경계를 잘못 읽으면 그 선언 하나만 틀리는 것이 아닙니다. 내부의 `}`를 바깥 규칙의 끝으로 착각하면 뒤에 오는 선언이 최상위로 밀려나고, 다음 규칙도 잘못된 부모에 붙을 수 있습니다. 그래서 경계 처리는 사소한 파서 세부 사항이 아니라 이후 변환 전체가 기대는 전제입니다. 한 줄의 입력 오류가 긴 문서 뒤쪽까지 번지는 것을 막습니다.

## 마지막 선언에는 세미콜론이 없을 수 있습니다

사용자 정의 속성에서도 마지막 세미콜론은 생략할 수 있습니다. 원본은 스택이 비어 있는 상태에서 바깥 닫는 중괄호를 만나면, 그 직전까지를 값으로 잡습니다.

```ts
// =======================
// 예제 2.8: 세미콜론 없이 끝나는 값과 닫는 괄호의 처리 (packages/tailwindcss/src/css-parser.ts 261~294행)
// =======================
        // End of the custom property if didn't use a `;` to end the custom
        // property.
        //
        // E.g.:
        //
        // ```css
        // .foo {
        //   --custom: value
        //                  ^
        // }
        // ```
        else if (
          (peekChar === CLOSE_CURLY || input.length - 1 === j) &&
          closingBracketStack.length === 0
        ) {
          i = j - 1
          buffer += input.slice(start, j)
          break
        }

        // End of a block.
        else if (
          peekChar === CLOSE_PAREN ||
          peekChar === CLOSE_BRACKET ||
          peekChar === CLOSE_CURLY
        ) {
          if (
            closingBracketStack.length > 0 &&
            input[j] === closingBracketStack[closingBracketStack.length - 1]
          ) {
            closingBracketStack = closingBracketStack.slice(0, -1)
          }
        }
      }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/css-parser.ts#L261-L294)

`i = j - 1`이라는 대입이 눈에 띕니다. 내부 순회는 값의 종료를 알아냈지만 바깥 규칙의 닫는 중괄호까지 자기 것으로 소비하면 안 됩니다. 다음 바깥 반복에서 그 문자를 다시 처리할 수 있도록 위치를 되돌립니다. 한 문자를 발견한 단계와 그 문자를 최종적으로 소유하는 단계가 다를 수 있다는 뜻입니다.

이런 코드를 읽을 때는 인덱스의 마지막 값만 보지 말고, 바로 다음 반복에서 어떤 문자가 처리되는지 손으로 써 보는 편이 좋습니다. 값은 닫는 중괄호 앞에서 끝나고, 바깥 파서는 그 중괄호로 부모 규칙을 마무리합니다. 이 순서가 맞아야 같은 문자를 두 번 값에 넣거나 아예 처리하지 않는 일이 없습니다.

값이 완성되면 `parseDeclaration`으로 선언을 만듭니다. 만들 수 없다면 `CssSyntaxError`를 던지고, 위치 추적을 켰다면 원본 범위를 붙입니다. 선언이 만들어진 뒤에는 현재 부모가 있으면 그 자식으로, 없으면 최상위 AST로 넣습니다. 문법을 인식하는 일과 트리에 붙이는 일을 별도의 작은 단계로 읽을 수 있습니다.

일반 선언도 블록이 닫힐 때 버퍼가 남았는지 확인합니다. 마지막 세미콜론을 입력 작성자에게 강제로 요구하지 않고, 종료 시점에 미완성 버퍼를 해석합니다. '구분자를 만났을 때만 결과를 만든다'는 단순한 구현은 입력 끝이나 블록 끝에 남은 마지막 항목을 놓치기 쉽습니다. 파서를 읽을 때 끝 처리 분기를 따로 찾는 습관이 필요한 이유입니다.

## 중첩 규칙은 부모를 바꾸는 일입니다

일반 규칙의 여는 중괄호를 만나면 원본은 머리 문자열로 노드를 만든 뒤, 현재 부모를 스택에 넣고 새 노드를 부모로 삼습니다. 이 흐름은 CSS 중첩과 그대로 대응합니다.

```ts
// =======================
// 예제 2.9: 규칙을 열 때 부모를 보관하고 새 노드로 내려가기 (packages/tailwindcss/src/css-parser.ts 379~409행)
// =======================
        parent.nodes.push(declaration)
      } else {
        ast.push(declaration)
      }

      buffer = ''
    }

    // Start of a block.
    else if (
      currentChar === OPEN_CURLY &&
      closingBracketStack[closingBracketStack.length - 1] !== ')'
    ) {
      closingBracketStack += '}'

      // At this point `buffer` should resemble a selector or an at-rule.
      node = rule(buffer.trim())

      // Track the source location for source maps
      if (source) {
        node.src = [source, bufferStart, i]
        node.dst = [source, bufferStart, i]
      }

      // Attach the rule to the parent in case it's nested.
      if (parent) {
        parent.nodes.push(node)
      }

      // Push the parent node to the stack, so that we can go back once the
      // nested nodes are done.
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/css-parser.ts#L379-L409)

버퍼의 내용이 선택자인지 at-rule인지는 `rule(buffer.trim())`이 구분합니다. `rule`은 첫 문자가 `@`이면 at-rule 파싱으로 넘기고, 아니면 스타일 규칙을 만듭니다. 중괄호를 여는 쪽은 두 종류 모두 자식을 갖는 규칙이라는 공통 계약만 이용합니다. 부모 스택 처리에 두 노드의 구체적인 문법을 중복해서 넣을 필요가 없습니다.

현재 부모가 있으면 먼저 그 부모의 자식으로 새 노드를 붙입니다. 그리고 부모를 스택에 저장한 뒤 새 노드로 내려갑니다. 닫는 중괄호를 만나면 저장된 부모로 돌아올 수 있습니다. 재귀 함수를 직접 호출하는 대신 지역 변수와 스택으로 순회 위치를 표현한 구조입니다. 어떤 형태든 핵심은 현재 부모와 복귀할 부모를 혼동하지 않는 것입니다.

값의 괄호 스택과 부모 스택이 분리되어 있다는 점이 여기서 다시 중요해집니다. 함수 값의 `(`를 만났다고 새 CSS 규칙의 부모를 바꾸어서는 안 됩니다. 반대로 스타일 규칙을 열었는데 값의 깊이만 늘리고 부모를 그대로 두면 자식 선언이 잘못 붙습니다. 같은 중첩 구조라도 서로 다른 언어 단위이므로 상태를 나눈 것입니다.

실습의 `02-css-parser-ast/reading-css.test.ts`는 실제 `compile`에 문자열 구분자가 들어 있는 선언과 중첩 규칙을 함께 전달합니다. Tailwind 기능이 있는 경로를 지나도록 유틸리티 삽입 지점을 함께 두어, 단순히 원문을 그대로 돌려받은 것을 파서 검증으로 착각하지 않게 합니다. 결과에서는 문자열 내용과 중첩 선택자가 살아 있는지 확인합니다.

미니 컴파일러의 `CSS AST` 테스트는 같은 문자열을 한 번 파싱하고 출력한 뒤 다시 파싱하는 짧은 손 추적을 제공합니다. 이 테스트에서는 트리의 구조가 유지되는지 볼 수 있습니다. 다만 실제 Tailwind의 내부 노드를 대신하는 증거는 아니므로, 원본의 사용자 정의 속성이나 위치 추적을 설명할 때는 방금 읽은 분기와 실제 패키지 검증을 기준으로 삼습니다.

## 트리를 고칠 때는 다음 방문 위치까지 계약입니다

AST를 만들었다면 `@theme`를 변수 규칙으로 바꾸거나 `@apply`를 선언으로 펼칠 수 있습니다. 하지만 변환마다 재귀와 배열 인덱스를 새로 관리하면, 노드 교체 뒤의 순회 규칙이 조금씩 달라지기 쉽습니다. Tailwind는 `walk.ts`에 방문과 교체의 계약을 모읍니다.

```ts
// =======================
// 예제 2.10: 순회가 지원하는 계속, 건너뛰기, 교체 (packages/tailwindcss/src/walk.ts 1~20행)
// =======================
const enum WalkKind {
  Continue,
  Skip,
  Stop,
  Replace,
  ReplaceSkip,
  ReplaceStop,
}

export const WalkAction = {
  Continue: { kind: WalkKind.Continue } as const,
  Skip: { kind: WalkKind.Skip } as const,
  Stop: { kind: WalkKind.Stop } as const,
  Replace: <T>(nodes: T | T[]) =>
    ({ kind: WalkKind.Replace, nodes: Array.isArray(nodes) ? nodes : [nodes] }) as const,
  ReplaceSkip: <T>(nodes: T | T[]) =>
    ({ kind: WalkKind.ReplaceSkip, nodes: Array.isArray(nodes) ? nodes : [nodes] }) as const,
  ReplaceStop: <T>(nodes: T | T[]) =>
    ({ kind: WalkKind.ReplaceStop, nodes: Array.isArray(nodes) ? nodes : [nodes] }) as const,
} as const
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/walk.ts#L1-L20)

`Replace`, `ReplaceSkip`, `ReplaceStop`은 모두 노드를 교체하지만 다음 행동이 다릅니다. 이 구분이 없어도 간단한 순회기는 만들 수 있습니다. 그러나 교체된 노드에 다시 같은 변환을 적용해야 하는지, 완성된 결과로 보고 지나가야 하는지는 실제 변환에서 중요한 차이입니다. 함수 이름에 그 정책이 드러나면 호출자가 자기 의도를 분명히 전달할 수 있습니다.

`Replace`는 교체한 같은 위치를 다시 처리합니다. 반면 `ReplaceSkip`은 삽입한 노드 수만큼 인덱스를 옮깁니다. 빈 배열을 넣으면 현재 노드를 삭제하면서 다음 형제를 놓치지 않아야 합니다. 교체 결과가 여러 개일 때는 삽입된 모든 형제를 어디까지 방문할지도 정해야 합니다. 단순한 `splice` 한 줄 뒤에 이런 정책이 숨어 있습니다.

```ts
// =======================
// 예제 2.11: 교체 뒤 재방문 여부를 결정하는 분기 (packages/tailwindcss/src/walk.ts 137~151행)
// =======================
        case WalkKind.Replace: {
          nodes.splice(offset, 1, ...result.nodes)
          continue // Re-process at same offset
        }

        case WalkKind.ReplaceStop: {
          nodes.splice(offset, 1, ...result.nodes)
          return // Stop immediately
        }

        case WalkKind.ReplaceSkip: {
          nodes.splice(offset, 1, ...result.nodes)
          frame[1] += result.nodes.length // Advance to next sibling past replacements
          continue
        }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/walk.ts#L137-L151)

이 코드를 보면 같은 방문자가 같은 형태의 노드를 계속 반환할 때 왜 조심해야 하는지도 알 수 있습니다. `Replace`는 같은 위치를 다시 방문하므로, 변환이 진행되지 않는 교체를 반복하면 끝나지 않을 수 있습니다. 반대로 다시 처리해야 할 지시문을 `ReplaceSkip`으로 넣으면 필요한 변환을 건너뛰게 됩니다. 순회기는 일을 대신해 주지만 어떤 결과가 완성본인지는 변환 함수가 알고 있어야 합니다.

부모 문맥도 단순한 노드 참조 하나보다 풍부합니다. 방문자는 부모, 깊이, 형제 배열의 위치, 루트에서 현재 위치까지의 경로를 읽을 수 있습니다. `@apply`의 의존성을 부모 경로에 전달하거나 특정 지시문의 중첩을 금지할 때 이 정보가 필요합니다. 순회가 단순히 '모든 노드에 함수를 호출한다'는 것보다 큰 계약을 갖는 이유입니다.

## 들어갈 때와 나올 때를 나눕니다

`walk`는 진입 훅과 종료 훅을 구분합니다. 자식을 처리하기 전에 해야 하는 작업과 자식을 모두 처리한 뒤에야 알 수 있는 작업이 다르기 때문입니다. 예를 들어 문맥을 확인하고 하위 방문을 막는 결정은 진입 시점이 자연스럽고, 자식이 사라진 뒤 부모가 비었는지 확인하는 일은 종료 시점이 자연스럽습니다.

원본은 호출 스택 대신 명시적인 스택 프레임에 노드 배열, 위치, 부모를 담습니다. 현재 위치가 양수이면 진입 단계이고, 비트 반전한 음수 위치는 종료 단계를 나타냅니다. 별도의 단계 필드를 늘리지 않고 같은 위치에서 다시 돌아왔다는 정보를 저장한 셈입니다. 이 표현을 외워야 한다기보다, 반복문이 재귀 호출의 복귀 위치를 어디에 기억하는지 이해하면 됩니다.

`Skip`도 전체 순회를 끝내는 명령이 아닙니다. 현재 노드의 자식으로 내려가지 않고 종료 단계로 넘어갑니다. `Stop`은 즉시 반환합니다. 이름이 비슷한 두 동작을 혼동하면 한 지시문을 처리하려다 나머지 스타일시트를 아예 보지 못하는 버그가 생길 수 있습니다. 순회기의 결과 타입은 그래서 단순한 불리언보다 여러 동작을 명시합니다.

진입 시점의 교체와 종료 시점의 교체도 완전히 같은 흐름은 아닙니다. 이미 자식을 다 방문한 뒤 새 노드를 넣는 경우에는 그 노드를 같은 진입 경로로 다시 처리하지 않습니다. 변환을 읽을 때는 어떤 액션을 반환했는지뿐 아니라 어느 훅에서 반환했는지도 확인해야 합니다. 코드 한 줄의 뜻은 주변의 순회 상태와 함께 정해집니다.

## 출력기는 이제 구분자를 추측하지 않습니다

파서와 변환기가 구조를 만들고 나면 출력기는 훨씬 직접적으로 일할 수 있습니다. 선언이면 속성과 값, 중요 표시를 이어 붙이고, 규칙이면 선택자와 중괄호를 출력합니다. 문자열 안의 세미콜론을 다시 문법 경계로 추측할 필요가 없습니다. 이미 선언의 값이라는 위치에 들어 있기 때문입니다.

`toCss`의 at-rule 분기에는 작은 선택이 하나 있습니다.

```ts
// =======================
// 예제 2.12: 자식이 없는 at-rule을 문장으로 출력 (packages/tailwindcss/src/ast.ts 1414~1423행)
// =======================
      // Print at-rules without nodes with a `;` instead of an empty block.
      //
      // E.g.:
      //
      // ```css
      // @layer base, components, utilities;
      // ```
      if (node.nodes.length === 0) {
        let css = `${indent}${node.name} ${node.params};\n`

```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/ast.ts#L1414-L1423)

원본의 `AtRule`은 자식 배열이 비었을 때 세미콜론 형식을 출력합니다. 따라서 원문의 빈 중괄호와 본문 없는 문장을 구별해 그대로 복원하려는 자료구조가 아닙니다. 이 차이는 AST 타입을 읽을 때 예상할 수 있고, 출력 분기에서 확인할 수 있습니다. 자료구조에 기록하지 않은 차이를 출력기가 나중에 되살릴 수는 없습니다.

반면 선언 값의 문자열 내용은 값 필드에 남아 있으므로 출력할 수 있습니다. 무엇을 보존하고 무엇을 정규화하는지가 서로 다른 층에서 결정됩니다. 파서는 구조를 보존하고, 변환은 Tailwind의 의미를 적용하며, 출력은 남은 구조를 일정한 형식으로 적습니다. 세 단계를 섞으면 출력 모양을 바꾸다가 파싱 의미까지 바꾸는 일이 생기기 쉽습니다.

소스 맵을 켠 출력기는 문자열을 붙이는 동시에 위치를 셉니다. 이때 처음 입력을 읽던 위치가 아니라 지금 생성 중인 CSS의 위치를 기록합니다. `src`와 `dst`가 같은 노드에 있다는 점이 다시 연결됩니다. 내용과 위치를 함께 다루되, 원본과 결과의 좌표계를 구별하는 구조입니다.

## 정리하면

- 파서는 문자만 보지 않고 문자열, 이스케이프, 괄호, 부모 규칙의 문맥을 함께 기억합니다.
- 사용자 정의 속성은 값의 허용 범위가 넓어 별도의 균형 검사와 종료 처리를 갖습니다.
- AST는 CSS 구조뿐 아니라 변환에 필요한 문맥과 바깥 출력 요청도 표현합니다.
- 노드 교체는 무엇으로 바꾸는지와 어디를 다음에 방문하는지를 함께 정하는 계약입니다.
- 출력기는 이미 정해진 구조를 직렬화하며, 원문을 글자 그대로 복원하는 일을 약속하지 않습니다.

제가 이 파서에서 중요하게 보는 것은 복잡한 입력을 다룰 때 먼저 버릴 정보를 정하지 말아야 한다는 점입니다. 문자열 안의 구분자, 사용자 정의 속성의 괄호, 원본 위치는 한 번 잘못 잘라 내면 뒤의 단계가 복구할 수 없습니다. 필요한 경계를 먼저 보존한 뒤 의미를 해석하면, 변환 코드는 오히려 더 좁은 책임을 가질 수 있습니다.

다음 장에서는 CSS가 아니라 컴포넌트와 템플릿의 텍스트를 읽는 Rust 스캐너로 건너갑니다. 그쪽에서는 모든 문법을 정확히 파싱하지 않으면서도 클래스 후보를 놓치지 않으려 합니다. 같은 문자열 읽기라도 무엇을 확정해야 하는지가 달라집니다.
