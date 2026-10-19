# 6장. Observer를 React의 외부 스토어로 연결한다

이 장의 질문은 “React 없이 동작하는 QueryObserver를 훅으로 바꾸려면 무엇이 필요한가”다. Context로 Client를 전달하고 useSyncExternalStore로 Observer를 구독한다. 첫 렌더의 낙관적 결과와 복원 중 구독 보류를 구현하며, React state에 캐시를 복사하지 않는 이유를 이해한다.

## Context에 데이터를 넣지 않는다

QueryClientProvider라는 이름만 보면 모든 쿼리 데이터를 Context value로 전달할 것처럼 보인다. 그러나 이 부의 구조에서 Context가 전달하는 것은 Client 인스턴스다. Client 안의 QueryCache가 바뀔 때마다 Provider가 새 value를 만드는 구조가 아니다. 데이터 변경은 Query, Observer, 외부 스토어 구독을 따라 전달된다.

이 구분은 성능 설명 이전에 소유권 설명이다. Query의 값은 코어가 소유한다. React는 그 값을 읽는 소비자다. 데이터를 훅의 useState에 다시 복사하면 코어 상태와 React 상태 두 곳을 맞춰야 한다. 어떤 갱신은 캐시에만 반영되고 어떤 갱신은 화면에만 반영되는 식의 동기화 문제가 생길 수 있다.

Context는 “어느 Client를 사용할 것인가”를 결정한다. 두 Provider가 다른 Client를 받으면 같은 key도 서로 다른 캐시에 속한다. 반대로 같은 Client를 공유하면 같은 Query를 찾는다. Provider 중첩을 데이터 병합으로 생각하지 말고 조회할 서비스 인스턴스의 선택으로 이해하면 된다.

## Provider가 맡는 일

`labs/03-tanstack-query/mini/QueryClientProvider.tsx`

```tsx
export function QueryClientProvider({ client, children }: { client: QueryClient; children: ReactNode }) {
  useEffect(() => {
    client.mount()
    return () => client.unmount()
  }, [client])
  return <QueryClientContext.Provider value={client}>{children}</QueryClientContext.Provider>
}
```

Provider의 effect는 Client가 focus와 online 사건을 받도록 mount하고 해제 시 unmount한다. 이 호출은 개별 Query 생성과 다르다. Client의 전역 환경 구독을 시작하는 수명이다. 미니 Client는 mount 횟수를 세어 같은 인스턴스가 여러 Provider에서 쓰여도 첫 mount에서만 외부 사건을 구독하고 마지막 unmount에서만 정리한다.

