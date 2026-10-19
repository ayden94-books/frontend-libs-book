# 5장. 같은 데이터를 서로 다른 정책으로 관찰한다

이 장의 질문은 “하나의 Query를 여러 화면이 공유하면서도 서로 다른 결과를 받을 수 있는가”다. QueryObserver를 만들고 신선도, 선택(select), 재요청 조건, 읽은 속성 추적을 관찰자 계층에 둔다.

## 공유 데이터와 화면 결과를 나눈다

상품 목록 원본은 같아도 목록 화면은 상품 배열이 필요하고 헤더는 상품 수만 필요할 수 있다. 캐시에 배열 대신 수를 저장하면 목록 화면이 깨진다. 화면마다 서로 다른 key를 써서 같은 응답을 복제하면 수정과 무효화 대상을 여러 벌 관리해야 한다. 공유 원본과 화면별 파생 결과를 분리하는 편이 자연스럽다.

신선도도 마찬가지다. 한 화면은 자주 갱신되어야 하고 다른 화면은 오래된 값으로도 충분할 수 있다. staleTime 하나를 Query 전체의 유일한 진실로 저장하면 마지막으로 마운트한 화면이 다른 화면의 정책까지 바꾸게 된다. 원본 데이터와 dataUpdatedAt은 공유하고, 그 시각을 어떻게 해석할지는 Observer가 정한다.

Observer에는 Query에 대한 참조, 현재 옵션, 계산된 현재 결과, 선택 함수와 결과의 메모, 읽은 속성 집합, stale 타이머가 있다. QueryState에는 서버 요청의 사실을, ObserverResult에는 구독자의 사용 형태를 넣는 분리다.

## 구독 전과 구독 후

Observer 생성은 Query를 확보하고 현재 결과를 계산한다. 생성만 했다고 반드시 요청을 시작하지는 않는다. 실제 listener가 처음 붙으면 Query에 Observer를 등록하고 마운트 정책을 평가한다. 이는 렌더 중 객체를 만들 수 있는 React 어댑터와 실제 사용 수명을 연결하기 위한 분리다.

`labs/03-tanstack-query/mini/queryObserver.ts`

```ts
  protected override onSubscribe() {
    if (this.listeners.size === 1) {
      this.query.addObserver(this)
      if (this.shouldFetchOnMount()) { void this.refetch().catch(() => {}) }
      this.updateResult()
      this.updateStaleTimer()
    }
  }
```

여기서 catch는 오류 상태를 없애지 않는다. Query는 실패를 자신의 state에 기록하고 Observer는 그 오류를 결과로 전달한다. 자동 요청을 시작한 호출 지점에서는 기다리는 사용자 프로미스가 없으므로 부유하는 거부를 소비할 뿐이다. 명시적으로 observer.refetch를 호출하면 실습에서는 해당 프로미스를 직접 기다리고 실패를 받을 수 있다.

마지막 listener가 떠나면 stale 타이머를 지우고 Query의 observer 집합에서 빠진다. Query 자체를 삭제하지는 않는다. 이 차이가 캐시가 컴포넌트보다 오래 살 수 있는 이유다. 원본의 [구독과 destroy](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L113-L174)도 구독자 수에 따라 Query 관찰과 타이머를 정리한다.

## stale은 데이터 삭제가 아니다

미니 Query의 시간 판정은 짧다.

`labs/03-tanstack-query/mini/query.ts`

```ts
  isStaleByTime(staleTime: StaleTime = 0) {
    if (this.state.data === undefined) { return true }
    if (staleTime === 'static') { return false }
    return this.state.isInvalidated || Date.now() >= this.state.dataUpdatedAt + staleTime
  }
```

데이터가 없으면 항상 stale이다. 이미 데이터가 있고 `'static'`이면 stale이 아니다. 그 외에는 무효화되었거나 경과 시간이 staleTime 이상이면 stale이다. Infinity는 시간이 흘러서 stale이 되지 않지만 무효화는 적용된다. `'static'`은 기존 데이터에 대해 무효화보다 먼저 반환하므로 그와 다르다.

원본 [isStaleByTime](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L561-L577)에서도 이 순서가 중요하다. “Infinity와 static은 둘 다 영원히 신선하다”라고 한 문장으로 합치면 무효화 정책을 잘못 설명하게 된다.

