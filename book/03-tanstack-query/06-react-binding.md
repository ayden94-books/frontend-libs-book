# 6장. 렌더와 구독 사이의 짧은 틈

저는 `useBaseQuery`에서 `observer.updateResult()`가 구독 직후에 다시 호출되는 부분이 눈에 걸렸습니다. 바로 앞 렌더에서 결과를 이미 계산했는데 왜 또 계산할까요? 주석은 Observer를 만든 시점과 구독한 시점 사이의 갱신을 놓치지 않기 위해서라고 설명합니다. 리액트에 외부 저장소를 연결하는 일은 값을 읽고 리스너를 하나 붙이는 두 줄로 끝나지 않았습니다.

앞 장의 QueryObserver는 리액트를 몰라도 결과를 계산하고 리스너에게 알릴 수 있습니다. 이제 리액트는 그 객체를 언제 만들고 언제 구독할지, 첫 렌더에서는 무엇을 읽을지 정해야 합니다. 이번 장에서는 `QueryClientProvider`에서 출발해 `useBaseQuery`의 순서를 따라가며, 코어가 맡은 사실과 리액트가 맡은 수명을 나누어 보겠습니다.

## Context에는 데이터 대신 Client가 들어갑니다

Provider라는 이름 때문에 쿼리 데이터가 Context value를 통해 전달된다고 생각하기 쉽습니다. 하지만 실제 Context 타입은 QueryClient 하나입니다. 훅은 가까운 Provider의 Client를 찾거나, 명시적으로 받은 Client를 사용합니다.

```tsx
// =======================
// 예제 6.1: Client를 찾기 위한 Context (packages/react-query/src/QueryClientProvider.tsx 9~11행)
// =======================
export const QueryClientContext = React.createContext<QueryClient | undefined>(
  undefined,
)
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/QueryClientProvider.tsx#L9-L11)

```tsx
// =======================
// 예제 6.2: 명시적 Client와 Context의 우선순위 (packages/react-query/src/QueryClientProvider.tsx 21~33행)
// =======================
export const useQueryClient = (queryClient?: QueryClient) => {
  const client = React.useContext(QueryClientContext)

  if (queryClient) {
    return queryClient
  }

  if (!client) {
    throw new Error('No QueryClient set, use QueryClientProvider to set one')
  }

  return client
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/QueryClientProvider.tsx#L21-L33)

먼저 Context를 읽고, 인자로 Client가 주어졌으면 그것을 반환합니다. 둘 다 없을 때만 오류를 던집니다. 인자가 있을 때 Context 훅 자체를 조건부로 생략하지 않는 점도 볼 수 있습니다. 리액트 훅 호출 순서는 유지하면서 의존성을 선택하는 구조입니다. 이를 통해 Provider 없이 명시적인 Client를 넘기는 사용 방식도 같은 훅에서 지원합니다.

Context는 어느 캐시 세계에 속하는지 정하는 경로입니다. 데이터가 바뀔 때마다 새 Context value를 만들어 모든 소비자에게 전달하는 경로가 아닙니다. 동일한 Client 객체 안의 Query가 갱신되어도 Provider의 value 참조는 그대로일 수 있습니다. 그럼에도 필요한 컴포넌트가 다시 렌더되는 것은 Observer의 외부 스토어 구독이 별도로 있기 때문입니다.

이 분리는 캐시 격리에도 도움이 됩니다. 서로 다른 Provider가 서로 다른 Client를 전달하면 같은 키라도 다른 Query를 찾습니다. 원본 `QueryClientProvider.test.tsx`는 여러 캐시가 분리될 수 있는 경우를 렌더링해서 확인합니다. 컴포넌트가 전역 모듈의 Client를 직접 import하는 방식보다 트리에서 의존성을 선택할 여지가 생깁니다.

반면 같은 컴포넌트의 매 렌더에서 새 Client를 만들면 공유 범위가 안정적이지 않습니다. Provider가 바뀔 때마다 새 캐시를 보게 되고 기존 데이터와 요청을 이어 쓰기 어려워집니다. Client는 요청이나 앱의 의도한 수명에 맞춰 만들어야 합니다. 리액트 훅을 쓴다는 사실만으로 객체의 수명이 자동으로 적절해지는 것은 아닙니다.

## Provider의 effect는 환경 연결을 관리합니다

Provider가 하는 또 다른 일은 Client를 mount하고 unmount하는 것입니다. 이 메서드는 캐시를 비우는 동작과 다릅니다.

```tsx
// =======================
// 예제 6.3: Provider가 여닫는 Client의 연결 (packages/react-query/src/QueryClientProvider.tsx 69~85행)
// =======================
export const QueryClientProvider = ({
  client,
  children,
}: QueryClientProviderProps): React.JSX.Element => {
  React.useEffect(() => {
    client.mount()
    return () => {
      client.unmount()
    }
  }, [client])

  return (
    <QueryClientContext.Provider value={client}>
      {children}
    </QueryClientContext.Provider>
  )
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/QueryClientProvider.tsx#L69-L85)

`client.mount()`는 포커스와 온라인 상태의 변화를 구독합니다. 사용자가 화면으로 돌아오거나 연결을 되찾았을 때 Query와 Mutation을 재개하기 위해서입니다. `unmount()`는 이 환경 연결을 해제합니다. Provider가 사라졌다고 그 Client의 캐시 데이터를 모두 삭제하는 코드는 여기 없습니다. 앱이 같은 Client를 다시 연결하면 그 캐시를 이어 쓸 수 있습니다.

Client 내부는 mount 횟수를 셉니다. 하나의 Client를 여러 Provider가 공유할 수도 있으므로 첫 mount에서만 Manager를 구독하고, 마지막 unmount에서만 해제합니다. Provider 하나가 사라졌다고 다른 Provider가 사용하는 환경 연결까지 끊지 않으려는 **참조 계수(reference counting)**입니다. Observer의 리스너 수와 비슷해 보이지만 대상은 Client의 환경 구독입니다.

```ts
// =======================
// 예제 6.4: 첫 mount에서만 설치하는 환경 구독 (packages/query-core/src/queryClient.ts 103~119행)
// =======================
  mount(): void {
    this.#mountCount++
    if (this.#mountCount !== 1) return

    this.#unsubscribeFocus = focusManager.subscribe(async (focused) => {
      if (focused) {
        await this.resumePausedMutations()
        this.#queryCache.onFocus()
      }
    })
    this.#unsubscribeOnline = onlineManager.subscribe(async (online) => {
      if (online) {
        await this.resumePausedMutations()
        this.#queryCache.onOnline()
      }
    })
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryClient.ts#L103-L119)

