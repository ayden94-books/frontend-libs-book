# 4장. 같은 일을 기다리는 사람은 여럿일 수 있습니다

저는 요청 중복 제거 테스트를 읽다가 프로미스 두 개의 참조를 비교하고 싶어졌습니다. 같은 작업을 공유한다면 같은 프로미스여야 할 것 같았습니다. 그런데 `Query.fetch`의 선언 앞에는 `async`가 붙어 있습니다. 내부에서 기존 프로미스를 반환하더라도 바깥 호출자가 받는 프로미스는 별개일 수 있습니다. 중요한 것은 포장 객체가 같은지가 아니라 실제 요청 함수가 한 번 실행되는지였습니다.

앞 장에서 두 호출이 같은 Query를 찾는 과정은 확인했습니다. 이제 그 Query가 이미 진행 중인 작업을 어떻게 재사용하는지, 한 번의 실패를 언제 최종 실패로 바꾸는지 읽겠습니다. 이 두 질문은 떨어져 있지 않습니다. 여러 호출이 같은 작업을 기다린다면 중간 재시도와 취소도 모두 같은 실행의 일부여야 하기 때문입니다.

## 완료된 데이터보다 진행 중인 작업이 먼저 공유됩니다

캐시가 비어 있는 동안 두 컴포넌트가 같은 키를 요청한다고 생각해 봅시다. 첫 호출은 아직 데이터가 없어서 요청을 시작합니다. 두 번째 호출도 데이터만 확인한다면 똑같이 요청을 시작할 것입니다. 성공한 값을 나중에 하나로 합쳐도 네트워크 중복은 이미 발생한 뒤입니다. 따라서 **중복 제거(deduplication)**는 완료된 값이 아니라 진행 중인 실행을 공유해야 합니다.

`Query.fetch`는 함수의 앞부분에서 바로 그 실행을 확인합니다. 옵션을 새로 적용하기도 전에 현재 요청 상태와 Retryer의 상태를 살핍니다.

