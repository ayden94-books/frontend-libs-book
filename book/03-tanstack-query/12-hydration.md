# 12장. 데이터는 옮겨도 진행 중인 요청까지 복사하지는 않습니다

저는 하이드레이션 코드를 처음 읽을 때 캐시의 state를 그대로 다른 Client에 넣으면 끝날 것이라고 생각했습니다. 그런데 원본은 신규 Query의 fetchStatus를 일부러 idle로 바꿉니다. 서버에서 fetching이었던 상태를 그대로 복사하면 브라우저에서도 실제 요청이 진행 중인 것처럼 보이지만, 그 요청을 실행하던 Retryer는 브라우저에 없기 때문입니다. 값의 기록과 작업의 실체는 같은 방식으로 옮길 수 없었습니다.

서버가 데이터를 받아 HTML을 만들었더라도 브라우저의 QueryCache는 별개의 메모리입니다. 그 사이를 잇는 것이 **탈수(dehydration)**와 **하이드레이션(hydration)**입니다. 이번 장에서는 무엇을 전달 대상으로 고르고, 기존 캐시와 어떻게 합치며, 리액트가 그 병합을 어느 시점에 실행하는지 읽겠습니다. 1부의 Zustand persist와 이름만 비교하면 둘 다 복원을 다루지만, 여기서 읽을 중심은 서버 데이터의 갱신 기록과 진행 중 실행의 경계입니다.

## 값만 전달하면 언제 받은 값인지 잃습니다

서버에서 상품 배열만 내려 주면 브라우저는 내용을 알 수 있지만 언제 확인한 결과인지는 모릅니다. 지금 컴포넌트가 렌더됐다는 시각을 데이터 갱신 시각으로 사용하면 실제보다 더 오래 신선한 것으로 볼 수 있습니다. 반대로 캐시가 비어 있다고 생각하면 이미 서버가 한 요청을 다시 시작합니다. 따라서 Query의 값과 함께 그 값을 설명하는 상태도 전달해야 합니다.

그렇다고 Query 객체 전체를 직렬화할 수는 없습니다. Query에는 Client와 Cache 참조, Observer 목록, Retryer, AbortController와 연결되는 실행 문맥이 있습니다. 함수와 이벤트 연결은 다른 프로세스에서 그대로 재사용할 수 있는 데이터가 아닙니다. 원본은 실행 객체에서 전달할 기록만 뽑아 평범한 상태 형태로 만듭니다.

이 경계는 앱의 데이터 격리와도 연결됩니다. 서버에서 어느 Client의 캐시를 탈수하느냐에 따라 브라우저에 전달할 데이터 범위가 정해집니다. 모든 요청이 하나의 전역 Client를 공유한 뒤 전체 캐시를 전달하면 의도하지 않은 데이터까지 섞일 수 있습니다. 하이드레이션 필터만 보기 전에 Client의 소유 범위가 요청에 맞는지 확인해야 합니다.

## 기본값은 성공 Query와 멈춘 Mutation입니다

dehydrate는 모든 캐시 항목을 무조건 전달하지 않습니다. Query와 Mutation에 각각 기본 필터가 있습니다.