Observer 결과의 isStale은 enabled까지 포함한다. 미니 구현은 `enabled !== false`이고 Query가 해당 staleTime으로 stale일 때만 true를 반환한다. 비활성화된 Observer는 데이터가 없더라도 결과 isStale을 false로 보여 줄 수 있다. 그렇다고 Query.isStaleByTime이 false인 것은 아니다. 관찰자의 자동 실행 정책이 비활성이라는 의미가 더해진 것이다.

원본 Query.isStale은 Observer가 있으면 각 Observer의 현재 isStale 중 하나라도 true인지 본다. Observer가 없으면 데이터 부재 또는 무효화 여부를 본다. 따라서 “Query.isStale()은 지금 시각으로 staleTime을 계산한다”는 설명은 정확하지 않다. 시간 기반 판단을 요구하는 명령형 API는 isStaleByTime을 별도로 호출한다.

## 시간이 흐르는 것만으로도 결과는 바뀐다

새 응답이 오지 않아도 dataUpdatedAt으로부터 시간이 지나면 Observer의 isStale이 바뀐다. 외부 사건이 없는 상태 변화이므로 타이머가 필요하다. 미니 Observer는 현재 결과가 아직 fresh이고 활성 구독이 있을 때 만료까지 남은 시간을 계산한다. 기존 타이머를 지우고 새 타이머 하나를 예약한다.

원본 [stale 타이머](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L510-L533)는 남은 시간에 1ms를 더한다. 타이머가 경계보다 조금 일찍 발화해 아직 fresh로 판단되는 상황을 피하려는 보정이다. 실습도 이 보정을 사용한다. 순수 시간 판정 테스트는 정확히 100ms에서 stale이 되는지를 확인하고, Observer의 알림 타이머 테스트는 101ms를 진행한다. 두 테스트는 서로 다른 경계를 검증한다.

stale 타이머의 콜백은 updateResult를 호출한다. 여기서 자동으로 refetch하지 않는 점을 주목하자. staleTime이 지나면 서버에 즉시 요청하는 주기적 폴링 타이머라고 생각하면 안 된다. stale은 이후 마운트·포커스·연결 회복 같은 사건에서 재요청할 근거가 된다. 주기적 재요청은 원본의 refetchInterval이라는 별도 옵션과 타이머가 담당한다.

Observer 둘이 같은 Query를 관찰하면서 staleTime을 각각 100과 1000으로 설정한 테스트를 읽어 보자. 101ms가 지나면 짧은 Observer만 stale이고 긴 Observer는 fresh다. Query 객체는 동일하다. 공유되는 것은 데이터와 갱신 시각이지 시각에 대한 모든 해석은 아니다.

## select는 캐시를 다시 쓰지 않는다

select는 Query의 원본 데이터를 받아 Observer가 반환할 값을 만든다. 미니 구현은 입력 데이터 참조와 select 함수 참조가 모두 같으면 이전 선택 결과를 재사용한다. 둘 중 하나가 바뀌면 다시 계산한다. 새로운 함수를 매 렌더마다 만들면 데이터가 같아도 선택 계산이 반복될 수 있다는 뜻이다.

이 메모화(memoization)는 queryFn 실행 횟수를 줄이는 것과 다르다. queryFn은 서버 데이터를 만드는 함수이며 Query의 요청 정책에 속한다. select는 이미 가진 데이터를 화면 형태로 바꾸며 Observer의 결과 계산에 속한다. select를 추가한다고 서버 요청이 달라지거나 캐시의 원본 데이터가 바뀌지 않는다.

원본 [select 처리](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L674-L721)는 이전 QueryState의 data와 select 함수 참조를 비교한다. 선택한 결과에도 replaceData를 적용해 구조적으로 같은 부분의 참조를 보존한다. 실습은 두 참조 비교에 의한 메모만 구현하고 깊은 구조적 공유는 생략한다.

select가 throw할 때의 책임도 나뉜다. 서버 요청이 성공했더라도 화면 변환 함수가 실패할 수 있다. 원본은 select 오류를 Observer에 보유하고 결과의 status와 error에 반영한다. Query의 원본 데이터까지 오류로 덮지 않는다. 다른 정상 select를 사용하는 Observer는 같은 데이터로 동작할 수 있어야 하기 때문이다. 미니도 selectError를 별도 보유하며 이전 선택 결과가 있으면 함께 반환할 수 있다.

