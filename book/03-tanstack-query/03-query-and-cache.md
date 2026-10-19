# 3장. Query의 이름과 상태를 만든다

이 장의 질문은 “같은 서버 상태를 어떻게 같은 객체에 모을 것인가”다. key를 안정적인 해시로 바꾸고, QueryCache가 한 Query를 재사용하게 만든다. 이어서 데이터 상태와 요청 상태를 분리한 상태 머신(state machine)을 작성한다.

## 키는 요청의 정체성이다

목록 요청을 공유하려면 두 호출이 같은 목록을 의미하는지 판단해야 한다. 함수 참조로 판단하면 렌더마다 새로 선언되는 queryFn 때문에 같은 의미의 요청이 달라질 수 있다. URL만으로 판단하면 페이지, 필터, 권한 범위 등 요청의 의미를 바꾸는 입력을 빠뜨릴 수 있다. 따라서 라이브러리 사용자가 결과의 정체성을 key로 선언한다.

배열 key는 이런 입력을 표현하기 편하다. 첫 요소에는 자원의 종류를 놓고 뒤에 식별자나 필터 객체를 놓는다. 목록 전체와 한 항목을 구분할 수 있고, `['posts']`처럼 공통 앞부분으로 여러 항목을 선택할 수도 있다. 이것은 문자열 접두사를 우연히 비교하는 방식이 아니라 구조를 가진 값의 부분 일치다.

key에 값이 빠지면 캐시가 서로 다른 응답을 같은 것으로 취급한다. 반대로 결과에 영향을 주지 않는 임시 값을 계속 추가하면 같은 응답이 여러 Query로 갈라진다. key 설계는 캐시 적중률을 튜닝하는 문제 이전에 데이터의 정체성을 선언하는 문제다. queryFn과 key가 서로 다른 입력을 보고 있지 않은지 먼저 확인해야 한다.

## 객체 속성 순서를 정렬하는 해시

객체 리터럴의 속성 순서가 다르다고 다른 필터라고 보기는 어렵다. `{ page: 1, status: 'done' }`과 `{ status: 'done', page: 1 }`은 같은 의미의 key가 되어야 한다. 반면 배열의 원소 순서는 의미가 있다. `['post', 1]`과 `[1, 'post']`를 같은 것으로 만들면 안 된다.

`labs/03-tanstack-query/mini/utils.ts`

```ts
export function hashKey(key: QueryKey): string {
  return JSON.stringify(key, (_, value: unknown) => {
    if (value !== null && typeof value === 'object' &&
      (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null)) {
      const record = value as Record<string, unknown>
      return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]))
    }
    return value
  })
}
```

JSON.stringify의 replacer는 중첩된 값에도 적용된다. 일반 객체를 만날 때 정렬한 키로 새 객체를 만들고, 배열은 원래 순서를 유지한다. 원래 key 객체를 제자리에서 정렬하거나 수정하지 않는다. 해시를 얻는 작업이 입력 객체의 관찰 가능한 상태를 바꾸면 다른 코드와 예상하지 못한 연결이 생긴다.

이 해시는 암호학적 해시가 아니다. 안정적인 JSON 문자열을 만드는 정체성 함수다. JSON 표현 자체의 제약도 그대로 존재한다. 객체 속성의 undefined는 생략될 수 있고 배열의 undefined는 null과 같은 JSON 표현을 갖는다. 순환 참조는 직렬화할 수 없다. BigInt나 특수 객체를 아무 제한 없이 구분하는 범용 직렬화기로 설명해서는 안 된다.