```ts
// =======================
// 예제 12.1: 기본 탈수 대상 (packages/query-core/src/hydration.ts 209~221행)
// =======================
export function defaultShouldDehydrateMutation(mutation: Mutation) {
  return mutation.state.isPaused
}

/**
 * The default `shouldDehydrateQuery` predicate used by `dehydrate`. Only dehydrates queries whose status is
 * `'success'`.
 * @param query - The query to check.
 * @returns `true` if the query's status is `'success'`.
 */
export function defaultShouldDehydrateQuery(query: Query) {
  return query.state.status === 'success'
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/hydration.ts#L209-L221)

Query는 status가 success일 때 기본 대상으로 선택됩니다. 처음부터 실패한 요청이나 아직 데이터 없는 요청을 기본 결과에 넣지 않습니다. 실패한 서버 요청을 브라우저에서 어떤 오류 UI로 다룰지는 별도 정책일 수 있기 때문입니다. 필요하면 shouldDehydrateQuery로 범위를 바꿀 수 있지만, 기본값이 무엇인지 알아야 예상하지 못한 pending 작업이 자동으로 전송된다고 생각하지 않습니다.

Mutation은 paused인 것만 기본 대상으로 선택됩니다. 서버 변경의 성공 이력을 전부 화면에 전달하는 것이 목적이 아니라, 이어서 실행해야 하는 멈춘 명령의 상태를 복원할 수 있게 하는 쪽에 가깝습니다. 다만 상태를 복원했다고 mutationFn 코드까지 전달되는 것은 아닙니다. 이어 실행할 환경에서 적절한 기본 함수와 옵션을 준비해야 합니다.

필터는 함수 인자 옵션, Client의 dehydrate 기본 옵션, 라이브러리 기본 필터 순으로 선택됩니다. 한 필터를 지정하면 다른 기본 필터와 자동으로 AND되는 것이 아니라 해당 선택을 대체합니다. 성공 Query와 pending Query를 함께 보내려면 그 의도를 반환 조건에 표현해야 합니다. 기본 필터가 뒤에서 몰래 다시 적용될 것으로 기대하면 대상이 달라집니다.

원본 `hydration.test.tsx`는 기본적으로 성공한 Query만 복원되는 경우와 사용자 필터로 범위를 바꾸는 경우를 나눕니다. 이 장의 실습도 캐시에 성공, 오류, pending 상태를 준비해 dehydrate 결과에 어떤 키가 들어가는지 확인합니다. 직렬화된 데이터가 그럴듯하게 생겼다는 확인보다 포함 정책을 직접 검증하는 편이 명확합니다.

## 탈수 결과에는 키와 시각, 상태와 종류가 들어갑니다

개별 Query를 탈수하는 함수는 전달할 필드를 명시적으로 구성합니다. 옵션 전체를 펼치지 않습니다.

```ts
// =======================
// 예제 12.2: Query에서 전달할 기록을 고릅니다 (packages/query-core/src/hydration.ts 178~201행)
// =======================
export function dehydrateQuery(
  query: Query,
  serializeData?: TransformerFn,
  shouldRedactErrors?: (error: unknown) => boolean,
): DehydratedQuery {
  return {
    dehydratedAt: Date.now(),
    state: {
      ...query.state,
      ...(query.state.data !== undefined && {
        data: serializeData
          ? serializeData(query.state.data)
          : query.state.data,
      }),
    },
    queryKey: query.queryKey,
    queryHash: query.queryHash,
    ...(query.state.status === 'pending' && {
      promise: dehydratePromise(query, serializeData, shouldRedactErrors),
    }),
    ...(query.meta && { meta: query.meta }),
    ...(query.queryType && { queryType: query.queryType }),
  }
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/hydration.ts#L178-L201)

dehydratedAt은 스냅샷을 만든 시각이고 dataUpdatedAt은 데이터가 갱신된 시각입니다. 둘이 같은 개념이 아니기 때문에 별도로 존재합니다. pending Query가 스냅샷을 만든 뒤 완료되어 그 결과를 나중에 읽는 경로에서는 데이터 갱신 기록만으로 전후 관계를 표현하기 어려울 수 있습니다. 스냅샷의 시각이 추가 비교 기준이 됩니다.

state는 얕게 펼치고, 데이터가 정의되어 있으면 serializeData를 적용할 수 있습니다. 기본적으로 데이터를 깊게 복사해 불변한 별도 메모리로 만드는 함수는 아닙니다. 같은 프로세스에서 탈수 결과를 보관한 채 원본 데이터 객체를 직접 변이하면 참조가 공유된 부분에 영향이 갈 수 있습니다. Query의 불변 갱신 계약을 지키는 것과 전송용 직렬화를 실제로 수행하는 것을 구분해야 합니다.

queryKey와 queryHash를 함께 넣는 이유도 있습니다. 이름으로 항목을 찾으려면 해시가 필요하고, 이후 필터나 요청 문맥에는 원래 키가 필요합니다. 사용자 정의 해시를 사용했다면 기본 해시로 다시 계산한 값과 다를 수 있으므로 전달된 해시의 의미도 유지해야 합니다. 키를 문자열 하나로 바꾸고 원래 구조를 버리는 방식과는 다릅니다.

queryType도 전달됩니다. 무한 쿼리의 페이지 배열만 복원하고 쿼리 종류를 잃으면 이후 실행에서 일반 fetch 행동을 적용할 수 있습니다. 원본은 infinite 표식을 복원 옵션의 `_type`으로 이어 주어 페이지 재요청 행동을 보존합니다. 데이터의 형태뿐 아니라 그 데이터를 다시 갱신할 의미가 최소한으로 함께 전달되는 것입니다.

반면 queryFn이나 staleTime 같은 대부분의 실행 옵션은 탈수하지 않습니다. 브라우저에서 훅이나 Client 기본 옵션으로 다시 설정합니다. 서버 함수가 클라이언트에서도 존재한다고 가정할 수 없고, 두 환경의 정책이 반드시 같아야 하는 것도 아닙니다. 전달할 사실과 실행 환경에서 결정할 정책을 분리한 선택입니다.

## dehydrate는 JSON.stringify와 같은 함수가 아닙니다

완료된 JSON 형태의 데이터를 탈수한 결과는 JSON으로 전송할 수 있습니다. 하지만 dehydrate 자체는 문자열을 만들지 않습니다. Error, Date, 특수 객체, pending 프로미스가 포함되는 경우에는 전송 계층이 그 값을 어떻게 표현할지 별도로 정해야 합니다. 타입 주석의 serializable이라는 설명을 모든 자바스크립트 값이 자동 변환된다는 보장으로 읽어서는 안 됩니다.

serializeData와 deserializeData는 데이터 표현을 바꾸는 짝입니다. 서버에서 Date를 문자열로 만들었다면 클라이언트에서 필요에 맞게 되돌릴 수 있습니다. 이 변환은 Query 데이터에 적용되는 경로이며 모든 meta나 Mutation context, 오류 객체를 범용적으로 직렬화해 주는 기능이 아닙니다. 전달할 전체 구조에 어떤 값이 있는지 확인해야 합니다.

특히 프로미스는 JSON.stringify만으로 다른 프로세스에 보낼 수 없습니다. 이 버전은 pending Query의 프로미스를 탈수 결과에 포함할 수 있지만, 그것을 전송하고 다시 연결하는 일은 해당 값을 이해하는 프레임워크나 전송 계층의 책임입니다. 같은 메모리 안에서 dehydrate와 hydrate를 호출하는 테스트가 통과했다고 네트워크 스트리밍 전송까지 검증한 것은 아닙니다.

이 장의 실습은 완료된 JSON 데이터의 왕복과 메모리 안의 pending 프로미스 이어받기를 별개로 확인합니다. 전자는 실제 JSON 변환을 거치고, 후자는 프로미스 객체를 그대로 전달합니다. 두 테스트가 증명하는 범위를 섞지 않으면 하이드레이션 API가 맡는 일과 프레임워크가 맡는 일을 정확히 설명할 수 있습니다.

## 기존 캐시가 더 새로우면 덮어쓰지 않습니다

hydrate는 queryHash로 현재 Query를 먼저 찾습니다. 존재한다면 서버에서 온 state를 무조건 대입하지 않고 갱신 시각을 비교합니다.

```ts
// =======================
// 예제 12.3: 기존 Query와 새 데이터의 비교 (packages/query-core/src/hydration.ts 348~380행)
// =======================
      let query = queryCache.get(queryHash)
      const existingQueryIsPending = query?.state.status === 'pending'
      const existingQueryIsFetching = query?.state.fetchStatus === 'fetching'

      // Do not hydrate if an existing query exists with newer data
      if (query) {
        const hasNewerSyncData =
          syncData && dehydratedAt > query.state.dataUpdatedAt
        if (
          state.dataUpdatedAt > query.state.dataUpdatedAt ||
          hasNewerSyncData
        ) {
          // Omit fetchStatus from dehydrated state so that query stays in its current fetchStatus
          const { fetchStatus: _ignored, ...serializedState } = state
          query.setState({
            ...serializedState,
            data,
            // If the query was pending at the moment of dehydration, but resolved to have data
            // before hydration, we can assume the query should be hydrated as successful.
            //
            // Since you can opt into dehydrating failed queries, and those can have data from
            // previous successful fetches, we make sure we only do this for pending queries.
            ...(state.status === 'pending' &&
              data !== undefined && {
                status: 'success' as const,
                dataUpdatedAt: dehydratedAt,
                // Preserve existing fetchStatus if the existing query is actively fetching.
                ...(!existingQueryIsFetching && {
                  fetchStatus: 'idle' as const,
                }),
              }),
          })
        }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/hydration.ts#L348-L380)

일반적인 완료 데이터에서는 전달된 dataUpdatedAt이 현재 값보다 클 때만 갱신합니다. 같으면 덮어쓰지 않습니다. 사용자가 브라우저에서 이미 더 새 응답을 받았는데 오래전에 만든 서버 스냅샷이 늦게 도착해 화면을 되돌리는 일을 막습니다. 전달된 자료라는 이유만으로 현재 메모리보다 우선하지 않는 것입니다.

이 비교는 서버가 보장한 도메인 버전 번호가 아니라 타임스탬프입니다. 서로 다른 환경의 시각을 사용하는 경우 앱의 시간 기준과 데이터 흐름을 고려해야 합니다. 라이브러리가 분산 시스템의 모든 충돌을 자동 해결하는 것은 아닙니다. 원본은 전달받은 갱신 기록을 비교하는 명확한 규칙을 제공하고, 그 기록을 어떤 의미로 만들지는 호출 환경의 계약에 기대고 있습니다.

또 기존 Query를 새 객체로 바꾸지 않고 setState로 갱신합니다. Observer가 이미 같은 Query를 보고 있을 수 있기 때문입니다. 객체 정체성을 유지해야 데이터 변경이 기존 구독을 통해 전달됩니다. 앞 장들에서 Cache의 build가 같은 해시의 객체를 재사용하고 remove가 인스턴스를 확인했던 이유가 복원 경로에서도 이어집니다.

## 새 데이터가 와도 현재 요청 상태는 남깁니다

기존 Query를 갱신할 때 전달된 state에서 fetchStatus를 빼는 부분을 보겠습니다. 서버가 idle이었다는 이유로 브라우저의 진행 중 요청을 idle로 만들어서는 안 됩니다. 반대로 서버가 fetching이었다는 기록을 브라우저의 실행 사실로 복사할 수도 없습니다.

앞 블록의 구조 분해는 이 요청 상태를 명시적으로 제외합니다. 데이터 기록은 새로 받아도 현재 환경의 실행 상태는 현재 환경이 소유합니다. 이 분리를 하지 않으면 실제 Retryer는 진행 중인데 화면은 요청이 끝났다고 보거나, 실제 실행은 없는데 fetching 표시가 남을 수 있습니다. 데이터의 최신성 비교와 실행 상태의 소유권은 별개입니다.

원본 `hydration.test.tsx`는 기존 Query를 갱신할 때 fetchStatus가 바뀌지 않는 경우를 확인합니다. 실습에서도 제어 가능한 요청을 시작한 Client에 더 새로운 스냅샷을 넣고, data는 바뀌지만 fetchStatus는 fetching으로 남는지 봅니다. 그 뒤 원래 요청을 완료하면 해당 실행의 결과가 다시 상태를 갱신할 수 있습니다. 하이드레이션이 진행 중 실행을 자동 취소하는 작업은 아닙니다.

동기적으로 완료값을 읽을 수 있는 pending 스냅샷의 경우에는 추가 분기가 있습니다. state는 pending이었지만 지금 data를 얻었다면 success로 바꾸고 시각을 보완합니다. 기존 요청이 실제로 fetching인 경우에는 그 실행 상태를 보존합니다. 단순한 state 복사로는 이 시간 차이를 표현하기 어려워 복원 시점의 정보를 함께 보는 것입니다.

## 새 Query는 idle에서 시작합니다

캐시에 없는 Query는 build로 새로 만듭니다. 이 경우에는 이전 환경의 fetchStatus를 버리고 idle로 시작합니다.

```ts
// =======================
// 예제 12.4: 신규 Query를 복원하는 상태와 옵션 (packages/query-core/src/hydration.ts 381~411행)
// =======================
      } else {
        // Restore query
        query = queryCache.build(
          client,
          {
            ...client.getDefaultOptions().hydrate?.queries,
            ...options?.defaultOptions?.queries,
            queryKey,
            queryHash,
            meta,
            _type: queryType,
          },
          // Reset fetch status to idle to avoid
          // query being stuck in fetching state upon hydration
          {
            ...state,
            data,
            fetchStatus: 'idle',
            // Like above, if the query was pending at the moment of dehydration but has data,
            // we can assume it should be hydrated as successful.
            status:
              state.status === 'pending' && data !== undefined
                ? 'success'
                : state.status,
            ...(state.status === 'pending' &&
              data !== undefined && {
                dataUpdatedAt: dehydratedAt,
              }),
          },
        )
      }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/hydration.ts#L381-L411)

