# 3장. 같은 요청이라는 판단은 키에서 시작합니다

저는 캐시를 읽기 전에는 같은 요청을 찾는 일이 URL 비교 정도일 것이라고 생각했습니다. 그런데 QueryCache에는 URL을 읽는 코드가 없습니다. HTTP 메서드도 모르고, 요청 함수의 본문도 살펴보지 않습니다. 대신 사용자가 준 `queryKey`를 문자열로 바꾸어 Map에서 객체 하나를 찾습니다. 어떤 호출이 같은 데이터를 뜻하는지에 관한 가장 중요한 결정이 API 바깥, 키를 정하는 코드에 놓여 있는 셈입니다.

상품 목록의 페이지와 정렬 순서가 달라지면 보이는 배열도 달라집니다. 반면 필터 객체를 새로 만들었다는 이유만으로 다른 목록이 되지는 않습니다. 이 둘을 구분하려면 참조 비교보다 강하고, 모든 객체를 임의로 같다고 만드는 방식보다 좁은 규칙이 필요합니다. 이번 장에서는 키를 해시로 만드는 코드부터 캐시가 Query를 보존하고 제거하는 코드까지 이어 읽겠습니다.

## Cache는 데이터를 직접 담기보다 Query를 찾습니다

`QueryClient`는 앱이 사용하는 여러 API의 입구입니다. 실제 Query 객체의 보관은 `QueryCache`가 맡습니다. 이 차이를 놓치면 Client 안에 데이터가 있고 Query가 그것을 복사한다고 생각하기 쉽지만, 원본은 해시 하나에 Query 하나를 연결합니다. 데이터와 오류, 진행 중 실행은 그 Query 안에 있습니다.

```ts
// =======================
// 예제 3.1: Query를 보관하는 Map (packages/query-core/src/queryCache.ts 140~146행)
// =======================
export class QueryCache extends Subscribable<QueryCacheListener> {
  #queries: QueryStore

  constructor(public config: QueryCacheConfig = {}) {
    super()
    this.#queries = new Map<string, Query>()
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryCache.ts#L140-L146)

Map의 키는 배열인 `queryKey`가 아니라 문자열인 `queryHash`입니다. 자바스크립트 Map에 배열을 직접 넣으면 내용이 같은 새 배열도 다른 키가 됩니다. 훅에서 매 렌더마다 `['todos']`와 같은 배열을 만드는 사용 방식과 맞지 않습니다. 그래서 원본은 의미가 같은 키를 같은 문자열로 바꾼 다음 Map을 사용합니다. 자료구조의 빠른 조회와 구조적인 키 비교를 서로 다른 단계에서 해결합니다.

여기서 캐시의 단위를 응답 값이 아니라 Query로 잡은 점이 중요합니다. 아직 데이터가 없는 상태도 보관할 수 있고, 이미 진행 중인 작업을 두 번째 호출이 발견할 수도 있습니다. 완료된 값만 Map에 넣었다면 응답 전에는 공유할 항목이 없어서 동시 요청을 합치기 어렵습니다. 캐시는 과거의 결과만 보관하는 장소가 아니라 현재 실행의 만남 장소이기도 합니다.

같은 키라도 Client마다 기본적으로 다른 QueryCache를 갖습니다. 따라서 서버 요청 두 개에 각각 Client를 만들면 같은 키가 서로의 데이터로 연결되지 않습니다. 반대로 명시적으로 같은 캐시를 공유하면 공유 범위도 달라집니다. 전역 데이터라는 말보다 어떤 Cache 인스턴스를 통해 찾는지를 확인하는 편이 정확합니다. 키의 정체성은 그 저장소 경계 안에서 해석됩니다.

## build는 새로 만들기보다 찾아 쓰기에 가깝습니다

이름만 보면 항상 객체를 만들 것 같지만 `build`는 먼저 기존 Query를 찾습니다. 타입 선언 다음의 실제 흐름은 다음과 같습니다.

```ts
// =======================
// 예제 3.2: 기존 Query를 먼저 찾는 build (packages/query-core/src/queryCache.ts 182~200행)
// =======================
    const queryKey = options.queryKey
    const queryHash =
      options.queryHash ?? hashQueryKeyByOptions(queryKey, options)
    let query = this.get<TQueryFnData, TError, TData, TQueryKey>(queryHash)

    if (!query) {
      query = new Query({
        client,
        queryKey,
        queryHash,
        options: client.defaultQueryOptions(options),
        state,
        defaultOptions: client.getQueryDefaults(queryKey),
      })
      this.add(query)
    }

    return query
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryCache.ts#L182-L200)

