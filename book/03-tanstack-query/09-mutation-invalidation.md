# 9장. 변경 명령과 낙관적 갱신의 순서를 만든다

이 장의 질문은 “서버를 바꾸는 요청과 화면의 캐시를 어떻게 조정할 것인가”다. Mutation, MutationCache, MutationObserver를 만들고 callback 순서와 인자를 검증한다. 성공하기 전에 화면을 먼저 바꾸는 낙관적 갱신(optimistic update)과 실패 시 되돌리기(rollback)를 같은 QueryCache 위에서 실행한다.

## 조회의 공유 규칙을 변경 명령에 그대로 적용하지 않는다

같은 목록을 동시에 읽는 두 요청은 하나의 결과를 공유해도 자연스럽다. 같은 금액을 두 번 이체하거나 같은 항목을 두 번 추가하는 명령은 그렇지 않다. 호출 두 번이 두 번의 의도를 뜻할 수 있다. mutationKey가 같다는 이유만으로 두 명령을 하나로 합치면 사용자의 요청을 누락할 수 있다.

따라서 QueryCache는 해시별로 하나의 Query를 재사용하지만 MutationCache.build는 호출마다 새 Mutation을 만든다. mutationKey는 분류와 기본 옵션, 필터 등에 사용할 수 있으나 Query의 key와 같은 “동일 작업의 자동 공유” 계약은 아니다. 이 차이를 클래스 이름의 대칭만 보고 놓치지 않아야 한다.

