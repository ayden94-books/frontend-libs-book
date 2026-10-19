# 11장. 기다림과 오류를 렌더 경계에 맡긴다

이 장의 질문은 “로딩 상태를 반환하는 대신 프로미스를 던지면 요청 수명은 어떻게 달라지는가”다. 같은 Query 위에 Suspense와 오류 경계(error boundary) 정책을 더한다. 프로미스가 끝났을 때의 재렌더, 저장된 오류의 전달, 사용자가 다시 시도할 권한을 서로 구별한다.

## 데이터가 없는 렌더를 어디서 처리할 것인가

일반 useBaseQuery는 pending, fetching, error, data를 결과로 반환한다. 컴포넌트는 결과를 읽고 로딩이나 오류 UI를 직접 선택한다. 여러 컴포넌트가 같은 로딩 영역을 공유해야 한다면 그 분기를 상위로 올리거나 결과를 모아야 한다.

Suspense 방식은 준비되지 않은 데이터가 필요한 렌더를 잠시 중단하고 가까운 Suspense 경계가 fallback을 표시하게 한다. 데이터가 준비되면 React가 렌더를 다시 시도한다. 이때 던지는 대상은 오류가 아니라 “아직 완료되지 않은 작업을 기다릴 프로미스”다. 실제 오류를 던지는 경로는 별도로 존재한다.

Query의 캐시와 재시도를 React가 대신하는 것은 아니다. React는 렌더 경계를 다루고, Query는 요청의 성공·실패와 데이터를 저장한다. 따라서 Suspense를 추가한다고 QueryClient, QueryCache, Retryer를 버리고 렌더 안에 임의의 fetch를 매번 시작해서는 안 된다. 재렌더할 때마다 다른 프로미스를 만들면 완료한 작업과 새 작업의 정체성을 이어 갈 수 없다.

## 던질 프로미스는 Query가 소유한다

미니 useSuspenseQuery는 useBaseQuery를 통해 결과를 읽는다. pending이면 해당 key의 Query를 확보해 fetch하고 그 프로미스를 던진다. 다시 렌더해도 같은 Query가 진행 중 프로미스를 공유하므로 queryFn은 중복 실행되지 않는다.

`labs/03-tanstack-query/mini/useSuspenseQuery.ts`

```ts
  if (shouldSuspend(result) || (result.status === 'error' && boundary.isReset())) {
    query.setOptions(adjusted)
    throw query.fetch().catch(() => boundary.clearReset())
  }
  if (getHasError(result, boundary)) { throw result.error }
  return result
```

이 코드는 프로미스와 오류의 두 경로를 순서대로 보여 준다. 데이터가 준비되지 않았거나 사용자가 오류 후 재시도를 허용했다면 작업을 기다린다. 작업이 최종 오류로 끝났고 재시도 허용이 없는 상태라면 오류를 던진다. 성공 데이터가 있으면 결과를 반환한다.

