# 10장. 복원이 끝났다는 것은 언제일까요

저장소에서 숫자 9를 읽었는데 서버가 만든 HTML에는 0이 있습니다. 이 차이는 언제 오류이고 언제 정상일까요? 처음에는 서버와 브라우저의 현재 상태가 다르면 곧바로 하이드레이션 문제가 생긴다고 생각하기 쉽습니다. 하지만 `getInitialState`와 `getState`를 따로 읽고 실제로 `hydrateRoot`를 실행해 보면 판단 기준이 더 구체적입니다. 같은 초기 스냅샷으로 연결한 뒤 복원된 현재 상태로 바뀌는 것은 가능한 흐름입니다.

이 장의 **하이드레이션(hydration)**에는 두 뜻이 있습니다. persist의 하이드레이션은 저장된 표현을 메모리 상태로 복원하는 작업입니다. 리액트의 하이드레이션은 서버 HTML에 브라우저의 리액트 트리를 연결하는 작업입니다. 둘은 서로 영향을 주지만 동일한 시작과 완료 시점을 갖지 않습니다. 이 두 작업을 하나의 로딩으로 묶으면 초기 화면이 무엇을 기다리는지 알기 어려워집니다.

9장에서 읽은 `persist.ts`로 돌아가 복원 시작, 성공, 실패의 순서를 살펴보겠습니다. 이어서 복원을 겹쳐 시작하거나 저장소를 지우는 경계를 확인하고, 마지막에는 실제 서버 렌더와 브라우저 연결을 테스트합니다. 실험적 ssrSafe가 막는 것과 해결하지 않는 것도 원본의 주석과 함께 읽겠습니다.

## 데이터 값으로 완료 여부를 알 수 없습니다

비동기 저장소의 getItem이 Promise를 반환하면 스토어 생성은 기본 상태로 먼저 끝날 수 있습니다. 그 뒤 읽기가 완료되면 저장값을 병합해 적용합니다. 따라서 생성 직후 count가 0이라고 저장 데이터가 없다고 판단할 수 없습니다. 아직 읽는 중일 수도 있고, 저장된 값 자체가 0일 수도 있습니다.

원본은 완료 여부를 상태 데이터와 별도로 보관합니다. hasHydrated는 복원 생명주기의 플래그이고, 저장소 안의 count는 도메인 데이터입니다. 두 값을 분리해 두어야 같은 숫자로 복원되었을 때도 완료 사실을 알 수 있습니다. 상태 변경 알림만으로 복원 완료를 추정하면 이 경우를 놓칠 수 있습니다.

동기 저장소에서는 반대로 createStore가 반환되기 전에 최초 복원이 끝날 수 있습니다. 그 뒤 완료 이벤트를 등록해도 이미 지나간 최초 이벤트를 다시 받지는 않습니다. 현재 완료 상태를 읽는 메서드와 이후 이벤트를 구독하는 메서드가 둘 다 필요한 이유입니다. 이벤트 하나만 기다리는 코드도, 플래그를 한 번 읽고 끝내는 코드도 모든 시점을 다루지 못합니다.

9장의 toThenable은 이 두 시간표를 보존했습니다. 동기 결과는 즉시 다음 단계를 실행하고, Promise가 있는 단계부터는 나중에 이어집니다. 그러므로 ‘persist는 항상 첫 렌더 뒤에 복원된다’거나 ‘생성 때 항상 끝난다’는 설명은 둘 다 부정확합니다. 사용하는 저장소와 migrate가 실제로 무엇을 반환하는지 확인해야 합니다.

## hydrate가 시작할 때 먼저 알리는 것들

복원 함수의 시작 부분입니다. 현재 상태가 아직 없을 수 있다는 주석이 길게 붙어 있습니다.

