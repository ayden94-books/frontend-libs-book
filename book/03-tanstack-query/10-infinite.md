# 10장. 여러 페이지를 하나의 Query로 다룬다

이 장의 질문은 “무한 목록은 페이지마다 Query를 만드는 것과 무엇이 다른가”다. 기존 Query의 data를 pages와 pageParams로 확장하고, 요청 함수의 동작만 바꾸어 다음 페이지와 전체 재요청을 구현한다. 새 캐시 엔진을 만드는 대신 이전 장의 중복 제거, 오류, 구독, GC를 재사용한다.

## 페이지마다 key를 만드는 설계와 비교한다

일반 페이지 이동에서는 `['posts', page]`처럼 페이지 번호를 key에 넣을 수 있다. 1페이지와 2페이지는 서로 다른 Query다. 사용자가 한 페이지씩 이동하고 각각 독립된 캐시가 필요하다면 자연스럽다. 반면 무한 목록은 이미 읽은 페이지들을 하나의 연속된 결과로 보여 준다. 다음 페이지를 읽어도 첫 페이지가 화면에서 사라지지 않는다.

무한 쿼리(infinite query)는 이 연속된 결과 전체를 하나의 Query data로 보유한다. Query key는 목록의 필터와 정체성을 표현하고, 각 페이지를 읽는 인자는 별도의 pageParam으로 관리한다. 같은 key에 일반 목록 응답과 무한 데이터 구조를 섞으면 소비자가 기대하는 data 모양이 충돌하므로 두 사용 형태를 분리해야 한다.

하나의 Query로 묶인다는 것은 요청 공유 단위도 목록 전체라는 뜻이다. 다음 페이지 요청과 전체 refetch가 동시에 들어왔을 때 독립된 두 Query라고 가정할 수 없다. 어떤 작업을 공유하거나 교체할지 Query의 fetch 정책이 적용된다. 미니는 진행 중 작업을 공유하는 단순 정책을 유지한다.

## pages와 pageParams의 대응

`labs/03-tanstack-query/mini/infiniteQueryBehavior.ts`

```ts
export type InfiniteData<T, P> = { pages: T[]; pageParams: P[] }
```

두 배열의 같은 인덱스는 한 쌍이다. pages[i]는 pageParams[i]로 요청해 받은 결과다. 페이지 데이터를 평탄화해 하나의 items 배열만 저장하면 해당 구간을 어떤 커서로 읽었는지 잃을 수 있다. 역방향 로딩이나 재요청, 페이지 제한을 다루려면 요청 인자도 데이터와 함께 보관하는 편이 명확하다.

pageParam은 반드시 1, 2, 3 같은 정수일 필요가 없다. 서버가 돌려준 불투명한 cursor 문자열일 수 있고, 복합 조건일 수도 있다. 따라서 다음 페이지를 무조건 `lastParam + 1`로 계산하는 코어를 만들지 않는다. 사용자 옵션인 getNextPageParam이 현재 결과와 파라미터에서 다음 값을 결정하게 한다.

실습의 PageOptions는 첫 요청의 initialPageParam, 실제 페이지 요청 queryFn, 다음 인자를 계산할 getNextPageParam을 요구한다. queryFn은 pageParam과 signal을 받는다. 기존 Query의 queryKey와 캐시 수명은 바깥 옵션에 그대로 남는다.

## 다음 커서를 얻는 함수

`labs/03-tanstack-query/mini/infiniteQueryBehavior.ts`

```ts
export function getNextPageParam<T, P>(options: PageOptions<T, P>, data: InfiniteData<T, P>) {
  const last = data.pages.length - 1
  return last < 0 ? undefined :
    options.getNextPageParam(data.pages[last], data.pages, data.pageParams[last], data.pageParams)
}
```

