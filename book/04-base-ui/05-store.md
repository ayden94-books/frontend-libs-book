# 5장. 다이얼로그 하나에 스토어 하나

Base UI의 다이얼로그를 처음 읽는다면 `useState`로 열림 여부를 관리하는 코드부터 찾기 쉽습니다. 컴포넌트 라이브러리라면 그게 가장 자연스러워 보이기 때문입니다. 그런데 `Dialog.Root`를 따라 내려가니 `new DialogStore(...)`가 나왔습니다. 그리고 그 클래스는 `ReactStore`를, `ReactStore`는 다시 `Store`를 상속하고 있었습니다. 1부에서 Zustand를, 2부에서 폼 제어 객체를, 3부에서 QueryObserver를 읽으며 만났던 "리액트 바깥의 상태와 구독"이, 이번에는 다이얼로그 하나를 열고 닫는 데 쓰이고 있었던 것입니다.

왜 버튼 하나와 팝업 하나로 이루어진 컴포넌트가 스토어까지 필요로 할까요? 이 장에서는 `@base-ui/utils`의 `store` 폴더를 위에서부터 읽어 내려가며 그 이유를 찾아보겠습니다. 앞의 부에서 본 저장소들과 같은 점과 다른 점을 비교하다 보면, 같은 관찰자 패턴이라도 무엇을 위해 쓰느냐에 따라 세부 결정이 얼마나 달라지는지 확인할 수 있을 것입니다.

> 이 책은 Base UI 1.9.0을 기준으로 합니다. 이 장에 나오는 원본 코드는 모두 태그 `v1.9.0`(`ad7ecda`)의 `mui/base-ui` 저장소에서 가져왔습니다. 스토어는 `@base-ui/react` 1.9.0이 의존하는 `@base-ui/utils` 0.5.0 패키지에 들어 있습니다.

## 클래스로 만든 저장소

Zustand의 스토어는 함수 안의 지역 변수와 클로저로 만들어졌습니다. Base UI의 스토어는 클래스입니다. 먼저 상태와 구독자를 담는 부분부터 보겠습니다.

```ts
// =======================
// 예제 5.1: 상태, 구독자, 그리고 갱신 횟수 (packages/utils/src/store/Store.ts 27~38행)
// =======================
  declare state: State;

  declare private listeners: Set<Listener<State>>;

  // Internal state to handle recursive `setState()` calls
  declare private updateTick: number;

  constructor(state: State) {
    this.state = state;
    this.listeners = new Set();
    this.updateTick = 0;
  }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/utils/src/store/Store.ts#L27-L38)

상태는 `state` 필드에, 구독자는 `Set`에 들어 있습니다. 여기까지는 Zustand와 거의 같습니다. 눈에 띄는 차이는 두 가지입니다.

첫째, `state`가 **공개 필드**입니다. Zustand에서는 `getState()`를 호출해야만 상태를 읽을 수 있었고, 상태 변수 자체는 클로저 안에 숨겨져 있었습니다. Base UI는 `store.state`로 바로 읽을 수 있게 열어 두었습니다. 위의 주석은 그 이유를 짧게 설명합니다. 이펙트나 이벤트 핸들러 안에서는 구독하지 않고 지금 값을 그대로 읽으면 된다는 것입니다. 다만 직접 수정하지는 말고 제공된 메서드를 쓰라고 덧붙입니다. 접근을 막는 대신 규칙을 문서로 남긴 셈입니다. 라이브러리 내부에서만 쓰는 도구라서, 바깥 사용자를 위한 방어보다는 내부 코드에서 읽기 쉬운 쪽을 고른 것으로 보입니다.

둘째, `updateTick`이라는 숫자가 있습니다. 이름만 보면 무엇에 쓰이는지 알기 어렵지만, 주석은 "재귀적인 `setState()` 호출을 처리하기 위한 내부 상태"라고 말합니다. 이 숫자가 왜 필요한지는 잠시 뒤 `setState`를 읽을 때 분명해집니다.

구독과 읽기는 더 짧습니다.

```ts
// =======================
// 예제 5.2: 구독과 현재 상태 읽기 (packages/utils/src/store/Store.ts 46~58행)
// =======================
  subscribe = (fn: Listener<State>) => {
    this.listeners.add(fn);
    return () => {
      this.listeners.delete(fn);
    };
  };

  /**
   * Returns the current state of the store.
   */
  getSnapshot = () => {
    return this.state;
  };
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/utils/src/store/Store.ts#L46-L58)