원본 [MutationCache.build](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/mutationCache.ts#L143-L164)는 증가하는 mutationId로 새 Mutation을 만들고 보관한다. 원본에는 같은 scope의 명령을 직렬 실행하는 [canRun](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/mutationCache.ts#L214-L232)도 있지만, 직렬화는 중복 제거와 다르다. 두 명령을 모두 실행하되 순서를 제한한다.

## 하나의 실행과 하나의 관찰자를 구분한다

Mutation은 한 실행의 variables, data, error, status, onMutate 결과를 보유한다. MutationObserver는 현재 관심 있는 Mutation을 가리키며 결과와 per-call callback을 연결한다. 같은 Observer에서 mutate를 다시 부르면 새 Mutation으로 관찰 대상을 바꾼다. 이전 Mutation의 실행 자체는 계속될 수 있다.

미니 MutationObserver는 이전 구독을 해제하고 새 실행에 구독한다. 그 덕분에 이전 명령이 나중에 완료되어도 현재 Observer의 화면 결과를 이전 명령으로 바꾸지 않는다. 그러나 이전 Mutation 자체에 정의된 옵션 callback은 여전히 실행된다. 화면 관찰 수명과 작업 수명이 분리되어 있기 때문이다.

reset도 같은 관점으로 읽는다. 원본 [MutationObserver.reset](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/mutationObserver.ts#L188-L195)는 현재 Mutation에서 Observer를 분리하고 관찰 결과를 초기화한다. 서버에서 이미 시작한 명령을 취소하는 API가 아니다. 미니 reset은 참조와 구독을 제거하는 핵심만 구현하며 원본처럼 완전한 idle 결과와 통지를 제공하지는 않는다.

## 두 가지 context를 분리해 부른다

callback 인자를 읽기 전에 이름을 정리하자. onMutate가 반환한 값은 낙관적 갱신을 되돌리는 데 필요한 스냅샷일 수 있다. 원본 MutationState에서는 이 값이 context 필드에 저장된다. 하지만 query/mutation 함수에 전달하는 실행 문맥에도 context라는 이름이 쓰인다.

기준 버전의 MutationFunctionContext는 Client, meta, mutationKey를 포함하는 별도의 객체다. onMutate 반환값과 같은 것이 아니다. 본문에서는 전자를 “onMutate 결과” 또는 rollback 자료라고 부르고, 후자를 “실행 문맥”이라고 부른다.

`labs/03-tanstack-query/mini/mutation.ts`

```ts
export type MutationContext = { client: QueryClient; mutationKey?: QueryKey; meta?: unknown }
```

미니 Mutation은 생성 시 실행 문맥을 만들고 모든 옵션 callback에 같은 형태를 전달한다. onMutate 결과는 state.context에 저장해 성공·오류·종료 callback에 별도의 인자로 전달한다. 타입 수준에서 두 대상을 분리하면 callback 인자 순서를 실수하기 어렵다.

## 실제 callback 순서

원본의 실행 본문을 기준으로 순서를 적는다. 문서의 한 문장 요약보다 await가 있는 실제 줄을 따라가야 한다.

원본 [Mutation.execute](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/mutation.ts#L301-L462)는 신규 실행에서 다음 순서를 따른다.

| 단계 | 실행 | 기다리는가 |
| --- | --- | --- |
| 준비 | pending 상태 기록 | 동기 |
| 사전 처리 1 | MutationCache의 onMutate | await |
| 사전 처리 2 | 옵션의 onMutate | await, 반환값 저장 |
| 실행 | Retryer를 통한 mutationFn | await |
| 성공 1 | Cache onSuccess | await |
| 성공 2 | 옵션 onSuccess | await |
| 종료 1 | Cache onSettled | await |
| 종료 2 | 옵션 onSettled | await |
| 상태 확정 | success dispatch | 동기 |
| Observer | per-call onSuccess, onSettled | 반환 프로미스를 await하지 않음 |
| 통지 | Observer listener | 동기 통지 경계 |

“전역 callback을 모두 실행한 다음 로컬 callback을 실행한다”는 요약은 틀리다. 성공 경로는 cache success, option success, cache settled, option settled의 교차 순서다. 사전 처리는 cache mutate 다음 option mutate다. 이 순서는 낙관적 업데이트와 후속 invalidation을 배치할 때 관찰 가능한 차이를 만든다.

미니 Mutation의 성공 경로는 같은 핵심 순서를 유지한다.

`labs/03-tanstack-query/mini/mutation.ts`

```ts
      await this.cache.config.onMutate?.(variables, this, context)
      this.update({ context: await this.options.onMutate?.(variables, context) })
      const data = await this.options.mutationFn(variables, context)
      await this.cache.config.onSuccess?.(data, variables, this.state.context, this, context)
      await this.options.onSuccess?.(data, variables, this.state.context, context)
      await this.cache.config.onSettled?.(data, null, variables, this.state.context, this, context)
      await this.options.onSettled?.(data, null, variables, this.state.context, context)
      this.update({ status: 'success', data })
      return data
```

미니는 Mutation의 Retryer와 네트워크 대기열을 생략해 mutationFn을 직접 await한다. 조회에서 만든 Retryer를 Mutation에도 연결하는 확장은 가능하지만 이 장에서는 callback 순서와 캐시 조정에 초점을 맞춘다. 원본의 mutation retry 기본값은 0이며 query의 기본 재시도 정책을 그대로 가져오지 않는다.

## 인자 순서를 표로 고정한다

옵션 callback과 Cache callback의 인자는 거의 같아 보여도 Mutation 객체가 추가되는 위치가 다르다. 실행 문맥은 마지막 인자다.

| callback | 옵션의 인자 | Cache의 인자 |
| --- | --- | --- |
| onMutate | variables, 실행 문맥 | variables, Mutation, 실행 문맥 |
| onSuccess | data, variables, onMutate 결과, 실행 문맥 | data, variables, onMutate 결과, Mutation, 실행 문맥 |
| onError | error, variables, onMutate 결과, 실행 문맥 | error, variables, onMutate 결과, Mutation, 실행 문맥 |
| onSettled | data 또는 undefined, error 또는 null, variables, onMutate 결과, 실행 문맥 | 앞의 네 값, Mutation, 실행 문맥 |

원본 [MutationCacheConfig](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/mutationCache.ts#L24-L56)와 [execute의 호출부](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/mutation.ts#L341-L450)를 대조하면 표를 확인할 수 있다. Cache의 onMutate 반환값은 rollback 자료로 저장하지 않는다. 옵션 onMutate의 반환값이 state.context에 저장된다.

per-call callback은 mutate 호출의 두 번째 인자로 전달한 callback이다. 성공·오류·종료 인자의 모양은 옵션 callback과 같고 onMutate는 없다. 원본 MutationObserver는 결과가 확정된 뒤 이 callback들을 실행하고 그 다음 listener에게 알린다. 옵션 callback의 Promise를 기다리는 계약과 달리 per-call callback 반환값을 기다리지 않는다.

## 실패 경로와 callback 자체의 오류

mutationFn이 실패하면 Cache onError, 옵션 onError, Cache onSettled, 옵션 onSettled 순서로 진행한 뒤 error 상태를 기록하고 원래 오류를 다시 던진다. onSettled의 data는 undefined, error는 실패 원인이다. onMutate가 실패한 경우에는 mutationFn이 실행되기 전에 같은 실패 경로로 들어갈 수 있으며 onMutate 결과가 없을 수 있다.

성공 callback 자체가 throw하거나 거부되면 원본 execute의 큰 try/catch에서 오류 경로로 이동한다. “서버가 성공했으니 Mutation도 항상 success다”라는 가정은 callback을 await한다는 계약과 맞지 않는다. 후속 처리의 성공까지 하나의 실행 완료로 보는 것이다.

원본은 오류 처리 callback 각각을 try/catch로 분리한다. 하나가 throw해도 다음 오류 callback을 실행하고 원래 실행 오류를 유지하려는 구조다. 다만 잡힌 callback 오류를 `void Promise.reject(e)`로 별도 거부로 드러내므로 “callback 오류를 조용히 무시한다”라고 설명하면 안 된다. 원본 [오류 callback 보호](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/mutation.ts#L401-L454)를 직접 읽어 이 차이를 확인한다.

미니 구현은 오류 callback이 정상 종료한다는 제한을 둔다. callback 자체가 실패하는 모든 분기를 재현하지 않으며 그런 오류를 원본과 동일하게 분류한다고 주장하지 않는다. 따라서 미니 실습의 rollback callback은 단순한 캐시 쓰기와 invalidation으로 구성하고, 실패를 추가로 만드는 임의 작업을 넣지 않는다.

## pending은 네트워크가 끝났다고 끝나지 않는다

onSuccess에서 invalidation을 반환하고 그 재요청을 기다리면 Mutation은 그동안 pending이다. success dispatch가 모든 awaited callback 뒤에 있기 때문이다. 저장 버튼의 비활성화를 mutation pending에 연결하면 서버 변경뿐 아니라 후속 화면 동기화까지 기다릴 수 있다.

이를 확인하는 실습 테스트는 onSuccess 안에서 “진입했다”는 deferred를 완료하고 다른 deferred를 반환한다. mutationFn은 이미 1을 반환했지만 callback 종료 프로미스를 완료하기 전까지 Observer 상태는 pending이어야 한다. 타이머로 대충 기다리지 않고 정확한 callback 진입 사건을 기다리는 테스트다.

원본 [async callback 테스트](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/__tests__/mutation.test.tsx#L689-L771)도 Promise를 반환한 callback이 다음 단계의 순서에 영향을 주는지 확인한다. callback의 반환값 자체는 Mutation의 data가 되지 않는다. 성공 data는 mutationFn의 결과다.

## invalidate는 삭제가 아니다

서버 변경 후 기존 조회 데이터가 더 이상 맞지 않을 수 있다. invalidateQueries는 해당 Query들을 지우는 대신 isInvalidated를 true로 만든다. 기존 데이터는 유지하므로 화면이 즉시 빈 상태가 되지 않는다. 이어서 어떤 Query를 재요청할지 별도의 refetch 정책을 적용한다.

원본 [QueryClient.invalidateQueries](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryClient.ts#L493-L524)는 먼저 모든 매칭 Query를 invalidate한다. refetchType이 none이면 여기서 끝난다. 그 외에는 refetchType, filters.type, 기본 active 순으로 재요청 대상을 정한다. 기본 동작에서는 현재 사용 중인 Query는 다시 요청하고 inactive Query는 다음 사용을 위해 오래됨만 표시할 수 있다.

원본 [refetchQueries](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryClient.ts#L549-L577)는 disabled와 static Query를 제외한다. 미니도 관찰자가 모두 disabled이거나 static Observer가 있는 경우 자동 refetch를 막는다. 다만 원본의 관찰자 없는 never-fetched Query 판정과 모든 refetchType 조합은 축약했다.

미니 invalidation 테스트는 같은 prefix의 active Query와 inactive Query를 만든다. 호출 후 active의 queryFn만 실행되고 inactive의 데이터는 남으면서 isInvalidated가 true가 되어야 한다. 성공한 active Query는 setData 경로에서 무효화 표시를 지운다. invalidate와 fetch 성공의 상태 전이가 함께 작동하는 것이다.

## setQueryData는 요청 없이 사실을 기록한다

setQueryData는 캐시에 이미 알고 있는 값을 동기적으로 쓴다. updater 함수를 받으면 이전 데이터를 인자로 전달하고 반환한 값을 저장한다. updater 결과가 undefined이면 새 Query를 만들지 않고 아무것도 쓰지 않는다. 원본 [setQueryData](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryClient.ts#L285-L316)도 이 early return을 둔다.

수동 쓰기는 manual success로 전달한다. 따라서 이미 진행 중인 요청의 fetchStatus를 무조건 idle로 바꾸지 않는다. 3장에서 분리한 성공 데이터 기록과 요청 완료가 여기에서 필요하다. 상태를 바꾸었다고 네트워크가 완료된 것은 아니기 때문이다.

캐시 updater에서는 기존 배열이나 객체를 제자리에서 수정하지 않는다. 기존 snapshot이 rollback 자료나 다른 Observer의 입력으로 보유되어 있을 수 있다. 새 배열을 만들어 쓰면 이전 값을 보존할 수 있다. 구조적 공유를 생략한 미니 구현에서도 불변 쓰기는 필수 계약이다.

## 낙관적 갱신의 네 단계

실습의 낙관적 추가는 네 단계다. 먼저 관련 Query의 진행 중 갱신을 취소한다. 다음으로 현재 데이터를 스냅샷으로 보유한다. 그 다음 새 항목을 캐시에 먼저 넣는다. 서버가 실패하면 스냅샷으로 복원하고, 성공·실패 모두 종료 시 무효화해 필요하면 서버와 다시 맞춘다.

진행 중 조회를 먼저 취소하는 이유는 그 조회의 오래된 응답이 방금 쓴 낙관적 값을 덮을 수 있기 때문이다. snapshot을 얻기 전에 취소 완료를 기다리면 취소의 revert 상태와 낙관적 rollback 자료가 뒤섞이지 않는다.

`labs/03-tanstack-query/09-mutation-invalidation/mutation.test.ts`

```ts
    onMutate: async (title: string) => {
      await client.cancelQueries({ queryKey: ['todos'] })
      const previous = client.getQueryData<string[]>(['todos'])
      client.setQueryData<string[]>(['todos'], (old = []) => [...old, title])
      return previous
    },
```

이 반환값이 이후 onError의 세 번째 인자로 온다. onError에서는 previous가 있으면 다시 setQueryData로 쓴다. onSettled에서는 invalidateQueries를 반환한다. 테스트에서는 inactive 데이터의 롤백 자체를 분명히 보려고 refetchType을 none으로 두었다. 실제 화면에서는 active 기본 재요청을 기다리는 정책을 선택할 수 있다.

실패를 발생시키기 전 mutationFn 진입 신호를 기다린다. 그래야 onMutate의 캐시 쓰기가 완료되었음을 확신할 수 있다. 그 시점에 낙관적 항목이 보이는지 확인하고, 요청 프로미스를 거부한 뒤 원래 목록으로 돌아왔는지 확인한다. 시작과 실패 결과만 검사하면 중간 낙관적 표시가 구현되지 않아도 테스트가 통과할 수 있다.

## 단순 snapshot rollback의 한계

동시에 두 변이가 같은 목록을 수정하면 snapshot 하나로 전체 목록을 되돌리는 전략이 다른 성공 변경까지 지울 수 있다. 예를 들어 A의 snapshot 뒤 B가 성공한 값을 추가했고 A가 나중에 실패하면 A의 오래된 snapshot 복원이 B의 항목을 없앨 수 있다. Query 라이브러리의 callback 순서만으로 이 도메인 충돌을 자동 해결할 수 없다.

해결 방향은 작업별 패치, 항목별 version, 임시 ID, 같은 대상 명령의 직렬화 등 상황에 따라 다르다. 이 실습은 한 번의 낙관적 명령을 설명하는 범위다. 동시에 여러 명령을 허용할 때는 rollback의 범위가 해당 명령의 변경만 포함하는지 따로 설계해야 한다. 구현을 작게 유지하기 위해 생략한 동시성 계약을 일반적인 보장처럼 설명하지 않는다.

## per-call callback과 재진입

같은 MutationObserver에서 A 다음 B를 호출하면 Observer는 B로 이동한다. A에 붙인 per-call callback은 더 이상 현재 관찰 경로에서 실행되지 않을 수 있지만 A의 옵션 callback은 실행된다. 실습 테스트는 두 명령을 역순으로 완료해 옵션 onSuccess는 두 번, 이전 per-call은 0번, 최신 per-call은 1번인지 확인한다.

원본 [MutationObserver 통지](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/mutationObserver.ts#L250-L319)는 hasListeners도 확인한다. 사용자 화면이 떠났는데 화면용 per-call callback을 실행하지 않기 위한 수명 조건이다. 또한 mutateOptions를 로컬 변수로 먼저 잡는다. onSuccess에서 다시 mutate를 호출해 옵션이 바뀌어도 현재 onSettled가 다음 명령의 callback으로 바뀌지 않게 한다.

미니 구현은 각 mutate 호출의 callbacks를 closure에 보유하므로 그 교체 문제를 피한다. 그러나 원본의 callback 오류 격리와 완전한 Observer 결과 API는 제공하지 않는다. 재진입을 설명할 때 callback 인자뿐 아니라 어느 실행의 callback 객체인지도 확인해야 한다.

## 원본과의 차이

- 미니 Mutation은 Retryer, offline pause/resume, scope 직렬화, 자동 GC, 복원된 pending 실행을 생략한다.
- 오류 처리 callback 자체가 실패하는 경우의 격리 계약은 구현하지 않았다.
- 미니 MutationObserver.reset은 참조 해제만 제공하며 완전한 idle 결과 객체와 통지를 재현하지 않는다.
- 낙관적 예제는 단일 명령의 전체 snapshot rollback이다. 동시에 겹치는 변경의 병합 정책은 별도 문제다.

## 정리와 연습 문제

Mutation은 key별로 공유하는 조회가 아니라 호출별 명령이다. Cache callback과 옵션 callback은 await되는 순서가 있고 per-call callback은 Observer 수명에 묶인다. invalidate는 오래됨을 표시하며 setQueryData는 요청 없이 값을 쓴다. 둘을 조합하면 낙관적 표시와 서버 재검증을 분리할 수 있다.

1. 실패 경로의 Cache·옵션·per-call 순서를 문자열 배열로 기록해 성공 테스트와 나란히 비교한다. error와 onMutate 결과 인자도 검사한다.
2. updater가 undefined를 반환할 때 Query가 새로 생성되지 않는지 테스트한다. 이전 값이 없을 때의 bailout을 확인한다.
3. 두 낙관적 추가가 겹치는 실패 예제를 만든다. 전체 snapshot 대신 임시 ID로 자기 항목만 제거하는 rollback으로 바꾸는 방향을 검토한다.