```ts
// =======================
// 예제 4.1: 진행 중인 실행을 재사용하는 분기 (packages/query-core/src/query.ts 703~723행)
// =======================
  async fetch(
    options?: QueryOptions<TQueryFnData, TError, TData, TQueryKey>,
    fetchOptions?: FetchOptions<TQueryFnData>,
  ): Promise<TData> {
    if (
      this.state.fetchStatus !== 'idle' &&
      // If the promise in the retryer is already rejected, we have to definitely
      // re-start the fetch; there is a chance that the query is still in a
      // pending state when that happens
      this.#retryer?.status() !== 'rejected'
    ) {
      if (this.state.data !== undefined && fetchOptions?.cancelRefetch) {
        // Silently cancel current fetch if the user wants to cancel refetch
        this.cancel({ silent: true })
      } else if (this.#retryer) {
        // make sure that retries that were potentially cancelled due to unmounts can continue
        this.#retryer.continueRetry()
        // Return current promise if we are already fetching
        return this.#retryer.promise
      }
    }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L703-L723)

요청 상태가 `idle`이 아니고 Retryer가 이미 거부된 상태도 아니라면, 기본적으로 기존 작업을 재사용할 수 있습니다. 기존 Retryer가 있으면 `continueRetry`를 호출하고 그 프로미스를 반환합니다. 마지막 관찰자 해제로 중단했던 재시도를 새 관찰자가 다시 허용할 수 있게 한 것입니다. 하나의 Query에 새 관심이 생겼다고 이미 시작한 작업을 무조건 버리지 않습니다.

여기서 `status() !== 'rejected'` 조건을 지나치지 않아야 합니다. Retryer의 프로미스는 이미 거부되었는데 Query의 상태 전이는 아직 처리 중인 틈이 있을 수 있습니다. 요청 상태만 보고 그 실행을 재사용하면 다시 시작해야 할 호출이 이미 끝난 실패를 받게 됩니다. 실행의 실제 완료 여부와 화면에 보이는 상태가 바뀌는 시점 사이를 함께 확인하는 방어입니다.

또 이 분기는 전달된 새 옵션을 적용하기 전에 반환할 수 있습니다. 따라서 진행 중인 요청에 두 번째 호출이 다른 `queryFn`을 넘겼다고 현재 작업이 그 함수로 바뀌지는 않습니다. 요청을 공유한다는 것은 실행 도중의 의미도 공유한다는 뜻입니다. 같은 키에 서로 다른 데이터를 뜻하는 함수를 넣지 말아야 한다는 앞 장의 규칙이 여기서도 필요합니다.

기존 데이터를 가진 재요청에서는 다른 선택도 가능합니다. `cancelRefetch`가 참이면 현재 작업을 조용히 취소하고 새 작업을 시작합니다. 다만 데이터가 없는 최초 요청에는 이 분기가 적용되지 않습니다. 아무 데이터도 없는 동안 같은 호출이 들어왔다고 최초 요청을 계속 취소해 버리면 결과를 얻기 어려워질 수 있습니다. 원본은 최초 로딩과 이미 보여 줄 데이터가 있는 갱신을 구분합니다.

## 한 실행 안에 여러 시도가 들어갑니다

Query 자체가 재시도 반복문을 모두 갖고 있지는 않습니다. `retryer.ts`는 함수를 실행하고, 실패하면 정해진 정책에 따라 다시 실행하며, 필요하면 멈추거나 이어 가는 객체를 만듭니다. Query와 Mutation이 같은 Retryer를 사용하지만 실행 함수와 상태 알림 콜백은 각자 넘깁니다. 실행 제어와 도메인 상태 전이를 분리한 것입니다.

```ts
// =======================
// 예제 4.2: 실행 전체를 대표하는 프로미스 (packages/query-core/src/retryer.ts 149~165행)
// =======================
export function createRetryer<TData = unknown, TError = DefaultError>(
  config: RetryerConfig<TData, TError>,
): Retryer<TData> {
  let isRetryCancelled = false
  let failureCount = 0
  let continueFn: ((value?: unknown) => void) | undefined
  let status: RetryerStatus = 'pending'
  let promiseResolve: (data: TData) => void
  let promiseReject: (error: TError) => void

  const promise = new Promise<TData>((resolve, reject) => {
    promiseResolve = resolve
    promiseReject = reject
  })
  promise.catch(noop)

  const isResolved = () => status !== 'pending'
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/retryer.ts#L149-L165)

외부에서 기다리는 프로미스는 여기서 한 번 만들어집니다. 각 시도의 프로미스가 실패할 때마다 이 바깥 프로미스가 거부되는 것은 아닙니다. 다시 시도할 수 있다면 바깥 프로미스는 계속 pending으로 남습니다. 성공하거나 재시도 기회를 다 썼거나 취소되었을 때 비로소 끝납니다. 그래서 여러 호출자가 같은 실행을 기다리는 동안 중간 실패 때문에 각각 다른 결과를 받지 않습니다.

`promise.catch(noop)`는 내부 프로미스의 거부를 관찰하는 처리입니다. 원래 프로미스를 성공으로 바꾸는 것이 아닙니다. 그 프로미스를 기다리는 호출자는 여전히 실패를 받을 수 있습니다. 오류를 소비한 새 프로미스를 원래 값 대신 반환하지 않는 한, `.catch`를 붙였다는 사실만으로 모든 사용자의 오류가 사라지지는 않습니다. 이후 하이드레이션에서도 같은 형태를 만나게 됩니다.

실행 상태는 `pending`, `resolved`, `rejected`로 따로 관리합니다. Query의 `status`와 이름 일부가 비슷하지만 같은 값은 아닙니다. Retryer 상태는 이번 실행 하나의 완료 여부이고, Query 상태는 캐시 데이터와 마지막 결과를 표현합니다. 이전 성공 데이터가 있는 Query의 새 Retryer는 pending일 수 있습니다. 계층마다 같은 단어가 어떤 기간을 가리키는지 확인해야 합니다.

## 동기 반환과 비동기 반환은 같은 길로 들어갑니다

사용자가 넘긴 요청 함수는 프로미스를 반환할 수도 있고 값을 바로 반환할 수도 있습니다. 호출 순간에 오류를 던질 수도 있습니다. Retryer는 이를 한 경로로 정리합니다.

```ts
// =======================
// 예제 4.3: 요청 함수와 초기 프로미스의 실행 (packages/query-core/src/retryer.ts 223~248행)
// =======================
  const run = () => {
    // Do nothing if already resolved
    if (isResolved()) {
      return
    }

    let promiseOrValue: any

    // we can re-use config.initialPromise on the first call of run()
    const initialPromise =
      failureCount === 0 ? config.initialPromise : undefined

    // Execute query
    try {
      promiseOrValue = initialPromise ?? config.fn()
    } catch (error) {
      promiseOrValue = Promise.reject(error)
    }

    Promise.resolve(promiseOrValue)
      .then(resolve)
      .catch((error) => {
        // Stop if the fetch is already resolved
        if (isResolved()) {
          return
        }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/retryer.ts#L223-L248)

함수 호출을 `try/catch`로 감싸 동기 오류를 거부된 프로미스로 바꾸고, 결과를 `Promise.resolve`에 넣습니다. 그러면 동기 값과 비동기 값 모두 같은 성공·실패 처리로 이어집니다. `queryFn`이 숫자를 바로 반환했다고 상태 전이까지 그 줄에서 완전히 끝난다고 기대해서는 안 되는 이유입니다. 요청 시작 상태는 먼저 알리고, 성공 처리는 프로미스 반응을 거쳐 진행됩니다.

`initialPromise`는 첫 실행에서만 사용합니다. 서버에서 진행 중이던 결과를 복원하거나 이미 시작한 작업을 이어받는 경우에 새로운 요청 함수를 부르지 않고 그 프로미스를 기다릴 수 있습니다. 실패 횟수가 0일 때만 꺼내 쓰므로 재시도가 필요한 상황에서는 새 실행 경로로 넘어갑니다. 전달받은 실패한 프로미스만 영원히 다시 기다리는 것이 기본 의도는 아닙니다.

다만 Query가 사용할 요청 함수가 아직 없으면 `ensureQueryFn`의 별도 경로가 초기 프로미스를 다시 제공할 수 있습니다. 그러므로 재시도라는 옵션만으로 서버에서 온 pending 작업에 새 네트워크 호출 방법까지 생기는 것은 아닙니다. 실행을 이어받는 것과 함수를 다시 실행할 수 있는 것은 다른 능력입니다. 이 차이는 12장에서 전달 가능한 상태와 실행 코드를 나눌 때 중요해집니다.

## 실패 횟수는 0에서 판단하고 1로 알립니다

실패 처리에서 먼저 재시도 횟수와 지연을 계산합니다. 기본 지연은 짧지만 이 함수에 실행 정책 하나가 들어 있습니다.

```ts
// =======================
// 예제 4.4: 기본 지수 백오프 (packages/query-core/src/retryer.ts 87~89행)
// =======================
function defaultRetryDelay(failureCount: number) {
  return Math.min(1000 * 2 ** failureCount, 30000)
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/retryer.ts#L87-L89)

첫 실패 뒤에는 1000밀리초, 그다음에는 2000밀리초, 이후에는 두 배로 늘지만 최대 30000밀리초입니다. 이런 증가를 **지수 백오프(exponential backoff)**라고 부릅니다. 계속 실패하는 서버에 같은 속도로 요청을 몰아넣지 않으려는 선택입니다. 이 기본 함수에는 무작위 지연을 섞는 코드가 없으므로, 원본이 자동으로 지터까지 제공한다고 설명해서는 안 됩니다.

```ts
// =======================
// 예제 4.5: 재시도 여부와 중간 실패 통지 (packages/query-core/src/retryer.ts 251~272행)
// =======================
        const retry = config.retry ?? (isServerEnvironment() ? 0 : 3)
        const retryDelay = config.retryDelay ?? defaultRetryDelay
        const delay =
          typeof retryDelay === 'function'
            ? retryDelay(failureCount, error)
            : retryDelay
        const shouldRetry =
          retry === true ||
          (typeof retry === 'number' && failureCount < retry) ||
          (typeof retry === 'function' && retry(failureCount, error))

        if (isRetryCancelled || !shouldRetry) {
          // We are done if the query does not need to be retried
          reject(error)
          return
        }

        failureCount++

        // Notify on fail
        config.onFail?.(failureCount, error)

```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/retryer.ts#L251-L272)

숫자 `retry`는 최초 실행을 포함한 총 시도 횟수가 아니라 추가 재시도 횟수입니다. `failureCount`가 0인 첫 실패에서 `failureCount < retry`를 검사하므로 `retry: 2`이면 최초 실행 뒤 두 번을 더 시도할 수 있습니다. 조건을 통과한 다음에야 횟수를 올리고 `onFail`에 알립니다. 정책 함수가 받는 횟수와 상태에 기록되는 횟수가 어느 시점의 값인지 구분해야 합니다.

기본 재시도 값은 Retryer가 환경에 따라 고릅니다. 서버 환경에서는 0, 클라이언트에서는 3입니다. 하지만 이것을 모든 공개 API의 기본값이라고 그대로 옮기면 틀립니다. `QueryClient.fetchQuery` 같은 명령형 조회 경로는 Retryer를 만들기 전에 지정되지 않은 `retry`를 false로 설정합니다. 최종 동작은 아래층 기본값뿐 아니라 위층에서 이미 채운 옵션까지 따라가야 알 수 있습니다.

`retry`가 함수이면 오류와 현재 실패 횟수를 보고 결정할 수 있습니다. 인증 오류처럼 같은 입력으로 반복해도 의미가 없는 실패와 일시적인 연결 문제를 나누는 데 쓸 수 있습니다. Retryer는 오류를 HTTP 상태 코드로 해석하지 않습니다. 어떤 오류가 재시도 가능한지는 요청 함수를 아는 쪽의 정책입니다. 실행 엔진이 도메인 판단까지 떠안지 않는 구조입니다.

중간 실패는 Query의 `failed` 액션으로 이어져 `fetchFailureCount`와 이유를 바꿉니다. 아직 바깥 실행이 끝나지 않았으므로 최종 `error` 상태로 전환하지 않습니다. 마지막 시도까지 실패하면 Retryer가 거부되고, 그제야 Query의 catch가 최종 오류를 기록합니다. 한 번의 네트워크 실패마다 화면 전체를 오류 경계로 보내지 않는 근거가 이 순서에 있습니다.

## 기다림이 끝나도 바로 재시도하지 않을 수 있습니다

지연 타이머가 끝났다고 언제나 다음 요청을 실행하는 것은 아닙니다. Retryer는 계속 실행할 수 있는 환경인지 다시 확인합니다.

```ts
// =======================
// 예제 4.6: 처음 시작과 재개 조건의 차이 (packages/query-core/src/retryer.ts 183~188행)
// =======================
  const canContinue = () =>
    focusManager.isFocused() &&
    (config.networkMode === 'always' || onlineManager.isOnline()) &&
    config.canRun()

  const canStart = () => canFetch(config.networkMode) && config.canRun()
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/retryer.ts#L183-L188)

`canStart`는 네트워크 모드와 `canRun`을 봅니다. `canContinue`는 여기에 포커스 조건을 더하고, `always`가 아닌 경우 연결 상태도 요구합니다. 따라서 처음 시작하는 작업과 실패 뒤 재개하는 작업의 조건이 완전히 같지 않습니다. 특히 화면이 보이지 않는 동안 실패한 요청을 계속 반복하지 않으려는 정책이 재개 쪽에 들어 있습니다.

`canRun`은 Query에서는 참을 돌려주지만 Mutation에서는 같은 scope의 앞선 작업이 끝났는지 확인하는 데 쓰입니다. 네트워크가 가능해도 논리적인 실행 순서를 기다려야 할 수 있다는 뜻입니다. Retryer는 그 구체적인 이유를 몰라도 boolean으로 실행 가능성을 물을 수 있습니다. 연결 상태와 직렬 실행처럼 서로 다른 제약이 같은 시작 경계에서 만납니다.

```ts
// =======================
// 예제 4.7: 지연 뒤 환경을 확인하는 재시도 (packages/query-core/src/retryer.ts 274~285행)
// =======================
        sleep(delay)
          // Pause if the document is not visible or when the device is offline
          .then(() => {
            return canContinue() ? undefined : pause(canContinue)
          })
          .then(() => {
            if (isRetryCancelled) {
              reject(error)
            } else {
              run()
            }
          })
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/retryer.ts#L274-L285)

잠시 멈추는 `pause`는 이어 갈 함수를 보관합니다. FocusManager나 OnlineManager의 사건이 Client와 Query를 거쳐 Retryer의 `continue`로 도착하면 그 함수를 호출합니다. 하지만 호출했다는 사실만으로 바로 재개하지는 않습니다. 저장된 함수는 완료 상태이거나 재개 조건을 만족하는지 다시 검사합니다. 여러 종류의 사건이 와도 아직 충족되지 않은 제약을 뛰어넘지 않습니다.

따라서 오프라인에서 `paused`가 된 Query를 테스트할 때 가짜 시간을 무한히 전진시킨다고 요청이 실행되지는 않습니다. 시간 외의 조건이 남아 있기 때문입니다. 실습에서는 Client를 mount하여 연결 이벤트를 받게 하고, `onlineManager.setOnline(true)`로 정확한 사건을 보냅니다. 시간이 동작의 원인인 테스트와 환경 상태가 동작의 원인인 테스트를 구분합니다.

## cancelRetry와 cancel은 다른 약속입니다

`cancelRetry`는 다음 시도를 허용하지 않도록 표시할 뿐 현재 요청을 즉시 끝내지 않습니다. 반면 `cancel`은 실행 전체를 `CancelledError`로 거부하고 Query가 넘긴 취소 콜백을 호출합니다.

```ts
// =======================
// 예제 4.8: 실행 취소와 재시도 중단 (packages/query-core/src/retryer.ts 167~181행)
// =======================
  const cancel = (cancelOptions?: CancelOptions): void => {
    if (!isResolved()) {
      const error = new CancelledError(cancelOptions) as TError
      reject(error)

      config.onCancel?.(error)
    }
  }
  const cancelRetry = () => {
    isRetryCancelled = true
  }

  const continueRetry = () => {
    isRetryCancelled = false
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/retryer.ts#L167-L181)

이 차이는 마지막 Observer가 사라질 때 중요합니다. 요청 함수가 취소 신호를 사용하지 않았다면 네트워크를 실제로 멈출 수 있다고 가정하기 어렵습니다. 원본은 현재 실행이 끝나 결과가 캐시에 남도록 두고 추가 재시도만 막을 수 있습니다. 사용자가 다시 돌아오면 이미 받은 값을 사용할 수 있습니다. 반대로 취소 신호를 사용했다면 현재 실행을 취소하고 이전 상태로 되돌리는 경로를 택합니다.

그렇다면 원본은 요청 함수가 신호를 사용했는지 어떻게 알까요? `AbortSignal`을 평범한 값으로 바로 넣지 않고 getter를 붙입니다.

```ts
// =======================
// 예제 4.9: 읽었는지 기록하는 signal (packages/query-core/src/query.ts 747~760행)
// =======================
    const abortController = new AbortController()

    // Adds an enumerable signal property to the object that
    // which sets abortSignalConsumed to true when the signal
    // is read.
    const addSignalProperty = (object: unknown) => {
      Object.defineProperty(object, 'signal', {
        enumerable: true,
        get: () => {
          this.#abortSignalConsumed = true
          return abortController.signal
        },
      })
    }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L747-L760)

요청 함수가 `context.signal`을 읽으면 `#abortSignalConsumed`가 참이 됩니다. 단순히 신호가 존재한다는 사실보다 실제로 소비되었다는 사실을 근거로 자동 취소 정책을 고릅니다. 물론 읽었다고 네트워크 구현이 반드시 올바르게 취소한다는 보장까지 생기지는 않습니다. 요청 함수가 받은 신호를 실제 전송 계층에 전달하는 것은 호출자의 몫입니다. 코어는 취소 의도를 전달하고 늦은 결과의 반영을 통제합니다.

또 일단 취소되어 실행 상태가 끝나면, 나중에 원래 요청 프로미스가 성공해도 Retryer의 resolve는 결과를 다시 확정하지 않습니다. 실제 네트워크를 멈추는 것과 늦게 도착한 결과를 현재 작업의 성공으로 채택하지 않는 것은 다른 층의 문제입니다. AbortController 하나만으로 모든 경쟁 조건이 해결된다고 생각하지 말아야 합니다.

## 취소를 호출한 사람은 무엇을 받게 될까요

Query는 취소 오류를 일반 실패와 다르게 해석합니다. Retryer 자체는 거부되더라도 Query의 `fetch`가 호출자에게 돌려주는 결과는 달라질 수 있습니다.

```ts
// =======================
// 예제 4.10: 취소를 복원된 데이터로 바꾸는 경로 (packages/query-core/src/query.ts 890~905행)
// =======================
    } catch (error) {
      if (error instanceof CancelledError) {
        if (error.silent) {
          // silent cancellation implies a new fetch is going to be started,
          // so we piggyback onto that promise
          return this.#retryer.promise
        } else if (error.revert) {
          // transform error into reverted state data
          // if the initial fetch was cancelled, we have no data, so we have
          // to get reject with a CancelledError
          if (this.state.data === undefined) {
            throw error
          }
          return this.state.data
        }
      }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L890-L905)

`revert`가 있는 취소에서 이전 데이터가 남아 있다면 `fetch`는 그 데이터를 반환합니다. 따라서 취소되었으니 호출자가 반드시 `CancelledError`를 받는다고 단언하면 안 됩니다. 최초 로딩이라 되돌릴 데이터가 없을 때는 오류를 다시 던집니다. 취소는 실행 제어의 사건이고, 화면이 사용할 결과는 Query의 복원 정책을 거쳐 결정됩니다.

`silent` 취소에서는 새 Retryer의 프로미스를 따라갑니다. 기존 데이터를 재요청하던 중 새로운 재요청으로 교체된 경우, 옛 호출자가 조용한 취소 오류를 받는 대신 새 실행의 결과를 기다릴 수 있습니다. 원본 주석도 새 fetch가 시작된다는 전제를 설명합니다. 이 경로를 일반적인 모든 취소와 같은 것으로 읽으면 프로미스의 최종 결과를 예측하기 어렵습니다.

Query의 `cancel()`이 반환하는 프로미스도 별개입니다. 이 메서드는 취소가 정리될 때까지 기다리되 내부 거부는 소비합니다. 반면 이미 실행 중이던 `fetch`를 기다리는 프로미스는 위의 분기에 따라 데이터나 오류를 받습니다. 취소 명령의 완료와 원래 요청의 완료를 구분하면 `await cancelQueries()` 뒤의 흐름도 더 분명해집니다.

## 끝난 실행은 붙잡고 있지 않습니다

마지막으로 `fetch`의 `finally`를 보겠습니다. 여기서는 GC 예약뿐 아니라 현재 Retryer 참조도 정리합니다.

```ts
// =======================
// 예제 4.11: 끝난 Retryer를 해제하는 finally (packages/query-core/src/query.ts 923~932행)
// =======================
    } finally {
      // The settled retryer's promise would otherwise pin this fetch's raw
      // result (a second copy after structural sharing) for the query's lifetime
      if (this.#retryer === retryer) {
        this.#retryer = undefined
      }
      // Schedule query gc after fetching
      this.scheduleGc()
    }
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L923-L932)

