# 4장. 같은 값을 골랐는데 왜 계속 바뀔까요

셀렉터를 처음 사용할 때는 반환값의 모양을 보기 좋게 정리하는 데만 관심을 두기 쉽습니다. 숫자 두 개가 필요하면 객체 하나로 묶어 돌려주면 된다고 생각하는 것입니다. 그런데 Zustand 5의 기본 `create`에서는 이 평범한 정리가 반복 갱신으로 이어질 수 있습니다. 스토어를 한 번도 바꾸지 않았는데도 화면이 계속 새 값을 읽었다고 판단하는 것입니다. 값은 같은데 무엇이 달라졌을까요?

3장에서 본 `useStore`는 셀렉터의 결과를 그대로 `useSyncExternalStore`의 스냅샷으로 제공합니다. `{ count: state.count }`를 반환하면 읽을 때마다 새 객체가 생깁니다. 상태가 그대로여도 결과의 참조는 달라집니다. 이 문제를 이해하려면 ‘선택한 값의 내용’과 ‘읽기가 반환한 객체의 동일성’을 분리해야 합니다.

이번 장에서는 `src/shallow.ts`에서 시작해 비교 함수인 `src/vanilla/shallow.ts`, 결과를 재사용하는 `src/react/shallow.ts`를 읽습니다. 마지막에는 `src/traditional.ts`가 다른 비교 경로를 제공하는 이유를 살펴보겠습니다. 이름이 비슷한 도구들이지만 하나는 같음을 판단하고, 하나는 이전 결과를 돌려주며, 다른 하나는 셀렉터와 비교 함수를 별도의 어댑터에 전달합니다.

이 장의 실행 확인은 `labs/01-zustand/04-selectors/useShallow.test.tsx`에 있습니다. 같은 이름의 훅을 따로 구현하지 않고 실제 `shallow`와 `useShallow`, 기본 `create`를 함께 실행합니다.

## shallow.ts는 알고리즘이 아니라 입구입니다

먼저 가장 짧은 파일부터 엽니다. 이 파일은 두 줄입니다.

