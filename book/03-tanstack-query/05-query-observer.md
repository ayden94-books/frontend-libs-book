# 5장. 같은 데이터를 보고도 다른 답을 돌려줍니다

저는 처음 `select`를 보았을 때 캐시에 저장하기 전에 응답을 변환하는 옵션이라고 생각했습니다. 그렇다면 한 화면이 배열 길이만 선택하면 다른 화면은 원래 배열을 어디서 읽을까요? 원본을 따라가 보니 선택 함수는 Query가 아니라 QueryObserver에 있었습니다. 공유하는 데이터와 화면에 돌려주는 결과가 처음부터 다른 객체였습니다.

이 분리는 선택 함수 하나를 위한 장치가 아닙니다. 같은 Query를 보는 두 화면이 서로 다른 `staleTime`을 가질 수 있고, 한 화면은 갱신 표시까지 읽지만 다른 화면은 데이터만 읽을 수 있습니다. 이 차이를 캐시를 여러 벌 만드는 방식으로 해결하면 같은 서버 응답을 중복 보관해야 합니다. QueryObserver는 하나의 사실을 여러 정책으로 해석하는 자리를 만듭니다.

## QueryState와 ObserverResult는 같은 객체가 아닙니다

앞 장들에서 Query는 데이터와 오류, 갱신 시각과 요청 상태를 보관했습니다. Observer는 이를 바탕으로 `isLoading`, `isRefetching`, `isStale` 같은 파생 값을 계산하고 `select`나 placeholder를 적용합니다. 따라서 Query가 가진 raw data와 훅이 돌려주는 `data`의 타입도 다를 수 있습니다. 캐시에는 상품 배열이 있지만 특정 Observer에는 숫자가 보일 수 있습니다.

`createResult`는 현재 state를 복사해 계산을 시작합니다. 낙관적 결과를 만들 때 요청이 곧 시작될 것처럼 보이는 상태를 계산하더라도 Query의 실제 state를 그 자리에서 바꾸지는 않습니다. 화면을 위한 예상 결과와 공유 실행의 사실을 나누어야 리액트 렌더가 아직 커밋되지 않은 상황에서도 안전하게 결과를 읽을 수 있습니다. 6장에서 이 함수가 구독 전에 호출되는 이유를 살펴봅니다.

Observer는 단순한 변환 함수보다 오래 사는 객체입니다. 현재 Query, 이전 결과, 이전 옵션, 선택 결과, 읽은 속성 집합과 타이머를 보관합니다. 현재 값만으로는 판단할 수 없는 변화와 수명을 기억하기 위해서입니다. 이런 기억을 모두 Query에 넣으면 서로 다른 화면이 각자의 정책을 덮어쓰게 되므로 Observer마다 따로 유지합니다.

## stale은 데이터에 붙은 영구적인 딱지가 아닙니다

**신선도(staleness)**는 마지막 갱신 이후의 시간과 관찰 옵션을 함께 봐야 합니다. 같은 데이터를 한 화면은 즉시 다시 확인하고, 다른 화면은 조금 더 오래 신뢰할 수 있습니다. Observer 파일 마지막의 `isStale`은 그 관계를 짧게 드러냅니다.

