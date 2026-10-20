# 2장. 100줄짜리 파일 하나

Zustand를 처음 설치하면 스토어의 본체는 얼마나 클 것이라고 예상하게 될까요? 전역 상태 관리 라이브러리라고 하니 무언가 거대한 것이 들어 있으리라 생각하기 쉽지만, 정작 스토어의 본체인 `src/vanilla.ts`를 열어 보면 파일 전체가 100줄입니다. 그중 절반 가까이는 타입 선언이고, 실제로 실행되는 코드는 40줄이 채 되지 않습니다. 리듀서도, 액션 타입도, 미들웨어 체인도 이 파일에는 없습니다.

처음에는 이 짧음이 단순함으로 보일 수 있습니다. 그런데 한 줄씩 읽어 내려가면 짧다는 말만으로 설명하기 어려운 선택들이 드러납니다. 이 40줄은 짧게 쓴 코드가 아니라, 무엇을 넣지 않을지를 아주 신중하게 고른 코드입니다. 이 장에서는 그 파일을 위에서부터 끝까지 함께 읽어 보려고 합니다. 각 줄이 왜 그렇게 생겼는지, 그리고 그 선택에서 우리가 무엇을 배울 수 있는지를 살펴보겠습니다.

> 이 책은 Zustand 5.0.15를 기준으로 합니다. 이 장에 나오는 원본 코드는 모두 태그 `v5.0.15`(`2115efb`)의 `src/vanilla.ts`에서 가져왔습니다.

## 스토어가 하는 일은 네 가지뿐입니다

파일을 열면 가장 먼저 스토어의 모양을 정의하는 인터페이스가 나옵니다. 이 인터페이스가 Zustand 스토어가 바깥 세상에 약속하는 전부입니다.

```ts
// =======================
// 예제 2.1: StoreApi 인터페이스 (src/vanilla.ts 9~14행)
// =======================
export interface StoreApi<T> {
  setState: SetStateInternal<T>
  getState: () => T
  getInitialState: () => T
  subscribe: (listener: (state: T, prevState: T) => void) => () => void
}
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L9-L14)

상태를 바꾸고(`setState`), 읽고(`getState`), 처음 상태를 읽고(`getInitialState`), 바뀌면 알려 달라고 등록하는(`subscribe`) 것. 이 네 가지가 전부입니다. 여기서 눈여겨볼 점은 이 인터페이스 어디에도 리액트가 등장하지 않는다는 사실입니다. 이 파일의 이름이 `vanilla.ts`인 이유도 여기에 있습니다. 스토어 자체는 순수한 자바스크립트 객체이고, 리액트와의 연결은 다음 장에서 볼 `src/react.ts`가 따로 맡습니다.

이렇게 나누어 두었기 때문에 Zustand 스토어는 리액트 컴포넌트 바깥에서도 그대로 쓸 수 있습니다. 웹소켓 메시지를 받는 서비스 코드에서 `store.setState`를 호출할 수도 있고, 테스트에서는 리액트를 렌더링하지 않고 스토어만 만들어 동작을 확인할 수도 있습니다. 실제로 Zustand 저장소의 `tests/vanilla/basic.test.ts`는 파일 맨 위에서 `vi.mock('react', () => ({}))`로 리액트를 아예 빈 객체로 바꿔 놓고 스토어를 테스트합니다. 리액트가 없어도 스토어가 동작한다는 것을 테스트 자체가 보증하는 셈입니다.

`subscribe`의 리스너가 `state` 하나가 아니라 `(state, prevState)` 두 개를 받는다는 점도 기억해 두면 좋습니다. 이 두 번째 인자가 왜 필요한지는 잠시 뒤 `setState`의 내부를 볼 때 분명해집니다.

## 상태는 어디에 있을까요

이제 실제 구현인 `createStoreImpl`을 볼 차례입니다. 함수의 첫머리는 이렇게 시작합니다.

```ts
// =======================
// 예제 2.2: 상태와 구독자를 담는 지역 변수 (src/vanilla.ts 60~64행)
// =======================
const createStoreImpl: CreateStoreImpl = (createState) => {
  type TState = ReturnType<typeof createState>
  type Listener = (state: TState, prevState: TState) => void
  let state: TState
  const listeners: Set<Listener> = new Set()
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L60-L64)

