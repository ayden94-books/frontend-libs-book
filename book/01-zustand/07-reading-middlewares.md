# 7장. 네 미들웨어가 바꾸는 네 통로

저는 미들웨어라는 이름을 보고 처음에는 모두 비슷한 set 래퍼일 것이라고 예상했습니다. 그런데 파일을 나란히 놓으니 바꾸는 자리가 달랐습니다. `redux`는 새로운 명령을 추가하고, `subscribeWithSelector`는 알림을 고르고, `immer`는 갱신 함수의 입력을 바꾸며, `devtools`는 외부 도구와 메시지를 주고받습니다. 같은 초기화 함수 계약이 이 서로 다른 기능을 담고 있었습니다.

6장에서 combine을 읽으며 설정, 초기화, 액션 실행의 시간을 나누었습니다. 이번 장에서도 그 순서를 사용하겠습니다. 각 파일에서 먼저 어떤 API에 대입하는지 찾고, 원래 초기화 함수에 어떤 인자를 넘기는지 확인합니다. 타입 선언은 필요한 이름만 짚고 자세한 변환은 8장에 남깁니다. 이번에는 실제 함수들이 어느 통로를 바꾸는지 끝까지 따라가는 것이 중심입니다.

실습의 스토어는 `labs/01-zustand/07-middlewares/examples.ts`에서 실제 미들웨어로 만들고, `labs/01-zustand/07-middlewares/examples.test.ts`에서 동작을 확인합니다. 확장 프로그램의 연결과 스택 입력만 통제하며, 미들웨어 자체는 대체하지 않습니다.

## redux는 별도 스토어를 만들지 않습니다

**리듀서(reducer)**는 현재 상태와 액션을 받아 다음 상태를 계산하는 함수입니다. Zustand의 redux 미들웨어는 이 계산 함수를 바닐라 set에 연결합니다. Redux 패키지의 스토어를 새로 만든 뒤 동기화하는 구현이 아닙니다.

