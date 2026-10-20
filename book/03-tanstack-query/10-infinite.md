# 10장. 페이지는 여럿인데 Query는 하나입니다

무한 쿼리를 읽기 전에는 페이지마다 Query를 하나씩 만들 것이라고 예상하기 쉽습니다. 1페이지, 2페이지, 3페이지를 캐시에 넣고 마지막에 합치는 구조를 떠올릴 만합니다. 그런데 원본은 같은 Query의 data 안에 `pages`와 `pageParams`를 나란히 넣습니다. 요청 상태와 재시도, 구독과 GC는 여전히 Query 하나의 것을 사용합니다.

이 선택을 이해하려면 페이지 번호를 바꾸어 이동하는 화면과 이미 읽은 페이지를 계속 쌓는 화면을 구분해야 합니다. 독립적인 페이지 화면은 페이지 번호를 키에 넣어 각각 캐시할 수 있습니다. 무한 목록은 여러 페이지가 하나의 연속된 결과를 구성합니다. 다음 페이지를 요청한다고 앞 페이지들이 다른 결과로 분리되어 사라지지는 않아야 합니다. 이번 장에서는 그 연속성을 실행 행동 하나로 표현하는 코드를 읽겠습니다.

## InfiniteQueryObserver는 새 캐시 엔진을 만들지 않습니다

InfiniteQueryObserver는 QueryObserver를 상속합니다. 기본 결과 계산과 구독, 선택, 타이머를 재사용하고 다음·이전 페이지를 위한 메서드와 결과 플래그를 더합니다. Query도 여전히 QueryCache가 관리하는 같은 클래스입니다. 무한이라는 이름이 다른 상태 관리 체계를 뜻하지는 않습니다.

옵션을 적용할 때는 내부 표식인 `_type`을 infinite로 지정하고 부모 메서드에 넘깁니다. Query는 그 표식을 기억했다가 fetch에서 무한 쿼리 behavior를 선택합니다. 이 표식은 별도의 페이지별 키를 만드는 대신 같은 Query에 어떤 실행 행동을 적용할지 알려 줍니다.

