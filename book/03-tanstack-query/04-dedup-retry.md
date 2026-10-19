# 4장. 진행 중인 작업을 공유하고 실패를 다시 시도한다

이 장의 질문은 “같은 Query를 찾았다는 사실만으로 요청도 한 번만 실행되는가”다. Query에 진행 중 프로미스를 붙이고, 재시도·지연·취소를 Retryer로 분리한다. 실패를 최종 상태로 만드는 시점과 한 번의 시도가 실패한 시점을 구별하는 것이 목표다.

## 완료된 값만 저장하면 늦다

캐시가 비어 있을 때 소비자 A와 B가 같은 key를 요청한다고 하자. A가 캐시를 읽으면 값이 없다. 요청을 시작한다. B도 곧 캐시를 읽고 값이 없으므로 요청을 시작한다. 두 요청이 성공한 뒤 같은 값을 저장하더라도 중복 요청은 이미 발생했다.

해결하려면 성공 결과가 나오기 전에 공유할 대상을 저장해야 한다. 이 대상이 진행 중 프로미스다. 프로미스는 미래의 성공 값 또는 오류를 기다릴 수 있는 객체다. Query가 이를 보유하면 뒤에 들어온 호출자는 새로운 queryFn을 실행하는 대신 현재 작업을 기다린다. 데이터의 공유뿐 아니라 아직 데이터가 없는 시간도 공유하게 된다.

미니 Query의 fetch는 시작 부분에서 현재 inFlight를 확인한다.

`labs/03-tanstack-query/mini/query.ts`

```ts
  fetch(initialPromise?: Promise<T>): Promise<T> {
    if (this.inFlight) { return this.inFlight }
    const controller = new AbortController()
    this.revertState = this.state
```

이 메서드를 의도적으로 async로 선언하지 않았다. 미니 구현에서는 두 호출자가 정확히 같은 inFlight 참조를 받는 계약을 보여 주기 위해서다. 내부의 실제 실행은 프로미스 연쇄로 이루어진다. fetch를 async로 선언하고 같은 프로미스를 return하더라도 작업 자체는 공유할 수 있지만 호출자가 보는 프로미스 참조가 같다고 보장되는 것은 아니다.

원본은 이 차이를 보여 주는 좋은 사례다. [Query.fetch](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L703-L731)는 async 메서드이고, 진행 중인 경우 Retryer의 promise를 반환한다. 그래서 원본과의 중복 제거 비교 테스트는 반환 객체의 `===`보다 queryFn 실행 횟수와 결과를 확인한다. “한 작업을 기다린다”와 “래퍼 프로미스 참조가 같다”를 다른 계약으로 적어야 한다.

## 실행 단위를 Retryer로 분리한다

Query가 모든 재시도 로직을 가지면 상태 저장, Observer 통지, 네트워크 실행, 지연, 취소가 한 메서드에 섞인다. 재시도는 Mutation에도 필요하므로 별도의 실행기로 분리한다. Retryer는 함수를 실행하고, 실패 시 정책에 따라 다시 실행하며, 최종 결과를 하나의 프로미스로 제공한다.

Query는 Retryer에 fn과 사건 콜백을 전달한다. onFail은 재시도 중 실패 횟수를 기록하고, onPause는 fetchStatus를 paused로, onContinue는 fetching으로 바꾼다. onCancel은 AbortController를 중단한다. Retryer는 QueryState의 구조를 알지 못하며 Query는 타이머 루프의 세부 구현을 알 필요가 없다.

실습 Retryer의 promise는 생성 시 한 번 만들어진다. start를 호출할 때 새 프로미스를 만드는 것이 아니다. 여러 번 start를 부르더라도 첫 실행만 시작하도록 started를 둔다. settled는 성공·실패·취소 이후 추가 완료가 반영되지 않게 한다. 네트워크 요청은 취소 뒤에도 어떤 콜백을 실행할 수 있으므로 완료 경계에 이 확인이 필요하다.

