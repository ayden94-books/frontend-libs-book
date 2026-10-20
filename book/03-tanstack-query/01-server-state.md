# 1장. 성공했는데 아직 가져오는 중입니다

저는 Query의 상태를 처음 읽다가 `status` 바로 아래의 `fetchStatus`에서 멈췄습니다. 요청의 상태를 나타내는 이름이 두 개나 필요할까요? 성공, 실패, 로딩만 있으면 될 것 같은데, 원본은 같은 객체에 두 상태를 나란히 저장하고 있었습니다. 이 차이를 이해하고 나니 서버 상태 관리가 요청을 보내는 훅보다 훨씬 넓은 문제라는 사실이 보였습니다.

상품 목록을 한 번 받은 뒤 화면에 표시하고 있다고 생각해 봅시다. 사용자가 다른 탭에 갔다가 돌아오면 목록을 다시 확인하고 싶습니다. 그동안 화면에는 기존 상품을 그대로 두고 작은 갱신 표시만 붙이면 됩니다. 이 순간 데이터는 성공한 결과이고, 다음 요청은 진행 중입니다. 하나의 상태 칸에는 이 두 사실을 함께 넣기 어렵습니다. 둘 중 하나를 버리는 대신, TanStack Query는 처음부터 질문을 나누었습니다.

## 화면에 있다는 사실이 소유권을 바꾸지는 않습니다

검색창의 입력 문자열과 검색 결과는 둘 다 리액트 state에 넣을 수 있습니다. 하지만 입력 문자열은 사용자가 타이핑한 순간 브라우저가 결정하고, 검색 결과는 서버가 돌려준 값을 브라우저가 보관합니다. 같은 변수 안에 들어간다는 이유로 값을 결정하는 주체까지 같아지지는 않습니다. 이 부에서 말하는 **서버 상태(server state)**는 그 두 번째 값, 서버의 사실을 어느 시점에 관찰한 사본입니다.

이 사본에는 값 외에 시간이 붙습니다. 상품 이름이 같더라도 방금 확인한 결과와 한참 전에 확인한 결과를 다르게 다루고 싶을 수 있습니다. 반대로 시간이 지났다고 그 이름이 틀렸다고 단정할 수도 없습니다. 서버가 바뀌었는지 클라이언트가 모르는 것뿐입니다. 신선도 정책은 참과 거짓을 판정하는 장치가 아니라, 언제 다시 확인할지 정하는 장치입니다.

여기에 공유도 붙습니다. 목록 화면과 헤더가 같은 상품 배열을 필요로 한다면 두 컴포넌트의 수명과 별개로 그 배열을 보관할 자리가 있어야 합니다. 목록이 잠깐 사라져도 헤더는 계속 값을 읽을 수 있고, 목록이 돌아오면 이전에 확인한 결과를 다시 쓸 수 있어야 합니다. 따라서 컴포넌트에 값이 있다는 사실만으로는 데이터를 누가 소유하고 얼마나 오래 보관하는지 설명할 수 없습니다.

그렇다면 `useEffect`에서 요청을 보내는 방식은 어디까지 해결할 수 있을까요? 요청을 시작하고 성공한 값을 `setState`로 넣는 일은 해결합니다. 키가 바뀔 때 이전 응답을 무시하는 정리 함수도 붙일 수 있습니다. 다만 이 정리 함수는 그 컴포넌트의 응답 경쟁을 막을 뿐입니다. 다른 컴포넌트가 같은 데이터를 요청하는 일까지 합쳐 주지는 않습니다. 지역적인 안전성과 공유 정책은 서로 다른 문제입니다.

예를 들어 검색어 A의 요청이 먼저 시작하고 검색어 B의 요청이 나중에 시작했는데, B의 응답이 먼저 도착할 수 있습니다. 아무 조건 없이 마지막 응답을 `setState`에 넣으면 뒤늦은 A가 B의 화면을 덮어씁니다. 이것이 **경쟁 조건(race condition)**입니다. 요청을 보낸 순서와 완료된 순서를 같은 것으로 생각한 데서 생긴 문제입니다. 정리 함수에서 이전 실행의 결과를 무시하게 하면 이 한 경로는 막을 수 있습니다.

