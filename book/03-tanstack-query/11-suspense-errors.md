# 11장. 아직 돌려줄 데이터가 없으면 무엇을 던질까요

저는 Suspense 쿼리를 처음 읽을 때 일반 쿼리 결과의 loading 분기를 훅 안으로 옮긴 정도일 것이라고 생각했습니다. 그런데 데이터가 없는 렌더는 끝까지 진행되지 않으므로 effect 구독도 아직 붙지 않을 수 있습니다. 일반 쿼리처럼 구독 시작이 요청의 출발점이 되기만 해서는, 기다리는 컴포넌트가 영원히 요청을 시작하지 못할 수 있습니다.

원본은 이 경우 렌더 중에 낙관적 fetch를 시작하고 그 프로미스를 던집니다. 이후 오류가 생기면 같은 프로미스를 계속 거부하는 대신 Query에 기록된 오류를 다음 렌더에서 다시 판단합니다. 이번 장에서는 **서스펜스(Suspense)**의 대기와 **오류 경계(error boundary)**의 실패 처리, 사용자의 재시도 허가가 어떻게 나뉘는지 읽겠습니다.

## useSuspenseQuery는 별도의 Query를 만들지 않습니다

Suspense 훅은 QueryObserver와 useBaseQuery를 그대로 사용합니다. 달라지는 것은 몇 가지 옵션의 계약입니다. 일반 쿼리 훅이 pending 결과를 반환할 수 있는 반면, Suspense 훅은 정상적으로 반환한 위치에서 데이터가 정의되어 있다는 약속을 강화합니다.

```ts
// =======================
// 예제 11.1: Suspense 훅이 고정하는 옵션 (packages/react-query/src/useSuspenseQuery.ts 88~99행)
// =======================
  return useBaseQuery(
    {
      ...options,
      enabled: true,
      suspense: true,
      throwOnError: defaultThrowOnError,
      placeholderData: undefined,
    },
    QueryObserver,
    queryClient,
  ) as UseSuspenseQueryResult<TData, TError>
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/useSuspenseQuery.ts#L88-L99)

사용자 옵션을 펼친 뒤 enabled를 true, suspense를 true로 지정합니다. throwOnError는 기본 정책 함수로 고정하고 placeholderData는 undefined로 둡니다. 순서상 이 값들은 앞의 옵션을 덮어씁니다. 타입에서도 enabled와 placeholderData, 자유로운 throwOnError 설정을 제외하는 이유가 런타임 코드와 맞물립니다. 데이터를 기다리지 않는 비활성 상태를 정상 반환하면 data 보장을 유지하기 어렵기 때문입니다.

이것은 서버 데이터가 영원히 성공한다는 보장이 아닙니다. 처음 데이터가 없으면 위의 Suspense 경계가 대기를 맡고, 표시할 데이터 없이 최종 실패하면 오류 경계가 맡습니다. 데이터가 이미 있는 상태의 백그라운드 오류는 반환 결과로 남을 수 있습니다. 정상 반환한 결과의 data가 정의되어 있다는 약속과 status가 언제나 success라는 약속은 다릅니다.

또 skipToken은 이 훅의 요청 함수로 사용할 수 없습니다. 일반 훅에서는 조건부 비활성화와 타입 추론을 돕지만, Suspense에서는 데이터 없이 실행을 영원히 막는 상태가 정상 반환 계약과 맞지 않습니다. 원본의 개발 환경 검사는 이를 오류 메시지로 알립니다. 같은 QueryObserver를 사용해도 어댑터가 선택한 계약에 따라 허용 옵션이 달라지는 것입니다.

## 기다릴 조건은 fetching보다 pending입니다

`shouldSuspend`는 결과가 pending인지 봅니다. 요청 상태가 fetching인지만 보지 않습니다.

```ts
// =======================
// 예제 11.2: 렌더를 멈출 조건 (packages/react-query/src/suspense.ts 68~73행)
// =======================
export const shouldSuspend = (
  defaultedOptions:
    | DefaultedQueryObserverOptions<any, any, any, any, any>
    | undefined,
  result: QueryObserverResult<any, any>,
) => defaultedOptions?.suspense && result.isPending
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/suspense.ts#L68-L73)