완료된 프로미스는 결과 값을 붙잡을 수 있습니다. Query가 구조적 공유를 적용해 캐시에 넣은 객체와 요청 함수가 반환한 원본 객체가 다를 수 있으므로, Retryer를 계속 보관하면 큰 응답을 두 벌 붙들 위험이 있습니다. 실행이 끝난 뒤에는 캐시가 보관할 데이터만 남기고 실행을 위한 객체는 놓는 선택입니다.

다만 `this.#retryer === retryer`일 때만 지웁니다. 성공 콜백 같은 곳에서 새 요청이 시작되었을 수 있기 때문입니다. 옛 실행의 finally가 나중 실행의 Retryer까지 지우면 중복 제거와 취소가 잘못된 대상을 보게 됩니다. 앞 장에서 캐시 제거 시 현재 객체인지 확인한 것과 같은 원리입니다. 정리하는 코드는 자신이 만든 자원만 정리해야 합니다.

## 실습은 실행 횟수와 시점을 따로 봅니다

`labs/03-tanstack-query/04-dedup-retry/retry.test.ts`는 같은 Query에 두 번 fetch를 호출하고 하나의 제어 가능한 프로미스를 반환합니다. 응답 전에는 요청 함수가 한 번만 호출되었는지 확인하고, 응답 후에는 두 호출자가 같은 데이터를 받는지 확인합니다. 바깥 프로미스 참조가 같은지는 중복 제거의 증거로 사용하지 않습니다.

