# 10장. 하이드레이션 2: 복원 시점과 SSR

## 이 장의 질문

저장소에서 값을 읽는 데 시간이 걸린다면 첫 화면은 무엇을 표시해야 할까. 서버가 만든 HTML과 브라우저가 복원한 상태가 다르면 언제 하이드레이션 오류가 생길까. 이 장에서는 복원의 시작, 성공, 실패를 명시적으로 관찰하고, 서버 스냅샷과 현재 상태를 분리해 실제 `hydrateRoot`로 검증한다. 시간 운에 기대지 않고 Promise를 직접 완료시키는 저장소를 사용한다.

하이드레이션(hydration)이라는 단어는 이 문맥에서 두 가지 일을 가리킨다. persist의 하이드레이션은 저장소 표현을 읽어 메모리 스토어에 복원하는 일이다. React의 하이드레이션은 서버가 만든 HTML에 클라이언트의 React 트리를 연결하는 일이다. 둘은 관련되지만 같은 작업이 아니다. 저장소 복원이 끝나지 않아도 React 하이드레이션은 진행될 수 있고, React가 연결을 마친 뒤에 저장소 복원이 끝날 수도 있다.

이 둘을 하나의 “로딩”이라고 뭉뚱그리면 문제의 원인을 찾기 어렵다. 서버 HTML을 생성한 값, 클라이언트 초기 스냅샷, 복원된 현재 상태라는 세 값을 분리해서 적어야 한다. 같은 스토어에도 `getInitialState`와 `getState`가 따로 있는 이유가 여기에서 드러난다.

## 비동기 저장소에서는 초기 상태가 먼저 존재한다

9장의 동기 저장소는 생성 함수가 돌아오기 전에 복원이 끝날 수 있었다. 비동기 저장소는 getItem이 Promise를 돌려주므로 초기화 함수가 먼저 원래 상태를 반환한다. 그 상태로 스토어가 생성되고, 나중에 Promise가 해결되면 persist가 저장된 상태를 병합해 set으로 적용한다.

따라서 `createStore(persist(...))` 직후의 숫자가 초기값 0이라고 저장 데이터가 없다는 뜻은 아니다. 아직 읽기가 끝나지 않았을 수 있다. 반대로 값이 0이라는 사실만으로 복원이 끝났다고 판단할 수도 없다. 저장된 값 자체가 0일 수 있기 때문이다. 데이터 값과 복원 상태는 독립적인 정보다.

원본의 [`hydrate` 253~268행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L253-L268)은 복원 시작 때 완료 플래그를 거짓으로 바꾸고 시작 리스너와 `onRehydrateStorage`를 호출한다. 처음 복원할 때는 바닐라 초기화가 아직 끝나지 않아 `get()`이 없을 수 있으므로 `configResult`를 대체 입력으로 사용한다. 이는 초기화 순서에 맞춘 구체적인 분기다.

## 시간 대신 완료 신호를 제어하기

테스트에 실제로 느린 저장소는 필요 없다. “아직 완료되지 않음”과 “지금 완료함”을 직접 제어할 수 있으면 된다. 이를 위해 외부에서 resolve와 reject를 호출할 수 있는 Promise를 만든다.

`labs/01-zustand/10-hydration/controlledStorage.ts`

```ts
export function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (reason: unknown) => void
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { promise, resolve, reject }
}
```

Promise 생성자의 실행 함수는 생성 과정에서 동기적으로 실행되므로 반환하기 전에 resolve와 reject가 할당된다. 여기서 definite assignment 표시는 그 초기화 관계를 타입에 전달한다. 임의의 지연 뒤 할당될 값에 무조건 느낌표를 붙이는 방식과 다르다. 구현의 동기 초기화 계약이 근거다.

이 도구를 저장소에 연결하면 getItem 호출마다 독립된 대기 객체를 만들 수 있다.

`labs/01-zustand/10-hydration/controlledStorage.ts`