상태는 `let state`라는 지역 변수 하나에, 구독자는 `listeners`라는 `Set` 하나에 들어 있습니다. 클래스도 없고 `this`도 없습니다. 바깥에서 이 변수에 직접 접근할 방법은 없으며, 오직 이 함수 안에서 만들어진 `setState`, `getState` 같은 함수들만 이 변수를 읽고 쓸 수 있습니다. 자바스크립트의 **클로저(closure)**가 그대로 캡슐화 장치가 된 것입니다.

이 구조에서 한 가지 중요한 사실을 알 수 있습니다. `createStore`를 호출할 때마다 새로운 `state`와 새로운 `listeners`가 만들어진다는 것입니다. 1장에서 "전역 상태 라이브러리를 쓴다고 해서 상태가 전역이 되는 것은 아니다"라고 이야기했는데, 그 말의 근거가 바로 이 네 줄입니다. Zustand에는 프로그램 전체에 하나뿐인 저장소 같은 것이 없습니다. 모듈 최상위에서 `create`를 한 번 호출해 export하면 그 스토어가 사실상 전역처럼 쓰일 뿐이고, 컴포넌트마다 호출하면 컴포넌트마다 독립된 스토어가 생깁니다. 전역이냐 아니냐는 라이브러리가 아니라 우리가 함수를 어디서 몇 번 부르느냐가 정합니다. 5장에서 서버 사이드 렌더링을 다룰 때 이 사실이 결정적으로 중요해집니다.

## setState: 12줄에 담긴 결정들

이 파일의 심장은 `setState`입니다. 고작 12줄이지만, Zustand의 동작 방식 대부분이 여기서 정해집니다.