하지만 A를 보는 컴포넌트 두 개가 동시에 마운트되는 경우는 남습니다. 두 effect는 각자 요청을 시작하며, 서로의 정리 함수도 모릅니다. 중복을 막으려면 컴포넌트 바깥에 진행 중인 작업을 공유해야 합니다. 응답이 오기 전에도 공유할 대상이 있다는 뜻입니다. 이 부에서는 직접 만든 훅을 계속 확장하는 대신, 실제 Query가 그 대상을 어떤 상태로 표현하는지부터 읽겠습니다.

## QueryState는 응답보다 많은 것을 기억합니다

`packages/query-core/src/query.ts`에는 `QueryState`라는 인터페이스가 있습니다. 앞부분은 마지막 데이터와 오류, 그리고 각각의 갱신 기록입니다. 주석까지 함께 읽으면 필드 이름만 보고 하기 쉬운 오해를 줄일 수 있습니다.

```ts
// =======================
// 예제 1.1: 데이터와 오류의 기록 (packages/query-core/src/query.ts 52~77행)
// =======================
export interface QueryState<TData = unknown, TError = DefaultError> {
  /**
   * The last successfully resolved data for the query.
   */
  data: TData | undefined
  /**
   * The number of times the query has successfully resolved.
   */
  dataUpdateCount: number
  /**
   * The timestamp for when the query most recently returned the `status` as `"success"`.
   */
  dataUpdatedAt: number
  /**
   * The error object for the query, if the last attempt resulted in an error.
   * - Defaults to `null`.
   */
  error: TError | null
  /**
   * The sum of all errors, incremented every time the query resolves with an error.
   */
  errorUpdateCount: number
  /**
   * The timestamp for when the query most recently returned the `status` as `"error"`.
   */
  errorUpdatedAt: number
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L52-L77)

`data`는 마지막으로 성공한 데이터입니다. 요청을 시작했다는 이유만으로 이 값이 없어지지는 않습니다. `dataUpdatedAt`은 데이터를 기록한 시각이고, `dataUpdateCount`는 갱신 횟수입니다. 시각과 횟수를 함께 두는 이유가 있을까요? 같은 밀리초 안에서도 갱신은 여러 번 일어날 수 있고, 컴포넌트가 붙기 전과 뒤를 구분할 때는 시각보다 횟수 비교가 명확합니다. 나중에 Observer의 `isFetchedAfterMount`가 바로 그 횟수를 사용합니다.

여기서 주석의 성공이라는 말을 네트워크 요청 성공으로만 좁혀 읽으면 안 됩니다. `setQueryData`로 직접 데이터를 쓰는 경우에도 Query의 성공 상태를 만드는 경로를 통과합니다. 반면 `initialData`는 시작 상태를 구성하므로 초기 횟수는 0입니다. 필드가 담는 것은 HTTP 응답 로그 전체가 아니라 Query가 관리하는 데이터의 갱신 기록입니다. 실제 호출 경로를 함께 읽어야 이름의 범위가 분명해집니다.

오류도 객체 하나만 두지 않습니다. 오류가 기록된 횟수와 시각이 별도로 있습니다. 같은 Error 객체가 다시 사용되어 참조가 같더라도 새로운 실패가 일어났다는 사실을 표현할 수 있습니다. 또 데이터 갱신 시각을 오류 시각으로 덮어쓰지 않으므로, 화면은 오래된 데이터와 새 오류를 함께 설명할 수 있습니다. 값을 새로 받지 못했다는 사실과 마지막으로 값을 받은 시점이 서로를 지우지 않는 구조입니다.

```ts
// =======================
// 예제 1.2: 실행 실패와 두 종류의 상태 (packages/query-core/src/query.ts 78~113행)
// =======================
  /**
   * The failure count for the current fetch.
   * - Incremented every time the fetch fails.
   * - Reset to `0` when the fetch succeeds.
   */
  fetchFailureCount: number
  /**
   * The reason the current fetch failed, as reported by the retryer.
   * - Reset to `null` when the fetch succeeds.
   */
  fetchFailureReason: TError | null
  /**
   * Metadata passed to the currently in-flight (or most recent) fetch, e.g. the
   * `fetchMore` direction for infinite queries.
   */
  fetchMeta: FetchMeta | null
  /**
   * Whether the query has been marked as invalidated via `invalidate()`.
   * - Reset to `false` whenever the query resolves successfully.
   */
  isInvalidated: boolean
  /**
   * The status of the query.
   * - `pending` if there's no cached data and no attempt was finished yet.
   * - `error` if the last attempt resulted in an error.
   * - `success` if the query has data.
   */
  status: QueryStatus
  /**
   * The fetch status of the query.
   * - `fetching`: the `queryFn` is currently executing.
   * - `paused`: a fetch wanted to run but has been paused (see network mode).
   * - `idle`: the query is not fetching.
   */
  fetchStatus: FetchStatus
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L78-L113)