포커스나 온라인이 참이 되었을 때 먼저 멈춘 Mutation을 재개하고, 그다음 QueryCache에 사건을 전달합니다. 변경 명령과 조회 갱신이 서로 무관하게 아무 순서로나 시작되는 것은 아닙니다. 이 코드의 `await`는 환경 연결이 단순한 이벤트 중계 이상으로 실행 순서를 담고 있음을 보여 줍니다. Manager 자체는 이 정책을 모르고 현재 상태만 알립니다.

원본의 이런 수명 관리는 개발 모드에서 effect가 설치·정리되는 상황에서도 실제 연결의 시작과 끝을 따라가게 합니다. 다만 이를 모든 잘못된 mount 호출을 막는 장치로 이해해서는 안 됩니다. 호출자는 mount와 unmount를 짝지어야 합니다. 카운터는 여러 정상 소유자를 지원하는 규칙이지 임의의 호출 순서를 자동으로 복구하는 검증기가 아닙니다.

## 훅은 먼저 옵션을 코어의 언어로 맞춥니다

`useBaseQuery`는 일반 쿼리와 무한 쿼리, Suspense 계열 훅이 공유하는 구현입니다. 어떤 Observer 클래스를 쓸지도 인자로 받습니다. 훅 자체가 서버 상태 엔진을 다시 만들지 않고 코어가 제공하는 관찰자 종류를 선택하는 방식입니다. 이를 보면 리액트와 무한 페이지 기능이 서로 독립된 축임을 알 수 있습니다.