옵션에 `queryHash`가 있으면 그것을 쓰고, 없으면 `hashQueryKeyByOptions`로 계산합니다. 그 해시가 캐시에 있으면 그대로 반환합니다. 생성자에 넣는 `state`와 기본 옵션은 새로운 Query를 만드는 경우에만 쓰입니다. 같은 키로 `build`를 다시 호출하면서 다른 초기 상태를 넘겼다고 기존 데이터가 교체되는 것은 아닙니다.

이 선택은 하이드레이션에서도 중요합니다. 복원할 데이터가 도착했다고 캐시 객체를 무조건 새로 만들면 이미 연결된 Observer가 예전 Query를 보고 있을 수 있습니다. 기존 Query의 정체성을 유지하면서 상태를 갱신해야 연결이 이어집니다. 12장에서 복원 코드가 먼저 기존 Query를 찾고, 있으면 시각을 비교해 `setState`를 호출하는 이유가 여기에 있습니다.

반대로 기존 객체를 반환한다는 사실을 옵션도 영원히 고정된다는 뜻으로 읽으면 안 됩니다. Observer는 `setOptions`를 통해 현재 옵션을 Query에 전달하고, 실제 fetch에서도 옵션을 적용하는 경로가 있습니다. `build`의 책임은 같은 대상을 찾는 것이고 옵션 변경의 책임은 다른 메서드에 있습니다. 객체를 재사용하는 정책과 그 객체의 설정을 갱신하는 정책은 분리되어 있습니다.

따라서 같은 키에 서로 의미가 다른 요청 함수를 붙이면 충돌을 라이브러리가 해결해 줄 수 없습니다. 함수 참조가 다르다는 이유로 새 Query를 만들지 않기 때문입니다. 키가 상품 1번을 뜻한다고 약속했는데 한 호출은 상품 2번을 반환한다면, 캐시 입장에서는 같은 이름에 다른 사실을 써 달라는 요청입니다. 결과를 바꾸는 입력은 키의 일부여야 한다는 규칙은 이 조회 구조에서 자연스럽게 나옵니다.

## JSON 문자열을 안정적인 이름으로 만듭니다

기본 해시 함수인 `hashKey`는 암호학적 해시가 아닙니다. 키를 JSON 문자열로 직렬화하면서 일반 객체의 속성 순서를 정렬합니다.