`subscribe`와 `getSnapshot`은 메서드가 아니라 **화살표 함수를 담은 필드**로 선언되어 있습니다. 클래스의 일반 메서드라면 `store.subscribe`를 떼어서 다른 곳에 넘길 때 `this`가 사라집니다. 화살표 함수 필드는 인스턴스마다 `this`가 묶인 함수를 하나씩 가지므로, `useSyncExternalStore(store.subscribe, store.getSnapshot)`처럼 떼어서 넘겨도 문제가 없습니다. 이름도 `getState`가 아니라 `getSnapshot`입니다. `useSyncExternalStore`가 기대하는 인자 이름을 그대로 따른 것입니다. 3부 2장에서 TanStack Query의 `Subscribable`이 생성자에서 `this.subscribe = this.subscribe.bind(this)`를 호출하던 장면을 떠올리면, 같은 문제를 다른 문법으로 푼 것이라는 걸 알 수 있습니다.

해제 함수가 `Set.prototype.delete`의 반환값을 돌려주지 않는다는 점도 작은 차이입니다. Zustand의 해제 함수는 `() => listeners.delete(listener)`라서 `true`나 `false`가 새어 나왔지만, 여기서는 중괄호로 감싸서 아무것도 반환하지 않습니다.

## setState: 리스너에게 무엇을 건넬까요

이제 이 파일의 중심인 `setState`입니다.

```ts
// =======================
// 예제 5.3: setState 전체 (packages/utils/src/store/Store.ts 65~82행)
// =======================
  setState(newState: State) {
    if (this.state === newState) {
      return;
    }

    this.state = newState;
    this.updateTick += 1;

    const currentTick = this.updateTick;
    for (const listener of this.listeners) {
      if (currentTick !== this.updateTick) {
        // If the tick has changed, a recursive `setState` call has been made,
        // and it has already notified all listeners.
        return;
      }
      listener(newState);
    }
  }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/utils/src/store/Store.ts#L65-L82)

Zustand의 `setState`와 나란히 놓고 보면 결정이 꽤 다릅니다. 하나씩 짚어 보겠습니다.

먼저 이 `setState`는 **병합하지 않습니다**. 넘긴 값이 그대로 새 상태가 됩니다. 함수를 넘겨 이전 상태로부터 계산하는 갱신 함수 형태도 받지 않습니다. 일부만 바꾸고 싶다면 뒤에서 볼 `set`이나 `update`를 써야 합니다. 역할을 메서드 이름으로 나눈 것입니다. 1부 2장에서 Zustand의 `setState`가 함수인지 확인하고, 병합할지 교체할지를 값의 모양으로 판단하던 것과 대조적입니다.

다음으로 비교는 `Object.is`가 아니라 `===`입니다. 대부분의 경우 둘의 결과는 같지만, `NaN`에서는 다릅니다. 상태 전체가 `NaN`인 스토어에 `NaN`을 다시 넣으면 `NaN === NaN`이 `false`라서 매번 "바뀌었다"고 판단하고 구독자를 깨웁니다. Zustand에서는 같은 상황에서 아무 일도 일어나지 않았습니다. 이 장의 실습은 실제 패키지로 이 차이를 확인합니다. 다만 Base UI의 상태는 언제나 객체이므로, 실제로 이 차이가 드러날 일은 없습니다. 상태 전체가 원시값인 스토어를 만들지 않으니, 더 비싼 비교를 고를 이유도 없었던 셈입니다.

리스너가 받는 인자도 다릅니다. Zustand의 리스너는 `(state, prevState)` 두 개를 받았지만, 여기서는 `listener(newState)` 하나뿐입니다. 이전 상태를 보존해 건네주지 않습니다. 이 스토어의 주된 구독자는 리액트이고, 리액트는 이전 값을 스스로 기억해 비교하기 때문입니다. 이전 상태가 필요한 곳을 위해서는 뒤에서 볼 `observe`가 따로 있습니다.

### 재귀 호출과 updateTick

가장 흥미로운 부분은 순회 안의 조건문입니다. `setState`는 상태를 바꿀 때마다 `updateTick`을 1씩 올리고, 순회를 시작하기 전에 그 값을 `currentTick`에 저장합니다. 그리고 리스너를 하나씩 부를 때마다 두 값이 여전히 같은지 확인합니다. 다르다면 순회 도중에 누군가 다시 `setState`를 불렀다는 뜻이고, 그 안쪽 호출이 이미 모든 리스너에게 새 상태를 알렸으므로 바깥 순회는 그대로 멈춥니다.

1부 2장에서 Zustand의 같은 상황을 실험한 적이 있습니다. 첫 번째 리스너가 `count`가 1이 되면 2로 바꾸는 경우였습니다. Zustand에서는 두 번째 리스너가 `2`를 두 번 받았습니다. 안쪽 호출에서 한 번, 바깥 순회로 돌아와서 한 번입니다. 그리고 두 번째로 받을 때의 `prevState`는 바깥 호출의 지역 변수라서 `0`이었습니다. Base UI는 이 두 번째 호출을 아예 없앱니다. 같은 실험을 두 라이브러리에 함께 넣어 보면 차이가 바로 드러납니다.

```tsx
// =======================
// 예제 5.4: 같은 재귀 호출, 다른 결과
// labs/04-base-ui/05-store/reading-store.test.tsx
// =======================
  it('바깥 순회는 멈추고, 뒤의 리스너는 최신 상태로 한 번만 불린다', () => {
    const store = new Store({ count: 0 })
    const seen: number[] = []

    store.subscribe((state) => {
      if (state.count === 1) store.setState({ count: 2 })
    })
    store.subscribe((state) => {
      seen.push(state.count)
    })

    store.setState({ count: 1 })

    expect(seen).toEqual([2])
  })