```ts
// =======================
// 예제 7.1: dispatch를 API와 상태에 연결하는 redux (src/middleware/redux.ts 39~50행)
// =======================
const reduxImpl: ReduxImpl = (reducer, initial) => (set, _get, api) => {
  type S = typeof initial
  type A = Parameters<typeof reducer>[1]
  ;(api as any).dispatch = (action: A) => {
    ;(set as NamedSet<S>)((state: S) => reducer(state, action), false, action)
    return action
  }
  ;(api as any).dispatchFromDevtools = true

  return { dispatch: (...args) => (api as any).dispatch(...args), ...initial }
}
export const redux = reduxImpl as unknown as Redux
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/redux.ts#L39-L50)

첫 대입은 `api.dispatch`를 만듭니다. dispatch가 받은 액션은 업데이트 함수의 클로저에 들어가고, 실제 set이 실행할 때의 현재 상태와 함께 reducer에 전달됩니다. 따라서 액션을 만들었을 때의 상태를 미리 복사해 계산하지 않습니다. 바닐라 set의 함수형 갱신 경로를 그대로 활용합니다.

set의 두 번째 인자는 `false`입니다. 리듀서 결과를 전체 교체가 아니라 병합 경로로 전달합니다. 상태에 포함된 dispatch 함수가 리듀서의 데이터 반환값 때문에 사라지지 않을 수 있는 이유입니다. Redux라는 이름이 붙었다고 모든 동작을 다른 라이브러리의 store와 동일하게 추정하지 말고, 실제로 전달한 인자를 읽어야 합니다.

세 번째 인자는 액션 객체입니다. 바닐라 set은 이 메타데이터를 사용하지 않지만 devtools가 바깥에서 set을 감쌌다면 액션의 type과 다른 정보를 기록할 수 있습니다. `NamedSet`이라는 타입 이름도 이 연결을 위한 단서입니다. 미들웨어끼리 거대한 공통 메시지 버스를 공유하지 않고 확장된 함수 인자로 정보를 전달합니다.

dispatch는 마지막에 입력 액션 자체를 반환합니다. 실습에서는 `store.dispatch(action)`의 반환값이 입력과 같은 참조인지 확인합니다. 같은 내용의 새 액션을 만드는 것이 아니라 원래 객체를 되돌리는 계약입니다. 상태 갱신 결과를 반환한다고 생각하면 호출자의 코드를 잘못 작성할 수 있습니다.

그다음 `dispatchFromDevtools`를 참으로 둡니다. 이 값은 도구가 전달한 액션을 스토어의 dispatch로 보낼 수 있음을 나타냅니다. 모든 Zustand 스토어가 reducer를 갖지는 않으므로 devtools는 이 표식을 통해 경로를 구분합니다. 이름이 비슷한 메서드가 우연히 있다고 무조건 dispatch하는 것보다 구체적인 협력 계약입니다.

## 상태의 dispatch는 API를 다시 찾아갑니다

반환 객체의 dispatch는 위에서 만든 함수 참조를 그대로 넣는 대신 `(...args) => api.dispatch(...args)` 형태입니다. 액션을 호출할 때마다 API의 현재 dispatch를 읽습니다. 다른 미들웨어가 나중에 API dispatch를 감싸도 상태에 들어간 함수가 그 최신 경로로 이어질 수 있습니다. 캡처한 함수와 속성 조회의 차이를 보여 주는 작은 선택입니다.

이 구조 덕분에 컴포넌트에서는 상태의 dispatch를 셀렉터로 골라 사용하고, 리액트 밖에서는 API의 dispatch를 사용할 수 있습니다. 실습은 두 경로로 각각 더하기 액션을 보내 최종 숫자가 합산되는지 확인합니다. 한 경로만 테스트하면 상태 쪽 연결이 잘못되어도 공개 API 호출만으로 통과할 수 있습니다.

반환 객체에서 `...initial`이 뒤에 있다는 점도 읽을 수 있습니다. 초기 데이터에 같은 이름의 dispatch가 있으면 앞의 연결 함수를 덮을 수 있습니다. 원본은 상태의 모든 키를 검사해 예약어 충돌을 막지 않습니다. 미들웨어가 추가하는 이름과 애플리케이션 데이터 이름을 구분하는 것은 사용자의 계약에 포함됩니다. 이 장의 초기 데이터는 count만 사용해 그 충돌을 만들지 않습니다.

여기까지의 redux는 상태 전이 규칙을 함수 하나로 모으는 장치입니다. 구독 방식이나 상태 수명을 바꾸지 않습니다. 요청별로 생성하면 요청별 reducer 스토어가 생기고, 모듈에 하나 만들면 그 인스턴스가 공유됩니다. 미들웨어를 붙였다고 5장에서 정한 소유권이 자동으로 달라지지는 않습니다.

## subscribeWithSelector는 구독자마다 기억합니다

4장에서 셀렉터는 리액트가 읽는 스냅샷을 골랐습니다. 이번 파일은 명령형 `subscribe` 자체에 선택 기능을 더합니다. 리액트 없이 특정 숫자나 객체 조합의 변경만 받고 싶을 때 쓰는 경로입니다.

```ts
// =======================
// 예제 7.2: 선택값을 기억하는 구독 래퍼 (src/middleware/subscribeWithSelector.ts 46~73행)
// =======================
const subscribeWithSelectorImpl: SubscribeWithSelectorImpl =
  (fn) => (set, get, api) => {
    type S = ReturnType<typeof fn>
    type Listener = (state: S, previousState: S) => void
    const origSubscribe = api.subscribe as (listener: Listener) => () => void
    api.subscribe = ((selector: any, optListener: any, options: any) => {
      let listener: Listener = selector // if no selector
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
        }
      }
      return origSubscribe(listener)
    }) as any
    const initialState = fn(set, get, api)
    return initialState
  }
export const subscribeWithSelector =
  subscribeWithSelectorImpl as unknown as SubscribeWithSelector
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/subscribeWithSelector.ts#L46-L73)