함수 앞부분은 복원 여부와 오류 reset 경계를 읽고 Client를 찾습니다. 이어서 `client.defaultQueryOptions(options)`를 호출합니다. 앱 전체 기본값과 키별 기본값, 호출자가 준 옵션이 한곳에서 합쳐지므로 리액트 어댑터가 기본값 규칙을 따로 복제하지 않습니다. 같은 Client를 명령형 코드에서 사용할 때도 공통 옵션 계약을 적용할 수 있습니다.

이 단계에서 `queryHash`도 준비됩니다. 훅은 그 해시로 이미 존재하는 Query를 조회합니다. 오류 경계가 현재 오류를 어떻게 판단할지 결정하는 데 그 Query가 필요할 수 있습니다. 아직 Query가 없다면 이후 Observer 생성과 낙관적 결과 계산에서 캐시 항목이 준비됩니다. 존재 여부를 확인하는 조회와 필요할 때 만드는 경로를 구분한 것입니다.

또 `options.subscribed !== false`로 지속적인 구독 여부를 결정합니다. 이 값은 `enabled`와 다릅니다. `enabled`는 Observer의 자동 요청 정책을 조절하고, `subscribed`는 리액트가 그 Observer를 Query에 붙여 계속 변화를 받는지에 영향을 줍니다. 자동 요청을 하지 않으면서 캐시 갱신은 받고 싶은 경우와, 현재 값만 읽고 구독하지 않으려는 경우를 하나의 옵션으로 합치지 않습니다.

## 첫 렌더에는 아직 구독하지 않았습니다

보통의 훅에서는 구독이 실제로 시작되기 전에도 렌더 결과가 필요합니다. 데이터가 없다면 곧 요청할 예정인데, 첫 렌더에서 `idle`로 보였다가 구독 직후 `fetching`으로 바뀌면 불필요한 상태 단계를 노출할 수 있습니다. 원본은 이를 위해 **낙관적 결과(optimistic result)**를 계산합니다.

```ts
// =======================
// 예제 6.5: 복원과 구독 정책을 반영한 결과 모드 (packages/react-query/src/useBaseQuery.ts 83~94행)
// =======================
  const subscribed = options.subscribed !== false

  // Make sure results are optimistically set in fetching state before subscribing or updating options
  defaultedOptions._optimisticResults = isRestoring
    ? 'isRestoring'
    : subscribed
      ? 'optimistic'
      : undefined

  ensureSuspenseTimers(defaultedOptions)
  ensurePreventErrorBoundaryRetry(defaultedOptions, errorResetBoundary, query)
  useClearResetErrorBoundary(errorResetBoundary)
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/useBaseQuery.ts#L83-L94)

여기서 낙관적이라는 말은 Mutation의 낙관적 데이터 수정과 다릅니다. 서버 변경이 성공했다고 미리 캐시에 쓰는 것이 아니라, 이 Observer가 곧 구독하거나 옵션을 적용했을 때의 요청 상태를 결과에 먼저 표현하는 것입니다. 같은 용어라도 어느 데이터를 바꾸는지 확인해야 합니다. Query의 실제 공유 상태와 이번 렌더가 읽을 파생 결과는 별개입니다.

복원 중이면 모드를 `isRestoring`으로 두고, 보통 구독할 경우에는 `optimistic`으로 둡니다. 구독하지 않는 경우에는 이 모드를 주지 않습니다. 실행하지 않을 Observer가 화면에 가져오는 중이라고 표시하면 거짓된 진행 상태가 되기 때문입니다. 옵션이 결과 계산과 실제 구독 양쪽에 반영되어야 사용자에게 보이는 상태와 행동이 맞습니다.

Suspense 타이머와 오류 경계의 재시도 방지도 이 지점에서 옵션에 반영됩니다. 이 조정이 Observer를 만든 뒤에만 적용되면 첫 결과 계산은 다른 정책을 보게 됩니다. 원본의 순서는 단순한 코드 정리가 아니라 최초 렌더부터 같은 정책을 사용하기 위한 순서입니다. 구체적인 오류와 Suspense 규칙은 11장에서 다시 읽겠습니다.

## Observer는 렌더마다 새로 만들지 않습니다

Observer는 `useState`의 지연 초기화 함수 안에서 만들어집니다. 렌더마다 새로운 Observer를 생성해 구독과 타이머를 갈아 끼우는 구조가 아닙니다.

```ts
// =======================
// 예제 6.6: Observer의 유지와 낙관적 결과 읽기 (packages/react-query/src/useBaseQuery.ts 96~105행)
// =======================
  const [observer] = React.useState(
    () =>
      new Observer<TQueryFnData, TError, TData, TQueryData, TQueryKey>(
        client,
        defaultedOptions,
      ),
  )

  // note: this must be called before useSyncExternalStore
  const result = observer.getOptimisticResult(defaultedOptions)
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/useBaseQuery.ts#L96-L105)