```ts
export function createControlledStorage() {
  const reads: Array<ReturnType<typeof deferred<string | null>>> = []
  const writes: Array<[string, string]> = []
  const storage: StateStorage = {
    getItem: () => {
      const read = deferred<string | null>()
      reads.push(read)
      return read.promise
    },
    setItem: (name, value) => { writes.push([name, value]) },
    removeItem: () => {},
  }
  return { storage, reads, writes }
}
```

이 저장소는 비동기 읽기와 쓰기 기록을 제공하지만 실제 디스크를 사용하지 않는다. 제거는 이번 생명주기 실습에서 의미 있는 상태를 지우지 않는 최소 계약이다. 이를 범용 영속 저장소라고 사용하지 않는다. 테스트가 관찰하려는 것은 읽기 완료 순서와 persist의 적용 순서다. 실제 localStorage 왕복은 9장의 테스트가 맡았다.

고정 sleep을 사용하면 테스트가 빨리 끝나는 기계에서는 불필요하게 기다리고 느린 환경에서는 충분히 기다리지 못할 수 있다. 여기서는 읽기 Promise를 직접 해결하고 `onFinishHydration`의 완료 Promise나 `rehydrate()` 반환값을 기다린다. Vitest의 테스트 제한 시간이 끝나기 전에 신호가 와야 하므로 신호 누락은 테스트 실패로 드러난다. 완료 시점을 추측하지 않는다.

## 초기 상태와 복원 상태를 DOM에서 확인하기

실습의 스토어 팩터리는 원본 persist를 사용한다. 저장소, 초기 숫자, 자동 복원 생략 여부를 인자로 받는다. 요청별 또는 테스트별로 새 인스턴스를 만들 수 있도록 모듈 싱글턴으로 고정하지 않는다.

`labs/01-zustand/10-hydration/HydratedCounter.tsx`

```tsx
export function createPersistedCounter(storage: StateStorage, initialCount = 0, skipHydration = true) {
  return createStore(persist(() => ({ count: initialCount }), {
    name: 'counter',
    storage: createJSONStorage<{ count: number }>(() => storage),
    skipHydration,
  }))
}
```

첫 비동기 테스트는 자동 복원을 켠 상태로 생성한다. getItem은 시작되지만 아직 해결하지 않는다. 스토어의 `hasHydrated()`는 거짓이고 화면은 `count:0`이다. 완료 리스너를 등록한 다음 저장값 7로 읽기 Promise를 해결하고 그 완료 신호를 기다린다. 이제 현재 상태와 화면은 7이며 `getInitialState()`는 여전히 0이다.

이 테스트에서 완료 리스너를 등록한 뒤 읽기 Promise를 해결한다는 순서가 중요하다. Promise를 먼저 해결하고 나중에 이벤트를 기다리면 이미 지나간 완료 신호를 놓칠 수 있다. 동기 저장소에서는 생성 중에 복원이 끝나므로 스토어를 받은 뒤 등록한 완료 리스너가 최초 완료를 받지 못하는 것이 자연스럽다. 그래서 “완료 이벤트 구독”과 “현재 완료 상태 읽기”가 둘 다 필요하다.

