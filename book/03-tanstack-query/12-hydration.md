# 12장. 서버가 준비한 캐시를 클라이언트에 넘긴다

이 장의 질문은 “서버에서 이미 받은 데이터를 브라우저가 같은 요청 없이 이어 사용할 수 있는가”다. 캐시에서 전달할 상태를 뽑는 dehydrate와 새 Client에 병합하는 hydrate를 구현한다. 단순 JSON 저장과 진행 중 프로미스의 전달, React 렌더 중 새 Query를 넣는 일과 기존 Query를 갱신하는 일을 구분한다.

## 값만 전달하면 잃어버리는 정보

서버에서 상품 목록을 읽어 HTML을 만들고 브라우저에서도 같은 목록을 다시 요청한다고 하자. 첫 화면에는 서버 결과가 있지만 클라이언트 QueryCache에는 아무것도 없을 수 있다. 그러면 브라우저의 훅은 데이터 없는 초기 요청으로 출발한다. 서버가 이미 한 일을 클라이언트가 모르기 때문이다.

단순히 배열만 prop으로 전달하면 화면을 그릴 수는 있다. 그러나 어떤 key의 데이터인지, 언제 갱신되었는지, 어떤 상태로 기록해야 하는지까지 캐시와 맞추려면 별도의 규약이 필요하다. 하이드레이션(hydration)은 이 데이터를 기존 캐시 모델에 맞는 형태로 다시 구성하는 과정이다.

Query 인스턴스 전체를 전송하지는 않는다. 인스턴스 안에는 함수, listener, timer, Retryer, Client 참조처럼 실행 환경에 속한 것들이 있다. 전달할 것은 key, 해시, 상태, 시각 등 재구성에 필요한 정보다. 이 전달 형태를 만드는 일을 탈수(dehydration)라고 부른다.

## 무엇을 탈수할지 먼저 정한다

캐시에 있는 모든 Query가 전달할 가치가 있는 것은 아니다. 아직 데이터가 없거나 실패한 항목을 기본으로 포함하면 브라우저에 불필요한 상태가 넘어갈 수 있다. 기준 버전 원본의 기본 Query 필터는 성공한 Query만 포함한다.

