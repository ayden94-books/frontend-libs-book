# 7장. 환경의 사건을 코어의 언어로 바꾼다

이 장의 질문은 “Query가 브라우저와 타이머를 직접 다루지 않게 하려면 어디에 경계를 둘 것인가”다. 알림 예약, 가시성, 연결 상태, 타이머, 서버 환경 판단을 각각의 Manager로 분리한다. 이름이 비슷해도 이 다섯 객체의 역할은 다르다.

## Manager를 만능 전역 객체로 만들지 않는다

Query 내부에서 document.visibilityState를 읽고 window에 이벤트를 등록하며 setTimeout도 직접 부르면 작은 구현은 가능하다. 그러나 Query가 수천 개 있으면 각각 같은 브라우저 사건을 듣게 될 수 있다. 테스트에서 환경을 제어하려고 전역 객체를 여러 곳에서 덮어써야 하며, 브라우저가 아닌 환경에서 어떤 코드가 실행되는지도 추적하기 어려워진다.

관리자 계층은 외부 사건의 해석을 한곳에 둔다. FocusManager는 현재 앱을 집중된 상태로 볼지 알리고, OnlineManager는 요청을 실행할 연결 상태를 알린다. TimeoutManager는 타이머 제공자를 교체할 경계다. EnvironmentManager는 실행 환경을 서버로 취급할지 판단한다. NotifyManager는 상태 변경 알림을 언제 어떻게 예약할지 담당한다.

이 중 FocusManager와 OnlineManager는 구독 가능한 상태를 가진다. TimeoutManager는 시간의 흐름 자체를 저장하지 않고 타이머 API를 위임한다. EnvironmentManager는 요청 데이터나 온라인 여부가 아니라 서버 판정 함수를 보유한다. NotifyManager는 Query 목록을 모르며 콜백 큐만 다룬다. 역할을 구별해야 “관리자에서 모든 것을 처리한다”는 불명확한 설계를 피할 수 있다.

## batch는 상태 변경을 늦추지 않는다

알림을 묶는다는 말을 가장 먼저 정확히 해야 한다. Query가 action을 dispatch하면 state는 즉시 바뀐다. notifyManager.batch 안에 있다고 그 쓰기가 transaction 종료까지 보류되는 것은 아니다. batch가 관리하는 것은 schedule로 예약된 통지의 큐다.

`labs/03-tanstack-query/mini/notifyManager.ts`

```ts
  const schedule = (callback: () => void) => {
    if (depth > 0) {
      queue.push(callback)
    } else {
      scheduler(() => notify(callback))
    }
  }
```

batch 밖이면 scheduler에 바로 전달한다. batch 안이면 현재 queue에 넣는다. 여기서 바로 전달한다는 말도 동기 실행이라는 뜻은 아니다. 기본 scheduler는 setTimeout 0이므로 다음 예약 시점에 실행된다. schedule 자체와 callback 실행을 구분해야 한다.

batch는 중첩 깊이를 늘리고 callback을 즉시 실행한다. 종료 시 깊이를 줄여 가장 바깥 batch가 끝났을 때 큐를 예약한다. 내부 batch마다 큐를 비우면 외부 작업이 아직 끝나지 않은 상태에서 여러 번 예약할 수 있다. 깊이 카운터는 하나의 트랜잭션처럼 경계를 묶되 데이터 저장의 원자성이나 rollback까지 제공하지는 않는다.

`labs/03-tanstack-query/mini/notifyManager.ts`

```ts
    batch<T>(callback: () => T): T {
      depth++
      try {
        return callback()
      } finally {
        depth--
        if (depth === 0 && queue.length > 0) {
          const pending = queue
          queue = []
          scheduler(() => batchNotify(() => pending.forEach(notify)))
        }
      }
    },
```

finally는 장식이 아니다. callback이 throw해도 깊이를 복구하고 이미 큐에 들어간 통지를 처리해야 한다. 깊이가 잘못 남으면 이후 모든 schedule이 영원히 batch 안이라고 생각하고 큐에만 쌓일 수 있다. 또한 현재 큐를 pending으로 옮기고 새 빈 큐를 만드는 순서 덕분에 통지 중 새 schedule이 들어와도 현재 전달 목록과 다음 목록이 섞이지 않는다.

## batchCalls와 세 가지 교체 지점