queryFn은 프로미스를 반환할 수도 있고 즉시 값을 반환하거나 동기적으로 throw할 수도 있다. 원본 [Retryer 실행 루프](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/retryer.ts#L225-L297)는 동기 throw를 거부된 프로미스처럼 다룬다. 미니 구현도 try/catch로 함수 호출을 감싸고 Promise.resolve를 통해 이후 처리를 같은 경로로 모은다. 그 결과 동기 값을 반환해도 Query는 fetch 상태를 거쳐 성공으로 이동한다.

## 재시도 횟수와 시도 횟수

`retry: 2`를 “총 두 번 호출”로 해석하면 off-by-one 오류가 생긴다. 첫 실행은 재시도가 아니다. 첫 실행이 실패한 뒤 최대 두 번을 더 시도한다. 따라서 계속 실패한다면 queryFn은 총 세 번 호출된다. Retryer의 failureCount가 어느 시점의 수인지 명확히 해야 이 규칙을 정확히 구현할 수 있다.

실습은 실패했을 때 먼저 현재 failures로 허용 여부와 지연을 계산한다. 재시도가 허용되면 failures를 증가시키고 onFail에 증가된 횟수를 전달한다. 첫 실패 직후 지연 함수의 인자는 0이고, onFail의 인자는 1이 된다. 같은 이름의 숫자라도 정책 계산에 쓰는 시점과 표시하는 시점이 다르다.

`labs/03-tanstack-query/mini/retryer.ts`

```ts
export const defaultRetryDelay = (failureCount: number) =>
  Math.min(1000 * 2 ** failureCount, 30_000)
```

첫 지연은 1000ms, 다음은 2000ms, 다음은 4000ms다. 계속 증가하더라도 30000ms를 넘지 않는다. 이 상한은 성공을 보장하지 않는다. 실패한 서비스를 즉시 같은 속도로 계속 두드리지 않도록 시도 간격을 늘리는 정책이다.

원본 `packages/query-core/src/retryer.ts` — [기본 지연 함수](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/retryer.ts#L87-L89)

```ts
function defaultRetryDelay(failureCount: number) {
  return Math.min(1000 * 2 ** failureCount, 30000)
}
```

기준 버전의 원본은 retry 옵션으로 숫자, boolean, 판단 함수를 받는다. 미니 구현은 숫자와 boolean만 지원한다. 원본은 기본 재시도 수를 서버 환경에서는 0, 그 밖에서는 3으로 선택한다. 이 기본값은 모든 상위 API가 무조건 세 번 재시도한다는 뜻이 아니다. 예를 들어 명령형 Client 요청 경로에서는 기본 retry를 false로 설정할 수 있다. 실습의 fetchQuery도 명시하지 않은 retry를 false로 둔다.

## 선택적 콜백에 상태 변경을 숨기지 않는다

미니 구현에서 실패 횟수 증가는 콜백 호출과 분리되어 있다.

`labs/03-tanstack-query/mini/retryer.ts`

```ts
      failures++
      config.onFail?.(failures, error)
      timer = timeoutManager.setTimeout(() => gate(true), delay)
```

선택적 콜백을 호출하면서 인자 위치에서만 failures를 증가시키면 콜백이 없을 때 그 인자 자체가 평가되지 않는다. 그러면 재시도 한도가 끝나지 않거나 모든 지연이 첫 번째 지연처럼 계산될 수 있다. 이 예제에서 실패 횟수는 실행기의 필수 상태이고 onFail은 선택적인 관찰 통로다. 필수 상태 변경이 관찰자의 존재에 의존해서는 안 된다.

이 원칙은 Query의 notification이나 Mutation의 lifecycle callback에도 적용할 수 있다. 구독자가 없어도 작업의 상태는 올바르게 변해야 한다. 관찰이 없다는 사실과 작업이 없다는 사실을 혼동하지 않는 것이다.

## 지연 후에도 실행 조건을 다시 본다

타이머가 끝났다고 항상 다음 네트워크 요청을 시작할 수 있는 것은 아니다. 기다리는 사이 연결이 끊겼거나 탭이 보이지 않게 되었을 수 있다. 미니 Retryer는 최초 시작에서는 온라인 상태를 확인하고, 재시도에서는 온라인 상태와 focus 상태를 함께 확인한다. 조건을 만족하지 못하면 resume 함수를 보유하고 onPause를 알린다.

continue는 무조건 실행하라는 명령이 아니다. 보유한 resume이 조건을 다시 검사하고 실행 가능할 때만 진행한다. 같은 이벤트가 여러 번 와도 resume을 비운 뒤 실행하므로 같은 시도를 중복 시작하지 않는다. QueryClient가 온라인·포커스 사건을 전달하는 경로는 7장에서 연결한다.

원본 [canStart와 canContinue](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/retryer.ts#L184-L225)는 networkMode 및 canRun까지 포함한다. 최초 시작은 focus에 의존하지 않지만 재시도 계속하기는 focus를 본다는 구분이 있다. Mutation의 scope 대기열도 canRun이라는 실행 조건으로 같은 Retryer에 연결된다. 미니 구현에는 scope와 networkMode 전체를 넣지 않는다.

중요한 것은 paused를 오류로 표현하지 않는다는 점이다. 실행하고 싶지만 환경 조건을 기다리는 상태와 실행했으나 실패한 상태는 다르다. QueryState에 별도의 fetchStatus가 필요한 이유가 다시 드러난다.

## 취소에는 두 개의 대상이 있다

사용자가 화면을 떠났다고 자바스크립트 Promise 자체에 `cancel()`이 생기는 것은 아니다. 우리가 취소할 수 있는 것은 두 가지다. 하나는 라이브러리 실행기의 결과 처리다. 또 하나는 전송 계층이 지원하는 실제 요청이다. 실행기만 취소하면 결과는 무시할 수 있지만 브라우저의 요청은 계속 갈 수 있다. AbortSignal을 전송 함수에 넘겨야 요청 계층도 중단 신호를 받는다.

미니 Query는 fetch마다 새 AbortController를 만든다. queryFn 문맥에 signal을 넣고, Retryer.cancel에서 onCancel을 통해 controller.abort를 호출한다. fake fetcher는 signal의 abort 사건을 듣고 대기 중 프로미스를 거부한다. 한편 Retryer의 공개 promise는 CancelledError로 거부된다. 전송의 abort 오류와 라이브러리의 취소 분류가 같은 객체일 필요는 없다.

`labs/03-tanstack-query/mini/retryer.ts`

```ts
    cancel() {
      if (!settled) {
        timeoutManager.clearTimeout(timer)
        resume = undefined
        fail(new CancelledError())
        config.onCancel?.()
      }
    },
```

취소 시 지연 타이머도 제거한다. 네트워크만 중단하고 재시도 타이머를 남기면 나중에 요청이 다시 시작될 수 있다. resume을 비우는 것도 같은 이유다. 작업의 가능한 다음 진입점을 함께 닫아야 취소가 완료된다.

Query는 요청 시작 전의 상태를 revertState로 보유한다. 취소를 잡으면 그 상태로 되돌리고 fetchStatus를 idle로 둔다. 진행 중 화면을 취소했다고 사용자에게 일반 서버 오류를 보여 주는 대신, 요청 전 데이터로 돌아가게 만드는 정책이다. 실습에서는 fetch 호출자가 받은 프로미스는 CancelledError로 거부된다. `cancel()` 메서드가 반환하는 프로미스는 취소 처리가 끝났음을 기다리는 용도이므로 내부 거부를 소비한다.

## 원본의 취소는 더 세밀하다

원본 [CancelledError](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/retryer.ts#L120-L129)는 revert와 silent 옵션을 갖는다. Query.fetch의 [취소 처리](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L889-L931)는 silent이면 교체된 새 요청의 프로미스를 이어 기다리고, revert이며 데이터가 남아 있으면 복원된 데이터로 fetch를 해결할 수 있다. 데이터가 없는 초기 요청의 취소와 기존 데이터를 가진 갱신의 취소를 구분한다.

원본은 signal을 getter로 제공하며 실제로 읽었는지도 기록한다. [마지막 Observer 제거](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L629-L658) 때 전송이 signal을 소비했다면 취소·복원하고, 소비하지 않았다면 현재 요청은 완료되어 캐시에 남을 수 있도록 두면서 추가 retry만 막는 경로가 있다. 소비자가 사라졌다고 모든 요청이 항상 중단된다고 설명하면 이 분기를 놓친다.

미니 구현은 자동 unmount 취소를 넣지 않았다. key A에서 B로 바뀐 뒤 A가 완료되면 A의 캐시를 채울 수 있다. 명시적인 cancelQueries는 언제나 실행기와 signal을 취소한다. consume-aware 자동 취소까지 추가하려면 읽음 추적, 마지막 Observer, paused 초기 상태를 함께 다루어야 한다.

## 결정적 테스트를 읽는다

첫 테스트는 하나의 deferred를 반환하는 queryFn을 만든 뒤 fetch를 두 번 부른다. 두 반환값이 같은 참조인지 확인하고 deferred를 완료한다. 두 호출이 모두 7로 끝나며 queryFn은 한 번 호출되어야 한다. 다음 비교 테스트는 미니와 설치된 원본에 각각 두 번 요청하고 둘 다 한 작업만 실행하는지 확인한다. 원본 wrapper 프로미스의 동일성은 주장하지 않는다.

재시도 테스트는 가짜 시계로 999ms, 1ms, 1999ms, 1ms를 진행한다. 첫 경계 직전에는 호출 수가 1이고 1000ms에서 2가 된다. 다음 경계 직전에는 2이고 3000ms에서 3이 된다. 마지막 성공 프로미스를 직접 기다려 최종 결과를 확인한다. 원본 [Retryer 테스트](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/__tests__/retryer.test.tsx#L31-L118)도 재시도 한도와 상한 지연, 취소 분류를 나누어 검증한다.

취소 테스트는 fetch 직후 거부를 받을 기대를 미리 등록한다. 그 다음 cancel을 호출하고 signal.aborted와 복원된 상태를 확인한다. 취소 중 발생한 거부를 나중에야 처리하면 테스트 실행기가 처리되지 않은 거부로 보고할 수 있다. 비동기 실패 검증은 실패를 일으키기 전에 기다릴 경로를 준비하는 것이 안전하다.

## 원본과의 차이

- 미니 Query는 진행 중 작업을 항상 공유한다. cancelRefetch를 통한 조용한 교체는 구현하지 않는다.
- 미니 취소는 이전 데이터를 복원해도 fetch 프로미스를 거부한다. 원본의 revert 경로는 기존 데이터로 해결될 수 있다.
- signal 소비 추적, cancelRetry/continueRetry, networkMode, 함수형 retry는 생략했다.
- 미니 지연 타이머는 취소 시 직접 제거한다. 원본의 대기 프로미스 및 일시 정지 루프와 내부 자원 표현이 다르다.

## 정리와 연습 문제

중복 제거는 Query의 정체성을 재사용한 다음 진행 중 작업까지 저장할 때 완성된다. Retryer는 한 번의 시도와 전체 작업을 나누며, 최종 오류는 재시도 정책이 끝난 뒤 결정한다. 취소는 실행기의 완료 경로와 전송의 AbortSignal을 함께 닫는 일이다.

1. `retry: 2`에서 세 번 모두 실패하는 테스트를 추가한다. 호출 수 3과 최종 오류가 같은 원인임을 확인한다.
2. queryFn이 동기 throw한 뒤 다음 시도에서 값을 반환하도록 바꿔 본다. 동기·비동기 실패가 같은 정책을 지나는지 검사한다.
3. cancelRetry를 추가하라. 현재 요청을 중단하지 않으면서 다음 시도만 막아야 한다. cancel과 같은 플래그로 합치지 않는 것이 해답 방향이다.
