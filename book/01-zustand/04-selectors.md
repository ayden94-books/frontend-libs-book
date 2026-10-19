# 4장. selector와 리렌더

## 이 장의 질문

화면이 사용하는 필드만 고르면 불필요한 렌더를 모두 피할 수 있을까. 필드를 고른 결과를 매번 새 객체에 담으면 어떤 일이 생길까. 이 장에서는 선택자(selector)의 입력보다 출력의 동일성에 집중한다. 숫자 하나를 선택하는 경우, 객체를 조합하는 경우, Map과 Set을 반환하는 경우를 구분하고, `useShallow`가 비교 결과를 어떻게 안정된 참조로 바꾸는지 직접 구현한다.

3장에서 만든 바인딩은 `selector(store.getState())`를 React의 스냅샷으로 반환했다. 따라서 선택자는 단순히 객체에서 필드를 꺼내는 편의 문법이 아니다. React가 관찰할 값의 경계를 정한다. 스토어 전체가 바뀌어도 선택 결과가 같으면 그 변경에 따른 렌더를 줄일 수 있다. 반대로 원본 상태가 그대로여도 선택 결과가 매번 다르면 같은 상태를 안정적으로 읽지 못한다.

## 작은 선택이 오히려 불안정해지는 경우

상태가 `{ count, label, noise }`를 갖고 있고 화면이 `count`와 `label`만 필요하다고 하자. 선택자에서 이 두 필드만 새 객체로 반환하는 것은 의미상 작은 결과처럼 보인다. 그러나 매번 객체 리터럴을 평가하면 새로운 참조가 생긴다. 결과의 크기가 작다는 사실과 참조가 안정적이라는 사실은 관계가 없다.

실습은 React를 무한히 렌더하게 만들지 않고 먼저 문제의 전제부터 검사한다. 같은 상태에 선택자를 두 번 적용해 결과 참조를 비교한다. 두 결과는 얕게 보면 같은 필드를 갖지만 `Object.is`로는 다르다.

`labs/01-zustand/04-selectors/useShallow.test.tsx`

```ts
it('raw object selector: same state read twice -> snapshot identity changes', () => {
  const state = { count: 0 }
  const select = (value: typeof state) => ({ count: value.count })

  const first = select(state)
  const second = select(state)

  expect(Object.is(first, second)).toBe(false)
  expect(shallow(first, second)).toBe(true)
})
```

이 테스트는 실제 무한 루프의 오류 문자열이나 React 내부의 반복 횟수를 고정하지 않는다. 우리가 통제해야 하는 계약, 즉 같은 상태를 다시 읽을 때 다른 스냅샷 참조를 만든다는 사실을 확인한다. 이후 안정화한 선택자를 실제 React에 연결하고 렌더 횟수를 검증한다. 실패 사례를 다룬다고 해서 테스트 실행 전체를 끝없이 반복시킬 필요는 없다.