원본 [QueryClientProvider](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/QueryClientProvider.tsx#L69-L86)도 effect에서 mount/unmount를 연결한다. 원본 [QueryClient.mount](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryClient.ts#L108-L137)는 횟수를 세고 paused mutation 재개까지 수행한다. 미니 구현은 쿼리의 포커스·온라인 전달만 포함한다.

useQueryClient는 Context를 읽고 없으면 오류를 던진다. 조용히 매번 새 Client를 만들어 주면 Provider 누락이 눈에 보이지 않지만 각 훅이 서로 다른 캐시를 가지게 된다. 공유 정체성이라는 핵심 계약을 깨뜨리는 편리함이므로 그렇게 하지 않는다. 원본은 명시적인 queryClient 인자를 우선하는 경로도 제공하지만 미니는 Context 한 경로로 줄인다.

## 외부 스토어 계약의 세 함수

useSyncExternalStore에 필요한 것은 구독 함수, 현재 스냅샷을 읽는 함수, 서버 렌더에서 읽는 스냅샷 함수다. Observer는 이미 subscribe와 getCurrentResult를 갖는다. React 어댑터는 이 둘을 연결하고 수명을 맞추면 된다.

`labs/03-tanstack-query/mini/useBaseQuery.ts`

```ts
  useSyncExternalStore(
    useCallback((onStoreChange) => {
      const unsubscribe = restoring ? () => {} :
        observer.subscribe(notifyManager.batchCalls(onStoreChange))
      observer.updateResult()
      return unsubscribe
    }, [observer, restoring]),
    observer.getCurrentResult,
    observer.getCurrentResult,
  )
```

onStoreChange는 새 데이터를 인자로 받는 함수가 아니다. React에게 스냅샷을 다시 읽으라고 알리는 신호다. 실제 값은 getCurrentResult에서 읽는다. 따라서 구독 콜백에 옛 결과를 닫아 넣을 필요가 없고, 통지가 묶이더라도 React는 읽는 순간의 현재 결과를 받는다.

getCurrentResult가 호출될 때마다 새 객체를 만들어서는 안 된다. 외부 스토어가 변경되지 않았다면 같은 스냅샷 참조를 반환해야 React가 안정적으로 변경 여부를 판단할 수 있다. 5장에서 updateResult가 의미 있는 차이가 없으면 current를 유지하도록 만든 이유가 여기 있다. 단순히 반환 객체를 spread하는 편리한 getter는 이 계약을 망가뜨릴 수 있다.

서버 스냅샷 함수에도 같은 getter를 연결했다. 이것만으로 서버와 클라이언트의 데이터가 자동 일치한다는 뜻은 아니다. 어떤 캐시가 렌더 전에 채워져 있어야 하는지는 12장의 하이드레이션 책임이다. 어댑터는 읽는 통로를 제공하고 데이터 전달은 별도로 설계한다.

## 구독 직후 다시 계산하는 이유

Observer를 만들고 첫 결과를 읽은 시점과 React가 실제로 구독을 붙이는 시점 사이에는 틈이 있다. 그 사이 다른 컴포넌트나 명령형 호출이 Query를 갱신할 수 있다. 아직 listener가 없으므로 해당 갱신 알림을 받지 못했더라도, 구독 직후 현재 Query로 결과를 다시 계산하면 틈의 변경을 반영할 수 있다.

미니 코드의 `observer.updateResult()`가 그 경계를 닫는다. subscribe가 반환하는 cleanup만 그대로 React에 넘기고 끝내면 처음 만든 결과가 오래된 상태로 남는 경우가 생길 수 있다. 원본에도 같은 주석과 동작이 있다.

원본 `packages/react-query/src/useBaseQuery.ts` — [구독과 결과 재확인](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/useBaseQuery.ts#L107-L128)

```ts
        const unsubscribe = shouldSubscribe
          ? observer.subscribe(notifyManager.batchCalls(onStoreChange))
          : noop
```

그 아래에서 observer.updateResult를 실행한 뒤 unsubscribe를 반환한다. 원본은 복원 중 여부뿐 아니라 `subscribed: false` 옵션도 고려한다. 미니 어댑터에는 독립적인 subscribed 옵션을 넣지 않았다.

이 재확인을 “한 번 더 렌더시키는 편법”으로 보지 않아야 한다. 변경이 없으면 Observer가 같은 결과 참조를 유지하므로 추가 통지가 필요하지 않다. 목적은 생성과 구독 사이의 정보 손실을 막는 것이다. 올바른 동기화 경계는 불필요한 갱신을 강제로 만드는 것과 다르다.

## 첫 렌더에 보여 줄 결과

Observer는 구독 시 요청을 시작한다. 그런데 React의 첫 렌더는 실제 구독 전에 결과를 필요로 한다. Query의 원시 상태가 pending/idle이라고 그대로 반환하면 처음 화면은 “데이터도 없고 요청도 하지 않음”을 보였다가 구독 후 fetching으로 바뀔 수 있다. 사용자가 볼 결과는 곧 실행할 동작을 반영하는 편이 자연스럽다.

getOptimisticResult는 현재 옵션으로 곧 관찰할 결과를 동기적으로 계산한다. 여기서 낙관적(optimistic)이라는 말은 아직 성공하지 않은 데이터 값을 임의로 만든다는 뜻이 아니다. 마운트하면 요청할 조건임을 알고 fetchStatus를 fetching으로 미리 표현한다는 뜻이다. 9장의 낙관적 데이터 수정과 같은 단어지만 대상이 다르다.

원본 [getOptimisticResult](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L281-L321)는 옵션으로 Query를 확보하고 createResult를 호출한다. [createResult의 낙관적 상태 처리](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L615-L641)는 fetchOnMount와 옵션 변경에 따른 fetch 여부를 계산하며, 복원 중에는 fetchStatus를 idle로 둔다.

원본 useBaseQuery는 getOptimisticResult를 useSyncExternalStore보다 먼저 호출한다. 그 뒤 구독 훅을 사용하고 마지막 반환에 낙관적으로 계산한 결과를 사용한다. 훅이 반환하는 현재 렌더의 결과와 외부 스토어의 변경 감지용 스냅샷을 구분해서 읽어야 한다.

## Observer 인스턴스를 안정적으로 유지한다

매 렌더마다 Observer를 새로 만들면 선택 함수의 메모와 읽은 속성 집합이 매번 사라진다. 구독도 매번 끊고 다시 붙어 요청 정책이 불필요하게 재평가될 수 있다. 원본은 useState의 초기화 함수로 Observer 하나를 만들고 setOptions에서 옵션과 관찰 Query를 갱신한다.

미니 구현은 더 작은 계약을 선택했다.

`labs/03-tanstack-query/mini/useBaseQuery.ts`

```ts
  const hash = hashKey(options.queryKey)
  // Key-scoped observers keep this adapter small; the original reuses one observer across keys.
  const observer = useMemo(() => new QueryObserver(client, options), [client, hash])
  const result = observer.getOptimisticResult(options, restoring)
```

Client와 key 해시가 같을 때 Observer를 유지하고 key가 바뀌면 새 Observer를 만든다. 옵션의 새 객체 참조만으로 Observer를 교체하지 않는다. 같은 key에서 바뀌는 옵션은 getOptimisticResult와 effect의 setOptions로 전달한다. 이것은 원본의 모든 키 전환 최적화를 복제하지 않으면서도 Query 정체성에 따른 데이터 격리를 보여 주는 선택이다.

따라서 key 변경 후 이전 요청이 늦게 완료되어도 새 화면은 새 Query의 Observer를 보고 있다. 이전 Query의 값은 캐시에 들어갈 수 있지만 새 key의 결과를 덮지 않는다. 1장의 active 플래그와 달리 공유 저장소의 정체성으로 쓰기 대상을 분리하는 방식이다.

실습의 useMemo는 “모든 계산을 메모하자”는 최적화가 아니다. 구독 대상 객체의 수명이라는 의미가 있다. 다만 React가 아직 커밋하지 않은 렌더를 버릴 때 메모한 객체가 영원히 남는다고 기대해서는 안 된다. QueryCache의 build가 같은 key를 재사용하고, Suspense의 진행 중 작업이 Query에 보유되는 이유도 이 수명 차이에 있다.

## onStoreChange를 묶는 위치

미니 어댑터는 listener를 그대로 등록하지 않고 notifyManager.batchCalls로 감싼다. Query의 dispatch는 상태를 즉시 바꾸고 Observer도 현재 결과를 즉시 계산하지만, React에 다시 읽으라는 통지는 scheduler를 통해 예약할 수 있다.

예약된 callback이 어떤 스냅샷 값을 보유하고 있는지 생각해 보자. onStoreChange에는 결과 객체를 캡처하지 않는다. 통지 시 React가 다시 getter를 읽는다. 따라서 같은 tick 안에서 여러 상태가 지나갔더라도 화면은 현재 결과를 읽을 수 있다. 반면 코어의 상태 기록이나 직접 Observer listener는 중간 상태를 관찰할 수 있다. “배치가 중간 상태를 없앤다”는 설명은 맞지 않는다.

원본 notifyManager의 기본 scheduler는 시스템 setTimeout 0이며, React 어댑터가 별도로 ReactDOM 배치 함수를 이 파일에서 설치하는 구조가 아니다. 정확한 예약 계층은 7장에서 읽는다. 여기서는 batchCalls가 Observer 이벤트를 React 변경 신호로 변환하는 경계임을 확인하면 된다.

## 복원 중에는 왜 구독을 보류하는가

브라우저 저장소에 보관한 캐시를 복원하는 동안 컴포넌트가 마운트할 수 있다. 현재 메모리 캐시에는 데이터가 없다고 해서 즉시 요청하면 곧 들어올 복원 데이터와 경쟁한다. 어느 응답이 더 최신인지, 복원 결과를 언제 적용할지까지 정책이 필요해진다. IsRestoringProvider는 적어도 복원 과정이 진행 중이라는 사실을 어댑터에 전달한다.

`labs/03-tanstack-query/mini/IsRestoringProvider.ts`

```ts
const IsRestoringContext = createContext(false)
export const IsRestoringProvider = IsRestoringContext.Provider
export const useIsRestoring = () => useContext(IsRestoringContext)
```

이 Provider가 저장소를 읽거나 hydrate를 호출하는 것은 아니다. 복원 작업을 수행하는 바깥 계층이 true/false 값을 설정한다. 훅은 true일 때 실제 Observer 구독을 붙이지 않고 낙관적 결과의 fetchStatus도 idle로 둔다. false로 바뀌면 구독이 시작되고 당시 캐시 상태를 기준으로 필요하면 요청한다.

원본 [IsRestoringProvider](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/IsRestoringProvider.ts#L1-L19)는 Context와 훅을 제공한다. 이름에 restore가 있다고 서버 렌더 데이터 전달 전체를 이 파일이 담당한다고 읽으면 안 된다. 서버에서 받은 탈수 상태를 반영하는 HydrationBoundary와 목적이 연결될 수는 있지만 역할은 다르다.

## DOM으로 연결을 검증한다

React 바인딩 테스트는 코어 객체만 검사하지 않고 실제 두 output을 렌더한다. 동일 key를 쓰는 View 두 개가 처음에는 fetching을 표시하고 queryFn은 한 번만 실행된다. deferred를 완료하고 예약된 통지를 가짜 타이머로 처리하면 두 output에 같은 값이 표시되어야 한다.

이 테스트가 깨지면 가능한 원인을 계층별로 나눈다. 요청이 두 번이면 QueryCache 정체성 또는 inFlight 공유를 확인한다. 캐시는 성공인데 DOM이 그대로면 Observer 통지와 useSyncExternalStore 구독을 확인한다. 데이터는 맞지만 렌더가 반복된다면 스냅샷 참조 안정성을 확인한다. 하나의 테스트가 여러 계층을 연결하지만 실패 원인을 추적할 지도는 이미 갖고 있다.

복원 테스트는 true로 렌더해 queryFn 호출 수가 0인지 확인한 다음 false로 바꾼다. 이때 요청이 시작되고 성공 값이 DOM에 들어와야 한다. key 전환 테스트는 A 요청을 남긴 채 B로 바꾸고 B를 먼저 완료한 다음 A를 완료한다. DOM은 B를 유지하고 A의 캐시에는 A의 결과가 남아야 한다.

원본 [QueryClientProvider 테스트](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/__tests__/QueryClientProvider.test.tsx#L18-L108)는 특정 캐시를 전달하는 동작과 서로 다른 캐시의 격리를 확인한다. 실습에서 원본을 그대로 복사하기보다 동일한 책임 경계를 더 작은 화면으로 검증하는 이유가 여기에 있다.

## 원본과의 차이

- 미니 어댑터는 key 해시마다 Observer를 새로 만든다. 원본의 한 Observer 안에서의 key 전환과 placeholder 연속성은 생략했다.
- subscribed 옵션, 직접 queryClient 인자, 다양한 QueryObserver 하위 타입 주입은 제공하지 않는다.
- 이 장의 useBaseQuery에는 Suspense 처리를 섞지 않았다. 뒤의 useSuspenseQuery가 같은 훅 위에 던지기 정책을 추가한다.
- React DOM 테스트는 제공하지만 특정 서버 프레임워크의 스트리밍 SSR 통합을 구현하거나 검증하지 않는다.

## 정리와 연습 문제

React 바인딩은 캐시를 복제하는 코드가 아니라 Client 선택, Observer 수명, 스냅샷 읽기, 변경 통지, 옵션 반영을 연결하는 코드다. 생성과 구독 사이의 틈을 닫고 첫 렌더의 예상 상태를 계산해야 외부 코어가 React와 자연스럽게 연결된다.

1. 같은 key를 서로 다른 Client Provider 아래에 렌더하라. 요청과 데이터가 공유되지 않는지 검사한다.
2. getCurrentResult가 매번 spread한 객체를 반환하도록 잠시 바꾸어 외부 스토어 계약이 왜 필요한지 관찰한다. 수정 후에는 기존 참조를 유지하는 구현으로 되돌린다.
3. 복원 중 캐시에 성공 데이터를 먼저 쓰고 IsRestoringProvider를 false로 바꾸어 보라. staleTime에 따라 요청이 생기거나 생기지 않는 경우를 나눠 테스트한다.