이미 데이터가 있는 Query가 백그라운드로 갱신 중이라면 status는 success이고 fetchStatus는 fetching일 수 있습니다. 이때마다 Suspense fallback으로 돌아가면 사용자가 읽던 목록이 사라집니다. 데이터 없는 대기와 기존 데이터를 유지하는 갱신을 구분하기 위해 pending을 기준으로 삼습니다. 1장의 두 상태 축이 여기서는 렌더를 계속할 수 있는지 결정하는 입력입니다.

반대로 오프라인으로 실행이 paused여도 데이터가 없다면 pending입니다. 아직 화면에 돌려줄 데이터가 없다는 사실은 네트워크가 움직이는지와 별개입니다. Suspense 경계는 이 대기를 표현할 수 있지만, fallback에 어떤 안내를 보여 줄지는 앱의 정책입니다. 라이브러리가 프로미스를 던진다는 이유만으로 연결 상태를 사용자에게 자동 설명하는 것은 아닙니다.

useBaseQuery는 이 조건이 참이면 fetchOptimistic의 반환값을 던집니다. 이 throw는 오류를 알리는 throw와 문법은 같지만 값이 프로미스라는 점에서 역할이 다릅니다. 지금은 렌더를 완료할 수 없고 해당 작업이 진행되면 다시 읽어야 한다는 신호입니다. 그 아래 오류 판단은 대기 조건을 지나 정상적으로 결과를 다시 볼 수 있을 때 실행됩니다.

```ts
// =======================
// 예제 11.3: 대기와 오류를 다른 값으로 던집니다 (packages/react-query/src/useBaseQuery.ts 131~147행)
// =======================
  // Handle suspense
  if (shouldSuspend(defaultedOptions, result)) {
    throw fetchOptimistic(defaultedOptions, observer, errorResetBoundary)
  }

  // Handle error boundary
  if (
    getHasError({
      result,
      errorResetBoundary,
      throwOnError: defaultedOptions.throwOnError,
      query,
      suspense: defaultedOptions.suspense,
    })
  ) {
    throw result.error
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/useBaseQuery.ts#L131-L147)

이 순서를 바꾸어 이전 오류를 먼저 던지면 사용자가 재시도하도록 reset한 상황에서도 새 실행을 시작할 기회를 잃을 수 있습니다. 반대로 모든 실패를 계속 pending으로 감추면 오류 경계가 문제를 표시하지 못합니다. 대기와 오류는 서로 다른 경계이며, 현재 결과와 reset 상태가 어느 쪽을 선택할지 결정합니다.

## 구독하기 전의 요청은 캐시가 붙잡습니다

Observer의 fetchOptimistic은 필요한 Query를 Cache에서 만들거나 찾고 fetch를 실행합니다. 컴포넌트의 일반 구독이 아직 붙지 않아도 Query와 Retryer는 캐시 안에 존재합니다. 그래서 중단된 렌더가 다시 시도될 때 같은 키의 진행 중 실행이나 완료 데이터를 찾을 수 있습니다.

이것이 렌더마다 요청 함수만 직접 호출하는 코드와 다른 점입니다. 렌더는 여러 번 다시 시도될 수 있지만 Query의 실행은 키로 공유됩니다. 컴포넌트의 로컬 state만 작업을 붙잡고 있다면 초기 렌더가 커밋되지 않은 경우 그 상태의 수명을 그대로 가정하기 어렵습니다. 원본은 컴포넌트 밖에 있는 캐시를 대기의 연결점으로 사용합니다.

이 버전의 fetchOptimistic에는 요청 프로미스 외에 캐시 갱신을 기다리는 프로미스도 있습니다. 같은 해시의 Query에 정의된 데이터가 생기면 그 데이터로 결과를 만들 수 있습니다.

```ts
// =======================
// 예제 11.4: 데이터가 먼저 캐시에 도착하는 경로 (packages/query-core/src/queryObserver.ts 427~446행)
// =======================
    let unsubscribe = () => {}
    let resolveEarly:
      | ((result: QueryObserverResult<TData, TError>) => void)
      | undefined

    const cachePromise = new Promise<QueryObserverResult<TData, TError>>(
      (resolve) => {
        resolveEarly = resolve
        unsubscribe = this.#client.getQueryCache().subscribe((event) => {
          if (
            event.type === 'updated' &&
            event.query.queryHash === query.queryHash &&
            query.state.data !== undefined
          ) {
            unsubscribe()
            resolve(this.createResult(query, defaultedOptions))
          }
        })
      },
    )
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L427-L446)