원본도 일반 객체의 키를 정렬한다. 원본 `packages/query-core/src/utils.ts` — [hashKey](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/utils.ts#L323-L335)

```ts
    isPlainObject(val)
      ? Object.keys(val)
          .sort()
```

원본의 isPlainObject는 prototype와 constructor를 더 자세히 검사한다. 미니 구현은 일반 객체 및 null prototype 객체라는 실습 입력에 한정해 단순한 조건을 썼다. `core.test.ts`는 중첩 객체, 속성 순서, undefined가 포함된 키를 설치된 코어의 hashKey에도 넣어 반환 문자열을 비교한다. 같은 의미라고 주장하는 범위를 테스트가 구체적으로 드러낸다.

## 해시 일치와 부분 일치는 다르다

정확히 같은 Query를 찾는 데는 해시가 적합하다. 여러 목록을 한꺼번에 무효화할 때는 구조적 부분 일치가 필요하다. actual이 실제 Query의 key이고 filter가 찾을 구조라면, filter의 모든 항목이 actual의 같은 위치에 있어야 한다. 방향이 있다. 큰 객체가 작은 조건을 포함하는 것과 작은 객체가 큰 조건을 포함하는 것은 다르다.

`labs/03-tanstack-query/mini/utils.ts`

```ts
export function partialMatchKey(actual: unknown, filter: unknown): boolean {
  if (actual === filter) { return true }
  if (typeof actual !== typeof filter || !actual || !filter) { return false }
  if (typeof actual !== 'object' || typeof filter !== 'object') { return false }
  if (Array.isArray(actual) && Array.isArray(filter)) {
    return filter.length <= actual.length &&
      filter.every((value, index) => partialMatchKey(actual[index], value))
  }
  const a = actual as Record<string, unknown>
  const b = filter as Record<string, unknown>
  return Object.keys(b).every((key) => partialMatchKey(a[key], b[key]))
}
```

배열 길이를 먼저 검사하는 이유도 읽어야 한다. actual이 `[1]`이고 filter가 `[1, undefined]`일 때 두 번째 actual 원소를 읽으면 undefined가 나온다. 길이 검사가 없다면 존재하지 않는 원소와 명시된 두 번째 원소를 같다고 보아 잘못 매칭할 수 있다. 기준 버전의 [원본 partialMatchKey](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/utils.ts#L343-L374)는 배열에 대한 길이 검사와 원소 순회를 별도로 둔다.

matchQuery는 이 판정을 더 큰 필터에 조합한다. queryKey가 있으면 exact 여부에 따라 해시 또는 부분 일치를 사용한다. active/inactive는 Observer의 enabled 상태를 포함한 활동 여부를 본다. stale은 Query가 보고하는 오래됨과 비교하고 fetchStatus는 요청 상태와 비교한다. 마지막으로 predicate를 적용한다. 지정한 필터는 모두 만족해야 한다.

여기서 stale 필터가 단순히 “Date.now가 특정 시각을 넘었는가”를 직접 검사하는 것은 아니다. Query.isStale은 관찰자가 있으면 그 관찰자의 결과를 보고, 관찰자가 없으면 데이터 부재나 무효화 여부를 본다. 시간 기준의 별도 메서드는 isStaleByTime이다. 이 구분은 5장에서 Observer별 staleTime을 도입할 때 중요해진다.

## QueryCache는 데이터 사전보다 객체의 소유자다

Map의 값으로 응답 객체만 저장하지 않고 Query 인스턴스를 넣는다.

`labs/03-tanstack-query/mini/queryCache.ts`

```ts
  build<T>(options: QueryOptions<T>): Query<T> {
    const hash = hashKey(options.queryKey)
    const existing = this.get<T>(hash)
    if (existing) { return existing }
    const query = new Query(options, () => this.remove(query), () => {
      this.listeners.forEach((listener) => listener(query))
    })
    this.queries.set(hash, query)
    return query
  }
```

build는 “항상 생성”이라는 의미가 아니다. 있으면 가져오고 없으면 만드는 get-or-create 경계다. 이 경계가 동기적이므로 두 소비자가 차례로 build를 호출할 때 두 번째는 첫 번째가 넣은 객체를 즉시 찾는다. 요청을 기다려 성공한 뒤에야 Map에 넣는 방식은 동시 요청을 묶을 수 없다.

Query에 전달하는 remove와 notify는 캐시의 책임을 콜백으로 연결한다. Query는 자신의 수명이 끝났다고 판단하면 remove를 호출하고, 상태를 바꾸면 notify를 호출한다. 미니 구현은 Query 안에 QueryClient 전체를 넣지 않아 연결을 줄였다. 원본은 [Query 생성 구성](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L283-L319)에 Client를 보유하고 그 Client의 Cache를 사용한다.

remove에서는 해시만 비교하지 않는다. 현재 Map에 들어 있는 객체가 삭제하려는 객체와 같은지도 확인한다. 오래된 객체가 나중에 정리될 때 같은 key의 새로운 Query를 지우지 않게 하는 정체성 검사다. 원본 [QueryCache.remove](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryCache.ts#L226-L246)도 현재 항목과 대상 객체의 동일성을 확인한다.

## 상태를 두 축으로 나눈다

Query 상태의 핵심 축은 status와 fetchStatus다. status는 결과에 관한 정보다. pending은 아직 보여 줄 성공 결과가 없고 성공·오류로 확정되지 않은 상태, success는 성공한 데이터가 있는 상태, error는 마지막 실행이 오류로 끝난 상태를 표현한다. fetchStatus는 작업에 관한 정보다. idle은 진행 중 요청이 없고, fetching은 실행 중이며, paused는 요청하려 하지만 실행 조건을 기다리는 상태다.

| 상황 | status | fetchStatus | data |
| --- | --- | --- | --- |
| 생성 직후, 아직 실행 전 | pending | idle | undefined |
| 첫 요청 실행 중 | pending | fetching | undefined |
| 오프라인에서 첫 실행 대기 | pending | paused | undefined |
| 정상 완료 | success | idle | 성공 결과 |
| 기존 값을 유지한 재요청 | success | fetching | 이전 성공 결과 |
| 백그라운드 재요청 실패 | error | idle | 이전 성공 결과 |

“error면 data가 없다”는 가정은 표의 마지막 행에서 깨진다. 이전에 성공한 데이터는 여전히 표시할 수 있다. 화면은 오류를 목록 전체 대체로 표현할지, 기존 목록 옆의 갱신 실패로 표현할지 선택할 수 있다. 이 선택을 가능하게 하려면 코어가 오류를 기록하면서 이전 데이터를 버리지 않아야 한다.

`dataUpdatedAt`은 마지막 성공 데이터를 기록한 시각이다. `isInvalidated`는 서버와의 일치 여부를 재확인해야 한다는 별도 표시다. 실패 횟수는 현재 실행의 재시도 정보를 전달한다. 미니 상태는 원본의 모든 카운터를 복제하지 않는다. 원본 [QueryState](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L53-L130)는 성공·오류 갱신 횟수, 오류 시각, fetchMeta 등 더 많은 정보를 가진다.

## reducer로 전이를 한 곳에 모은다

setState 호출을 여기저기 흩어 놓으면 fetch 시작과 성공, 실패가 어떤 필드를 바꾸는지 추적하기 어렵다. 미니 Query는 action을 reducer에 전달하고 새 상태를 만든다. action은 발생한 사건을 표현한다. fetch, success, error, failed, pause, continue, invalidate, setState를 구분한다.

`labs/03-tanstack-query/mini/query.ts`

```ts
    case 'error': return {
      ...state, error: action.error, status: 'error', fetchStatus: 'idle',
      isInvalidated: true, failureCount: state.failureCount + 1,
    }
    case 'failed': return { ...state, failureCount: action.count }
    case 'pause': return { ...state, fetchStatus: 'paused' }
    case 'continue': return { ...state, fetchStatus: 'fetching' }
    case 'invalidate': return { ...state, isInvalidated: true }
    case 'setState': return { ...state, ...action.state }
```

failed와 error가 다른 사건이라는 점이 중요하다. failed는 재시도 중 한 번 실패했다는 기록이다. 아직 다음 시도를 기다리고 있으므로 쿼리 전체가 최종 error라고 확정된 것은 아니다. error는 재시도 정책이 끝났거나 실행을 실패로 마무리할 때 발생한다. 따라서 재시도 UI의 횟수와 최종 오류 화면을 같은 플래그로 처리하지 않는다.

success도 자동 요청 완료와 수동 캐시 갱신을 구분한다. `setQueryData`로 낙관적 데이터를 넣었을 때 이미 진행 중인 네트워크 요청이 갑자기 끝난 것은 아니다. 미니 reducer의 manual 플래그는 수동 성공 쓰기에서는 fetchStatus를 유지한다. 반면 요청 완료의 success는 idle로 바꾸고 실패 횟수를 초기화한다.

원본의 [Query reducer](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L962-L1069)도 manual 성공에서 요청 관련 필드를 무조건 초기화하지 않는다. 수동 업데이트를 취소 시 되돌릴 상태에 반영하는 처리도 있다. 낙관적 값을 넣은 뒤 다른 취소가 발생했을 때 더 오래된 데이터로 되돌아가는 문제를 막기 위한 연결이다.

## 상태를 바꾼 뒤에 알린다

dispatch는 reducer의 반환값을 먼저 this.state에 저장한다. 그 다음 Observer를 알리고 Cache에 갱신을 전달한다. listener가 통지를 받고 즉시 query.state를 읽더라도 새 값을 봐야 하기 때문이다. 알림부터 보내고 상태를 바꾸면 구독자가 한 박자 전의 값을 읽는 모순이 생긴다.

상태 객체도 매번 새로 만든다. React 외부 스토어와 Observer의 결과 비교는 참조 안정성에 의존한다. 같은 상태 객체를 제자리에서 바꾸면 “전과 같은 객체”라고 판단하는 계층이 변경을 놓칠 수 있다. 반대로 아무 의미 없는 갱신에도 새 결과를 만들면 불필요한 렌더가 생긴다. 원본은 reducer에서 상태를 만들고 Observer에서 결과 비교를 수행해 이 두 책임을 나눈다.

캐시는 Query를 공유하지만 Observer는 이후 장에서 별도로 만들어진다. 같은 Query를 보는 화면 둘의 select 함수나 staleTime이 다를 수 있기 때문이다. 이 단계에서 Query가 모든 화면의 렌더 결과까지 저장하게 하면 뒤에서 관찰자별 정책을 분리하기 어려워진다.

## 테스트로 확인하는 불변식

`core.test.ts`는 key의 객체 속성 순서를 바꿔도 같은 Query 인스턴스가 반환되는지 확인한다. 이 테스트는 단순히 저장된 데이터가 같은지 보는 것보다 강한 계약이다. 동일한 상태 머신을 공유해야 다음 장에서 진행 중 작업도 자연스럽게 공유할 수 있기 때문이다.

백그라운드 갱신 테스트에서는 초기 데이터가 있는 Query를 만들고 수동 프로미스를 반환하는 queryFn을 넣는다. fetch 직후 success와 fetching이 함께 있는지 확인한 뒤 프로미스를 완료한다. 실패 테스트에서는 이전 데이터가 있는 상태로 요청을 거부하고 data가 남으면서 status가 error가 되는지 확인한다.

필터 테스트는 `['posts', 1]`만 구독하고 `['posts', 2]`는 캐시에만 둔다. `queryKey: ['posts'], type: 'active'`로 검색하면 첫 Query만 반환되어야 한다. exact를 켜면 `['posts']`라는 정확한 Query가 없으므로 결과가 비어야 한다. 같은 key 입력에 필터 옵션 하나가 어떤 차이를 만드는지 드러난다.

원본 [utils 테스트](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/__tests__/utils.test.tsx#L27-L158)는 사용자 해시 함수와 기본 해시, 일반 객체 판정, 부분 일치를 나누어 확인한다. 실습은 그중 학습 계약에 포함한 부분을 실제 설치 패키지와 비교한다. 특수 객체까지 같은 결과를 낸다고 확대 해석하지 않는다.

## 원본과의 차이

- 사용자 정의 queryKeyHashFn과 태그 기반 타입 추론은 구현하지 않는다. key와 데이터 타입의 관계는 사용자가 지킨다는 계약이다.
- 원본의 구조적 공유와 데이터 갱신 카운터, 오류 시각, fetchMeta는 줄였다. 캐시 데이터는 불변으로 작성해야 한다.
- 미니 QueryCache 알림은 Query 자체만 보낸다. 원본은 added, removed, updated, observerAdded 등 사건 종류를 구분한다.
- 원본은 기본 옵션, 초기 데이터 함수, Observer에서 queryFn을 찾는 경로를 갖는다. 미니 구현은 명시적으로 전달한 queryFn과 초기 값만 사용한다.

## 정리와 연습 문제

해시는 같은 Query를 찾는 식별자이고 부분 일치는 여러 Query를 선택하는 조건이다. QueryCache는 응답보다 오래 사는 상태 머신을 보유한다. status와 fetchStatus를 분리하면 이전 데이터를 유지한 재요청과 오류를 자연스럽게 표현할 수 있다.

1. 숫자 1과 문자열 `'1'`, 배열 순서 변경, 객체 속성 순서 변경을 각각 key로 넣어 비교 테스트를 추가한다. 해시가 같아야 하는 경우와 달라야 하는 경우를 먼저 적는다.
2. 캐시 데이터가 있는 상태에서 manual success를 dispatch한 뒤 fetchStatus가 유지되는지 확인한다. 네트워크 작업의 완료와 로컬 쓰기의 완료를 분리하는 방향이다.
3. matchQuery에 predicate와 stale 조건을 함께 사용한다. OR가 아니라 AND라는 계약을 어기는 구현을 테스트가 잡는지 확인한다.