Client의 hydrate 기본 옵션과 이번 hydrate 옵션을 합친 뒤 키와 해시, meta와 queryType을 넣습니다. 데이터와 상태는 전달된 기록을 사용하지만 요청 상태는 초기화합니다. 서버의 요청 객체를 복제하지 않았으므로 브라우저에서 실행 중이라고 표시하지 않는 것이 맞습니다. 실제로 이어받을 프로미스가 있다면 뒤의 별도 경로에서 Retryer를 만듭니다.

새 Query를 만들 때 Removable의 GC 정책도 다시 적용됩니다. 서버에서 타이머를 만들지 않았다고 브라우저에서도 영원히 보관하는 것이 기본 계약은 아닙니다. 복원 환경의 옵션과 기본값으로 새 객체의 수명을 설정합니다. 실행 환경에 속하는 자원은 그 환경에서 다시 준비한다는 원칙이 타이머에도 적용됩니다.

복원 직후 useQuery가 재요청할지는 별도의 신선도 판단입니다. 데이터가 있으니 첫 화면은 그것을 사용할 수 있지만 staleTime이 0이면 마운트 시 다시 확인할 수 있습니다. 하이드레이션을 했으니 네트워크 요청이 절대 한 번도 발생하지 않아야 한다는 기대는 정확하지 않습니다. 중복된 빈 로딩을 피하는 것과 최신성 정책에 따른 백그라운드 갱신을 막는 것은 다릅니다.