아래쪽에서는 `fetchFailureCount`와 `fetchFailureReason`이 다시 등장합니다. 이미 오류가 있는데 실패 이유를 또 두는 이유는 재시도 때문입니다. 한 번의 시도가 실패해도 전체 실행은 끝나지 않을 수 있습니다. 아직 재시도할 기회가 남았다면 이번 실패를 기록하되, 최종 오류로 화면을 전환할 필요는 없습니다. 4장에서 읽을 Retryer가 그 중간 실패를 알려 줍니다.

`fetchMeta`는 그 실행을 설명하는 부가 정보입니다. 무한 쿼리에서는 다음 페이지를 가져오는지 이전 페이지를 가져오는지 같은 방향이 여기에 들어갑니다. 같은 Query라도 모든 요청의 목적이 같지는 않은 셈입니다. `isInvalidated`는 현재 데이터를 다시 확인해야 한다는 명시적인 표시이고, 시간 경과와는 다른 이유로 설정될 수 있습니다. 상품을 수정한 뒤 목록을 다시 확인하는 일이 대표적인 예입니다.

이제 마지막 두 필드를 구분할 수 있습니다. `status`는 데이터와 최종 결과를 설명하는 `pending`, `error`, `success`이고, `fetchStatus`는 실행을 설명하는 `fetching`, `paused`, `idle`입니다. `pending`은 아직 쓸 데이터가 없다는 상태이지 반드시 네트워크가 움직이고 있다는 뜻은 아닙니다. 자동 실행을 꺼 둔 쿼리도 `pending`일 수 있습니다. 그때 요청 상태는 `idle`입니다.

두 상태의 조합을 모두 외울 필요는 없습니다. 화면을 만들 때 질문 두 개를 차례로 하면 됩니다. 먼저 지금 보여 줄 데이터나 최종 오류가 있는지 확인하고, 그다음 현재 실행이 움직이는지 멈춰 있는지 확인합니다. 이 순서로 읽으면 기존 데이터가 있는 동안 갱신 표시를 붙이는 화면도, 데이터 없이 연결 복구를 기다리는 화면도 같은 모델로 설명할 수 있습니다.

## 시작 상태는 아직 요청하지 않은 상태입니다

Query 생성자가 마지막에 받아 쓰는 값은 `getDefaultState`가 만듭니다. 여기서 초기 데이터가 있는지를 확인하는 조건은 값의 참·거짓이 아니라 `undefined`와의 비교입니다.