```ts
// =======================
// 예제 2.3: setState 전체 (src/vanilla.ts 66~81행)
// =======================
  const setState: StoreApi<TState>['setState'] = (partial, replace) => {
    // TODO: Remove type assertion once https://github.com/microsoft/TypeScript/issues/37663 is resolved
    // https://github.com/microsoft/TypeScript/issues/37663#issuecomment-759728342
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
  }
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L66-L81)

이 코드는 네 단계로 읽을 수 있습니다. 먼저 다음 상태를 계산하고, 바뀌었는지 비교하고, 병합할지 교체할지 정하고, 마지막으로 구독자들에게 알립니다. 하나씩 살펴보겠습니다.

### 함수를 넘기면 왜 실행할까요

첫 단계에서 `setState`는 인자가 함수인지 확인합니다. 함수라면 현재 상태를 넣어 실행하고, 그 결과를 다음 상태로 씁니다. 리액트의 `setState((prev) => prev + 1)`와 똑같은 모양이라 익숙할 것입니다.

이 방식이 필요한 이유는 액션 안에서 상태를 연달아 바꾸는 경우를 생각해 보면 알 수 있습니다. `set({ count: get().count + 1 })`처럼 쓰면 `get()`을 호출하는 시점의 값을 기준으로 계산합니다. 반면 `set((state) => ({ count: state.count + 1 }))`로 쓰면 `setState`가 실행되는 바로 그 순간의 `state`를 받습니다. 리스너 안에서 다시 상태를 바꾸는 경우처럼 실행 순서가 얽힐수록 이 차이가 커집니다.

그런데 이 결정에는 대가가 하나 있습니다. **함수 자체를 상태로 저장할 수 없다**는 것입니다. 상태를 `() => 'first'` 같은 함수로 두고 싶어서 `setState(() => 'second')`를 호출하면, Zustand는 그 함수를 저장하지 않고 실행해 버립니다. 그 결과 상태는 함수가 아니라 문자열 `'second'`가 됩니다. 함수를 상태로 꼭 저장하고 싶다면 `{ handler: fn }`처럼 객체로 한 번 감싸야 합니다. 리액트의 `useState`도 똑같은 제약을 가지고 있습니다. "값 또는 값을 만드는 함수"를 하나의 인자로 받는 API라면 피할 수 없는 선택인 셈입니다.

맨 위의 TODO 주석도 이 문제와 연결되어 있습니다. 주석이 가리키는 [타입스크립트 이슈 #37663](https://github.com/microsoft/TypeScript/issues/37663)은 `T | (() => T)` 같은 타입에서 `typeof x === 'function'`으로 분기해도 타입스크립트가 `x`를 호출 가능한 타입으로 좁혀 주지 않는 문제를 다룹니다. 타입스크립트 입장에서는 `T` 자체가 함수일 수도 있으니 안전하게 호출할 수 있다고 단정할 수 없는 것입니다. 바로 위에서 본 "함수를 상태로 저장할 수 없다"는 문제를 타입 시스템도 똑같이 고민하고 있었던 셈입니다. 그래서 원본은 `partial as (state: TState) => TState`로 타입을 직접 단언했고, 그 단언을 언젠가 지우겠다는 기록을 주석으로 남겨 두었습니다.

### 무엇을 "바뀌었다"고 볼까요

다음 상태를 계산하고 나면 `Object.is(nextState, state)`로 비교합니다. 같으면 아무것도 하지 않고 함수를 끝냅니다. 상태도 바꾸지 않고 구독자에게 알리지도 않습니다.

여기서 고른 비교 방법이 `===`가 아니라 `Object.is`라는 점이 흥미롭습니다. 두 연산자는 딱 두 경우에서 결과가 다릅니다. `NaN === NaN`은 `false`지만 `Object.is(NaN, NaN)`은 `true`입니다. 반대로 `0 === -0`은 `true`지만 `Object.is(0, -0)`은 `false`입니다. 만약 `===`를 썼다면 상태가 `NaN`인 스토어는 `setState(NaN)`을 호출할 때마다 매번 "바뀌었다"고 판단해 구독자를 깨웠을 것입니다. 원본 테스트에 `both NaN should not update`라는 테스트가 따로 있는 것도 이 경우를 지키기 위해서입니다. 리액트 역시 상태 비교에 `Object.is`를 쓰기 때문에, 이 선택은 다음 장에서 스토어를 리액트에 연결할 때 두 세계의 "같다"는 기준을 일치시켜 주기도 합니다.

더 중요한 점은 이 비교가 **참조 비교**라는 사실입니다. Zustand는 객체 안의 값을 하나하나 비교하지 않습니다. 그래서 다음 두 호출은 결과가 정반대입니다.

```ts
// =======================
// 예제 2.4: 같은 참조와 같은 값의 차이
// labs/01-zustand/02-vanilla/reading-vanilla.test.ts
// =======================
  it('같은 참조를 넣으면 알리지 않고, 같은 값의 새 객체를 넣으면 알린다', () => {
    const store = createStore(() => ({ count: 0 }))
    const listener = vi.fn()
    store.subscribe(listener)

    store.setState(store.getState())
    expect(listener).not.toHaveBeenCalled()

    store.setState({ count: 0 })
    expect(listener).toHaveBeenCalledTimes(1)
  })