```ts
// =======================
// 예제 5.1: 관찰자 옵션으로 계산하는 신선도 (packages/query-core/src/queryObserver.ts 966~974행)
// =======================
function isStale(
  query: Query<any, any, any, any>,
  options: QueryObserverOptions<any, any, any, any, any>,
): boolean {
  return (
    resolveQueryValue(options.enabled, query) !== false &&
    query.isStaleByTime(resolveQueryValue(options.staleTime, query))
  )
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L966-L974)

자동 실행이 꺼져 있으면 Observer의 `isStale`은 false입니다. Query 자체의 데이터가 오래되지 않았다는 증명이 아니라, 이 Observer가 자동 실행 정책의 대상으로 오래되었다고 보고하지 않는 것입니다. 원본 테스트의 `should not be stale for disabled observers`가 이 경계를 확인합니다. 옵션의 의미를 빼고 데이터 시각만 비교해서는 같은 결과를 얻을 수 없습니다.

그다음 Query의 `isStaleByTime`에 이 Observer의 `staleTime`을 넘깁니다. 옵션은 숫자뿐 아니라 Query를 받아 값을 계산하는 함수일 수 있습니다. 같은 키의 공통 데이터가 있어도 어떤 관찰자가 어떤 기간을 적용하는지는 별개입니다. 이 때문에 캐시의 단일 boolean만으로 모든 화면의 신선도를 표현하려는 설계는 부족합니다.

Query의 시간 판단도 순서가 중요합니다. 데이터가 없으면 항상 stale이고, 데이터가 있는 상태의 `staleTime: 'static'`은 false를 반환합니다. 그다음 무효화 여부와 남은 시간을 봅니다. `Infinity`는 시간으로는 만료되지 않지만 명시적 무효화는 stale로 만들 수 있습니다. 반면 static은 그 무효화보다 앞에서 반환합니다. 두 값을 모두 영원히 신선하다는 한 문장으로 묶으면 수동 무효화 뒤의 동작을 설명하지 못합니다.

여기서 static이라는 이름이 어떤 데이터 쓰기도 막는다는 뜻은 아닙니다. `setQueryData`로 값을 바꾸거나 Observer의 `refetch`를 명시적으로 호출하는 경로는 별도로 존재합니다. 특정 자동 재요청 정책을 사용하지 않겠다는 뜻을 데이터 불변성으로 확대해서는 안 됩니다. 옵션은 어떤 조건문에서 읽히는지에 따라 범위가 정해집니다.

## staleTime 만료는 요청이 아니라 결과 갱신입니다

시간이 흐르면 다른 상태 변경이 없어도 `isStale`이 바뀔 수 있습니다. Observer는 필요할 때 그 시점을 타이머로 예약합니다.

```ts
// =======================
// 예제 5.2: 신선도 만료 타이머 (packages/query-core/src/queryObserver.ts 510~532행)
// =======================
  #updateStaleTimeout(): void {
    this.#clearStaleTimeout()
    const staleTime = resolveQueryValue(
      this.options.staleTime,
      this.#currentQuery,
    )

    if (this.#currentResult.isStale || !this.#shouldScheduleTimer(staleTime)) {
      return
    }

    const time = timeUntilStale(this.#currentResult.dataUpdatedAt, staleTime)

    // The timeout is sometimes triggered 1 ms before the stale time expiration.
    // To mitigate this issue we always add 1 ms to the timeout.
    const timeout = time + 1

    this.#staleTimeoutId = timeoutManager.setTimeout(() => {
      if (!this.#currentResult.isStale) {
        this.updateResult()
      }
    }, timeout)
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L510-L532)

기존 타이머를 먼저 정리하고 현재 Query의 옵션으로 시간을 다시 계산합니다. 이미 stale이면 새로 만료될 일이 없고, 서버 환경이거나 비활성 Observer이거나 유효한 시간이 아니면 예약하지 않습니다. 무한한 시간에 타이머를 걸지 않는 판단도 이 유효성 검사에 포함됩니다. 상태 변화가 있을 때마다 무조건 타이머를 추가하는 구조가 아닙니다.

주석은 계산한 남은 시간에 1밀리초를 더하는 이유를 설명합니다. 타이머가 경계 직전에 실행되는 경우를 피하려는 보정입니다. 이 한 줄을 보면 테스트에서도 정확한 만료 시각과 Observer가 알림을 보내는 시각을 구분해야 함을 알 수 있습니다. Query에 직접 `isStaleByTime`을 물으면 경계에서 이미 stale일 수 있지만, Observer의 예약 갱신은 그보다 1밀리초 뒤에 일어납니다.

더 중요한 부분은 타이머 콜백이 `updateResult`만 호출한다는 사실입니다. 만료됐다고 여기서 fetch를 실행하지 않습니다. stale은 다시 확인할 수 있다는 상태이고, 마운트·포커스·재연결 같은 계기가 실제 자동 요청을 일으킵니다. `staleTime`을 주기적 요청 간격으로 생각했다면 이 코드를 다시 봐야 합니다. 주기적으로 가져오는 기능은 별도의 `refetchInterval` 타이머가 맡습니다.