## pending 프로미스는 기존 실행을 빼앗지 않습니다

pending Query를 포함하도록 필터를 바꾸면 dehydrateQuery는 진행 중 프로미스를 변환한 값을 넣습니다. 성공 데이터에는 serializeData를 적용하고, 거부 오류는 정책에 따라 그대로 두거나 일반화합니다.

```ts
// =======================
// 예제 12.5: pending 프로미스의 데이터와 오류 처리 (packages/query-core/src/hydration.ts 139~165행)
// =======================
function dehydratePromise(
  query: Query,
  serializeData?: TransformerFn,
  shouldRedactErrors?: (error: unknown) => boolean,
): Promise<unknown> | undefined {
  const promise = query.promise?.then(serializeData).catch((error) => {
    if (shouldRedactErrors?.(error) === false) {
      // Reject original error if it should not be redacted
      return Promise.reject(error)
    }
    // If not in production, log original error before rejecting redacted error
    if (process.env.NODE_ENV !== 'production') {
      console.error(
        `A query that was dehydrated as pending ended up rejecting. [${query.queryHash}]: ${error}; The error will be redacted in production builds`,
      )
    }
    return Promise.reject(new Error('redacted'))
  })

  // Avoid unhandled promise rejections
  // We need the promise we dehydrate to reject to get the correct result into
  // the query cache, but we also want to avoid unhandled promise rejections
  // in whatever environment the prefetches are happening in.
  promise?.catch(noop)

  return promise
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/hydration.ts#L139-L165)

shouldRedactErrors가 명시적으로 false를 반환하지 않으면 일반적인 redacted 오류로 바꿉니다. 원래 서버 오류에 내부 정보가 들어 있을 수 있기 때문입니다. 개발 환경에서는 원래 오류를 로그로 남기는 분기가 있습니다. 이 정책은 pending 프로미스의 거부를 다루는 경로이며, 사용자가 임의로 포함한 모든 오류 state를 자동으로 정제한다고 확대해서는 안 됩니다.

변환한 프로미스에는 catch(noop)를 따로 붙여 처리되지 않은 거부를 피하지만 반환하는 프로미스 자체의 거부 의미는 유지합니다. 클라이언트 Query가 그 실패를 정확히 기록해야 하기 때문입니다. 오류를 전송 경계에서 다루면서도 캐시 상태의 실패 의미를 잃지 않게 한 것입니다. 4장에서 Retryer의 프로미스에 붙은 catch를 읽을 때와 같은 구분입니다.

hydrate는 전달된 프로미스를 무조건 새 fetch로 연결하지 않습니다. 동기 완료값이 없고, 기존 Query가 pending이나 fetching이 아니며, 전달된 스냅샷이 현재 데이터보다 새로운 경우에 이어받습니다.

```ts
// =======================
// 예제 12.6: 프로미스를 initialPromise로 이어받는 조건 (packages/query-core/src/hydration.ts 413~433행)
// =======================
      if (
        promise &&
        // If the data was synchronously available, there is no need to set up
        // a retryer and thus no reason to call fetch
        !syncData &&
        !existingQueryIsPending &&
        !existingQueryIsFetching &&
        // Only hydrate if dehydration is newer than any existing data,
        // this is always true for new queries
        dehydratedAt > query.state.dataUpdatedAt
      ) {
        // This doesn't actually fetch - it just creates a retryer
        // which will re-use the passed `initialPromise`
        query
          .fetch(undefined, {
            // RSC transformed promises are not thenable
            initialPromise: Promise.resolve(promise).then(deserializeData),
          })
          // Avoid unhandled promise rejections
          .catch(noop)
      }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/hydration.ts#L413-L433)