반환된 setter를 사용하지 않는 것이 눈에 띕니다. 이 state에 Query 데이터를 복사하려는 목적이 아니라, 컴포넌트 수명 동안 Observer 인스턴스를 유지하려는 목적입니다. 데이터는 계속 코어에 있고, 리액트는 그 데이터를 읽고 구독하는 객체 하나를 보관합니다. 외부 저장소의 내용을 리액트 state에 다시 동기화하는 코드를 줄일 수 있습니다.

키가 바뀌어도 기본적으로 같은 Observer에 새 옵션을 적용합니다. Observer가 `#updateQuery`에서 새 Query를 찾고 기존 Query에서 분리되어 새 Query에 붙습니다. 이 덕분에 이전 데이터 문맥과 선택 메모화, placeholder 계산을 같은 Observer 안에서 다룰 수 있습니다. 키마다 Observer를 새로 만드는 단순한 예제와 실제 구현이 다른 중요한 지점입니다.

바로 아래 주석은 `getOptimisticResult`를 `useSyncExternalStore`보다 먼저 호출해야 한다고 적습니다. 새 옵션으로 이번 렌더의 결과를 먼저 계산해야 리액트가 읽는 현재 스냅샷도 그 문맥과 맞출 수 있기 때문입니다. 옵션 변경을 effect에서 적용한다는 이유로 렌더가 계속 이전 옵션의 결과를 반환하는 것은 아닙니다. 렌더용 계산과 커밋 뒤 수명 변경을 나누어 처리합니다.

Observer의 `getOptimisticResult` 안에도 결과가 달라졌을 때 내부 현재 결과의 위치를 맞추는 코드가 있습니다. 키를 바꾼 뒤 새 데이터를 구조적으로 공유할 때 비교 기준이 예전 키의 선택 결과에 머물러서는 안 된다는 주석이 있습니다. 함수 이름에 get이 있다고 아무 내부 기록도 바꾸지 않는 순수한 조회라고 단정할 수 없습니다. 그 기록이 무엇을 위한 것인지까지 읽어야 합니다.

## 외부 스토어의 계약은 세 함수로 이어집니다

리액트와 실제 구독을 연결하는 곳은 `useSyncExternalStore`입니다. 첫 인자는 구독 함수, 다음 두 인자는 현재 결과와 서버 렌더에서 사용할 결과를 읽는 함수입니다.