먼저 원래 구독 함수를 `origSubscribe`에 보관합니다. 새 `api.subscribe`는 인자를 보고 기존 전체 상태 구독인지 선택 구독인지 나눕니다. 두 번째 리스너 인자가 없으면 첫 인자를 리스너로 보고 그대로 원래 구독에 넘깁니다. 기존 호출 형태를 유지하면서 새 형태를 추가한 것입니다.

선택 구독에서는 비교 함수의 기본값으로 `Object.is`를 사용하고, 등록 시점의 선택값을 `currentSlice`에 저장합니다. 이후 전체 상태가 바뀌면 새 선택값을 계산해 비교합니다. 다를 때만 사용자가 준 `optListener`를 호출합니다. 원래 스토어의 구독자 집합을 필드별로 나눈 것이 아니라, 그 집합에 들어가는 리스너가 내부에서 걸러 내도록 만든 구조입니다.

`currentSlice`는 새 구독 호출 안의 지역 변수입니다. 구독자마다 자신의 셀렉터와 비교 함수, 이전 결과를 기억합니다. 같은 스토어에서도 A는 숫자를, B는 문자열을 고를 수 있습니다. 어떤 구독자가 값을 같다고 판단했다고 다른 구독자의 기준값까지 바뀌지 않습니다.

이전 값 갱신 순서도 눈여겨보겠습니다. `optListener((currentSlice = nextSlice), previousSlice)`는 콜백을 실행하기 전에 currentSlice를 새 값으로 바꿉니다. 콜백 안에서 다시 상태를 갱신하는 경우에도 그 구독자는 방금 알린 값을 기준으로 다음 변경을 비교할 수 있습니다. 콜백 호출 뒤에 대입했다면 재진입 상황에서 오래된 기준을 사용할 수 있습니다.

## 마지막 입력과 마지막 알림은 다릅니다

사용자 비교 함수가 일부 변경을 무시하면 기준값이 언제 바뀌는지가 중요해집니다. 예를 들어 차이가 1보다 작으면 같다고 판단하는 비교를 생각해 보겠습니다. 시작값이 0이고 다음 값이 0.5면 알리지 않습니다. 그다음 1이 들어왔을 때 0.5와 비교하는지 0과 비교하는지에 따라 결과가 달라집니다.

원본은 같다고 판단한 경우 `currentSlice`를 갱신하지 않습니다. 마지막으로 알린 기준 0이 남습니다. 따라서 1이 오면 0과 비교해 변경으로 보고 `(1, 0)`을 알립니다. 원본 바닐라 subscribe 테스트의 `should keep consistent behavior with equality check`와 이 장의 실습이 이 경계를 확인합니다.

이 설계는 비교 함수가 ‘이번 변화는 소비자에게 의미가 없다’고 선언한 경우 소비자가 마지막으로 본 값을 계속 기준으로 삼는다는 뜻입니다. 내부 입력의 모든 중간값을 기억하는 기록기가 아닙니다. 임계값이나 대략적인 동등성을 사용하는 경우에는 이 차이가 관찰 결과에 직접 영향을 줍니다.

`fireImmediately`는 등록 시점의 값을 곧바로 알리는 옵션입니다. 이전 알림이 없으므로 현재값을 두 인자에 함께 넣습니다. 실습에서는 최초 `(0, 0)` 이후 선택하지 않은 noise 변경을 건너뛰고, 숫자 변경만 `(2, 0)`으로 받는지 확인합니다. 반환된 해제 함수는 원래 구독의 해제 함수이므로 이후 알림을 끊는 역할도 그대로 유지됩니다.

조금 더 미묘한 것은 즉시 콜백이 원래 구독에 등록되기 전에 실행된다는 점입니다. 코드의 `origSubscribe(listener)`는 if 블록 아래에 있습니다. 즉시 콜백 안에서 숫자를 2로 바꾸면 아직 이 리스너가 집합에 들어가지 않았으므로 그 변경을 받지 못합니다. 그다음 3으로 바꾸면 `(3, 0)`을 받습니다. 실습은 이 순서를 실제 패키지로 확인합니다.