```ts
// =======================
// 예제 10.1: 복원 세대를 갱신하고 시작을 알립니다 (src/middleware/persist.ts 253~270행)
// =======================
  const hydrate = () => {
    if (!storage) return

    // On the first invocation of 'hydrate', state will not yet be defined (this is
    // true for both the 'asynchronous' and 'synchronous' case). Pass 'configResult'
    // as a backup  to 'get()' so listeners and 'onRehydrateStorage' are called with
    // the latest available state.

    // Increment version to invalidate any in-flight hydration
    const currentVersion = ++hydrationVersion
    hasHydrated = false
    hydrationListeners.forEach((cb) => cb(get() ?? configResult))

    const postRehydrationCallback =
      options.onRehydrateStorage?.(get() ?? configResult) || undefined

    // bind is used to avoid `TypeError: Illegal invocation` error
    return toThenable(storage.getItem.bind(storage))(options.name)
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L253-L270)

storage가 없으면 바로 끝납니다. 그다음 hydrationVersion을 증가시키고 이번 작업의 번호를 currentVersion에 기억합니다. hasHydrated를 거짓으로 바꾸고 시작 리스너들을 호출합니다. 이전 복원이 완료되었더라도 새 복원을 시작하면 다시 거짓이 됩니다. 한 번 참이 되면 영원히 유지되는 초기화 표식이 아닙니다.

시작 리스너에게는 `get() ?? configResult`를 전달합니다. 최초 자동 복원은 바닐라 생성 과정 안에서 시작되므로 아직 최종 state 대입이 끝나지 않았을 수 있습니다. 그런 경우에도 현재 코드가 만든 초기 상태는 configResult에 있습니다. 원본 주석이 설명하는 fallback은 실제 초기화 순서 때문에 필요합니다.

그다음 `onRehydrateStorage`를 호출하고 그 반환 함수를 후속 콜백으로 기억합니다. 이 옵션은 콜백을 반환할 수 있는 콜백입니다. 바깥 함수는 시작 시점의 상태를 받고, 안쪽 함수는 나중의 상태나 오류를 받습니다. 호출 하나의 앞뒤를 함께 묶고 싶을 때 사용하는 계약입니다.

마지막에는 저장소의 getItem을 bind해서 toThenable로 실행합니다. 메서드가 자신의 this를 기대하는 저장소도 호출 문맥을 유지할 수 있도록 하는 처리입니다. 원본 주석은 Illegal invocation 오류를 피하기 위해서라고 적습니다. 단순히 함수를 꺼내 넘기는 일에도 원래 객체와의 관계를 보존해야 하는 경우가 있습니다.

## 시작, 후속 콜백, 완료 이벤트는 순서가 있습니다

읽기와 migrate, merge를 지나 상태를 적용한 뒤에는 다음 단계가 실행됩니다.

```ts
// =======================
// 예제 10.2: 성공과 실패에서 서로 다른 통로를 사용합니다 (src/middleware/persist.ts 312~335행)
// =======================
      .then(() => {
        // Abort if a newer hydration has started
        if (currentVersion !== hydrationVersion) {
          return
        }
        postRehydrationCallback?.(get(), undefined)

        // It's possible that 'postRehydrationCallback' updated the state. To ensure
        // that isn't overwritten when returning 'stateFromStorage' below
        // (synchronous-case only), update 'stateFromStorage' to point to the latest
        // state. In the asynchronous case, 'stateFromStorage' isn't used after this
        // callback, so there's no harm in updating it to match the latest state.
        stateFromStorage = get()
        hasHydrated = true
        finishHydrationListeners.forEach((cb) => cb(stateFromStorage as S))
      })
      .catch((e: Error) => {
        // Abort if a newer hydration has started
        if (currentVersion !== hydrationVersion) {
          return
        }
        postRehydrationCallback?.(undefined, e)
      })
  }
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L312-L335)

먼저 더 최근 복원이 시작되지 않았는지 검사합니다. 유효한 작업이면 후속 콜백에 현재 상태와 undefined 오류를 전달합니다. 그 콜백이 다시 상태를 갱신했을 수 있으므로 get을 다시 읽어 stateFromStorage에 넣습니다. 그다음 hasHydrated를 참으로 바꾸고 완료 리스너를 호출합니다.