이 분리 덕분에 화면에 사람이 없는 동안 시간만 지났다고 모든 Query가 동시에 새 요청을 시작하지 않습니다. 사용자가 돌아오거나 다른 정책이 요청을 요구할 때 확인할 수 있습니다. 시간 판단은 비용이 드는 작업의 허가 조건이고, 실제 실행은 다른 사건에 연결됩니다. 조건과 트리거를 분리하는 설계는 캐시 밖의 작업 예약에도 적용할 수 있습니다.

## 마운트와 포커스는 같은 질문을 일부 공유합니다

마운트에는 처음 데이터를 읽는 경우와 기존 데이터를 다시 확인하는 경우가 모두 있습니다. 원본은 두 경로를 나누어 검사합니다.

```ts
// =======================
// 예제 5.3: 데이터 없는 첫 마운트의 조건 (packages/query-core/src/queryObserver.ts 878~890행)
// =======================
function shouldLoadOnMount(
  query: Query<any, any, any, any>,
  options: QueryObserverOptions<any, any, any, any>,
): boolean {
  return (
    resolveQueryValue(options.enabled, query) !== false &&
    query.state.data === undefined &&
    !(
      query.state.status === 'error' &&
      resolveQueryValue(options.retryOnMount, query) === false
    )
  )
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L878-L890)

데이터가 없고 활성화되어 있으면 기본적으로 읽어야 합니다. 다만 이미 오류 상태이고 `retryOnMount`가 false라면 자동으로 다시 시도하지 않습니다. Suspense와 오류 경계에서 사용자가 재시도를 허가하기 전의 반복 실행을 막는 데 이 조건을 사용합니다. 단지 마운트됐다는 사실만으로 모든 실패를 처음부터 다시 시작하지 않게 한 것입니다.

```ts
// =======================
// 예제 5.4: 마운트 시 최초 요청과 재요청 (packages/query-core/src/queryObserver.ts 899~908행)
// =======================
function shouldFetchOnMount(
  query: Query<any, any, any, any>,
  options: QueryObserverOptions<any, any, any, any, any>,
): boolean {
  return (
    shouldLoadOnMount(query, options) ||
    (query.state.data !== undefined &&
      shouldFetchOn(query, options, options.refetchOnMount))
  )
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L899-L908)

기존 데이터가 있을 때만 `refetchOnMount`를 적용합니다. 그래서 `refetchOnMount: false`는 데이터 없는 최초 로딩까지 금지하는 옵션이 아닙니다. 자동 실행 전체를 멈추려면 다른 조건인 `enabled`를 봐야 합니다. 옵션 이름의 refetch라는 부분이 실제 분기에도 반영되어 있습니다.

