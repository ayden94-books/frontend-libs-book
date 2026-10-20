> 기준 버전: TanStack Query 5.104.4
> 소스: `TanStack/query` 태그 `@tanstack/react-query@5.104.4` (`12199722dc3f7443b7bbb575611dce59cfd08534`)

# 3부. 서버의 데이터를 내 화면에 빌려 놓는 방법

저는 처음 `useQuery`를 읽을 때 요청을 보내는 훅부터 찾았습니다. 그런데 그 훅을 따라가자 리액트가 없는 패키지에 도착했습니다. 그곳에는 HTTP 클라이언트보다 캐시와 관찰자, 재시도와 수명 관리 코드가 더 많이 있었습니다. 데이터를 받아 오는 함수는 우리가 넘기고, 라이브러리는 그 함수를 언제 실행하고 그 결과를 누구에게 어떻게 보여 줄지를 정하고 있었습니다.

서버에서 받은 배열을 화면에 한 번 표시하는 일과 그 배열을 계속 믿을 수 있게 관리하는 일은 다릅니다. 상세 화면에서 수정한 값이 목록에도 반영되어야 하고, 이미 요청 중인 목록을 다른 컴포넌트가 요구할 수도 있습니다. 화면을 떠났다가 돌아오면 이전 데이터를 바로 보여 주고 싶지만, 그 사이 서버가 바뀌었을 가능성도 있습니다. 이 부에서는 이런 질문을 TanStack Query의 실제 코드가 어디에 나누어 두었는지 읽습니다.

## 먼저 네 객체의 자리를 잡습니다

**서버 상태(server state)**는 서버가 소유한 값의 사본입니다. 클라이언트는 그 값을 어느 시점에 관찰했는지 알 수 있지만, 서버의 현재 값과 언제나 같다고 보장할 수는 없습니다. 그래서 응답 데이터만 저장해서는 부족합니다. 갱신 시각과 실패, 진행 중인 작업, 다시 확인해야 한다는 표시가 함께 필요합니다.

이 사실을 담는 객체가 `Query`입니다. `QueryCache`는 키의 해시로 그 객체를 찾고, `QueryClient`는 기본 옵션과 조회·변경 API를 제공합니다. **관찰자(observer)**인 `QueryObserver`는 공유 Query를 화면의 옵션으로 해석합니다. 같은 목록에서 한 화면은 배열을, 다른 화면은 길이를 선택할 수 있습니다. 요청과 원본 데이터는 공유하지만 화면에 돌려주는 결과까지 하나일 필요는 없습니다.