따라서 후속 콜백과 완료 리스너는 완전히 같은 시점의 다른 이름이 아닙니다. 후속 콜백은 완료 플래그를 참으로 바꾸기 전에 실행됩니다. 완료 리스너는 플래그가 참이 된 뒤 호출됩니다. 실습은 시작 이벤트, 옵션의 앞 콜백, 옵션의 뒤 콜백, 완료 이벤트가 이 순서로 기록되는지 확인합니다.

동기 복원에서 후속 콜백이 액션을 실행하는 경우도 별도 테스트로 확인합니다. 저장값 4를 복원한 뒤 콜백이 증가 액션을 실행하면 생성 결과는 5여야 합니다. 콜백 전의 복원값만 stateFromStorage에 남겼다면 바닐라 생성기의 마지막 대입에서 4로 돌아갈 수 있습니다. 주석이 설명한 ‘최신 상태를 다시 읽는다’는 선택이 실제로 막는 실패입니다.

실패 경로에서는 후속 콜백에 undefined 상태와 오류를 전달합니다. hasHydrated를 참으로 바꾸거나 성공 완료 리스너를 부르는 코드는 없습니다. 따라서 완료 이벤트만 기다리는 UI는 실패를 별도로 처리하지 않으면 계속 대기할 수 있습니다. 성공과 실패의 표시를 설계할 때 이 API의 의미를 구분해야 합니다.

또한 `await rehydrate()`가 끝났다는 사실만으로 성공을 단정하지 않아야 합니다. 복원 체인의 catch가 오류를 후속 콜백으로 전달할 수 있으므로, 완료된 작업과 성공한 복원은 다른 정보입니다. 실습의 실패 테스트는 반환된 작업을 기다린 뒤에도 hasHydrated가 거짓이고 완료 리스너가 호출되지 않았음을 확인합니다.

## persist API는 현재값과 이벤트를 함께 제공합니다

이제 스토어 밖에서 사용할 수 있는 메서드가 붙는 부분입니다.

```ts
// =======================
// 예제 10.3: 수동 복원과 생명주기 구독 API (src/middleware/persist.ts 337~369행)
// =======================
  ;(api as StoreApi<S> & StorePersist<StoreApi<S>, S, unknown>).persist = {
    setOptions: (newOptions) => {
      options = {
        ...options,
        ...newOptions,
      }

      if (newOptions.storage) {
        storage = newOptions.storage
      }
    },
    clearStorage: () => {
      ++hydrationVersion
      storage?.removeItem(options.name)
    },
    getOptions: () => options,
    rehydrate: () => hydrate() as Promise<void>,
    hasHydrated: () => hasHydrated,
    onHydrate: (cb) => {
      hydrationListeners.add(cb)

      return () => {
        hydrationListeners.delete(cb)
      }
    },
    onFinishHydration: (cb) => {
      finishHydrationListeners.add(cb)

      return () => {
        finishHydrationListeners.delete(cb)
      }
    },
  }
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L337-L369)

`rehydrate`는 내부 hydrate를 다시 실행합니다. `hasHydrated`는 현재 플래그를 읽습니다. `onHydrate`와 `onFinishHydration`은 각각 시작과 성공 완료 리스너 집합에 콜백을 등록하고 해제 함수를 반환합니다. 읽기와 구독을 나누는 구조가 기본 StoreApi와 닮아 있습니다.

hasHydrated를 컴포넌트에서 그냥 호출하면 그 호출 자체가 리액트 구독을 만드는 것은 아닙니다. 1장에서 getState를 한 번 읽어 둔다고 변경을 따라가지 않았던 것과 같은 이유입니다. UI가 완료 상태에 따라 바뀌어야 한다면 이벤트를 리액트의 관찰 경로와 연결해야 합니다. 아래 실습에서는 useSyncExternalStore로 이 작은 플래그의 읽기와 구독을 연결합니다.

해제 함수도 실제 동작의 일부입니다. 실습은 시작과 완료 콜백을 등록했다가 해제한 뒤 rehydrate를 실행합니다. 콜백은 호출되지 않지만 복원 자체는 성공해 hasHydrated가 참이 됩니다. 관찰을 그만두는 것과 작업을 취소하는 것은 다릅니다. 구독 해제 함수가 저장소 읽기를 중단시키는 취소 함수는 아닙니다.

setOptions는 기존 옵션에 새 옵션을 얕게 합칩니다. 새로운 storage가 truthy이면 내부 저장소 참조도 바꿉니다. 옵션을 바꾼다고 이 함수가 즉시 hydrate를 호출하지는 않습니다. 저장 키나 저장소를 바꾼 뒤 언제 새 값을 읽을지는 rehydrate의 호출과 함께 결정해야 합니다. 설정 변경과 작업 시작이 별도 메서드인 것입니다.

clearStorage는 저장 항목을 제거하고 hydrationVersion도 증가시킵니다. 메모리의 현재 상태를 초기값으로 바꾸는 set은 없습니다. ‘저장 데이터를 지운다’와 ‘지금 화면을 리셋한다’는 서로 다른 동작입니다. 5장에서 나눈 정리의 여러 책임이 이 API에서도 그대로 나타납니다.

## skipHydration은 읽기의 시작을 미룹니다

함수 끝에서는 자동 복원 여부를 판단합니다.

```ts
// =======================
// 예제 10.4: 자동 복원을 생략하고 초기 상태로 시작할 수 있습니다 (src/middleware/persist.ts 371~376행)
// =======================
  if (!options.skipHydration) {
    hydrate()
  }

  return stateFromStorage || configResult
}
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L371-L376)

