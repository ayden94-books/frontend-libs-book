> 기준 버전: TanStack Query 5.104.4
> 소스: `TanStack/query` 태그 `@tanstack/react-query@5.104.4` (`12199722dc3f7443b7bbb575611dce59cfd08534`)

# 3부. 서버의 데이터를 내 화면에 빌려 놓는 방법

서버에서 받은 배열을 `useState`에 넣는 일은 어렵지 않다. 어려운 일은 그 배열에 관한 질문에 계속 답하는 것이다. 언제 받은 배열인가. 다른 화면도 같은 배열을 보고 있는가. 요청을 이미 보냈는데 같은 요청을 다시 보내도 되는가. 사용자가 화면을 떠났을 때 요청을 취소해야 하는가. 다시 돌아왔을 때 남겨 둔 배열을 보여 줘도 되는가. 수정 요청이 실패하면 무엇을 되돌려야 하는가.

이 부는 그 질문을 함수 하나씩 분리하면서 작은 쿼리 라이브러리를 만든다. 출발점은 React 컴포넌트의 effect다. 도착점은 캐시(cache), 관찰자(observer), 재시도(retry), 가비지 수집(garbage collection), 변이(mutation), 하이드레이션(hydration)이 함께 작동하는 미니 구현이다. 여기서 변이는 서버에 변경을 요청하는 명령을 뜻하며, 자바스크립트 객체를 제자리에서 수정한다는 뜻과 구분한다.

## 하나의 구현을 따라가는 읽기 순서

실습 코어는 `labs/03-tanstack-query/mini/`에 모인다. 각 장의 디렉터리는 그 장에서 새로 확인하는 동작의 테스트를 담는다. 장마다 별도의 Query를 만드는 방식이 아니다. 3장에서 만든 Query가 4장의 Retryer를 호출하고, 5장의 Observer가 같은 Query를 관찰한다. 9장의 낙관적 갱신도 3장에서 만든 캐시에 값을 쓰며, 12장의 복원도 같은 캐시를 채운다.

| 장 | 질문 | 이어서 읽을 실습 |
| --- | --- | --- |
| 1 | effect만으로 공유 데이터를 관리할 수 있는가 | `01-server-state/` |
| 2 | 구독의 수명을 누가 책임지는가 | `mini/subscribable.ts` |
| 3 | 같은 요청을 어떻게 같은 것으로 식별하는가 | `mini/utils.ts`, `queryCache.ts`, `query.ts` |
| 4 | 진행 중인 일을 공유하면서 실패와 취소를 다루는가 | `mini/retryer.ts` |
| 5 | 같은 데이터를 보는 화면마다 정책이 달라도 되는가 | `mini/queryObserver.ts` |
| 6 | 코어의 상태를 React 렌더에 어떻게 연결하는가 | `mini/useBaseQuery.ts` |
| 7 | 브라우저의 시간·가시성·연결 상태를 어떻게 전달하는가 | `mini/*Manager.ts` |
| 8 | 아무도 보지 않는 데이터를 언제 지우는가 | `mini/removable.ts` |
| 9 | 변경 명령과 캐시 갱신의 순서를 어떻게 정하는가 | `mini/mutation*.ts` |
| 10 | 여러 페이지를 하나의 쿼리로 다룰 수 있는가 | `mini/infiniteQuery*.ts` |
| 11 | 로딩과 오류를 반환하지 않고 던지면 무엇이 달라지는가 | `mini/suspense.ts`, `useSuspenseQuery.ts` |
| 12 | 다른 실행 환경으로 캐시를 어떻게 전달하는가 | `mini/hydration.ts`, `HydrationBoundary.tsx` |

저장소에는 최종 통합 형태의 실습을 제공한다. 본문은 각 파일의 책임을 도입 순서로 설명한다. 아직 설명하지 않은 import를 만나면 그 모듈의 자세한 구현까지 외울 필요는 없다. 예를 들어 처음 읽는 `query.ts`의 `notifyManager.batch`는 상태를 바꾼 뒤 구독자에게 알리는 경계다. 그 경계가 어떻게 예약과 중첩을 처리하는지는 7장에서 다룬다. 반대로 본문에 나온 코드를 복사해 다시 실행할 때는 그 블록 위의 실습 경로를 기준으로 파일 전체를 확인한다.

## 소스 지도

이 책은 TanStack Query 5.104.4를 기준으로 한다. 코어와 React 어댑터를 섞지 않고 읽는다. 코어의 `QueryClient`는 캐시와 기본 옵션을 보유하고, `QueryCache`는 해시별 Query를 관리한다. `QueryObserver`는 특정 옵션으로 Query를 관찰해 화면이 사용할 결과를 만든다. React의 `useBaseQuery`는 그 관찰자를 `useSyncExternalStore`에 연결한다.

원본 읽기의 입구는 다음 네 곳이다.

