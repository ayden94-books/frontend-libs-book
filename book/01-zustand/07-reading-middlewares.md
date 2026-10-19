# 7장. 원본 미들웨어 읽기

## 이 장의 질문

같은 초기화 함수를 감싼다는 형태로 타입 추론, 리듀서, 선택 구독, 불변 갱신, 개발 도구 연결이라는 서로 다른 기능을 어떻게 구현할까. 이 장에서는 `combine`, `redux`, `subscribeWithSelector`, `immer`, `devtools` 순서로 원본을 읽는다. 짧은 함수부터 시작해 점차 더 많은 API를 변경하는 함수로 이동한다. 각 파일에서 바꾸는 것과 그대로 넘기는 것을 찾아내는 것이 목표다.

6장의 미들웨어는 전달받은 `set`을 감싸 원래 초기화 함수에 넘겼다. 그러나 모든 미들웨어가 set만 감싸는 것은 아니다. 초기 상태를 조립하기만 하는 함수도 있고, API에 새로운 메서드를 추가하는 함수도 있고, subscribe의 호출 형태를 늘리는 함수도 있다. 이름보다 입력, 반환값, API 대입을 따라가면 각 기능의 중심을 찾을 수 있다.

이 장의 실습은 학습용 복제품을 추가로 만들기보다 실제 미들웨어의 공개 동작을 작은 사용 예제로 확인한다. 비교 대상으로 원본을 쓴다는 의미가 아니라 원본 자체를 실행해 소스 해석이 맞는지 검증하는 것이다. 따라서 불필요하게 devtools 확장 프로그램을 설치하거나 가짜 전체 UI를 만들지 않는다. 연결 객체의 계약을 보존하는 작은 대역을 사용해 메시지 전달을 관찰한다.

## `combine`: 초기 상태를 조립하는 미들웨어

`combine`은 데이터 초기값과 추가 상태를 만드는 함수를 받아 둘을 얕게 합친 초기화 함수를 반환한다. 숫자 초기값만 보고 `set`의 입력을 추론하게 하고 액션 함수의 반환값을 나중에 결합할 수 있다. 소스의 실행부는 한 줄이다.