skipHydration이 참이면 생성 중 hydrate를 호출하지 않습니다. 저장소에서 값을 읽는 시점을 호출자가 선택할 수 있습니다. 스토어와 persist API는 만들어지므로, 먼저 이벤트를 등록하거나 리액트의 첫 연결을 마친 뒤 rehydrate를 실행할 수 있습니다.

이 옵션은 저장값을 삭제하거나 앞으로의 저장을 끄는 옵션이 아닙니다. 갱신 경로의 setItem 래퍼는 그대로 있습니다. 자동으로 시작하는 최초 복원을 생략하는 역할입니다. 이름에 hydration이 붙은 옵션을 ‘persist 전체 비활성화’로 읽으면 상태를 바꿀 때 여전히 저장되는 동작이 의외일 수 있습니다.

또한 시작을 미뤘다고 서버와 브라우저의 초기 데이터가 자동으로 같아지지는 않습니다. 양쪽 초기화 함수가 서로 다른 값을 만들면 복원을 하지 않아도 첫 화면이 다릅니다. skipHydration은 시간표를 조절하는 도구이고, 동일한 초기 데이터와 요청별 소유권은 앞 장들에서 정한 별도 조건입니다.

## 시간을 기다리는 대신 읽기를 완료시킵니다

비동기 경계를 테스트할 때 필요한 것은 느린 디스크가 아니라 아직 끝나지 않은 읽기와 지금 끝나는 읽기를 구분하는 능력입니다. 실습의 deferred는 외부에서 resolve와 reject를 호출할 수 있는 Promise를 제공합니다.

