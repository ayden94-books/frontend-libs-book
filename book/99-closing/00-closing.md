# 맺으며. 다음 라이브러리의 첫 파일

> 기준 버전: Zustand 5.0.15, React Hook Form 7.90.0, TanStack Query 5.104.4, Base UI 1.9.0, Tailwind CSS 4.3.3

책의 처음으로 돌아가 보면 우리가 함께 던진 질문은 익숙한 함수 아래에서 무슨 일이 일어나는지였습니다. 이제 같은 함수를 보아도 조금 다른 질문이 먼저 떠오릅니다. 반환한 값은 누가 가지고 있을까요? 그 값이 바뀌었다는 판단은 어디에서 할까요? 지금 연결이 끝나면 무엇이 남고 무엇이 정리될까요? 소스를 읽기 전에는 하나의 동작으로 보이던 것이 여러 책임으로 나뉘어 보입니다.

다섯 라이브러리의 파일 이름을 모두 기억할 필요는 없습니다. 오히려 오래 남길 것은 다른 코드에서도 다시 사용할 수 있는 질문입니다. 마지막 장에서는 구독이라는 공통점에서 출발하되 서로 다른 정책을 다시 구별하고, Tailwind CSS까지 함께 읽으며 얻은 기준을 정리해 보겠습니다.

## 구독이 같아 보여도 보관하는 것은 다릅니다

Zustand와 React Hook Form, TanStack Query에서는 모두 React 바깥의 값과 소비자를 연결하는 구독을 만났습니다. 그렇다고 세 라이브러리가 같은 저장소를 조금씩 크게 만든 것이라고 설명할 수는 없습니다. 무엇을 보관하고 어떤 정보로 알리며, 연결의 수명이 무엇을 의미하는지 달랐습니다.

Zustand의 중심은 `createStoreImpl`이 만드는 상태와 리스너 집합입니다. [상태와 구독자 선언](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L60-L64)을 보면 상태는 지역 변수이고 리스너는 `Set`입니다. 생성 함수를 호출할 때마다 이 둘이 새로 만들어집니다. 전역 상태라는 이름이 라이브러리 안의 단 하나뿐인 저장소를 뜻하지 않았던 이유입니다.

React Hook Form에서는 폼 제어 객체를 만드는 과정에 여러 값이 함께 있습니다. [`createFormControl.ts`의 163~180행](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L163-L180)을 보면 폼 상태, 필드, 기본값, 현재 폼 값을 구분해 보관합니다. 값 하나의 변경과 오류나 방문 여부의 변경을 모두 같은 사건으로 다루기 어려웠던 이유가 이 구분에 나타납니다.