`sources/zustand/src/middleware/combine.ts` [11~15행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/combine.ts#L11-L15)

```ts
  initialState: T,
  create: StateCreator<T, Mps, Mcs, U>,
): StateCreator<Write<T, U>, Mps, Mcs> {
  return (...args) => Object.assign({}, initialState, (create as any)(...args))
}
```

이 함수는 별도의 구독자를 만들지 않는다. set을 감싸지도 않는다. `createStore`가 초기화 함수를 호출할 때 받은 인자들을 추가 상태 생성 함수에 전달하고, 데이터 초기값과 그 반환값을 합친다. 같은 키가 양쪽에 있으면 뒤쪽 반환값이 덮어쓴다. 타입의 `Write<T, U>`도 단순한 교차 타입 대신 앞 타입에서 겹치는 키를 빼고 뒤 타입을 합치는 형태다.

실습에서는 초기 데이터와 액션을 나눈다.

`labs/01-zustand/07-middlewares/examples.ts`

```ts
export function createCombinedCounter() {
  return createStore(combine({ count: 0 }, (set) => ({
    increment: () => set((state) => ({ count: state.count + 1 })),
  })))
}
```

액션을 실행한 뒤 숫자는 1이고 액션 함수도 여전히 상태에 있어야 한다. set의 기본 얕은 병합이 숫자 부분만 바꾸기 때문이다. `combine`이 액션을 특별한 별도 저장소에 넣는 것은 아니다. 최종 상태 객체의 속성으로 함께 들어간다. 따라서 전체 교체를 잘못 사용하면 액션도 사라질 수 있다.

원본 [고급 TypeScript 가이드 149~178행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/docs/learn/guides/advanced-typescript.md#L149-L178)은 combine의 추론 편의와 타입상의 주의점을 설명한다. 안쪽 생성 함수의 `get`은 초기 데이터 타입 중심으로 보이지만 실제 런타임 상태에는 추가 액션도 들어 있다. 이 간극 때문에 `replace: true`나 `Object.keys(get())`를 읽을 때 주의해야 한다. 반환된 스토어의 최종 타입과 내부 함수에서 보이는 타입을 같은 것으로 단정하지 않는다.

`combine`은 상태를 “만드는” 미들웨어이므로 `create<전체상태>()`로 전체 타입을 반복해서 적지 않아도 추론할 수 있다. 이것이 다른 기능을 붙이는 미들웨어와 다른 지점이다. 타입 표기를 줄이는 편의가 런타임 상태 소유권까지 바꾸지는 않는다. 여전히 `createStore` 한 번이 하나의 스토어를 만든다.

## `redux`: 액션을 상태 전이의 입력으로 만들기

리듀서(reducer)는 현재 상태와 액션(action)을 받아 다음 상태를 반환하는 함수다. Zustand의 `redux` 미들웨어는 이 계산 규칙을 기본 스토어의 set 경로에 연결한다. 별도의 Redux 스토어를 내부에 만드는 것이 아니라 기존 API에 dispatch를 추가하고 reducer 결과로 상태를 갱신한다.

실습의 액션은 더하기와 초기화 두 종류다.

`labs/01-zustand/07-middlewares/examples.ts`

```ts
export type CounterAction = { type: 'add'; amount: number } | { type: 'reset' }

export function createReducerCounter() {
  return createStore(redux(
    (state: { count: number }, action: CounterAction) => {
      return action.type === 'add'
        ? { count: state.count + action.amount }
        : { count: 0 }
    },
    { count: 0 },
  ))
}
```

`dispatch({ type: 'add', amount: 3 })`는 어떤 필드를 바꿀지 호출자가 직접 정하는 대신 의도가 담긴 액션을 전달한다. reducer가 그 의도를 상태 변화로 해석한다. 이것은 액션의 이름을 통일하고 전이를 한곳에서 읽고 싶을 때 유용한 형태다. 그러나 middleware가 액션의 업무적 의미를 검증하는 것은 아니다. 액션 타입과 reducer가 그 계약을 정의한다.

원본 [`redux.ts` 39~49행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/redux.ts#L39-L49)은 API에 dispatch를 대입한다. dispatch는 set에 업데이트 함수를 넘기며 현재 상태와 액션으로 reducer를 호출한다. 두 번째 인자는 `false`이고 세 번째 인자는 액션이다. 기본 set은 추가 메타데이터를 사용하지 않지만 devtools 래퍼는 그 액션을 기록할 수 있다.

dispatch가 액션 자체를 반환한다는 점도 원본의 계약이다. 실습은 반환값이 입력 액션과 같은 참조인지 확인한다. 동시에 `store.dispatch`와 `store.getState().dispatch` 두 경로를 실행한다. 원본은 상태 쪽 dispatch가 API dispatch를 호출하게 만들어 두 경로를 연결한다. API dispatch가 다른 미들웨어에 의해 바뀌어도 상태 쪽 함수가 그 최신 API를 경유할 수 있는 구조다.

`dispatchFromDevtools`라는 표식은 devtools가 도구에서 받은 액션을 dispatch할 수 있는지 판단하는 데 사용된다. 이 값만 추가한다고 dispatch가 생기는 것은 아니다. 원본 devtools는 표식과 함수의 존재를 함께 확인한다. 런타임에 API를 확장하고 타입에도 새 메서드를 알려야 한다는 점에서 `redux`는 8장의 mutator 설명으로 이어지는 좋은 사례다.

## `subscribeWithSelector`: React 밖의 선택 구독

4장에서 선택자는 React 컴포넌트가 어떤 스냅샷을 관찰할지 정했다. `subscribeWithSelector`는 명령형 구독 API에도 비슷한 선택을 추가한다. 숫자가 바뀔 때만 외부 장치에 알리거나, 특정 상태 조합의 변화를 로깅하고 싶을 때 사용할 수 있다. React 훅의 구현을 바꾸는 것이 아니라 `api.subscribe`의 호출 형태를 확장한다.

`labs/01-zustand/07-middlewares/examples.ts`

```ts
export function createSelectedCounter() {
  return createStore(subscribeWithSelector(() => ({ count: 0, noise: 0 })))
}
```

생성된 스토어에는 기존의 전체 상태 리스너 구독과 선택자-리스너 구독이 함께 있다. 원본은 두 번째 리스너 인자가 있는지 보고 두 호출을 구별한다. 선택자가 있으면 등록 순간의 선택 결과를 `currentSlice`로 기억하고, 이후 전체 상태 통지가 올 때 새 선택 결과를 계산한다. 기본 비교는 `Object.is`다.

`sources/zustand/src/middleware/subscribeWithSelector.ts` [53~65행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/subscribeWithSelector.ts#L53-L65)

```ts
if (optListener) {
  const equalityFn = options?.equalityFn || Object.is
  let currentSlice = selector(api.getState())
  listener = (state) => {
    const nextSlice = selector(state)
    if (!equalityFn(currentSlice, nextSlice)) {
      const previousSlice = currentSlice
      optListener((currentSlice = nextSlice), previousSlice)
    }
  }
  if (options?.fireImmediately) {
    optListener(currentSlice, currentSlice)
```

비교 결과가 같으면 `currentSlice`도 바꾸지 않는다는 점이 중요하다. 다음 비교의 기준은 바로 전 원시 업데이트 결과가 아니라 마지막으로 채택한 선택 결과다. 실습은 차이가 1보다 작으면 같은 것으로 보는 비교 함수를 사용한다. 0에서 0.5로 바뀔 때는 통지하지 않고, 이어서 1이 되면 0과 1을 비교해 통지한다. 매 업데이트마다 기준을 0.5로 바꾸는 구현이었다면 다른 결과가 나온다.

이런 사용자 비교는 일반적인 동등 관계가 아닐 수도 있다. 근사 비교는 작은 변화들을 무시하는 용도로 쓸 수 있지만 대칭성이나 추이성을 직관적으로 가정하면 예상과 다른 통지를 만들 수 있다. 원본 [바닐라 subscribe 테스트 89~118행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/tests/vanilla/subscribe.test.tsx#L89-L118)도 누적 비교 기준을 확인한다. 비교 함수가 참을 반환했을 때 무엇을 보존하는지까지 이해해야 한다.

`fireImmediately`는 등록 순간에 현재 선택값을 새 값과 이전 값 양쪽 인자로 전달한다. 아직 실제 변화가 일어나지 않았으므로 둘이 같다. 이후에는 선택값이 바뀌는 경우만 통지한다. 실습은 즉시 통지, 무관한 필드 갱신, 관심 필드 갱신, 구독 해제를 한 흐름으로 검증해 `[[0, 0], [2, 0]]`이라는 호출 기록을 확인한다.

원본의 전체 상태 구독은 여전히 유지된다. `subscribeWithSelector`를 붙였다고 모든 구독이 선택자 형태로 강제되는 것은 아니다. 기존 subscribe를 보관해 마지막에 실제 리스너를 등록하므로 해제 계약도 바닐라 스토어를 따른다. API를 확장하면서 기존 호출을 보존하는 전형적인 래퍼다.

## `immer`: 변경 문법을 다음 상태 계산으로 바꾸기

기본 set은 다음 상태나 부분 상태를 반환하는 업데이트 함수를 받는다. 중첩 구조가 깊어지면 새 객체를 여러 단계 만들어야 할 수 있다. `immer` 미들웨어는 함수형 입력을 Immer의 `produce`로 바꿔 draft를 수정하는 문법을 다음 불변 상태 계산으로 연결한다. 스토어가 직접 변경된 객체를 허용하도록 바뀐다고 설명하면 틀린다. draft에 대한 변경을 새 상태로 계산하는 단계가 추가된다.

`labs/01-zustand/07-middlewares/examples.ts`

```ts
type NestedCounter = { profile: { visits: number }; visit: () => void }

export function createImmerCounter() {
  return createStore<NestedCounter>()(immer((set) => ({
    profile: { visits: 0 },
    visit: () => set((draft) => { draft.profile.visits += 1 }),
  })))
}
```

실습은 visit 이전의 `profile` 참조를 잡아 둔 뒤 방문 수를 늘린다. 새 프로필은 1이지만 이전 프로필은 0이어야 하고 두 참조는 달라야 한다. 숫자만 확인하면 기존 객체를 직접 변경한 구현도 통과할 수 있다. 이전 스냅샷의 보존을 함께 확인해야 불변 업데이트 계약을 검증한다.

원본 [`immer.ts` 73~85행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/immer.ts#L73-L85)은 입력이 함수일 때만 `produce`를 적용한다. 객체 입력은 그대로 통과한다. 결과를 전달받은 set에 넘기고, `replace` 뒤의 추가 인자도 전달한다. 마지막에는 새 `store.setState`를 초기화 함수에 넘겨 내부 액션과 외부 API가 같은 변환을 사용하게 한다.

이 파일에서 Immer 자체의 proxy 알고리즘을 설명하려고 벗어나지는 않는다. 이 부의 근거는 Zustand가 Immer의 `produce`를 호출하는 어댑터 경계와 그 경계의 테스트다. 원본 [`tests/immer.test.tsx` 1~75행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/tests/immer.test.tsx#L1-L75)은 함수 입력, 객체 입력, 전체 교체, 중첩 이전 상태 보존, 바닐라 사용을 각각 확인한다. 외부 라이브러리 내부의 모든 동작을 이 파일만 보고 주장하지 않는다.

타입도 바뀐다. 업데이트 함수의 인자가 `Draft<T>`이고 반환값이 `void`인 형태를 허용해야 한다. 단순히 런타임 set을 바꾸고 공개 타입은 그대로 두면 `draft.profile.visits += 1`처럼 아무 객체도 반환하지 않는 함수가 타입 검사에서 거부된다. 이 런타임 변화가 8장의 `StoreMutators`와 연결된다.

## `devtools`: 연결이 없는 경우부터 읽기

devtools 파일은 앞선 미들웨어보다 길다. 모든 메시지 분기를 한 번에 외우려 하지 말고 확장 프로그램이 없는 경로부터 읽는다. 원본 [`devtools.ts` 198~210행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/devtools.ts#L198-L210)은 활성화 조건과 브라우저 확장 연결자를 확인한다. `window` 접근이 실패할 수 있는 경우를 try/catch로 감싸며 연결자가 없으면 원래 초기화 함수를 그대로 실행한다.

따라서 개발 도구가 설치되어 있지 않다고 기본 상태 관리가 실패하지 않는다. 우리 실습도 확장 전역 속성을 제거한 뒤 액션이 정상적으로 숫자를 증가시키는지 확인한다. 원본 [확장 미설치 테스트 147~170행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/tests/devtools.test.tsx#L147-L170) 역시 생성이 예외를 내지 않고 경고도 하지 않는 경로를 검사한다. devtools는 상태 기능의 필수 서버가 아니라 선택적 관찰 계층이다.

연결이 없는 경로에서는 미들웨어가 추가할 수 있는 모든 런타임 속성이 실제로 생긴다고 가정하면 안 된다. 파일은 연결자 검사에서 일찍 반환한다. 타입이 확장 API를 표현하더라도 특정 환경 분기의 실제 대입 위치는 따로 읽어야 한다. 실습에서 `cleanup`을 호출하는 경우는 가짜 연결이 설치된 경우로 제한한다.

## 연결 뒤의 쓰기 경로와 액션 이름

연결자가 있으면 [`extractConnectionInformation` 131~155행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/devtools.ts#L131-L155)에서 연결 정보를 얻는다. `store` 옵션이 없으면 일반 연결을 만들고, 있으면 이름에 연결된 여러 store 정보를 추적한다. 이 장은 하나의 스토어 연결만 실행하지만 원본이 여러 스토어 상태를 모아 보내는 분기를 갖는다는 사실을 소스에서 확인한다.

그다음 `api.setState`가 교체된다. 새 메서드는 먼저 실제 상태를 바꾸고 기록 중일 때 액션과 현재 상태를 연결에 보낸다. [`216~245행`](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/devtools.ts#L216-L245)을 보면 세 번째 인자가 문자열이면 `{ type: 문자열 }`로 바꾸고, 객체이면 그 액션 객체를 사용한다. 인자가 없으면 설정한 `anonymousActionType`, 호출 스택에서 찾은 이름, `'anonymous'` 순서로 이름을 선택한다.

이 버전에서 “이름을 주지 않으면 항상 anonymous”라고 설명하면 부정확하다. 호출 스택에서 이름을 찾는 코드가 있기 때문이다. [`findCallerName` 174~186행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/devtools.ts#L174-L186)은 `api.setState` 줄 다음의 호출자 정보를 찾는다. 환경에 따라 스택 형식이 달라질 수 있으므로 실습에서는 자동 추론된 특정 문자열을 단언하지 않는다. 명시적 이름과 설정된 fallback을 검증한다.

`labs/01-zustand/07-middlewares/examples.ts`

```ts
export function createDebugCounter() {
  return createStore<{ count: number; increment: () => void }>()(
    devtools(immer((set) => ({
      count: 0,
      increment: () => set((draft) => { draft.count += 1 }, false, 'counter/increment'),
    })), { name: 'book-counter', enabled: true, anonymousActionType: 'external' }),
  )
}
```

여기서 액션 이름은 상태 객체의 필드가 아니다. set의 세 번째 인자로 전달되는 메타데이터다. 상태가 숫자 1이 되었다는 결과와 사용자가 증가 동작을 수행했다는 의도를 함께 개발 도구에 보낼 수 있다. 원본의 redux 미들웨어가 액션 전체를 세 번째 인자로 넘긴 이유도 같은 연결이다.

## 실제 확장 없이 연결 계약 검증하기

테스트는 `window.__REDUX_DEVTOOLS_EXTENSION__`에 `connect`를 가진 작은 객체를 설치한다. `connect`는 `init`, `send`, `subscribe`, `unsubscribe` 메서드를 가진 연결 객체를 반환한다. 원본이 실제로 이 메서드를 호출하므로 가짜 함수로 스토어 동작 자체를 지우지 않는다. 경계 바깥의 브라우저 확장 UI만 실행하지 않는 것이다.

스토어를 만든 뒤 초기 상태가 `init`에 전달되는지 확인하고, 증가 액션과 외부 `setState`를 호출한다. 전자는 `counter/increment`, 후자는 설정한 `external`이라는 이름으로 전송되어야 한다. 전송된 상태도 최종 숫자 5인지 확인한다. 마지막으로 `store.devtools.cleanup()`이 연결의 unsubscribe를 호출하는지 검증한다.

원본 [`cleanup` 246~256행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/devtools.ts#L246-L256)은 연결의 해제 기능이 있으면 호출하고 추적 목록에서도 스토어를 제거한다. 실습은 그중 단일 연결의 해제를 검증한다. 확장 프로그램의 UI 표시, 실제 브라우저 프로토콜 호환성, 여러 스토어 연결의 모든 조합까지 실행했다고 주장하지 않는다.

테스트 뒤에는 확장 전역 속성을 원래 descriptor로 복원하거나 제거한다. 전역 대역이 다음 테스트에 남으면 “확장 없음” 테스트가 순서에 따라 달라질 수 있다. 상태 스토어뿐 아니라 테스트가 변경한 환경도 소유 범위에 맞게 정리해야 한다는 5장의 원칙이 여기에도 적용된다.

## 개발 도구에서 돌아오는 메시지

devtools는 상태를 밖으로 보내기만 하지 않는다. [`ACTION`과 `DISPATCH` 분기 307~419행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/devtools.ts#L307-L419)은 도구에서 전달된 메시지를 처리한다. 상태 교체, reset, rollback, 특정 상태로 이동, 가져온 기록 적용, 기록 일시 정지 등 메시지 종류에 따라 다른 동작을 한다.

이때 도구에서 상태를 되돌린 동작을 다시 도구에 새 사용자 액션처럼 보내면 순환 기록이 생길 수 있다. 원본의 [`setStateFromDevtools` 258~263행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/devtools.ts#L258-L263)은 기록 플래그를 잠시 끄고 전달받은 set을 실행한 뒤 복구한다. 6장의 undo가 자기 history 래퍼를 우회한 것과 비슷한 문제를 다른 형태로 해결한다.

메시지를 처리하는 코드가 길다고 그 모든 분기를 이 장의 최소 실습에 복제할 필요는 없다. 중요한 설계는 외부 명령이 상태 쓰기 경로로 다시 들어온다는 것, 그리고 그 경로의 기록을 제어해야 한다는 것이다. 전체 확장 동작을 구현하지 않은 가짜 연결 테스트는 상태 전송과 해제까지만 증명한다. 나머지는 읽은 원본의 분기로 범위를 표시한다.

## 순서 권고를 소스로 확인하기

원본 [고급 TypeScript 가이드 225~228행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/docs/learn/guides/advanced-typescript.md#L225-L228)은 devtools를 가능한 마지막, 코드상 바깥쪽에 배치하도록 권고하며 `devtools(immer(...))`를 예로 든다. 이유는 devtools가 setState에 추가하는 타입 정보가 다른 setState 변경 미들웨어를 거치며 손실될 수 있기 때문이다. 단순히 “로그가 더 잘 찍힌다”는 막연한 설명과 다르다.

우리 실습은 그 권고에 맞춘 순서를 사용하고 draft 업데이트와 세 번째 액션 이름이 함께 타입 검사되고 전송되는지 확인한다. 이것이 모든 미들웨어의 유일한 정답 순서라는 뜻은 아니다. 6장에서 본 것처럼 기능마다 어떤 내부 경로를 관찰할지에 따라 순서가 의미를 바꾼다. 원본의 구체적인 권고를 해당 조합에 적용하고 다른 조합은 각 API 변경 지점을 읽어야 한다.

합성 순서를 판단할 때 세 질문을 적으면 좋다. 초기화 함수가 받는 set은 어떤 기능을 갖는가. 공개 API의 마지막 setState는 누가 대입했는가. 내부 복원이나 dispatch는 어느 저장된 함수 참조를 호출하는가. 이 세 경로가 일치하지 않을 수 있다는 사실을 알면 미들웨어 이름을 순서대로 읽는 것보다 정확한 그림을 만들 수 있다.

## 원본과 실습의 범위 차이

- combine, redux, 선택 구독, Immer는 원본 미들웨어를 직접 사용하고 핵심 공개 동작을 테스트했다. 축약된 복제품으로 원본의 전체 동작을 대체하지 않았다.
- devtools는 연결 부재, 단일 가짜 연결, 이름 전송, 현재 상태 전송, 해제를 실행했다. 실제 브라우저 확장 UI와 모든 수신 메시지는 실행 범위 밖이다.
- 자동 액션 이름은 소스에서 읽되 환경별 스택 문자열을 실습의 고정 기대값으로 사용하지 않았다.
- 미들웨어의 추가 타입 계약은 사용 예제의 타입 검사로 확인하고 세부 구조는 다음 장에서 설명한다.

## 정리와 연습 문제

combine은 상태를 조립하고 redux는 dispatch를 추가한다. subscribeWithSelector는 구독을 좁히고 immer는 함수형 업데이트의 문법을 바꾼다. devtools는 쓰기 경로와 외부 연결을 함께 관리한다. 모두 초기화 함수를 조합하지만 바꾸는 API와 보존해야 하는 타입이 다르다. 다음 장에서는 그 차이를 타입 수준에서 전달하는 구조를 읽는다.

1. 선택 구독의 `fireImmediately`를 끄고 같은 명령열의 호출 기록을 비교하라. 해답 방향은 등록 시 통지와 실제 변경 통지를 분리하는 것이다.
2. reducer에 감소 액션을 추가하고 API dispatch와 상태 dispatch가 같은 결과를 내는지 확인하라. 해답 방향은 하나의 reducer를 양쪽 경로가 공유하도록 유지하는 것이다.
3. devtools의 가짜 연결에 문자열 이름 대신 객체 액션을 전달하라. 해답 방향은 type 외의 메타데이터도 전송되는지 확인하는 것이다.
4. combine 상태를 전체 교체할 때 액션이 사라질 수 있는 이유를 설명하라. 해답 방향은 최종 런타임 객체와 안쪽 초기 데이터 타입의 차이를 함께 읽는 것이다.