이미 브라우저에서 실행 중인 Query가 있으면 서버의 프로미스가 늦게 도착했다고 그 실행을 빼앗지 않습니다. 새 Query에는 initialPromise를 넣어 Retryer를 만들지만, 요청 함수를 다시 호출하는 것이 아니라 전달된 작업을 기다립니다. 따라서 fetch라는 메서드 이름이 등장해도 반드시 새 HTTP 요청이 시작되는 것은 아닙니다. 실행 엔진을 통해 상태 전이를 이어받는 경로입니다.

이 프로미스가 완료되면 Query의 일반 성공·실패 처리와 GC 예약을 통과합니다. 복원 전용 코드가 데이터만 몰래 써 넣고 요청 상태를 따로 정리하는 대신 공통 실행 경로를 재사용합니다. 다만 프로미스의 실제 전송은 앞서 구분한 별도 계층이 맡습니다. 이 장의 테스트는 같은 프로세스 안에서 그 연결과 중복 요청 방지를 확인합니다.

## 이미 완료된 thenable은 바로 읽을 수도 있습니다

`tryResolveSync`는 전달된 thenable의 then 콜백이 동기적으로 값을 제공하는지 확인합니다. 일반적인 네이티브 Promise의 완료 반응은 비동기이지만 프레임워크가 변환한 thenable은 다른 동작을 할 수 있습니다. 원본은 그런 경우 데이터를 바로 꺼내 새 Retryer 없이 복원할 수 있게 합니다.