```ts
// =======================
// 예제 10.5: 읽기 완료를 직접 제어하는 Promise
// labs/01-zustand/10-hydration/controlledStorage.ts
// =======================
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

Promise 생성자의 실행 함수는 동기적으로 호출되므로 반환하기 전에 resolve와 reject가 준비됩니다. 테스트는 저장소 getItem마다 이 객체를 하나씩 만들고 reads 배열에 보관합니다. 아직 resolve하지 않은 동안에는 실제 원본 persist가 읽기 완료를 기다립니다. 특정 시간을 지나야 끝나도록 하지 않습니다.

완료를 관찰할 때는 먼저 onFinishHydration에 신호를 등록하고 읽기 Promise를 해결합니다. 그러면 테스트가 기다리는 것은 ‘아마 충분한 시간이 지났음’이 아니라 원본이 실제로 완료 이벤트를 보냈다는 사실입니다. Vitest의 제한 시간 안에 신호가 오지 않으면 실패하므로 누락된 이벤트를 영원히 기다리지는 않습니다.

자동 복원 실험에서는 생성 직후 이미 getItem이 시작되어 있지만 읽기를 해결하지 않은 상태를 유지합니다. 그동안 완료 리스너를 등록하고 초기 DOM을 확인한 뒤 resolve합니다. 수동 복원 실험에서는 skipHydration으로 시작 자체를 미루어 리스너를 모두 먼저 등록합니다. 두 경우의 등록 시점 차이도 원본이 제공하는 시간표와 맞춥니다.

테스트 대역은 읽기 결과와 쓰기, 제거 호출을 기록하는 경계입니다. 실제 디스크의 영속성을 구현하려는 저장소가 아닙니다. JSON 왕복과 동기 저장은 9장의 localStorage 실습이 확인하고, 이 장은 원본 persist가 Promise의 완료 순서를 어떻게 해석하는지 확인합니다. 각 대역이 무엇을 증명할 수 있는지 분리해 둡니다.

## 나중에 시작한 복원이 우선합니다

복원 A를 시작한 뒤 B를 시작하고, B가 먼저 끝났다고 해 봅시다. A가 나중에 도착해서 B의 상태를 덮으면 화면이 과거 데이터로 돌아갑니다. 원본은 각 hydrate 호출에서 증가시킨 버전으로 이 경쟁을 막습니다.

merge 직전, 성공 후속 단계, 오류 처리 단계에서 currentVersion과 hydrationVersion이 같은지 확인합니다. 더 최근 호출이 번호를 바꾸었다면 이전 작업은 상태 적용이나 완료 통지를 하지 않고 끝납니다. 저장소 읽기 자체를 취소하는 것은 아니지만, 뒤늦은 결과를 현재 스토어에 적용하지 않도록 막습니다.

실습은 첫 복원과 둘째 복원을 연속으로 시작한 뒤 둘째 읽기를 count 2로 먼저 해결합니다. 둘째 작업을 기다린 다음 첫 읽기를 count 1로 해결하고 첫 작업도 기다립니다. 최종값은 2여야 합니다. 응답 순서를 테스트가 직접 결정하므로 기계의 처리 속도나 타이머 간격에 의존하지 않습니다.

이 계약은 ‘가장 나중에 완료된 결과가 이긴다’가 아닙니다. 가장 나중에 시작한 유효한 복원이 우선합니다. 새 복원이 실패했다고 오래된 복원의 결과를 되살리는 fallback도 이 검사에는 없습니다. 작업의 권한을 새 호출에 넘기는 정책입니다. 오류 경로에서도 오래된 작업이 현재 복원의 오류처럼 보고되지 않도록 같은 번호를 확인합니다.

clearStorage가 번호를 증가시키는 이유도 여기에서 드러납니다. 읽기가 진행 중일 때 저장소를 지워도, 이미 시작한 읽기 Promise가 나중에 저장값을 반환할 수 있습니다. 그 결과를 그대로 적용하면 지운 값을 되살리게 됩니다. 번호를 바꾸면 진행 중인 복원의 적용 권한도 함께 사라집니다.

실습은 복원을 시작하고 메모리 값을 9로 바꾼 뒤 clearStorage를 호출합니다. 그다음 오래된 읽기를 1로 완료해도 메모리는 9이고 완료 이벤트도 오지 않습니다. 제거 호출의 키도 확인합니다. 현재 상태를 지우지 않으면서 진행 중 복원을 무효화한다는 두 효과를 함께 볼 수 있습니다.

## 복원 경쟁과 사용자 변경의 충돌은 다릅니다

hydrationVersion이 있다고 모든 덮어쓰기 문제가 해결되는 것은 아닙니다. 하나의 복원만 진행 중인데 사용자가 count를 100으로 바꾸고, 나중에 저장소에서 count 42가 도착하면 어떻게 될까요? 새 hydrate가 시작된 것이 아니므로 작업 번호는 여전히 유효합니다. 기본 merge는 저장값을 뒤에 펼치므로 42가 우선할 수 있습니다.

이 장의 테스트는 그 경우를 실제로 확인합니다. 하나의 읽기를 대기시킨 동안 사용자 setState를 실행하고, 이후 저장값을 해결합니다. 최종 count는 42입니다. 여러 복원 사이의 오래된 결과를 막는 장치와 현재 사용자 입력을 보존하는 정책은 서로 다른 문제입니다.

원본 비동기 persist 테스트에도 사용자 변경 뒤 저장값이 합쳐지는 사례가 있습니다. 테스트 제목만 읽고 사용자 변경이 언제나 보존된다고 판단하면 안 됩니다. 실제 merge의 펼침 순서와 마지막 단언을 읽어야 무엇이 우선하는지 알 수 있습니다. 원본 테스트도 이름이 아니라 실행 내용이 근거입니다.

사용자 입력을 우선해야 한다면 복원 중 입력을 허용할지, merge에서 어떤 필드를 우선할지, 저장 데이터와 현재 데이터의 의미를 어떻게 구분할지 정해야 합니다. 단순히 최신 get을 merge에 넘긴다는 사실만으로 충돌 해결 정책이 완성되지는 않습니다. 원본은 현재 상태를 제공하고, 그 위에서 어떤 값을 남길지는 merge 계약에 맡깁니다.

## 서버 기준값과 복원된 현재값을 나눕니다

이제 리액트의 하이드레이션으로 이동하겠습니다. persist는 configResult를 getInitialState의 결과로 두고, 복원값을 현재 상태에 적용했습니다. 그리고 react.ts는 세 번째 스냅샷 함수에서 getInitialState를 사용했습니다. 두 파일의 결정이 연결되는 부분입니다.

```ts
// =======================
// 예제 10.6: 리액트가 두 시점의 상태를 따로 읽습니다 (src/react.ts 26~37행)
// =======================
export function useStore<TState, StateSlice>(
  api: ReadonlyStoreApi<TState>,
  selector: (state: TState) => StateSlice = identity as any,
) {
  const slice = React.useSyncExternalStore(
    api.subscribe,
    React.useCallback(() => selector(api.getState()), [api, selector]),
    React.useCallback(() => selector(api.getInitialState()), [api, selector]),
  )
  React.useDebugValue(slice)
  return slice
}
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/react.ts#L26-L37)