## 마운트와 포커스의 재요청 결정

데이터가 없는 첫 마운트와 데이터가 있는 재마운트는 같은 규칙을 쓰지 않는다. 데이터가 없으면 enabled가 허용하는 한 초기 요청이 필요하다. 다만 오류 후 retryOnMount가 false면 자동 반복을 막는다. 데이터가 있으면 refetchOnMount 정책을 확인한다.

`labs/03-tanstack-query/mini/queryObserver.ts`

```ts
  private shouldFetchOn(value: boolean | 'always' | undefined) {
    return this.options.enabled !== false && this.options.staleTime !== 'static' &&
      (value === 'always' || (value !== false && this.query.isStaleByTime(this.options.staleTime)))
  }
```

true 또는 기본값은 stale일 때만 재요청한다. false는 해당 사건에 의한 재요청을 막는다. `'always'`는 fresh여도 재요청을 허용한다. 그러나 enabled가 false이거나 staleTime이 static이면 이 자동 경로를 막는다. 원본의 [shouldFetchOnMount와 shouldFetchOn](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L875-L936)도 이 순서를 가진다.

`refetchOnMount: false`를 첫 요청 자체의 비활성화로 이해하면 안 된다. 데이터가 없는 초기 로딩 경로는 별도로 존재한다. 요청 전체를 자동으로 실행하지 않으려면 enabled가 해당 입력이다. 이 차이를 테스트로 남기면 옵션 이름만 보고 잘못 추론하는 일을 줄일 수 있다.

포커스 사건을 받은 Query는 조건을 만족하는 Observer 하나를 찾고 refetch를 요청한다. 모든 Observer에게 독립된 네트워크 요청을 보내게 하는 구조가 아니다. 필요 판단은 Observer별로 하고 실제 공유 요청은 Query 하나에서 수행한다. 같은 Query를 본다는 구조가 여기서도 중복 제거를 지탱한다.

## 읽은 속성만 변경 통지를 받는다

화면이 data만 읽는데 isFetching이 true와 false로 바뀔 때마다 렌더해야 하는가. 어떤 화면은 갱신 표시가 필요하지만 어떤 화면은 값이 같으면 다시 그릴 필요가 없다. 소비자가 실제로 읽은 결과 속성을 기록하면 변경 통지의 조건을 좁힐 수 있다.

`labs/03-tanstack-query/mini/queryObserver.ts`

```ts
  trackResult(result = this.current): QueryResult<S> {
    return new Proxy(result, {
      get: (target, key) => {
        this.tracked.add(key as keyof QueryResult<S>)
        return Reflect.get(target, key)
      },
    })
  }
```

Proxy는 원본 데이터를 감싸는 것이 아니라 Observer 결과 객체를 감싼다. `result.data`를 읽으면 `data`가 기록되고 `result.isFetching`을 읽으면 그 속성이 기록된다. `data.items[0].name`의 name까지 추적하는 깊은 반응성 시스템은 아니다. 결과의 최상위 속성 사용을 기록하는 장치다.

기준 버전의 [원본 trackResult](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L343-L360)도 Proxy를 사용한다. 버전이 다른 글에서 getter로 결과를 복사한 코드를 봤더라도 이 책의 구현을 그 설명에 맞추지 않는다. 실제 소스를 기준으로 추적 위치를 확인해야 한다.

이 추적은 선택된 속성 집합을 유지한다. 실습에서는 매 렌더마다 비우지 않는다. 어떤 렌더에서 조건부로 읽었던 속성은 이후에도 포함될 수 있다. 결과 객체 전체를 펼치거나 모든 속성을 순회하면 많은 속성이 읽혀 최적화 범위가 줄어든다. “구조 분해는 모두 나쁘다”가 아니라 필요한 속성만 읽는 구조 분해와 나머지 속성 전체를 수집하는 동작을 구별해야 한다.

## 결과 갱신과 통지를 구분한다