```ts
// =======================
// 예제 5.5: 포커스·재연결·마운트가 공유하는 재요청 조건 (packages/query-core/src/queryObserver.ts 919~935행)
// =======================
function shouldFetchOn(
  query: Query<any, any, any, any>,
  options: QueryObserverOptions<any, any, any, any, any>,
  field: (typeof options)['refetchOnMount'] &
    (typeof options)['refetchOnWindowFocus'] &
    (typeof options)['refetchOnReconnect'],
) {
  if (
    resolveQueryValue(options.enabled, query) !== false &&
    resolveQueryValue(options.staleTime, query) !== 'static'
  ) {
    const value = resolveQueryValue(field, query)

    return value === 'always' || (value !== false && isStale(query, options))
  }
  return false
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L919-L935)

이 공통 함수는 먼저 활성 여부와 static 여부를 확인합니다. 그다음 옵션 값이 `always`이면 시간상 신선해도 재요청하고, false가 아니면 stale일 때 재요청합니다. 따라서 `always`도 가장 바깥의 static 조건을 뛰어넘지 않습니다. 원본 테스트는 static인 Query에서 `refetchOnMount: 'always'`가 실행되지 않는 경우를 따로 확인합니다.

포커스 이벤트가 왔을 때 모든 Observer가 각자 요청을 보내는 것도 아닙니다. Query는 `shouldFetchOnWindowFocus`가 참인 Observer 하나를 찾아 `refetch({ cancelRefetch: false })`를 호출합니다. 요청 정책을 요구하는 관찰자가 하나만 있어도 공유 데이터는 갱신할 수 있고, 이미 요청 중이면 이어서 기다릴 수 있습니다. 여러 화면의 요구를 실행 하나로 모으는 계층이 Query라는 사실이 다시 드러납니다.

여러 Observer가 같은 Query를 볼 때 옵션을 단순히 가장 작은 숫자로 합친다고 설명하는 것도 조심해야 합니다. 각 Observer는 자신의 결과와 요청 조건을 계산하고, Query의 특정 메서드는 그중 하나라도 조건을 만족하는지 봅니다. 숫자 하나로 합치는 모델보다 각각의 판단과 이를 모으는 호출 경로를 읽는 편이 정확합니다. 서로 다른 자동 요청 옵션까지 함께 있으면 더 그렇습니다.

## select는 데이터와 함수 참조를 함께 기억합니다

이제 처음의 수수께끼로 돌아오겠습니다. `select`는 `createResult` 안에서 실행되며 결과를 Observer의 필드에 저장합니다.

```ts
// =======================
// 예제 5.6: 선택 결과의 메모화 (packages/query-core/src/queryObserver.ts 683~708행)
// =======================
    // Select data if needed
    // this also runs placeholderData through the select function
    if (options.select && data !== undefined && !skipSelect) {
      // Memoize select result
      if (
        prevResult &&
        data === prevResultState?.data &&
        options.select === this.#selectFn
      ) {
        data = this.#selectResult
      } else {
        try {
          this.#selectFn = options.select
          data = options.select(data as any)
          data = replaceData(prevResult?.data, data, options)
          this.#selectResult = data
          this.#selectError = null
        } catch (selectError) {
          this.#selectError = selectError as TError
        }
      }
    } else if (data === undefined) {
      // a stored select error belongs to previously selected data; once that
      // data is gone (query switch or reset), it must not leak into this result
      this.#selectError = null
    }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L683-L708)

재사용 조건은 이전 결과가 있고, 현재 원본 데이터가 이전 state의 데이터와 같은 참조이며, 선택 함수도 이전 함수와 같은 참조인 경우입니다. 데이터가 같아도 함수가 바뀌면 새 의미의 선택일 수 있고, 함수가 같아도 데이터가 바뀌면 결과를 다시 계산해야 합니다. **메모화(memoization)**의 키를 입력 하나만으로 잡지 않은 것입니다.

앞 장의 구조적 공유가 여기서 효과를 냅니다. 서버가 같은 내용의 새 객체를 반환해도 Query가 이전 데이터 참조를 살려 주면 select는 다시 실행하지 않을 수 있습니다. 반대로 매 렌더마다 새로운 select 함수를 만들면 함수 참조가 달라져 이 재사용 조건을 잃을 수 있습니다. 계산 비용이 큰 선택이라면 함수의 안정성도 의미가 있지만, 모든 선택 함수를 무조건 복잡하게 감싸야 한다는 뜻은 아닙니다. 어떤 비교가 실제 비용을 줄이는지 먼저 봐야 합니다.

선택 결과에도 `replaceData`가 적용됩니다. 원본 데이터가 바뀌어 select를 다시 실행했어도 선택한 부분의 내용은 같을 수 있기 때문입니다. 상품 이름이 바뀌었지만 항목 수만 선택했다면 숫자는 그대로입니다. 객체를 선택하는 경우에도 같은 하위 구조를 재사용할 수 있습니다. 원본 데이터의 공유와 선택 결과의 공유가 서로 다른 단계에서 이루어집니다.

무엇보다 select는 Query의 데이터에 다시 쓰지 않습니다. 한 Observer가 목록 길이를 선택해도 다른 Observer는 원래 배열을 읽습니다. 캐시에서 `getQueryData`를 호출하면 선택 전 데이터가 나옵니다. 데이터 저장 단계의 정규화와 화면별 선택을 섞지 않은 덕분에 동일한 네트워크 응답을 여러 모습으로 사용할 수 있습니다.

원본 테스트의 `should not run the selector again if the data and selector did not change`는 같은 결과를 다시 가져오고 옵션도 다시 설정한 뒤 선택 횟수가 한 번인지 봅니다. 단순히 결과 값이 같은지만 보는 테스트보다 강한 계약입니다. 메모화를 제거해도 결과는 맞을 수 있지만 실행 횟수는 달라집니다. 이 장의 실습도 이 차이를 그대로 확인합니다.