이 결과를 보면 옵션 이름만으로 ‘현재부터 모든 변경을 빠짐없이 받는다’고 해석하면 안 된다는 것을 알 수 있습니다. 초기 전달과 실제 등록의 순서가 재진입 동작을 정합니다. 보통은 즉시 콜백이 값을 표시하는 데 그치지만, 그 안에서 다시 상태를 바꾸는 설계라면 이런 경계를 알고 있어야 합니다.

## immer는 수정 문법을 불변 갱신으로 바꿉니다

중첩 객체를 매번 펼쳐 쓰는 대신 draft를 수정하고 싶을 때는 immer 미들웨어를 사용합니다. 여기서 **드래프트(draft)**는 원래 상태를 직접 고치는 객체가 아니라 Immer가 변경을 계산하기 위해 제공하는 값입니다. Zustand 미들웨어의 역할은 그 계산을 set의 입력 형식에 맞추는 것입니다.

```ts
// =======================
// 예제 7.3: 함수 업데이트만 produce로 변환합니다 (src/middleware/immer.ts 69~87행)
// =======================
type ImmerImpl = <T>(
  storeInitializer: StateCreator<T, [], []>,
) => StateCreator<T, [], []>

const immerImpl: ImmerImpl = (initializer) => (set, get, store) => {
  type T = ReturnType<typeof initializer>

  store.setState = (updater, replace, ...args) => {
    const nextState = (
      typeof updater === 'function' ? produce(updater as any) : updater
    ) as ((s: T) => T) | T | Partial<T>

    return set(nextState, replace as any, ...args)
  }

  return initializer(store.setState, get, store)
}

export const immer = immerImpl as unknown as Immer
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/immer.ts#L69-L87)

`updater`가 함수이면 `produce(updater)`로 바꿉니다. 이 호출은 현재 상태를 즉시 넣지 않은 형태이므로, 나중에 상태를 받아 다음 상태를 계산하는 함수를 만듭니다. 바닐라 set은 원래 함수형 업데이트를 실행할 수 있었으므로 이 결과를 받아 그대로 처리할 수 있습니다. 현재 상태를 읽는 시점을 바깥에서 앞당길 필요가 없습니다.

updater가 함수가 아니면 그대로 전달합니다. `setState({ count: 5 })` 같은 부분 객체 입력에까지 produce를 적용하지 않습니다. 함수 입력의 문법을 바꾸는 일과 객체 입력의 병합 규칙은 구분되어 있습니다. 원본 immer 테스트도 함수 입력, 객체 입력, 전체 교체를 각각 확인합니다.

`replace` 뒤의 `...args`는 다른 미들웨어가 쓰는 추가 인자를 통과시키기 위한 자리입니다. devtools의 액션 이름이 그 예입니다. draft를 다룬다고 나머지 호출 계약을 버리지 않습니다. 이 인자를 타입에서도 보존하는 방법이 8장의 `SkipTwo`와 오버로드 변환으로 이어집니다.

공개 `store.setState`를 새 함수로 바꾸고 초기화 함수에도 그 새 함수를 전달합니다. 따라서 액션 안의 set과 외부 API 모두 draft 문법을 사용할 수 있습니다. 실습은 중첩 profile의 visits를 증가시키고 이전 profile의 값과 참조가 유지되는지 확인합니다. 숫자만 1인지 확인하면 원본 상태를 직접 고친 잘못된 구현도 통과할 수 있으므로 이전 스냅샷을 함께 봅니다.

아무것도 바꾸지 않는 draft 함수도 실습에 있습니다. 현재 상태 참조가 그대로 남고 구독자에게 알리지 않습니다. ‘immer를 통과하면 항상 새 객체가 생긴다’는 설명이 틀렸다는 것을 보여 줍니다. 실제 변경을 하지 않은 계산이 같은 참조를 돌려주면 바닐라의 `Object.is` 검사가 이어서 동작합니다. 두 라이브러리의 역할이 서로 맞물립니다.

이 문법은 상태 밖의 임의 객체를 수정해도 되는 허가가 아닙니다. 미들웨어는 함수 입력을 produce에 넘길 뿐 모든 데이터 타입과 모든 외부 부수효과를 추적하는 장치를 추가하지 않습니다. 사용한 draft와 불변 갱신의 경계를 구분해야 이전 스냅샷이라는 약속도 유지됩니다.

## devtools는 연결이 없어도 초기화합니다

가장 긴 파일은 devtools입니다. 상태 변경을 외부 확장에 보내고, 확장에서 들어온 명령을 다시 상태에 반영해야 하기 때문입니다. 하지만 시작점은 단순합니다. 연결할 확장이 있는지 먼저 확인합니다.

```ts
// =======================
// 예제 7.4: 확장이 없는 환경의 빠른 반환 (src/middleware/devtools.ts 188~213행)
// =======================
const devtoolsImpl: DevtoolsImpl =
  (fn, devtoolsOptions = {}) =>
  (set, get, api) => {
    const { enabled, anonymousActionType, store, ...options } = devtoolsOptions

    type S = ReturnType<typeof fn> & {
      [store: string]: ReturnType<typeof fn>
    }
    type PartialState = Partial<S> | ((s: S) => Partial<S>)

    let extensionConnector:
      (typeof window)['__REDUX_DEVTOOLS_EXTENSION__'] | false
    try {
      extensionConnector =
        (enabled ?? import.meta.env?.MODE !== 'production') &&
        window.__REDUX_DEVTOOLS_EXTENSION__
    } catch {
      // ignored
    }

    if (!extensionConnector) {
      return fn(set, get, api)
    }

    const { connection, ...connectionInformation } =
      extractConnectionInformation(store, extensionConnector, options)
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/devtools.ts#L188-L213)

`enabled`가 명시되지 않으면 모드 조건으로 활성 여부를 정하고 `window.__REDUX_DEVTOOLS_EXTENSION__`에 접근합니다. 서버처럼 window 접근이 실패할 수 있는 환경은 try/catch로 넘깁니다. 연결 객체가 없으면 원래 `fn(set, get, api)`를 바로 실행합니다. 상태 관리 자체는 개발 도구의 존재에 의존하지 않습니다.

실습은 확장 속성을 제거한 뒤 실제 devtools 미들웨어를 사용해 증가 액션을 실행합니다. 숫자는 정상적으로 1이 됩니다. 이 검증에서 확장을 없는 척하면서 내부 연결 함수를 무조건 성공시키는 대역을 사용하지 않습니다. 실제 미들웨어의 빠른 반환 경로를 통과하게 합니다.

이 경로에서는 아래쪽에서 추가하는 `api.devtools`도 실행되지 않습니다. 타입에서 확장 메서드가 보이는 것과 현재 런타임 환경에서 연결이 만들어졌는지를 구분해야 합니다. cleanup을 호출하는 실습은 연결을 설치한 테스트에서 수행합니다. 타입 계약이 외부 확장의 존재를 보증해 주는 것은 아닙니다.

연결이 있으면 `extractConnectionInformation`으로 이동합니다. store 옵션이 없을 때는 새 연결을 만들고, store 옵션이 있으면 name을 기준으로 추적하는 연결을 재사용할 수 있습니다. 같은 도구 연결 안에 여러 스토어를 묶는 경우를 위한 코드입니다.

```ts
// =======================
// 예제 7.5: 연결을 새로 만들거나 같은 이름의 연결을 재사용합니다 (src/middleware/devtools.ts 131~154행)
// =======================
const extractConnectionInformation = (
  store: string | undefined,
  extensionConnector: NonNullable<
    (typeof window)['__REDUX_DEVTOOLS_EXTENSION__']
  >,
  options: Omit<DevtoolsOptions, 'enabled' | 'anonymousActionType' | 'store'>,
) => {
  if (store === undefined) {
    return {
      type: 'untracked' as const,
      connection: extensionConnector.connect(options),
    }
  }
  const existingConnection = trackedConnections.get(options.name)
  if (existingConnection) {
    return { type: 'tracked' as const, store, ...existingConnection }
  }
  const newConnection: ConnectionInformation = {
    connection: extensionConnector.connect(options),
    stores: {},
  }
  trackedConnections.set(options.name, newConnection)
  return { type: 'tracked' as const, store, ...newConnection }
}
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/devtools.ts#L131-L154)

여기서 `name`과 `store`는 같은 역할이 아닙니다. name은 추적 연결을 찾는 키가 되고, store는 그 연결 안에서 개별 스토어를 구분합니다. 이 구조를 모르면 두 옵션을 화면에 보이는 라벨 정도로만 생각하기 쉽습니다. 실제 소스는 연결 수명과 상태 묶음의 구조를 결정하는 데 사용합니다.

## 갱신 뒤의 상태와 액션을 보냅니다

연결을 얻으면 devtools는 setState를 감쌉니다.

```ts
// =======================
// 예제 7.6: 상태를 먼저 바꾸고 액션을 전송합니다 (src/middleware/devtools.ts 215~245행)
// =======================
    let isRecording = true
    api.setState = ((state, replace, nameOrAction: Action) => {
      const r = set(state, replace as any)
      if (!isRecording) return r
      const action: { type: string } =
        nameOrAction === undefined
          ? {
              type:
                anonymousActionType ||
                findCallerName(new Error().stack) ||
                'anonymous',
            }
          : typeof nameOrAction === 'string'
            ? { type: nameOrAction }
            : nameOrAction
      if (store === undefined) {
        connection?.send(action, get())
        return r
      }
      connection?.send(
        {
          ...action,
          type: `${store}/${action.type}`,
        },
        {
          ...getTrackedConnectionState(options.name),
          [store]: api.getState(),
        },
      )
      return r
    }) as NamedSet<S>
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/devtools.ts#L215-L245)

먼저 받은 set으로 상태를 바꾸고 그 반환값을 보관합니다. 기록 중이 아니면 바로 반환합니다. 기록 중이면 세 번째 인자를 액션 객체로 정규화하고 현재 상태를 읽어 보냅니다. 입력 partial을 보내는 것이 아니라 갱신 뒤 get의 결과를 보내므로 도구는 전체 현재 상태를 볼 수 있습니다.

명시한 문자열은 `{ type: 문자열 }`로 바뀌고 객체는 그대로 사용됩니다. 입력이 없을 때는 `anonymousActionType`, 호출자 이름, `anonymous` 순서로 type을 고릅니다. 무조건 anonymous라고 보내는 구현이 아닙니다. 이 기준 버전에서 추가로 읽어야 할 중요한 부분이 바로 호출자 이름 추론입니다.

store 옵션이 있으면 액션 type 앞에 store 이름을 붙이고, 다른 추적 스토어들의 현재 상태와 함께 상태 묶음을 보냅니다. 하나의 연결에서 어느 스토어의 액션인지 구분하기 위한 처리입니다. 반면 옵션이 없으면 해당 스토어의 현재 상태만 보냅니다. 전송 모양은 연결 방식과 함께 읽어야 합니다.

실습의 연결 대역은 init, send, subscribe, unsubscribe라는 경계를 제공합니다. 실제 Zustand 미들웨어가 그 대역을 발견해 연결하고 상태를 보냅니다. 도구 UI 전체를 만들지 않아도 옵션 전달, 초기 상태, 명시한 액션 이름, 기본 이름, cleanup 호출을 확인할 수 있습니다. 확인하지 않은 것은 실제 브라우저 확장의 시각적 표시이지, 미들웨어의 메시지 생성 경로가 아닙니다.

## 액션 이름을 스택에서 찾습니다

호출자 이름을 고르는 함수는 오류의 스택 문자열을 읽습니다. 이 코드는 버전에 따라 달라질 수 있는 구현 세부이므로 실제 줄을 그대로 보겠습니다.

```ts
// =======================
// 예제 7.7: 두 스택 형식에서 바로 다음 호출자를 찾습니다 (src/middleware/devtools.ts 169~186행)
// =======================
// V8 (Chrome/Edge/Node): "at [async|new] <name> (<source>)"
const v8StackLineRe = /^at (?:new |async )?(.+?) \(/
// SpiderMonkey (Firefox) / JavaScriptCore (Safari): "<name>@<source>"
const geckoStackLineRe = /^([^@]+)@/

function findCallerName(stack: string | undefined) {
  if (!stack) return undefined
  const traceLines = stack.split('\n')
  const apiSetStateLineIndex = traceLines.findIndex((traceLine) =>
    traceLine.includes('api.setState'),
  )
  if (apiSetStateLineIndex < 0) return undefined
  const callerLine = traceLines[apiSetStateLineIndex + 1]?.trim() || ''
  return (
    v8StackLineRe.exec(callerLine)?.[1] ||
    geckoStackLineRe.exec(callerLine)?.[1]
  )
}
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/devtools.ts#L169-L186)

먼저 `api.setState`가 들어 있는 줄을 찾고, 바로 다음 줄을 호출자 후보로 사용합니다. V8 형식에서는 at 뒤의 함수 이름을, Firefox와 Safari 계열 형식에서는 @ 앞의 이름을 찾습니다. V8 정규식은 new나 async 접두어를 이름에서 제외하도록 되어 있습니다. 파일 경로 안에 공백이 있어도 함수 이름 뒤의 여는 괄호를 기준으로 분리합니다.

스택이 없거나 기준 줄을 찾지 못하면 undefined를 반환합니다. 이 결과는 앞의 우선순위에서 anonymous로 이어집니다. 따라서 스택 이름 추론은 유용한 기본 표시이지만 안정적인 업무 액션 식별자로 의존하기에는 환경의 영향을 받습니다. 빌드와 런타임이 바꾸는 스택 형식보다 명시적으로 넘긴 type이 더 분명한 계약입니다.

원본 devtools 테스트에는 공백이 있는 경로, async 함수, 생성자, Firefox 형식의 스택을 직접 넣는 사례가 있습니다. 이 장의 실습도 실제 미들웨어가 만드는 Error의 stack만 통제합니다. setState와 send는 원본을 그대로 실행하고, V8 형식과 @ 형식에서 예상한 이름이 나오는지 확인합니다. 브라우저가 우연히 어떤 함수명을 붙였는지에 기대지 않는 결정적인 테스트입니다.

이 대역은 테스트가 끝나면 원래 Error로 복원합니다. 전역 오류 생성자를 바꾸는 일을 다른 테스트까지 남겨 두면 전혀 관계없는 실패의 스택도 달라질 수 있기 때문입니다. 테스트는 외부 입력인 스택 문자열만 통제하고 원본 이름 추론의 결과를 관찰합니다. 정규식을 복제해서 비교하는 방식이면 원본의 잘못된 동작을 놓칠 수 있습니다.

## 도구에서 온 상태를 다시 도구로 보내지 않습니다

devtools는 한 방향 로그만 제공하지 않습니다. 확장에 등록한 subscribe 콜백이 ACTION과 DISPATCH 메시지를 받아 상태를 되돌리거나 초기화합니다. 이때 도구가 보낸 상태를 다시 사용자 액션처럼 보내면 불필요한 기록이 생길 수 있으므로 별도 경로를 둡니다.

```ts
// =======================
// 예제 7.8: 도구에서 온 갱신은 기록을 잠시 멈춥니다 (src/middleware/devtools.ts 258~280행)
// =======================
    const setStateFromDevtools: StoreApi<S>['setState'] = (...a) => {
      const originalIsRecording = isRecording
      isRecording = false
      set(...(a as Parameters<typeof set>))
      isRecording = originalIsRecording
    }

    const initialState = fn(api.setState, get, api)
    if (connectionInformation.type === 'untracked') {
      connection?.init(initialState)
    } else {
      connectionInformation.stores[connectionInformation.store] = api
      connection?.init(
        Object.fromEntries(
          Object.entries(connectionInformation.stores).map(([key, store]) => [
            key,
            key === connectionInformation.store
              ? initialState
              : store.getState(),
          ]),
        ),
      )
    }
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/devtools.ts#L258-L280)

`setStateFromDevtools`는 현재 기록 여부를 기억하고 잠시 거짓으로 둔 뒤 원래 set을 호출합니다. 이후 이전 기록 상태를 복원합니다. 바로 아래에서 원래 초기화 함수를 `api.setState`로 실행하므로 일반 액션은 기록되는 통로를 받고, 도구에서 들어온 명령은 구분된 통로를 사용합니다.

초기 상태를 만든 뒤 연결에 init을 보내는 순서도 중요합니다. 초기화가 끝나기 전에는 바닐라 get이 아직 최종 상태를 제공하지 못할 수 있습니다. 원본은 지금 만든 initialState를 사용하고, 여러 스토어를 추적할 때도 현재 생성 중인 스토어만 그 반환값으로 채웁니다. 2장에서 보았던 초기화 순서의 제약이 여기에도 반영되어 있습니다.

redux와의 연결에서는 표식과 dispatch 함수가 실제로 존재하는지 확인합니다. 도구에서 보낸 일반 액션을 dispatch할 수 있고, `__setState`는 도구가 상태를 직접 설정하는 예약된 type으로 다룹니다. 원본의 메시지 처리에는 RESET, COMMIT, ROLLBACK, JUMP_TO_STATE 같은 여러 분기가 있습니다. 이 장은 각 도구 명령의 UI를 재현하기보다 일반 갱신과 도구 갱신이 다른 통로라는 점을 읽습니다.

마지막으로 cleanup은 연결의 unsubscribe가 함수이면 호출하고 추적된 스토어를 목록에서 제거합니다. 상태를 초기값으로 되돌리는 함수가 아닙니다. 5장에서 나눈 메모리 상태 리셋과 외부 자원 정리의 차이가 실제 미들웨어 API로 나타납니다. 연결을 만들었다면 그 수명이 끝날 때 정리할 소유자도 필요합니다.

## 정리하면

- redux는 reducer를 기본 set에 연결하고 API와 상태 양쪽에 dispatch 경로를 제공합니다.
- 선택 구독은 구독자마다 마지막으로 알린 선택값을 기억합니다. 즉시 콜백과 실제 등록의 순서도 관찰 결과를 바꿉니다.
- immer는 함수 업데이트를 produce로 변환하고 내부 set과 공개 API를 함께 연결합니다.
- devtools는 확장이 없으면 원래 초기화를 실행하고, 연결이 있으면 상태 갱신과 액션 전송을 감쌉니다.
- 액션 이름은 명시값, 설정한 기본값, 스택의 호출자 이름, anonymous 순으로 정해지며, 도구에서 온 갱신과 연결 정리는 별도 경로입니다.

제가 이 파일들에서 배운 것은 미들웨어를 한 단어로 묶어 이해하기보다 변경한 통로를 하나씩 표시하는 편이 정확하다는 점입니다. 같은 함수 모양 안에서도 추가 메서드, 구독 래퍼, 입력 변환, 외부 연결은 서로 다른 책임입니다. 소스의 대입과 전달 순서를 따라가면 그 책임이 드러납니다.

다음 장에서는 이 변화들을 타입스크립트가 어떻게 기억하는지 읽습니다. 런타임에 dispatch를 추가한 사실과 setState가 액션 이름을 받게 된 사실이 `StoreMutators`와 `Mutate`를 거쳐 최종 API에 나타나는 과정입니다.