```ts
// =======================
// 예제 1.3: 초기 데이터와 초기 갱신 시각 (packages/query-core/src/query.ts 1070~1089행)
// =======================
function getDefaultState<
  TQueryFnData,
  TError,
  TData,
  TQueryKey extends QueryKey,
>(
  options: QueryOptions<TQueryFnData, TError, TData, TQueryKey>,
): QueryState<TData, TError> {
  const data =
    typeof options.initialData === 'function'
      ? (options.initialData as InitialDataFunction<TData>)()
      : options.initialData

  const hasData = data !== undefined

  const initialDataUpdatedAt = hasData
    ? typeof options.initialDataUpdatedAt === 'function'
      ? options.initialDataUpdatedAt()
      : options.initialDataUpdatedAt
    : 0
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L1070-L1089)

숫자 0, 빈 문자열, `false`, `null`은 모두 유효한 데이터가 될 수 있습니다. 만약 `if (data)`로 판단했다면 재고 0개나 검색 결과가 없다는 값을 데이터 부재로 오해했을 것입니다. 원본은 `undefined`를 아직 데이터가 없다는 특별한 값으로 사용합니다. 따라서 요청 함수가 정상적으로 끝났는데 `undefined`를 반환하는 경우는 정상 성공으로 받아들이지 않습니다. 비어 있는 응답을 표현하려면 API의 의미에 맞는 다른 값을 반환해야 합니다.

`initialData`가 함수이면 여기서 실행합니다. 이는 매번 관찰할 때 데이터를 계산하는 셀렉터와 다릅니다. Query의 시작 값을 준비하는 함수입니다. `initialDataUpdatedAt`도 값 또는 함수일 수 있는데, 데이터가 없는 경우에는 호출할 필요가 없으므로 0을 사용합니다. 초기 데이터와 그 데이터가 언제 확인되었는지를 따로 넘길 수 있어, 지금 Query를 만들었다는 사실을 데이터의 실제 신선도와 혼동하지 않을 수 있습니다.

```ts
// =======================
// 예제 1.4: 생성 직후의 QueryState (packages/query-core/src/query.ts 1091~1105행)
// =======================
  return {
    data,
    dataUpdateCount: 0,
    dataUpdatedAt: hasData ? (initialDataUpdatedAt ?? Date.now()) : 0,
    error: null,
    errorUpdateCount: 0,
    errorUpdatedAt: 0,
    fetchFailureCount: 0,
    fetchFailureReason: null,
    fetchMeta: null,
    isInvalidated: false,
    status: hasData ? 'success' : 'pending',
    fetchStatus: 'idle',
  }
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L1091-L1105)

초기 데이터가 있으면 `success`, 없으면 `pending`입니다. 그런데 어느 쪽이든 `fetchStatus`는 `idle`입니다. 생성했다고 곧바로 요청했다는 뜻이 아니기 때문입니다. Query를 캐시에 준비하는 일과 실행하는 일을 나누면 서버에서 받은 데이터를 먼저 심거나, 자동 요청 없이 다른 코드가 갱신하는 값을 관찰하는 것도 가능합니다. 객체의 존재와 작업의 시작을 하나의 사건으로 묶지 않은 결정입니다.

이 차이는 `enabled: false`를 쓸 때 눈에 띕니다. Observer는 만들어지지만 자동 요청은 하지 않으므로 데이터 없는 결과가 `pending`이면서 `idle`일 수 있습니다. 이를 단순히 로딩 중이라고 표시하면 사용자가 시작하지도 않은 작업을 기다리게 됩니다. 원본 결과에서 `isLoading`이 `isPending && isFetching`으로 계산되는 이유도 여기에 있습니다. 아직 데이터가 없다는 사실만으로 로딩 애니메이션을 켜지 않습니다.

초기 데이터가 있다고 실제 요청을 한 번 했다는 기록이 생기는 것도 아닙니다. 위 코드의 `dataUpdateCount`와 `errorUpdateCount`는 모두 0입니다. 따라서 Query가 `success`인지와 Query가 실제 갱신 경로를 거쳤는지는 별개의 질문입니다. 라이브러리가 여러 파생 플래그를 제공하는 이유를 모두 편의 기능으로 생각하기 쉽지만, 이처럼 원래부터 다른 사실을 가리키는 값도 있습니다.

## fetchState는 기존 데이터를 지우지 않습니다

이제 요청이 시작될 때를 보겠습니다. `fetch` 액션은 현재 state를 펼친 뒤 `fetchState`가 돌려준 부분 상태를 합칩니다. 이 함수에는 데이터 삭제가 없습니다.