```ts
// =======================
// 예제 4.1: 비교 함수와 훅을 함께 내보내는 진입점 (src/shallow.ts 1~2행)
// =======================
export { shallow } from './vanilla/shallow.ts'
export { useShallow } from './react/shallow.ts'
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/shallow.ts#L1-L2)

`shallow`와 `useShallow`는 같은 구현의 다른 이름이 아닙니다. 첫 번째는 리액트를 필요로 하지 않는 비교 함수이고, 두 번째는 리액트의 참조를 사용해 이전 결과를 보관하는 훅입니다. 두 도구가 한 경로에서 export된다고 실행 책임까지 하나가 되는 것은 아닙니다. 파일을 따라가 보면 이 분리가 분명해집니다.

이 장의 실습에서도 비교만 필요할 때는 `zustand/vanilla/shallow`를, 훅이 필요할 때는 `zustand/react/shallow`를 사용합니다. 이렇게 경로를 나누면 무엇을 테스트하는지 import에서 드러납니다. 객체 두 개를 비교하는 테스트에는 렌더가 필요 없고, 이전 결과를 재사용하는 훅의 수명은 실제 리액트 렌더 안에서 확인해야 합니다.

`shallow`라는 이름은 **얕은 비교(shallow comparison)**를 뜻합니다. 그러나 ‘객체의 최상위 키만 비교한다’고 기억하면 이 버전의 구현을 다 설명하지 못합니다. 원본은 프로토타입을 확인하고, 반복 가능한 값인지 나누고, 키와 값의 쌍으로 비교할 수 있는지까지 구분합니다. 일반 객체는 그중 마지막 경로입니다.

## 같은 참조라면 더 보지 않습니다

공개 함수의 앞부분을 먼저 읽겠습니다. 실제 파일에서는 보조 함수가 위에 있지만, 호출 순서를 이해하기 위해 입구에서 시작합니다.

```ts
// =======================
// 예제 4.2: 참조, 값의 종류, 프로토타입을 차례로 확인합니다 (src/vanilla/shallow.ts 48~62행)
// =======================
export function shallow<T>(valueA: T, valueB: T): boolean {
  if (Object.is(valueA, valueB)) {
    return true
  }
  if (
    typeof valueA !== 'object' ||
    valueA === null ||
    typeof valueB !== 'object' ||
    valueB === null
  ) {
    return false
  }
  if (Object.getPrototypeOf(valueA) !== Object.getPrototypeOf(valueB)) {
    return false
  }
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla/shallow.ts#L48-L62)

첫 검사는 `Object.is`입니다. 같은 객체를 두 번 받으면 내부를 읽지 않고 곧바로 참을 반환합니다. 원시값도 이 단계에서 같은 값이면 끝납니다. 2장에서 만난 `NaN`과 부호 있는 0의 구분도 여기 그대로 적용됩니다. 비교 알고리즘을 더 진행하기 전에 가장 싼 동일성 판단으로 끝낼 수 있는 경우를 끝내는 것입니다.

다음 조건은 서로 다른 두 값 가운데 객체가 아닌 것이 있거나 `null`이 있으면 거짓을 반환합니다. 서로 다른 숫자나 문자열을 객체처럼 열어 볼 이유가 없고, `typeof null`이 객체라고 나오는 자바스크립트의 특성도 이 분기에서 막습니다. 함수 역시 객체 검사에 통과하지 않으므로 서로 다른 함수 두 개를 내용으로 비교하지 않습니다.

그다음은 프로토타입입니다. 보이는 키와 값이 모두 같아도 프로토타입이 다르면 같다고 하지 않습니다. 실습은 `Point` 인스턴스와 `{ x: 1 }`을 비교해 거짓인지 확인합니다. 같은 속성이 있다고 동일한 종류의 값이라고 취급하지 않겠다는 선택입니다. 배열과 일반 객체, Map과 Set의 혼합 비교도 이 지점에서 구분됩니다.

이 검사는 깊은 타입 검증이 아닙니다. 같은 프로토타입을 가진 두 값이 의미상 항상 같은 종류의 상태라는 보장까지 하지는 않습니다. 뒤에서 볼 Date 사례처럼 같은 프로토타입을 통과한 뒤 비교할 열거 항목이 없는 값도 있습니다. 비교 함수의 이름이나 검사 하나를 전체 동등성의 보증으로 확대하지 않아야 합니다.

또한 같은 참조일 때 맨 앞에서 끝난다는 점은 변경 방식에 대한 전제를 다시 보여 줍니다. 같은 객체를 직접 고친 뒤 같은 참조와 비교하면 과거 내용을 알아낼 수 없습니다. 비교 함수가 이전 객체의 역사를 보관하고 있지 않기 때문입니다. 얕은 비교를 쓴다고 불변 갱신의 필요가 사라지는 것이 아니라, 불변 갱신으로 만들어진 참조들을 어느 깊이까지 비교할지 정하는 것입니다.

## iterable을 하나로 취급하지 않습니다

객체와 프로토타입 검사를 통과하면 분기가 이어집니다.

```ts
// =======================
// 예제 4.3: 반복 가능한 값과 일반 객체를 나눕니다 (src/vanilla/shallow.ts 63~74행)
// =======================
  if (isIterable(valueA) && isIterable(valueB)) {
    if (hasIterableEntries(valueA) && hasIterableEntries(valueB)) {
      return compareEntries(valueA, valueB)
    }
    return compareIterables(valueA, valueB)
  }
  // assume plain objects
  return compareEntries(
    { entries: () => Object.entries(valueA) },
    { entries: () => Object.entries(valueB) },
  )
}
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla/shallow.ts#L63-L74)

원본은 두 값 모두 **반복 가능 객체(iterable)**인지 확인합니다. 배열, Map, Set처럼 반복 규약을 제공하는 값은 단순히 `Object.entries`로 속성을 열거하는 것과 다른 방식으로 읽어야 합니다. Map 안의 항목은 일반 객체의 열거 가능한 속성과 같지 않기 때문입니다.

반복 가능 여부와 entries의 존재를 판단하는 보조 함수도 짧습니다.

```ts
// =======================
// 예제 4.4: 반복 규약을 알아보는 두 검사 (src/vanilla/shallow.ts 1~10행)
// =======================
const isIterable = (obj: object): obj is Iterable<unknown> =>
  Symbol.iterator in obj

const hasIterableEntries = (
  value: Iterable<unknown>,
): value is Iterable<unknown> & {
  entries(): Iterable<[unknown, unknown]>
} =>
  // HACK: avoid checking entries type
  'entries' in value
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla/shallow.ts#L1-L10)

`Symbol.iterator in obj`는 반복 메서드가 있는지를 봅니다. `hasIterableEntries`는 `entries`라는 속성의 존재만 확인합니다. 주석은 entries의 타입 확인을 피하기 위한 처리라고 직접 적고 있습니다. 즉 이 함수는 모든 임의 객체의 규약 준수를 검사하는 검증기가 아니라, 정상적인 컬렉션 입력을 가볍게 분류하는 비교 도구입니다.

왜 iterable을 다시 둘로 나눌까요? Map은 같은 키에 같은 값이 있으면 삽입 순서가 달라도 같은 내용이라고 볼 수 있습니다. 반면 일반 반복자는 첫 값과 둘째 값의 순서 자체가 의미를 가질 수 있습니다. 둘을 같은 순서 비교로 처리하면 Map의 삽입 순서 차이를 불필요한 변경으로 보게 되고, 둘을 모두 키 집합처럼 처리하면 순서가 중요한 값을 놓칠 수 있습니다.

원본은 `entries`가 있으면 키와 값의 쌍으로 비교하고, 없으면 반복자가 내놓는 값을 순서대로 비교합니다. 이것은 자료구조 이름별로 모든 경우를 나열하는 방식과 다릅니다. 공유할 수 있는 규약으로 분기합니다. 다만 같은 규약을 가진 값의 의미가 항상 같지는 않으므로, 이 일반화에서 정보가 줄어드는 경계도 함께 읽어야 합니다.

## Map으로 바꾸면 순서보다 키가 남습니다

entries 경로의 구현은 다음과 같습니다.

```ts
// =======================
// 예제 4.5: 키와 값의 쌍을 Map으로 비교합니다 (src/vanilla/shallow.ts 12~27행)
// =======================
const compareEntries = (
  valueA: { entries(): Iterable<[unknown, unknown]> },
  valueB: { entries(): Iterable<[unknown, unknown]> },
) => {
  const mapA = valueA instanceof Map ? valueA : new Map(valueA.entries())
  const mapB = valueB instanceof Map ? valueB : new Map(valueB.entries())
  if (mapA.size !== mapB.size) {
    return false
  }
  for (const [key, value] of mapA) {
    if (!mapB.has(key) || !Object.is(value, mapB.get(key))) {
      return false
    }
  }
  return true
}
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla/shallow.ts#L12-L27)

입력이 이미 Map이면 그대로 사용하고, 아니면 `entries()`의 결과로 Map을 만듭니다. 두 Map의 크기를 먼저 비교한 뒤 A의 모든 키에 대해 B에도 키가 있는지, 그 값이 `Object.is`로 같은지 검사합니다. 따라서 삽입 순서가 아니라 키의 존재와 값이 판단 기준입니다.

`mapB.has(key)`와 `Object.is(value, mapB.get(key))`를 둘 다 확인하는 이유도 읽어 볼 만합니다. `get`만 사용하면 존재하지 않는 키와 값이 `undefined`인 키를 구별할 수 없습니다. `{ a: undefined }`와 `{ b: undefined }`를 같다고 처리할 위험이 생깁니다. 원본의 키 존재 검사는 값의 비교만으로 놓치는 구조적 차이를 보완합니다.

Set의 `entries`는 각 값을 키와 값으로 함께 제공합니다. 그래서 원소가 같으면 삽입 순서가 달라도 같은 Map으로 비교될 수 있습니다. 실습은 `new Set([1, 2])`와 `new Set([2, 1])`이 같다고 나오는지 확인합니다. Map도 서로 다른 순서로 같은 항목을 넣으면 참입니다. 원본의 바닐라 shallow 테스트 역시 이 순서 차이를 따로 확인합니다.

배열은 어떨까요? 배열에도 `entries`가 있으므로 같은 경로에 들어갑니다. 하지만 배열의 키는 인덱스입니다. 첫 번째 값과 두 번째 값을 바꾸면 같은 인덱스에 대응하는 값이 달라집니다. 그래서 이 경로가 삽입 순서를 직접 비교하지 않아도 배열의 순서는 결과에 반영됩니다. ‘Map으로 바꾸니 모든 순서가 무시된다’고 요약하면 배열에서 틀리게 됩니다.

Map의 값이 객체이면 그 객체는 다시 `Object.is`로 비교됩니다. 내부 필드가 같아도 다른 참조면 다릅니다. 키가 객체인 Map 역시 내용이 같은 별도 객체를 같은 키로 취급하지 않습니다. 비교는 한 단계의 항목 관계까지 내려가지만 그 안에서 다시 재귀 호출하지 않습니다. 여기서 ‘얕다’는 말의 실제 범위가 드러납니다.

한 가지 의외의 경계는 같은 키를 여러 번 내놓는 entries입니다. `URLSearchParams`는 같은 이름의 매개변수를 여러 개 가질 수 있지만 Map은 키당 한 값만 남깁니다. 따라서 `a=1&a=2`와 `a=2`를 이 함수로 비교하면 마지막 값만 남아 같다고 나옵니다. 실습에서 실제 `shallow`로 확인합니다. 비교 도중 다른 자료구조로 바꾸는 선택이 어떤 정보를 버리는지 보여 주는 사례입니다.

이 결과를 두 URL이 업무적으로 같다는 뜻으로 받아들이면 안 됩니다. 애플리케이션이 중복 매개변수 전체를 의미 있게 사용한다면 다른 비교 기준이 필요합니다. 원본의 알고리즘이 어떤 입력을 처리할 수 있다는 것과 그 알고리즘이 내 데이터의 동등성을 정확히 표현한다는 것은 다릅니다. 라이브러리 함수를 가져오는 일에도 도메인의 같은 값 기준을 연결해야 합니다.

## 순서가 중요한 반복자는 끝까지 같이 갑니다

entries가 없는 iterable은 두 반복자를 나란히 진행합니다.

```ts
// =======================
// 예제 4.6: 일반 iterable의 순서와 길이를 비교합니다 (src/vanilla/shallow.ts 29~46행)
// =======================
// Ordered iterables
const compareIterables = (
  valueA: Iterable<unknown>,
  valueB: Iterable<unknown>,
) => {
  const iteratorA = valueA[Symbol.iterator]()
  const iteratorB = valueB[Symbol.iterator]()
  let nextA = iteratorA.next()
  let nextB = iteratorB.next()
  while (!nextA.done && !nextB.done) {
    if (!Object.is(nextA.value, nextB.value)) {
      return false
    }
    nextA = iteratorA.next()
    nextB = iteratorB.next()
  }
  return !!nextA.done && !!nextB.done
}
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla/shallow.ts#L29-L46)

양쪽에서 다음 값을 하나씩 얻고, 어느 한쪽이 끝나기 전까지 같은 위치의 값을 `Object.is`로 비교합니다. 값이 다르면 바로 거짓이고, 반복을 마쳤을 때 양쪽 모두 끝났어야 참입니다. 마지막 조건이 없으면 앞부분이 같은 짧은 수열과 긴 수열을 같다고 할 수 있습니다.

실습은 `Symbol.iterator`만 제공하는 작은 객체를 만들어 같은 순서, 다른 순서, 다른 길이를 각각 비교합니다. 그 객체에는 entries가 없으므로 이 분기로 들어갑니다. 배열을 사용하면 앞 절의 entries 경로를 시험하게 되므로, 같은 ‘순서 비교 테스트’라도 입력 자료구조를 제대로 고르는 것이 중요합니다.

이 코드는 반복자를 소비합니다. 반복의 실행이 값의 생성과 연결되어 있거나 한 번만 읽을 수 있는 반복자라면 비교 자체가 읽기 동작입니다. 일반적인 상태 셀렉터의 결과로 이미 계산된 배열을 쓰는 경우와 같은 비용 모델로 생각할 수 없습니다. 원본은 범용 iterable을 지원하지만 반복을 무료로 만들거나 결과를 별도로 보관하지 않습니다.

반복 값 안에 중첩 객체가 있으면 역시 참조만 비교합니다. 깊은 비교를 위해 다시 `shallow`를 부르는 코드가 없습니다. 따라서 이 함수의 성격은 입력의 바깥 구조를 한 단계 펼쳐 구성원들을 동일성으로 비교하는 데 가깝습니다. 순서와 길이 검사도 그 한 단계의 관계를 정하는 것입니다.

## 일반 객체에서 보이지 않는 값들

iterable 경로에 들어가지 않은 객체는 `Object.entries`의 결과를 entries 비교기에 넘깁니다. 일반 레코드에서는 익숙한 최상위 속성 비교가 됩니다. 키가 같고 각 값의 참조나 원시값이 같으면 참입니다. 속성이 추가되거나 사라지면 Map 크기나 키 존재 검사에서 거짓이 됩니다.

그러나 `Object.entries`가 읽는 것은 열거 가능한 문자열 키의 값입니다. symbol 키나 열거 불가능한 속성은 이 비교에 포함되지 않습니다. 실습은 같은 symbol 키의 값만 다른 두 객체를 비교해 참이 나오는지 확인합니다. 보이는 코드에 중요한 값이 있다는 이유만으로 모든 객체 속성이 비교 대상에 들어간다고 가정해서는 안 됩니다.

Date의 내부 시각도 일반 열거 항목이 아닙니다. 두 Date는 프로토타입이 같고 일반 객체 경로의 entries가 비어 있으므로, 서로 다른 시각을 담아도 참이 나올 수 있습니다. 원본 테스트에는 아예 `unsupported cases` 아래에 Date 사례가 있습니다. 이 책의 실습도 서로 다른 시각의 Date 두 개를 실제 함수에 넣어 그 경계를 확인합니다.

이 경우 필요한 것이 시각의 동등성이라면 셀렉터에서 시각을 나타내는 원시값을 고르거나 그 의미에 맞는 비교를 사용해야 합니다. shallow를 더 자주 호출한다고 내부 값이 보이기 시작하지는 않습니다. 최적화 도구를 선택하기 전에 어떤 변화가 화면에 의미 있는지 정해야 하는 이유입니다.

중첩 객체도 비슷한 질문을 던집니다. `{ profile: { name: 'Ada' } }`를 매번 새로 만들면 바깥을 얕게 비교해도 `profile` 참조가 달라 거짓입니다. `useShallow`를 붙이면 모든 객체 생성이 해결된다는 기대는 여기서 깨집니다. 바깥 묶음만 새로 만들고 내부에서 선택한 참조들은 안정적인 경우에 맞는 도구입니다.

## useShallow는 계산을 건너뛰지 않습니다

비교 함수의 계약을 알았으니 이제 그 결과를 사용하는 훅으로 이동하겠습니다.

```ts
// =======================
// 예제 4.7: 같으면 이전 결과를 돌려주는 useShallow (src/react/shallow.ts 1~12행)
// =======================
import React from 'react'
import { shallow } from '../vanilla/shallow.ts'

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

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/react/shallow.ts#L1-L12)

`prev`는 이 훅 호출이 마지막으로 돌려준 결과를 기억합니다. 반환된 셀렉터가 실행되면 원래 셀렉터로 `next`를 계산하고, 이전 결과와 얕게 비교합니다. 같으면 `prev.current`를 그대로 돌려주고 다르면 새 결과로 교체합니다. 참조를 안정화하는 일이 실제로 일어나는 지점은 이 삼항식입니다.

여기서 먼저 계산하고 나중에 비교한다는 순서를 놓치지 않아야 합니다. `useShallow`는 셀렉터 실행을 생략하는 캐시가 아닙니다. 실습은 셀렉터를 기록 함수로 감싼 뒤 같은 상태를 두 번 읽습니다. 셀렉터는 두 번 실행되지만 두 번째 결과는 첫 번째와 같은 참조입니다. 계산 횟수와 반환 참조의 재사용이 별개의 효과라는 것을 확인합니다.

이전 결과의 저장 위치도 중요합니다. `useRef`가 컴포넌트의 훅 호출에 속하므로 서로 다른 소비자가 같은 전역 결과 하나를 나누어 쓰는 것은 아닙니다. 각 소비자는 자신의 이전 선택 결과를 비교합니다. 이 방식은 props를 캡처한 셀렉터를 사용할 때도 자연스럽습니다. 같은 스토어를 보더라도 소비자마다 다른 관찰값을 가질 수 있기 때문입니다.

반환 함수는 `useCallback`으로 감싸져 있지 않습니다. 새 렌더에서 전달한 최신 셀렉터를 기억하는 함수를 반환하고, 이전 결과는 ref에 남깁니다. 그래서 props가 바뀌면 새 셀렉터 계산을 수행하면서도, 계산 결과가 얕게 같다면 기존 결과 참조를 재사용할 수 있습니다. 함수 참조와 결과 참조를 따로 다루는 설계가 다시 나옵니다.

원본의 `does not cause stale closure issues` 테스트는 컴포넌트 지역 상태를 셀렉터 결과에 포함하고 그 값이 바뀌는지 확인합니다. 이 장의 실습은 suffix props를 a에서 b로 바꿉니다. 이전 결과를 기억한다는 이유로 이전 props까지 붙잡는 것이 아니라, 최신 계산에 대한 비교만 수행해야 합니다. 결과 재사용이 정확성을 깨뜨리지 않는지 보는 테스트입니다.

## 새 객체 셀렉터를 실제로 실행해 봅니다

이제 처음의 수수께끼로 돌아갈 수 있습니다. 기본 `create`가 사용하는 `getSnapshot`은 셀렉터 결과를 반환합니다. 상태가 바뀌지 않아도 새 객체를 반환하면 반복 읽기의 결과가 계속 달라집니다. 이 버전에서는 단순히 상태 변경마다 한 번 더 렌더하는 수준을 넘어 반복 갱신 오류로 이어질 수 있습니다.

공식 저장소의 [v5 마이그레이션 가이드](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/docs/reference/migrations/migrating-to-v5.md)는 안정된 셀렉터 결과를 요구하는 변경을 별도 절로 설명합니다. 배열로 여러 필드를 묶는 경우와 fallback 함수를 매번 새로 만드는 경우도 같은 문제입니다. 반환한 값의 타입이 객체이냐 함수이냐보다 같은 입력에서 새 참조가 계속 나오는지가 중요합니다.

실습은 실제 바운드 훅에 `state => ({ count: state.count })`를 넣어 렌더합니다. 오류 메시지의 반복 갱신 종류를 확인하고, 이 실패 경로에서 발생하는 콘솔 오류도 관찰합니다. 무한 루프를 시간 제한으로 끊어 성공 처리하는 테스트가 아니라, 리액트가 그 상황을 오류로 판단한 결과를 검증합니다. 이 테스트가 확인하는 것은 설치된 리액트와 Zustand 조합의 실제 동작입니다.

해결할 때는 먼저 한 필드의 안정된 값을 선택할 수 있는지 봅니다. 여러 값이 필요하면 각각 선택하거나, 바깥 객체만 묶고 내부 값들이 안정적인 경우 `useShallow`를 적용할 수 있습니다. 후자는 바깥의 새 객체가 얕게 같으면 이전 객체를 반환하므로 `useSyncExternalStore`가 같은 스냅샷으로 볼 수 있습니다.

실습의 정상 렌더 테스트는 숫자와 문자열을 객체로 묶어 `useShallow`에 넣습니다. 선택하지 않은 `noise`만 바꾸면 렌더 횟수는 그대로이고, 선택한 `count`를 바꾸면 화면이 갱신됩니다. 참조를 무조건 고정해 변경을 숨기는 함수라면 두 번째 확인에서 실패합니다. 필요 없는 변경은 걸러 내되 필요한 변경은 남긴다는 두 방향을 함께 봅니다.

## traditional.ts는 비교를 다른 곳에 맡깁니다

기본 `create`에 예전 사용법처럼 비교 함수를 두 번째 인자로 넘길 수 있다고 생각할 수 있습니다. 하지만 이 버전의 기본 바운드 훅은 셀렉터 인자만 받습니다. 사용자 비교 함수를 받는 별도 경로는 `traditional.ts`에 있습니다. 먼저 import를 보면 차이가 드러납니다.

```ts
// =======================
// 예제 4.8: 별도 셀렉터 어댑터를 가져오는 traditional (src/traditional.ts 1~12행)
// =======================
import React from 'react'
import useSyncExternalStoreExports from 'use-sync-external-store/shim/with-selector'
import { createStore } from './vanilla.ts'
import type {
  ExtractState,
  Mutate,
  StateCreator,
  StoreApi,
  StoreMutatorIdentifier,
} from './vanilla.ts'

const { useSyncExternalStoreWithSelector } = useSyncExternalStoreExports
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/traditional.ts#L1-L12)

이 경로는 `use-sync-external-store/shim/with-selector`에서 `useSyncExternalStoreWithSelector`를 가져옵니다. 기본 `react.ts`가 리액트의 훅에 선택 결과를 직접 전달했던 것과 다릅니다. 이 실습 환경에는 선택적 의존성인 `use-sync-external-store`가 설치되어 있지 않으므로, 이 경로는 소스를 읽어 설명하며 실행한 테스트로 제시하지 않습니다.

실제 호출부를 보면 무엇을 위임하는지 더 분명해집니다.

```ts
// =======================
// 예제 4.9: 스냅샷과 셀렉터, 비교 함수를 나누어 전달합니다 (src/traditional.ts 31~45행)
// =======================
export function useStoreWithEqualityFn<TState, StateSlice>(
  api: ReadonlyStoreApi<TState>,
  selector: (state: TState) => StateSlice = identity as any,
  equalityFn?: (a: StateSlice, b: StateSlice) => boolean,
) {
  const slice = useSyncExternalStoreWithSelector(
    api.subscribe,
    api.getState,
    api.getInitialState,
    selector,
    equalityFn,
  )
  React.useDebugValue(slice)
  return slice
}
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/traditional.ts#L31-L45)

여기서는 `api.getState`와 `api.getInitialState`를 그대로 넘기고, 셀렉터와 `equalityFn`을 별도 인자로 전달합니다. 기본 경로처럼 미리 `selector(api.getState())`로 합쳐 놓지 않습니다. 원래 스냅샷을 읽고 선택 결과를 비교하는 일을 with-selector 어댑터에 맡기는 형태입니다. 이 파일만 읽고 그 외부 어댑터의 내부 캐시까지 구현한 것처럼 설명하지는 않겠습니다.

바운드 훅을 만드는 쪽도 기본 `createImpl`과 닮았지만 비교 함수의 기본값을 추가로 기억합니다.

```ts
// =======================
// 예제 4.10: 기본 비교 함수를 기억하는 생성기 (src/traditional.ts 66~88행)
// =======================
const createWithEqualityFnImpl = <T>(
  createState: StateCreator<T, [], []>,
  defaultEqualityFn?: <U>(a: U, b: U) => boolean,
) => {
  const api = createStore(createState)

  const useBoundStoreWithEqualityFn: any = (
    selector?: any,
    equalityFn = defaultEqualityFn,
  ) => useStoreWithEqualityFn(api, selector, equalityFn)

  Object.assign(useBoundStoreWithEqualityFn, api)

  return useBoundStoreWithEqualityFn
}

export const createWithEqualityFn = (<T>(
  createState: StateCreator<T, [], []> | undefined,
  defaultEqualityFn?: <U>(a: U, b: U) => boolean,
) =>
  createState
    ? createWithEqualityFnImpl(createState, defaultEqualityFn)
    : createWithEqualityFnImpl) as CreateWithEqualityFn
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/traditional.ts#L66-L88)

`createWithEqualityFnImpl`은 스토어를 하나 만들고 `defaultEqualityFn`을 기억합니다. 소비자가 비교 함수를 따로 넘기지 않으면 그 기본값을 사용하고, 넘기면 해당 호출의 값을 사용합니다. 메서드를 훅에 붙이는 `Object.assign`과 커링된 호출의 분기는 기본 생성기와 같은 역할입니다. 차이는 스토어의 상태 보관 방식이 아니라 리액트로 읽어 오는 선택과 비교 경로입니다.

두 방법 가운데 어느 것이 옳다는 결론을 먼저 내릴 필요는 없습니다. 기본 경로에서 얕게 같은 결과의 참조만 재사용하려면 `useShallow`가 맞습니다. 애플리케이션이 별도의 비교 함수를 전달하는 계약을 필요로 한다면 traditional 경로와 그 의존성을 함께 검토할 수 있습니다. 중요한 것은 기본 훅에 존재하지 않는 인자를 있다고 가정하거나 두 경로의 동작을 섞어 설명하지 않는 것입니다.

## 정리하면

- 기본 `create`의 스냅샷은 셀렉터 결과입니다. 새 객체를 계속 반환하면 상태가 그대로여도 반복 갱신으로 이어질 수 있습니다.
- `shallow`는 참조와 프로토타입을 확인한 뒤 entries, 순서 있는 iterable, 일반 객체 경로를 나눕니다.
- 비교는 재귀적이지 않습니다. Date 내부 값, symbol 키, 중복 entries처럼 의미가 빠지는 경계를 알아야 합니다.
- `useShallow`는 셀렉터를 실행한 뒤 얕게 같으면 이전 결과를 반환합니다. 계산 생략이 아니라 참조 재사용입니다.
- `traditional.ts`는 셀렉터와 비교 함수를 별도 어댑터에 전달하며, 이 실습에서는 의존성이 없어 실행하지 않습니다.

제가 이 코드에서 먼저 묻는 것은 ‘어떻게 렌더를 줄일까’보다 ‘무엇을 같은 관찰값이라고 볼까’입니다. 비교 기준이 틀리면 필요한 변경을 숨기고, 결과가 불안정하면 없는 변경을 계속 만들어 냅니다. 최적화는 그 기준을 정확히 정한 뒤에 얻는 효과입니다.

다음 장에서는 비교의 단위에서 소유권의 단위로 돌아갑니다. 셀렉터가 정확해도 서로 다른 요청이 같은 스토어를 공유하면 잘못된 값을 정확하게 읽게 됩니다. 요청, 테스트, Context의 수명을 실제 원본과 함께 살펴보겠습니다.