## 선택 함수의 오류는 Query 전체의 실패가 아닙니다

선택 함수가 오류를 던지면 어떻게 될까요? 서버 요청은 성공했을 수 있습니다. 한 화면의 변환이 실패했다고 공유 Query의 데이터를 실패로 바꾸면 다른 화면까지 함께 깨집니다. 원본은 선택 오류를 Observer 안에 저장합니다.

```ts
// =======================
// 예제 5.7: 선택 오류를 관찰 결과에 반영합니다 (packages/query-core/src/queryObserver.ts 710~716행)
// =======================
    if (this.#selectError) {
      error = this.#selectError
      data = this.#selectResult
      errorUpdatedAt = Date.now()
      status = 'error'
      isPlaceholderData = false
    }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L710-L716)

이 Observer의 결과는 오류가 되고, 이전에 성공한 선택 결과가 있으면 그 값을 유지할 수 있습니다. Query의 원본 데이터와 상태는 그대로입니다. 따라서 같은 Query를 보는 다른 Observer는 성공 결과를 돌려줄 수 있습니다. 오류의 범위를 그것이 생긴 해석 계층에 제한한 것입니다.

앞 블록의 `data === undefined` 분기도 중요합니다. 키가 바뀌거나 Query가 reset되어 이전 데이터가 사라졌다면 저장된 선택 오류를 지웁니다. 예전 데이터에 대한 변환 오류가 새 데이터 없는 Query의 결과까지 오염시키면 안 되기 때문입니다. 원본에는 선택 오류가 다른 Query로 새어 나가지 않는지 확인하는 회귀 테스트가 있습니다. 메모화는 값을 기억하는 기능인 동시에 기억을 언제 버릴지 정하는 기능입니다.

같은 원본 데이터와 같은 select 함수라면 앞서 저장한 오류도 즉시 다시 계산하지 않을 수 있습니다. 함수 참조가 바뀌면 재실행할 수 있고, 새 데이터가 들어오면 다른 판단을 합니다. 그러므로 select에 외부의 가변 상태를 몰래 읽는 로직을 넣으면 데이터와 함수가 같아도 결과 의미가 바뀔 수 있어 메모화의 전제와 충돌합니다. 입력으로 설명할 수 있는 순수한 선택이 이 구조와 잘 맞습니다.

## placeholder는 화면의 데이터이지 캐시의 데이터가 아닙니다

`placeholderData`도 Observer가 처리합니다. 아직 Query 데이터가 없고 상태가 pending일 때 임시로 결과에 쓸 값을 준비합니다. 이 값이 있으면 화면 결과를 성공처럼 만들 수 있지만 QueryCache에 실제 응답으로 기록하지는 않습니다. 초기 캐시를 채우는 `initialData`와 다른 점입니다.

placeholder 함수에는 이전에 데이터가 있었던 Query의 원본 데이터와 Query가 전달됩니다. 이전 선택 결과를 무조건 넘기는 것이 아니므로 select와 함께 쓸 때 타입과 의미를 구분해야 합니다. 원본은 마지막으로 데이터가 있었던 Query를 따로 기억합니다. 현재 키에 데이터가 없다는 이유로 그 이전 문맥까지 즉시 잃지 않게 한 것입니다.

이미 placeholder를 선택해서 만든 결과를 재사용할 때에는 select를 또 적용하지 않도록 `skipSelect`를 둡니다. 한 번 숫자로 바꾼 값을 다시 배열용 선택 함수에 넣으면 잘못된 입력이 되기 때문입니다. 원본 데이터, placeholder 원본, 이미 선택된 placeholder가 어느 단계의 값인지 구분하는 것이 이 분기의 이유입니다. 메모화된 값에 변환을 중복 적용하지 않으려는 작은 표식입니다.

## 읽은 속성만 알림의 조건으로 삼습니다

결과 객체에는 데이터 외에도 많은 속성이 있습니다. 데이터만 쓰는 컴포넌트가 `isFetching`의 참·거짓 변화마다 다시 렌더할 필요는 없을 수 있습니다. 원본은 결과를 Proxy로 감싸 어떤 속성을 읽었는지 기록합니다.

```ts
// =======================
// 예제 5.8: 결과 속성의 읽기 추적 (packages/query-core/src/queryObserver.ts 343~354행)
// =======================
  trackResult(
    result: QueryObserverResult<TData, TError>,
    onPropTracked?: (key: keyof QueryObserverResult) => void,
  ): QueryObserverResult<TData, TError> {
    return new Proxy(result, {
      get: (target, key) => {
        this.trackProp(key as keyof QueryObserverResult)
        onPropTracked?.(key as keyof QueryObserverResult)
        return Reflect.get(target, key)
      },
    })
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L343-L354)