```ts
// =======================
// 예제 1.5: 요청 시작 때 바꾸는 필드 (packages/query-core/src/query.ts 1027~1046행)
// =======================
export function fetchState<
  TQueryFnData,
  TError,
  TData,
  TQueryKey extends QueryKey,
>(
  data: TData | undefined,
  options: QueryOptions<TQueryFnData, TError, TData, TQueryKey>,
) {
  return {
    fetchFailureCount: 0,
    fetchFailureReason: null,
    fetchStatus: canFetch(options.networkMode) ? 'fetching' : 'paused',
    ...(data === undefined &&
      ({
        error: null,
        status: 'pending',
      } as const)),
  } as const
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L1027-L1046)

맨 먼저 이번 실행의 실패 횟수와 이유를 초기화합니다. 이전 요청이 몇 번 실패했는지를 새 요청의 실패 횟수에 이어 붙이면 안 되기 때문입니다. 요청 상태는 `canFetch`의 판단에 따라 `fetching` 또는 `paused`가 됩니다. 연결 때문에 아직 시작할 수 없어도 실행하려는 의도는 이미 생겼으므로 `idle`과 구분합니다.

흥미로운 부분은 조건부 펼치기입니다. 데이터가 없을 때만 오류를 비우고 `status`를 `pending`으로 바꿉니다. 데이터가 있다면 이 두 필드에는 손대지 않습니다. 그러므로 성공한 목록을 갱신하면 `success/fetching`이고, 데이터가 남은 오류 상태에서 다시 갱신하면 `error/fetching`일 수도 있습니다. 다시 요청한다는 이유로 이전 결과의 의미를 미리 성공이나 대기로 바꾸지 않는 것입니다.

원본 `query.test.tsx`의 `should keep the previous query status when refetching` 테스트는 이 두 번째 경우를 확인합니다. 성공한 데이터를 만든 뒤 재요청을 실패시키고, 다시 재요청하는 동안에도 `status`가 `error`인지 봅니다. 단순히 성공 상태에서의 백그라운드 갱신만 확인했다면 놓칠 수 있는 경계입니다. 요청이 새로 시작되어도 이전 결과의 실패는 아직 해결되지 않았다는 해석이 코드에 들어 있습니다.

화면에서는 이 차이를 정책으로 받아들여야 합니다. 기존 목록이 있고 갱신 중이라면 목록을 유지할 수 있습니다. 기존 목록과 오류가 함께 있다면 목록 옆에 갱신 실패를 표시할 수도 있습니다. 어떤 UI가 적절한지는 제품이 정하지만, 라이브러리가 오류가 생기는 즉시 데이터를 삭제해 버렸다면 이런 선택은 불가능했을 것입니다. 풍부한 상태 모델은 UI를 복잡하게 만들기 위해서가 아니라 선택지를 잃지 않기 위해 필요합니다.

## 성공과 실패는 서로 대칭이 아닙니다

성공하면 새 데이터와 시각을 기록하고 오류와 무효화 표시를 지웁니다. 방금 확인한 결과를 다시 오래된 것으로 표시할 이유가 없기 때문입니다.

```ts
// =======================
// 예제 1.6: 성공 상태를 만드는 공통 부분 (packages/query-core/src/query.ts 1054~1062행)
// =======================
function successState<TData>(data: TData | undefined, dataUpdatedAt?: number) {
  return {
    data,
    dataUpdatedAt: dataUpdatedAt ?? Date.now(),
    error: null,
    isInvalidated: false,
    status: 'success' as const,
  }
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L1054-L1062)

하지만 여기에도 `fetchStatus`는 없습니다. 성공 상태를 만드는 함수가 요청 종료까지 결정하지는 않습니다. 실제 reducer는 성공 액션이 수동 갱신인지 확인한 뒤 요청 상태를 바꿀지 정합니다. 네트워크 요청이 진행되는 동안 `setQueryData`로 화면의 값을 바꾸더라도 실제 요청이 끝난 것은 아니므로, 수동 갱신은 `fetchStatus`를 그대로 남겨야 합니다. 9장에서 낙관적 갱신을 읽을 때 이 경계를 다시 만납니다.