```ts
// =======================
// 예제 6.7: 리액트의 외부 스토어 연결 (packages/react-query/src/useBaseQuery.ts 107~125행)
// =======================
  const shouldSubscribe = !isRestoring && subscribed
  React.useSyncExternalStore(
    React.useCallback(
      (onStoreChange) => {
        const unsubscribe = shouldSubscribe
          ? observer.subscribe(notifyManager.batchCalls(onStoreChange))
          : noop

        // Update result to make sure we did not miss any query updates
        // between creating the observer and subscribing to it.
        observer.updateResult()

        return unsubscribe
      },
      [observer, shouldSubscribe],
    ),
    () => observer.getCurrentResult(),
    () => observer.getCurrentResult(),
  )
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/useBaseQuery.ts#L107-L125)

구독 함수는 조건이 맞을 때 Observer를 구독하고, 그렇지 않으면 아무 일도 하지 않는 해제 함수를 사용합니다. 조건부로 훅 자체를 호출하지 않는다는 점이 중요합니다. 리액트 훅의 순서는 유지하면서 외부 연결만 선택적으로 설치합니다. 복원 중이나 명시적으로 구독하지 않는 경우에도 훅의 구조는 같습니다.

`onStoreChange`를 그대로 넘기지 않고 `notifyManager.batchCalls`로 감쌉니다. 코어에서 결과가 바뀔 때마다 리액트에 알리는 호출을 예약하고 묶을 수 있게 하는 경계입니다. QueryCache를 직접 구독하는 경우와 화면의 갱신 시점이 다를 수 있는 이유가 여기 있습니다. 코어가 동기적으로 상태를 바꿨다고 DOM도 같은 줄에서 바로 바뀐다고 가정하면 테스트가 불안정해집니다.

스냅샷 함수는 `observer.getCurrentResult()`를 돌려줍니다. 원본은 Query state를 매번 복사해서 새 객체로 만들지 않습니다. 앞 장에서 Observer가 결과를 얕게 비교하고 변화가 없으면 이전 결과를 유지한 이유가 이 연결에서도 드러납니다. 외부 저장소를 읽는 함수가 읽을 때마다 새 참조를 만들면 리액트는 실제 변화와 단순한 재포장을 구분하기 어렵습니다.

서버 스냅샷 함수도 같은 Observer 결과를 읽습니다. 이것만 보고 서버 캐시가 브라우저로 자동 전송된다고 생각해서는 안 됩니다. 서버와 클라이언트에 대응되는 데이터를 준비하는 것은 하이드레이션의 책임입니다. 여기의 세 번째 함수는 서버 렌더 시 무엇을 읽을지 정할 뿐, 서로 다른 실행 환경의 메모리를 연결하지 않습니다.

## 구독 직후의 한 번 더 읽기가 막는 실패

이제 장을 열었던 `observer.updateResult()`를 다시 보겠습니다. 구독 콜백 안에서, 리스너를 붙인 직후에 실행됩니다. 렌더에서 읽기와 실제 구독 설치 사이에 외부 저장소가 바뀌었을 수 있기 때문입니다. 변경 이벤트를 과거로 돌려 다시 받을 수는 없으므로 구독을 붙인 다음 현재 값을 다시 확인합니다.

예를 들어 첫 렌더는 데이터 없는 결과를 읽었습니다. 그 렌더가 끝나기 전에 다른 코드가 같은 Query에 데이터를 넣었지만 Observer는 아직 Query에 붙어 있지 않았습니다. 리스너만 설치하고 끝내면 Query의 다음 변화가 올 때까지 Observer 결과가 옛 상태로 남을 수 있습니다. 구독 후 갱신은 그 틈에서 이미 생긴 사실을 따라잡는 단계입니다.

원본 `useQuery.test.tsx`의 `should be notified of updates between create and subscribe`는 이 상황을 일부러 만듭니다. 비활성 쿼리 훅을 호출한 직후 렌더 중 한 번만 캐시에 값을 넣고, 화면이 그 값을 보게 되는지 확인합니다. 보통 앱 코드에서 따라 할 패턴을 권하는 테스트는 아닙니다. 정상적으로 드러내기 어려운 시간 틈을 좁고 결정적인 순서로 재현하는 회귀 테스트입니다.

이 방식을 일반화하면 외부 구독을 연결할 때 읽기-구독 순서만으로 충분한지 물어볼 수 있습니다. 읽은 뒤 연결하기까지 상태가 바뀔 수 있다면 연결 후 재검사나 버전 비교가 필요합니다. 반대로 구독만 먼저 하고 현재 값을 읽지 않으면 아무 변경도 일어나지 않는 저장소에서 초기 값을 놓칠 수 있습니다. 원본은 초기 결과와 지속 구독, 연결 후 동기화를 각각의 단계로 둡니다.

## 옵션 적용은 커밋 뒤에 이어집니다

이번 렌더의 결과를 계산한 뒤 실제 Observer 옵션은 effect에서 적용합니다.

```ts
// =======================
// 예제 6.8: 커밋 뒤 Observer 옵션 적용 (packages/react-query/src/useBaseQuery.ts 127~129행)
// =======================
  React.useEffect(() => {
    observer.setOptions(defaultedOptions)
  }, [defaultedOptions, observer])
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/useBaseQuery.ts#L127-L129)

`setOptions`는 단순한 필드 대입이 아닙니다. 키가 바뀌면 Query 연결을 옮기고, 조건에 따라 요청하고, 타이머를 다시 잡고, 결과를 갱신합니다. 따라서 렌더 중의 결과 계산과 같은 위치에서 무조건 실행할 수는 없습니다. 리액트가 어떤 렌더를 실제 화면으로 채택했는지와 외부 자원의 지속적인 변경을 맞추어야 합니다.

