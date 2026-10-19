# 2장. 30줄로 만드는 store

## 이 장의 질문

React 없이 상태를 읽고 바꾸고 구독하는 객체를 만들 수 있을까. 만들 수 있다면 그 객체는 무엇을 “변경”으로 판단해야 할까. 이 장에서는 값을 보관하는 클로저(closure)에서 출발해 Zustand의 네 메서드와 같은 기본 계약을 가진 학습용 스토어를 만든다. 제목의 30줄은 타입 선언을 제외한 핵심 실행부의 크기를 가리킨다. 짧게 압축하는 것이 목적은 아니다. 각 분기가 어떤 입력을 처리하는지 설명할 수 있는 것이 목표다.

1장의 모듈 변수는 값을 보관했지만 변경을 알리지 못했다. 먼저 값을 보관하는 부분을 생성 함수 안으로 옮긴다. 이렇게 하면 전역 변수 하나에 묶이지 않고 호출할 때마다 독립된 저장소를 만들 수 있다. 반환한 메서드들은 함수 호출이 끝난 뒤에도 같은 지역 변수에 접근한다. 이 변수와 접근 함수를 함께 보존하는 성질이 클로저다.

## 1단계: 읽기와 쓰기를 한곳에 모으기

`labs/01-zustand/02-vanilla/storeSteps.ts`

```ts
export function createCell<T>(initial: T) {
  let state = initial
  return {
    getState: () => state,
    setState: (next: T) => { state = next },
  }
}
```

이 함수는 셀(cell) 하나를 만든다. `createCell(0)`을 두 번 호출하면 두 개의 `state`가 생긴다. 한 셀의 `setState`는 다른 셀을 바꾸지 않는다. `getState`가 매번 새 객체를 만들지 않고 보관한 값을 그대로 반환한다는 점도 중요하다. 나중에 React가 같은 상태를 여러 번 읽을 때 동일한 스냅샷을 돌려줄 기반이 된다.

현재 `setState`는 새 값으로 교체하는 일만 한다. 구독자도 없고, 이전 상태를 바탕으로 계산하는 함수도 받지 않는다. 이 제한된 구현이 틀렸다고 말할 필요는 없다. 아직 지원하는 계약이 작은 것이다. 실습의 첫 테스트는 0을 1로 바꾼 뒤 읽으면 1이 나오는지만 확인한다. 이후 기능을 추가할 때 이 단순한 보관 계약은 유지되어야 한다.

외부에 `state` 변수 자체를 노출하지 않는 이유는 모든 변경이 한 경로를 통과하게 하기 위해서다. 다만 `state`가 객체라면 `getState()`로 얻은 객체를 사용자가 직접 변경할 수는 있다. 클로저는 변수에 대한 재대입 경로를 숨기지만 반환한 객체를 깊이 동결하지 않는다. 이 점을 해결했다고 가정하면 뒤에서 참조 비교가 왜 필요한지 설명하기 어려워진다.

## 2단계: 변경을 구독하기

다음에는 알림을 받을 함수들의 집합을 둔다. 구독(subscribe)은 함수를 집합에 넣고, 구독 해제(unsubscribe)는 같은 함수를 집합에서 뺀다. 배열 대신 `Set`을 쓰면 같은 함수 참조를 중복 등록해도 하나의 원소로 취급된다. 중요한 것은 어떤 자료구조를 썼는가보다 등록 시점에 해제 함수를 함께 돌려준다는 계약이다. 구독자는 내부 집합을 몰라도 자기 연결을 정리할 수 있다.

`labs/01-zustand/02-vanilla/storeSteps.ts`

```ts
export function createObservableCell<T>(initial: T) {
  let state = initial
  const listeners = new Set<() => void>()
  return {
    getState: () => state,
    setState(next: T) {
      if (Object.is(state, next)) {
        return
      }
      state = next
      listeners.forEach((listener) => listener())
    },
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
```