```

이 테스트는 실제 `zustand/vanilla`를 불러와 실행합니다. `store.getState()`가 돌려준 객체를 그대로 다시 넣으면 참조가 같으니 아무 일도 일어나지 않습니다. 하지만 `{ count: 0 }`을 넣으면, 내용은 똑같아도 새로 만든 객체이므로 Zustand는 상태가 바뀌었다고 판단하고 구독자를 깨웁니다.

이 방식이 비효율적으로 보일 수도 있습니다. 내용이 같으면 알리지 않는 편이 더 똑똑하지 않을까요? 하지만 깊은 비교에는 비용이 듭니다. 상태가 커질수록 매번 객체 전체를 훑어야 하고, 순환 참조나 `Map`, `Date` 같은 값을 어떻게 비교할지도 정해야 합니다. Zustand는 그 비용을 `setState`에서 치르는 대신, "무엇이 바뀌었는지는 각 구독자가 필요한 만큼만 비교한다"는 쪽을 택했습니다. 4장에서 볼 셀렉터와 `useShallow`가 바로 그 몫을 맡습니다. 스토어는 빠르고 단순하게 "새 참조가 들어왔다"는 사실만 알리고, 세밀한 판단은 바깥에 맡기는 구조입니다.

### 병합할까요, 교체할까요

바뀌었다고 판단하면 이제 새 상태를 만듭니다. 이 부분의 조건식은 한 줄이지만 꽤 많은 것을 담고 있습니다.

```ts
state =
  (replace ?? (typeof nextState !== 'object' || nextState === null))
    ? (nextState as TState)
    : Object.assign({}, state, nextState)
```

먼저 `replace`를 명시적으로 넘겼다면 그 값을 따릅니다. `true`면 통째로 교체하고 `false`면 병합합니다. 넘기지 않았다면 `nextState`의 모양을 보고 정합니다. 객체가 아니거나 `null`이면 교체하고, 객체면 병합합니다. 상태가 숫자 하나인 스토어에서 `setState(5)`를 호출했을 때 숫자와 이전 상태를 병합하려 들지 않는 것도, `setState(null)`이 상태를 `null`로 바꿀 수 있는 것도 이 기본값 덕분입니다.

병합은 `Object.assign({}, state, nextState)`로 이루어집니다. 빈 객체 `{}`에 이전 상태를 복사하고, 그 위에 새 값을 덮어씁니다. 여기서 두 가지 성질이 나옵니다.

첫째, **얕은 병합(shallow merge)**입니다. 최상위 키만 합칩니다. `{ profile: { name, role } }` 상태에 `setState({ profile: { name: 'Lin' } })`를 호출하면 `role`이 살아남지 않고 `profile` 객체 전체가 새 객체로 바뀝니다. 중첩 객체 안의 일부만 바꾸고 싶다면 `set((state) => ({ profile: { ...state.profile, name: 'Lin' } }))`처럼 직접 펼쳐 써야 합니다. 이것이 번거롭게 느껴질 때 쓰는 것이 7장에서 볼 `immer` 미들웨어입니다.

둘째, **항상 새 객체를 만듭니다**. 이전 상태를 고치지 않고 새 객체에 복사합니다. 이 성질이 왜 중요한지는 반대의 경우를 보면 분명해집니다. 다음은 상태 객체를 제자리에서 고치는 저장소입니다. 비교를 위해 일부러 이렇게 만들었습니다.

```ts
// =======================
// 예제 2.5: 상태를 제자리에서 고치는 저장소 (비교용)
// labs/01-zustand/02-vanilla/mutatingStore.ts
// =======================
type Listener<T> = (state: T, previousState: T) => void