서버에서 만든 스토어의 초기값이 0이고 브라우저에서도 초기화 함수가 0을 만든다고 해 보겠습니다. 브라우저 localStorage에는 9가 있어서 동기 복원 뒤 현재값은 9일 수 있습니다. 그래도 브라우저의 최초 연결에 제공하는 getInitialState는 0입니다. 서버 HTML과 첫 기준값이 일치한 뒤 현재 스냅샷 9로 갱신될 수 있습니다.

실습은 실제 `renderToString`으로 서버 HTML을 만들고 DOM에 넣은 다음 `hydrateRoot`로 연결합니다. 클라이언트 스토어의 현재값이 이미 9라는 사실을 연결 전에 확인합니다. 연결 뒤에는 DOM이 9를 보여 주고 onRecoverableError가 호출되지 않아야 합니다. 현재값이 다르다는 이유만으로 자동 오류라고 말할 수 없다는 직접적인 증거입니다.

반대 실험에서는 서버 초기값을 0, 클라이언트 초기값을 1로 만듭니다. 저장소는 비워 두어 복원을 원인에서 제외합니다. 이번에는 onRecoverableError가 호출되고 클라이언트 값으로 화면이 복구됩니다. 문제의 원인이 persist가 존재한다는 사실이 아니라 두 환경의 첫 스냅샷 불일치라는 것을 나누어 확인합니다.

이 두 실험을 한 문장으로 줄이면 무엇이 빠질까요? ‘복원값이 다르면 오류’라고 하면 정상 경로를 놓치고, ‘getInitialState가 있으니 SSR은 안전’이라고 하면 서로 다른 초기 데이터 문제를 놓칩니다. 서버가 출력한 값, 브라우저의 첫 기준값, 복원된 현재값을 세 칸으로 나누어 적는 편이 더 정확합니다.