```ts
// =======================
// 예제 12.7: 동기적으로 얻을 수 있는 완료값 (packages/query-core/src/hydration.ts 26~43행)
// =======================
function tryResolveSync(promise: PromiseLike<unknown>) {
  let data: unknown

  const thenResult = promise.then((result) => {
    data = result
    return result
  }, noop) as Promise<unknown> | undefined

  // .catch can be unavailable on certain kinds of thenable's
  // oxlint-disable-next-line typescript/no-unnecessary-condition
  thenResult?.catch?.(noop)

  if (data !== undefined) {
    return { data }
  }

  return undefined
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/hydration.ts#L26-L43)

여기서는 then의 반환값에 catch가 없는 종류도 고려해 optional chaining을 사용합니다. 모든 thenable이 네이티브 Promise와 똑같은 메서드를 가진다고 가정하지 않습니다. 값이 undefined이면 동기 데이터가 없는 것으로 취급하는 것도 Query의 데이터 부재 계약과 연결됩니다. 단순히 then 콜백이 호출되었다는 사실만으로 정상 데이터를 얻었다고 보지 않습니다.

동기 값이 있으면 state가 pending이었어도 success로 복원하고 dataUpdatedAt을 dehydratedAt으로 보완할 수 있습니다. 그러면 이미 표시할 데이터가 있는데 잠깐 pending/fetching을 거쳐가는 불필요한 상태 전이를 피합니다. 원본의 해당 회귀 테스트들은 신규 Query와 기존 Query를 나누어 이 동작을 확인합니다. 실행의 기록 시점과 읽을 수 있는 현재 시점이 다를 때 필요한 보정입니다.

## HydrationBoundary는 병합할 시점까지 고릅니다

코어 hydrate는 호출하면 즉시 캐시를 병합합니다. 리액트의 HydrationBoundary는 여기서 한 단계 더 나아가 새 Query와 기존 Query를 다른 시점에 처리합니다. 캐시를 전역적으로 관찰하는 기존 화면이 있을 수 있기 때문입니다.

```tsx
// =======================
// 예제 12.8: 신규 항목과 기존 항목을 나눕니다 (packages/react-query/src/HydrationBoundary.tsx 127~148행)
// =======================
        const newQueries: DehydratedState['queries'] = []
        const existingQueries: DehydratedState['queries'] = []
        for (const dehydratedQuery of queries) {
          const existingQuery = queryCache.get(dehydratedQuery.queryHash)

          if (!existingQuery) {
            newQueries.push(dehydratedQuery)
          } else {
            const hydrationIsNewer =
              dehydratedQuery.state.dataUpdatedAt >
                existingQuery.state.dataUpdatedAt ||
              (dehydratedQuery.promise &&
                existingQuery.state.status !== 'pending' &&
                existingQuery.state.fetchStatus !== 'fetching' &&
                dehydratedQuery.dehydratedAt >
                  existingQuery.state.dataUpdatedAt)

            if (hydrationIsNewer) {
              existingQueries.push(dehydratedQuery)
            }
          }
        }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/HydrationBoundary.tsx#L127-L148)