```ts
// =======================
// 예제 3.3: 기본 키 해시 (packages/query-core/src/utils.ts 323~334행)
// =======================
export function hashKey(queryKey: QueryKey | MutationKey): string {
  return JSON.stringify(queryKey, (_, val) =>
    isPlainObject(val)
      ? Object.keys(val)
          .sort()
          .reduce((result, key) => {
            result[key] = val[key]
            return result
          }, {} as any)
      : val,
  )
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/utils.ts#L323-L334)

예를 들어 페이지와 정렬을 담은 객체를 `{ page: 1, sort: 'name' }` 순서로 만들든 `{ sort: 'name', page: 1 }` 순서로 만들든 같은 문자열이 나옵니다. 의미가 같은 필터를 객체 작성 순서 때문에 다른 캐시에 넣지 않도록 한 것입니다. 객체를 한 단계만 정렬하는 것이 아니라 JSON의 replacer가 방문하는 일반 객체마다 이 처리가 적용됩니다.

배열은 다릅니다. 배열 순서는 그대로 남습니다. `['todos', 1]`과 `[1, 'todos']`는 다른 키이며, 페이지 배열의 순서 역시 의미가 있을 수 있습니다. 일반 객체의 속성 순서와 배열의 위치를 같은 것으로 취급하지 않는 선택입니다. 이 차이를 알아 두면 키를 어떤 구조로 표현할지 정할 때도 도움이 됩니다. 위치가 의미를 갖는 입력은 배열에, 이름 붙은 조건은 객체에 둘 수 있습니다.

그렇다면 어떤 자바스크립트 값이든 이 함수에 넣으면 안전할까요? 그렇지 않습니다. 원본은 JSON의 표현 규칙을 그대로 사용합니다. 객체 속성의 `undefined`는 생략되고, 배열 안의 `undefined`는 `null`처럼 표현될 수 있습니다. 함수나 심벌을 고유한 요청 식별자로 사용하려는 기대도 이 문자열 모델과 맞지 않습니다. 순환 참조나 BigInt처럼 JSON 변환이 거부하는 값도 별도 계약 없이 지원되는 것은 아닙니다.

이것은 구현이 모든 경우를 놓쳤다는 뜻보다 입력 영역을 정했다는 뜻으로 읽는 편이 좋습니다. 키는 응답을 구분하는 직렬화 가능한 설명이어야 합니다. 객체 참조 자체가 중요한 도메인 값을 키에 넣고 싶다면 그 객체의 안정적인 식별자를 먼저 추출하는 편이 명확합니다. 해시가 내용을 어떻게 표현하는지 모른 채 임의의 객체를 넣으면 서로 다른 요청이 같은 이름으로 만날 수 있습니다.

`queryKeyHashFn`을 지정하면 기본 해시를 바꿀 수 있습니다. 다만 이때도 같은 의미는 같은 해시, 다른 의미는 다른 해시라는 책임이 사라지지는 않습니다. 특히 여러 Query를 골라내는 부분 일치는 원래 키를 대상으로 실행되므로, 사용자 정의 해시가 문자열만 같게 만든다고 부분 일치까지 같은 관계가 되는 것은 아닙니다. 정확한 조회와 집합을 고르는 조회가 다른 경로라는 점을 이어서 보겠습니다.

## 부분 일치는 문자열 접두사 검색이 아닙니다

목록 여러 개를 무효화하려면 전체 키를 몰라도 관련 Query를 고를 수 있어야 합니다. `['todos']`로 `['todos', { page: 1 }]`과 `['todos', { page: 2 }]`를 함께 고르는 일이 그런 예입니다. 하지만 원본은 해시 문자열에서 `startsWith`를 호출하지 않습니다. 구조를 재귀적으로 비교합니다.

```ts
// =======================
// 예제 3.4: 부분 키의 배열 비교 (packages/query-core/src/utils.ts 343~362행)
// =======================
export function partialMatchKey(a: QueryKey, b: QueryKey): boolean
export function partialMatchKey(a: any, b: any): boolean {
  if (a === b) {
    return true
  }

  if (typeof a !== typeof b) {
    return false
  }

  if (a && b && typeof a === 'object' && typeof b === 'object') {
    if (Array.isArray(a) && Array.isArray(b)) {
      if (b.length > a.length) return false
      for (let i = 0; i < b.length; i++) {
        if (!partialMatchKey(a[i], b[i])) {
          return false
        }
      }
      return true
    }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/utils.ts#L343-L362)

첫 번째 인자 `a`는 저장된 키이고 두 번째 인자 `b`는 찾을 조건입니다. 같은 참조나 같은 원시값이면 바로 참이고, 타입이 다르면 거짓입니다. 배열끼리라면 조건 배열이 더 길 경우 거짓이고, 조건의 각 위치를 저장된 배열의 같은 위치와 비교합니다. 따라서 `[1, 2]`는 `[1, 2, 3]`의 앞부분에 맞지만 `[2]`가 그 배열 어디엔가 있다는 이유로 맞는 것은 아닙니다.

이 비교에는 방향이 있습니다. 저장된 큰 키가 작은 조건을 포함하는지를 보므로 인자를 바꾸면 결과가 달라질 수 있습니다. 흔히 부분 일치를 느슨한 동등성이라고 표현하지만, 동등성처럼 대칭적인 관계는 아닙니다. 캐시 필터를 디버깅할 때는 어떤 쪽이 저장된 키이고 어떤 쪽이 조건인지 먼저 확인해야 합니다.

```ts
// =======================
// 예제 3.5: 부분 키의 객체 비교 (packages/query-core/src/utils.ts 364~374행)
// =======================
    const bKeys = Object.keys(b)
    for (const key of bKeys) {
      if (!partialMatchKey(a[key], b[key])) {
        return false
      }
    }
    return true
  }

  return false
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/utils.ts#L364-L374)

객체에서는 조건 쪽의 키만 순회합니다. 저장된 필터가 `{ page: 1, sort: 'name' }`일 때 조건이 `{ page: 1 }`이면 맞습니다. 조건에 `sort`가 없다는 이유로 저장된 키를 거부하지 않습니다. 중첩 객체도 같은 규칙으로 내려가므로 특정 필터 묶음을 골라낼 수 있습니다. 원본 `utils.test.tsx`의 `partialMatchKey` 테스트는 중첩 객체와 배열에서 포함 방향을 나누어 확인합니다.

빈 조건 객체나 빈 조건 배열은 검사할 항목이 없으므로 대응하는 구조에 넓게 맞을 수 있습니다. 이는 강력한 기능이지만 검색 조건을 자동 생성할 때는 의도치 않게 범위가 넓어지기 쉽습니다. 조건에서 값을 제거했다면 더 엄격해진 것이 아니라 제약 하나가 사라졌을 수 있습니다. 폼의 검색 필터를 정리하는 코드와 캐시 무효화 조건을 만드는 코드를 구분해야 하는 이유입니다.

또 정확한 해시 비교와 부분 일치의 세부 규칙이 모든 값에서 동일하다고 가정하면 안 됩니다. JSON은 어떤 값을 생략하거나 변환하지만 부분 일치는 자바스크립트 값에 직접 접근합니다. 일반적인 JSON 형태의 키를 쓰면 두 방식이 이해하기 쉬운 관계를 갖지만, `undefined`나 특수 객체를 섞으면 그 차이가 드러납니다. 편리한 키 규칙을 선택하는 일 자체가 캐시 설계의 일부입니다.

## matchQuery는 조건을 모두 만족해야 통과시킵니다

실제로 캐시에서 Query를 고르는 함수는 `matchQuery`입니다. 키뿐 아니라 사용 여부, 신선도, 실행 상태, 사용자 predicate를 함께 검사합니다.

```ts
// =======================
// 예제 3.6: 정확한 키와 부분 키의 분기 (packages/query-core/src/utils.ts 205~226행)
// =======================
export function matchQuery(
  filters: QueryFilters,
  query: Query<any, any, any, any>,
): boolean {
  const {
    type = 'all',
    exact,
    fetchStatus,
    predicate,
    queryKey,
    stale,
  } = filters

  if (queryKey) {
    if (exact) {
      if (query.queryHash !== hashQueryKeyByOptions(queryKey, query.options)) {
        return false
      }
    } else if (!partialMatchKey(query.queryKey, queryKey)) {
      return false
    }
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/utils.ts#L205-L226)

`exact`일 때는 Query의 옵션에 맞는 해시 함수로 조건 키를 해시하고 저장된 `queryHash`와 비교합니다. 그렇지 않으면 방금 읽은 부분 일치를 사용합니다. 그래서 사용자 정의 해시를 쓰는 Query의 정확한 검색도 그 해시 계약을 따라갑니다. 두 모드 중 하나가 항상 더 좋은 것이 아니라, 특정 항목 하나를 읽는지 관련 항목 집합을 고르는지에 따라 목적이 다릅니다.

```ts
// =======================
// 예제 3.7: 활동 여부와 상태 필터 (packages/query-core/src/utils.ts 228~251행)
// =======================
  if (type !== 'all') {
    const isActive = query.isActive()
    if (type === 'active' && !isActive) {
      return false
    }
    if (type === 'inactive' && isActive) {
      return false
    }
  }

  if (typeof stale === 'boolean' && query.isStale() !== stale) {
    return false
  }

  if (fetchStatus && fetchStatus !== query.state.fetchStatus) {
    return false
  }

  if (predicate && !predicate(query)) {
    return false
  }

  return true
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/utils.ts#L228-L251)

각 조건은 맞지 않으면 곧바로 거짓을 반환합니다. 즉 조건들은 OR가 아니라 AND입니다. `type: 'active'`와 `stale: true`를 함께 주면 활성 Query 또는 오래된 Query 전체가 아니라, 활성 상태이면서 오래된 Query만 남습니다. 마지막의 predicate도 앞 조건을 통과한 Query에 대해서만 실행됩니다. 모든 조건을 하나의 복잡한 식으로 압축하지 않아 각 거절 이유를 따로 읽을 수 있습니다.

`active`의 뜻도 사용자 화면에 DOM이 존재한다는 의미로 고정되어 있지 않습니다. Query의 `isActive`는 `enabled`가 false가 아닌 Observer가 하나라도 있는지를 봅니다. 비활성 Observer만 붙은 Query는 관찰자가 있어도 활성 Query로 분류되지 않습니다. 반면 GC에서는 관찰자 자체의 존재가 중요합니다. 사용 중이라는 일상적인 말 하나로 두 기준을 설명하면 서로 다른 API가 모순처럼 보일 수 있습니다.

`stale` 필터는 Query의 `isStale()`을 호출합니다. 이 함수는 관찰자가 있으면 각 Observer 결과를 보고, 없으면 데이터 부재나 무효화 여부를 봅니다. 임의로 `staleTime: 0`을 넣어 시간 판정을 하는 것과 같지 않습니다. 화면별 `staleTime`은 Observer가 가진 정책이므로, Cache 필터가 아무 Observer도 없는 Query에 한 화면의 정책을 지어내지 않는 것입니다.

## find와 findAll의 기본값은 다릅니다

QueryCache의 `find`는 `{ exact: true, ...filters }`를 만들어 첫 일치 항목을 반환합니다. `findAll`은 전달된 필터 그대로 여러 항목을 고릅니다. 이름이 비슷하다고 같은 조건으로 하나와 여러 개를 돌려주는 차이만 있는 것은 아닙니다.

```ts
// =======================
// 예제 3.8: find가 더하는 exact 기본값 (packages/query-core/src/queryCache.ts 324~332행)
// =======================
  find<TQueryFnData = unknown, TError = DefaultError, TData = TQueryFnData>(
    filters: WithRequired<QueryFilters, 'queryKey'>,
  ): Query<TQueryFnData, TError, TData> | undefined {
    const defaultedFilters = { exact: true, ...filters }

    return this.getAll().find((query) =>
      matchQuery(defaultedFilters, query),
    ) as Query<TQueryFnData, TError, TData> | undefined
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryCache.ts#L324-L332)

예를 들어 캐시에 `['todos', 1]`만 있는데 `find({ queryKey: ['todos'] })`를 호출하면 기본적으로 찾지 못합니다. 같은 입력을 `findAll`에 주면 부분 일치로 찾을 수 있습니다. 단일 항목을 읽는 API가 기본적으로 이름을 완전히 맞추는 쪽을 택한 것입니다. 실습에서는 이 차이를 직접 단언하여 필터의 기본값을 막연히 기억하지 않도록 합니다.

검색할 때 캐시를 새로 만드는 것도 아닙니다. 존재하지 않는 항목을 `find`로 읽으면 `undefined`입니다. `build`는 없으면 만들고, `find`는 없으면 없다고 답합니다. 이 두 동작을 분리하면 확인만 하려던 코드가 빈 Query와 GC 타이머를 만들어 캐시를 불필요하게 늘리지 않습니다. 조회 함수의 이름을 읽을 때 생성 부수 효과가 있는지도 확인해야 합니다.

## 같은 내용을 받았을 때 참조도 재사용합니다

서버가 매번 새 JSON 객체를 반환해도 내용이 같을 수 있습니다. 매 요청마다 모든 참조를 새것으로 바꾸면 Observer의 셀렉터와 화면은 실제 값이 같아도 일을 반복합니다. Query의 `setData`는 그래서 데이터를 바로 넣기 전에 `replaceData`를 호출합니다.

```ts
// =======================
// 예제 3.9: 데이터 기록 전에 적용하는 구조적 공유 (packages/query-core/src/query.ts 388~403행)
// =======================
  setData(
    newData: TData,
    options?: SetDataOptions & { manual: boolean },
  ): TData {
    const data = replaceData(this.state.data, newData, this.options)

    // Set data and mark it as cached
    this.#dispatch({
      data,
      type: 'success',
      dataUpdatedAt: options?.updatedAt,
      manual: options?.manual,
    })

    return data
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L388-L403)

기본 경로에서는 **구조적 공유(structural sharing)**를 수행합니다. 새 데이터와 이전 데이터를 비교하여 같은 부분은 이전 참조를 재사용합니다. 객체 전체가 같으면 최상위 참조도 이전 것을 돌려줄 수 있습니다. 한 상품만 달라졌다면 나머지 상품 객체의 참조를 살려 두는 식입니다. Query의 갱신 시각은 바뀌더라도 데이터 참조는 그대로일 수 있다는 점이 뒤의 알림 최적화와 연결됩니다.

```ts
// =======================
// 예제 3.10: 구조적 공유가 비교할 자료구조 (packages/query-core/src/utils.ts 389~406행)
// =======================
export function replaceEqualDeep(a: any, b: any, depth = 0): any {
  if (a === b) {
    return a
  }

  if (depth > 500) return b

  const array = isPlainArray(a) && isPlainArray(b)

  if (!array && !(isPlainObject(a) && isPlainObject(b))) return b

  const aItems = array ? a : Object.keys(a)
  const aSize = aItems.length
  const bItems = array ? b : Object.keys(b)
  const bSize = bItems.length
  const copy: any = array ? new Array(bSize) : {}

  let equalItems = 0
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/utils.ts#L389-L406)

원본은 참조가 이미 같으면 바로 반환하고, 너무 깊은 구조에는 새 값을 그대로 반환하는 한계를 둡니다. 비교 대상은 일반 배열과 일반 객체입니다. 모든 자바스크립트 객체의 의미를 판정하는 만능 동등성 함수가 아닙니다. Date나 Map처럼 별도 의미를 가진 값까지 같은 방식으로 재귀 탐색한다고 기대해서는 안 됩니다.

그 아래 반복문은 새 데이터의 각 항목을 보면서 같으면 이전 항목을 가져오고, 객체라면 다시 비교합니다. 마지막에는 항목 수와 같았던 수가 모두 맞는지 확인하여 전체 이전 객체를 돌려줄지 결정합니다. 새로운 결과를 만들되 바뀌지 않은 부분의 정체성은 보존하는 것입니다. 이것은 이전 객체를 제자리에서 수정하는 방식과 다릅니다. 캐시를 직접 변이하면 비교할 이전 값 자체가 이미 바뀌어 이 판단의 전제를 깨뜨립니다.

구조적 공유가 있다고 모든 알림이 사라지는 것은 아닙니다. 같은 데이터라도 성공 기록의 시각이나 요청 상태가 바뀔 수 있고, 해당 속성을 읽는 화면에는 소식이 필요합니다. Query는 데이터 참조를 안정시키는 역할을 하고, Observer는 어떤 결과 속성이 바뀌었는지 판단합니다. 한 계층에서 모든 최적화를 끝내려 하지 않고 서로 다른 비교 비용을 나눈 것입니다.

## 제거할 때는 해시보다 객체를 한 번 더 확인합니다

캐시에 같은 이름의 Query가 새로 생긴 뒤 예전 Query를 제거하려는 호출이 늦게 도착하면 어떻게 될까요? 해시만 보고 삭제하면 새 Query까지 사라질 수 있습니다. `remove`는 현재 Map에 있는 객체와 전달받은 객체가 같은지 확인합니다.

```ts
// =======================
// 예제 3.11: 오래된 객체가 새 항목을 지우지 못하게 합니다 (packages/query-core/src/queryCache.ts 235~243행)
// =======================
  remove(query: Query<any, any, any, any>): void {
    const queryInMap = this.#queries.get(query.queryHash)

    if (queryInMap === query) {
      query.destroy()
      this.#queries.delete(query.queryHash)
      this.notify({ type: 'removed', query })
    }
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryCache.ts#L235-L243)

조건이 맞는 경우에만 `destroy`로 자원을 정리하고 Map에서 지운 뒤 이벤트를 보냅니다. 이름이 같다는 사실과 같은 인스턴스라는 사실을 구분한 것입니다. 이름은 여러 시점에 걸쳐 재사용될 수 있지만, 늦게 실행된 정리 함수가 가진 권한은 자신이 다루던 객체에만 있어야 합니다. 캐시뿐 아니라 비동기 작업의 정리 코드에도 옮겨 쓸 수 있는 원리입니다.

원본 `queryCache.test.tsx`의 `should be a no-op if the query is no longer the cached instance`는 예전 Query를 제거하고 같은 키로 새 Query를 만든 뒤, 예전 객체를 다시 제거합니다. 새 객체가 남아 있고 제거 알림도 오지 않아야 합니다. 단순히 해시가 있는지만 검사하는 구현이었다면 이 테스트는 실패합니다. 정상 경로보다 지연된 정리 경로가 설계의 의도를 잘 드러내는 사례입니다.

이 장의 실습 `labs/03-tanstack-query/03-query-and-cache/core.test.ts`도 설치된 공개 함수로 해시 안정성, 부분 일치 방향, `find`와 `findAll`의 차이, 같은 키의 Query 재사용을 확인합니다. 구조적 공유는 같은 내용의 새 객체를 두 번 쓰고 캐시에서 돌려받은 참조를 비교합니다. 제거 경계는 원본과 같은 순서로 옛 객체와 새 객체를 구분해 검사합니다.

## 정리하면

- QueryCache는 해시별 Query를 보관하므로 데이터가 오기 전의 실행도 공유할 수 있습니다.
- 기본 해시는 일반 객체의 키를 정렬한 JSON 문자열이며 배열 순서는 유지합니다.
- 부분 일치는 저장된 키가 조건을 포함하는지 보는 방향 있는 구조 비교입니다.
- `matchQuery`의 필터는 모두 만족해야 하며 `find`는 기본적으로 정확한 키를 찾습니다.
- 구조적 공유는 같은 데이터 부분의 참조를 보존하고, 제거는 현재 인스턴스인지 확인합니다.

제가 이 코드에서 배운 점은 같은 것이라는 판단에도 여러 종류가 있다는 사실입니다. 요청 이름의 같음은 해시가, 조건의 포함은 부분 일치가, 데이터 부분의 같음은 구조적 공유가, 제거 권한은 객체 참조가 판단합니다. 하나의 비교 함수를 모든 자리에 쓰지 않았기 때문에 각 경계의 의미가 또렷해집니다.

다음 장에서는 같은 Query를 찾은 두 호출이 실제 요청까지 공유하는지 확인합니다. 같은 저장소에 도착했다는 사실만으로 네트워크 호출이 한 번이 되는 것은 아닙니다. 그 결정을 맡은 `Query.fetch`와 Retryer를 함께 읽겠습니다.