여기서 추적하는 것은 데이터 내부의 모든 속성이 아니라 결과 객체의 최상위 속성입니다. `result.data.name`을 읽으면 Proxy가 직접 기록하는 것은 `data`입니다. name만 바뀌었는지까지 이 Proxy가 깊게 감시하는 것은 아닙니다. 깊은 데이터 구조의 참조 안정성은 앞에서 읽은 구조적 공유와 select가 도와줍니다.

`trackProp`은 Set에 키를 더합니다. 매 렌더마다 전체 집합을 비우는 코드가 이 경로에는 없습니다. 한 번 읽은 속성이 이후 알림 판단에도 포함될 수 있습니다. 조건부 렌더에서 예전에 읽었던 상태를 곧바로 잊는 정밀한 의존성 그래프로 이해하면 안 됩니다. 원본이 제공하는 최적화의 단위와 수명을 그대로 읽어야 합니다.

객체 rest로 나머지 결과를 전부 복사하면 여러 속성을 읽게 되어 추적 범위도 넓어집니다. 필요한 값 몇 개를 명시적으로 읽는 사용 방식과 결과 전체를 펼치는 방식이 같은 알림 비용을 갖지는 않습니다. 이것은 문법 자체를 금지할 이유라기보다, API가 읽기 동작을 관찰한다는 사실을 알 때 설명할 수 있는 결과입니다.

## 결과는 바뀌어도 리스너를 깨우지 않을 수 있습니다

`updateResult`는 새 결과를 계산한 뒤 이전 결과와 얕게 비교합니다. 모든 최상위 값이 같으면 기존 결과 객체를 그대로 유지하고 끝냅니다. 스냅샷을 읽을 때마다 의미 없이 새 객체를 돌려주지 않는 이 성질은 리액트 외부 스토어 연결에서도 중요합니다.

```ts
// =======================
// 예제 5.9: 알림에 포함할 속성을 고르는 조건 (packages/query-core/src/queryObserver.ts 786~818행)
// =======================
    const shouldNotifyListeners = (): boolean => {
      if (!prevResult) {
        return true
      }

      const { notifyOnChangeProps } = this.options
      const notifyOnChangePropsValue =
        typeof notifyOnChangeProps === 'function'
          ? notifyOnChangeProps()
          : notifyOnChangeProps

      if (
        notifyOnChangePropsValue === 'all' ||
        (!notifyOnChangePropsValue && !this.#trackedProps.size)
      ) {
        return true
      }

      const includedProps = new Set(
        notifyOnChangePropsValue ?? this.#trackedProps,
      )

      if (this.options.throwOnError) {
        includedProps.add('error')
      }

      return Object.keys(this.#currentResult).some((key) => {
        const typedKey = key as keyof QueryObserverResult
        const changed = this.#currentResult[typedKey] !== prevResult[typedKey]

        return changed && includedProps.has(typedKey)
      })
    }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L786-L818)

`notifyOnChangeProps: 'all'`이면 모든 결과 변경을 알리고, 지정된 목록이 있으면 그 목록을 사용합니다. 별도 목록이 없고 아직 추적한 속성도 없으면 모든 변경을 알립니다. 직접 코어 Observer를 구독하면서 `trackResult`를 쓰지 않았다고 알림을 영원히 못 받게 해서는 안 되기 때문입니다. 리액트에서의 자동 추적과 코어 직접 구독을 같은 기반 위에서 지원합니다.

`throwOnError`가 켜져 있으면 `error`를 포함 집합에 더합니다. 화면이 데이터만 읽었더라도 새 오류를 경계로 전달하려면 렌더가 다시 일어나야 합니다. 사용자가 직접 읽은 속성만 문자 그대로 적용하면 오류 경계 정책을 실행할 기회가 사라질 수 있습니다. 성능 최적화보다 오류 전달 계약이 우선하도록 한 예외입니다.

알림 여부를 계산하기 전에 `#currentResult`는 이미 새 결과로 교체됩니다. 따라서 리스너를 깨우지 않았다고 Observer가 옛 결과를 들고 있는 것은 아닙니다. 이후 다른 이유로 렌더되거나 `getCurrentResult`를 호출하면 최신 결과를 읽습니다. 저장된 결과의 갱신과 소비자를 다시 실행시키는 비용을 나눈 것입니다.