옵션 객체가 매 렌더마다 새로 만들어질 수 있으므로 이 effect가 실행된다는 사실만으로 요청이 매번 다시 나가지는 않습니다. Observer 내부에서 이전 Query와 활성 여부, 신선도와 옵션의 차이를 판단합니다. 객체 참조 하나가 바뀌었다는 이유로 네트워크 호출까지 같은 변화로 취급하지 않습니다. 리액트의 렌더 빈도와 서버 요청 빈도를 분리하는 또 하나의 경계입니다.

구독 함수는 `useCallback`으로 묶이며 의존성은 Observer와 구독 여부입니다. 단지 옵션 객체가 바뀌었다는 이유로 리스너를 떼었다 붙이는 비용을 피합니다. 요청 정책 변경은 `setOptions`, 실제 구독의 존재 여부는 `shouldSubscribe`가 맡습니다. 모든 변화를 하나의 effect 의존성 배열에 넣는 것보다 각 변화가 어떤 자원을 움직여야 하는지 명확해집니다.

## 복원 중에는 빈 캐시를 최종 사실로 보지 않습니다

영속 저장소에서 캐시를 복원하는 동안 컴포넌트가 먼저 렌더될 수 있습니다. 아직 메모리에 값이 없다는 이유로 즉시 요청하면 곧 복원될 데이터와 새 요청이 경쟁할 수 있습니다. `IsRestoringProvider`는 그 짧은 기간을 표시합니다.

```ts
// =======================
// 예제 6.9: 복원 중임을 전달하는 Context (packages/react-query/src/IsRestoringProvider.ts 4~18행)
// =======================
const IsRestoringContext = React.createContext(false)

/**
 * If you are using `PersistQueryClientProvider`, you can also use the `useIsRestoring` hook alongside it to
 * check if a restore is currently in progress. `useQuery` and friends also check this internally to avoid
 * race conditions between the restore and mounting queries.
 * @returns `true` while a persisted client is being restored, `false` otherwise.
 */
export const useIsRestoring = () => React.useContext(IsRestoringContext)

/**
 * The Provider that `PersistQueryClientProvider` uses to signal whether a persisted client is currently
 * being restored, read by `useIsRestoring`.
 */
export const IsRestoringProvider = IsRestoringContext.Provider
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/IsRestoringProvider.ts#L4-L18)

이 파일 자체는 저장소를 읽지 않습니다. boolean Context와 이를 읽는 훅, Provider를 내보낼 뿐입니다. 실제 복원 작업을 맡은 바깥 계층이 true와 false를 전달하고, `useBaseQuery`는 그 신호에 따라 Observer 구독을 보류합니다. 복원 방법과 쿼리 구독 정책을 서로 직접 의존시키지 않으려는 연결점입니다.

복원 중의 결과는 `isRestoring` 모드로 계산되어 요청 상태가 idle로 보입니다. 아직 시작하지 않은 요청을 화면에 fetching으로 표시하지 않습니다. Query에 initialData가 있으면 그 데이터는 읽을 수 있고, 없다면 pending/idle로 남을 수 있습니다. 1장에서 데이터 없는 상태와 실행 중 상태를 나눈 결정이 여기서도 정확한 표현을 가능하게 합니다.

복원이 끝나면 `shouldSubscribe`가 바뀌어 실제 구독을 설치하고, 현재 상태와 옵션으로 필요한 동작을 판단합니다. 저장소에 데이터가 있었다는 이유로 영원히 요청을 금지하는 것은 아닙니다. 복원된 갱신 시각과 staleTime을 보고 재요청이 필요할 수도 있습니다. 구독을 잠깐 보류하는 정책과 신선도 정책을 혼동하지 않아야 합니다.

## 반환값을 읽는 순간 다음 알림의 조건이 생깁니다

훅의 마지막은 명시적인 `notifyOnChangeProps`가 없을 때만 추적된 결과를 반환합니다. 앞 장에서 본 Proxy가 이 지점에서 화면 코드와 만납니다.

```ts
// =======================
// 예제 6.10: 속성 읽기 추적을 적용하는 반환 경계 (packages/react-query/src/useBaseQuery.ts 149~153행)
// =======================
  // Handle result property usage tracking
  return !defaultedOptions.notifyOnChangeProps
    ? observer.trackResult(result)
    : result
}
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/useBaseQuery.ts#L149-L153)