TanStack Query에서는 데이터와 그 데이터를 읽는 결과를 다른 객체가 맡습니다. [QueryCache](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryCache.ts#L140-L146)는 Query들을 보관하고, [Query](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L283-L300)는 상태와 관찰자 목록을 가집니다. [QueryObserver](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L56-L66)는 현재 Query와 소비자에게 제공할 현재 결과를 따로 기억합니다.

여기서 클래스 이름이 비슷하다는 이유로 상속 구조도 같다고 생각하면 안 됩니다. QueryCache와 QueryObserver는 `Subscribable`을 상속하지만 Query는 `Removable`을 상속합니다. Query 안에는 별도의 관찰자 배열이 있습니다. 구독 관계에 참여한다는 공통점과 같은 기반 클래스를 쓴다는 주장은 다른 것입니다.

세 구조를 한 표에 놓으면 기억하기는 쉽습니다. 다만 표는 세부 조건을 대신하지 않으므로 읽을 위치를 잡는 용도로 사용하는 편이 좋습니다.

| 읽을 질문 | Zustand | React Hook Form | TanStack Query |
|---|---|---|---|
| 중심에서 보관하는 것 | 스토어의 상태 | 필드와 폼 값, 기본값, 폼 상태 | Query 상태와 QueryObserver 결과 |
| 기본 알림 통로 | 리스너 `Set` | 관찰자 객체를 가진 subject | 관찰자 및 캐시의 구독 통로 |
| 소비자에 맞추는 곳 | 셀렉터와 관련 연결 | 이름과 폼 상태 관심 항목 | 결과 계산과 속성 비교 |
| 해제 뒤 살펴볼 것 | 해당 리스너의 제거 | 해당 관찰자와 구독 정보의 정리 | 관찰자 연결, 타이머, Query의 남은 수명 |

이 표에서 어느 열이 더 좋은 구조인지 고르려는 것은 아닙니다. 값의 성격과 소비자가 필요한 정보가 다릅니다. 서버의 결과를 잠시 보관하는 문제와 사용자가 작성 중인 폼을 관리하는 문제는 같은 수명을 요구하지 않습니다. 보관할 값이 달라지면 구독의 역할도 달라집니다.

## 등록하는 다섯 줄만으로 알림을 설명할 수는 없습니다

Zustand의 구독 코드는 책에서 여러 번 보았습니다. 다시 보아도 짧습니다.

```ts
// =======================
// 예제 0.1: 등록과 해제만 맡는 Zustand의 subscribe (zustand src/vanilla.ts 88~92행)
// =======================
  const subscribe: StoreApi<TState>['subscribe'] = (listener) => {
    listeners.add(listener)
    // Unsubscribe
    return () => listeners.delete(listener)
  }
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L88-L92)

이 블록에서 확인할 수 있는 것은 리스너를 등록하고, 그 리스너를 삭제하는 함수를 반환한다는 사실입니다. 등록 즉시 초기값을 보내는 코드는 없습니다. 알림에 어떤 인자가 들어가는지와 언제 알리는지는 [73~80행의 `setState`](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L73-L80)를 함께 보아야 합니다.

그쪽에서는 `Object.is` 비교를 통과한 뒤 이전 값을 보관하고 상태를 갱신한 다음 현재 상태와 이전 상태를 전달합니다. 리스너 집합은 복사하지 않고 직접 순회합니다. 그래서 순회 중 추가와 삭제에는 살아 있는 `Set`의 규칙이 적용됩니다. 0부의 비교용 저장소가 알림 후보를 배열로 고정했던 정책과는 다릅니다.

React Hook Form의 [subject](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/createSubject.ts#L17-L46)는 다른 경계를 택했습니다. `next`는 현재 집합을 지역 변수에 보관하고 순회하며, 순회 중 해제할 때는 `_observers`를 새 집합으로 바꾼 뒤 삭제합니다. 이번 순회가 보는 집합과 이후 연결이 사용할 집합을 나눌 수 있는 구조입니다.

이 차이를 “둘 다 `Set`을 씁니다”로 요약하면 중요한 부분을 잃습니다. 자료구조는 후보를 보관하지만, 어느 시점의 집합을 순회할지는 코드가 정합니다. 복사 유무뿐 아니라 복사 시점도 정책입니다. 작은 배열 하나가 비용과 의미를 함께 바꿀 수 있다는 사실을 이 세 파일이 보여 주었습니다.

또한 subject의 `subscribe`는 `unsubscribe` 메서드를 가진 객체를 반환합니다. 상위 폼 제어 코드의 `_subscribe`는 그 메서드를 받아 다른 정리와 함께 실행하는 함수를 만듭니다. 해제의 모양을 말할 때는 지금 읽는 층이 어디인지 밝혀야 합니다. 내부 subject의 반환값과 공개 폼 구독의 반환값을 한 문장에 섞으면 오해가 생깁니다.

## 같은 값을 판단하는 위치가 다릅니다

Zustand의 기본 저장소는 다음 상태와 현재 상태를 비교한 뒤 알립니다. React 쪽에서는 [선택자를 적용한 읽기 함수](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/react.ts#L30-L34)를 `useSyncExternalStore`에 전달합니다. 저장소의 알림과 컴포넌트가 읽을 결과를 만드는 일이 다른 층에 있습니다.

이 구분 덕분에 상태 전체의 참조와 선택 결과의 참조를 따로 이야기할 수 있었습니다. 상태가 바뀌어도 선택한 값은 같을 수 있고, 상태가 그대로여도 선택 함수가 매번 새 객체를 만들 수 있습니다. 어느 경계의 동일성인지 말하지 않으면 “같아서 렌더링하지 않습니다”라는 설명은 쉽게 부정확해집니다.

React Hook Form은 소비자가 읽은 폼 상태 항목을 기록하는 구조를 갖습니다. 그런데 함수 이름에 `Proxy`가 있다고 해서 구현도 반드시 `new Proxy`인 것은 아닙니다. 기준 버전의 `getProxyFormState.ts`는 다음처럼 속성 getter를 정의합니다.

```ts
// =======================
// 예제 0.2: 속성을 읽을 때 관심 항목을 기록하는 getter (react-hook-form src/logic/getProxyFormState.ts 16~29행)
// =======================
  for (const key in formState) {
    Object.defineProperty(result, key, {
      get: () => {
        const _key = key as keyof FormState<TFieldValues> & keyof ReadFormState;

        if (control._proxyFormState[_key] !== VALIDATION_MODE.all) {
          control._proxyFormState[_key] = !isRoot || VALIDATION_MODE.all;
        }

        localProxyFormState && (localProxyFormState[_key] = true);
        return formState[_key];
      },
    });
  }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getProxyFormState.ts#L16-L29)

현재 값을 돌려주기 전에 어떤 항목을 읽었는지 기록합니다. 그 기록이 실제 알림에 어떻게 쓰이는지는 [`createFormControl.ts`의 `_subscribe`](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1689-L1727)를 보아야 합니다. 거기서는 이름 조건과 폼 상태 조건을 함께 확인한 뒤 콜백을 호출합니다.

따라서 특정 속성을 읽지 않으면 그 컴포넌트는 어떤 이유로도 다시 렌더링되지 않는다고 말할 수는 없습니다. 여기서 확인한 것은 해당 구독 경로가 관심 항목과 이름을 이용한다는 사실입니다. 부모의 렌더링이나 다른 상태 갱신까지 이 코드가 막는 것은 아닙니다. 최적화의 위치와 적용 범위를 함께 말해야 합니다.

TanStack Query의 [`trackResult`](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L343-L365)는 실제 `new Proxy`를 사용합니다. 속성을 읽으면 `trackProp`이 그 키를 집합에 넣고, 결과가 바뀔 때 알림 판단에 사용합니다. React Hook Form과 비슷한 생각이 다른 언어 장치로 표현된 것입니다.

이 접근 기록을 렌더 함수 안에서만 작동하는 장치라고 단정해서도 안 됩니다. 코드의 getter나 proxy trap 자체에는 렌더 단계인지 검사하는 조건이 없습니다. 어떤 객체를 언제 읽는지와 그 읽기가 이후 알림 판단에 언제 반영되는지는 실제 경로를 보아야 합니다. 사용 안내를 구현의 더 좁거나 넓은 사실로 바꿔 읽지 않는 것이 중요합니다.

## 알림을 줄이는 조건에는 예외도 있습니다

TanStack Query의 [결과 갱신](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L765-L818)을 보면 먼저 이전 결과와 다음 결과를 얕게 비교합니다. 같다면 결과를 다시 알리지 않고 돌아갑니다. 다르다면 새 결과를 보관하고 어떤 속성이 알림 판단에 포함되는지 확인합니다.

여기서 `notifyOnChangeProps`가 `'all'`이거나, 해당 옵션이 없고 추적한 속성도 없다면 알림을 허용합니다. 추적 목록이 비어 있다고 아무 알림도 보내지 않는 것은 아닙니다. 기본 설명을 “읽은 속성만 알립니다”로 끝내면 이 경로를 놓칩니다.

또 `throwOnError`가 켜져 있다면 포함할 속성에 `error`를 추가합니다. 소비자가 어떤 값을 읽었는지뿐 아니라 옵션에 담긴 동작의 약속도 알림에 영향을 줍니다. 최적화가 오류 전달이라는 기능을 없애서는 안 되기 때문이라고 이 조건의 효과를 읽을 수 있습니다.

명시적인 셀렉터와 속성 접근 추적 중 어느 쪽이 언제나 좋다고 말하기는 어렵습니다. 셀렉터는 필요한 값을 코드에 직접 적게 하고, 접근 추적은 실제 읽기를 기록하는 장치를 둡니다. 중요한 것은 선택한 방식의 입력과 비교 시점이 어디에 있는지 설명할 수 있는가입니다.

이 관점은 자신의 애플리케이션에도 옮겨 쓸 수 있습니다. 불필요한 갱신이 보이면 우선 알림 자체가 많았는지, 알림 뒤에 계산한 결과가 달랐는지, 결과가 같아도 다른 이유로 렌더링되었는지 나누어 봅니다. 하나의 현상에 여러 층의 원인이 있을 수 있습니다. 라이브러리 소스를 읽은 경험은 그 층을 구별하는 데 도움이 됩니다.

## 구독자 수가 작업의 수명이 되는 곳

TanStack Query의 기본 구독 메서드를 다시 보겠습니다.

```ts
// =======================
// 예제 0.3: 모든 등록과 해제 뒤에 호출하는 수명 훅 (tanstack-query packages/query-core/src/subscribable.ts 28~37행)
// =======================
  subscribe(listener: TListener): () => void {
    this.listeners.add(listener)

    this.onSubscribe()

    return () => {
      this.listeners.delete(listener)
      this.onUnsubscribe()
    }
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/subscribable.ts#L28-L37)

기본 클래스는 첫 번째인지 마지막인지 판단하지 않습니다. 등록 뒤와 해제 뒤에 훅을 호출할 뿐입니다. 처음과 끝의 의미는 그 사건을 받은 객체가 정합니다. QueryObserver의 구현을 함께 보면 그 구분이 분명해집니다.

```ts
// =======================
// 예제 0.4: QueryObserver가 판단하는 첫 연결과 마지막 해제 (tanstack-query packages/query-core/src/queryObserver.ts 113~131행)
// =======================
  protected override onSubscribe(): void {
    if (this.listeners.size === 1) {
      this.#currentQuery.addObserver(this)

      if (shouldFetchOnMount(this.#currentQuery, this.options)) {
        this.#executeFetch()
      } else {
        this.updateResult()
      }

      this.#updateTimers()
    }
  }

  protected override onUnsubscribe(): void {
    if (!this.hasListeners()) {
      this.destroy()
    }
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L113-L131)

첫 리스너가 들어오면 Query에 관찰자를 붙입니다. 요청은 무조건 시작하지 않고 `shouldFetchOnMount`의 조건을 봅니다. 요청하지 않는 경로에서는 결과를 갱신합니다. 따라서 첫 구독이 곧 네트워크 호출이라는 식으로 줄이면 옵션과 상태에 따른 판단을 지우게 됩니다.

마지막 리스너가 사라지면 `destroy`를 호출합니다. [그 메서드](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L166-L171)는 리스너를 비우고 타이머를 정리하며 Query에서 이 관찰자를 제거합니다. 여기서 끝나는 것은 관찰자의 연결이지, 모든 캐시 데이터가 즉시 사라지는 사건은 아닙니다.

Query의 [관찰자 제거 경로](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L630-L655)는 마지막 관찰자가 사라졌는지 확인하고 요청 상태에 따라 취소 또는 재시도 중단을 다룹니다. 이후 `scheduleGc`를 호출합니다. 실제 제거 조건은 [관찰자가 없고 요청 상태가 idle인지 보는 곳](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L374-L378)에서도 확인할 수 있습니다.

이처럼 해제를 따라가면 서로 다른 수명이 나타납니다. 컴포넌트가 사라지는 시점, QueryObserver의 연결이 끝나는 시점, Query가 캐시에서 제거되는 시점은 구분됩니다. 모두를 언마운트라고 묶으면 다시 방문했을 때 데이터가 남아 있는 이유도, 요청이 계속될 수 있는 이유도 설명하기 어렵습니다.

Zustand의 기본 `subscribe`에는 마지막 리스너가 사라졌을 때 상태를 지우는 경로가 없습니다. React Hook Form의 subject도 관찰자 목록을 관리할 뿐 폼 값 전체를 삭제하지 않습니다. 이 사실을 모든 미들웨어나 폼 옵션에 대한 약속으로 넓히지는 않습니다. 지금 읽은 구독 통로에서 수명에 연결한 책임이 다르다는 뜻입니다.

## React에 전달하는 계약도 다시 읽어야 합니다

Zustand의 React 연결은 스토어의 `subscribe`와 선택자를 적용한 현재 상태, 초기 상태 읽기를 전달합니다. 짧은 연결이 가능한 것은 저장소가 이미 그 메서드들을 제공하기 때문입니다. 저장과 렌더링을 분리해 둔 설계가 어댑터의 모양을 결정합니다.

TanStack Query에서는 연결 대상이 QueryObserver입니다. `useBaseQuery`의 구독 구간에는 다음 순서가 있습니다.

```ts
// =======================
// 예제 0.5: 구독 뒤 결과를 재확인하는 Query의 React 연결 (tanstack-query packages/react-query/src/useBaseQuery.ts 107~125행)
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

원본 주석은 구독 뒤 `updateResult`를 호출하는 이유를 직접 설명합니다. 관찰자를 만드는 시점과 구독하는 시점 사이의 Query 갱신을 놓치지 않으려는 것입니다. 0부에서 읽기와 구독을 별개의 사건으로 나누었던 질문이 여기서 다시 나타납니다.

알림에는 `notifyManager.batchCalls`를 거친 콜백이 등록됩니다. 그러므로 Query 안의 갱신, 관찰자 알림, React의 화면 반영을 전부 같은 시점의 같은 호출 횟수로 세면 안 됩니다. 각 연결이 어디에 있는지 먼저 보고, 관심 있는 경계의 결과를 테스트해야 합니다.

React Hook Form의 [`useForm`](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useForm.ts#L120-L145)은 다른 경로입니다. `useIsomorphicLayoutEffect`에서 재연결 상태를 확인하고 `control._subscribe`를 등록합니다. 콜백은 폼 상태를 React state로 옮기며, 정리에서는 구독을 끝내고 스냅샷을 기록합니다.

이 구간에서 `useSyncExternalStore`를 사용하지 않는다고 곧바로 0부의 소박한 훅과 같은 실패를 한다고 결론 내릴 수는 없습니다. 원본에는 재연결과 준비 상태를 다루는 코드가 있습니다. 훅 이름 하나로 전체 동시성 보장이나 실패를 판정하지 않고, 실제 입력과 연결 경로를 읽어야 합니다.

공통점은 외부 값을 필요한 화면으로 옮긴다는 목적입니다. 연결 방식이 같아야 공통 원리가 있는 것은 아닙니다. 반대로 같은 훅을 쓴다고 제공하는 스냅샷의 의미까지 같은 것도 아닙니다. 저장소 상태와 관찰자 결과, 폼의 요약 상태를 각각 무엇으로 읽는지 확인하는 것이 더 중요합니다.

## Tailwind CSS를 읽으면 질문의 시점이 바뀝니다

앞의 네 라이브러리에서는 실행 중에 값이 바뀌고 소비자가 반응하는 흐름을 많이 읽었습니다. Tailwind CSS에서는 중심 질문이 후보 문자열에서 CSS를 만드는 과정으로 옮겨갔습니다. 누가 다시 렌더링할지보다 어떤 입력을 해석할 수 있고 어떤 규칙을 출력할지가 중요했습니다.

그렇다고 빌드 도구에는 상태가 없다고 말할 수는 없습니다. Tailwind CSS의 `compile`은 준비한 결과를 가진 `build` 함수를 반환합니다. 다음 구간만 보아도 이전 산출물을 보관하고 재사용하는 구조가 드러납니다.

```ts
// =======================
// 예제 0.6: 이전 AST와 CSS를 보관하는 컴파일 결과 (tailwindcss packages/tailwindcss/src/index.ts 830~848행)
// =======================
  let ast = CSS.parse(css, { from: opts.from })
  let api = await compileAst(ast, opts)
  let compiledAst = ast
  let compiledCss = css

  return {
    ...api,
    build(newCandidates) {
      let newAst = api.build(newCandidates)

      if (newAst === compiledAst) {
        return compiledCss
      }

      compiledCss = toCss(newAst, !!opts.from)
      compiledAst = newAst

      return compiledCss
    },
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.ts#L830-L848)

`compiledAst`와 `compiledCss`는 호출 사이에 남습니다. `api.build`가 같은 AST 참조를 돌려주면 이전 CSS를 반환합니다. 상태와 참조 비교를 빌드 도구에서도 다시 만납니다. 다만 이 상태는 화면 소비자에게 알리기 위한 상태가 아니라 컴파일 결과를 관리하기 위한 상태입니다.

여기서 **추상 구문 트리(AST, Abstract Syntax Tree)**는 문자열을 해석한 중간 표현입니다. 문자열에서 바로 최종 CSS를 덧붙이는 대신 구조를 만들고 변환하면 여러 단계가 같은 표현을 다룰 수 있습니다. 입력과 출력 사이에 중간 표현을 두는 이유가 원본의 파서와 컴파일 경로에 나타났습니다.

후보의 처리도 한 번에 이루어지지 않습니다. [`compile.ts`의 26~40행](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/compile.ts#L26-L40)은 유효하지 않다고 아는 후보를 건너뛰고, 해석 결과가 없는 후보도 제외합니다. 이어지는 [50~80행](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/compile.ts#L50-L80)은 해석한 후보에서 규칙을 만들고 정렬에 사용할 정보를 모읍니다.

그래서 클래스가 작동하지 않는 상황도 나누어 볼 수 있습니다. 후보가 입력에 들어왔는지, 해석할 수 있었는지, 규칙을 만들었는지, 출력된 CSS가 어떻게 적용되는지 순서대로 묻습니다. 상태 라이브러리에서 저장과 알림, 읽기와 렌더링을 나누었던 태도와 닮았습니다. 구조를 같게 만드는 것이 아니라 원인이 생길 수 있는 경계를 나누는 방법이 같습니다.

## Base UI의 구독은 컴포넌트 안으로 돌아옵니다

Tailwind CSS가 상태에서 표현으로 가는 길의 다른 시점을 보여 주었다면, Base UI는 실행 중인 상태가 실제 화면의 행동이 되는 자리를 보여 주었습니다. 다이얼로그의 제목과 팝업, 트리거가 하나의 상태를 나누어 읽습니다. 애플리케이션 전체의 전역 상태가 아니어도 저장과 구독을 분리할 필요가 있었던 것입니다.

이때 사용한 `Store`는 앞에서 읽은 Zustand의 저장소와 닮았지만 알림의 정책은 다릅니다. 같은 `Set`을 순회한다는 공통점만으로 두 저장소를 설명할 수는 없습니다.

```ts
// =======================
// 예제 0.7: 재귀 갱신을 만났을 때 바깥 알림을 멈추는 Base UI (base-ui packages/utils/src/store/Store.ts 65~82행)
// =======================
  setState(newState: State) {
    if (this.state === newState) {
      return;
    }

    this.state = newState;
    this.updateTick += 1;

    const currentTick = this.updateTick;
    for (const listener of this.listeners) {
      if (currentTick !== this.updateTick) {
        // If the tick has changed, a recursive `setState` call has been made,
        // and it has already notified all listeners.
        return;
      }
      listener(newState);
    }
  }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/utils/src/store/Store.ts#L65-L82)

첫 비교는 `Object.is`가 아니라 `===`입니다. 객체 상태에서는 같은 참조를 거른다는 결과가 같지만, 원시값까지 허용하는 `Store` 자체에 `NaN`을 넣으면 차이를 관찰할 수 있습니다. 또한 `listener(newState)`만 호출하므로 Zustand처럼 `prevState`를 두 번째 인자로 전달하지 않습니다. 현재 상태를 알리는 데 필요한 정보와 이전 상태까지 비교하도록 제공하는 정보는 다른 계약입니다.

순회 중에는 `updateTick`을 확인합니다. 앞선 리스너가 다시 `setState`를 호출해 새 상태를 알렸다면 숫자가 달라지고 바깥 순회는 멈춥니다. 4부의 실제 패키지 실험에서 뒤의 리스너는 최신 값을 한 번 받았고, 같은 입력의 Zustand 실험에서는 두 번 받았습니다. Base UI는 안쪽 호출이 이미 한 알림을 바깥 호출이 반복하지 않도록 한 것입니다.

이 결정은 React Hook Form의 subject가 순회 중 해제와 목록 변경을 다루는 정책과도 다른 질문에 답합니다. subject에서 읽었던 것은 이번 순회가 어떤 관찰자 집합을 보는지였고, 여기의 숫자는 지금 진행 중인 순회보다 새로운 상태 갱신이 있었는지를 나타냅니다. 둘 다 알림 중에 생기는 변화에 대응하지만, 지키려는 관찰 결과는 같지 않습니다.

TanStack Query에서는 관찰자의 연결과 Query의 수명, 소비자에게 제공할 결과가 별도의 책임으로 나뉘었습니다. Base UI에서는 같은 구독 패턴이 컴포넌트의 부분들을 연결하며, 그 상태가 포커스와 닫기, DOM 유지로 이어집니다. 따라서 `subscribe`라는 이름을 찾은 다음에는 누가 읽고 무엇을 행동으로 바꾸는지도 따라가야 합니다. 저장소의 모양만 알았을 때보다 이 마지막 연결을 보았을 때 설계의 이유가 더 분명해집니다.

## 실행 비용을 이야기할 때도 장소를 구분합니다

런타임 라이브러리와 빌드 도구를 구분하면 비용을 어디에서 치르는지 질문할 수 있습니다. 화면의 상태 갱신마다 실행하는 비교와, CSS를 만들 때 실행하는 후보 해석은 서로 다른 맥락에 있습니다. 같은 반복문이어도 빈도와 입력 크기, 소비자가 기다리는 시점이 다릅니다.

다만 런타임 코드는 언제나 브라우저에서만 실행되고 빌드 코드는 한 번 실행된 뒤 완전히 끝난다고 단순화하지는 않습니다. 서버 사이드 렌더링과 개발 중 반복 빌드도 있습니다. 원본에서 어떤 객체가 재사용되고 어떤 단계가 다시 실행되는지 보아야 실제 수명을 설명할 수 있습니다.

코드에서 할당이나 캐시를 발견하면 그 비용과 재사용의 종류는 말할 수 있습니다. 그러나 특정 단계가 전체 시간의 대부분을 차지한다거나 어느 언어를 택한 유일한 이유가 성능이라는 주장은 측정이나 별도 근거가 필요합니다. 이 책에서 소스를 읽은 사실만으로 그런 수치를 만들지는 않습니다.

이 태도는 작은 구현을 볼 때도 같습니다. 보조 컴파일러가 더 짧다고 원본보다 효율적이라고 말할 수 없습니다. 다루는 문법과 입력, 오류 조건이 다릅니다. 비교용 코드가 보여 주는 것은 특정 결정의 효과이며, 실제 제품 전체의 비용을 대신 측정하는 도구는 아닙니다.

우리가 배운 공통점은 책임을 나누는 방식에 있습니다. 저장소의 핵심을 작게 남기고 연결을 바깥에 두는 것, 폼의 관심 항목을 알림 조건으로 사용하는 것, 요청 상태와 관찰 결과를 나누는 것, 컴파일을 여러 표현과 단계로 나누는 것이 모두 다른 문제에 대한 경계 선택입니다.

## 처음 보는 저장소에서는 동작부터 고릅니다

이제 새로운 라이브러리의 소스를 열었다고 생각해 보겠습니다. 첫 화면에 디렉터리가 많아도 모두 읽을 순서를 정할 필요는 없습니다. 먼저 애플리케이션에서 궁금했던 동작 하나를 고르면 됩니다. “내부가 어떻게 생겼을까요”보다 “이 호출 뒤 같은 소비자가 두 번 알림을 받는 이유는 무엇일까요”가 출발점을 정하기 쉽습니다.

그다음 기준을 고정합니다. 설치한 패키지 버전과 읽을 태그, 커밋을 적습니다. 기본 브랜치의 구현을 읽으면서 다른 릴리스의 결과를 설명하지 않도록 하기 위해서입니다. 소스의 구조와 배포 패키지의 관찰이 어긋날 때 가장 먼저 확인할 조건이 됩니다.

공개 진입점으로 이동합니다. 실제로 import한 경로를 보고 패키지의 export와 원본의 재수출을 따라갑니다. 타입 선언을 찾았다면 API의 모양을 읽고, 실제 함수 본문을 찾았다면 값이 만들어지고 전달되는 순서를 읽습니다. 이름이 같다는 사실보다 그 이름이 지금 어떤 역할로 쓰이는지 확인합니다.

현재 동작에 필요한 구현을 한 경로로 연결합니다. 값을 쓰는 곳과 읽는 곳, 알리는 곳과 해제하는 곳이 서로 다른 파일일 수 있습니다. 아래로만 내려가지 말고 반환값을 받은 호출자도 봅니다. 해제 함수를 만드는 곳을 알았어도 언제 호출하는지 모르면 수명의 설명은 아직 끝나지 않았습니다.

다음에는 원본 테스트를 찾습니다. 관련 API와 경계 입력을 검색하고 준비 코드를 읽습니다. 같은 이름의 테스트라도 특정 옵션이나 미들웨어를 사용했을 수 있습니다. 테스트 제목은 좋은 안내지만 결과를 설명하는 조건은 본문에 있으므로 둘을 함께 봅니다.

마지막으로 설치된 실제 패키지에 그 입력을 주어 확인합니다. 필요하면 비교용 코드에서 결정 하나만 바꾸어 차이를 봅니다. 결과가 예상과 다르면 입력과 원본 분기를 다시 읽습니다. 관찰을 맞추기 위해 근거 없이 기대값을 바꾸기보다, 예상이 틀린 위치를 찾는 것이 읽기의 성과입니다.

이 순서를 짧게 적으면 다음과 같습니다.

1. 관찰할 동작을 고르고 입력과 결과를 정합니다.
2. 패키지 버전과 원본 커밋을 맞춥니다.
3. 공개 진입점에서 관련 구현과 호출자를 찾습니다.
4. 원본 테스트의 준비 조건과 단언을 읽습니다.
5. 실제 패키지를 실행하고 필요한 차이만 비교합니다.
6. 확인한 결과와 아직 읽지 않은 경계를 기록합니다.

이것은 모든 장에 붙일 목차가 아니라 낯선 코드에서 길을 찾는 순서입니다. 작은 파일은 위에서 아래로 읽어도 좋고, 이미 동작을 알고 있다면 테스트에서 시작해 구현으로 돌아가도 됩니다. 중요한 것은 한 주장을 원본과 실행 결과에 연결하고, 그 연결이 끝난 지점을 아는 것입니다.

## 파일보다 오래 남는 것은 반대 입력입니다

어떤 조건문을 이해했다고 생각하면 반대쪽 입력을 떠올려 볼 수 있습니다. 같은 참조 대신 새 객체를 넣으면 어떨까요? 구독 뒤가 아니라 구독 전에 값을 바꾸면 어떨까요? 마지막 소비자가 사라져도 요청이 아직 진행 중이면 어떨까요? 반대 입력은 코드의 이유를 확인하는 좋은 질문입니다.

반대 선택을 한 짧은 코드도 도움이 됩니다. 이전 상태를 보관한다고 적어 놓고 실제로 같은 객체를 고치면 두 참조는 같은 내용을 보게 됩니다. 알림 전에 상태를 저장하지 않으면 콜백에서 이전 값을 읽을 수 있습니다. 구독 후보를 고정하지 않으면 알림 중 들어온 리스너가 같은 순회에 참여할 수 있습니다.

이런 비교는 원본을 그대로 기억하는 것보다 판단 기준을 남깁니다. 새로운 문제에서 이전 값이 필요하다면 참조를 언제 보존할지 생각할 수 있습니다. 모든 중간 사건이 필요하다면 현재 상태를 다시 읽으라는 신호만으로 충분한지 물을 수 있습니다. 설계 원리는 구현의 외형보다 요구하는 관찰에 연결됩니다.

물론 반대 입력이 언제나 원본의 결함을 찾는 것은 아닙니다. 어떤 결과는 원본이 택한 계약입니다. 모든 중간 상태를 순서대로 기록하지 않는 저장소가 현재 화면을 맞추는 데 충분할 수 있습니다. 지원 범위를 이해한 뒤 목적에 맞는지 판단해야 합니다.

저는 이 구분을 소스를 읽는 태도의 기준으로 삼습니다. 처음에는 낯선 분기를 이해하지 못하면 불필요한 복잡성처럼 보기 쉽습니다. 이제는 그 분기가 받는 입력과 지키는 결과부터 찾습니다. 반대로 익숙한 짧은 코드도 전제가 무엇인지 묻습니다. 길이와 익숙함은 정확성의 근거가 아니었습니다.

## 이 책 밖에 남겨 둔 길도 있습니다

이 책은 다섯 라이브러리의 모든 API와 모든 환경을 다루지 않습니다. 특정 버전의 핵심 경로를 따라 읽으며 설명할 수 있는 범위를 골랐습니다. 읽지 않은 곳이 있다는 사실은 지금까지의 관찰을 약하게 만드는 것이 아니라, 그 관찰을 어디까지 옮겨 쓸 수 있는지 알려 줍니다.

Zustand에서는 다른 렌더러 환경과 각 미들웨어의 모든 옵션 조합을 끝까지 읽지 않았습니다. React 연결에서 얻은 설명을 React Native를 포함한 모든 환경의 결과로 확대하지 않습니다. 미들웨어 하나의 경로를 이해했더라도 여러 조합에서 타입과 초기화 순서를 다시 확인할 필요가 있습니다.

React Hook Form에서는 `FormProvider`와 `useFormContext`를 통한 컴포넌트 분리의 모든 사용 형태, 서버 컴포넌트용 진입점, 다른 주요 버전의 설계를 포괄하지 않습니다. 기준은 끝까지 7.90.0입니다. 다른 버전의 출시 상태나 계획은 이 책의 고정 소스를 설명하는 근거가 아닙니다.

TanStack Query에서는 `useQueries`의 `combine`, `streamedQuery`, React 외 프레임워크 어댑터, persister 플러그인을 각각의 전체 주제로 다루지 않았습니다. 코어의 관찰 구조를 알고 있다면 해당 진입점에서 다른 책임이 어디에 추가되는지 읽어 갈 수 있습니다. 다만 React에서 본 연결을 다른 어댑터에 그대로 적용하지는 않습니다.

Base UI에서는 Floating UI의 위치 계산 엔진 전체와 모든 컴포넌트의 동작, CSP와 방향 제공자를 각각의 전체 주제로 다루지 않았습니다. 다이얼로그에서 본 포커스와 닫기 정책을 모든 팝업의 정책으로 넓히지는 않습니다. 같은 렌더 유틸리티를 사용하더라도 컴포넌트마다 상태와 입력, 중첩 관계의 조건을 다시 읽어야 합니다.

Tailwind CSS에서는 플러그인 API와 v3 호환 계층, 업그레이드 도구, 편집기 지원을 위한 모든 API, Oxide 스캐너의 Rust 구현 전체를 따라가지 않았습니다. 후보와 컴파일의 경계를 읽었어도 파일 탐색과 모든 도구 연동을 같은 수준으로 검증한 것은 아닙니다.

이 목록은 독자가 채워야 하는 숙제라기보다 다음 질문의 출발점입니다. 관심 있는 기능을 선택하고, 같은 기준의 공개 경계와 테스트를 찾으면 됩니다. 모든 빈칸을 한꺼번에 메울 필요는 없습니다. 지금 필요한 동작 하나를 정확히 설명하는 읽기는 그 자체로 완성될 수 있습니다.

## 정리하면

- 네 런타임 라이브러리는 구독을 공유하지만 상태의 주인, 알림 정책, 해제의 의미가 다릅니다.
- 동일성은 저장소 상태, 폼 관심 항목, 관찰 결과 등 서로 다른 경계에서 판단됩니다.
- 기본 클래스의 훅 호출과 하위 클래스의 첫 연결·마지막 해제 조건을 구별해야 합니다.
- 빌드 도구도 상태와 캐시를 가질 수 있습니다. 중요한 차이는 그 상태가 해결하는 문제입니다.
- 새 원본에서는 버전을 맞추고 동작 하나를 골라 구현, 테스트, 실제 실행을 연결합니다.

다섯 라이브러리를 읽으며 가장 크게 배울 점은 좋은 설명이 이름보다 경계에 있다는 사실입니다. 상태 관리, 폼, 캐시, 헤드리스 컴포넌트, 컴파일러라는 이름만으로는 값을 어디에 두고 언제 비교하며 무엇을 남기는지 알 수 없습니다. 실제 줄을 읽고 입력을 바꾸어 보아야 그 경계가 드러납니다. 그리고 그때 얻은 질문은 다른 라이브러리에서도 다시 사용할 수 있습니다.

다음 장은 여러분이 열 원본의 첫 파일입니다. 평소 호출하던 함수 하나를 골라 그 안으로 들어가 보겠습니다. 파일 전체를 이해할 필요는 없습니다. 그 함수의 결정 하나를 설명할 수 있을 때, 이전에는 사용법 뒤에 가려져 있던 코드가 읽히기 시작할 것입니다.