그리고 두 경로를 Promise.race로 기다립니다. 요청이 끝나기 전에 다른 경로에서 setQueryData나 하이드레이션으로 데이터를 제공하면, 표시할 데이터가 생긴 시점에 대기를 끝낼 수 있습니다. 네트워크 실행이 완료되었다는 사실과 지금 렌더할 데이터가 있다는 사실을 다시 분리한 것입니다.

```ts
// =======================
// 예제 11.5: 요청 완료와 캐시 데이터의 경쟁 (packages/query-core/src/queryObserver.ts 448~463행)
// =======================
    return Promise.race([
      query
        .fetch()
        .then(() => {
          const result = this.createResult(query, defaultedOptions)
          // Settle the subscriber promise so both branches always settle.
          // This value is ignored by Promise.race since the fetch branch already won.
          resolveEarly?.(result)
          return result
        })
        .finally(() => {
          unsubscribe()
        }),
      cachePromise,
    ])
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L448-L463)

어느 경로로 끝나든 임시 캐시 구독을 정리합니다. 요청 경로가 이겨도 다른 분기의 프로미스를 resolve해 두어 관련 상태가 불필요하게 남지 않게 합니다. 여기의 구독은 일반 QueryObserver 리스너와 다른 임시 연결입니다. Suspense가 기다리는 동안 QueryCache 전체를 구독하되 해시가 맞는 갱신만 받습니다.

이 조기 완료는 요청 자체를 취소하는 코드가 아닙니다. 캐시에 데이터가 생겨 렌더를 이어 가더라도 원래 fetch는 계속될 수 있고 나중에 더 새 데이터를 쓸 수 있습니다. 결과를 사용할 수 있는 시점과 네트워크 자원의 수명이 같지 않다는 점을 기억해야 합니다. 테스트에서 Suspense가 풀렸다고 queryFn 작업이 끝났다고 단정하면 이 경계를 놓칩니다.

## 실패한 프로미스가 오류 UI를 직접 만들지는 않습니다

리액트 어댑터의 fetchOptimistic 래퍼는 실패를 catch하여 reset 표시를 지웁니다. 이 래퍼가 돌려주는 프로미스는 거부를 그대로 전달하지 않습니다.

```ts
// =======================
// 예제 11.6: 대기 프로미스의 실패 뒤 reset 정리 (packages/react-query/src/suspense.ts 83~102행)
// =======================
export const fetchOptimistic = <
  TQueryFnData,
  TError,
  TData,
  TQueryData,
  TQueryKey extends QueryKey,
>(
  defaultedOptions: DefaultedQueryObserverOptions<
    TQueryFnData,
    TError,
    TData,
    TQueryData,
    TQueryKey
  >,
  observer: QueryObserver<TQueryFnData, TError, TData, TQueryData, TQueryKey>,
  errorResetBoundary: QueryErrorResetBoundaryValue,
) =>
  observer.fetchOptimistic(defaultedOptions).catch(() => {
    errorResetBoundary.clearReset()
  })
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/suspense.ts#L83-L102)