```ts
// =======================
// 예제 1.7: 성공 액션과 수동 갱신의 차이 (packages/query-core/src/query.ts 961~976행)
// =======================
        case 'success':
          const newState = {
            ...state,
            ...successState(action.data, action.dataUpdatedAt),
            dataUpdateCount: state.dataUpdateCount + 1,
            ...(!action.manual && {
              fetchStatus: 'idle' as const,
              fetchFailureCount: 0,
              fetchFailureReason: null,
            }),
          }
          // If fetching ends successfully, we don't need revertState as a fallback anymore.
          // For manual updates, capture the state to revert to it in case of a cancellation.
          this.#revertState = action.manual ? newState : undefined

          return newState
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L961-L976)

`manual`이 아니면 요청을 `idle`로 바꾸고 실패 횟수도 초기화합니다. 수동 갱신이라면 갱신된 state를 되돌릴 후보로 남깁니다. 요청이 취소될 때 무조건 요청 시작 전 상태로 돌아가 버리면 그 사이 사용자가 직접 넣은 값까지 잃을 수 있기 때문입니다. 단순한 성공 처리처럼 보이지만 여기에는 요청 수명과 수동 갱신이 겹칠 때의 순서도 들어 있습니다.

실패 쪽은 다르게 생겼습니다. `...state`를 남긴 채 오류 관련 필드와 상태를 바꾸고, `data`에는 아무것도 대입하지 않습니다.

```ts
// =======================
// 예제 1.8: 최종 오류에서 남기는 데이터 (packages/query-core/src/query.ts 977~991행)
// =======================
        case 'error':
          const error = action.error
          return {
            ...state,
            error,
            errorUpdateCount: state.errorUpdateCount + 1,
            errorUpdatedAt: Date.now(),
            fetchFailureCount: state.fetchFailureCount + 1,
            fetchFailureReason: error,
            fetchStatus: 'idle',
            status: 'error',
            // flag existing data as invalidated if we get a background error
            // note that "no data" always means stale so we can set unconditionally here
            isInvalidated: true,
          }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L977-L991)

그래서 최초 요청이 실패하면 데이터 없는 오류이고, 백그라운드 요청이 실패하면 데이터가 있는 오류가 됩니다. `isInvalidated: true`는 기존 데이터를 다시 확인할 대상으로 만듭니다. 긴 `staleTime`을 지정했더라도 마지막 재요청이 실패한 결과를 정상적으로 최신이라고 보기는 어렵다는 판단입니다. 다만 뒤에서 읽을 `staleTime: 'static'`은 시간 기반 판단의 별도 예외이므로, 무효화와 모든 자동 요청을 같은 것으로 설명해서는 안 됩니다.

실패 횟수도 이 시점에서 한 번 더 증가합니다. Retryer가 중간 실패 때 알린 횟수와 최종 실패가 합쳐져 결과에 나타나는 것입니다. 이것을 HTTP 상태 코드와 같은 한 번의 응답 속성으로 보면 이해하기 어렵습니다. Query의 실패 필드들은 한 번의 실행 안에 여러 시도가 들어갈 수 있다는 모델 위에 있습니다. 다음 요청이 시작되면 앞서 읽은 `fetchState`가 이 실행 단위의 기록을 다시 초기화합니다.

## 상태를 바꾼 뒤에 해석을 갱신합니다

필드가 많아도 상태 변경의 출구는 모여 있습니다. 액션을 reducer에 넣어 새 state를 만든 뒤 Observer와 캐시에 알립니다.