batchCalls는 함수를 받아 “호출할 때 schedule하는 함수”를 반환한다. 전달받은 인자는 그 호출의 closure에 보존된다. 6장의 React 바인딩은 onStoreChange를 이 래퍼에 넣어 Observer의 동기 알림을 React 변경 신호의 예약으로 연결했다.

NotifyManager는 scheduler, notify 함수, batchNotify 함수를 구분한다. scheduler는 언제 실행할지 정한다. notify는 개별 알림을 감싸는 경계다. batchNotify는 한 큐의 실행 전체를 감싸는 경계다. 테스트에서 notify를 act로 감싸거나 다른 프레임워크가 자기 배치 함수를 넣을 수 있지만 각 함수의 시간·범위 계약은 다르다.

원본 [createNotifyManager](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/notifyManager.ts#L26-L103)는 queue와 transactions를 가진다. 기본 notifyFn과 batchNotifyFn은 callback을 그냥 실행한다. 모든 알림을 라이브러리 자체가 자동으로 하나의 React 렌더로 합친다고 단정하지 않는다. 이 계층은 통지의 예약과 묶음을 제공하고 실제 프레임워크 렌더 정책은 다른 경계와 함께 결정된다.

원본 `packages/query-core/src/notifyManager.ts` — [기본 scheduler](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/notifyManager.ts#L3-L19)

```ts
export const defaultScheduler: ScheduleFunction = systemSetTimeoutZero
```

이 함수가 timeoutManager를 사용하지 않는다는 점은 뒤에서 다시 확인한다. 같은 setTimeout처럼 보여도 짧은 통지 tick과 장기 타이머 제공자를 다른 경계로 둔 것이다.

## FocusManager의 focus는 document 가시성이다

“창 포커스 시 재요청”이라는 표현만 보고 window의 focus 이벤트를 듣는다고 기억하기 쉽다. 기준 버전 원본 [FocusManager 생성자](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/focusManager.ts#L20-L36)는 window의 visibilitychange를 듣는다. 현재 가시성을 통해 focused 값을 판단한다.

명시적으로 setFocused(boolean)을 호출하면 그 값을 우선하고, undefined로 돌리면 document.visibilityState가 hidden인지 확인한다. document가 없는 환경에서도 접근할 수 있도록 선택적 접근을 사용한다. focus라는 도메인 값과 브라우저 이벤트 하나를 일대일로 고정하지 않은 구조다.

실습 FocusManager도 같은 핵심을 구현한다. 첫 구독에서 visibilitychange listener를 등록하고 마지막 구독 해제에서 제거한다. setFocused는 테스트가 document 속성을 억지로 바꾸지 않고 환경 사건을 발생시키게 해 준다. 동일한 값을 반복 설정하면 변경 통지를 반복하지 않는다.

원본은 [setEventListener](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/focusManager.ts#L84-L96)를 제공해 이벤트 연결 자체를 교체할 수 있다. 이전 cleanup을 실행한 뒤 새 setup을 설치한다. React Native 같은 환경에서 앱 활성 상태를 같은 focused 언어로 전달할 수 있는 확장 지점이다. 미니 구현은 브라우저 기본 연결과 수동 상태 설정만 제공한다.

## OnlineManager는 네트워크 요청의 성공을 예언하지 않는다

원본 OnlineManager는 초기 온라인 상태를 true로 두고 window의 online/offline 사건을 듣는다. [원본 생성자와 구독](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/onlineManager.ts#L15-L57)을 보면 navigator.onLine을 초기값으로 읽는 코드가 없다. 이 버전의 실제 선택을 소스에서 확인해야 한다.

online이 true여도 특정 서버가 응답한다는 뜻은 아니다. 요청 실행을 시도할 수 있다는 환경 신호다. DNS, 서버 오류, 인증 실패, 응답 거부는 실제 요청 결과로 처리한다. 반대로 offline 신호에서는 기본 네트워크 정책상 새로운 요청을 잠시 기다릴 수 있다. 환경 신호와 최종 성공 여부를 혼동하지 않는다.

실습 OnlineManager는 true로 시작하고 setOnline이 변경을 알린다. 첫 listener가 붙으면 online/offline 이벤트를 등록하며 마지막 해제에서 둘 다 제거한다. 두 이벤트 중 하나만 정리하는 실수는 이후 mount에서 중복 callback을 만들 수 있으므로 cleanup에 등록과 같은 쌍을 유지한다.

원본도 custom setEventListener를 제공한다. 플랫폼별 연결 정보를 하나의 boolean으로 변환하는 것은 그 setup의 책임이다. Query는 브라우저의 이벤트 이름이나 네이티브 네트워크 API를 알 필요 없이 isOnline과 구독 결과를 사용한다.

## 환경 사건에서 Query까지

Manager가 상태를 바꾼다고 모든 Query가 자동으로 요청되는 것은 아니다. Client가 Manager를 구독해야 하고, 사건을 캐시에 전달하며, Query가 Observer의 정책을 확인해야 한다. 이 연결을 단계별로 읽는다.

첫째, Provider가 Client.mount를 호출한다. 둘째, Client는 focus와 online Manager를 구독한다. 셋째, focused 또는 online이 true인 사건이 오면 Cache의 Query들에 전달한다. 넷째, Query는 요청이 필요한 Observer를 찾아 refetch하고 일시 정지된 Retryer를 continue한다. 다섯째, Retryer는 실행 조건을 다시 확인한다.

원본 [Query.onFocus와 onOnline](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L583-L606)은 Observer 하나를 찾고 `cancelRefetch: false`로 재요청한 다음 Retryer를 계속한다. 이미 실행 중인 요청을 환경 사건마다 취소하지 않고 공유하도록 하는 선택이다. 미니 Query는 항상 inFlight를 공유하므로 같은 목적을 더 단순한 호출로 달성한다.

Client의 mount 횟수와 Manager의 listener 수는 다른 층의 참조 수다. 같은 Client를 Provider 두 개가 공유하면 Client는 Manager에 한 번만 구독한다. 다른 Client 두 개가 있으면 Manager에는 두 listener가 있지만 브라우저 이벤트는 Manager에서 한 벌만 등록한다. 전역 사건이 Query 수만큼 등록되지 않게 경계를 나눈 것이다.

## TimeoutManager가 바꾸는 것은 시간의 구현이다

gcTime이나 staleTime이 생기면 많은 타이머를 사용할 수 있다. 전역 setTimeout을 모든 위치에서 직접 부르면 제공자 교체나 테스트 제어가 어렵다. TimeoutManager는 타이머 생성과 제거를 한 쌍의 API로 위임한다.

`labs/03-tanstack-query/mini/timeoutManager.ts`

```ts
const defaultProvider: TimeoutProvider = {
  setTimeout: (callback, delay) => setTimeout(callback, delay),
  clearTimeout: (timer) => clearTimeout(timer),
}
```

래퍼 함수라는 모양이 중요하다. 모듈 로딩 시 `setTimeout: setTimeout`으로 참조를 저장하면 나중에 테스트가 전역 타이머를 교체해도 예전 함수가 남는다. 호출할 때 현재 전역 함수를 찾도록 래퍼를 두면 `vi.useFakeTimers()`가 적용된 함수로 위임할 수 있다. 원본 [defaultTimeoutProvider](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/timeoutManager.ts#L57-L78)의 주석과 코드가 이 이유를 직접 설명한다.

원본 제공자는 setInterval과 clearInterval도 지원하고, 숫자 또는 숫자로 변환 가능한 객체 타이머 ID를 받는다. [setTimeoutProvider](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/timeoutManager.ts#L125-L153)는 이미 사용한 제공자를 실행 도중 바꾸면 개발 환경에서 경고한다. 서로 다른 제공자가 같은 숫자 ID를 쓴다면 이전 제공자의 타이머를 새 제공자로 지울 수 없기 때문이다.

미니 구현은 timeout 쌍만 제공하고 실행 전 제공자를 정한다는 계약을 둔다. reset은 테스트 정리를 위한 편의다. 테스트는 자신이 만든 타이머를 정리한 뒤 제공자를 돌려놓는다. 임의 시점에 제공자를 바꿔도 기존 타이머가 자동 이전된다고 가정하지 않는다.

원본 [systemSetTimeoutZero](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/timeoutManager.ts#L258-L260)는 timeoutManager를 거치지 않고 시스템 setTimeout을 직접 부른다. 따라서 TimeoutProvider를 교체했다고 NotifyManager의 기본 통지 예약까지 바뀐다고 말할 수 없다. 통지 예약을 바꾸려면 NotifyManager.setScheduler라는 별도 진입점을 사용한다.

## EnvironmentManager는 서버 판정 정책이다

환경 판단을 `typeof window === 'undefined'`라는 상수로만 고정하면 window가 없지만 클라이언트처럼 동작해야 하는 실행 환경에서 기본 정책이 어긋날 수 있다. 기준 버전의 EnvironmentManager는 isServer 함수를 교체할 수 있게 한다.

원본 `packages/query-core/src/environmentManager.ts` — [교체 가능한 서버 판단](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/environmentManager.ts#L8-L41)

```ts
let isServerFn: IsServerValue = () => defaultIsServer
```

기본값은 utils의 isServer를 사용하며 window 부재 또는 Deno 존재를 검사한다. 이 판단은 기본 retry 수, gcTime, Observer 타이머 예약 같은 정책에 영향을 준다. 온라인 상태를 검사하는 기능도 아니고, 서버 데이터가 최신인지 검사하는 기능도 아니다.

미니 EnvironmentManager는 setIsServer와 테스트용 reset을 제공한다. 서버로 지정한 테스트에서는 새 Query의 기본 gcTime이 Infinity인지 확인한다. 여기서 서버 판정은 import 가능 여부와도 구별된다. React 어댑터를 제외한 코어가 DOM에 직접 의존하지 않더라도 환경별 기본 정책은 달라질 수 있다.

## 관리자별 테스트의 실패 의미

notifyManager 테스트는 중첩 batch 안에서 두 callback을 예약한 뒤 일부러 throw한다. batch 종료 직후에는 callback이 아직 실행되지 않았고, 가짜 시계의 0ms 예약을 처리하면 [1, 2] 순서로 실행된다. batchNotify는 한 번 불려야 한다. 예외가 큐나 depth를 망가뜨리지 않는지 증명한다.

focus 테스트는 이미 데이터가 있지만 stale인 Observer를 구독한다. refetchOnMount를 false로 두어 시작 요청과 focus 요청을 구분한다. Client를 mount하고 false에서 true로 바꾸면 요청이 한 번 시작되어야 한다. 이 조건을 빼면 마운트 요청을 focus 요청으로 착각할 수 있다.

online 테스트는 offline에서 명령형 요청을 시작하고 fetchStatus가 paused인지 확인한다. Client가 mount된 상태에서 online을 true로 바꾸면 정확히 그 대기 작업이 계속된다. 별도 sleep이나 반복 조회 없이 이미 받은 프로미스를 기다린다. provider 테스트는 설정한 schedule과 cancel이 모두 호출되는지 확인해 한쪽만 위임하는 구현을 막는다.

원본 [NotifyManager 테스트](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/__tests__/notifyManager.test.tsx#L14-L102)도 custom scheduler, 예외 시 flush, batch 함수, batchCalls 인자를 나누어 검사한다. 이들은 작은 구현이라도 경계 계약이 여러 개라는 사실을 보여 준다.

## 원본과의 차이

- 미니 Focus/Online Manager는 custom event setup 교체 API를 생략했다.
- 미니 TimeoutManager는 interval 및 범용 TimerId, 제공자 교체 경고를 구현하지 않는다.
- 미니 Client의 환경 사건 처리에는 paused mutation 재개가 없다.
- 미니 EnvironmentManager의 reset은 테스트를 위한 추가 API다. 원본 공개 API와 동일하다고 주장하지 않는다.

## 정리와 연습 문제

Manager는 외부 사건을 내부의 작은 계약으로 바꾸는 경계다. 알림 예약, 앱 가시성, 연결, 타이머 제공자, 서버 판단은 서로 다른 질문이므로 다른 객체로 둔다. Query는 환경 API를 직접 추적하지 않고 사건과 조건만 소비한다.

1. NotifyManager scheduler를 직접 보유한 callback 배열로 바꾸어 시간 없이 flush 순서를 확인한다. callback을 모으는 제공자와 실제 실행을 분리하면 된다.
2. 같은 Client를 두 번 mount하고 한 번만 unmount했을 때 focus 사건이 여전히 전달되는지 검사한다. 마지막 unmount 후에는 전달되지 않아야 한다.
3. FocusManager에 custom setup을 추가한다. 새 setup을 설치하기 전에 이전 cleanup을 호출하고 마지막 구독 해제에서도 정리하는 계약을 테스트한다.