원본 `packages/query-core/src/hydration.ts` — [기본 Query 탈수 필터](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/hydration.ts#L219-L221)

```ts
export function defaultShouldDehydrateQuery(query: Query) {
  return query.state.status === 'success'
}
```

“데이터가 있으면 포함”과도 미묘하게 다르다. 이전 data가 남아 있지만 백그라운드 요청 실패로 status가 error가 된 Query는 기본 필터에서 제외된다. 반대로 status가 success인 채 백그라운드 fetching 중이면 성공 상태이므로 포함될 수 있다. 필터는 fetchStatus가 idle인지 직접 검사하지 않는다.

원본 dehydrate는 shouldDehydrateQuery 옵션을 먼저 보고 Client 기본 dehydrate 옵션, 마지막으로 기본 필터를 사용한다. Mutation에 대해서는 기본적으로 paused인 항목을 선택한다. 미니 구현은 Query만 전달하며 Mutation 탈수·재개는 생략한다.

`labs/03-tanstack-query/mini/hydration.ts`

```ts
export const defaultShouldDehydrateQuery = (query: Query) => query.state.status === 'success'
```

미니 dehydrate도 사용자가 shouldDehydrateQuery를 넘기면 그 필터를 사용한다. pending Query를 포함하려면 기본 성공 필터를 확장하거나 다른 필터를 명시해야 한다. pending promise 지원 코드가 존재한다고 pending Query가 기본적으로 모두 전송되는 것은 아니다.

## 전달 형태의 필드

미니 DehydratedQuery는 queryKey, queryHash, state, dehydratedAt, 선택적인 promise를 가진다. state 안에는 dataUpdatedAt이 있다. 이 두 시각을 구분해야 한다. dataUpdatedAt은 마지막 성공 데이터를 기록한 시각이고 dehydratedAt은 전달용 snapshot을 만든 시각이다. pending 상태에는 성공 데이터 시각이 없을 수 있으므로 탈수 시각이 별도의 판단 근거가 된다.

원본 [dehydrateQuery](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/hydration.ts#L178-L201)는 여기에 meta와 queryType도 선택적으로 담는다. queryType은 무한 Query를 복원할 때 그 동작 유형을 이어 주는 정보다. queryFn이나 staleTime 같은 일반 실행 옵션 전체를 snapshot에 넣지는 않는다.

원본 `packages/query-core/src/hydration.ts` — [pending 프로미스 포함](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/hydration.ts#L193-L199)

```ts
    queryKey: query.queryKey,
    queryHash: query.queryHash,
    ...(query.state.status === 'pending' && {
      promise: dehydratePromise(query, serializeData, shouldRedactErrors),
    }),
```

state는 새 객체로 펼치지만 data의 모든 하위 값을 깊게 복사한다는 뜻은 아니다. 데이터는 불변으로 다룬다는 캐시 계약을 계속 지켜야 한다. snapshot 생성 후 원래 data 객체를 직접 수정하면 전달하려던 값도 영향을 받을 수 있다.

## 미니 dehydrate 구현

`labs/03-tanstack-query/mini/hydration.ts`

```ts
export function dehydrate(client: QueryClient, options: {
  shouldDehydrateQuery?: (query: Query) => boolean
} = {}): DehydratedState {
  const include = options.shouldDehydrateQuery ?? defaultShouldDehydrateQuery
  return {
    queries: client.queryCache.getAll().filter(include).map((query) => ({
      queryKey: query.queryKey, queryHash: query.queryHash,
      state: { ...query.state }, dehydratedAt: Date.now(),
      ...(query.state.status === 'pending' ? { promise: query.promise } : {}),
    })),
  }
}
```

이 함수는 서버 요청을 실행하지 않는다. 이미 Client에 있는 항목을 선택하고 전달 형태로 바꾼다. 따라서 서버에서 prefetch 또는 명령형 요청을 언제 시작하고 기다릴지는 호출자가 정한다. 모든 성공을 기다린 뒤 snapshot을 만들 수도 있고, 지원하는 전송 계층에서는 pending을 포함해 작업을 이어 넘길 수도 있다.

함수 이름이 dehydrate라고 해서 JSON.stringify를 실행하는 것도 아니다. 반환값은 자바스크립트 객체다. JSON으로 보낼 수 없는 data나 Error, Promise가 들어 있는지, 어떤 직렬화가 필요한지는 전송 계층과 옵션의 책임이다. 성공 JSON 데이터만 포함한 가장 단순한 경우와 스트리밍 프로미스를 포함한 경우를 같은 전송 방식으로 설명하지 않는다.

## 기존 캐시보다 오래된 데이터는 덮지 않는다

브라우저가 이미 사용 중인 화면에서 새 서버 snapshot을 받을 수 있다. 그 사이 브라우저에서 더 최신 데이터를 얻었다면 서버에서 온 값이라는 이유만으로 덮어쓰면 안 된다. hydrate는 key의 정체성뿐 아니라 dataUpdatedAt을 비교한다.

`labs/03-tanstack-query/mini/hydration.ts`

```ts
    if (!existing || entry.state.dataUpdatedAt > query.state.dataUpdatedAt) {
      query.setState({
        ...entry.state,
        fetchStatus: existing ? query.state.fetchStatus : 'idle',
      })
    }
```

기존 항목이 없으면 상태를 넣는다. 기존 항목이 있으면 전달된 dataUpdatedAt이 엄격하게 더 클 때만 넣는다. 같으면 기존 상태를 유지한다. 이 비교는 매번 같은 snapshot을 적용해도 의미 없는 변경을 만들지 않는 멱등성(idempotence)의 한 부분이다.

원본 [hydrate의 기존 Query 병합](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/hydration.ts#L348-L380)도 dataUpdatedAt을 비교한다. 다만 동기적으로 읽을 수 있는 완료된 thenable이 있으면 dehydratedAt을 추가로 비교하는 경로가 있다. 미니는 이 동기 thenable 특례를 생략한다.

시각 비교는 서버가 보증한 데이터 revision 비교와 같지 않다. 양쪽 시계가 같은 시간축에서 의미 있게 비교된다는 전제가 있다. 도메인에서 엄격한 버전 충돌 해결이 필요하면 서버 revision이나 별도 정책을 함께 설계해야 한다. 이 구현이 시간 정보만으로 모든 분산 데이터 충돌을 해결한다고 확대하지 않는다.

## fetchStatus를 그대로 복사하지 않는 이유

서버 snapshot의 fetchStatus가 fetching이라고 브라우저에서 실제 네트워크 작업이 이미 실행 중인 것은 아니다. 프로세스의 실행 상태를 값처럼 복사하면 클라이언트 Query가 영원히 fetching으로 남을 수 있다. 새 Query를 복원할 때는 fetchStatus를 idle로 바꾼다.

기존 Query가 있으면 이야기가 다르다. 브라우저에서 이미 요청을 수행 중일 수 있다. 그때 서버 snapshot의 idle을 덮어쓰면 현재 실행 중인 작업을 없다고 표현하게 된다. 따라서 기존 Query에 병합할 때는 현재 fetchStatus를 유지한다.

원본 [새 Query 복원](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/hydration.ts#L381-L410)은 idle로 초기화하고, 기존 Query 경로는 전달 state에서 fetchStatus를 제외한다. 이것은 3장에서 결과 상태와 요청 상태를 분리한 설계가 환경 간 전달에서도 유용하다는 예다. data와 status는 전달할 수 있지만 현재 실행의 소유권은 수신 환경에 있다.

원본에는 pending snapshot의 프로미스가 이미 동기적으로 데이터를 제공하는 경우 success로 상태를 바꾸는 분기도 있다. 데이터가 실제로 준비되었는데 계속 pending으로 남기지 않기 위한 처리다. 단순히 data가 있다는 이유로 오류 snapshot까지 success로 바꾸지 않도록 pending인 경우로 제한한다.

## pending 프로미스가 있다면 새 요청을 시작하지 않는다

기준 버전은 pending Query의 프로미스를 탈수할 수 있다. hydrate에서 이 프로미스를 Query.fetch의 initialPromise로 넘기면 queryFn을 다시 호출하는 대신 이미 진행 중인 작업을 기다릴 수 있다.

미니 Query.fetch는 initialPromise가 있으면 첫 시도에서 그것을 사용하고 변수를 비운다. 이후 재시도에는 queryFn이 필요하다. 미니 hydrate는 전달된 프로미스를 이용해 같은 완료 경로로 Query 상태를 성공 또는 오류로 갱신한다.

`labs/03-tanstack-query/mini/hydration.ts`

```ts
    if (entry.promise && !wasPending && !wasFetching &&
      entry.dehydratedAt > query.state.dataUpdatedAt) {
      void query.fetch(entry.promise).catch(() => {})
    }
```

여기서 wasPending과 wasFetching은 snapshot을 병합하기 전의 기존 Query 상태다. 새로 만든 Query가 pending이라는 이유로 전달된 프로미스를 받지 못하게 하면 안 된다. 기존 수신 환경의 작업이 이미 있던 경우와 이번에 새로 만든 항목을 구분한다.

원본 [initialPromise 연결 조건](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/hydration.ts#L413-L432)은 promise가 있고 syncData가 없으며 기존 Query가 pending/fetching이 아니고 탈수 시각이 더 새로울 때 연결한다. 이미 실행 중인 클라이언트 작업을 오래된 서버 promise로 대체하지 않으려는 조건이다.

## Promise를 JSON에 넣을 수 있다는 뜻은 아니다

일반 Promise는 JSON.stringify로 실행 상태를 전송할 수 없다. 같은 프로세스 안에서 객체를 다른 Client에 전달하는 테스트와 서버·브라우저 사이에서 Promise를 지원하는 프레임워크 전송은 다른 수준이다. 이 실습의 pending 전달 테스트는 전자를 검증한다.

원본 [dehydratePromise](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/hydration.ts#L139-L165)는 성공 값에 serializeData를 적용하고 거부 오류를 선택적으로 가린다. 기본적으로 거부 오류를 일반적인 redacted 오류로 바꾸며, shouldRedactErrors가 false를 반환하면 원래 오류를 유지한다. 별도의 catch로 처리되지 않은 거부를 피하면서 전달할 promise 자체의 거부는 보존한다.

미니는 serializeData/deserializeData, 오류 가림, 프레임워크 전송을 생략한다. 따라서 학습용 snapshot을 임의의 HTML 문자열에 직접 끼워 넣는 코드를 제공하지 않는다. 전송 계층이 어떤 값과 오류를 지원하는지, 어떻게 안전하게 삽입하고 복원하는지는 그 환경의 계약으로 별도 확인해야 한다. 여기서 증명하는 것은 Query가 주어진 진행 중 작업을 이어 받을 수 있다는 점이다.

## HydrationBoundary의 두 적용 시점

React에서 snapshot을 언제 반영할지도 중요하다. 처음 보는 key라면 자식이 렌더하기 전에 캐시에 넣어야 자식 훅이 서버 데이터를 즉시 읽는다. 모든 hydrate를 effect로 미루면 첫 렌더에서는 캐시가 비어 새 요청 또는 로딩 상태로 출발할 수 있다.

반면 기존 Query를 렌더 중에 새 서버 데이터로 덮으면 현재 화면을 보고 있는 Observer에게 아직 커밋되지 않은 전환의 값이 전달될 수 있다. 전환이 취소되더라도 기존 화면 데이터가 미리 바뀌는 문제가 생긴다. 원본 HydrationBoundary는 새 Query와 기존 Query를 나누어 처리한다.

원본 [HydrationBoundary의 분류와 적용](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/HydrationBoundary.tsx#L113-L167)는 새 Query를 렌더 중 hydrate하고, 기존 Query 중 더 새로운 항목을 hydrationQueue로 남겨 effect에서 적용한다. 주석은 useMemo가 성능 최적화일 뿐 내부 동작은 매 렌더 실행되어도 안전해야 한다고 명시한다.

미니 구현도 두 경계를 나눈다.

`labs/03-tanstack-query/mini/HydrationBoundary.tsx`

```tsx
  const existing = useMemo(() => {
    const incoming = state.queries.filter((entry) => !client.queryCache.get(entry.queryHash))
    const queued = state.queries.filter((entry) => client.queryCache.get(entry.queryHash))
    hydrate(client, { queries: incoming })
    return { queries: queued }
  }, [client, state])
  useEffect(() => { hydrate(client, existing) }, [client, existing])
  return children
```

미니는 기존 항목 중 새 것만 미리 고르는 최적화를 생략하고 기존 항목 전체를 effect로 넘긴다. 실제 갱신 여부는 hydrate의 timestamp 비교가 다시 결정한다. 원본은 pending promise의 신규성까지 고려해 queue를 좁히고 optionsRef로 전달 옵션 수명을 관리한다.

children은 복원이 끝날 때까지 무조건 숨기는 대상이 아니다. 새 Query는 첫 렌더 전에 준비하고 기존 Query의 더 새로운 데이터는 커밋 뒤 적용한다. IsRestoringProvider가 복원 중 구독을 보류하는 모델과 HydrationBoundary의 렌더/커밋 병합 모델은 목적과 시점이 다르다.

## 왜 원본은 sync thenable도 읽는가

Promise는 일반적으로 비동기 완료를 떠올리게 하지만 프레임워크가 전달하는 thenable의 동작은 다를 수 있다. 원본 hydrate는 tryResolveSync로 이미 제공할 수 있는 데이터를 읽을 수 있는지 확인한다. 데이터가 즉시 있다면 새 Retryer를 만들어 다시 기다릴 이유가 없다.

원본 [tryResolveSync](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/hydration.ts#L22-L43)는 then callback이 동기적으로 값을 설정했는지 확인하고, then 결과에 catch가 없을 수 있는 경우도 처리한다. 이 코드를 “일반 Promise의 상태를 동기적으로 읽는 API”라고 설명하면 안 된다. 주어진 thenable의 동작에서 이미 사용할 수 있는 값을 추출하는 경로다.

미니는 native Promise의 일반적인 비동기 완료만 다룬다. source의 모든 특수 thenable 분기를 복제하는 대신 완료 상태 전달과 initialPromise 재사용의 기본 구조를 분리해 배운다.

## Zustand persist와 같은 이름, 다른 목적

1부의 Zustand persist도 저장된 상태를 읽어 현재 store에 넣는 과정을 hydration이라고 부른다. 그러나 중심 질문이 다르다. persist는 클라이언트가 소유한 상태를 저장 매체에 보관했다가 다시 이어 쓰는 모델이다. Query의 서버 전달은 다른 실행 환경에서 이미 관찰한 서버 상태를 현재 캐시에 인계하는 모델이다.

Zustand 5.0.15의 [persist 복원 경로](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L253-L335)를 보면 storage.getItem, 저장 버전 비교, migrate, merge, set이 연결된다. 새 복원이 시작되면 hydrationVersion을 증가시켜 이전 비동기 복원 결과가 나중에 덮지 못하게 한다. 여기서 version은 저장 스키마와 복원 실행의 문제다.

Query hydrate는 queryHash별 항목과 dataUpdatedAt을 비교한다. 이전 snapshot보다 클라이언트 캐시가 최신이면 기존 데이터를 보존한다. 전달 뒤의 staleTime은 클라이언트 Observer 옵션으로 다시 해석한다. snapshot을 받았다고 그 서버 데이터가 영원히 권위 있는 최신 값이 되는 것은 아니다.

| 질문 | Zustand persist | Query dehydrate/hydrate |
| --- | --- | --- |
| 중심 목적 | 로컬 상태를 저장 매체에서 복구 | 다른 환경에서 준비한 서버 상태 인계 |
| 식별 단위 | 저장 이름과 store 상태 | Query key/해시별 캐시 항목 |
| 충돌 판단의 핵심 | version, migrate, merge 및 복원 실행 순서 | dataUpdatedAt, 기존 실행 상태, pending 전달 시각 |
| 가져오지 않는 것 | 함수 등은 merge/설계로 보존 | queryFn, listener, 타이머 등 실행 자원 |
| 복원 뒤의 질문 | 로컬 상태를 어떻게 계속 저장할 것인가 | 언제 서버와 재검증할 것인가 |

이 표는 두 기능이 서로를 전혀 사용할 수 없다는 뜻은 아니다. Query 캐시를 저장소에 영속화하는 별도 계층도 생각할 수 있다. 그 경우에도 저장 매체에서의 복원과 서버 상태의 신선도는 별개의 정책이다. 도구 이름보다 값의 최종 소유권과 시각 정보를 먼저 보아야 한다.

## 테스트로 전달 계약을 확인한다

첫 테스트는 success, pending, error Query를 만들고 기본 dehydrate 결과에 success만 있는지 확인한다. default filter를 무심코 data 존재 여부로 바꾸면 이 계약이 달라질 수 있다. 두 번째 테스트는 수신 캐시의 시각을 200으로 두고 전달 시각 100, 200, 300을 차례로 적용한다. 100과 200에서는 로컬 데이터가 남고 300에서만 서버 데이터로 바뀌어야 한다.

세 번째 테스트는 서버 Client에서 deferred 요청을 시작하고 pending을 포함하는 필터로 탈수한다. 수신 Client에는 queryFn을 등록하지 않는다. hydrate 후 deferred를 완료하면 두 Client에 같은 값이 들어와야 한다. 이것은 수신 측이 새 네트워크 함수를 실행하지 않고 initialPromise를 사용했다는 증거다. 서버와 브라우저 사이의 실제 스트림 전송까지 검증한 것은 아니다.

네 번째 테스트는 서버에서 성공 데이터를 만든 뒤 HydrationBoundary 아래 자식이 첫 렌더부터 해당 값을 읽는지 확인한다. staleTime은 Infinity로 두어 이 테스트가 “새 snapshot을 첫 렌더에 넣는가”만 검증하게 한다. queryFn 호출 수가 0이어야 한다.

원본 [기본 필터와 timestamp 테스트](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/__tests__/hydration.test.tsx#L399-L571)는 같은 핵심 계약을 여러 입력으로 확인한다. [React HydrationBoundary 테스트](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/__tests__/HydrationBoundary.test.tsx#L39-L106)는 Context와 사용자 지정 Client에서 복원된 값이 렌더되는지 확인한다.

## 원본과의 차이

- 미니 snapshot은 Query만 포함한다. paused Mutation 탈수·복원·재개는 없다.
- 데이터 직렬화 변환, 오류 가림, meta와 queryType, custom queryHash 복원은 생략했다.
- 동기 thenable의 완료값 추출과 그 timestamp 특례는 구현하지 않는다.
- pending Promise 실습은 같은 자바스크립트 실행 환경에서 두 Client 사이의 인계다. 네트워크 직렬화 또는 특정 서버 프레임워크 스트리밍을 증명하지 않는다.
- 미니 HydrationBoundary는 기존 항목 전체를 effect에 넘기고 hydrate에서 신규성을 판정한다. 원본처럼 queue를 미리 최적화하지 않는다.

## 정리와 연습 문제

탈수는 실행 객체에서 전달 가능한 정보를 고르고, 복원은 수신 환경의 실행 상태를 보존하며 데이터를 병합하는 일이다. dataUpdatedAt은 오래된 snapshot의 역행을 막고, initialPromise는 진행 중 작업을 이어 받는 통로다. React에서는 새 Query의 첫 렌더 준비와 기존 Query의 커밋 후 갱신을 구분한다.

1. 수신 Query가 fetching인 동안 더 최신 snapshot을 적용하라. 데이터는 바뀌더라도 fetchStatus와 진행 중 프로미스가 유지되는지 검사한다.
2. Date 값을 serializeData/deserializeData로 전달하는 기능을 추가한다. JSON 변환 전후 의미를 테스트하되 전송 계층과 코어 변환을 분리한다.
3. 기존 Query를 가진 화면에서 HydrationBoundary 상태를 바꾸고 렌더 단계와 effect 뒤에 어떤 데이터가 보이는지 기록한다. 새 Query와 기존 Query의 적용 시점이 다른 이유를 설명한다.

이제 미니 라이브러리는 한 key의 상태 저장에서 출발해 여러 화면의 관찰, 실패와 재시도, 환경 사건, 수명, 서버 변경, 페이지, 렌더 대기, 환경 간 전달까지 이어졌다. 각 장의 기능은 별도 예제가 아니라 같은 QueryCache와 Query를 사용한다. 원본에서 아직 구현하지 않은 분기를 만날 때도 그 분기가 어느 책임 경계를 보완하는지 찾으면 구조를 잃지 않고 읽을 수 있다.