미니 shouldSuspend는 result.isPending을 확인한다. 원본 [shouldSuspend](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/suspense.ts#L68-L73)는 suspense 옵션과 isPending을 함께 본다. “isFetching이면 무조건 suspend한다”가 아니다. 이미 data가 있는 백그라운드 요청은 fetching이어도 pending이 아니므로 기존 화면을 유지할 수 있다.

## 거부를 잡은 프로미스를 던지는 이유

실습의 thrown promise에는 catch가 붙는다. 요청 실패를 삼켜 success로 위장하는 코드처럼 보일 수 있지만 결과 상태는 이미 Query가 error로 기록했다. 이 catch의 역할은 Suspense가 기다리는 신호를 완료시키고, 다음 렌더에서 저장된 Query 오류를 정해진 정책으로 던지게 하는 것이다.

원본 `packages/react-query/src/suspense.ts` — [fetchOptimistic의 실패 정리](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/suspense.ts#L99-L102)

```ts
  observer.fetchOptimistic(defaultedOptions).catch(() => {
    errorResetBoundary.clearReset()
  })
```

원본도 이 함수의 반환 프로미스가 거부되지 않도록 catch한다. 여기서 Query의 오류 state를 없애는 코드는 없다. 기다릴 작업의 완료 신호와 화면에 던질 오류를 구분하면 왜 catch가 필요한지 이해할 수 있다.

원본 useBaseQuery는 [Suspense와 오류 처리](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/useBaseQuery.ts#L134-L151)를 외부 스토어 연결 뒤에 수행한다. Hook 호출 순서를 유지하면서 현재 결과를 기준으로 렌더 제어를 결정한다. 조건에 따라 useSyncExternalStore나 useEffect 호출 자체를 건너뛰는 방식으로 구현하지 않는다.

## 백그라운드 실패는 언제 경계로 보내는가

기존 데이터가 있고 갱신 요청이 실패했다고 전체 화면을 오류 fallback으로 바꾸는 것이 항상 좋은 정책은 아니다. 원본 useSuspenseQuery의 기본 throwOnError는 Query에 데이터가 없는지를 본다. 최초 로딩 실패라면 표시할 내용이 없으므로 경계에 전달하고, 기존 데이터가 있으면 그 데이터를 계속 사용할 수 있다.

원본 [defaultThrowOnError](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/suspense.ts#L18-L26)는 `query.state.data === undefined`를 반환한다. [getHasError](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/errorBoundaryUtils.ts#L76-L104)는 결과가 error이고 fetching이 아니며 reset되지 않은 상태인지 확인하고, suspense에서 결과 데이터가 없거나 throwOnError가 허용하는지 검사한다.

미니 오류 판정은 기본 Suspense 정책에 한정한다.

`labs/03-tanstack-query/mini/errorBoundaryUtils.ts`

```ts
export function getHasError<T>(result: QueryResult<T>, boundary: ReturnType<typeof createResetBoundary>) {
  return result.status === 'error' && !result.isFetching &&
    result.data === undefined && !boundary.isReset()
}
```

결과에 오류가 존재한다는 사실과 반드시 오류 경계에 던져야 한다는 판단을 분리했다. 사용자는 기존 데이터 옆에 갱신 실패 상태를 표시할 수도 있다. 미니는 함수형 throwOnError 전체를 제공하지 않으며 기본적인 “데이터 없는 실패”만 다룬다.

select가 실패하는 경우도 생각할 수 있다. Query에는 서버 데이터가 있지만 Observer의 변환 결과는 없을 수 있다. 원본의 suspense 오류 조건은 결과 data 부재도 본다. 데이터가 캐시에 있다는 한 사실만으로 모든 Observer가 렌더 가능한 것은 아니다.

## QueryErrorResetBoundary는 React 오류 경계가 아니다

이름에 Boundary가 있지만 QueryErrorResetBoundary 자체가 오류를 catch하는 React 클래스는 아니다. 내부에 “사용자가 다시 시도하라고 했는가”라는 작은 상태를 보유하고 Context로 공유한다. React 오류 경계는 던져진 오류를 받아 fallback을 렌더하는 별도 컴포넌트다.

`labs/03-tanstack-query/mini/QueryErrorResetBoundary.tsx`

```ts
export function createResetBoundary() {
  let reset = false
  return {
    reset: () => { reset = true },
    clearReset: () => { reset = false },
    isReset: () => reset,
  }
}
```

reset은 QueryCache의 모든 error를 null로 만드는 명령이 아니다. 재렌더에서 실패한 Query를 곧바로 다시 던지지 않고 재시도할 수 있게 하는 허용 신호다. clearReset은 그 신호를 소비한 뒤 이후 오류가 다시 정상적으로 경계에 전달되게 한다.

원본 [createValue](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/QueryErrorResetBoundary.tsx#L49-L73)도 closure의 boolean을 세 함수로 다룬다. Provider는 useState로 이 값 객체를 한 번 만들고 일반 children 또는 render-prop 함수에 전달한다. 이 객체가 바뀌는 React state 자체가 아니라 메서드로 바뀌는 신호라는 점을 읽어야 한다.

따라서 재시도 버튼에는 두 가지 일이 필요하다. React 오류 경계의 fallback 상태를 풀어 자식을 다시 렌더해야 하고, Query 오류 초기화 신호도 설정해야 한다. 한쪽만 하면 자식이 다시 렌더되지 않거나 다시 렌더하자마자 같은 오류를 던질 수 있다. 실습의 ErrorView는 버튼에서 onReset을 호출하고 자신의 error 상태를 false로 바꾼다.

## 자동 재마운트 무한 반복을 막는다

실패한 컴포넌트를 오류 fallback에서 다시 마운트할 때마다 자동 재시도하면 사용자가 누르지 않아도 같은 실패가 반복될 수 있다. 원본 [ensurePreventErrorBoundaryRetry](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/errorBoundaryUtils.ts#L18-L48)는 suspense 또는 throwOnError 경로에서 reset되지 않았다면 retryOnMount를 false로 설정한다.

이것은 Retryer의 네트워크 재시도 횟수와 다른 정책이다. retry는 한 실행 안에서 실패 후 다시 시도할지 정한다. retryOnMount는 이미 실패로 확정된 Query를 새 관찰자가 마운트할 때 다시 시작할지 정한다. reset은 오류 경계 흐름에서 그 새 시작을 허용하는 입력이다. 셋을 모두 “재시도 옵션”이라고 묶으면 서로의 효과를 오해한다.

미니 useSuspenseQuery는 boundary.isReset 값을 retryOnMount에 연결하고, reset된 error 결과에서는 Query.fetch를 직접 다시 시작한다. 실제 요청이 실패하면 catch에서 clearReset을 실행한다. 정상적으로 컴포넌트가 커밋되면 effect에서도 clearReset해 이후 오류에 예전 허용이 남지 않게 한다.

원본 [useClearResetErrorBoundary](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/errorBoundaryUtils.ts#L56-L63)도 effect에서 신호를 지운다. 요청을 시작하는 순간 즉시 지워도 되는지보다, 어떤 렌더가 그 허용을 읽을 필요가 있는지 수명 순서를 따라가야 한다.

## Suspense에서 시간을 보정하는 이유

처음 렌더에서 suspend하면 아직 Observer의 정상 구독이 붙기 전일 수 있다. 요청은 Query에서 진행되지만 컴포넌트는 나중에 다시 마운트한다. gcTime이 지나치게 짧으면 그 사이 Query가 정리될 수 있고, staleTime이 0이면 성공 직후 재마운트가 곧바로 새 요청을 유발할 수 있다.

원본 [ensureSuspenseTimers](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/suspense.ts#L34-L60)는 suspense일 때 staleTime을 적어도 1000ms로 보정한다. 함수형 staleTime도 결과를 감싸 보정하며 `'static'`은 유지한다. gcTime은 숫자로 지정되어 있다면 최소 1000ms로 올린다.

미니 구현은 숫자와 static만 지원한다.

`labs/03-tanstack-query/mini/suspense.ts`

```ts
export function ensureSuspenseTimers<T, S>(options: ObserverOptions<T, S>): ObserverOptions<T, S> {
  return {
    ...options,
    staleTime: options.staleTime === 'static' ? 'static' : Math.max(options.staleTime ?? 1000, 1000),
    gcTime: options.gcTime === undefined ? undefined : Math.max(options.gcTime, 1000),
  }
}
```

이 최소값을 애플리케이션 전체의 권장 staleTime이라고 해석하지 않는다. Suspense로 인한 렌더 중단과 재시작 경계를 안정적으로 지나기 위한 어댑터 정책이다. 데이터 도메인의 신선도 요구와 프레임워크 수명 조정이 같은 옵션 값에 영향을 줄 수 있음을 보여 준다.

## 원본 useSuspenseQuery가 고정하는 옵션

원본 `packages/react-query/src/useSuspenseQuery.ts` — [useBaseQuery에 전달하는 옵션](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/useSuspenseQuery.ts#L88-L98)

```ts
      ...options,
      enabled: true,
      suspense: true,
      throwOnError: defaultThrowOnError,
      placeholderData: undefined,
```

Suspense 훅은 일반 useQuery와 모든 옵션을 같은 방식으로 노출하지 않는다. disabled인 채 data가 없는 결과를 정상 반환하는 모델과 데이터 준비 전 suspend하는 모델의 계약이 다르기 때문이다. 원본은 skipToken도 허용하지 않는다고 경고하며, 결과 타입에서 data를 정의된 값으로 제공하는 계약을 갖는다.

미니 훅은 enabled를 true로 만들지만 전체 옵션 타입을 원본처럼 제한하지 않는다. 반환 타입도 일반 QueryResult를 사용하므로 TypeScript 수준에서 data의 undefined를 제거하지 않았다. 실행 흐름의 학습과 원본의 정교한 타입 API는 별도 범위다. 타입 단언으로 없던 보장을 만들어 내지 않는다.

## 순차 렌더와 요청 waterfall

하나의 컴포넌트에서 Suspense 훅을 두 번 순서대로 호출한다고 두 요청이 자동으로 병렬 시작되는 것은 아니다. 첫 훅에서 프로미스를 던지면 그 렌더는 그 지점에서 멈추므로 두 번째 훅까지 실행하지 못할 수 있다. 첫 데이터가 준비된 다음 재렌더에서야 두 번째 요청이 시작되는 waterfall이 생길 수 있다.

원본 useSuspenseQuery의 [설명과 사용 예](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/useSuspenseQuery.ts#L12-L29)는 이 경우 useSuspenseQueries 같은 병렬 경로를 안내한다. 미니에서는 여러 Suspense 쿼리를 병렬로 준비하는 API를 구현하지 않는다. 미리 Client로 요청을 시작하거나 경계를 분리하는 방법을 검토할 수 있지만 화면 구조와 함께 판단해야 한다.

또한 원본은 Suspense 훅의 취소 제한을 명시한다. 일반 Observer에서 signal을 사용한다고 Suspense의 중단된 렌더까지 동일한 unmount 취소 모델로 설명해서는 안 된다. 미니도 명시적 Query.cancel은 있지만 React Suspense와 완전한 취소 통합을 제공한다고 주장하지 않는다.

## 렌더 결과를 검증한다

첫 테스트는 deferred를 반환하는 queryFn으로 컴포넌트를 Suspense 안에 렌더한다. 처음에는 Loading fallback이 보여야 한다. Query의 진행 중 프로미스를 완료하고 예약 통지를 처리하면 Ready가 표시된다. queryFn은 한 번만 실행되어야 한다. 렌더 재시도가 네트워크 재요청으로 바뀌지 않는지 확인하는 테스트다.

두 번째 테스트는 첫 프로미스를 거부해 Retry 버튼을 표시한다. 버튼을 누르기 전에는 queryFn 호출이 무한히 늘지 않는다. 버튼이 Query reset 신호와 React 오류 경계 상태를 함께 바꾼 뒤 두 번째 프로미스를 완료하면 Recovered가 나타난다. 이 테스트는 단지 reset boolean이 true가 되었는지보다 실제 오류 화면에서 정상 화면으로 돌아가는 연결을 검증한다.

React가 오류 경계를 테스트하는 동안 의도한 오류를 console.error로 보고할 수 있으므로 해당 테스트에서만 spy를 사용하고 afterEach에서 복구한다. 제품 오류를 숨기는 코드가 아니라 의도적으로 던진 오류의 테스트 출력을 정리하는 것이다. 오류 자체는 버튼 표시, 요청 횟수, 정상 복귀라는 동작으로 검증한다.

세 번째 테스트는 data가 있는 error 결과가 기본 getHasError에서 false인지 확인하고 타이머 최소값과 static 보존도 검사한다. 원본 [오류 reset 테스트](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/__tests__/QueryResetErrorBoundary.test.tsx#L31-L98)와 [Suspense 요청 수 테스트](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/__tests__/useSuspenseQuery.test.tsx#L143-L164)를 같은 관점으로 읽을 수 있다.

## 원본과의 차이

- 미니는 기본적인 데이터 없는 오류만 던지며 함수형 throwOnError와 완전한 옵션 타입 제한을 제공하지 않는다.
- 원본 Observer.fetchOptimistic의 캐시 데이터 도착과 네트워크 완료 경쟁 처리를 생략하고 Query.fetch를 직접 기다린다.
- 여러 Suspense 쿼리의 병렬 실행, transition 통합, 프레임워크별 서버 렌더 정책은 구현하지 않는다.
- 반환 타입에서 data가 항상 존재한다는 원본의 타입 보장은 재현하지 않았다.

## 정리와 연습 문제

Suspense는 요청 엔진이 아니라 렌더 대기 규약이다. Query는 프로미스의 정체성과 오류 상태를 보유하고, 어댑터는 언제 프로미스를 던지고 언제 오류를 던질지 결정한다. QueryErrorResetBoundary는 오류를 잡는 컴포넌트가 아니라 재시도 허용을 전달하는 문맥이다.

1. 기존 데이터를 둔 채 백그라운드 요청을 거부한다. Suspense fallback으로 돌아가지 않고 기존 DOM을 유지하는지 통합 테스트를 추가한다.
2. 첫 요청을 두 번 실패시킨 후 버튼을 다시 눌러 성공하게 한다. reset 신호가 이전 성공 또는 실패 뒤에 남지 않는지 확인한다.
3. 같은 컴포넌트의 두 Suspense 훅 실행 순서를 기록한다. 첫 번째를 완료하기 전 두 번째 queryFn이 시작되는지 보고 병렬 준비가 필요한 이유를 설명한다.