updateResult는 새 결과를 계산하고 이전 결과와 얕게 비교한다. 모든 속성이 같으면 현재 결과 참조를 유지한다. 달라졌으면 current를 새 결과로 바꾼다. 그 다음에 구독자에게 통지할지 결정한다. 변경이 생겼지만 읽은 속성에 변화가 없다면 current는 새 값인데 listener는 호출되지 않을 수 있다.

이 구분은 중요하다. 추적 최적화가 Query의 상태 변경이나 Observer의 현재 결과 갱신을 막는 것은 아니다. 소비자에게 다시 렌더할 필요가 있음을 알리는 통지만 거른다. 나중에 getCurrentResult를 직접 읽으면 최신 결과를 얻을 수 있다.

notifyOnChangeProps를 `'all'`로 주면 모든 변경을 통지한다. 배열을 주면 지정한 속성을 비교한다. 옵션이 없고 아직 추적된 속성도 없다면 처음에는 모든 변경을 알린다. 아무것도 읽기 전이라는 이유로 알림을 모두 막으면 초기 구독에서 업데이트를 놓칠 수 있기 때문이다.

원본 [updateResult와 통지 조건](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L765-L837)은 notifyOnChangeProps가 함수인 경우와 throwOnError일 때 error를 포함하는 경우도 처리한다. 미니 구현은 문자열 또는 배열로 좁히고 Suspense 오류 처리를 별도 훅에서 다룬다.

## 테스트의 관찰 지점을 고른다

select 메모 테스트는 데이터 객체와 select 함수 참조를 고정한다. updateResult를 반복하고 Query를 무효화해도 select는 한 번만 실행되어야 한다. 결과 data는 항목 수이지만 Query.state.data는 원본 객체 그대로여야 한다. 이 두 단언을 함께 보면 캐시 변환과 결과 변환을 혼동한 구현을 잡을 수 있다.

trackResult 테스트는 data를 한 번 읽고 listener를 등록한다. refetch를 시작해도 data가 그대로이므로 listener는 불리지 않는다. deferred를 새로운 값으로 완료하면 listener가 한 번 불린다. 반대로 notifyOnChangeProps가 all인 테스트는 fetch 시작과 종료의 두 통지를 확인한다. 렌더 횟수부터 세기보다 코어의 통지 계약을 먼저 확인하는 편이 문제를 좁히기 쉽다.

신선도 비교 테스트는 설치된 코어 Query와 미니 Query에 같은 시각의 데이터를 쓰고 경계 시각을 함께 옮긴다. 0, 99, 100, 101ms의 결과를 비교한 뒤 invalidate와 static도 비교한다. 시계를 실제로 기다리지 않으며, 테스트마다 가짜 타이머를 정리해 다음 테스트의 환경에 남기지 않는다.

## 원본과의 차이

- 미니 Observer는 생성 당시 Query를 유지한다. React 어댑터는 key가 바뀌면 새 Observer를 만든다. 원본은 setOptions에서 관찰 대상 Query를 교체한다.
- 함수형 enabled/staleTime/refetch 옵션, placeholderData, refetchInterval은 구현하지 않았다.
- 구조적 공유를 생략해 값이 깊게 같아도 새 참조를 넣으면 선택 계산과 통지가 더 일어날 수 있다.
- 원본의 풍부한 결과 플래그와 fetchOptimistic의 캐시 사건 경쟁 처리는 축약했다. 미니 결과는 핵심 상태와 stale만 제공한다.

## 정리와 연습 문제

Query가 가진 사실은 공유하지만 Observer의 해석은 다를 수 있다. staleTime과 select를 Observer에 두면 하나의 응답을 여러 정책으로 읽을 수 있다. 결과 속성 추적은 상태 갱신을 막지 않고 화면에 필요한 통지만 고른다.

1. 같은 Query를 보는 두 Observer에 다른 select를 넣고 한쪽 select만 throw하게 하라. Query 데이터와 정상 Observer 결과는 유지되어야 한다.
2. data만 추적한 뒤 isFetching도 읽어 보라. 이후 refetch에서 알림 수가 어떻게 달라지는지 검사한다.
3. static과 Infinity에 invalidate를 각각 적용한다. 시간 경과와 명시적 무효화가 같은 규칙이 아니라는 것을 테스트로 설명한다.