직접 getState를 읽어 만든 서버 출력이나 다른 외부 조건이 끼어들면 별도의 판단이 필요합니다. 이 실습은 원본 useStore를 통해 숫자를 읽는 경로를 검증합니다. 실제 Next.js 라우팅과 서버 캐시 전체를 실행한 것은 아닙니다. 요청별 격리는 5장의 인스턴스 테스트가, 리액트 HTML 연결은 여기의 실제 서버 렌더와 hydrateRoot가 각각 확인합니다.

## 완료 플래그도 외부 스토어처럼 연결합니다

복원이 끝나기 전에는 동일한 대기 화면을 보이고, 끝난 뒤 저장값을 보여 주고 싶을 수 있습니다. 실습은 hasHydrated의 읽기와 이벤트를 useSyncExternalStore에 연결합니다.

```tsx
// =======================
// 예제 10.7: 복원 상태를 리액트에 구독시킵니다
// labs/01-zustand/10-hydration/HydratedCounter.tsx
// =======================
export function useHasHydrated(store: PersistedCounter) {
  const subscribe = useCallback((notify: () => void) => {
    const stopStart = store.persist.onHydrate(notify)
    const stopFinish = store.persist.onFinishHydration(notify)
    return () => { stopStart(); stopFinish() }
  }, [store])
  return useSyncExternalStore(subscribe, store.persist.hasHydrated, () => false)
}

export function HydratedCounter({ store }: { store: PersistedCounter }) {
  const hydrated = useHasHydrated(store)
  const count = useStore(store, (state) => state.count)
  useEffect(() => { void store.persist.rehydrate() }, [store])
  return <output>{hydrated ? `count:${count}` : 'restoring'}</output>
}
```

구독 함수는 시작과 완료 이벤트 둘 다 알림으로 연결합니다. 새 복원을 시작하면 false로, 성공하면 true로 다시 읽을 수 있어야 하기 때문입니다. 반환하는 해제 함수는 두 등록을 모두 정리합니다. 서버 스냅샷은 false이므로 서버와 브라우저의 첫 연결에서 같은 fallback을 사용할 수 있습니다.

컴포넌트는 이 플래그와 실제 count를 각각 구독합니다. 이펙트에서 rehydrate를 호출하고, 복원 전에는 restoring을, 복원 뒤에는 count를 보여 줍니다. 스토어는 skipHydration으로 생성하므로 서버 렌더 중에는 읽기가 시작되지 않습니다. 테스트는 서버 HTML이 restoring이고 읽기 목록이 비어 있는지부터 확인합니다.

브라우저 연결을 마치면 이펙트가 읽기를 시작합니다. 아직 Promise를 해결하지 않았으므로 화면은 restoring입니다. 완료 신호를 먼저 준비하고 count 5로 읽기를 해결한 뒤 DOM과 오류 콜백을 확인합니다. 같은 fallback에서 시작해 실제 복원값으로 이동하는 전체 흐름을 타이머 없이 관찰합니다.

이 컴포넌트는 성공 경로를 설명하는 실습입니다. 읽기가 실패하면 hasHydrated는 false로 남으므로 실패 화면과 재시도 정책은 별도로 연결해야 합니다. 실패 자체의 콜백 계약은 앞의 테스트에서 확인하지만 이 작은 UI가 모든 오류 UX를 제공한다고 주장하지 않습니다. 완료 플래그와 오류 정보를 각각 어디에서 얻는지가 분명해야 다음 기능을 올바르게 붙일 수 있습니다.

## ssrSafe라는 이름의 범위를 읽습니다

마지막으로 실험적인 미들웨어를 보겠습니다. 원본은 이름보다 먼저 상태를 밝히는 주석을 붙여 두었습니다.