그렇다면 오류는 사라진 것일까요? 그렇지 않습니다. Query.fetch의 실패 경로는 이미 Query state에 오류를 기록했습니다. 대기 프로미스가 끝난 뒤 렌더가 다시 결과를 읽으면 useBaseQuery가 그 오류를 오류 경계 정책으로 판단합니다. 대기를 깨우는 통로와 오류를 화면에 전달하는 통로가 분리된 것입니다.

이 구조 덕분에 오류 전달에 필요한 데이터 존재 여부와 현재 fetch 상태, reset 여부를 한자리에서 함께 확인할 수 있습니다. 프로미스의 거부만 그대로 오류 경계에 보내면 캐시의 기존 데이터나 사용자의 재시도 의도를 다시 판단할 기회가 줄어듭니다. Promise.catch를 보았다고 무조건 오류를 숨긴다고 해석하지 말고, 오류가 저장되는 다른 경로가 있는지 따라가야 합니다.

또 reset 표시를 지우는 이유가 있습니다. 사용자가 재시도를 허가했지만 새 실행도 실패했다면 이전 허가가 영원히 남아서 오류를 계속 감추면 안 됩니다. 이번 실패를 다시 경계로 전달할 수 있도록 일회성 허가를 소비합니다. reset은 오류 객체를 지우는 명령이 아니라 다음 실행을 허용하는 신호에 가깝습니다.

## 데이터가 있는 실패는 기본적으로 화면에 남습니다

Suspense의 기본 throwOnError는 오류 종류를 검사하지 않습니다. Query에 데이터가 없는지를 봅니다.

```ts
// =======================
// 예제 11.7: 표시할 데이터가 없을 때 던지는 기본 정책 (packages/react-query/src/suspense.ts 18~26행)
// =======================
export const defaultThrowOnError = <
  TQueryFnData = unknown,
  TError = DefaultError,
  TData = TQueryFnData,
  TQueryKey extends QueryKey = QueryKey,
>(
  _error: TError,
  query: Query<TQueryFnData, TError, TData, TQueryKey>,
) => query.state.data === undefined
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/suspense.ts#L18-L26)

최초 요청이 최종 실패하면 data가 undefined이므로 오류 경계로 전달합니다. 반면 성공한 목록을 갱신하다 실패하면 이전 data가 남아 있으므로 기본적으로 목록을 계속 렌더할 수 있습니다. 컴포넌트는 결과의 error나 isRefetchError를 읽어 갱신 실패를 따로 표현할 수 있습니다. 전체 화면을 오류 fallback으로 교체할지와 오류가 존재하는지는 다른 판단입니다.

이 정책은 데이터가 오래되어도 무조건 신뢰하라는 뜻은 아닙니다. 보존된 데이터로 계속 렌더할 수 있게 한다는 기본값입니다. 오래된 데이터로 어떤 행동까지 허용할지는 제품이 결정해야 합니다. 조회 결과를 보여 주는 일과 그 데이터를 기준으로 중요한 변경 명령을 실행하는 일의 조건은 다를 수 있습니다.

또 Query의 원본 데이터와 Observer의 선택 결과가 다를 수 있다는 앞 장의 경계가 있습니다. 실제 오류 판단 함수는 Suspense이고 결과 data가 없는 경우도 별도로 봅니다. 선택 함수가 오류를 던져 결과를 만들지 못한 상황까지 고려해야 합니다. 기본ThrowOnError 함수 하나만 읽고 모든 경계 오류의 조건을 설명하면 부족합니다.

## 오류를 던지기 전에는 네 가지 상태를 함께 봅니다

errorBoundaryUtils의 getHasError는 현재 결과가 오류인지, reset되었는지, 요청이 진행 중인지, 대응하는 Query가 있는지를 확인합니다. 마지막에 Suspense의 데이터 부재 또는 throwOnError 정책을 적용합니다.

```ts
// =======================
// 예제 11.8: 오류 경계로 전달할 조건 (packages/react-query/src/errorBoundaryUtils.ts 95~103행)
// =======================
  return (
    result.isError &&
    !errorResetBoundary.isReset() &&
    !result.isFetching &&
    query &&
    ((suspense && result.data === undefined) ||
      shouldThrowError(throwOnError, [result.error, query]))
  )
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/errorBoundaryUtils.ts#L95-L103)