```ts
// =======================
// 예제 1.9: 상태 교체와 관찰자 알림 (packages/query-core/src/query.ts 1005~1015행)
// =======================
    this.state = reducer(this.state)

    notifyManager.batch(() => {
      // Keep the current iteration stable if an observer unsubscribes
      // synchronously while it is being notified.
      this.observers.slice().forEach((observer) => {
        observer.onQueryUpdate()
      })

      this.#cache.notify({ query: this, type: 'updated', action })
    })
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L1005-L1015)

Observer를 먼저 부르는 순서가 중요합니다. 캐시 구독자가 갱신 이벤트를 받았을 때 Observer의 결과도 같은 변화에 맞추어 계산되어 있어야 하기 때문입니다. 상태를 새 객체로 교체한 다음 알리므로 구독자는 변경 전 state를 읽고 나중에 값을 다시 추측할 필요가 없습니다. 이 알림이 리액트 렌더까지 모두 동기적으로 끝낸다는 뜻은 아닙니다. 코어의 결과 계산과 프레임워크의 알림 예약은 다음 장들에서 나누어 읽겠습니다.

`observers.slice()`라는 작은 복사도 그냥 장식이 아닙니다. 한 Observer가 알림을 받는 도중에 구독을 해제하면 원래 배열이 바뀝니다. 그 배열을 그대로 순회하면 뒤에 있는 Observer를 건너뛸 수 있습니다. 여기서는 현재 알림을 시작할 때의 목록을 복사하여 순회를 안정시킵니다. 같은 구독 시스템 안에서도 자료구조와 호출 위치에 따라 필요한 보호가 다르다는 점을 기억해 두면 좋습니다.

## 실습에서는 응답 시점을 직접 정합니다

이 장의 `labs/03-tanstack-query/01-server-state/naive.test.tsx`는 실제 `QueryClient`와 `QueryObserver`를 사용합니다. 먼저 데이터 없는 비활성 Observer가 `pending/idle`인지 확인하고, 초기 데이터가 있는 Query의 요청을 완료하지 않은 채 `success/fetching`을 읽습니다. 응답 프로미스를 직접 완료한 뒤에는 `success/idle`로 바뀌는지 확인합니다. 네트워크가 느리기를 기대하는 대신, 완료 여부 자체를 테스트가 소유합니다.

백그라운드 오류 테스트에서는 먼저 데이터를 넣고, 요청 함수를 거부하는 프로미스로 바꿉니다. 최종 상태의 `status`가 `error`이고 `fetchStatus`가 `idle`이어도 기존 데이터는 남아 있어야 합니다. 테스트 이름과 단언이 바로 이 장의 핵심 주장입니다. 라이브러리의 구조를 흉내 낸 객체가 아니라 설치된 실제 패키지에 같은 상황을 주기 때문에, 설명이 원본과 어긋나면 이 작은 실험부터 실패합니다.

가짜 타이머를 사용하는 테스트에서는 마지막에 Client를 비우고 타이머를 원래대로 돌려놓습니다. Query는 요청하지 않아도 GC 타이머를 만들 수 있기 때문입니다. 응답 함수만 제어하면 모든 비동기가 사라진다고 생각해서는 안 됩니다. 요청의 완료는 프로미스가, 보관 수명은 타이머가 담당한다는 구분을 테스트에서도 그대로 유지합니다.

## 정리하면

- 서버 데이터는 값뿐 아니라 언제 확인했고 어떤 실행이 진행 중인지까지 함께 관리합니다.
- `status`와 `fetchStatus`는 다른 축이므로 성공한 데이터와 진행 중인 요청이 공존할 수 있습니다.
- 초기 데이터가 있으면 성공 상태로 시작하지만, 요청 상태는 여전히 `idle`입니다.
- 백그라운드 실패는 이전 데이터를 지우지 않고 오류와 무효화 표시를 더합니다.
- 수동 데이터 갱신과 네트워크 요청 종료는 같은 사건이 아닙니다.

제가 이 파일에서 배운 점은 상태 이름을 줄이는 것보다 질문을 정확히 나누는 일이 먼저라는 사실입니다. 데이터가 있는지, 마지막 실행이 실패했는지, 지금 새 실행이 움직이는지는 각각 답해야 합니다. 이 답들을 하나의 로딩 boolean으로 합치면 코드는 짧아지지만 화면이 선택할 수 있는 행동도 줄어듭니다.

다음 장에서는 이 풍부한 상태를 읽는 사람들과 어떻게 연결할지 살펴봅니다. 상태를 보관하는 것과 변화에 관심을 등록하는 것은 별개의 일입니다. 그 두 번째 일을 맡은 `subscribable.ts`는 오히려 아주 작습니다.