export function createMutatingStore<T extends object>(initial: T) {
  const state = initial
  const listeners = new Set<Listener<T>>()

  return {
    getState: () => state,
    setState(partial: Partial<T>) {
      const previousState = state
      Object.assign(state, partial)
      listeners.forEach((listener) => listener(state, previousState))
    },
    subscribe(listener: Listener<T>) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
  }
}
```

겉보기에는 Zustand와 거의 같고, `previousState`도 꼬박꼬박 넘겨줍니다. 하지만 `Object.assign(state, partial)`이 `state` 자체를 고치기 때문에, `previousState`와 `state`는 언제나 **같은 객체**를 가리킵니다. 구독자가 "이전 값과 비교해 바뀐 부분만 처리하겠다"고 마음먹어도 비교할 방법이 없습니다. 둘을 `Object.is`로 비교하면 항상 같다고 나옵니다. 예제 파일의 마지막 테스트가 바로 이 상황을 확인합니다.

이제 `subscribe`의 리스너가 왜 `prevState`를 받는지 이해할 수 있습니다. Zustand는 상태를 고치지 않고 늘 새 객체를 만들기 때문에, 이전 상태 객체가 그대로 보존됩니다. 그래서 구독자에게 "이전에는 이랬고 지금은 이렇다"를 함께 건넬 수 있는 것입니다. 바로 앞의 `Object.is` 비교도 마찬가지입니다. 상태를 고치는 저장소에서는 참조가 절대 바뀌지 않으니 참조 비교 자체가 의미를 잃습니다. **불변 갱신(immutable update)**은 취향의 문제가 아니라, 이 파일의 다른 모든 결정이 기대고 있는 전제인 셈입니다.

### 한 가지 의외의 경우

조건식을 꼼꼼히 읽으면 조금 의외인 경우도 하나 보입니다. `replace`에 `false`를 명시하고 원시값을 넘기면 어떻게 될까요? `replace ?? ...`에서 `false`는 `null`이나 `undefined`가 아니므로 그대로 쓰이고, 조건 전체가 `false`가 되어 병합 쪽으로 갑니다. 그러면 `Object.assign({}, state, 5)`가 실행되는데, `Object.assign`은 원시값 소스를 그냥 무시합니다. 결과적으로 상태는 `5`가 아니라 **이전 상태를 복사한 새 객체**가 됩니다. 값은 그대로인데 참조만 바뀌었으니, 구독자는 아무것도 바뀌지 않은 상태로 깨어납니다.

평소에 이렇게 호출할 일은 거의 없고, 타입스크립트도 `replace: false`일 때 원시값을 넘기지 못하게 막아 줍니다. 그래도 이 경우를 알아 두면 `replace`의 의미를 정확히 이해할 수 있습니다. `replace`는 "알아서 판단해 달라"는 기본값을 덮어쓰는 스위치이고, 스위치를 직접 켜고 끄는 순간 그 판단은 호출한 사람의 책임이 됩니다.

### 알림은 동기적으로, 순서대로

마지막으로 `listeners.forEach((listener) => listener(state, previousState))`가 구독자들을 깨웁니다. 큐도 없고 `Promise`도 없습니다. `setState`가 반환되기 전에 모든 리스너가 이미 실행을 마친 상태입니다.

동기 알림의 장점은 예측 가능성입니다. `setState` 바로 다음 줄에서 `getState()`를 호출하면 반드시 새 값이 나오고, 구독자들도 모두 새 값을 본 뒤입니다. "언젠가 반영될 것"을 기다릴 필요가 없습니다.

대신 리스너 안에서 다시 `setState`를 호출하면 흥미로운 일이 벌어집니다. 구독자가 둘 있고, 첫 번째 구독자가 `count`가 1이 되면 다시 2로 바꾼다고 해 봅시다. `setState({ count: 1 })`을 호출하면 첫 번째 구독자가 실행되어 그 안에서 `setState({ count: 2 })`가 호출됩니다. 이 안쪽 `setState`도 동기적으로 모든 구독자를 깨우므로, 두 번째 구독자는 먼저 `(2, 1)`을 받습니다. 안쪽 호출이 끝나고 바깥쪽 `forEach`로 돌아오면 두 번째 구독자가 한 번 더 호출되는데, 이때 받는 값은 `(2, 0)`입니다. `state`는 이미 2가 되었지만, `previousState`는 바깥쪽 호출이 만들어 둔 지역 변수라 여전히 0이기 때문입니다.

```ts
// =======================
// 예제 2.6: 리스너 안에서 다시 setState를 호출할 때
// labs/01-zustand/02-vanilla/reading-vanilla.test.ts
// =======================
  it('리스너 안에서 다시 setState하면, 뒤의 리스너는 최신 state와 바깥 호출의 previousState를 함께 받는다', () => {
    const store = createStore(() => ({ count: 0 }))
    const calls: Array<[number, number]> = []

    store.subscribe((state) => {
      if (state.count === 1) store.setState({ count: 2 })
    })
    store.subscribe((state, previous) => {
      calls.push([state.count, previous.count])
    })

    store.setState({ count: 1 })

    expect(calls).toEqual([
      [2, 1],
      [2, 0],
    ])
  })