`!result.isFetching` 조건은 새 요청이 진행 중인 동안 이전 오류만 보고 즉시 경계로 돌아가지 않게 합니다. 데이터가 있는 오류 상태에서 다시 가져오는 동안 Query status는 error로 남을 수 있다는 1장의 설명과 연결됩니다. 오류가 저장되어 있다는 사실과 이번 렌더를 실패로 끝낼지의 결정은 요청 상태까지 함께 봐야 합니다.

`!errorResetBoundary.isReset()`도 비슷한 역할입니다. 사용자가 다시 시도하겠다고 했으면 이전 오류가 캐시에 남아 있어도 그 오류를 곧바로 다시 던지지 않을 기회가 필요합니다. 오류 객체를 삭제하는 대신 전달 정책에 reset 신호를 포함하는 방식입니다. 캐시 기록을 유지하면서 새 실행을 허용할 수 있습니다.

일반 useQuery에서 throwOnError가 함수이면 오류와 Query를 받아 선택적으로 경계에 보낼 수 있습니다. Suspense 훅은 자신의 data 보장을 위해 고정된 기본 정책을 사용합니다. 같은 유틸리티를 공유하지만 공개 훅의 선택권이 같지는 않습니다. 타입 계약과 실행 코드의 덮어쓰기 순서를 함께 읽어야 옵션을 정확히 이해할 수 있습니다.

## 오류 UI를 지우는 것과 쿼리 재시도를 허가하는 것은 다릅니다

QueryErrorResetBoundary라는 이름 때문에 이 컴포넌트가 리액트 오류를 잡아 fallback을 렌더한다고 생각할 수 있습니다. 실제로는 boolean 하나를 가진 값과 Context를 제공합니다. 오류를 포착하는 리액트 경계는 별도로 필요합니다.