캐시에 없는 Query는 새 자식이 첫 렌더부터 데이터를 읽어야 하므로 렌더 중 복원합니다. 기존 Query의 새 데이터는 큐에 모아 커밋 뒤 effect에서 복원합니다. 전환 중 아직 채택되지 않은 화면의 서버 데이터가 현재 화면의 공유 Query를 먼저 바꾸지 않게 하려는 선택입니다. 렌더가 취소되면 기존 Query에 대한 갱신도 적용하지 않을 수 있어야 합니다.

```tsx
// =======================
// 예제 12.9: 렌더 중 신규 복원과 커밋 뒤 기존 복원 (packages/react-query/src/HydrationBoundary.tsx 150~170행)
// =======================
        if (newQueries.length > 0) {
          // It's actually fine to call this with queries/state that already exists
          // in the cache, or is older. hydrate() is idempotent for queries.
          // oxlint-disable-next-line react-hooks-js/refs
          hydrate(client, { queries: newQueries }, optionsRef.current)
        }
        if (existingQueries.length > 0) {
          return existingQueries
        }
      }
      return undefined
    }, [client, state])

  React.useEffect(() => {
    if (hydrationQueue) {
      hydrate(client, { queries: hydrationQueue }, optionsRef.current)
    }
  }, [client, hydrationQueue])

  return children as React.ReactElement
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/HydrationBoundary.tsx#L150-L170)

이 코드는 useMemo 안에 있지만 원본 주석은 성능 목적일 뿐이며 매 렌더 실행되어도 안전해야 한다고 강조합니다. useMemo를 한 번만 실행되는 부수 효과 장치로 사용한 것이 아닙니다. 새 Query가 이미 생겼거나 더 오래된 자료를 다시 넣어도 코어 hydrate의 시각 비교가 동일 데이터의 덮어쓰기를 막는 성질에 기대고 있습니다.

Boundary는 children을 항상 반환합니다. 복원이 모두 끝날 때까지 자식을 감추는 게이트가 아닙니다. 신규 데이터는 자식 렌더 전에 준비하지만 기존 Query의 새 데이터는 effect 전까지 아직 적용되지 않을 수 있습니다. 그래서 같은 Boundary 안에서도 신규 키를 보는 컴포넌트와 기존 키를 보는 컴포넌트가 첫 렌더에서 다른 시점의 자료를 읽을 수 있습니다. 이것은 전환의 안전성을 위한 의도적인 차이입니다.

Boundary의 대상은 queries입니다. 코어 hydrate가 Mutation 상태도 복원할 수 있다고 해서 React Boundary가 그것까지 같은 경로로 처리하는 것은 아닙니다. options 타입에서도 mutations를 제외합니다. 기능이 어디에서 지원되는지 패키지와 계층을 나누어 읽어야 합니다. 이름이 hydration이라는 이유로 모든 API의 입력 범위가 같지는 않습니다.

## 실습은 새로운 데이터보다 기존 작업의 보존을 확인합니다

`labs/03-tanstack-query/12-hydration/hydration.test.tsx`는 두 Client를 사용해 서버와 클라이언트의 메모리를 분리합니다. 완료된 데이터를 탈수해 JSON 왕복한 뒤 새 Client에서 같은 데이터와 갱신 시각을 읽는지 확인합니다. 기존 Client에 더 새 데이터가 있으면 오래된 스냅샷을 무시하고, 전달된 것이 더 새로우면 같은 Query 인스턴스에서 갱신되어야 합니다.

진행 중 상태 테스트는 수동으로 fetching 문자열만 넣는 것으로 끝내지 않습니다. 실제 fetch를 시작하고 제어 가능한 프로미스를 보관한 상태에서 hydrate를 호출합니다. 그래야 데이터가 바뀌어도 기존 실행이 유지되는지, 나중 응답이 정상 처리되는지 확인할 수 있습니다. 신규 Query의 idle 초기화는 반대로 실행 객체가 없는 복원 상황에서 검증합니다.

React 테스트는 자식 렌더 중에 읽은 값을 기록합니다. 새 Query는 첫 렌더에서 서버 데이터를 보고, 기존 Query는 첫 렌더에서 기존 데이터를 본 뒤 effect가 적용한 새 데이터를 읽어야 합니다. 테스트 도구의 render가 effect까지 처리한 뒤 최종 DOM만 보면 이 시점 차이를 놓칠 수 있으므로 첫 렌더 기록을 함께 확인합니다. 최종 값이 맞는 것과 올바른 시점에 바뀌는 것은 다른 검증입니다.

pending 프로미스 테스트는 클라이언트의 요청 함수가 새로 호출되지 않고 전달된 프로미스의 성공값을 받는지 확인합니다. 무한 쿼리에서는 queryType과 pages/pageParams가 보존되는지도 봅니다. 실제 서버 사이드 HTML 전송이나 프레임워크 스트리밍 프로토콜 전체를 이 테스트가 대신하지는 않습니다. 이 장이 확인하는 것은 코어의 병합과 리액트 Boundary의 실행 시점입니다.

## 정리하면

- 탈수는 실행 객체 전체가 아니라 키·상태·갱신 기록과 필요한 종류 정보를 골라 전달합니다.
- 기본 대상은 성공 Query와 paused Mutation이며 전송 형식은 별도로 정해야 합니다.
- 기존 Query에는 더 새로운 데이터만 병합하고 현재 fetchStatus는 보존합니다.
- 신규 Query는 idle로 복원하고 필요한 경우 initialPromise로 실행 결과를 이어받습니다.
- HydrationBoundary는 신규 Query를 렌더 중에, 기존 Query 갱신을 커밋 뒤에 적용합니다.

제가 이 코드에서 배운 점은 복원이 복사보다 판단에 가깝다는 사실입니다. 어느 기록이 더 새롭고, 어떤 실행은 현재 환경에 속하며, 무엇은 아직 화면에 적용하면 안 되는지를 골라야 합니다. 원본은 그 판단을 코어의 병합 규칙과 리액트의 커밋 경계로 나누어 두었습니다.

이것으로 3부의 소스 읽기를 마칩니다. Query는 공유 사실과 실행을, Observer는 화면의 해석을, 어댑터는 렌더와 구독의 시점을 맡았습니다. 다음 부에서는 다른 문제를 푸는 라이브러리로 이동하지만, 원본의 작은 조건이 어떤 실패를 막고 어떤 책임을 다른 계층에 남기는지 묻는 읽기 방법은 그대로 이어집니다.