```

```tsx
// =======================
// 예제 5.5: Zustand는 뒤의 리스너를 두 번 부른다
// labs/04-base-ui/05-store/reading-store.test.tsx
// =======================
  it('같은 상황에서 Zustand는 뒤의 리스너를 두 번 부른다', () => {
    const store = createStore(() => ({ count: 0 }))
    const seen: number[] = []

    store.subscribe((state) => {
      if (state.count === 1) store.setState({ count: 2 })
    })
    store.subscribe((state) => {
      seen.push(state.count)
    })

    store.setState({ count: 1 })

    expect(seen).toEqual([2, 2])
  })
```

어느 쪽이 맞다고 말하기는 어렵습니다. Zustand의 방식은 리스너가 같은 상태를 두 번 받을 수 있는 대신 구현이 단순합니다. Base UI의 방식은 숫자 하나를 더 관리하는 대신, 리스너가 이미 지나간 상태를 다시 받는 일을 막습니다. 다이얼로그처럼 열림 상태가 바뀌면 다른 상태도 연쇄적으로 바뀌는 컴포넌트에서는, 한 번의 사용자 동작이 여러 번의 `setState`로 이어지기 쉽습니다. 그때마다 구독자가 같은 상태로 두 번씩 깨어나면 리액트가 불필요한 일을 하게 됩니다. `updateTick`은 그 비용을 숫자 하나로 막는 장치입니다.

## set과 update: 바뀐 키만 확인합니다

부분 갱신은 별도의 메서드가 맡습니다.

```ts
// =======================
// 예제 5.6: 부분 갱신과 강제 알림 (packages/utils/src/store/Store.ts 91~118행)
// =======================
  update<const Key extends keyof State>(changes: Pick<State, Key>) {
    for (const key in changes) {
      if (!Object.is(this.state[key], changes[key])) {
        this.setState({ ...this.state, ...changes });
        return;
      }
    }
  }

  /**
   * Sets a specific key in the store's state to a new value and notifies listeners if the value has changed.
   *
   * @param key The key in the store's state to update.
   * @param value The new value to set for the specified key.
   */
  set<Key extends keyof State>(key: Key, value: State[Key]) {
    if (!Object.is(this.state[key], value)) {
      this.setState({ ...this.state, [key]: value });
    }
  }

  /**
   * Gives the state a new reference and updates all registered listeners.
   */
  notifyAll() {
    const newState = { ...this.state };
    this.setState(newState);
  }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/utils/src/store/Store.ts#L91-L118)