원본 [비동기 완료 상태 테스트 643~667행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/tests/persistAsync.test.tsx#L643-L667)은 API로 완료 여부를 확인하는 경로를 검증한다. 원본 테스트의 fake timer 구성과 달리 이 책의 실습은 직접 제어하는 Promise를 사용해 같은 의미를 타이머 없이 확인한다.

## `onRehydrateStorage`는 전후 두 단계다

이 옵션은 복원 전에 호출되는 함수이며, 선택적으로 복원 후 함수를 반환한다. 첫 함수는 복원 시작 시점에 이용 가능한 상태를 받는다. 반환한 함수는 성공하면 복원된 상태와 `undefined` 오류를 받고, 실패하면 `undefined` 상태와 오류를 받는다. 이름만 보고 완료 후 콜백 하나라고 이해하면 호출 시점이 어긋난다.

원본 [`266~270행`](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L266-L270)에서 첫 함수를 호출해 후속 콜백을 저장한다. 성공 경로의 [`317~326행`](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L317-L326)은 후속 콜백을 호출한 뒤 최신 상태를 다시 읽고 완료 플래그를 참으로 만들며 완료 리스너를 실행한다. 후속 콜백이 상태를 바꿀 수 있기 때문에 그 뒤의 상태를 다시 반영하는 것이다.

이 순서에서 후속 콜백이 호출되는 순간과 `hasHydrated`가 참이 되는 순간을 구별해야 한다. 콜백 안에서 완료 플래그를 읽어 모든 단계가 끝났다고 가정하면 소스 순서와 맞지 않는다. 완료 리스너는 플래그를 참으로 설정한 뒤 호출된다. 로그와 테스트에서 사건 이름을 구체적으로 붙이면 이런 차이를 볼 수 있다.

실습의 수동 복원 테스트는 시작 구독, before 콜백, after 콜백, 완료 구독의 순서를 문자열 배열에 기록한다. 초기 상태 0과 저장 상태 4에 대해 기록은 `start:0`, `before:0`, `after:4`, `finish:4`다. 각 이벤트의 값까지 확인하므로 단지 네 콜백이 호출되었다는 것보다 강한 계약을 검증한다.

## `hasHydrated`, `onHydrate`, `onFinishHydration`

원본 [`persist` API 337~369행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L337-L369)은 완료 상태를 읽는 함수와 시작·완료 리스너 등록 함수를 제공한다. 등록 함수들은 해제 함수를 반환한다. React 컴포넌트 수명이 끝나면 연결을 정리할 수 있어야 한다는 기본 구독 계약과 같다.

`hasHydrated()`는 값을 읽는 일반 함수다. 컴포넌트에서 한 번 호출했다고 그 플래그 변화가 자동으로 재렌더를 일으키지는 않는다. 이 점은 1장의 모듈 변수 실험과 같다. 값은 존재하지만 React와의 통지 연결이 별도로 필요하다. 상태 숫자를 읽는 `useStore` 구독만으로 완료 플래그의 모든 변화를 감지한다고 가정하지 않는다. 복원 결과가 같은 숫자일 수도 있기 때문이다.

실습은 이 플래그도 작은 외부 스냅샷으로 취급한다. 시작과 완료 이벤트에 같은 notify를 연결하고 `hasHydrated`를 현재 스냅샷 읽기로 사용한다. 서버 스냅샷은 언제나 거짓으로 정한다.

`labs/01-zustand/10-hydration/HydratedCounter.tsx`

```tsx
export function useHasHydrated(store: PersistedCounter) {
  const subscribe = useCallback((notify: () => void) => {
    const stopStart = store.persist.onHydrate(notify)
    const stopFinish = store.persist.onFinishHydration(notify)
    return () => { stopStart(); stopFinish() }
  }, [store])
  return useSyncExternalStore(subscribe, store.persist.hasHydrated, () => false)
}
```

성공 완료만 구독하면 수동 재복원을 시작할 때 참에서 거짓으로 돌아간 상태를 놓칠 수 있다. 시작 이벤트도 연결하면 다시 복원 중이라는 상태를 표시할 수 있다. 구독 함수는 store가 바뀔 때만 새로 만들어지도록 `useCallback`을 사용한다. 반환한 정리 함수는 두 리스너를 모두 제거한다.

서버 스냅샷을 거짓으로 정한 이유는 서버 HTML과 클라이언트 최초 하이드레이션에서 공통 fallback을 사용하기 위해서다. 브라우저 현재 플래그가 이미 참이어도 최초 서버 스냅샷은 별도로 정의된다. 이는 “서버는 저장소 상태를 모른다”는 표시 정책이다. 서버가 이미 필요한 사용자별 데이터를 갖고 있고 그 값을 바로 보여 주려는 앱이라면 다른 일치 전략을 설계할 수 있다.

## 실패는 성공 완료가 아니다

비동기 저장소가 읽기 오류를 내면 원본 catch 경로는 후속 콜백에 오류를 전달한다. [`328~334행`](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L328-L334)은 이 경로에서 성공 완료 플래그를 참으로 바꾸거나 완료 리스너를 호출하지 않는다. 실습은 read Promise를 reject한 뒤 오류 콜백, 완료 이벤트 부재, 거짓 플래그, 초기 상태 유지를 함께 확인한다.

따라서 `hasHydrated()` 하나를 모든 복원 작업의 종료 상태라고 사용하면 오류 상황에서 계속 대기 화면이 남을 수 있다. 이 장의 `HydratedCounter`는 성공 경로의 표시 전략을 설명하는 최소 컴포넌트다. 제품 UI에는 오류 표시와 재시도 또는 초기값으로 계속하기 같은 정책을 추가해야 한다. 성공 여부와 시도 종료 여부를 같은 boolean 하나로 표현할 수 있는지 먼저 생각해야 한다.

`await store.persist.rehydrate()`가 끝났다는 사실만으로 성공을 단정하는 것도 피한다. 원본은 복원 체인의 오류를 후속 콜백으로 전달하며 catch가 처리한 결과를 반환할 수 있다. 호출자는 오류 콜백이나 자신이 정의한 상태를 통해 결과를 확인해야 한다. 테스트에서도 예외가 바깥으로 reject될 것이라고 가정하지 않고 공개 생명주기 신호를 검사한다.

## `skipHydration`과 명시적인 시작

`skipHydration: true`이면 생성 시 자동 복원을 실행하지 않는다. 원본 [`371~375행`](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L371-L375)은 이 조건만 검사한 뒤 초기 결과를 반환한다. 나중에 `persist.rehydrate()`를 호출하면 같은 hydrate 함수를 실행한다. 원본 [자동 복원 생략 테스트 669~720행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/tests/persistAsync.test.tsx#L669-L720)에서도 명시 호출 전후의 상태를 확인한다.

실습의 수동 테스트는 스토어를 만든 직후 controlled storage의 읽기 목록이 비어 있는지 확인한다. 시작과 완료 리스너를 먼저 등록하고 rehydrate를 호출한 뒤 첫 읽기를 해결한다. 자동 복원의 첫 시작 이벤트를 놓칠 수 있다는 문제도 이 순서에서는 없다. 언제 시작할지 애플리케이션이 결정하는 것이다.

단, 자동 복원을 생략한다고 쓰기도 자동으로 중단되는 것은 아니다. persist는 이미 set 경로를 감쌌다. 복원 전에 사용자가 상태를 바꾸면 저장소를 새 값으로 덮어쓸 수 있다. 복원 전에 편집을 허용할지, UI를 막을지, 초기 상호작용을 어떻게 병합할지는 별도의 정책이다. `skipHydration`을 저장소 동작 전체의 일시 정지 스위치로 이해해서는 안 된다.

## 여러 복원이 겹칠 때

두 rehydrate를 연속 호출하고 두 번째 읽기가 먼저 끝난 뒤 첫 번째가 늦게 끝난다고 하자. 아무 보호가 없다면 오래된 첫 결과가 새 결과를 덮어쓸 수 있다. 기준 원본에는 `hydrationVersion` 카운터가 있다. 시작 때 증가시키고 각 복원 흐름이 자기 버전을 기억한다. 적용과 완료 지점에서 현재 버전과 다르면 해당 흐름을 무시한다.

원본 [`262~263행`](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L262-L263)과 [`296~315행`](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L296-L315)을 함께 읽으면 “마지막에 완료된 요청”이 아니라 “가장 나중에 시작한 복원”이 유효하다는 것을 알 수 있다. 두 시간 순서를 구분해야 한다.

실습은 controlled storage에 두 개의 읽기를 만든다. 두 번째를 숫자 2로 먼저 해결하고 기다린 뒤 첫 번째를 숫자 1로 해결한다. 최종 상태는 2다. 타이머를 늦추는 방식이 아니라 완료 순서를 직접 뒤집기 때문에 기계 속도와 관계없이 같은 상황을 재현한다. 원본 [중복 복원 테스트 935~979행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/tests/persistAsync.test.tsx#L935-L979)도 마지막 복원만 적용되는 계약을 확인한다.

이 보호는 모든 종류의 상태 경쟁을 자동 해결하지 않는다. 저장소 읽기가 진행되는 동안 일반 사용자 액션이 발생하면 저장값과 현재값을 어떻게 합칠지는 merge 정책에 달려 있다. 복원 세대 번호는 오래된 복원 흐름의 적용을 막는 장치이지 사용자 편집의 우선순위를 결정하는 도메인 규칙이 아니다.

## SSR에서 구분해야 할 세 값

이제 서버 렌더링(server-side rendering, SSR)으로 돌아오자. 서버가 만든 HTML은 어떤 스냅샷에서 나왔는가. 클라이언트가 기존 HTML에 연결할 때 읽는 스냅샷은 무엇인가. 연결 후 현재 상태를 읽으면 무엇이 나오는가. 이 세 질문에 답하면 “저장값이 다르다”는 말만으로 하이드레이션 오류를 예측하지 않게 된다.

3장에서 읽은 [`react.ts` 30~34행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/react.ts#L30-L34)은 현재 읽기에 `getState`, 서버 스냅샷 읽기에 `getInitialState`를 사용한다. persist는 [`getInitialState` 245행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L245-L245)을 복원 전 `configResult`로 고정한다. 따라서 동기 localStorage 복원으로 현재 상태가 9가 되어도 초기 스냅샷은 0일 수 있다.

실습의 첫 SSR 테스트는 서버 스토어와 클라이언트 스토어를 따로 만든다. 서버 저장소는 비어 있고 초기 숫자는 0이다. 브라우저 저장소에는 9를 미리 넣고 클라이언트 스토어도 초기 숫자 0으로 만든다. 생성 직후 클라이언트 `getState().count`는 9지만 서버 HTML은 0을 표시한다. `hydrateRoot`로 연결하면 복구 가능한 하이드레이션 오류 없이 최종 화면이 9가 되는지 확인한다.

이 결과는 저장값이 서버의 표시값과 다르면 반드시 오류가 난다는 주장에 대한 반례다. 최초 연결 때 사용하는 초기 스냅샷이 일치하므로 그 경로는 맞는다. 이후 현재 상태를 반영하는 업데이트가 일어난다. 다만 화면에서 초기값이 잠깐 보였다가 바뀌는 사용자 경험이 원하는 것인지는 다른 문제다. 오류가 없다는 것과 표시 정책이 적절하다는 것을 구분한다.

## 실제 불일치는 초기 스냅샷에서 재현하기

두 번째 SSR 테스트는 서버 초기 숫자를 0, 클라이언트 초기 숫자를 1로 만든다. 저장소는 둘 다 비어 있고 자동 복원도 하지 않는다. 이번에는 서버 HTML과 클라이언트가 최초에 읽는 `getInitialState()`가 다르다. `hydrateRoot`의 `onRecoverableError`가 호출되는지 확인하고 최종 화면이 클라이언트 값 1이 되는지 검사한다.

오류 메시지의 긴 문장을 고정하지 않는다. 우리가 검증하려는 계약은 서로 다른 초기 스냅샷이 하이드레이션 불일치를 만든다는 것이다. React의 진단 문구가 바뀌어도 이 의미는 같다. 또한 오류를 숨기는 옵션으로 테스트를 통과시키지 않는다. 복구 이벤트를 실제로 관찰하고 왜 발생했는지 데이터 경로로 설명한다.

이 실험은 요청 격리와도 별개다. 서버와 클라이언트에 각각 새 스토어를 만들었으므로 공유 싱글턴 문제는 없지만 초기 데이터가 다르면 불일치는 생긴다. 5장의 요청별 생성과 이번 장의 같은 초기 데이터 사용은 모두 필요할 수 있는 서로 다른 조건이다.

## 표시를 복원 완료 뒤로 미루는 패턴

저장된 사용자 설정을 복원하기 전에는 숫자나 테마의 기본값을 잠깐 보이고 싶지 않을 수 있다. 이 경우 서버와 클라이언트 최초 렌더에서 공통 fallback을 표시하고, effect에서 복원을 시작한 뒤 완료 상태가 참이 되면 실제 UI를 보여 줄 수 있다.

`labs/01-zustand/10-hydration/HydratedCounter.tsx`

```tsx
export function HydratedCounter({ store }: { store: PersistedCounter }) {
  const hydrated = useHasHydrated(store)
  const count = useStore(store, (state) => state.count)
  useEffect(() => { void store.persist.rehydrate() }, [store])
  return <output>{hydrated ? `count:${count}` : 'restoring'}</output>
}
```

훅은 조건 없이 호출한다. 복원되지 않았다고 `useStore` 호출 자체를 건너뛰지 않는다. 표시만 조건부로 바꾼다. 스토어는 `skipHydration: true`로 만들었으므로 서버 렌더 과정에서 저장소 읽기를 시작하지 않으며, effect가 실행되는 클라이언트 시점에 복원을 시작한다.

테스트는 서버 HTML이 `'restoring'`인지, 서버 렌더 후 읽기 목록이 비어 있는지 확인한다. 클라이언트 하이드레이션을 수행하면 effect가 읽기를 하나 시작하지만 아직 해결하지 않았으므로 fallback이 남아 있다. 읽기 Promise를 5로 해결하고 완료 이벤트를 기다리면 `count:5`가 보인다. 이 전체 흐름에서 `onRecoverableError`는 호출되지 않아야 한다.

이 패턴은 간단하지만 비용도 있다. 저장된 상태를 알아야 보여 줄 수 있는 영역은 복원 전까지 정보가 적은 fallback을 표시한다. 서버가 이미 알고 있는 공개 콘텐츠까지 모두 가릴 필요는 없다. 복원이 필요한 작은 영역만 경계로 나누면 첫 화면의 유용한 부분을 유지할 수 있다. 어떤 콘텐츠가 서버에서도 결정 가능한지와 어떤 값이 브라우저 저장소에만 있는지 구분하는 것이 설계의 출발점이다.

effect는 마운트와 정리 정책에 따라 다시 실행될 수 있으므로 복원이 한 번만 호출된다고 모든 환경에서 가정하지 않는다. 원본의 세대 번호가 중복 복원 적용을 제어하지만, 저장소 읽기 자체의 횟수나 외부 부수 효과를 제거해 주는 것은 아니다. 실제 앱에서 요청 수명을 관리하는 위치와 effect의 책임을 정해야 한다. 이 장의 렌더 횟수 및 읽기 횟수 테스트는 Strict Mode로 감싸지 않은 명시적 테스트 구조를 기준으로 한다.

## 실험 기능: `ssrSafe`

기준 소스에는 `ssrSafe` 미들웨어가 있으며 공개 진입점에서는 `unstable_ssrSafe`라는 이름으로 내보낸다. [`src/middleware.ts` 17행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware.ts#L17-L17)에서 그 별칭을 확인할 수 있다. 기능의 안정성을 이름만 보고 추측하지 않고 파일의 주석을 먼저 읽는다.

`sources/zustand/src/middleware/ssrSafe.ts` [3~5행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/ssrSafe.ts#L3-L5)

```ts
// This is experimental middleware. It will be changed before finalizing it.
// https://github.com/pmndrs/zustand/discussions/2740
// TODO Not very happy with the middleware name. Will revisit it later.
```

첫 문장은 실험 기능이며 최종 확정 전에 바뀔 것이라고 명시한다. 따라서 이 장에서는 안정된 장기 API로 권장하지 않고 기준 버전의 구현을 짧게 확인한다. [`13~23행`](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/ssrSafe.ts#L13-L23)은 기본적으로 `typeof window === 'undefined'`로 SSR 여부를 판단하며 명시 인자로 바꿀 수도 있다. SSR이 아니면 원래 초기화 함수를 그대로 실행한다.

SSR로 판단되면 set 호출이 예외를 던지도록 만들고 공개 `api.setState`도 같은 함수로 바꾼다. 실습은 jsdom에 window가 있으므로 두 번째 인자를 `true`로 명시해 이 경로를 실행한다. 내부 액션과 외부 setState가 모두 정해진 오류를 내고 상태는 0으로 남는지 확인한다.

이 미들웨어는 요청별 스토어를 자동으로 만들지 않는다. 서버와 클라이언트의 초기 데이터를 맞추거나 저장소 복원을 관리하지도 않는다. 서버에서 상태를 쓰는 동작을 막는 좁은 보호다. 5장의 요청 격리와 이번 장의 스냅샷 일치 전략을 대체한다고 해석하지 않는다. 이름에 safe가 있다고 모든 SSR 문제를 해결하는 것은 아니다.

## 원본과 실습의 범위

- 비동기 실습은 원본 persist를 사용한다. 9장의 최소 syncPersist에 불완전한 비동기 기능을 추가하지 않았다.
- 저장소 대역은 읽기 완료와 실패 순서를 제어한다. 실제 IndexedDB, 네트워크 저장소, 브라우저 확장 저장소를 실행한 것은 아니다.
- SSR 검증은 실제 `renderToString`과 `hydrateRoot`를 jsdom에서 실행한다. 특정 서버 프레임워크의 스트리밍, 캐시, 배포 설정까지 검증하지 않는다.
- 완료 UI는 성공 경로의 최소 패턴이다. 오류 시 계속하기, 재시도, 편집 중 충돌 해결 정책은 별도로 설계해야 하며 오류 생명주기 자체는 테스트했다.
- ssrSafe는 원본 주석대로 실험 기능으로 다루고, 명시적 SSR 분기의 쓰기 차단만 검증했다.

## 정리와 연습 문제

복원값, 복원 완료, React의 최초 스냅샷은 서로 다른 정보다. Promise를 직접 제어하면 비동기 순서를 추측하지 않고 검증할 수 있다. 서버와 클라이언트의 초기 스냅샷을 맞추고, 필요하다면 공통 fallback과 effect 복원으로 표시 시점을 나눈다. 기본 스토어의 초기 참조에서 시작한 설계가 영속화와 SSR까지 연결되는 것이다.

1. 복원 오류를 표시하고 다시 rehydrate할 수 있는 UI를 추가하라. 해답 방향은 성공 완료 플래그와 오류 상태를 분리하고, 오류 뒤 새 시도의 시작을 관찰하는 것이다.
2. async migrate가 별도의 Promise를 반환하는 저장소를 만들어 읽기 완료와 마이그레이션 완료를 따로 제어하라. 해답 방향은 데이터 읽기가 끝났다고 전체 복원이 완료된 것은 아님을 확인하는 것이다.
3. 복원 도중 사용자 액션으로 count를 바꾸고 기본 merge가 어떤 값을 남기는지 확인하라. 해답 방향은 복원 세대 보호와 업무상의 우선순위 규칙을 구분하고 필요한 merge를 명시하는 것이다.
4. 서버 초기값과 클라이언트 초기값은 같게 유지하되 브라우저 저장값만 바꾸어 하이드레이션을 반복하라. 해답 방향은 현재 상태의 차이와 초기 스냅샷의 차이가 다른 결과를 만든다는 점을 확인하는 것이다.
