# 7장. 브라우저의 사건을 쿼리의 언어로 바꿉니다

저는 처음 Manager라는 이름의 파일들을 모아 놓고 하나의 큰 환경 객체를 예상했습니다. 하지만 `notifyManager`는 브라우저 연결을 모르고, `onlineManager`는 타이머를 만들지 않았습니다. `timeoutManager`가 있는데도 알림의 기본 예약은 그 객체를 거치지 않는 별도 함수를 사용했습니다. 이름이 비슷하다는 이유로 하나의 추상화라고 생각하면 오히려 코드가 이해되지 않았습니다.

이 다섯 파일은 서로 다른 외부 조건을 코어가 사용할 수 있는 작은 계약으로 바꿉니다. 알림은 언제 전달할지, 화면은 보이는지, 연결은 가능한지, 시간을 누가 예약할지, 현재 환경을 서버로 취급할지를 각각 다룹니다. 이번 장에서는 이 경계들을 따로 읽고, 실제 요청 정책은 어디에 남아 있는지 확인하겠습니다.

## batch는 상태 변경을 뒤로 미루지 않습니다

앞 장들에서 `notifyManager.batch`가 여러 번 등장했습니다. 이 이름만 보면 그 안의 콜백 전체를 다음 틱에 실행한다고 생각하기 쉽습니다. 하지만 원본은 콜백을 즉시 실행하고 중첩 횟수를 관리합니다.