이 단계에서는 리스너(listener)에 값을 전달하지 않는다. 알림을 받은 쪽이 `getState()`로 읽으면 된다. 반면 최종 구현에서는 새 상태와 이전 상태를 인자로 전달한다. 두 방식 모두 구독 모델을 만들 수 있지만 이전 상태를 전달하려면 값을 바꾸기 전에 별도로 잡아 두어야 한다. 나중에 이전 값을 다시 `getState()`로 읽으려 하면 이미 새 상태가 들어 있으므로 늦다.

같은 값에 대한 통지를 막기 위해 `Object.is`를 사용했다. 숫자 1에서 1로의 대입은 아무 알림도 보내지 않는다. 숫자 1에서 2로 바꾸면 대입 뒤 리스너를 실행한다. 순서가 중요하다. 알림을 먼저 보내면 리스너 안에서 `getState()`를 호출한 결과가 이전 값이 된다. 스토어의 현재 값과 변경 통지가 서로 다른 시간을 가리키게 되는 것이다.

실습에서는 같은 값으로 한 번 갱신하고, 다른 값으로 갱신하고, 구독을 해제한 뒤 다시 갱신한다. 리스너가 한 번만 호출되어야 한다. 고정 시간만큼 기다릴 이유가 없다. 이 스토어의 통지는 동기적이며 `setState`가 돌아왔을 때 이미 리스너 실행이 끝나 있다. React가 실제 DOM 업데이트를 언제 완료하는지는 다른 계층의 문제이므로 3장에서 따로 다룬다.

## `Object.is`는 깊은 동등성이 아니다

객체 두 개가 같은 필드를 갖는다고 `Object.is`가 참이 되는 것은 아니다. `{ count: 0 }`을 두 번 만들면 서로 다른 참조다. 반대로 같은 객체의 `count`를 직접 바꾼 뒤 그 객체를 다시 넣으면 참조는 그대로다. 스토어가 “새 후보가 이전 상태와 같은가”만 검사하면 이 직접 변경은 통지하지 않는다. 이것이 불변 업데이트(immutable update)가 스토어 계약과 연결되는 이유다.

`Object.is`는 `NaN`을 자기 자신과 같다고 보고, 양의 0과 음의 0을 구분한다. 따라서 `NaN` 상태에 `NaN`을 다시 넣으면 알리지 않지만 0에서 -0으로 바꾸면 알린다. 일반 앱에서 드문 입력일 수 있으나 비교 연산을 `===`로 바꾸면 관찰 가능한 계약이 달라진다. 테스트가 두 입력을 포함하는 이유는 문법을 외우게 하려는 것이 아니라 비교 기준을 구체적으로 고정하려는 것이다.