- [`packages/query-core/src/queryClient.ts`의 Client 구성](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryClient.ts#L78-L137)
- [`packages/query-core/src/queryCache.ts`의 build](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryCache.ts#L140-L204)
- [`packages/query-core/src/queryObserver.ts`의 구독 시작](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L113-L135)
- [`packages/react-query/src/useBaseQuery.ts`의 React 연결](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/useBaseQuery.ts#L85-L148)

이 구조에서 React Context는 쿼리의 매 상태 변경을 전달하는 통로가 아니다. Context는 Client를 찾게 해 준다. 데이터 변경의 통로는 Query에서 Observer를 거쳐 외부 스토어 구독으로 이어진다. 이 차이를 이해하면 Provider에 넣은 값은 같은데 왜 화면은 다시 렌더되는지 설명할 수 있다.

## 이 부에서 지킬 세 가지 구분

첫째, 데이터의 상태와 요청의 상태를 구분한다. 캐시 데이터가 있다는 사실과 네트워크 요청이 진행 중이라는 사실은 동시에 참일 수 있다. 따라서 `success`와 `fetching`은 모순이 아니다. 요청이 실패해도 이전 데이터가 남을 수 있다. 이를 boolean 하나로 압축하면 화면이 불필요하게 비거나 백그라운드 오류를 숨기게 된다.

둘째, 신선도와 보관 수명을 구분한다. `staleTime`은 관찰자가 기존 데이터를 자동 재요청의 대상으로 판단하는 시간 정책이다. `gcTime`은 쓰이지 않는 캐시 항목을 얼마나 보관할지 정한다. 오래되었다고 즉시 지우지 않으며, 보관 중이라고 신선하다고 판정하지 않는다. 이 두 시간이 독립적이어야 뒤로 가기에서 즉시 이전 데이터를 보여 주면서 필요하면 갱신할 수 있다.

셋째, 공유되는 사실과 관찰자별 해석을 구분한다. 응답 데이터와 요청의 진행 상태는 Query에 있다. `select` 결과와 읽은 속성 목록, 구독자의 신선도 정책은 Observer에 있다. 같은 쿼리에 한 화면은 상세 객체가 필요하고 다른 화면은 항목 개수만 필요하더라도 캐시를 두 벌 만들 필요가 없다.

## 테스트를 읽는 방법

실습에서는 응답 시간을 임의로 늦추는 실제 네트워크를 사용하지 않는다. `deferred`가 만드는 프로미스는 테스트가 직접 완료하거나 거부한다. 이전 요청을 나중에 완료하는 경쟁 조건(race condition)을 우연에 맡기지 않고 재현할 수 있다. 시간 자체가 규칙인 `staleTime`, `gcTime`, 재시도 지연은 `vi.useFakeTimers()`로 확인한다.

루트에서 다음 명령을 실행한다.

```sh
npx vitest run labs/03-tanstack-query
npx tsc --noEmit -p tsconfig.json
```

키 해시, 부분 일치, 진행 중 요청 중복 제거, 시간 기반 stale 판정은 설치된 `@tanstack/query-core`에도 같은 입력을 준다. 비교 테스트의 의미는 미니 구현이 원본의 모든 기능을 제공한다는 것이 아니다. 그 테스트가 다루는 좁은 계약을 같은 것으로 유지한다는 뜻이다. 재시도와 취소, React 렌더, 변이 콜백, 무한 페이지, 복원은 각각 독립적인 행동 테스트로 확인한다.

테스트를 바꿀 때는 단언을 지우는 대신 질문을 좁힌다. 데이터가 같은가를 확인하는 테스트로 프로미스 객체도 같은가를 대신 증명할 수는 없다. 반대로 두 프로미스 객체가 다르다는 이유만으로 네트워크 중복 제거가 실패했다고 판단해서도 안 된다. 원본 `Query.fetch`는 async 함수이므로 호출자가 받는 래퍼와 내부 Retryer 프로미스의 참조를 구분해야 한다.

## 학습용 구현의 경계

실습은 공개 API 호환 패키지가 아니다. 일반 JSON 형태의 키, 숫자 또는 `'static'` staleTime, 명시적 취소, 숫자·boolean 재시도, 앞으로 진행하는 페이지, 단순한 성공·오류 콜백을 중심으로 한다. 구조적 공유(structural sharing), 함수형 옵션 전반, 네트워크 모드 전체, 변이 scope 직렬화, 변이의 자동 GC와 복원, 역방향 페이지, 프레임워크별 스트리밍 전송 계층은 구현하지 않는다.

특히 미니 React 어댑터는 키마다 Observer를 다시 만든다. 원본은 하나의 Observer가 키를 바꾸며 동작한다. 미니 변이는 콜백 자체가 실패하지 않는 계약으로 단순화하며, 원본의 오류 콜백 격리와 같은 모든 예외 분기를 재현하지 않는다. pending 프로미스를 담은 탈수 결과를 제공하더라도 그것을 `JSON.stringify`로 다른 프로세스에 보낼 수 있다는 뜻은 아니다. 이 차이는 해당 장에서 동작 순서와 함께 다시 밝힌다.

이 부를 마치면 Query가 큰 객체라는 사실보다, 어떤 결정을 어느 계층에 두어야 하는지를 설명할 수 있어야 한다. 서버 응답의 사실은 Query, 화면의 선택은 Observer, React 수명은 어댑터, 외부 사건은 Manager에 둔다. 이후 원본의 추가 옵션을 읽을 때도 새 옵션이 이 책임 중 어디에 속하는지 먼저 찾으면 된다.

## 시작 전 연습

1. 앱의 상태 세 개를 골라 최종 소유자가 브라우저인지 서버인지 적는다. 화면에 표시되는 위치가 아니라 값의 권위가 어디에 있는지를 기준으로 한다.
2. 데이터가 있으면서 요청도 진행 중인 화면을 그린다. 기존 목록을 유지하고 별도의 갱신 표시를 붙이는 방향으로 생각한다.
3. 두 컴포넌트가 같은 데이터를 요구하는 상황에서 무엇을 공유해야 할지 적는다. 완료된 값뿐 아니라 진행 중 작업과 오류·갱신 시각까지 포함한다.