`update`는 넘긴 키를 하나씩 돌면서 `Object.is`로 현재 값과 비교합니다. 하나라도 다르면 새 객체를 만들어 `setState`를 부르고 바로 끝냅니다. 모두 같으면 아무 일도 하지 않습니다. Zustand는 `setState({ count: 0 })`처럼 내용이 같은 새 객체를 넣어도 참조가 다르니 구독자를 깨웠지만, Base UI의 `update`는 **값이 정말 바뀐 경우에만** 새 상태를 만듭니다. 키 단위 비교를 스토어가 직접 맡은 것입니다. `set`도 키 하나에 대해 같은 일을 합니다.

여기서는 `===`가 아니라 `Object.is`를 쓴다는 점도 기억해 둘 만합니다. 키 하나의 값은 숫자나 문자열, 엘리먼트 참조일 수 있으니, `NaN`이나 `-0` 같은 값이 들어와도 정확히 비교하려는 것으로 보입니다. 상태 전체를 비교하는 `setState`와 키 하나를 비교하는 `set`이 서로 다른 연산자를 쓰는 이유는, 비교하는 대상의 종류가 다르기 때문입니다.

`notifyAll`은 반대로 값은 그대로 두고 참조만 바꿉니다. 상태 객체 안에 담긴 무언가를 제자리에서 고친 뒤, 구독자에게 "다시 읽어 보라"고 알려야 할 때 쓰는 탈출구입니다. 불변 갱신을 원칙으로 하면서도, 원칙을 지키기 어려운 경우를 위한 문을 하나 열어 둔 셈입니다.

## useStore: 리액트 버전마다 다른 연결

스토어를 리액트에 연결하는 `useStore`는 파일 맨 위에서 구현을 고릅니다.