원본의 [`NaN` 테스트](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/tests/vanilla/basic.test.ts#L99-L107)는 같은 `NaN` 입력으로 구독자가 호출되지 않는지 확인한다. [`구독 테스트`의 첫 두 사례](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/tests/vanilla/subscribe.test.tsx#L5-L27)는 동일한 참조와 새로운 참조를 구별한다. 출력 값만 비교하면 놓칠 수 있는 동작이다. 같은 내용의 객체가 전달되어도 통지가 발생할 수 있다.

이 비교는 성능을 위해 임의로 추가한 지름길이 아니다. 상태의 동일성을 표현하는 핵심 규칙이다. 깊은 비교를 자동으로 넣으면 객체 그래프를 어디까지 볼지, 순환 참조를 어떻게 처리할지, Map과 Set을 어떤 의미로 비교할지 등의 결정을 스토어가 떠안는다. Zustand의 기본 스토어는 그런 의미를 추측하지 않는다. 더 좁은 값의 동등성은 선택자와 비교 함수가 맡도록 분리한다.

## 3단계: 초기값 대신 초기화 함수를 받기

숫자와 버튼 동작을 같은 상태 객체에 넣고 싶다고 하자. 증가 함수는 `setState`에 접근해야 한다. 이미 완성된 초기 객체만 생성 함수에 넘긴다면 그 객체 안의 액션은 아직 만들어지지 않은 스토어를 어떻게 참조할지 고민해야 한다. 생성 함수가 `set`, `get`, `api`를 초기화 함수에 전달하도록 바꾸면 이 순환을 다루기 쉬워진다.

초기화 함수는 스토어 메서드들을 받아 초기 상태를 반환한다. 액션 함수는 받은 `set`을 클로저로 기억한다. 생성 시점에 액션을 실행하는 것이 아니라 상태 안에 실행할 함수를 보관한다. 나중에 사용자 이벤트가 발생하면 그 액션이 실행되고 이미 초기화가 끝난 스토어를 갱신한다.

`labs/01-zustand/02-vanilla/createStore.ts`

```ts
export type Creator<T> = (
  set: Store<T>['setState'],
  get: Store<T>['getState'],
  api: Store<T>,
) => T
```

여기서 `set`과 `api.setState`는 미들웨어가 없는 생성 순간에는 같은 역할을 한다. 하지만 둘을 별도로 전달하는 구조는 6장에서 중요해진다. 미들웨어는 초기화 함수에 넘기는 `set`을 감쌀 수 있고 공개 API의 메서드도 교체할 수 있다. 이 단계에서는 두 경로의 차이를 과하게 일반화하지 않고, 초기화 함수가 의존할 수 있는 세 인자의 존재만 확인한다.

`get()`을 초기화 함수의 최상위에서 즉시 호출하면 이미 초기 상태가 있다고 생각하기 쉽다. 그러나 초기 상태는 바로 그 함수가 반환해야 만들어진다. 원본도 [`state = createState(...)` 순서](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L94-L96)로 실행된다. 초기화 도중 `get()`으로 완성된 상태를 읽는 방식은 의존 순서가 뒤집힌다. 액션 내부에서 나중에 읽는 것과 초기화 도중 즉시 읽는 것을 구분해야 한다.

## 4단계: 부분 변경과 함수형 업데이트

객체 상태를 사용할 때 숫자 하나를 바꾸려고 매번 전체 객체를 다시 쓸 필요는 없다. 다음 상태의 일부만 전달하면 기존 상태와 한 단계 병합하도록 한다. 또 이전 상태에 1을 더하는 계산을 안전하게 표현하려면 객체뿐 아니라 현재 상태를 받는 함수도 입력으로 허용한다.

`labs/01-zustand/02-vanilla/createStore.ts`

```ts
export type Update<T> = T | Partial<T> | ((state: T) => T | Partial<T>)

export interface Store<T> {
  getState: () => T
  getInitialState: () => T
  setState: {
    (update: Update<T>, replace?: false): void
    (update: T | ((state: T) => T), replace: true): void
  }
  subscribe: (listener: (state: T, previous: T) => void) => () => void
}
```

`replace`가 없거나 `false`이면 부분 상태를 허용한다. `true`이면 전체 상태가 필요하다. 이 구분은 런타임의 교체 동작과 타입의 약속을 맞춘다. 필수 액션이 포함된 상태를 빈 객체로 통째로 바꾸면서 타입상으로는 그 액션이 계속 있다고 믿으면 호출 지점에서 오류가 발생한다. 따라서 전체 교체는 전체 상태를 받도록 선언한다.

업데이트 함수는 호출 순간의 상태를 인자로 받는다. 같은 이벤트 안에서 두 번 증가시켜도 각각 바로 앞 갱신의 결과를 읽는다. 이 스토어는 변경 요청을 큐에 저장해 나중에 일괄 처리하지 않는다. 각 `setState` 호출이 동기적으로 계산하고 저장하고 통지한다. React가 이 통지에 따른 화면 작업을 묶는 것과 스토어의 상태 전이가 두 번 일어나는 것은 다른 사실이다.

함수 여부를 판별해 호출하는 분기에는 타입 단언이 있다. 제네릭 `T` 자체가 함수일 가능성까지 TypeScript가 고려하기 때문에 `typeof update === 'function'`만으로 우리가 의도한 업데이트 함수의 서명이 완전히 확정되지 않기 때문이다. 이 단언은 외부 JSON을 검증 없이 믿는 단언과 다르다. 함수 입력을 업데이트 함수로 해석한다는 API의 런타임 규칙을 타입 시스템에 알려 주는 좁은 위치다. 함수 자체를 상태 값으로 보관하는 API가 필요하다면 이 규칙과 충돌한다는 점도 알아야 한다.

## 완성된 작은 구현

`labs/01-zustand/02-vanilla/createStore.ts`

```ts
export function createStore<T>(initialize: Creator<T>): Store<T> {
  let state: T
  const listeners = new Set<(state: T, previous: T) => void>()
  const setState: Store<T>['setState'] = (update: Update<T>, replace?: boolean) => {
    const next = typeof update === 'function'
      ? (update as (state: T) => T | Partial<T>)(state)
      : update
    if (Object.is(next, state)) {
      return
    }
    const previous = state
    state = (replace ?? (typeof next !== 'object' || next === null))
      ? next as T
      : Object.assign({}, state, next)
    listeners.forEach((listener) => listener(state, previous))
  }
  const getState = () => state
  const getInitialState = () => initialState
  const subscribe: Store<T>['subscribe'] = (listener) => {
    listeners.add(listener)
    return () => { listeners.delete(listener) }
  }
  const api = { getState, getInitialState, setState, subscribe }
  const initialState = (state = initialize(setState, getState, api))
  return api
}
```

코드를 위에서 아래로 한 번 읽는 것만으로는 초기화 시점을 놓치기 쉽다. 실제 실행 순서로 다시 읽어 보자. 먼저 상태 변수를 선언하고 리스너 집합을 만든다. 메서드들은 아직 상태를 읽거나 바꾸지 않고 함수로 정의된다. 이 메서드들을 `api`에 모은 다음 초기화 함수를 호출한다. 그 반환값을 현재 상태와 초기 상태 양쪽에 저장한다. 마지막으로 API를 반환한다.

`getInitialState`는 함수를 정의하는 시점에 `initialState`를 읽지 않는다. 나중에 호출되면 그 값을 읽는다. 따라서 함수 선언이 상수 선언보다 위에 있다고 곧바로 오류가 되는 것은 아니다. 다만 초기화 함수가 `api.getInitialState()`를 너무 일찍 호출하면 아직 상수 초기화가 끝나지 않았으므로 문제가 된다. 초기값 읽기는 생성이 완료된 뒤의 API 계약이다.

완성된 함수는 여전히 React를 import하지 않는다. DOM도 모르고 컴포넌트도 모른다. 같은 스토어를 명령형 테스트에서 사용할 수 있고, 다른 UI 연결 계층에도 전달할 수 있다. 이 분리를 유지하면 스토어 동작을 확인하기 위해 매번 화면을 렌더할 필요가 없다. 현재 값을 바꾸고 리스너의 호출 인자를 확인하는 것으로 대부분의 계약을 검증할 수 있다.

## 얕은 병합의 정확한 범위

`Object.assign({}, state, next)`는 새 빈 객체에 기존 상태의 열거 가능한 자체 속성을 복사하고, 다음 후보의 속성으로 덮어쓴다. 중첩 객체를 재귀적으로 합치지 않는다. 상태가 `profile`과 `count`를 갖고 있을 때 `count`만 전달하면 기존 `profile` 참조는 유지된다. 반면 새 `profile` 객체를 전달하면 그 객체가 필드 전체를 대체한다.

기존 프로필에 이름과 역할이 있고 새 프로필에는 이름만 있다고 하자. 얕은 병합 뒤 프로필 안의 역할이 자동으로 보존되지는 않는다. 유지해야 한다면 업데이트 함수에서 기존 프로필을 펼친 뒤 이름을 바꾸어 새 중첩 객체를 만들어야 한다. 스토어는 어떤 중첩 필드를 보존해야 하는지 알 수 없다. 같은 객체 구조라도 어떤 앱에서는 “이 부분은 패치”이고 다른 앱에서는 “이 부분은 전체 교체”일 수 있기 때문이다.

또한 비교는 병합 전에 수행된다. `setState({ count: 0 })`의 후보 객체는 기존 전체 상태와 다른 참조다. 병합한 결과의 모든 필드 값이 이전과 같더라도 새 루트 객체가 만들어지고 리스너가 호출된다. “실제 값이 바뀌지 않았는데 왜 구독 콜백이 실행되지”라는 질문은 비교 시점을 보면 풀린다. Zustand의 기본 스토어는 병합 결과를 다시 깊게 비교하지 않는다.

이 동작은 `setState({})`에도 적용된다. 빈 부분 객체라도 기존 상태와 다른 참조이므로 새 루트 객체를 만들 수 있다. 변경할 필요가 없는 업데이트 함수라면 기존 상태 참조를 그대로 반환하는 방식으로 통지를 피할 수 있다. 다만 함수 안에서 기존 상태를 직접 수정한 다음 같은 참조를 반환하는 것은 전혀 다른 일이다. 그 경우 비교를 피한 것이 아니라 변경 통지 계약을 깨뜨린 것이다.

## 교체 플래그와 원시값

교체 여부를 결정하는 식에는 널 병합 연산자 `??`가 있다. `replace`가 명시되면 그 값이 우선한다. 명시되지 않았을 때만 다음 후보가 객체가 아니거나 `null`이면 교체한다. 숫자 상태를 객체 병합하면 의미 없는 결과가 되기 때문에 원시값은 자동 교체하는 것이다. `typeof null`이 `'object'`이므로 `next === null` 검사도 별도로 필요하다.

명시적인 `false`와 생략을 같은 것으로 설명해서는 안 된다. 원본은 `false`를 받으면 자동 판정 대신 병합 경로를 선택한다. 숫자 상태에 일부러 `replace: false`를 넣는 특이한 호출까지 “원시값이므로 언제나 교체된다”고 말하면 틀린다. 실습과 본문에서 자동 교체라고 할 때는 플래그를 생략한 일반적인 호출을 뜻한다. 작은 연산자 하나가 공개 동작의 조건을 바꾼다.

객체 상태에 `replace: true`를 사용하면 기존 키는 보존되지 않는다. 실행 취소에서 과거 스냅샷을 정확하게 되돌릴 때 이 성질이 필요하다. 현재 상태에 과거에 없던 필드가 생겼는데 병합으로 복원하면 그 필드가 남기 때문이다. 반면 보통의 액션에서 숫자 하나만 바꾸면서 `true`를 쓰면 다른 데이터와 액션 함수가 사라질 수 있다. 교체는 “강한 업데이트”가 아니라 “기존 객체를 합치지 말라”는 별개의 연산이다.

## 이전 상태와 초기 상태는 복제본이 아니다

리스너의 두 번째 인자인 `previous`는 갱신 직전 참조다. `getInitialState()`도 초기화 함수가 반환한 참조를 돌려준다. 둘 다 깊은 복사로 보존한 역사적 기록이 아니다. 불변 업데이트를 유지하면 이전 객체가 바뀌지 않으므로 과거 상태처럼 사용할 수 있다. 그러나 중첩 객체를 직접 수정하면 이전 상태와 현재 상태가 그 중첩 참조를 함께 가리킬 수 있다.

이 차이는 디버깅과 실행 취소에서 중요하다. 로그에 객체를 넣었다고 그 순간의 값을 영원히 저장한 것은 아니다. 이후 같은 객체를 변경하면 로그를 나중에 펼쳐 볼 때 다른 내용이 보일 수 있다. 이 부의 스토어와 history 구현은 불변 업데이트를 전제로 참조를 저장한다. 모든 값을 직렬화하거나 깊게 복제하는 비용과 의미는 도입하지 않는다.

초기 상태를 재설정(reset)할 때도 같은 원리가 적용된다. `setState(getInitialState(), true)`로 돌아갈 수 있는 이유는 초기 참조를 수정하지 않았기 때문이다. `getInitialState()`는 “초기 객체를 다시 생성해 주는 함수”가 아니다. 랜덤 값, 시각, 외부 데이터로 초기화했다면 호출할 때마다 다시 계산하지 않는다. 처음 만들어진 값을 보관한다. 서버 스냅샷을 안정적으로 읽는 3장과 저장소 복원 이전 상태를 읽는 10장에서 이 성질이 다시 등장한다.

## 원본과 나란히 읽기

원본의 변경 부분은 다음과 같다. 변수 이름과 조건의 배치는 다르지만 학습용 구현의 계산, 비교, 저장, 통지 순서가 같은 것을 확인할 수 있다.

`sources/zustand/src/vanilla.ts` [69~80행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L69-L80)

```ts
const nextState =
  typeof partial === 'function'
    ? (partial as (state: TState) => TState)(state)
    : partial
if (!Object.is(nextState, state)) {
  const previousState = state
  state =
    (replace ?? (typeof nextState !== 'object' || nextState === null))
      ? (nextState as TState)
      : Object.assign({}, state, nextState)
  listeners.forEach((listener) => listener(state, previousState))
}
```

원본은 동일 상태일 때 바깥 `if` 안으로 들어가지 않고, 우리는 조기 반환을 사용했다. 이 차이는 설명상의 선택이지 동작의 차이가 아니다. 원본의 [`subscribe` 88~92행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L88-L92)은 `Set.delete`의 결과를 반환하는 짧은 해제 함수를 만든다. 공개 타입은 반환값 없는 함수로 읽히며, 소비자에게 중요한 계약은 해당 리스너가 제거된다는 점이다. 학습용 구현은 반환값을 사용하지 않도록 블록으로 표현했다.

원본의 더 큰 차이는 타입과 공개 생성 함수에 있다. [`CreateStore` 43~51행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L43-L51)은 직접 호출과 커리된 호출을 함께 제공하고 미들웨어가 바꾼 API 타입을 반환한다. 우리의 `createStore`는 직접 호출만 제공하며 `Creator<T>`는 미들웨어 타입 목록을 추적하지 않는다. 아직 설명하지 않은 고급 타입을 끌어와 실행 원리를 가리지 않기 위한 범위 제한이다.

## 같은 입력으로 비교하기

단위 테스트에서 기대값을 적는 것만으로도 학습 구현을 확인할 수 있지만, 원본과 같다고 주장하려면 같은 입력을 원본에도 넣어야 한다. 실습 파일은 학습용 생성 함수와 실제 `zustand/vanilla` 생성 함수를 매개변수화해 같은 테스트들을 수행한다. 얕은 병합, 중첩 교체, 동일 참조, 함수형 갱신, 전체 교체, 원시값과 `null`, `NaN`과 부호 있는 0, 구독 해제를 모두 양쪽에 적용한다.

마지막 비교 테스트는 같은 명령열의 최종 상태뿐 아니라 통지 기록과 초기 상태도 반환한다.

`labs/01-zustand/02-vanilla/createStore.test.ts`

```ts
function run(makeStore: typeof createStore) {
  const store = makeStore(() => ({ count: 0, label: 'a' }))
  const changes: Array<[number, number]> = []
  const unsubscribe = store.subscribe((next, previous) => {
    changes.push([next.count, previous.count])
  })
  store.setState({ count: 2 })
  store.setState((state) => ({ count: state.count + 3 }))
  store.setState(store.getState())
  unsubscribe()
  store.setState({ count: 9, label: 'z' }, true)
  return { state: store.getState(), initial: store.getInitialState(), changes }
}
```

첫 업데이트는 0에서 2로, 다음 업데이트는 2에서 5로 간다. 같은 참조를 다시 넣는 호출은 기록을 추가하지 않는다. 해제 뒤의 전체 교체는 최종 상태를 바꾸지만 구독 기록에는 나타나지 않는다. 따라서 최종 숫자 9만 확인하는 테스트보다 변경 계약을 더 넓게 검증한다. 양쪽 결과가 같다는 확인은 이 명령열에 대한 동등성이지 모든 가능한 사용법의 동등성 증명은 아니다.

리스너가 다시 `setState`를 호출하는 재진입(reentrancy), 통지 중 새 구독자를 추가하는 경우, 리스너에서 예외가 발생하는 경우까지 제품 수준으로 다루려면 별도의 계약이 필요하다. 원본의 핵심 루프는 동기 `Set.forEach`이므로 그 언어 동작이 관찰될 수 있다. 이 장에서는 별도 큐, 오류 격리, 트랜잭션을 추가하지 않는다. 원본에 없는 보장을 학습용 구현에 덧붙이면 비교의 초점이 흐려지기 때문이다.

## 원본과의 차이

- 학습용 생성 함수는 `createStore<T>()(...)` 커리 형태와 미들웨어 mutator 타입을 제공하지 않는다. 3장과 8장에서 각각의 목적을 다룬다.
- 상태를 깊게 동결하거나 복제하지 않는다. 이전 상태와 초기 상태의 보존은 불변 업데이트에 의존한다. 이 점은 기본 원본도 같다.
- 구독자 오류 격리, 배치 큐, 변경 경로 추적을 새 기능으로 추가하지 않았다. 여기서 검증한 것은 기본 스토어의 동기 계약이다.
- 함수형 입력은 업데이트 함수로 해석한다. 함수 값 자체를 루트 상태로 다루는 별도 상자 API는 만들지 않았다.

## 정리와 연습 문제

스토어의 핵심은 값 하나와 리스너 집합이다. 그러나 쓰기 계약에는 후보 계산, 동일성 비교, 병합과 교체, 이전 상태 보존, 통지 순서라는 결정들이 들어 있다. 코드가 짧다고 결정이 적은 것은 아니다. 이제 React는 이 스토어를 읽고 변경 알림을 받을 수 있다. 다음 장에서는 스토어가 화면 갱신을 직접 수행하게 만들지 않고 React의 외부 스토어 프로토콜에 연결한다.

1. `setState({})`와 `setState((state) => state)`의 통지 횟수를 비교하라. 해답 방향은 비교가 병합 전 후보와 현재 상태 사이에서 수행된다는 사실을 테스트로 드러내는 것이다.
2. 초기 상태에 중첩 객체를 두고 그 객체를 직접 변경한 뒤 `getInitialState()`를 읽어 보라. 이어서 불변 업데이트로 같은 동작을 구현하라. 해답 방향은 초기 상태가 깊은 복사본이 아니라 보관한 참조임을 확인하는 것이다.
3. 구독자가 자신을 해제하는 테스트를 작성하라. 다음 변경에서는 호출되지 않아야 한다. 해답 방향은 해제 함수가 정확히 등록한 함수 참조를 제거하도록 유지하는 것이다.
4. 상태를 `number | null`로 선언하고 생략한 `replace`와 명시적 `false`의 차이를 런타임에서 관찰하라. 해답 방향은 `??`를 `||`로 바꾸면 계약이 어떻게 달라지는지 설명하는 것이다. 관찰한 특수 입력을 일반적인 사용 권장으로 바꾸지는 않는다.