화면이 `data`만 읽으면 그 읽기가 Observer에 기록되고 이후 알림 판단에 쓰입니다. 훅에서 결과를 계산하는 단계와 컴포넌트가 실제로 사용하는 단계가 다르기 때문에, 어댑터가 반환 직전에 추적 장치를 붙이는 것이 자연스럽습니다. 코어 직접 사용자는 `trackResult`를 쓰지 않아도 구독할 수 있고, 리액트 사용자는 기본적으로 이 최적화를 얻습니다.

명시적인 목록을 지정했다면 그 목록을 정책으로 삼으므로 Proxy를 쓰지 않습니다. 자동 추적과 수동 목록을 동시에 섞어 사용자가 예측하기 어려운 교집합을 만들지 않는 것입니다. 다만 오류 경계에 필요한 오류 속성의 포함은 Observer 내부에서 별도로 처리합니다. 반환 단계 하나만 보고 모든 알림 조건을 설명할 수는 없습니다.

## 실습은 리액트와 실제 코어를 함께 통과합니다

`labs/03-tanstack-query/06-react-binding/react.test.tsx`는 실제 Provider와 `useQuery`를 렌더합니다. 같은 Client와 키를 사용하는 두 컴포넌트가 하나의 요청 함수를 공유하는지, 캐시에 데이터를 썼을 때 필요한 화면이 갱신되는지 확인합니다. 훅을 가짜로 바꾸면 Query에서 Observer를 거쳐 리액트로 오는 연결이 끊어져도 테스트가 통과하므로 그렇게 하지 않습니다.

복원 테스트는 Provider에 true를 주고 렌더한 뒤 요청 함수가 호출되지 않았는지, 화면 결과가 pending/idle인지 확인합니다. 그다음 false로 바꾸어 구독을 시작하고 제어 가능한 프로미스를 완료합니다. 요청이 언제 시작되는지 테스트가 직접 정하므로 실제 시간 대기에 의존하지 않습니다. 리액트의 변경은 `act` 안에서 완료하고, 예약된 알림은 가짜 타이머로 처리합니다.

캐시를 갱신한 직후 내부 값이 맞는 것과 DOM이 바뀐 것은 서로 다른 검증입니다. 실습에서는 둘 다 필요한 상황에 맞추어 확인합니다. 테스트가 끝나면 먼저 컴포넌트를 unmount해 리스너를 제거하고, Client를 비워 남은 타이머와 캐시를 정리합니다. 본문이 설명한 수명 순서를 테스트 정리에서도 그대로 따릅니다.

## 정리하면

- Context는 Client를 선택하고 데이터 변화는 Observer 구독으로 전달됩니다.
- Provider는 Client의 환경 연결을 여닫으며 캐시 삭제와는 다른 역할을 합니다.
- 훅은 Observer를 유지하고 렌더에서 낙관적 결과를 먼저 계산합니다.
- 구독 직후 결과를 다시 갱신하여 렌더와 구독 사이의 변화를 따라잡습니다.
- 복원 중에는 구독과 자동 요청을 보류하고, 옵션의 지속적인 적용은 effect에서 합니다.

제가 이 파일에서 배운 점은 어댑터의 중요한 코드가 대부분 시간의 경계에 있다는 사실입니다. 어떤 객체를 쓰는지보다 언제 만들고 언제 붙고 언제 한 번 더 읽는지가 정확성을 결정합니다. 코어의 상태를 리액트 state로 복사하지 않으면서도 이 경계를 지킬 수 있도록 Observer와 외부 스토어 계약이 맞물려 있습니다.

다음 장에서는 그 연결에서 사용한 Manager들을 읽습니다. 알림을 예약하는 시간, 브라우저의 가시성과 연결 상태, 타이머를 제공하는 환경은 서로 다른 문제입니다. 비슷한 이름을 가진 다섯 객체가 각각 어떤 경계를 맡는지 확인하겠습니다.