```

두 번째 구독자는 `count`가 1이었던 순간을 한 번도 보지 못했습니다. `(1, 0)`이라는 알림은 오지 않고, 같은 최종 상태를 두 번 받았을 뿐입니다. Zustand가 무언가를 잘못한 것은 아닙니다. 원본은 알림을 큐에 쌓아 순서대로 처리하는 장치를 일부러 두지 않았고, 그 대가로 이런 중첩 호출에서는 구독자가 중간 상태를 건너뛸 수 있습니다. 구독자가 "모든 변화를 하나도 빠짐없이 기록하는 로그"가 아니라 "지금 상태를 화면에 맞추는 장치"라면 이것으로 충분합니다. 리액트 컴포넌트가 바로 그런 구독자입니다. 화면은 중간 상태를 그릴 필요 없이 마지막 상태만 그리면 됩니다. 반대로 모든 변화를 빠짐없이 기록해야 하는 감사 로그 같은 기능이라면 이 동작을 알고 설계해야 합니다.

## subscribe와 Set이 정해 주는 것들

구독 쪽 코드는 더 짧습니다.

```ts
// =======================
// 예제 2.7: getState, getInitialState, subscribe (src/vanilla.ts 83~92행)
// =======================
  const getState: StoreApi<TState>['getState'] = () => state

  const getInitialState: StoreApi<TState>['getInitialState'] = () =>
    initialState

  const subscribe: StoreApi<TState>['subscribe'] = (listener) => {
    listeners.add(listener)
    // Unsubscribe
    return () => listeners.delete(listener)
  }
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L83-L92)

구독자를 배열이 아니라 `Set`에 담는다는 선택에서 몇 가지 성질이 저절로 따라 나옵니다.

먼저 같은 함수를 두 번 구독해도 한 번만 등록됩니다. 리액트의 개발 모드 `StrictMode`는 이펙트를 일부러 두 번 실행하는데, 그때 같은 리스너가 두 번 쌓여 알림이 두 번 가는 일이 생기지 않습니다. 해제도 `listeners.delete(listener)` 한 줄이면 끝납니다. 배열이었다면 인덱스를 찾아 잘라 내야 했을 것입니다.

해제 함수가 `Set.prototype.delete`의 반환값을 그대로 돌려준다는 점도 재미있습니다. 처음 해제하면 `true`, 이미 해제한 뒤 다시 부르면 `false`가 나옵니다. 하지만 인터페이스는 반환 타입을 `() => void`로 선언해 두었습니다. 값은 나오지만 아무도 그 값에 의존하지 말라는 뜻입니다. 화살표 함수의 간결함을 택하면서도 공개 계약에는 불필요한 약속을 넣지 않은 것입니다.

알림 도중의 동작도 `Set`이 정합니다. `Set`을 `forEach`로 순회하는 도중에 새 원소가 추가되면, 그 원소는 같은 순회에서 방문됩니다. 반대로 아직 방문하지 않은 원소를 삭제하면 그 원소는 방문되지 않습니다. 그래서 어떤 리스너가 알림을 받는 도중에 새 구독자를 추가하면 그 구독자는 곧바로 이번 알림을 받고, 아직 차례가 오지 않은 구독자를 해제하면 그 구독자는 이번 알림을 받지 못합니다. 이 동작은 Zustand가 따로 구현한 것이 아니라 자바스크립트 명세가 정한 `Set` 순회의 규칙입니다. 0부 4장에서 직접 만든 구독 모델은 알림을 시작할 때 구독자 목록을 복사해 이런 영향을 막았는데, 원본은 복사하지 않습니다. 복사 비용을 아끼는 대신 언어의 규칙을 그대로 따르는 쪽을 택한 것입니다.