```ts
// =======================
// 예제 0.1: Client가 소유하는 캐시와 기본 옵션 (packages/query-core/src/queryClient.ts 78~95행)
// =======================
export class QueryClient {
  #queryCache: QueryCache
  #mutationCache: MutationCache
  #defaultOptions: DefaultOptions
  #queryDefaults: Map<string, QueryDefaults>
  #mutationDefaults: Map<string, MutationDefaults>
  #mountCount: number
  #unsubscribeFocus?: () => void
  #unsubscribeOnline?: () => void

  constructor(config: QueryClientConfig = {}) {
    this.#queryCache = config.queryCache || new QueryCache()
    this.#mutationCache = config.mutationCache || new MutationCache()
    this.#defaultOptions = config.defaultOptions || {}
    this.#queryDefaults = new Map()
    this.#mutationDefaults = new Map()
    this.#mountCount = 0
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryClient.ts#L78-L95)

여기에 리액트 상태는 없습니다. 생성자는 두 캐시와 기본 옵션을 준비할 뿐이며, 컴포넌트가 몇 개 있는지도 모릅니다. 이 출발점을 기억하면 뒤의 코드가 덜 복잡해집니다. `useQuery`의 결과가 바뀌는 원인은 Context 값의 교체가 아니라 Query에서 Observer로, 다시 리액트 구독으로 이어지는 알림입니다.

## 읽을 파일과 붙잡을 질문

각 장에서는 작은 라이브러리를 하나씩 덧붙이지 않습니다. 기준 버전의 연속된 소스 범위를 싣고, 그 줄을 지웠을 때 어떤 경우가 깨지는지 생각합니다. 실습도 설치된 실제 패키지를 import합니다. 파일 이름을 따라 읽되 앞뒤 호출 관계가 필요하면 다른 파일로 잠깐 이동합니다.

| 장 | 읽을 중심 파일 | 붙잡을 구분 |
| --- | --- | --- |
| 1 | `query.ts` | 데이터 상태와 요청 상태 |
| 2 | `subscribable.ts` | 리스너 등록과 자원 수명 |
| 3 | `queryCache.ts`, `utils.ts`, `query.ts` | 같은 키와 부분 일치 |
| 4 | `retryer.ts`, `query.ts` | 한 번의 실패와 최종 실패 |
| 5 | `queryObserver.ts` | 공유 사실과 화면별 해석 |
| 6 | `useBaseQuery.ts`, `QueryClientProvider.tsx` | 렌더와 구독의 시점 |
| 7 | 다섯 Manager 파일 | 환경 사건과 실행 정책 |
| 8 | `removable.ts` | 신선도와 보관 수명 |
| 9 | Mutation 계열과 `queryClient.ts` | 변경 명령과 캐시 조정 |
| 10 | `infiniteQueryBehavior.ts` | 페이지 요청과 쿼리 요청 |
| 11 | `suspense.ts`, 오류 경계 파일 | 대기와 오류, 재시도 허가 |
| 12 | `hydration.ts`, `HydrationBoundary.tsx` | 전달된 기록과 현재 작업 |

표의 코어 파일은 `packages/query-core/src/`, 리액트 파일은 `packages/react-query/src/` 아래에 있습니다. 캡션의 경로는 이 원본 저장소를 기준으로 적습니다. 링크는 움직이는 브랜치가 아니라 위 커밋에 고정되어 있으므로 같은 코드를 다시 찾아갈 수 있습니다.

## boolean 하나로 묶지 않을 세 가지

첫째는 데이터와 요청입니다. 성공한 데이터가 있는 동안 다음 요청을 보낼 수 있으므로 `status: 'success'`와 `fetchStatus: 'fetching'`은 동시에 나타납니다. 백그라운드 요청이 실패하면 데이터가 남은 오류 상태도 가능합니다. 화면에서 로딩과 오류를 어떻게 표시할지는 이 두 축을 읽은 뒤에 결정해야 합니다.

둘째는 신선도와 보관입니다. `staleTime`이 지났다는 사실은 서버에 다시 확인할 수 있다는 판단에 쓰입니다. 캐시를 즉시 지우라는 명령이 아닙니다. `gcTime`은 관찰자가 없는 항목의 보관 기간을 다룹니다. 두 시간을 합치면 오래된 데이터를 먼저 보여 주면서 갱신하는 선택을 잃습니다.

셋째는 상태 변경과 알림입니다. 코어의 상태가 바뀌는 시점, Observer가 결과를 계산하는 시점, 리액트가 알림을 받아 다시 렌더하는 시점은 같지 않을 수 있습니다. `notifyManager.batch`가 등장한다고 그 안의 모든 코드가 나중에 실행되는 것도 아닙니다. 실제로 예약되는 호출이 무엇인지 7장에서 확인합니다.

## 실습은 구현의 크기보다 질문을 줄입니다

`labs/03-tanstack-query/`의 장별 테스트는 `@tanstack/query-core`와 `@tanstack/react-query` 5.104.4를 사용합니다. 테스트 이름은 본문에서 확인하려는 주장을 한국어 문장으로 적습니다. 두 요청이 공유되는지 보려면 반환된 프로미스의 참조만 비교하지 않고 실제 요청 함수가 몇 번 호출되는지 셉니다. 콜백 순서를 보려면 각 콜백이 기록한 배열을 비교합니다.

시간이 규칙인 테스트에는 가짜 타이머를 쓰고, 응답 순서는 테스트가 직접 완료하는 프로미스로 정합니다. 실제 네트워크가 우연히 빨리 끝나기를 기다리지 않습니다. 루트에서 `npx vitest run labs/03-tanstack-query`로 실습을, `npx tsc --noEmit -p tsconfig.json`으로 타입을 검사할 수 있습니다. 본문 인용은 `npm run check:links`와 `npm run check:book`, 문체는 `npm run check:style`로 확인합니다.

## 정리하면

- Query는 응답뿐 아니라 그 응답을 둘러싼 상태와 실행을 보관합니다.
- Cache는 공유할 대상을 찾고, Observer는 화면마다 그 대상을 해석합니다.
- 리액트 연결과 환경 감지는 코어의 바깥 경계에서 이루어집니다.
- 실습은 실제 패키지에 작은 입력을 주어 본문의 주장을 확인합니다.

제가 이 구조에서 배우고 싶은 것은 요청 코드를 짧게 쓰는 요령보다 서로 다른 판단을 분리하는 방법입니다. 한 객체가 모든 결정을 떠안지 않아야 기능이 늘어도 기존 의미를 지킬 수 있습니다. 첫 장에서는 그 출발점으로, Query가 왜 데이터와 요청 상태를 따로 저장하는지 읽어 보겠습니다.