재시도 테스트는 실제 QueryClient에 `retry: 2`를 명시하고, 처음 두 호출은 실패하며 세 번째는 성공하게 만듭니다. 가짜 시계로 999밀리초와 다음 1밀리초를 나누어 첫 경계를 확인하고, 다시 1999밀리초와 1밀리초로 두 번째 경계를 확인합니다. 단지 충분히 오래 기다린 뒤 세 번 호출되었다고 보는 것보다 지연 정책까지 정확히 검증할 수 있습니다.

취소 테스트는 초기 데이터가 있는 재요청을 시작한 뒤 신호를 소비하고 `cancelQueries`를 호출합니다. 신호가 abort되었는지뿐 아니라 원래 fetch가 이전 데이터로 완료되는지 확인합니다. 첫 요청의 취소는 데이터가 없으므로 거부되어야 합니다. 같은 취소 API라도 기존 상태에 따라 다른 결과를 갖는다는 이 장의 경계를 테스트로 남깁니다.

## 정리하면

- 중복 제거는 진행 중인 Retryer 실행을 공유하는 것이며 바깥 프로미스 참조 비교와 다릅니다.
- Retryer의 프로미스는 중간 실패를 넘어 실행 전체가 끝날 때까지 유지됩니다.
- 재시도 횟수와 지연은 별도 정책이며 시작과 재개의 환경 조건도 다릅니다.
- 재시도 중단은 현재 요청 취소와 다르고, 취소 후 반환값은 Query의 복원 정책을 따릅니다.
- 끝난 실행을 정리할 때는 그 실행이 아직 현재 자원인지 확인합니다.

제가 이 코드에서 배운 점은 비동기 작업의 정체성을 값의 정체성과 구분하는 방법입니다. 같은 결과를 받을 수 있다는 사실보다 먼저 같은 실행을 기다리고 있다는 사실을 관리해야 합니다. 그 실행이 재시도하거나 교체되거나 취소될 때도 호출자들의 약속이 이어지도록 만드는 것이 캐시보다 까다로운 부분이었습니다.

다음 장에서는 하나의 Query를 서로 다른 화면이 읽는 방법을 살펴봅니다. 실행과 데이터가 공유되어도 신선도와 선택 결과, 알림을 받을 속성까지 모두 같을 필요는 없습니다. 그 차이를 담는 곳이 QueryObserver입니다.