## 초기 상태를 만드는 두 줄

함수의 마지막 부분은 이렇습니다.

```ts
// =======================
// 예제 2.8: 초기 상태를 만들고 API를 반환 (src/vanilla.ts 94~97행)
// =======================
  const api = { setState, getState, getInitialState, subscribe }
  const initialState = (state = createState(setState, getState, api))
  return api as any
}
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L94-L97)

우리가 `create((set, get) => ({ ... }))`에 넘기는 함수가 바로 여기서 실행됩니다. 이 함수는 `setState`, `getState`, 그리고 `api` 객체 전체를 인자로 받습니다. Zustand의 액션이 `inc: () => set(...)`처럼 상태 객체 안에 함께 들어갈 수 있는 이유가 여기에 있습니다. 상태를 만드는 함수가 상태를 바꾸는 함수를 미리 받아 두기 때문에, 액션은 클로저로 `set`을 기억한 채 상태의 일부가 됩니다.

`state = createState(...)`의 대입 결과를 다시 `initialState`에 넣는 이 한 줄에는 두 가지 순서가 숨어 있습니다.

첫째, `api` 객체는 `createState`를 호출하기 **전에** 이미 만들어져 있습니다. 그래서 상태를 만드는 함수가 `api`를 받아 미들웨어나 다른 코드에 넘길 수 있습니다. 6장에서 볼 미들웨어들은 바로 이 세 번째 인자를 이용해 스토어의 메서드를 감쌉니다.

둘째, 반대로 상태를 만드는 함수가 실행되는 **동안에는** 아직 초기 상태가 정해지지 않았습니다. 이 때문에 두 가지 일이 생깁니다. 하나는 초기화 함수 안에서 `set`을 호출해도 그 효과가 남지 않는다는 것입니다. `set({ count: 100 })`이 `state`를 잠깐 바꾸더라도, 곧바로 초기화 함수의 반환값이 `state`를 덮어써 버립니다. 다른 하나는 초기화 함수 안에서 `api.getInitialState()`를 호출하면 오류가 난다는 것입니다. `initialState`는 `const`로 선언되었는데 아직 값이 대입되기 전이라, 자바스크립트는 이 변수를 읽으려는 시도를 `ReferenceError`로 막습니다. 이른바 **TDZ(Temporal Dead Zone)**입니다. 둘 다 이 장의 예제 파일에서 실제 Zustand로 확인할 수 있습니다.

원본 코드에는 "초기화 함수 안에서 `set`을 호출하지 마세요" 같은 주석이 없지만, 코드의 순서가 이미 그 규칙을 말해 주고 있습니다. 초기화 함수는 상태의 **모양**을 정하는 곳이고, 상태를 **바꾸는** 일은 스토어가 완성된 다음에 일어나야 합니다.

마지막으로 `getInitialState`는 이렇게 만들어진 초기 상태 객체를 끝까지 그대로 돌려줍니다. 상태를 아무리 바꿔도 이 객체는 바뀌지 않습니다. 앞에서 본 불변 갱신 덕분입니다. `setState`가 상태를 제자리에서 고쳤다면 초기 상태도 함께 망가졌을 것입니다. 이 값은 테스트에서 스토어를 처음 상태로 되돌릴 때 쓰이고, 3장에서는 서버에서 렌더링할 때 리액트에 건네는 스냅샷으로도 쓰입니다.

## 타입이 절반인 이유

지금까지 실행되는 코드를 모두 읽었습니다. 그런데 파일의 앞쪽 절반은 아직 보지 않았습니다. `Mutate`, `StateCreator`, `StoreMutators` 같은 타입들입니다.

이 타입들이 이렇게 큰 자리를 차지하는 이유는 실행 코드가 일부러 아무것도 하지 않기 때문입니다. 스토어 자체에는 기능이 거의 없고, 나머지 기능은 미들웨어가 `setState`나 `api`를 감싸 덧붙입니다. 예를 들어 `persist` 미들웨어를 쓰면 스토어에 `persist.rehydrate()` 같은 메서드가 새로 생기고, `devtools`를 쓰면 `setState`가 세 번째 인자로 액션 이름을 받게 됩니다. 실행 코드는 그저 함수를 감쌀 뿐이지만, 타입스크립트 사용자는 "이 미들웨어를 거친 스토어에는 어떤 메서드가 있는가"를 타입으로 알고 싶어 합니다. 그 일을 해내는 장치가 `Mutate`입니다. 미들웨어가 하나 추가될 때마다 스토어 타입을 한 단계씩 바꿔 나가는 재귀 타입입니다.

`createStore<T>()(...)`처럼 괄호를 두 번 쓰는 형태도 같은 이유로 존재합니다. 원본의 [`CreateStore` 타입](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L43-L51)을 보면 두 가지 호출 방식을 함께 선언하고 있습니다. 타입스크립트는 제네릭 인자를 일부만 명시하고 나머지를 추론하게 하는 기능이 없습니다. 상태 타입 `T`는 직접 적고 싶은데, 미들웨어 목록 `Mos`는 추론에 맡기고 싶다면 호출을 두 번으로 나누는 수밖에 없습니다. 실행 시점에는 [99~100행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L99-L100)이 인자가 없으면 `createStoreImpl`을 그대로 돌려주는 것이 전부입니다. 이 타입 설계는 8장에서 미들웨어를 직접 타입으로 표현해 보며 자세히 다룹니다.

## 정리하면

`src/vanilla.ts`의 실행 코드는 40줄이 채 되지 않지만, 그 안의 결정은 하나하나가 다음 장들의 전제가 됩니다.

- 상태는 클로저 안의 지역 변수이고, `createStore`를 호출할 때마다 새로 생깁니다. 그래서 전역 여부는 라이브러리가 아니라 호출하는 위치가 정합니다.
- 변경 여부는 `Object.is`로 참조를 비교해 판단합니다. 내용을 깊게 비교하지 않는 대신, 세밀한 비교는 각 구독자가 필요한 만큼만 합니다.
- 갱신은 얕은 병합이고, 언제나 새 객체를 만듭니다. 이 불변 갱신이 있어야 참조 비교도, `prevState`도, `getInitialState`도 의미를 가집니다.
- 알림은 큐 없이 동기적으로 이루어지고, 순회 중의 구독과 해제는 `Set`의 규칙을 따릅니다.
- 초기화 함수는 `api`를 받지만 아직 완성되지 않은 스토어 안에서 실행됩니다.

제가 이 파일에서 가장 중요하게 보는 점은 "넣지 않는 것도 설계"라는 사실입니다. 깊은 비교, 알림 큐, 구독자 목록 복사, 오류 격리. 이 파일에는 있을 법한 기능이 많이 빠져 있습니다. 그런데 빠진 자리마다 이유가 있고, 그 몫을 맡을 곳이 따로 정해져 있습니다. 비교는 셀렉터가, 부가 기능은 미들웨어가, 리액트와의 연결은 `react.ts`가 맡습니다. 그래서 스토어의 본체는 이렇게 작게 남을 수 있었습니다.

다음 장에서는 그 연결을 맡은 `src/react.ts`를 읽습니다. 이 장에서 본 `subscribe`와 `getState`, `getInitialState`가 리액트의 `useSyncExternalStore`에 어떻게 그대로 맞물리는지 확인할 수 있을 것입니다.