```ts
// =======================
// 예제 10.1: 무한 쿼리임을 표시하는 옵션 적용 (packages/query-core/src/infiniteQueryObserver.ts 108~119행)
// =======================
  override setOptions(
    options: InfiniteQueryObserverOptions<
      TQueryFnData,
      TError,
      TData,
      TQueryKey,
      TPageParam
    >,
  ): void {
    options._type = 'infinite'
    super.setOptions(options)
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/infiniteQueryObserver.ts#L108-L119)

이 표식을 일반 앱 코드가 직접 다루어야 한다는 뜻은 아닙니다. 공개 무한 쿼리 API를 사용하면 해당 Observer와 Client 경로가 필요한 설정을 준비합니다. 원본을 읽는 목적은 내부 필드를 호출 코드에 복사하는 것이 아니라 어떤 계층이 기능을 선택하는지 이해하는 것입니다. 캐시를 찾는 규칙과 요청 행동을 선택하는 규칙이 별도로 있다는 점이 핵심입니다.

따라서 일반 쿼리와 무한 쿼리에 같은 키를 사용하는 것은 피해야 합니다. 일반 데이터와 `{ pages, pageParams }`는 서로 다른 구조인데 Cache는 같은 키를 같은 Query로 찾습니다. 라이브러리가 훅 이름까지 키의 일부로 자동 추가하지 않기 때문에 호출자가 데이터의 정체성을 일관되게 정해야 합니다. 3장의 키 설계 원칙이 데이터 구조에도 적용됩니다.

## behavior는 Query가 실행할 함수를 바꿉니다

Query.fetch는 요청 문맥을 만들고 behavior의 onFetch를 호출합니다. 무한 쿼리 behavior는 그 문맥의 fetchFn을 페이지 처리를 하는 함수로 교체합니다. Retryer는 여전히 그 fetchFn 하나를 실행하고 결과를 기다립니다. 페이지를 가져오는 자세한 과정은 behavior 안에 있지만 실행 전체의 성공·실패는 Query가 관리합니다.

```ts
// =======================
// 예제 10.2: 페이지 실행의 지역 상태 (packages/query-core/src/infiniteQueryBehavior.ts 24~36행)
// =======================
export function infiniteQueryBehavior<TQueryFnData, TError, TData, TPageParam>(
  pages?: number,
): QueryBehavior<TQueryFnData, TError, InfiniteData<TData, TPageParam>> {
  return {
    onFetch: (context, query) => {
      const options = context.options as InfiniteQueryPageParamsOptions<TData>
      const direction = context.fetchOptions?.meta?.fetchMore?.direction
      const oldPages = context.state.data?.pages || []
      const oldPageParams = context.state.data?.pageParams || []
      let result: InfiniteData<unknown> = { pages: [], pageParams: [] }
      let currentPage = 0

      const fetchFn = async () => {
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/infiniteQueryBehavior.ts#L24-L36)

현재 방향은 fetchOptions의 meta에서 읽고, 기존 페이지와 매개변수는 Query state에서 가져옵니다. 새 결과를 위한 빈 두 배열과 `currentPage`도 준비합니다. 이 변수들이 fetchFn 바깥, onFetch 안에 있다는 배치가 나중에 재시도에서 중요해집니다. 한 번의 Query fetch를 위해 만들어진 behavior 문맥은 Retryer가 함수를 다시 불러도 남아 있을 수 있습니다.

Query의 상태에 저장되는 것은 최종 InfiniteData입니다. behavior 안의 임시 result는 여러 페이지를 순서대로 가져오는 동안 쌓는 중간 결과입니다. 페이지 하나가 성공할 때마다 곧바로 공유 Query data에 부분 결과를 기록하는 코드는 이 경로에 없습니다. 전체 fetchFn이 완료되어야 Query가 setData를 호출합니다. 따라서 중간 페이지의 실패를 처리할 때 기존 화면 데이터를 보존할 수 있습니다.

이 구조는 기능을 확장하는 한 방법을 보여 줍니다. Query가 페이지 수를 알아야 한다면 중복 제거와 취소, 재시도 코드 안에 페이지 조건이 계속 섞였을 것입니다. 원본은 실행 함수의 행동만 바꾸고 공통 실행 엔진은 유지합니다. 새 기능이 기존 수명 계약을 그대로 따를 수 있도록 확장 지점을 잡은 것입니다.

## pages와 pageParams는 같은 길로 움직입니다

한 페이지를 가져오는 fetchPage는 페이지 데이터와 그 페이지를 얻는 데 사용한 매개변수를 함께 결과에 넣습니다. 두 배열의 같은 인덱스가 같은 요청을 설명해야 합니다.

```ts
// =======================
// 예제 10.3: 페이지 요청 문맥과 두 배열의 갱신 (packages/query-core/src/infiniteQueryBehavior.ts 62~88행)
// =======================
          const createQueryFnContext = () => {
            const queryFnContext: OmitKeyof<
              QueryFunctionContext<QueryKey, unknown>,
              'signal'
            > = {
              client: context.client,
              queryKey: context.queryKey,
              pageParam: param,
              direction: previous ? 'backward' : 'forward',
              meta: context.options.meta,
            }
            addSignalProperty(queryFnContext)
            return queryFnContext as QueryFunctionContext<QueryKey, unknown>
          }

          const queryFnContext = createQueryFnContext()

          const page = await queryFn(queryFnContext)

          const { maxPages } = context.options
          const addTo = previous ? addToStart : addToEnd

          return {
            pages: addTo(data.pages, page, maxPages),
            pageParams: addTo(data.pageParams, param, maxPages),
          }
        }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/infiniteQueryBehavior.ts#L62-L88)

요청 함수에는 queryKey 외에 pageParam과 direction이 전달됩니다. pageParam을 Query key에 매번 추가하는 방식과는 다릅니다. 키는 무한 목록 전체를 식별하고, pageParam은 그 목록 안에서 어느 페이지를 가져올지 설명합니다. 이 두 입력을 섞으면 다음 페이지를 추가하려다가 다른 Query로 이동하는 설계가 될 수 있습니다.

페이지가 성공하면 방향에 따라 `addToStart` 또는 `addToEnd`를 선택합니다. 같은 함수를 pages와 pageParams 양쪽에 적용하므로 데이터와 매개변수의 짝이 유지됩니다. 앞으로 가져온 페이지는 뒤에, 뒤로 가져온 페이지는 앞에 놓습니다. 직접 캐시를 수정할 때도 이 구조를 유지해야 다음 재요청이 어느 매개변수로 시작할지 알 수 있습니다.

`maxPages`도 양쪽에 같이 적용됩니다. 앞으로 추가해서 제한을 넘으면 앞쪽의 오래된 페이지와 매개변수를 함께 버리고, 뒤로 추가하면 반대쪽을 버립니다. 화면 데이터만 줄이고 pageParams는 그대로 남기면 인덱스의 의미가 어긋납니다. 원본이 두 배열을 같은 코드로 처리하는 이유는 메모리 제한뿐 아니라 재실행 정보를 보존하기 위해서입니다.

maxPages는 서버가 반환할 한 페이지의 항목 수를 제한하는 옵션이 아닙니다. 보관할 페이지 개수를 제한합니다. 한 페이지에 매우 큰 배열이 들어오면 그 페이지 크기까지 자동으로 줄여 주지는 않습니다. 또 무한 목록이라는 이름과 달리 메모리에 모든 과거 페이지를 영원히 쌓을 필요가 없다는 선택을 제공합니다. 사용자 경험과 보관 비용을 앱에서 맞출 수 있습니다.

## 첫 페이지의 null과 다음 페이지의 null은 다릅니다

fetchPage 앞부분에는 nullish 매개변수 검사도 있습니다. 하지만 조건에 기존 페이지가 있는지 함께 들어갑니다.

```ts
// =======================
// 예제 10.4: 취소와 페이지 종료 조건 (packages/query-core/src/infiniteQueryBehavior.ts 48~60행)
// =======================
        // Create function to fetch a page
        const fetchPage = async (
          data: InfiniteData<unknown>,
          param: unknown,
          previous?: boolean,
        ): Promise<InfiniteData<unknown>> => {
          if (cancelled) {
            return Promise.reject(context.signal.reason)
          }

          if (param == null && data.pages.length) {
            return Promise.resolve(data)
          }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/infiniteQueryBehavior.ts#L48-L60)

다음 매개변수가 null 또는 undefined이고 이미 페이지가 있다면 더 가져오지 않고 현재 데이터를 반환합니다. 반면 첫 페이지가 아직 없다면 initialPageParam이 null이어도 요청을 시작할 수 있습니다. 첫 페이지를 나타내는 값으로 null을 사용하는 API도 있기 때문입니다. null이라는 값 하나에 모든 문맥에서 요청 금지라는 뜻을 부여하지 않습니다.

0도 유효한 매개변수입니다. `if (!param)`이라고 검사했다면 0번 페이지나 빈 문자열 커서를 잘못 종료로 취급했을 것입니다. 원본은 null과 undefined만 종료 의미로 사용합니다. 키 해시와 초기 데이터에서 보았듯, 값의 존재 여부를 참·거짓과 구분하는 작은 조건이 실제 API의 표현 가능성을 지킵니다.

원본 `infiniteQueryBehavior.test.tsx`에는 null initialPageParam으로도 가져오는 경우와 첫 매개변수가 null인 상태를 재요청에서도 보존하는 경우가 따로 있습니다. 단지 다음 페이지가 없을 때 멈추는 테스트만으로는 첫 페이지의 예외를 보호할 수 없습니다. 경계 값이 한 상황에서는 종료 신호이고 다른 상황에서는 유효한 입력일 수 있음을 드러내는 테스트입니다.

## 다음 페이지는 마지막 응답에서 계산합니다

페이지를 추가하는 분기는 방향과 기존 페이지가 있는지를 확인합니다. 기존 데이터가 있으면 해당 방향의 매개변수 함수를 호출한 뒤 한 페이지를 가져옵니다.

```ts
// =======================
// 예제 10.5: 다음·이전 페이지를 추가하는 분기 (packages/query-core/src/infiniteQueryBehavior.ts 90~100행)
// =======================
        // fetch next / previous page?
        if (direction && oldPages.length) {
          const previous = direction === 'backward'
          const pageParamFn = previous ? getPreviousPageParam : getNextPageParam
          const oldData = {
            pages: oldPages,
            pageParams: oldPageParams,
          }
          const param = pageParamFn(options, oldData)

          result = await fetchPage(oldData, param, previous)
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/infiniteQueryBehavior.ts#L90-L100)

앞으로 진행할 때는 getNextPageParam, 뒤로 진행할 때는 getPreviousPageParam을 사용합니다. 라이브러리가 숫자를 하나 더하는 방식으로 페이지 번호를 계산하지 않습니다. 서버가 불투명한 커서를 반환할 수도 있고, 페이지 번호보다 마지막 항목의 식별자를 기준으로 이동할 수도 있기 때문입니다. 매개변수의 의미는 API를 아는 호출자가 정합니다.

```ts
// =======================
// 예제 10.6: 다음 매개변수 함수에 전달하는 네 값 (packages/query-core/src/infiniteQueryBehavior.ts 148~161행)
// =======================
function getNextPageParam(
  options: InfiniteQueryPageParamsOptions<any>,
  { pages, pageParams }: InfiniteData<unknown>,
): unknown | undefined {
  const lastIndex = pages.length - 1
  return pages.length > 0
    ? options.getNextPageParam(
        pages[lastIndex],
        pages,
        pageParams[lastIndex],
        pageParams,
      )
    : undefined
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/infiniteQueryBehavior.ts#L148-L161)

마지막 페이지뿐 아니라 전체 페이지, 마지막 매개변수, 전체 매개변수가 전달됩니다. 응답에 다음 커서가 없더라도 이전 입력을 바탕으로 다음 요청을 계산할 수 있습니다. 다만 이 함수는 데이터 변환이나 캐시 쓰기를 하는 곳이 아니라 다음 입력을 결정하는 곳입니다. 결과를 읽는 과정에서도 호출될 수 있으므로 호출 횟수 하나에 의존하는 부수 효과를 넣지 않는 편이 이 계약과 맞습니다.

`hasNextPage`도 같은 계산 결과가 nullish인지 확인합니다. 별도의 마지막 페이지 boolean을 캐시에 중복 저장하지 않습니다. 실제 다음 입력을 만들 수 있는지로 다음 페이지의 존재를 판단합니다. 두 사실을 따로 관리했다면 flag는 true인데 다음 입력은 없는 불일치가 생길 수 있습니다. 원본은 같은 정책 함수를 재사용하여 그 관계를 유지합니다.

```ts
// =======================
// 예제 10.7: 다음 페이지의 존재 판정 (packages/query-core/src/infiniteQueryBehavior.ts 186~192행)
// =======================
export function hasNextPage(
  options: InfiniteQueryPageParamsOptions<any, any>,
  data?: InfiniteData<unknown>,
): boolean {
  if (!data) return false
  return getNextPageParam(options, data) != null
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/infiniteQueryBehavior.ts#L186-L192)

따라서 getNextPageParam이 0을 반환하면 다음 페이지가 있는 것으로 판단합니다. 반환값이 false여도 nullish는 아니므로 라이브러리의 종료 신호가 아닙니다. 타입과 API 설계에 맞는 값을 반환해야 합니다. 다음 페이지가 없음을 표현하려면 null 또는 undefined라는 계약을 따라야 합니다.

## 재요청은 기존 커서 목록을 그대로 돌지 않습니다

방향이 없는 일반 refetch는 여러 페이지를 처음부터 다시 가져옵니다. 이 루프를 읽으면 기존 pageParams를 모두 map으로 실행하는 구현과 다른 점이 보입니다.

```ts
// =======================
// 예제 10.8: 앞에서부터 새 커서를 계산하는 재요청 (packages/query-core/src/infiniteQueryBehavior.ts 101~120행)
// =======================
        } else {
          const remainingPages = pages ?? oldPages.length

          // Fetch all pages
          do {
            const param =
              currentPage === 0
                ? oldPageParams[0] === undefined
                  ? options.initialPageParam
                  : oldPageParams[0]
                : getNextPageParam(options, result)
            if (currentPage > 0 && param == null) {
              break
            }
            result = await fetchPage(result, param)
            currentPage++
          } while (currentPage < remainingPages)
        }

        return result
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/infiniteQueryBehavior.ts#L101-L120)

첫 매개변수는 기존 첫 pageParam이 undefined인지 확인해 재사용하거나 initialPageParam으로 대체합니다. `??`로 쓰지 않았기 때문에 기존 null은 보존됩니다. 그다음 페이지부터는 이번에 새로 받은 result를 바탕으로 getNextPageParam을 계산합니다. 이전 서버 응답에서 나온 커서가 지금도 유효하다고 가정하지 않는 것입니다.

서버 목록의 앞부분에서 항목이 추가되거나 삭제되면 다음 커서도 달라질 수 있습니다. 예전 커서를 모두 병렬로 다시 요청하면 새 첫 페이지와 옛 두 번째 페이지의 경계가 맞지 않아 중복이나 누락이 생길 수 있습니다. 원본은 새 앞 페이지의 결과로 뒤 페이지의 입력을 결정하므로 의존하는 페이지들을 순차적으로 가져옵니다. 단순히 병렬화하지 않은 이유가 데이터 관계에 있습니다.

기본 재요청 페이지 수는 기존 페이지 수입니다. 별도의 pages 값이 주어지면 그것을 사용합니다. 하지만 새 결과가 더 이상 다음 매개변수를 제공하지 않으면 중간에 멈출 수 있습니다. 예전에는 세 페이지가 있었어도 지금은 두 페이지로 끝날 수 있기 때문입니다. 기존 길이는 가져올 목표 범위이지 서버가 반드시 같은 길이로 응답한다는 계약은 아닙니다.

루프가 do-while이라는 점도 눈여겨볼 만합니다. 처음에 기존 페이지가 하나도 없더라도 첫 요청을 한 번 수행합니다. while 조건만 앞에 두고 remainingPages가 0이면 실행하지 않는 방식이었다면 초기 무한 쿼리는 아무 페이지도 만들지 못합니다. 처음 시작과 이미 있는 목록의 재요청을 같은 루프에서 다루기 위한 선택입니다.

maxPages로 앞쪽을 잘라낸 목록을 재요청하면 현재 보관된 첫 pageParam에서 시작합니다. 항상 가장 처음의 initialPageParam으로 돌아가는 것이 아닙니다. 캐시에 남은 페이지 창을 기준으로 다시 확인하는 것입니다. 화면이 어느 범위를 보관하고 있는지와 재요청의 시작점을 함께 생각해야 메모리 제한을 사용했을 때의 동작을 예측할 수 있습니다.

## 실패한 페이지에서 이어 갈 기억을 남깁니다

이제 처음의 변수 배치로 돌아갑니다. result와 currentPage는 fetchFn 바깥에 있습니다. Retryer가 같은 fetchFn을 다시 호출하면 앞에서 성공한 페이지와 현재 위치를 이어서 사용할 수 있습니다. 재시도 때마다 모든 지역 상태를 함수 안에서 새로 만들었다면 첫 페이지부터 다시 시작했을 것입니다.

예를 들어 전체 재요청에서 첫 페이지는 성공하고 두 번째 페이지가 실패했다고 해 봅시다. currentPage는 성공한 첫 페이지 뒤에서 증가한 값이고 result에는 새 첫 페이지가 있습니다. 재시도하면 두 번째 입력을 그 result에서 다시 계산합니다. 첫 페이지를 매번 다시 가져오지 않아 이미 성공한 작업을 반복하는 비용과 실패 지점에 도달하기 전의 추가 실패 위험을 줄입니다.

그렇다고 이 중간 result가 곧바로 공유 캐시에 노출되는 것은 아닙니다. 최종 fetchFn이 성공할 때 Query가 결과를 기록합니다. 재시도가 계속되는 동안 화면에는 이전의 완성된 페이지 묶음이 남아 있을 수 있습니다. 실행 내부의 진행 기억과 사용자에게 공개하는 데이터의 완료 경계를 나눈 것입니다. 이 차이를 모르면 부분 성공이 왜 화면에 바로 보이지 않는지 오해할 수 있습니다.

원본에는 재시도 중 페이지 실패 때문에 처음부터 반복되는 문제를 다루는 테스트가 있습니다. 이 장의 실습에서는 더 작은 입력으로, 두 번째 페이지만 한 번 실패하게 하고 요청 함수가 받은 pageParam 순서를 확인합니다. `[0, 1, 1, 2]`처럼 실패 지점을 다시 시도하는지 보면 데이터만 맞는 테스트보다 재시도 위치를 정확히 검증할 수 있습니다.

다만 새로운 Query.fetch 호출은 새로운 onFetch 문맥을 만듭니다. 이전 실행의 중간 result를 모든 미래 재요청에 영원히 재사용하는 것은 아닙니다. 같은 Retryer 실행 안에서 재시도할 기억과 별도 실행의 시작 상태를 구분해야 합니다. 4장에서 실행 하나의 정체성을 강조한 이유가 페이지 기능에서도 그대로 적용됩니다.

## 페이지 버튼은 실행의 방향을 전달합니다

Observer의 `fetchNextPage`는 페이지 데이터를 직접 이어 붙이지 않습니다. 부모의 fetch에 방향 메타데이터를 넣어 전달합니다.

```ts
// =======================
// 예제 10.9: 다음 페이지 요청의 메타데이터 (packages/query-core/src/infiniteQueryObserver.ts 165~174행)
// =======================
  fetchNextPage(
    options?: FetchNextPageOptions,
  ): Promise<InfiniteQueryObserverResult<TData, TError>> {
    return this.fetch({
      ...options,
      meta: {
        fetchMore: { direction: 'forward' },
      },
    })
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/infiniteQueryObserver.ts#L165-L174)

이 경로는 Query의 기존 중복 제거와 cancelRefetch 정책을 통과합니다. 기본적으로 데이터가 있는 재요청을 새 요청으로 바꿀 수 있고, cancelRefetch를 false로 주면 현재 작업을 재사용합니다. 따라서 다음 페이지 버튼을 연속으로 눌렀다고 독립적인 페이지 요청 큐가 자동으로 쌓이는 것은 아닙니다. 하나의 Query 실행 슬롯을 공유한다는 모델을 기억해야 합니다.

이미 다른 fetch가 진행 중일 때 cancelRefetch false로 fetchNextPage를 호출하면 그 작업의 결과를 기다리고 새 페이지가 추가되지 않을 수 있습니다. 함수 이름만 보고 매 호출마다 반드시 한 페이지를 추가한다고 보장할 수 없습니다. 실행 중복 제거가 무한 쿼리에도 적용되기 때문에 생기는 의도적인 경계입니다. 화면에서는 isFetchingNextPage 같은 상태를 참고해 사용자의 반복 입력을 설계할 수 있습니다.

이전 페이지도 같은 방식으로 backward 방향을 전달합니다. 방향은 Query state의 fetchMeta에 기록되므로 Observer가 현재 실행의 목적을 결과 플래그로 바꿀 수 있습니다. 데이터 구조에 loading 필드를 페이지마다 넣는 대신 실행 메타데이터로 표현하는 것입니다. 페이지 데이터와 요청 상태를 분리했던 첫 장의 모델이 확장됩니다.

## 다음 페이지 오류와 전체 재요청 오류를 나눕니다

InfiniteQueryObserver는 부모 결과를 만든 뒤 fetchMeta의 방향을 읽습니다. 현재 fetch가 다음 페이지인지, 이전 페이지인지에 따라 별도의 플래그를 계산합니다.

```ts
// =======================
// 예제 10.10: 방향에 따라 확장하는 결과 (packages/query-core/src/infiniteQueryObserver.ts 222~252행)
// =======================
    const { state } = query
    const parentResult = super.createResult(query, options)

    const { isFetching, isRefetching, isError, isRefetchError } = parentResult
    const fetchDirection = state.fetchMeta?.fetchMore?.direction

    const isFetchNextPageError = isError && fetchDirection === 'forward'
    const isFetchingNextPage = isFetching && fetchDirection === 'forward'

    const isFetchPreviousPageError = isError && fetchDirection === 'backward'
    const isFetchingPreviousPage = isFetching && fetchDirection === 'backward'

    const result: InfiniteQueryObserverBaseResult<TData, TError> = {
      ...parentResult,
      fetchNextPage: this.fetchNextPage,
      fetchPreviousPage: this.fetchPreviousPage,
      hasNextPage: hasNextPage(options, state.data),
      hasPreviousPage: hasPreviousPage(options, state.data),
      isFetchNextPageError,
      isFetchingNextPage,
      isFetchPreviousPageError,
      isFetchingPreviousPage,
      isRefetchError:
        isRefetchError && !isFetchNextPageError && !isFetchPreviousPageError,
      isRefetching:
        isRefetching && !isFetchingNextPage && !isFetchingPreviousPage,
    }

    return result as InfiniteQueryObserverResult<TData, TError>
  }
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/infiniteQueryObserver.ts#L222-L252)

다음 페이지를 가져오는 중이면 isFetchingNextPage가 참이고, 그 실패이면 isFetchNextPageError가 참입니다. 일반 isRefetching과 isRefetchError에서는 페이지 추가에 해당하는 경우를 제외합니다. 화면이 목록 전체 갱신 표시와 더 보기 버튼의 진행 표시를 다르게 만들 수 있도록 의미를 나누는 것입니다.

페이지 추가가 실패해도 Query의 오류 reducer는 기존 data를 지우지 않습니다. 그래서 이미 받은 페이지는 남고 다음 페이지 오류를 별도로 표현할 수 있습니다. 처음 데이터를 하나도 못 받은 실패와 같은 빈 오류 화면으로 취급할 필요가 없습니다. 반대로 UI가 모든 error 상태에서 무조건 목록을 숨기면 라이브러리가 보존한 데이터를 활용하지 못합니다.

여기서 hasNextPage 계산은 부모가 select한 결과가 아니라 Query의 원본 페이지 데이터를 사용합니다. 화면이 select로 페이지 배열을 평탄화하거나 다른 형태로 보여 주더라도 다음 요청을 위한 cursor 계산은 원래 구조를 기준으로 유지되어야 합니다. 파생 표시 데이터와 실행에 필요한 원본 문맥을 분리한 앞 장의 원칙이 다시 보입니다.

## 취소는 한 페이지 너머의 반복도 멈춥니다

무한 쿼리는 페이지 사이에서 다음 요청을 시작할 수 있으므로 현재 전송만 abort하는 것으로 충분하지 않을 수 있습니다. behavior는 signal을 소비했을 때 cancelled를 표시하고, 다음 fetchPage 시작에서 이를 확인합니다. 취소 뒤 새로운 페이지 요청을 더 시작하지 않게 하기 위한 실행 단위의 판단입니다.

`addConsumeAwareSignal`은 signal을 실제로 읽을 때 abort 리스너를 등록하는 도우미입니다. 이미 abort된 신호라면 즉시 취소 상태를 반영하고, 그렇지 않으면 한 번의 abort 이벤트를 듣습니다. 요청 함수가 신호를 전혀 사용하지 않는 경우와 사용하는 경우를 구분하는 Query의 소비 추적 계약을 페이지 함수까지 이어 줍니다.

이때 거부 값은 `context.signal.reason`입니다. 취소 이유를 새 임의 오류로 바꾸기보다 실제 신호가 가진 이유를 이어 줍니다. 원본 테스트는 페이지 재요청 사이에 취소가 생기는 경우도 다룹니다. 현재 요청의 성공만 기다리는 테스트로는 이후 페이지가 잘못 시작되는 문제를 잡기 어렵기 때문에, 반복 경계의 취소도 따로 확인합니다.

## 실습은 페이지 데이터와 요청 경로를 함께 봅니다

`labs/03-tanstack-query/10-infinite/infinite.test.ts`는 실제 InfiniteQueryObserver를 사용합니다. 첫 페이지와 다음 페이지를 읽고, maxPages를 넘기면 pages와 pageParams가 같은 쪽에서 함께 줄어드는지 확인합니다. 다음 매개변수가 null이면 요청 함수 호출 횟수가 늘지 않아야 하고, 첫 매개변수가 null인 경우에는 첫 요청이 실행되어야 합니다.

재요청 테스트는 앞 페이지가 돌려주는 다음 커서를 바꾸어 새 커서를 따라가는지 확인합니다. 기존 pageParams 전체를 그대로 재사용하는 구현이었다면 이 테스트에서 다른 요청 순서가 나옵니다. 재시도 테스트에서는 가짜 타이머로 지정한 backoff 경계를 진행하고 실패한 페이지에서 이어 가는지 봅니다. 실제 대기 없이도 페이지 루프의 의미를 검증할 수 있습니다.

테스트의 핵심은 최종 배열만 맞추는 데 있지 않습니다. 어떤 pageParam으로 몇 번 호출했고, 중간에 실패했을 때 기존 캐시가 무엇을 보존했으며, 방향별 결과가 어떻게 달라지는지를 나누어 확인합니다. 무한 쿼리의 정확성은 데이터 조립과 실행 수명 두 부분에 걸쳐 있기 때문입니다. 둘 중 하나만 흉내 낸 작은 배열 합치기 예제로는 원본의 결정을 설명하기 어렵습니다.

## 정리하면

- 무한 쿼리는 하나의 Query와 실행 엔진을 쓰고 behavior로 페이지 가져오기를 확장합니다.
- pages와 pageParams는 같은 방향으로 추가되고 같은 제한으로 잘립니다.
- 다음 입력의 nullish 값은 종료 신호이지만 첫 페이지의 null은 유효할 수 있습니다.
- 전체 재요청은 새 앞 페이지에서 다음 커서를 계산하며 재시도는 실행 내부의 진행을 기억합니다.
- 페이지 추가와 전체 갱신은 방향 메타데이터와 별도 결과 플래그로 구분됩니다.

이 코드에서 배울 점은 확장의 단위를 잘 고르면 기존의 어려운 문제를 다시 풀지 않아도 된다는 사실입니다. 페이지 기능은 자기 입력과 결과 조립을 책임지고, 공유 실행과 오류·수명은 Query에 남깁니다. 덕분에 새 기능이 단순해진 것이 아니라 복잡함이 있어야 할 자리를 찾았습니다.

다음 장에서는 요청 행동이 아니라 렌더의 계약을 바꾸는 Suspense를 읽습니다. 데이터가 없는 결과를 반환하는 대신 프로미스를 던지면, 아직 구독하지 못한 컴포넌트의 요청은 누가 유지할까요?