기준 버전의 [v5 마이그레이션 문서](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/docs/reference/migrations/migrating-to-v5.md#L93-L144)는 선택자가 새 참조를 반환하면 무한 루프를 일으킬 수 있다고 설명하고, 배열을 반환하는 예제와 기본 액션 함수를 새로 만드는 예제를 든다. 이 문제는 “스토어가 변경될 때 렌더 한 번이 더 발생한다”에 그치지 않는다. React가 외부 스냅샷의 일관성을 확인하려고 다시 읽어도 계속 새 참조가 나오기 때문에 안정된 상태를 확인하지 못하는 것이다.

여기서 두 가지 흔한 수정을 구분해야 한다. 선택자 자체를 `useCallback`으로 감싸는 것은 함수 참조를 재사용한다. 하지만 함수 본문이 `{ count: state.count }`를 새로 만들면 결과는 여전히 새 객체다. `useMemo`를 스토어 훅 호출 뒤에 두는 것도 이미 훅에 전달된 불안정한 스냅샷 문제를 해결하지 못한다. 안정화해야 하는 지점은 React가 스냅샷으로 받기 전의 선택 결과다.

## 가능한 가장 작은 해법

숫자와 문자열을 각각 읽는 것이 자연스럽다면 선택자를 나눌 수 있다. `count`를 읽는 호출과 `label`을 읽는 호출은 원시값을 반환하므로 추가 객체 비교가 필요 없다. 선택자를 분리하면 구독 연결이 늘 수 있지만 결과의 의미가 분명해진다. 무조건 하나의 객체로 묶는 것이 성능상 유리하다고 가정할 이유는 없다.

이미 상태 안에 안정된 객체가 있고 그 객체 전체가 화면의 단위라면 그 참조를 그대로 반환할 수 있다. 예를 들어 `state.profile`을 선택하고 프로필 변경 때만 새 프로필 객체를 만들면 다른 필드의 변경은 선택 결과를 바꾸지 않는다. 이는 상태 설계와 불변 업데이트가 선택자 비용을 결정한다는 뜻이다. 비교 함수를 복잡하게 하기 전에 데이터가 어떤 단위로 바뀌는지 살펴보면 더 작은 해법을 찾을 수 있다.

여러 필드를 하나의 객체나 배열로 조합해야 한다면 얕은 비교(shallow comparison)가 유용하다. 결과의 첫 번째 단계에 있는 값들이 이전과 같으면 이전 결과 객체를 돌려주는 방식이다. 단순히 비교 결과가 참이라는 사실만 React에 전달할 수는 없다. 기본 `useStore`의 스냅샷 경로는 사용자 비교 함수를 별도 인자로 받지 않으므로 비교를 이용해 결과 참조를 재사용해야 한다. 그것이 `useShallow`의 역할이다.

## 먼저 레코드만 비교하기

Map과 Set, 이터러블(iterable)을 한 번에 처리하기 전에 문자열 키의 평범한 레코드를 비교하는 최소 함수를 만든다. 동일 참조면 바로 참을 반환하고, 키 개수가 같은지 확인한 뒤 각 키가 상대 객체에 실제로 존재하며 그 값이 `Object.is`로 같은지 검사한다.

`labs/01-zustand/04-selectors/useShallow.ts`

```ts
export function shallowRecord(
  left: Record<string, unknown>,
  right: Record<string, unknown>,
): boolean {
  if (Object.is(left, right)) {
    return true
  }
  const keys = Object.keys(left)
  return keys.length === Object.keys(right).length
    && keys.every((key) => Object.hasOwn(right, key) && Object.is(left[key], right[key]))
}
```

키 존재 확인은 값 비교와 별개의 조건이다. 한 객체에 `a: undefined`가 있고 다른 객체에 `b: undefined`가 있다면 값만 읽어서는 둘 다 `undefined`처럼 보일 수 있다. 같은 키 집합을 갖는지도 확인해야 한다. 실습은 바로 이 입력을 실제 `shallow`와 비교한다. 키 개수만 같다고 내용이 같은 것은 아니다.

이 함수는 중첩 객체를 재귀적으로 비교하지 않는다. 두 결과의 `profile`이 서로 다른 참조라면 안쪽 이름이 같아도 거짓이다. 선택 결과에 중첩 리터럴을 매번 만들어 넣으면 한 단계의 안정화로는 해결되지 않는다. “얕다”는 표현은 빠르다는 막연한 칭찬이 아니라 어느 깊이까지만 의미를 판단한다는 계약이다.

또한 이 학습 함수는 평범한 레코드라는 제한을 가진다. 원본의 프로토타입 검사와 Map, Set, 이터러블 처리를 복제하지 않는다. 그 기능들을 모두 여기 덧붙이면 `useShallow`의 핵심인 결과 참조 재사용이 비교 알고리즘 안에 묻히기 쉽다. 대신 훅 구현은 실제 `zustand/vanilla/shallow`를 사용하고, 원본 알고리즘의 분기들은 소스와 입력별 테스트로 확인한다.

## `useShallow` 만들기

이전 결과를 보관할 `ref` 하나면 된다. 선택자를 실행해 다음 결과를 계산하고, 이전 결과와 얕게 같으면 이전 참조를 반환한다. 다르면 새 결과를 `ref`에 저장한 뒤 반환한다. `ref`를 바꾸는 행위 자체가 렌더를 요청하지는 않는다. 다음 스냅샷 읽기에서 어떤 참조를 돌려줄지 기억하는 용도다.

`labs/01-zustand/04-selectors/useShallow.ts`

```ts
export function useShallow<T, U>(selector: (state: T) => U): (state: T) => U {
  const previous = useRef<U>(undefined)
  return (state) => {
    const next = selector(state)
    if (shallow(previous.current, next)) {
      return previous.current as U
    }
    previous.current = next
    return next
  }
}
```

이 함수는 상태 값을 받는 훅이 아니라 선택자를 받아 선택자를 반환하는 훅이다. 반환된 함수가 실제 상태를 입력으로 받을 때 비교가 일어난다. 사용하는 쪽에서는 `useStore(useShallow(selector))`처럼 조합한다. 내부 `ref`는 해당 훅 호출에 속하므로 서로 다른 컴포넌트가 같은 원본 선택자 함수를 사용해도 결과 캐시는 공유되지 않는다.

초기 `previous.current`는 `undefined`다. 첫 결과도 `undefined`이면 비교가 참이 되어 이전 값을 반환한다. 이 경우도 결과 타입의 의미와 맞는다. 첫 결과가 객체나 숫자라면 비교가 거짓이므로 저장된다. 별도의 “초기화 완료” 상태를 도입하지 않아도 기본 비교 규칙으로 처리할 수 있다. 다만 제네릭 반환 타입과 `ref`의 초기값 때문에 해당 반환 위치의 타입 단언이 필요하다.

여기서 새 선택자를 반환할 때 `useCallback`을 쓰지 않았다는 점이 보일 것이다. 원본도 그렇다. 이 훅의 목표는 선택자 함수의 참조를 고정하는 것이 아니라 선택 결과의 참조를 재사용하는 것이다. 매 렌더에서 새 선택자를 받으면 그 선택자의 최신 클로저를 사용하고, 이전 결과는 같은 `ref`로 비교한다. 선택자를 처음 것에 고정하면 props나 지역 상태를 캡처한 선택자가 오래된 값을 읽을 수 있다.

## 원본의 짧은 구현 읽기

`sources/zustand/src/react/shallow.ts` [4~12행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/react/shallow.ts#L4-L12)

```ts
export function useShallow<S, U>(selector: (state: S) => U): (state: S) => U {
  const prev = React.useRef<U>(undefined)
  return (state) => {
    const next = selector(state)
    return shallow(prev.current, next)
      ? (prev.current as U)
      : (prev.current = next)
  }
}
```

원본은 삼항 연산자의 대입 결과로 새 참조를 돌려주고 우리는 `if`와 명시적 대입으로 나누었다. 동작은 같다. 둘 다 선택자를 매번 실행한다. 따라서 `useShallow`를 추가했다고 비싼 필터링과 정렬 계산이 자동으로 생략되는 것은 아니다. 계산 결과가 같을 때 React에 넘기는 참조를 재사용할 뿐이다. 결과 안정화와 계산 메모이제이션(memoization)을 구별해야 한다.

진입점도 확인하자. [`src/shallow.ts` 1~2행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/shallow.ts#L1-L2)은 `shallow`와 `useShallow`를 각각 다른 파일에서 다시 내보낸다. React를 사용하지 않는 곳에서 비교만 필요하면 바닐라 비교 함수를 볼 수 있고, 훅의 구현은 React 디렉터리에서 읽는다. 파일 이름이 같은 기능처럼 보여도 비교 알고리즘과 결과 저장의 책임은 분리되어 있다.

## 원본 `shallow`의 판단 순서

원본 비교는 [`src/vanilla/shallow.ts` 48~74행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla/shallow.ts#L48-L74)에 모여 있다. 순서는 다음과 같다. 먼저 `Object.is`로 같으면 참이다. 둘 중 하나가 객체가 아니거나 `null`이면 거짓이다. 다음에는 프로토타입이 같은지 확인한다. 둘 다 이터러블이면 entries 기반 비교 또는 순서 기반 비교로 간다. 그 밖에는 일반 객체의 `Object.entries`를 비교한다.

첫 단계 덕분에 원시값도 처리할 수 있다. 숫자 1 두 개는 참이고 1과 2는 거짓이다. 함수도 같은 함수 참조이면 첫 단계에서 참이다. 서로 다른 함수는 객체 비교 경로로 들어가지 않고 거짓이 된다. 함수 본문의 텍스트나 실행 결과를 비교하는 것이 아니다. 비교 함수가 부수 효과가 있는 함수를 실행해서 동등성을 알아내는 일은 없다.

프로토타입 검사는 같은 필드 모양만 가진 다른 종류의 값을 구별한다. 실습에서는 `Point` 인스턴스와 `{ x: 1 }`을 비교한다. 눈에 보이는 키와 값이 같아도 프로토타입이 다르므로 거짓이다. 배열과 같은 숫자 키를 가진 일반 객체도 같은 구조로 취급하지 않는다. 타입스크립트의 구조적 타입 호환성과 이 런타임 동등성은 서로 다른 규칙이다.

## Map과 Set은 삽입 순서 대신 항목을 비교한다

원본의 [`compareEntries` 12~27행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla/shallow.ts#L12-L27)은 Map이면 그대로 사용하고, 그 밖의 entries 제공 값은 `new Map(value.entries())`로 바꾼다. 크기를 비교한 뒤 왼쪽의 각 키가 오른쪽에 있으며 값이 `Object.is`로 같은지 확인한다. 따라서 Map의 항목 삽입 순서가 달라도 같은 키와 값을 가지면 참이다.

Set의 `entries()`는 각 원소를 키와 값 양쪽에 둔 쌍을 제공한다. 이 쌍들을 Map으로 만들면 같은 원소 집합인지 비교할 수 있다. 그래서 Set의 삽입 순서가 바뀌어도 참이 된다. 원소가 객체라면 그 객체의 참조가 중요하다. 같은 모양의 객체를 따로 만들어 넣은 두 Set은 원소의 정체성이 다르므로 같지 않다.

배열도 entries를 제공하지만 키는 인덱스다. `[1, 2]`와 `[2, 1]`은 키 0과 1에 대응하는 값이 다르므로 거짓이다. Map과 Set의 순서를 무시한다고 해서 모든 이터러블의 순서를 무시하는 것은 아니다. 같은 비교 도구를 사용하더라도 어떤 키를 제공하는지가 결과를 결정한다. 이 설명은 “배열은 순서 비교, Set은 무순서 비교”라는 암기보다 원본의 분기를 더 잘 따라간다.

실습에서는 삽입 순서가 다른 Map과 Set, 순서가 다른 배열, 중첩 참조가 다른 객체를 각각 검증한다. 원본 [바닐라 shallow 테스트](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/tests/vanilla/shallow.test.tsx#L54-L139)도 Map과 Set의 항목과 참조를 비교하는 사례를 포함한다. 단지 `shallow({}, {})`가 참인지 보는 것으로는 이 알고리즘의 지원 범위를 알 수 없다.

## entries 없는 이터러블

반복 가능한 값이지만 entries를 제공하지 않는 경우에는 순서대로 비교한다. [`compareIterables` 29~46행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla/shallow.ts#L29-L46)은 양쪽 이터레이터에서 `next()`를 호출하며 값이 같은지 검사한다. 하나라도 다르면 거짓이고, 마지막에는 양쪽이 모두 끝났는지 확인한다. 공통 앞부분이 같아도 한쪽이 더 길면 같지 않다.

실습의 사용자 정의 이터러블은 숫자 배열을 차례대로 yield한다. 같은 순서와 길이이면 참, 순서가 다르거나 길이가 다르면 거짓이다. 이 테스트는 타이머와 관계없다. 이터레이터를 실제로 진행시켜 나온 값들을 비교한다. 무한 이터러블이나 다음 값을 얻는 데 부수 효과가 있는 이터러블은 선택 결과로 다루기 전에 별도의 계약을 생각해야 한다.

특히 제너레이터 객체는 소비하면 진행 위치가 바뀔 수 있다. 비교가 읽기 전용처럼 보이지만 `next()`를 실행한다는 사실은 남는다. 원본의 비교가 모든 객체를 비파괴적으로 깊이 관찰하는 도구라고 가정하지 않는다. React 선택자는 반복 읽기 가능하고 순수한 결과를 제공하는 편이 안전하다. 한 번 소비되는 스트림을 반환해 비교 함수가 매번 다른 진행 상태를 보게 만드는 구조는 이 요구와 잘 맞지 않는다.

## 일반 객체와 지원 범위의 끝

일반 객체 경로는 `Object.entries`로 보이는 자체 열거 가능한 문자열 키를 비교한다. 비열거 속성, 심벌 키, 클래스의 내부 슬롯까지 의미를 해석하지 않는다. 실습에서 다른 시각을 가진 두 Date는 같은 것으로 비교된다. 같은 Date 프로토타입을 가지며 비교할 일반 entries가 비어 있기 때문이다. 이 결과는 Date의 시간이 같다는 뜻이 아니라 이 비교가 그 내부 값을 검사하지 않는다는 뜻이다.

원본 [지원하지 않는 Date 사례](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/tests/vanilla/shallow.test.tsx#L227-L237)도 그 한계를 명시한다. 따라서 날짜가 화면의 의미라면 `getTime()` 결과 같은 원시값을 선택하거나 그 도메인에 맞는 비교를 사용해야 한다. 함수 이름이 `shallow`라고 모든 JavaScript 값의 의미를 올바르게 비교해 줄 것이라고 기대해서는 안 된다.

entries를 Map으로 바꾸는 방식의 의미도 알아 두어야 한다. 같은 키가 여러 번 나오는 이터러블이면 Map 생성 과정에서 키가 합쳐진다. 예를 들어 중복 키의 순서 자체가 의미인 자료형은 단순한 키-값 집합으로 비교하면 정보를 잃을 수 있다. 원본은 지원하는 일반 사용을 위한 얕은 비교 도구이지, 모든 자료형의 동등성 증명기가 아니다. 선택 결과를 평범하고 명확한 데이터로 유지하면 이러한 경계가 작아진다.

## 실제 렌더 횟수로 확인하기

학습용 `useShallow`와 원본 `useShallow`에 같은 렌더 테스트를 적용한다. `count`와 `label`을 새 객체에 담아 선택하되 `noise`만 갱신했을 때는 실행 횟수가 늘지 않아야 한다. `count`를 바꾸면 한 번 더 렌더되어 새 텍스트가 보여야 한다.

`labs/01-zustand/04-selectors/useShallow.test.tsx`

```tsx
function Counter() {
  const selected = useCounter(stabilize((state) => ({
    count: state.count, label: state.label,
  })))
  renders += 1
  return <output>{selected.label}:{selected.count}</output>
}
```

이 테스트에서 `stabilize`에는 학습용 또는 원본 훅이 들어간다. 첫 렌더 뒤 `noise`를 바꾸면 새 선택 객체는 계산되지만 얕게 같으므로 이전 참조가 반환된다. React가 받는 스냅샷은 같다. `count`를 바꾸면 얕은 비교가 거짓이므로 새 참조를 반환하고 화면이 갱신된다. 따라서 “선택자가 실행되지 않았다”가 아니라 “실행 결과를 재사용했다”가 정확한 설명이다.

다른 테스트에서는 훅이 반환한 선택자를 같은 상태에 두 번 적용하고 두 결과가 `toBe`로 같은지 확인한다. 값 비교인 `toEqual`만 쓰면 새 객체 두 개도 통과할 수 있다. 참조 재사용을 주장하는 테스트는 참조를 비교해야 한다. 원본의 [이전 결과 인스턴스 재사용 테스트](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/tests/shallow.test.tsx#L92-L119)도 같은 핵심을 다룬다.

선택자의 클로저가 바뀌는 테스트도 둔다. props로 받은 접미사가 `a`에서 `b`로 바뀌면 새 결과에는 `b`가 들어가야 한다. 이전 결과를 보관한다는 이유로 이전 선택자를 고정해서는 안 된다. 원본의 [오래된 클로저 문제를 확인하는 테스트](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/tests/shallow.test.tsx#L155-L180)는 지역 상태를 선택 결과에 포함해 그 갱신을 확인한다.

## `traditional.ts`는 다른 연결 경로다

기본 `create`에 비교 함수를 두 번째 인자로 넣는 예제를 다른 버전의 글에서 보았을 수 있다. 이 책의 기준 버전에서는 그 역할을 `zustand/traditional`의 `createWithEqualityFn`과 `useStoreWithEqualityFn`이 제공한다. [`traditional.ts` 31~44행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/traditional.ts#L31-L44)은 `useSyncExternalStoreWithSelector`에 전체 상태 읽기 함수, 초기 상태 읽기 함수, 선택자, 비교 함수를 각각 전달한다.

`sources/zustand/src/traditional.ts` [36~42행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/traditional.ts#L36-L42)

```ts
const slice = useSyncExternalStoreWithSelector(
  api.subscribe,
  api.getState,
  api.getInitialState,
  selector,
  equalityFn,
)
```

기본 바인딩은 선택 결과를 곧바로 `useSyncExternalStore`의 스냅샷으로 사용했다. 이 경로는 전체 스냅샷과 선택자 비교를 별도의 연결 함수에 전달한다. 따라서 사용자 지정 비교가 필요한 경우에 선택할 수 있다. [`createWithEqualityFnImpl` 66~79행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/traditional.ts#L66-L79)은 기본 비교 함수를 기억하고 호출별 비교 함수가 없을 때 사용한다. 훅에 API를 붙이는 구조는 기본 `create`와 같다.

이 파일은 [`2행`](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/traditional.ts#L1-L12)에서 `use-sync-external-store/shim/with-selector`를 import한다. 실습 환경에는 이 선택적 패키지가 설치되어 있지 않으므로 이 장의 실행 테스트는 기본 `create`와 `useShallow` 경로를 사용한다. `traditional` 설명은 읽은 원본과 원본 테스트에 근거하며, 해당 경로를 실습 환경에서 실행했다고 주장하지 않는다. 비교 함수 하나를 설명하려고 책의 공용 의존성 설정을 임의로 바꾸지 않는다.

사용자 지정 비교 함수는 “참이면 새 값을 무시해도 된다”는 의미를 가진다. 표시 결과에 영향을 주는 필드를 비교에서 빠뜨리면 오래된 값이 남을 수 있다. 무조건 참을 반환하는 함수는 가장 적은 렌더 횟수를 만들 수 있지만 올바른 화면을 보장하지 않는다. 최적화의 목적은 렌더 수 자체를 최소화하는 것이 아니라 동일한 관찰 결과에 대한 불필요한 작업을 줄이는 것이다.

## 비교보다 먼저 지켜야 하는 불변성

Map과 Set을 비교할 수 있다는 사실이 같은 Map이나 Set을 직접 수정해도 된다는 뜻은 아니다. 이전 결과와 다음 결과가 같은 컨테이너 참조이면 원본 shallow는 첫 `Object.is` 단계에서 참을 반환한다. 이미 같은 객체를 수정했다면 이전 내용을 따로 복구해 비교할 수 없다. 선택 결과의 안정화는 변화하지 않은 참조를 믿는 설계이지 모든 직접 변경을 탐지하는 감시 장치가 아니다.

따라서 컬렉션을 바꾸는 액션에서도 바뀐 컬렉션은 새 인스턴스로 만들고 바뀌지 않은 부분은 기존 참조를 유지하는 규칙이 중요하다. 그러면 루트 스토어의 변경 감지, 선택 결과의 비교, 이전 스냅샷을 사용하는 로그가 같은 의미의 변경을 관찰한다. 비교 함수를 더 깊게 만드는 것보다 상태 전이의 참조 계약을 먼저 맞추어야 한다.

## 원본과의 차이와 선택 기준

- `shallowRecord`는 평범한 문자열 키 레코드만 대상으로 한다. 원본의 프로토타입과 iterable 분기는 재구현하지 않고 실제 원본 비교 함수를 테스트했다.
- 학습용 `useShallow`는 결과 참조 재사용에서 원본과 같은 구조다. 입력 함수의 실행을 생략하는 캐시로 확장하지 않았다.
- 무한 루프를 실제로 장시간 돌리는 대신 불안정한 스냅샷의 전제를 직접 증명하고 수정 경로의 렌더 횟수를 측정했다.
- `traditional`은 선택적 의존성 미설치로 소스 읽기만 수행한다. 실행한 기본 경로의 결과와 구분한다.

## 정리와 연습 문제

선택자의 중요한 계약은 필요한 값을 고른다는 데서 끝나지 않는다. 같은 의미의 상태를 읽을 때 React에 안정된 결과를 제공해야 한다. 원시값이나 기존 객체 참조를 선택하는 것이 가장 단순하고, 여러 값을 조합할 때는 `useShallow`가 이전 결과를 재사용한다. 다만 얕은 비교가 살피지 않는 깊이와 자료형의 의미는 개발자가 결정해야 한다.

1. 선택 결과 안에 새 중첩 객체를 넣고 `shallow` 결과가 왜 거짓인지 확인하라. 해답 방향은 필드를 평평하게 선택하거나 안정된 중첩 참조를 반환하는 것이다.
2. `useShallow`로 감싼 선택자의 실행 횟수와 컴포넌트 렌더 횟수를 별도로 기록하라. 해답 방향은 두 숫자가 같은 지표가 아니라는 점을 보여 주는 것이다. React 내부 읽기 횟수의 특정 숫자를 공개 계약으로 고정하지 않는다.
3. Map의 값으로 같은 객체 참조를 넣은 경우와 내용만 같은 새 객체를 넣은 경우를 비교하라. 해답 방향은 키 존재 확인과 값의 `Object.is` 비교를 따로 추적하는 것이다.
4. 날짜 두 개를 비교해야 하는 화면에 적절한 선택자를 설계하라. 해답 방향은 Date 객체의 빈 entries에 기대지 않고 화면 의미에 맞는 원시값을 선택하는 것이다.