```tsx
// =======================
// 예제 11.9: reset 여부를 보관하는 값 (packages/react-query/src/QueryErrorResetBoundary.tsx 45~68행)
// =======================
function createValue(): QueryErrorResetBoundaryValue {
  let isReset = false
  return {
    /**
     * Clears the reset state, so queries know not to try again until the boundary is reset again.
     */
    clearReset: () => {
      isReset = false
    },
    /**
     * Resets any query errors within the boundary, so queries know they can try again.
     */
    reset: () => {
      isReset = true
    },
    /**
     * Returns whether the boundary has been reset and not yet cleared.
     * @returns `true` if the boundary has been reset and not yet cleared.
     */
    isReset: () => {
      return isReset
    },
  }
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/QueryErrorResetBoundary.tsx#L45-L68)

reset은 true를, clearReset은 false를 쓰고 isReset은 그 값을 읽습니다. 이 값 자체는 리액트 state의 boolean이 아니라 함수들이 공유하는 지역 변수입니다. reset을 호출했다고 그것만으로 트리가 다시 렌더되는 것은 아닙니다. 바깥 오류 경계가 자신의 오류 화면을 해제하면서 자식을 다시 렌더하고, 그때 Query 훅이 이 신호를 읽는 연결이 필요합니다.

Provider 컴포넌트는 이 값 객체를 useState로 한 번 만들고 유지합니다. children이 함수이면 값을 인자로 호출하고, 아니면 그대로 렌더합니다. 앱은 전달받은 reset을 실제 오류 경계의 재시도 동작과 연결할 수 있습니다. Query reset 경계와 리액트 error boundary가 두 개라는 사실을 이름에서보다 코드에서 확인하는 편이 분명합니다.

```tsx
// =======================
// 예제 11.10: reset 값의 Provider 수명 (packages/react-query/src/QueryErrorResetBoundary.tsx 160~169행)
// =======================
export const QueryErrorResetBoundary = ({
  children,
}: QueryErrorResetBoundaryProps) => {
  const [value] = React.useState(() => createValue())
  return (
    <QueryErrorResetBoundaryContext.Provider value={value}>
      {typeof children === 'function' ? children(value) : children}
    </QueryErrorResetBoundaryContext.Provider>
  )
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/QueryErrorResetBoundary.tsx#L160-L169)

가까운 QueryErrorResetBoundary가 없으면 훅은 기본 Context 값을 사용할 수 있습니다. 하지만 화면별로 재시도 범위를 분리하려면 별도의 경계를 두는 의미가 있습니다. 하나의 영역을 다시 시도하는 동작이 무관한 영역의 오류 전달 정책까지 건드리지 않게 할 수 있습니다. 어떤 범위가 같은 허가를 공유하는지는 컴포넌트 트리에서 정합니다.

## reset 전에는 재마운트만으로 다시 요청하지 않습니다

오류 경계가 자식을 다시 렌더하려고 할 때마다 실패한 쿼리가 자동 재요청하면, 사용자가 원하지 않는 반복이나 오류 화면의 흔들림이 생길 수 있습니다. 원본은 reset되지 않은 오류 경계 정책에서 retryOnMount를 false로 바꿉니다.

```ts
// =======================
// 예제 11.11: 실패한 쿼리의 자동 재마운트 요청을 막습니다 (packages/react-query/src/errorBoundaryUtils.ts 38~53행)
// =======================
  const throwOnError =
    query?.state.status === 'error' &&
    typeof options.throwOnError === 'function'
      ? shouldThrowError(options.throwOnError, [
          query.state.error as TError,
          query,
        ])
      : options.throwOnError

  if (options.suspense || throwOnError) {
    // Prevent retrying failed query if the error boundary has not been reset yet
    if (!errorResetBoundary.isReset()) {
      options.retryOnMount = false
    }
  }
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/errorBoundaryUtils.ts#L38-L53)

이 함수는 현재 오류에 대한 throwOnError가 함수이면 실제 오류와 Query로 평가합니다. 함수 객체가 존재한다는 이유만으로 무조건 모든 오류를 경계로 보내는 것처럼 처리하지 않습니다. 선택적인 오류 정책을 적용한 일반 쿼리에서 경계가 처리하지 않을 오류까지 재마운트 금지에 묶지 않으려는 구분입니다.

사용자가 reset하면 이 차단이 적용되지 않을 수 있고, 마운트 요청 정책이 새 실행을 시작할 기회를 얻습니다. 컴포넌트가 실제로 마운트된 뒤에는 effect가 reset 표시를 다시 지웁니다. 다음 오류까지 영구적인 통행증을 주는 것이 아니라 이번 재시도에 필요한 기간만 허용합니다. 비동기 실패 시 래퍼가 clearReset하는 경로와 함께 reset의 소비 수명을 만듭니다.

```ts
// =======================
// 예제 11.12: 마운트 뒤 재시도 허가를 소비합니다 (packages/react-query/src/errorBoundaryUtils.ts 60~66행)
// =======================
export const useClearResetErrorBoundary = (
  errorResetBoundary: QueryErrorResetBoundaryValue,
) => {
  React.useEffect(() => {
    errorResetBoundary.clearReset()
  }, [errorResetBoundary])
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/errorBoundaryUtils.ts#L60-L66)

QueryErrorResetBoundary의 reset은 `queryClient.resetQueries`와 다른 API입니다. 앞의 것은 오류 전달과 재마운트 요청의 허가를 바꾸고, 뒤의 것은 Query state를 초기 상태로 돌리는 캐시 작업입니다. 이름이 비슷해도 데이터와 오류 기록을 어떻게 다루는지 다릅니다. 다시 시도 버튼을 만들 때 어느 경계를 바꿔야 하는지 먼저 정해야 합니다.

## 잠깐 중단된 렌더가 캐시를 잃지 않게 합니다

Suspense에서는 요청이 끝났다고 바로 정상 구독이 붙는다고 단정하기 어렵습니다. 렌더를 다시 시도하는 사이에 데이터가 stale로 바뀌거나 GC되어 새 요청을 시작하면 대기가 반복될 수 있습니다. `ensureSuspenseTimers`는 이 짧은 간격을 위해 시간 옵션에 최소값을 적용합니다.

```ts
// =======================
// 예제 11.13: Suspense를 위한 시간 하한 (packages/react-query/src/suspense.ts 34~60행)
// =======================
export const ensureSuspenseTimers = (
  defaultedOptions: DefaultedQueryObserverOptions<any, any, any, any, any>,
) => {
  if (defaultedOptions.suspense) {
    // Handle staleTime to ensure minimum 1000ms in Suspense mode
    // This prevents unnecessary refetching when components remount after suspending
    const MIN_SUSPENSE_TIME_MS = 1000

    const clamp = (value: number | 'static' | undefined) =>
      value === 'static'
        ? value
        : Math.max(value ?? MIN_SUSPENSE_TIME_MS, MIN_SUSPENSE_TIME_MS)

    const originalStaleTime = defaultedOptions.staleTime
    defaultedOptions.staleTime =
      typeof originalStaleTime === 'function'
        ? (...args) => clamp(originalStaleTime(...args))
        : clamp(originalStaleTime)

    if (typeof defaultedOptions.gcTime === 'number') {
      defaultedOptions.gcTime = Math.max(
        defaultedOptions.gcTime,
        MIN_SUSPENSE_TIME_MS,
      )
    }
  }
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/suspense.ts#L34-L60)

staleTime은 최소 1000밀리초가 됩니다. undefined이면 그 하한을 사용하고, 함수이면 함수를 감싸 반환값에 하한을 적용합니다. static은 그대로 둡니다. 숫자인 gcTime도 최소 1000밀리초로 올립니다. 서버에서 데이터가 실제로 1초 동안 절대 바뀌지 않는다는 의미가 아니라, 중단된 렌더의 재개 과정에서 곧바로 같은 일을 반복하지 않기 위한 어댑터 정책입니다.

Infinity는 Math.max를 거쳐도 Infinity이고, static은 별도 분기로 보존됩니다. gcTime이 숫자로 지정되지 않았다면 여기서 강제로 새 숫자를 넣지 않습니다. Removable의 환경별 기본값이 이어질 수 있습니다. 모든 시간 옵션을 일괄적으로 1초로 바꾼다고 요약하면 원본과 다릅니다. 하한과 고정값은 다른 계약입니다.

원본 `suspense.test.tsx`는 숫자와 함수형 staleTime, undefined, 충분히 긴 staleTime의 경우를 나누어 확인합니다. 이 장의 실습에서는 짧은 gcTime과 staleTime을 지정한 실제 Suspense 훅을 렌더하고, 첫 데이터 뒤 빠르게 다시 마운트해도 요청을 바로 반복하지 않는지 가짜 시간으로 확인합니다. 타이머 자체가 규칙인 테스트이므로 실제 sleep은 필요하지 않습니다.

## Suspense는 요청을 자동으로 병렬화하지 않습니다

한 컴포넌트에서 Suspense 쿼리 훅을 여러 번 순서대로 호출하면 첫 훅이 프로미스를 던지는 순간 그 렌더의 이후 코드는 진행되지 않습니다. 따라서 뒤의 훅이 아직 요청을 시작하지 못해 직렬적인 대기가 생길 수 있습니다. 원본 useSuspenseQuery의 주석도 이 요청 폭포를 설명하고, 여러 쿼리를 함께 다루는 API를 구분합니다.

이 문제는 Query의 중복 제거가 실패해서 생기는 것이 아닙니다. 아직 호출되지 않은 두 번째 요청을 Query가 공유하거나 예약할 수는 없습니다. 실행을 어느 렌더 경계 앞에서 준비할지의 문제입니다. 여러 독립 요청을 함께 시작하려면 해당 계약을 제공하는 API나 미리 가져오는 경로를 사용해야 합니다. 하나의 훅에 Suspense를 붙이는 것만으로 데이터 의존성 그래프가 자동으로 병렬화되지는 않습니다.

또 이 훅의 원본 주석은 취소가 동작하지 않는다는 제한을 명시합니다. 일반 구독이 아직 붙지 않은 대기 경로를 일반 쿼리의 마지막 Observer 해제와 똑같이 생각해서는 안 됩니다. 이 장에서는 Suspense를 범용 요청 취소 수단으로 설명하지 않습니다. 데이터 대기 계약을 바꾸는 기능과 전송 자원의 취소 계약은 별도로 확인해야 합니다.

## 실습은 fallback과 실제 데이터가 바뀌는 경계를 봅니다

`labs/03-tanstack-query/11-suspense-errors/suspense.test.tsx`는 실제 useSuspenseQuery를 Suspense와 테스트용 리액트 오류 경계 안에서 렌더합니다. 요청 함수가 반환하는 프로미스를 직접 제어하여 처음에는 fallback이 보이고, 성공하면 데이터가 보이는지 확인합니다. 리액트 경계를 가짜 함수로 대체하지 않으므로 프로미스 던지기부터 렌더 재개까지 실제 연결을 통과합니다.

오류 테스트는 재시도를 꺼 첫 실패가 결정적으로 경계에 도착하게 합니다. 사용자가 다시 시도하는 동작에서 Query reset과 실제 오류 경계 reset을 함께 호출한 뒤 성공하는 요청으로 바꿉니다. 재마운트만으로 재시도가 시작되지 않는 조건과 reset 후 새 실행이 가능한 조건을 구분합니다. 정상적인 오류 테스트에서 리액트가 기록한 오류는 예상한 오류로 단언하고 복원합니다.

백그라운드 실패는 먼저 캐시에 데이터를 넣고 재요청을 거부하여 기존 데이터가 계속 렌더되는지 확인합니다. 이 상황을 최초 실패와 같은 fallback 테스트로 합치지 않습니다. 또한 캐시에 데이터를 먼저 써서 Suspense 대기를 풀 수 있는 경우는 실제 Observer의 fetchOptimistic으로 확인합니다. 네트워크 완료와 렌더 가능 시점이 다르다는 앞의 설명을 실행으로 연결합니다.

## 정리하면

- Suspense 훅은 같은 Query와 Observer를 사용하며 데이터 없는 정상 반환을 허용하지 않는 계약을 더합니다.
- 대기는 pending 결과에서 프로미스를 던지고 오류는 다음 결과의 데이터·실행·reset 상태로 판단합니다.
- 기본 정책은 기존 데이터가 있는 백그라운드 오류에서 그 데이터를 유지합니다.
- QueryErrorResetBoundary는 실제 오류 UI가 아니라 재시도 허가를 공유합니다.
- 시간 하한은 렌더 재개 중 반복 요청과 이른 GC를 줄이지만 병렬화나 취소를 대신하지 않습니다.

제가 이 코드에서 배운 점은 오류를 없애는 것과 오류를 다시 다룰 기회를 주는 것이 다르다는 사실입니다. 원본은 오류 기록을 캐시에 남기면서 대기 프로미스, 오류 전달 정책, reset 신호를 나누었습니다. 덕분에 이전 데이터를 보존하는 화면과 처음부터 실패한 화면, 사용자가 다시 시도한 화면을 같은 엔진으로 표현할 수 있습니다.

다음 장에서는 컴포넌트 밖의 경계를 한 번 더 넘습니다. 서버가 이미 준비한 Query 상태를 브라우저에 전달할 때, 데이터뿐 아니라 진행 중 상태와 갱신 시각도 어떻게 옮겨야 하는지 살펴보겠습니다.