`notifyOnChangeProps: ['data']`를 직접 지정하면 추적한 속성보다 명시한 목록이 우선합니다. 이때 UI가 오류나 갱신 상태도 읽으면서 목록에 넣지 않으면 그 변화만으로는 다시 렌더되지 않을 수 있습니다. 수동 최적화는 자동으로 찾아 주던 의존성을 호출자가 책임지겠다는 뜻입니다. 원본은 명시한 정책을 존중하되 `throwOnError`에 필요한 오류 예외를 유지합니다.

## 실습에서 같은 Query와 다른 결과를 나란히 봅니다

`labs/03-tanstack-query/05-query-observer/observer.test.ts`에서는 하나의 Query에 여러 Observer를 붙입니다. 한 Observer는 배열을, 다른 Observer는 길이를 읽게 하여 캐시 원본이 바뀌지 않는지 확인합니다. 같은 내용의 새 데이터를 쓰면 안정적인 select가 다시 호출되지 않고, 선택 함수를 바꾸면 새 결과를 계산해야 합니다.

속성 추적 테스트는 `trackResult(...).data`를 먼저 읽은 뒤 요청 상태만 바꿉니다. 데이터가 같다면 리스너는 호출되지 않아야 하고, 실제 데이터를 바꾸면 호출되어야 합니다. 명시적인 `notifyOnChangeProps`와 `throwOnError`의 오류 포함도 별도 상황으로 확인합니다. 원본 동작을 확인하려고 내부 필드를 억지로 열기보다 공개 결과와 리스너 호출을 관찰합니다.

신선도 테스트는 두 Observer에 서로 다른 staleTime을 주고 가짜 시계를 움직입니다. 만료 뒤에도 요청 함수가 저절로 호출되지 않는지, 포커스 판단은 어떤 값을 돌려주는지 확인합니다. static과 Infinity는 무효화 뒤의 결과로 구분합니다. 이 테스트들은 옵션 이름을 암기하기보다 어느 조건이 어느 행동을 허가하는지 보여 주는 작은 실험입니다.

## 정리하면

- Query는 공유 원본을, Observer는 신선도·선택·placeholder·알림 정책을 가집니다.
- staleTime 만료는 결과를 오래된 것으로 바꾸지만 그 타이머 자체가 요청하지는 않습니다.
- select는 데이터와 함수 참조가 같을 때 재사용되고 오류도 Observer에 머뭅니다.
- 속성 추적은 결과의 최상위 읽기를 기록하며 명시적 알림 목록으로 대체할 수 있습니다.
- 결과 갱신과 리스너 통지는 별개이고 오류 경계 정책은 오류 속성을 추가합니다.

제가 이 파일에서 배운 점은 공유를 많이 할수록 해석은 더 작게 분리해야 한다는 사실입니다. 같은 데이터를 공유한다는 이유로 화면의 모든 판단까지 합치면 옵션들이 서로 충돌합니다. 원본을 한곳에 두고 각 화면의 의미를 Observer에 두었기 때문에 캐시를 복제하지 않고도 서로 다른 사용 방식을 지원할 수 있습니다.

다음 장에서는 이 Observer 하나를 리액트 훅의 수명에 맞춥니다. 첫 렌더에서 결과를 읽는 시점과 실제로 구독하는 시점 사이에는 틈이 있습니다. `useBaseQuery`가 그 틈을 어떻게 다루는지 확인하겠습니다.