```ts
// =======================
// 예제 10.8: 변경될 수 있다고 명시한 실험적 SSR 미들웨어 (src/middleware/ssrSafe.ts 3~25행)
// =======================
// This is experimental middleware. It will be changed before finalizing it.
// https://github.com/pmndrs/zustand/discussions/2740
// TODO Not very happy with the middleware name. Will revisit it later.
export function ssrSafe<
  T extends object,
  U extends object,
  Mps extends [StoreMutatorIdentifier, unknown][] = [],
  Mcs extends [StoreMutatorIdentifier, unknown][] = [],
>(
  config: StateCreator<T, Mps, Mcs, U>,
  isSSR: boolean = typeof window === 'undefined',
): StateCreator<T, Mps, Mcs, U> {
  return (set, get, api) => {
    if (!isSSR) {
      return config(set, get, api)
    }
    const ssrSet = () => {
      throw new Error('Cannot set state of Zustand store in SSR')
    }
    api.setState = ssrSet
    return config(ssrSet as never, get, api)
  }
}
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/ssrSafe.ts#L3-L25)

주석의 “It will be changed before finalizing it.”는 최종 확정 전에 바뀔 것이라고 직접 말합니다. 이 책은 그 미래 형태를 예상하지 않고 기준 버전의 코드를 읽습니다. 공개 진입점에서 unstable_ssrSafe라는 이름으로 내보내는 사실도 이 성격과 맞습니다. 주석에 링크된 논의의 결론을 여기서 추측하지 않습니다.

isSSR의 기본값은 window가 없는지로 정합니다. 서버 모드가 아니면 config를 그대로 실행합니다. 서버 모드이면 오류를 던지는 ssrSet을 만들고 api.setState를 그 함수로 바꾼 뒤 초기화 함수에도 같은 함수를 넘깁니다. 액션 안의 set과 외부 API 갱신을 모두 막는 구조입니다.

실습은 jsdom 환경에서도 두 번째 인자에 true를 명시해 서버 경로를 실행합니다. 액션과 외부 setState가 같은 종류의 오류를 던지고 상태는 그대로인지 확인합니다. false를 명시한 테스트에서는 정상적으로 갱신됩니다. 테스트 환경의 window 존재 여부에 우연히 기대지 않고 각 분기를 직접 선택합니다.

이 미들웨어는 요청별 스토어를 만들지 않고, 저장값을 서버로 보내지도 않고, 두 환경의 초기 데이터를 일치시키지도 않습니다. 현재 코드가 막는 것은 지정된 서버 모드에서의 set 경로입니다. 이름의 safe를 모든 SSR 문제의 보증으로 읽으면 5장의 소유권과 이 장의 스냅샷 조건을 놓칠 수 있습니다. 실제 구현이 제공하는 경계만큼 사용해야 합니다.

## 정리하면

- persist 복원과 리액트 HTML 연결은 다른 작업이며, 데이터 값만으로 복원 완료를 알 수 없습니다.
- 시작 이벤트, onRehydrateStorage의 전후 콜백, 성공 완료 이벤트에는 정해진 순서가 있습니다. 실패는 후속 오류 콜백으로 관찰합니다.
- hydrationVersion은 더 오래된 복원의 적용을 막습니다. clearStorage도 진행 중 작업을 무효화하지만 메모리 상태를 지우지는 않습니다.
- 서버 HTML, 브라우저 초기 스냅샷, 복원된 현재 상태를 구분해야 불일치의 원인을 찾을 수 있습니다.
- skipHydration과 완료 구독으로 시작 시점을 조절할 수 있고, 실험적 ssrSafe는 서버 모드의 set 경로만 막습니다.

제가 이 장에서 가장 중요하게 보는 점은 ‘끝났다’는 말을 작업별로 나누어야 한다는 것입니다. 저장소 읽기 완료, 상태 적용, 성공 통지, 서버 HTML 연결은 같은 순간이 아닙니다. 각 순간을 공개 API와 테스트의 신호로 구분하면 늦게 도착한 데이터도 추측 대신 순서로 설명할 수 있습니다.

이것으로 Zustand의 작은 스토어에서 시작한 읽기를 마칩니다. 다음 부에서는 React Hook Form이 입력 요소의 값과 폼 상태, 구독을 어떻게 나누는지 살펴봅니다. 상태를 어디에 두고 누가 언제 변화를 관찰하는지 묻는 습관은 그 코드에서도 계속 이어질 것입니다.