인자는 마지막 페이지, 모든 페이지, 마지막 pageParam, 모든 pageParams다. 원본 [getNextPageParam](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/infiniteQueryBehavior.ts#L148-L161)도 이 네 값을 전달한다. 마지막 페이지만으로 다음 커서를 알 수 있는 API도 있지만 누적 페이지 수나 이전 인자가 필요한 경우를 표현할 수 있게 한다.

종료 신호는 null 또는 undefined다. 숫자 0이나 빈 문자열을 단순한 falsy 검사로 종료 처리하면 유효한 페이지 인자를 잃을 수 있다. 실습의 첫 페이지 인자는 0으로 두어 이 실수를 드러낸다. hasNextPage도 다음 인자가 nullish인지 확인한다.

단, 미니 구현은 최초 initialPageParam도 nullish가 아닌 값이라는 제한을 둔다. 원본은 첫 페이지에 한해서 nullish 인자를 사용하는 경로를 더 세밀하게 다룬다. 종료 신호의 의미와 최초 입력 허용 범위를 같은 조건으로 단순화한 부분은 원본과의 차이로 기억해야 한다.

## behavior가 바꾸는 것은 fetchFn이다

원본 Query는 요청 실행 전에 behavior의 onFetch를 호출할 수 있다. InfiniteQueryBehavior는 이 지점에서 페이지들을 순회하는 fetchFn으로 바꾼다. Query의 상태 머신과 Retryer, Observer 통지를 새로 작성하지 않는다.

원본 [infiniteQueryBehavior의 onFetch](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/infiniteQueryBehavior.ts#L24-L45)는 이전 pages와 pageParams, fetchMore 방향을 읽고 누적 결과와 현재 페이지 위치를 준비한다. 함수의 뒤쪽은 완성한 fetchFn을 context.fetchFn에 넣는다. 이것이 동작 확장 지점이다.

미니 구현은 범용 QueryBehavior 인터페이스까지 만들지 않고 `infiniteQueryBehavior`가 QueryOptions.queryFn에 넣을 함수를 반환하도록 줄였다. 반환 함수는 AbortSignal을 받아 페이지를 요청하고 최종 InfiniteData를 반환한다. Query 입장에서 그것은 여전히 하나의 T를 반환하는 함수다. T가 단순 배열에서 `{ pages, pageParams }`로 달라졌을 뿐이다.

이 선택은 학습용 구현의 중요한 경계다. 원본의 behavior 문맥에는 QueryClient, meta, fetchOptions, signal, 기존 state 등이 있고 persister와도 연결된다. 미니는 페이지 실행에 필요한 options, previous, direction 세 입력으로 좁힌다.

## 다음 페이지는 이전 결과에 한 쌍을 덧붙인다

direction이 next이면 기존 pages와 pageParams를 복사해 결과의 출발점으로 삼는다. 다음 커서를 계산하고 한 페이지를 요청한다. 성공하면 page와 param을 각각 배열에 추가한다. 실패하면 함수가 거부되고 Query가 이전 data를 유지한 채 error 상태를 기록한다.

기존 배열을 복사하는 이유는 실패 전까지 원래 Query.data를 손상시키지 않기 위해서다. 페이지를 요청하는 도중 기존 pages에 직접 push하면 완료되기 전에 캐시가 바뀌는데도 Query의 success action을 거치지 않는다. Observer가 알림을 받지 못하거나 rollback·재시도가 부분 변경된 데이터를 기준으로 시작할 수 있다.

미니에서는 페이지 실행 함수 안의 로컬 결과만 변경하고 최종 성공 시 Query.setData가 전체 결과를 저장한다. 상태 머신의 성공 경계를 보존하는 선택이다. 데이터 구조가 커졌다고 Query의 불변 갱신 규칙을 우회하지 않는다.

## 전체 refetch는 이전 커서를 그대로 반복하지 않는다

이전 데이터가 세 페이지라면 refetch 시 보통 세 페이지를 다시 읽어야 한다. 그러나 예전 pageParams를 그대로 map해 요청하면 첫 페이지의 내용이 바뀐 뒤 뒤쪽 커서가 더 이상 맞지 않을 수 있다. 새 첫 페이지에서 나온 다음 커서를 사용해 두 번째 페이지를 읽고, 새 두 번째 결과에서 다음 커서를 계산해야 한다.

원본 `packages/query-core/src/infiniteQueryBehavior.ts` — [재요청의 순차 페이지 계산](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/infiniteQueryBehavior.ts#L105-L117)

```ts
            const param =
              currentPage === 0
                ? oldPageParams[0] === undefined
                  ? options.initialPageParam
                  : oldPageParams[0]
                : getNextPageParam(options, result)
```

첫 인자는 기존 첫 pageParam 또는 initialPageParam을 사용한다. 그 뒤의 인자는 새로 누적하는 result에서 구한다. 그래서 페이지가 순차적으로 연결된다. 다음 페이지의 시작점을 앞 페이지 응답이 결정하는 cursor API에서는 단순 병렬 map으로 바꾸기 어렵다.

원본은 `pages` 옵션이 있으면 그 수를, 없으면 기존 페이지 수를 목표로 삼는다. do/while 구조이므로 처음 아무 페이지가 없어도 첫 페이지는 요청한다. 중간에 다음 param이 nullish가 되면 예전 페이지 수를 채우기 전에 끝낼 수 있다. 이전에 세 페이지가 있었다고 서버에도 여전히 세 페이지가 있어야 한다는 가정은 하지 않는다.

미니 구현의 refetch는 이전 길이와 1 중 큰 값을 사용한다. 새 result를 빈 배열로 시작하고 매 성공 뒤 다음 인자를 다시 계산한다. 페이지 수를 임의로 더 많이 prefetch하는 pages 옵션은 생략했다.

## Iterator처럼 보이지만 캐시 갱신은 하나다

페이지를 한 장씩 받아도 현재 미니 behavior는 모든 목표 페이지가 끝난 뒤 InfiniteData를 반환한다. 중간 두 번째 페이지에서 오류가 나면 이전 Query.data가 그대로 남는다. 새 첫 페이지만 캐시에 적용하고 뒤의 옛 페이지들과 섞는 방식이 아니다.

원본은 result와 currentPage를 fetchFn 바깥의 onFetch closure에 둔다. 같은 Retryer가 fetchFn을 다시 실행할 때 이미 성공한 진행 위치를 이용할 수 있는 구조다. 미니는 반환 함수 안에서 result를 초기화하므로 retry가 걸리면 해당 전체 페이지 순회를 다시 시작한다. 최종 결과의 원자적 저장은 비슷하지만 실패 후 네트워크 작업량은 다를 수 있다.

이 차이는 “한 Query라서 재시도도 한 번”이라는 문장으로 뭉개면 보이지 않는다. 한 Query의 작업이 여러 page 요청으로 이루어질 수 있고, 그 안에서 재시도 시 어디부터 다시 시작할지는 behavior의 상태 위치가 결정한다. 변수 선언이 어느 함수 안에 있는지를 읽는 것만으로도 실행 의미를 추적할 수 있다.

## InfiniteQueryObserver는 요청 의도를 표현한다

원본 InfiniteQueryObserver는 QueryObserver를 확장하고 options를 infinite 타입으로 표시한다. fetchNextPage는 fetch 메타에 forward 방향을 넣고, fetchPreviousPage는 backward 방향을 넣는다. behavior는 그 메타를 읽어 전체 refetch인지 한쪽 페이지 추가인지 구분한다.

원본 [fetchNextPage와 fetchPreviousPage](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/infiniteQueryObserver.ts#L153-L199)를 보면 페이지를 직접 요청하는 loop가 Observer 안에 없다. Observer는 의도를 전달하고 behavior가 실행한다. 결과 계산에서는 hasNextPage, isFetchingNextPage 등 무한 목록에 필요한 플래그를 더한다.

미니 InfiniteQueryObserver는 상속 대신 기존 QueryObserver를 내부에 보유한다. subscribe를 위임하고 getCurrentResult에 hasNextPage를 추가한다. refetch와 fetchNextPage는 같은 Query에 다른 behavior 함수를 임시 적용한다. 완료 후에는 일반적인 전체 refetch 함수로 옵션을 되돌려 놓는다.

이 되돌리기는 무효화 연결에서 중요하다. 마지막 호출이 fetchNextPage였다고 Query.options에 다음 페이지 추가 동작을 영구히 남기면 이후 invalidateQueries가 “기존 모든 페이지 재검증” 대신 “한 페이지 더 추가”를 실행하게 된다. 테스트에 이 연결을 포함한 이유다. 명시적 refetch 버튼만 정상이라고 전체 무한 쿼리가 완성된 것은 아니다.

## 진행 중 요청과 취소

하나의 Query에 inFlight가 있으므로 다음 페이지 버튼을 두 번 눌러도 미니에서는 같은 진행 중 작업을 기다린다. 전체 refetch 중 fetchNextPage를 눌러도 현재 작업을 공유하고 별도의 추가 페이지를 자동으로 이어 예약하지 않는다. 버튼의 비활성화나 추가 요청 의도 보존은 별도의 화면 정책이다.

원본은 cancelRefetch 옵션으로 진행 중 작업의 교체 여부를 더 세밀하게 제어한다. [InfiniteQueryObserver의 fetch 설명과 구현](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/infiniteQueryObserver.ts#L140-L169)은 cancelRefetch false일 때 현재 작업을 재사용하므로 새 페이지가 실제로 요청되지 않을 수 있음을 보여 준다.

미니 behavior는 각 페이지 요청 전 signal.throwIfAborted를 호출하고 signal을 queryFn에 전달한다. 페이지 사이에서 취소되면 다음 페이지를 시작하지 않아야 한다. 원본은 [consume-aware signal 연결](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/infiniteQueryBehavior.ts#L38-L85)로 실제 신호 사용과 취소 상태를 연결한다. 미니는 명시적 취소만 지원하므로 소비 여부 추적은 없다.

## 페이지 수 제한은 두 배열에 함께 적용한다

원본은 maxPages에 따라 한쪽으로 페이지를 추가할 때 반대쪽 오래된 페이지를 제거할 수 있다. pages만 자르고 pageParams를 남기면 두 배열의 인덱스 대응이 깨진다. 원본 fetchPage는 같은 addTo 함수를 두 배열에 적용한다. 방향이 backward이면 앞에 넣고 뒤를 제한하며, forward이면 뒤에 넣고 앞을 제한한다.

원본 [무한 behavior 테스트](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/__tests__/infiniteQueryBehavior.test.tsx#L54-L190)는 maxPages 2에서 앞뒤 페이지를 추가하고 이후 refetch가 보관된 수만큼 수행되는지 확인한다. 미니는 역방향과 maxPages를 구현하지 않지만, 이 테스트를 읽으면 왜 pageParams가 별도 배열로 존재하는지 더 분명해진다.

무한 목록의 “무한”은 브라우저 메모리에 모든 페이지를 무한히 보관한다는 뜻이 아니다. 사용자 상호작용에 따라 다음 부분을 이어 읽는 모델이다. 보관할 페이지 수와 렌더할 DOM 수는 또 다른 정책이며, 캐시 페이지 제한과 화면 가상화도 구분해야 한다.

## 실습 테스트가 증명하는 네 가지

첫 테스트는 0부터 두 페이지를 읽고 종료 신호 이후 fetchNextPage를 다시 불러도 페이지 수가 늘지 않는지 확인한다. pages와 pageParams의 정확한 쌍, hasNextPage false를 함께 검사한다.

두 번째 테스트는 서버의 커서 증가 규칙을 바꾼다. 처음에는 0 다음이 1이지만 refetch 전에는 다음 커서를 10으로 바꾼다. refetch 요청 기록이 [0, 10]이어야 하며 [0, 1]이면 예전 커서를 재사용한 것이다. 데이터의 숫자만 바꾸는 테스트보다 순차 커서 계산을 직접 검증한다.

세 번째 테스트는 두 번째 페이지 재요청에서 오류를 일으킨다. 이전 InfiniteData 참조가 그대로 남는지 확인한다. 네 번째 테스트는 next-page 호출 후 Client.invalidateQueries를 실행해 [0, 1]을 다시 요청하는지 확인한다. 무한 기능이 기존 Client 명령과 하나의 라이브러리로 연결되었는지를 보호한다.

## 원본과의 차이

- 미니는 forward 추가와 전체 refetch만 제공한다. 역방향, maxPages, pages prefetch 옵션은 없다.
- 미니의 페이지 순회는 retry 때 처음부터 다시 시작한다. 원본의 진행 위치 보존을 재현하지 않는다.
- 미니의 initialPageParam은 nullish가 아닌 값이라는 계약이다.
- isFetchingNextPage, 방향별 오류 플래그, persister, fetch 메타의 완전한 타입은 생략했다.
- getCurrentResult의 데이터 구조는 공유하지만 미니 refetch와 fetchNextPage의 반환값은 InfiniteData다. 원본 Observer의 전체 결과 반환 API와 같지 않다.

## 정리와 연습 문제

무한 쿼리는 새로운 캐시 엔진이 아니라 하나의 Query에 여러 페이지를 만드는 요청 behavior다. pages와 pageParams를 함께 보관하고, refetch에서는 새 응답으로 다음 커서를 계산한다. Observer는 요청 방향을 표현하고 Query는 실행의 공유와 상태를 유지한다.

1. maxPages 2를 추가하라. pages와 pageParams를 같은 방향으로 잘라 두 배열의 길이와 인덱스 대응을 검사한다.
2. 첫 페이지가 끝을 반환하도록 바꾸어 기존 세 페이지가 refetch 후 한 페이지가 되는지 확인한다. 이전 페이지 수는 목표 상한이지 보존 의무가 아니다.
3. retry 시 성공한 앞 페이지를 다시 요청하지 않도록 result와 현재 인덱스의 수명을 바꿔 본다. 전체 refetch 새 실행에서는 반드시 초기화되어야 한다.