```ts
// =======================
// 예제 7.1: 중첩된 batch의 실행과 종료 (packages/query-core/src/notifyManager.ts 69~81행)
// =======================
    batch: <T>(callback: () => T): T => {
      let result
      transactions++
      try {
        result = callback()
      } finally {
        transactions--
        if (!transactions) {
          flush()
        }
      }
      return result
    },
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/notifyManager.ts#L69-L81)

`transactions`를 늘린 다음 `callback()`을 그 자리에서 호출합니다. 끝나면 횟수를 줄이고 가장 바깥 batch가 끝났을 때만 `flush`합니다. 콜백의 반환값도 그대로 돌려줍니다. 그러므로 `batch` 안에서 Query state를 바꾸면 state는 즉시 바뀝니다. 뒤로 미뤄지는 것은 그 안에서 별도로 schedule된 알림입니다.

이 차이는 테스트에서도 중요합니다. `setQueryData` 직후 캐시 데이터는 새 값인데 DOM은 아직 옛 값일 수 있습니다. 코어 상태 변경은 이미 끝났고, 리액트에 전달할 알림은 예약되어 있기 때문입니다. 이것을 상태가 비동기적으로 저장된다고 설명하면 직접 캐시를 읽는 코드의 동작과 맞지 않습니다. 저장 시점과 관찰자에게 실행 기회를 주는 시점을 나누어야 합니다.

또 `finally` 안에서 횟수를 줄입니다. 콜백이 오류를 던져도 중첩 상태가 영원히 남아 이후 알림을 가두지 않도록 한 것입니다. 하지만 이 이름의 transaction을 데이터베이스 트랜잭션으로 받아들여서는 안 됩니다. 콜백이 오류를 던졌다고 이미 바뀐 Query state를 되돌리는 코드는 없습니다. 여기서 관리하는 것은 알림 큐의 묶음 경계입니다.

비동기 콜백을 넣으면 어떨까요? `callback()`이 프로미스를 반환해도 `batch`가 그것을 await하는 코드는 없습니다. 프로미스를 반환한 시점에 finally가 실행되고 배치 경계가 닫힙니다. 따라서 비동기 작업의 전체 기간을 하나의 batch로 묶는다고 생각하면 안 됩니다. 이 함수의 제네릭 반환 타입은 값을 보존하기 위한 것이지 비동기 수명을 자동으로 확장하는 장치가 아닙니다.

## schedule과 flush가 실제 예약을 합니다

알림을 나중으로 보내는 함수는 `schedule`입니다. 현재 batch 안인지에 따라 큐에 넣거나 스케줄러를 바로 부릅니다.

```ts
// =======================
// 예제 7.2: 알림을 모으고 원래 큐를 비우는 순서 (packages/query-core/src/notifyManager.ts 37~58행)
// =======================
  const schedule = (callback: NotifyCallback): void => {
    if (transactions) {
      queue.push(callback)
    } else {
      scheduleFn(() => {
        notifyFn(callback)
      })
    }
  }
  const flush = (): void => {
    const originalQueue = queue
    queue = []
    if (originalQueue.length) {
      scheduleFn(() => {
        batchNotifyFn(() => {
          originalQueue.forEach((callback) => {
            notifyFn(callback)
          })
        })
      })
    }
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/notifyManager.ts#L37-L58)

batch 안에서는 콜백을 배열에 쌓습니다. 바깥 batch가 끝나면 `flush`가 그 배열을 `originalQueue`로 잡고 현재 큐를 새 배열로 바꿉니다. 그런 다음 원래 큐를 처리할 작업을 예약합니다. 알림을 전달하는 도중 새로운 알림이 생겨도 이미 처리 중인 배열에 무작정 섞이지 않도록 경계를 만드는 것입니다.

이 큐는 동일한 콜백을 Set처럼 중복 제거하지 않습니다. 두 번 schedule하면 두 번의 호출이 배열에 남습니다. 한 번의 묶음으로 전달된다는 사실과 호출 횟수가 한 번으로 줄어든다는 사실은 다릅니다. 프레임워크가 여러 알림 뒤 하나의 렌더로 모을 수는 있지만, NotifyManager 자체가 모든 중복 함수를 지우는 것은 아닙니다.

`notifyFn`은 개별 알림을 감싸고, `batchNotifyFn`은 한 큐의 전달 전체를 감쌉니다. 테스트에서 개별 알림을 `act`로 감싸거나 다른 프레임워크의 배치 함수를 연결할 수 있는 두 자리입니다. 코어는 특정 프레임워크를 import하지 않고 함수를 통해 그 실행 문맥만 빌립니다. 같은 캐시 엔진을 리액트 밖에서도 사용할 수 있는 이유 중 하나입니다.

기본값은 두 함수 모두 전달받은 콜백을 그대로 호출합니다. 따라서 batch라는 이름이 있다고 특별한 리액트 전용 최적화가 항상 설치되어 있다고 가정하면 안 됩니다. 기본 코어 동작과 어댑터 또는 사용자가 주입한 동작을 구분해야 합니다. 이 파일은 가능한 연결 지점을 제공하고, 실제 어떤 함수를 넣을지는 사용하는 환경이 결정합니다.

## batchCalls는 인자를 가진 호출을 예약으로 바꿉니다

리액트 어댑터가 사용한 `batchCalls`는 일반 함수를 예약되는 함수로 감쌉니다. 인자도 클로저로 함께 보관합니다.

```ts
// =======================
// 예제 7.3: 호출을 예약하는 래퍼 (packages/query-core/src/notifyManager.ts 87~95행)
// =======================
    batchCalls: <T extends Array<unknown>>(
      callback: BatchCallsCallback<T>,
    ): BatchCallsCallback<T> => {
      return (...args) => {
        schedule(() => {
          callback(...args)
        })
      }
    },
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/notifyManager.ts#L87-L95)

원래 콜백을 직접 부르지 않고 `schedule`에 다시 콜백을 넘깁니다. 그래서 Observer가 이 래퍼를 동기적으로 호출해도 실제 `onStoreChange`는 스케줄러의 시점에 실행됩니다. 앞에서 QueryCache의 직접 리스너는 즉시 실행된다고 읽은 내용과 모순되지 않습니다. 어느 함수가 래퍼를 거치는지에 따라 통지의 시간이 달라집니다.

기본 스케줄러는 `systemSetTimeoutZero`입니다. 이것은 `setTimeout(callback, 0)`을 사용하는 함수이지 마이크로태스크를 사용하는 함수가 아닙니다. 프로미스 반응이 끝났다는 이유만으로 기본 알림 큐까지 모두 처리되었다고 볼 수 없습니다. 테스트가 데이터 프로미스를 기다린 다음에도 가짜 타이머의 알림 작업을 처리해야 할 수 있는 이유입니다.

스케줄러를 `queueMicrotask`로 바꾸면 예약 시점의 의미도 달라집니다. 원본은 이를 허용하지만 어느 쪽이 모든 앱에서 더 낫다고 정하지 않습니다. 렌더링 시스템의 배치 경계와 다른 예약 작업의 순서가 함께 바뀌므로, 성능 설정을 바꿀 때는 결과만 아니라 알림 순서도 확인해야 합니다. 실습에서는 기본 규칙을 유지해 본문과 같은 경계를 관찰합니다.

원본 `notifyManager.test.tsx`는 중첩 batch에서 알림이 전달되는 경우와 콜백이 오류를 던져도 큐가 처리되는 경우를 확인합니다. 이 테스트를 읽으면 이 객체의 핵심이 데이터 변경을 원자적으로 만드는 것이 아니라 알림 경계의 균형을 유지하는 것임을 알 수 있습니다. 오류가 나도 transactions가 원래 값으로 돌아가야 다음 작업이 정상적으로 예약됩니다.

## FocusManager가 말하는 포커스는 가시성에 가깝습니다

이제 시간 예약에서 브라우저 사건으로 이동하겠습니다. FocusManager는 이름과 달리 기본 설정에서 창의 focus 이벤트를 등록하지 않습니다. 현재 버전의 코드는 `visibilitychange`를 듣습니다.

```ts
// =======================
// 예제 7.4: 기본 가시성 이벤트 설치 (packages/query-core/src/focusManager.ts 20~37행)
// =======================
  constructor() {
    super()
    this.#setup = (onFocus) => {
      // addEventListener does not exist in React Native, but window does
      // oxlint-disable-next-line typescript/no-unnecessary-condition
      if (typeof window !== 'undefined' && window.addEventListener) {
        const listener = () => onFocus()
        // Listen to visibilitychange
        window.addEventListener('visibilitychange', listener, false)

        return () => {
          // Be sure to unsubscribe if a new handler is set
          window.removeEventListener('visibilitychange', listener)
        }
      }
      return
    }
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/focusManager.ts#L20-L37)

브라우저 이벤트가 오면 콜백을 인자 없이 호출합니다. 그러면 Manager가 현재 가시성을 다시 판단하고 구독자에게 알립니다. Query가 직접 document를 읽거나 각자 브라우저 리스너를 설치하지 않습니다. 여러 Query의 공통 환경 신호를 한곳에서 받아 코어의 boolean으로 바꾸는 것입니다.

원본 주석은 리액트 네이티브에서 window는 있어도 addEventListener는 없을 수 있다고 설명합니다. 그래서 window의 존재뿐 아니라 이벤트 메서드도 확인합니다. 브라우저에서 당연해 보이는 전역 객체가 모든 실행 환경에서 같은 기능을 갖는다고 가정하지 않은 것입니다. 이 검사는 Query의 비즈니스 로직 곳곳이 아니라 환경 경계에 모여 있습니다.

`setFocused`에 boolean을 주면 현재 판단을 명시적으로 덮어쓰고, undefined를 주면 기본 가시성 확인으로 돌아갑니다. 그래서 테스트나 다른 플랫폼에서 환경 신호를 직접 제공할 수 있습니다. 이때 true와 false뿐 아니라 undefined에도 별도의 의미가 있습니다. 자동 판단과 명시적 값의 구분을 위해 세 번째 상태를 사용한 것입니다.

```ts
// =======================
// 예제 7.5: 현재 포커스 판단 (packages/query-core/src/focusManager.ts 130~138행)
// =======================
  isFocused(): boolean {
    if (typeof this.#focused === 'boolean') {
      return this.#focused
    }

    // document global can be unavailable in react native
    // oxlint-disable-next-line typescript/no-unnecessary-condition
    return globalThis.document?.visibilityState !== 'hidden'
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/focusManager.ts#L130-L138)

기본 판단은 document가 hidden인지 봅니다. document가 없는 환경에서는 optional chaining 결과가 undefined이므로 hidden과 다르게 판단됩니다. 서버나 네이티브 환경에서 document가 없다는 이유로 항상 비활성 상태에 갇히지 않도록 한 기본값입니다. 실제 서버 환경의 재시도와 타이머 정책은 뒤에서 볼 EnvironmentManager가 별도로 결정합니다.

`setFocused`는 저장된 값이 달라질 때 알립니다. 반면 이벤트 설치 함수가 인자 없이 `onFocus`를 호출하면 현재 판단값을 다시 알려 줄 수 있습니다. 값의 변경과 환경 사건 자체가 완전히 같은 경로는 아닙니다. 자동 재요청은 그 사건을 받은 Query가 자신의 Observer 정책으로 판단하므로, Manager가 모든 중복 사건을 데이터 변경처럼 제거할 필요는 없습니다.

## OnlineManager는 연결을 확인하는 서버가 아닙니다

OnlineManager의 초기값은 true입니다. 시작 시 navigator.onLine을 읽어서 확정하는 코드가 아니라, online과 offline 이벤트를 받아 값을 바꿉니다. 따라서 이 값은 특정 API 서버가 반드시 응답한다는 보증이 아닙니다. 요청을 시작하거나 재개할지 판단하는 환경 신호입니다.

```ts
// =======================
// 예제 7.6: 연결 상태의 기본값과 브라우저 이벤트 (packages/query-core/src/onlineManager.ts 15~42행)
// =======================
export class OnlineManager extends Subscribable<Listener> {
  #online = true
  #cleanup?: () => void

  #setup: SetupFn

  constructor() {
    super()
    this.#setup = (onOnline) => {
      // addEventListener does not exist in React Native, but window does
      // oxlint-disable-next-line typescript/no-unnecessary-condition
      if (typeof window !== 'undefined' && window.addEventListener) {
        const onlineListener = () => onOnline(true)
        const offlineListener = () => onOnline(false)
        // Listen to online
        window.addEventListener('online', onlineListener, false)
        window.addEventListener('offline', offlineListener, false)

        return () => {
          // Be sure to unsubscribe if a new handler is set
          window.removeEventListener('online', onlineListener)
          window.removeEventListener('offline', offlineListener)
        }
      }

      return
    }
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/onlineManager.ts#L15-L42)

브라우저가 온라인이라고 해도 인증이 만료되거나 서버가 실패할 수 있습니다. 반대로 앱이 사용하는 캐시 계층에서 오프라인으로도 값을 얻을 수 있습니다. 그래서 Retryer에는 `networkMode`가 있고, 온라인 여부를 언제 조건으로 사용할지 정책을 정합니다. Manager는 이 모드마다 다른 답을 만드는 대신 자신이 아는 연결 상태만 제공합니다.

```ts
// =======================
// 예제 7.7: 연결 상태가 바뀔 때의 통지 (packages/query-core/src/onlineManager.ts 96~113행)
// =======================
  setOnline(online: boolean): void {
    const changed = this.#online !== online

    if (changed) {
      this.#online = online
      this.listeners.forEach((listener) => {
        listener(online)
      })
    }
  }

  /**
   * `isOnline` can be used to get the current online state.
   * @returns `true` if online.
   */
  isOnline(): boolean {
    return this.#online
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/onlineManager.ts#L96-L113)

같은 값으로 다시 설정하면 알리지 않습니다. 다른 값이면 먼저 내부 상태를 바꾸고 리스너에게 새 boolean을 전달합니다. 구독자가 콜백 안에서 `isOnline()`을 읽어도 전달받은 값과 같은 상태를 보게 됩니다. 상태를 먼저 확정하고 알리는 순서는 Query state 변경에서도 보았던 기본 계약입니다.

환경 이벤트 등록 함수를 교체할 수도 있습니다. 새 함수를 설치하기 전에 이전 정리 함수를 호출하므로 예전 온라인 판정과 새 판정이 동시에 사건을 보내지 않게 합니다. 외부 장치나 네이티브 연결 API를 쓰는 환경에서도 코어는 같은 boolean 계약을 유지할 수 있습니다. 단, 정리 함수를 반환하지 않는 설치 코드는 자신의 외부 리스너를 제대로 해제할 방법을 잃을 수 있습니다.

여기까지 읽으면 Manager가 Query를 직접 재요청하지 않는다는 점이 보입니다. Manager의 리스너 중 하나인 Client가 사건을 받고, Cache가 각 Query에 전달하고, Query가 요청을 원하는 Observer를 찾습니다. 외부 사건과 실행 정책 사이에 층이 있는 이유는 같은 포커스 사건에도 어떤 Query는 신선하고 어떤 Query는 비활성이고 어떤 Query는 이미 실행 중일 수 있기 때문입니다.

## TimeoutManager는 시간의 정책보다 제공자를 바꿉니다

신선도 타이머, 재시도 지연, GC는 모두 시간을 기다립니다. 이들을 플랫폼의 전역 타이머 함수에 바로 묶는 대신 TimeoutManager를 통하면 환경에 맞는 제공자를 지정할 수 있습니다. 기본 제공자는 여전히 일반적인 setTimeout과 setInterval을 사용합니다.

```ts
// =======================
// 예제 7.8: 전역 함수를 늦게 읽는 기본 타이머 제공자 (packages/query-core/src/timeoutManager.ts 51~69행)
// =======================
export const defaultTimeoutProvider: TimeoutProvider = {
  // We need the wrapper function syntax below instead of direct references to
  // global setTimeout etc.
  //
  // BAD: `setTimeout: setTimeout`
  // GOOD: `setTimeout: (cb, delay) => setTimeout(cb, delay)`
  //
  // If we use direct references here, then anything that wants to spy on or
  // replace the global setTimeout (like tests) won't work since we'll already
  // have a hard reference to the original implementation at the time when this
  // file was imported.
  setTimeout: (callback, delay) => setTimeout(callback, delay),
  clearTimeout: (timeoutId) =>
    clearTimeout(timeoutId as SystemTimerId | undefined),

  setInterval: (callback, delay) => setInterval(callback, delay),
  clearInterval: (intervalId) =>
    clearInterval(intervalId as SystemTimerId | undefined),
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/timeoutManager.ts#L51-L69)

주석은 왜 함수를 그대로 대입하지 않고 래퍼를 쓰는지 자세히 설명합니다. 모듈을 import할 때 `setTimeout` 참조를 고정해 두면 나중에 테스트가 전역 타이머를 바꾸어도 예전 함수를 계속 부르게 됩니다. `(callback, delay) => setTimeout(callback, delay)`로 감싸면 호출할 때 현재 전역 함수를 읽습니다. 이 작은 차이 덕분에 라이브러리를 먼저 import한 뒤 `vi.useFakeTimers()`를 켜도 기본 제공자가 가짜 시계를 사용합니다.

이 장의 실습은 그 주장을 직접 확인합니다. 실제 `timeoutManager`로 타이머를 예약하고 가짜 시간을 전진시키면 콜백이 정확한 경계에서 실행되어야 합니다. 내부 Timer를 가짜 객체로 바꾸는 것이 아니라 공개 타이머 경계와 실제 전역 타이머 교체가 함께 작동하는지 봅니다. 래퍼를 제거한 구현이라면 이 테스트의 의미가 달라집니다.

제공자를 바꾸는 기능은 큰 수의 긴 타이머를 묶어 관리하거나 플랫폼 기본 타이머의 한계를 다루는 데 사용할 수 있습니다. 하지만 이 파일이 그런 최적화를 기본으로 구현하는 것은 아닙니다. 인터페이스는 setTimeout, clearTimeout, setInterval, clearInterval 네 함수를 요구하고 실제 예약 방식은 제공자에게 맡깁니다. 확장점을 제공하는 것과 확장된 기능이 이미 동작하는 것은 구분해야 합니다.

타이머 ID 타입도 환경을 고려합니다. 브라우저의 숫자뿐 아니라 숫자로 변환할 수 있는 객체를 허용합니다. Node 계열의 타이머 핸들과 사용자 정의 제공자를 수용하려는 타입 경계입니다. 호출자는 반환된 핸들을 같은 제공자의 해제 함수에 넘겨야 합니다. 숫자처럼 보인다고 다른 제공자에서 같은 번호가 같은 타이머를 가리키지는 않습니다.

## 제공자는 타이머를 만들기 전에 정해야 합니다

`setTimeoutProvider`에는 이미 사용한 제공자를 다른 것으로 바꾸면 개발 환경에서 오류 메시지를 남기는 코드가 있습니다. 원본 주석이 설명하는 문제는 오래된 타이머를 새 제공자로 취소할 수 없다는 점입니다. 두 제공자가 같은 번호를 할당하면 전혀 다른 타이머를 취소할 수도 있습니다.

이 경고는 새 제공자로의 전환을 완전히 금지하는 예외가 아니라 위험한 전환을 알려 주는 진단입니다. 호출 후에는 제공자가 바뀝니다. 따라서 앱이 실제로 타이머를 만든 뒤 제공자를 바꾸고 경고만 무시하는 방식은 원래 의도와 맞지 않습니다. 초기화 단계에서 정한 제공자를 지속해서 사용하는 것이 각 핸들의 소유권을 지키는 방법입니다.

이것은 의존성 주입의 수명에 관한 사례이기도 합니다. 함수를 바꿀 수 있게 열어 놓았다고 언제든 바꿔도 같은 의미가 보장되는 것은 아닙니다. 이전 구현이 만든 자원을 새 구현이 해제해야 하는 순간 호환성 문제가 생깁니다. 설정 교체 기능을 설계할 때는 함수 시그니처뿐 아니라 이미 만들어진 자원의 소유자도 확인해야 합니다.

한편 NotifyManager의 기본 0밀리초 예약은 이 제공자를 사용하지 않습니다. 원본은 다음 이벤트 루프로 넘기기 위한 시스템 예약을 별도 함수로 둡니다.

```ts
// =======================
// 예제 7.9: 다음 틱을 위한 시스템 예약 (packages/query-core/src/timeoutManager.ts 258~260행)
// =======================
export function systemSetTimeoutZero(callback: TimeoutCallback): void {
  setTimeout(callback, 0)
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/timeoutManager.ts#L258-L260)

따라서 TimeoutProvider를 바꾸면 모든 알림 스케줄까지 바뀐다고 기대하면 안 됩니다. 긴 수명 타이머를 관리하는 요구와 다음 틱에 알림을 보내는 요구를 분리한 것입니다. 알림 시점을 바꾸려면 NotifyManager의 스케줄러를, staleTime이나 gcTime 예약 구현을 바꾸려면 TimeoutManager의 제공자를 봐야 합니다. 같은 setTimeout이라는 구현을 쓴다고 같은 정책 경계가 되는 것은 아닙니다.

## 서버 환경 여부는 함수로 다시 물을 수 있습니다

마지막은 EnvironmentManager입니다. 코어의 여러 파일은 import 시점의 상수 대신 `isServer()` 함수를 호출합니다. 기본 함수는 기존 환경 감지 값을 돌려주지만 다른 판단 함수를 지정할 수 있습니다.

```ts
// =======================
// 예제 7.10: 환경 판단 함수를 통한 조회 (packages/query-core/src/environmentManager.ts 7~14행)
// =======================

let isServerFn: IsServerValue = () => defaultIsServer

/**
 * Returns whether the current runtime should be treated as a server environment.
 * @returns `true` if the runtime is treated as a server.
 */
export const isServer = (): boolean => isServerFn()
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/environmentManager.ts#L7-L14)

```ts
// =======================
// 예제 7.11: 서버 환경 판단의 교체 (packages/query-core/src/environmentManager.ts 32~42행)
// =======================
export const environmentManager = {
  isServer,
  /**
   * Overrides the server check globally.
   * @param isServerValue - A function that returns whether the runtime should be treated as a
   * server.
   */
  setIsServer(isServerValue: IsServerValue): void {
    isServerFn = isServerValue
  },
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/environmentManager.ts#L32-L42)

기본 감지는 window가 없거나 Deno 전역이 있는 경우를 서버로 봅니다. 하지만 Service Worker처럼 window가 없어도 클라이언트에 가까운 정책을 원하는 환경이 있을 수 있습니다. 이 객체는 그 판단을 교체할 통로를 제공합니다. 특정 플랫폼 이름을 모든 Query 파일에서 계속 늘리는 대신 환경 분류를 한곳에서 조절할 수 있습니다.

이 판단은 기본 재시도 횟수, 기본 GC 시간, Observer 타이머 예약에 영향을 줍니다. 서버에서는 기본 재시도를 하지 않고 GC 시간을 무한대로 잡으며 Observer 타이머를 예약하지 않는 경로가 있습니다. 그렇다고 명시적으로 지정한 모든 옵션이 무시된다는 뜻은 아닙니다. 각 호출 지점이 서버 여부를 기본값에 사용하는지, 실행 자체의 조건으로 사용하는지 따로 읽어야 합니다.

이 값은 QueryClient마다 설정되는 옵션이 아니라 모듈에서 공유하는 판단 함수입니다. 테스트에서 바꿨다면 끝날 때 원래 판단으로 돌려놓아야 다음 테스트의 기본값을 바꾸지 않습니다. 사용자 정의 함수가 외부 변수를 읽게 할 수도 있으므로 조회할 때마다 결과가 달라질 수 있습니다. 다만 이미 만들어진 모든 객체와 타이머가 그 변화만으로 즉시 재구성되는 것은 아닙니다. 다음에 판단을 호출하는 경로에서 영향을 받습니다.

## 실습은 전역 경계를 빌렸다가 돌려놓습니다

`labs/03-tanstack-query/07-managers/managers.test.ts`는 실제 공개 Manager를 사용합니다. 알림 테스트는 batch 안에서 상태를 기록하고 예약된 콜백은 아직 실행되지 않았는지 확인한 뒤 가짜 타이머를 진행합니다. 중첩 batch가 콜백을 잃지 않는지, 두 번 예약한 호출이 두 번 전달되는지도 확인합니다. 배치와 중복 제거를 혼동하면 이 단언부터 맞지 않습니다.

포커스와 온라인 테스트는 실제 브라우저의 연결이 바뀌기를 기다리지 않습니다. 먼저 리스너를 등록한 다음 공개 setter로 정확한 변화를 보내고 전달된 값을 확인합니다. 테스트가 끝나면 리스너를 해제하고 포커스는 undefined, 온라인은 true로 돌려놓습니다. 환경 판단 함수도 원래 기본값으로 복원합니다. 이 정리가 없으면 개별 테스트는 통과해도 실행 순서에 따라 다른 결과가 나올 수 있습니다.

Query의 재개까지 확인하는 실습에서는 Client를 mount하여 Manager와 Cache의 연결을 실제로 사용합니다. Manager 콜백만 호출하고 Query의 요청이 재개되었다고 주장하지 않습니다. 외부 신호와 내부 실행이 연결되는 경계를 통과해야, 한쪽만 흉내 낸 테스트가 놓치는 문제를 잡을 수 있습니다. 코어의 작은 객체들을 읽는 이유도 결국 이 연결을 설명하기 위해서입니다.

## 정리하면

- NotifyManager의 batch는 즉시 실행되는 경계이고 실제 지연은 schedule이 담당합니다.
- 알림을 묶는 것은 동일한 호출을 제거하는 것과 다릅니다.
- FocusManager와 OnlineManager는 환경 신호를 제공하고 재요청 정책은 Query와 Observer에 남습니다.
- TimeoutManager는 제공자를 바꾸지만 다음 틱의 기본 알림 예약은 별도 경로입니다.
- EnvironmentManager는 환경 판단을 교체하며 테스트에서는 공유 설정을 반드시 복원합니다.

제가 이 파일들에서 배운 점은 외부 환경을 하나의 거대한 추상화로 묶지 않아도 된다는 사실입니다. 가시성, 연결, 시간, 서버 여부는 각각 작은 질문이며 바뀌는 이유도 다릅니다. 각 질문에 좁은 계약을 두면 Query는 브라우저의 세부사항 대신 자신이 해야 할 실행 정책에 집중할 수 있습니다.

다음 장에서는 이 타이머 경계 위에 있는 GC를 읽습니다. 시간이 지났다는 사실만으로 데이터를 삭제해도 될까요? Removable은 삭제 시점을 예약하지만 실제 제거 조건은 Query와 Mutation에 남겨 둡니다.