```ts
// =======================
// 예제 5.7: 리액트 버전에 따라 구현을 고르기 (packages/utils/src/store/useStore.ts 11~14행)
// =======================
/* Some tests fail in R18 with the raw useSyncExternalStore. It may be possible to make it work
 * but for now we only enable it for R19+. */
const canUseRawUseSyncExternalStore = isReactVersionAtLeast(19);
const useStoreImplementation = canUseRawUseSyncExternalStore ? useStoreFast : useStoreLegacy;
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/utils/src/store/useStore.ts#L11-L14)

리액트 19 이상이면 `useStoreFast`를, 그보다 낮으면 `useStoreLegacy`를 씁니다. Base UI는 리액트 17부터 지원하는데, 17에는 `useSyncExternalStore`가 없습니다. 그래서 파일 첫머리에서 `use-sync-external-store/shim`을 가져오고, 낮은 버전에서는 셀렉터를 함께 받는 `useSyncExternalStoreWithSelector`를 씁니다. 지원 범위가 넓은 라이브러리일수록 같은 기능을 여러 갈래로 구현해야 한다는 것을 보여 주는 대목입니다. 이 책의 실습은 리액트 19.3.1이므로 빠른 경로를 탑니다.

빠른 경로가 기대는 가장 기본적인 형태는 다음 함수입니다.

```ts
// =======================
// 예제 5.8: 가장 단순한 연결 (packages/utils/src/store/useStore.ts 48~61행)
// =======================
function useStoreR19(
  store: ReadonlyStore<unknown>,
  selector: Function,
  a1?: unknown,
  a2?: unknown,
  a3?: unknown,
): unknown {
  const getSelection = React.useCallback(
    () => selector(store.getSnapshot(), a1, a2, a3),
    [store, selector, a1, a2, a3],
  );

  return useSyncExternalStore(store.subscribe, getSelection, getSelection);
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/utils/src/store/useStore.ts#L48-L61)

셀렉터를 적용한 값을 읽는 함수를 `useCallback`으로 만들고, `useSyncExternalStore`에 넘깁니다. 1부 3장에서 읽은 Zustand의 `useStore`와 거의 같은 모양입니다. 서버 스냅샷 자리에 같은 함수를 넘긴다는 점만 다릅니다. Zustand는 서버에서 `getInitialState`를 읽었지만, Base UI의 스토어에는 초기 상태를 따로 보관하는 기능이 없습니다.

`useStoreFast`는 여기서 한 걸음 더 나아갑니다. `fastComponent`로 감싼 컴포넌트 안에서는, 그 컴포넌트가 호출한 모든 `useStore`를 한 곳에 모아 `useSyncExternalStore`를 **한 번만** 호출합니다. 다이얼로그 루트처럼 스토어에서 값을 여섯 개, 일곱 개씩 읽는 컴포넌트가 훅을 그만큼 따로 등록하지 않도록 하려는 것입니다. 이 최적화는 `fastHooks.ts`의 등록 장치와 함께 읽어야 해서, 이 장에서는 존재만 짚고 넘어가겠습니다.

## ReactStore: 상태가 아닌 것들의 자리

이제 `ReactStore`입니다. 생성자부터 보겠습니다.

```ts
// =======================
// 예제 5.9: 상태와 함께 context와 셀렉터를 받는 생성자 (packages/utils/src/store/ReactStore.ts 26~37행)
// =======================
  constructor(state: State, context: Context = {} as Context, selectors?: Selectors) {
    super(state);
    this.context = context;
    this.selectors = selectors;
  }

  /**
   * Non-reactive values such as refs, callbacks, etc.
   */
  declare readonly context: Context;

  declare private selectors: Selectors | undefined;
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/utils/src/store/ReactStore.ts#L26-L37)

`ReactStore`는 `Store`에 두 가지를 더합니다. 하나는 **`context`**입니다. 주석은 이것을 "반응하지 않는 값, 예를 들어 ref나 콜백"이라고 부릅니다. 이 값은 `state`가 아니라서 바꿔도 구독자가 깨어나지 않습니다. 다이얼로그는 팝업 엘리먼트의 ref, `onOpenChange` 콜백처럼 들고는 있어야 하지만 바뀌었다고 화면을 다시 그릴 필요는 없는 값을 많이 가지고 있습니다. 이런 값을 `state`에 넣으면 콜백이 바뀔 때마다 구독자가 쓸데없이 깨어납니다. `context`는 그런 값들을 위한 별도의 서랍입니다.

2부에서 React Hook Form이 `_formValues`, `_formState`, `_fields`를 서로 다른 변수에 나눠 두던 장면이 떠오릅니다. 저장해 두어야 하는 값과 화면에 알려야 하는 값을 나누는 결정은, 폼에서도 다이얼로그에서도 똑같이 필요했습니다.

다른 하나는 **셀렉터 목록**입니다. 생성할 때 이름 붙인 셀렉터를 넘겨 두고, 컴포넌트는 `store.useState('open')`처럼 이름으로 값을 읽습니다.

```ts
// =======================
// 예제 5.10: 이름으로 고르는 useState (packages/utils/src/store/ReactStore.ts 176~179행)
// =======================
  useState(key: keyof Selectors, a1?: unknown, a2?: unknown, a3?: unknown) {
    React.useDebugValue(key);
    return useStore(this, this.selectors![key], a1, a2, a3);
  }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/utils/src/store/ReactStore.ts#L176-L179)

셀렉터를 생성자에서 한 번 정해 두면, 같은 셀렉터 함수가 매번 같은 참조로 `useStore`에 전달됩니다. 1부 4장에서 본 문제, 즉 컴포넌트 안에서 셀렉터를 인라인으로 만들면 렌더마다 새 함수가 생긴다는 문제를 구조로 막아 둔 것입니다. 다음 실습은 고른 값이 바뀐 컴포넌트만 다시 렌더된다는 것을 실제 패키지로 확인합니다.

```tsx
// =======================
// 예제 5.11: 고른 값이 바뀐 컴포넌트만 다시 렌더된다
// labs/04-base-ui/05-store/reading-store.test.tsx
// =======================
  it('useState(키)는 고른 값이 바뀔 때만 그 컴포넌트를 다시 렌더한다', () => {
    const store = new ReactStore<State, Record<string, never>, typeof selectors>(
      { open: false, count: 0 },
      {},
      selectors,
    )
    const renders = { open: 0, count: 0 }

    function OpenView() {
      renders.open += 1
      return <span>{String(store.useState('open'))}</span>
    }
    function CountView() {
      renders.count += 1
      return <span>{store.useState('count')}</span>
    }

    render(
      <>
        <OpenView />
        <CountView />
      </>,
    )
    expect(renders).toEqual({ open: 1, count: 1 })

    act(() => store.set('count', 1))

    expect(renders).toEqual({ open: 1, count: 2 })
  })
```

## 제어와 비제어를 키 두 개로 나누기

다이얼로그는 `open`을 받으면 제어 컴포넌트가 되고, `defaultOpen`만 받으면 비제어 컴포넌트가 됩니다. 2부 13장에서 React Hook Form의 `useController`가 같은 코어 위에서 두 방식을 지원하던 것과 같은 문제입니다. Base UI는 이 문제를 `useControlledProp`으로 풉니다.

```ts
// =======================
// 예제 5.12: 제어 값을 스토어에 맞추기 (packages/utils/src/store/ReactStore.ts 120~131행)
// =======================
  useControlledProp<Key extends keyof State>(key: Key, controlled: State[Key] | undefined): void {
    React.useDebugValue(key);
    // eslint-disable-next-line consistent-this
    const store = this;
    const isControlled = controlled !== undefined;

    useIsoLayoutEffect(() => {
      if (isControlled && !Object.is(store.state[key], controlled)) {
        // Set the internal state to match the controlled value.
        store.setState({ ...store.state, [key]: controlled });
      }
    }, [store, key, controlled, isControlled]);
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/utils/src/store/ReactStore.ts#L120-L131)

제어 값이 `undefined`가 아니면, 레이아웃 이펙트 안에서 스토어의 해당 키를 그 값으로 맞춥니다. 렌더 도중에 스토어를 바꾸지 않고, 커밋된 뒤 화면이 그려지기 전에 맞춘다는 점이 중요합니다. 렌더 중에 외부 스토어를 바꾸면 같은 스토어를 읽는 다른 컴포넌트가 렌더 도중에 서로 다른 값을 보게 될 수 있기 때문입니다.

그런데 다이얼로그가 이 메서드를 어떻게 부르는지 보면 한 가지가 더 보입니다.

```ts
// =======================
// 예제 5.13: 다이얼로그 루트가 스토어를 만들고 연결하는 부분 (packages/react/src/dialog/root/useRenderDialogRoot.tsx 65~74행)
// =======================
  store.useControlledProp('openProp', openProp);
  store.useControlledProp('triggerIdProp', triggerIdProp);

  store.useSyncedValues(rootState);
  store.useContextCallback('onOpenChange', onOpenChange);
  store.useContextCallback('onOpenChangeComplete', onOpenChangeComplete);

  const open = store.useState('open');
  const mounted = store.useState('mounted');
  const payload = store.useState('payload') as Payload | undefined;
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/dialog/root/useRenderDialogRoot.tsx#L65-L74)

`useControlledProp('open', ...)`이 아니라 `useControlledProp('openProp', ...)`입니다. 다이얼로그의 상태에는 `open`과 `openProp`이라는 키가 **따로** 있습니다. `open`은 다이얼로그가 스스로 관리하는 값이고, `openProp`은 바깥에서 내려온 제어 값을 그대로 담아 두는 칸입니다. 그리고 컴포넌트가 실제로 읽는 `open` 셀렉터는 이렇게 정의되어 있습니다.

```ts
// =======================
// 예제 5.14: 제어 값이 있으면 그 값을, 없으면 내부 값을 (packages/react/src/utils/popups/store.ts 150~150행)
// =======================
const openSelector = (state: S) => state.openProp ?? state.open;
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/utils/popups/store.ts#L150-L150)

제어 값이 있으면 그것을, 없으면 내부 값을 고릅니다. 제어와 비제어를 하나의 키에서 섞지 않고, 두 키에 나눠 담은 뒤 **읽는 순간에** 하나로 합치는 것입니다. 이렇게 하면 제어 모드에서 사용자가 다이얼로그를 닫으려 해도 내부 값만 바뀔 뿐 `openProp`은 그대로 남습니다. 부모가 `open`을 바꿔 주지 않는 한, 화면에 보이는 값은 부모의 결정을 따릅니다. 2부에서 제어 입력이 `value`를 내려받을 때 겪던 "누구의 값이 우선인가"라는 질문에, 셀렉터 한 줄로 답한 셈입니다.

## setOpen: 바꾸기 전에 먼저 묻기

마지막으로 `DialogStore`가 `ReactStore`에 더한 메서드 하나를 보겠습니다.

```ts
// =======================
// 예제 5.15: 열림 상태를 바꾸기 전에 바깥에 묻는 setOpen (packages/react/src/dialog/store/DialogStore.ts 72~95행)
// =======================
  public setOpen = (
    nextOpen: boolean,
    eventDetails: Omit<DialogRoot.ChangeEventDetails, 'preventUnmountOnClose'>,
  ) => {
    (eventDetails as DialogRoot.ChangeEventDetails).preventUnmountOnClose = () => {
      this.set('preventUnmountingOnClose', true);
    };

    if (!nextOpen && eventDetails.trigger == null && this.state.activeTriggerId != null) {
      // When closing the dialog, pass the old trigger to the onOpenChange event
      // so it's not reset too early (potentially causing focus issues in controlled scenarios).
      eventDetails.trigger = this.state.activeTriggerElement ?? undefined;
    }

    this.context.onOpenChange?.(nextOpen, eventDetails as DialogRoot.ChangeEventDetails);

    if (eventDetails.isCanceled) {
      return;
    }

    this.state.floatingRootContext.dispatchOpenChange(nextOpen, eventDetails);

    this.update(createPopupOpenState(this.state, nextOpen, eventDetails.trigger));
  };
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/dialog/store/DialogStore.ts#L72-L95)

`setOpen`은 상태를 바로 바꾸지 않습니다. 먼저 `context`에 넣어 둔 `onOpenChange`를 부르고, 그 안에서 사용자가 이벤트를 취소했는지 확인합니다. 취소했다면 아무것도 바꾸지 않고 끝냅니다. 취소하지 않았을 때만 `update`로 상태를 바꿉니다.

여기서 `context`와 `state`의 역할이 분명해집니다. `onOpenChange`는 바뀌어도 화면을 다시 그릴 필요가 없으니 `context`에 있고, 열림 여부는 화면을 다시 그려야 하니 `state`에 있습니다. 그리고 상태를 바꾸는 쪽은 `update`를 쓰므로, 열림 여부가 실제로 바뀐 경우에만 구독자가 깨어납니다. 이 장에서 읽은 조각들이 `setOpen` 스무 줄 안에서 모두 만납니다.

## 정리하면

Base UI의 스토어는 1부의 Zustand와 같은 관찰자 패턴 위에 서 있지만, 다이얼로그 같은 컴포넌트에 맞춰 세부 결정을 다르게 내렸습니다.

- 상태는 클래스의 공개 필드이고, `subscribe`와 `getSnapshot`은 떼어서 넘겨도 되도록 화살표 함수 필드로 만들었습니다.
- `setState`는 병합하지 않고, 리스너에게 새 상태만 건넵니다. 부분 갱신은 `set`과 `update`가 맡고, 이 둘은 키 단위로 비교해 값이 정말 바뀌었을 때만 새 객체를 만듭니다.
- `updateTick`은 리스너 안에서 다시 `setState`를 부를 때 바깥 순회를 멈춰, 뒤의 리스너가 같은 상태를 두 번 받지 않게 합니다.
- `ReactStore`는 화면에 알려야 하는 값(`state`)과 들고만 있으면 되는 값(`context`)을 나누고, 셀렉터를 이름으로 미리 정해 둡니다.
- 제어와 비제어는 `open`과 `openProp` 두 키에 나눠 담고, 셀렉터에서 `openProp ?? open`으로 합칩니다.

제가 이 폴더에서 가장 중요하게 보는 점은, 같은 패턴도 **누가 구독하느냐**에 따라 모양이 달라진다는 사실입니다. Zustand의 스토어는 누가 구독할지 모르는 범용 저장소라서 `prevState`를 건네고, 상태가 원시값일 수도 있다는 것을 가정했습니다. Base UI의 스토어는 구독자가 거의 언제나 자기 컴포넌트의 일부이고, 상태가 언제나 객체라는 것을 압니다. 그래서 이전 상태를 버리고, 키 단위 비교와 재귀 호출 처리를 스토어 안으로 가져왔습니다. 무엇을 넣고 무엇을 뺄지는, 그 코드를 쓸 사람을 얼마나 알고 있느냐에 따라 달라집니다.

다음 장에서는 이 스토어 위에서 다이얼로그와 팝오버가 공유하는 팝업 상태, 즉 `popups/store.ts`의 나머지 셀렉터와 트리거 관리를 읽어 보겠습니다.
