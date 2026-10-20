# 2장. 구독자가 생겼다는 사실도 상태입니다

`subscribable.ts`에서 알림을 보내는 함수를 찾는다면 파일 끝까지 내려가도 찾을 수 없습니다. 이름으로 보아 이벤트를 모아 보내는 작은 장치일 것 같지만, 정작 이 클래스에는 `emit`도 `notify`도 없습니다. 리스너를 넣고 빼는 코드와 비어 있는 메서드 두 개가 거의 전부였습니다. 무엇을 알려 줄지도, 언제 알려 줄지도 이 파일은 정하지 않습니다.

그런데 이 작은 클래스의 자식은 많습니다. QueryCache, MutationCache, 두 종류의 Observer, FocusManager와 OnlineManager까지 같은 기반을 사용합니다. 데이터의 변화와 브라우저 연결 상태가 같은 이벤트일 리는 없습니다. 원본이 공유하려는 것은 사건의 내용이 아니라, 누군가 듣기 시작하고 모두 듣기를 그만두었다는 사실입니다. 이번 장에서는 그 사실이 어떻게 요청과 타이머의 수명까지 이어지는지 읽겠습니다.

## 읽기와 듣기는 다른 약속입니다

캐시에서 값을 한 번 읽으면 그 순간의 데이터만 얻습니다. 그 뒤 다른 코드가 캐시를 바꾸어도 이미 읽은 변수에 소식이 도착하지는 않습니다. 화면이 계속 최신 값을 보여 주려면 변화에 관심을 등록하고, 더 이상 필요하지 않을 때 그 관심을 거둬야 합니다. 이것을 **구독(subscription)**이라고 부릅니다. 구독은 값을 복사하는 방법이 아니라 이후 변화와 연결되는 방법입니다.

이 연결에는 시작과 끝이 있습니다. 구독할 때마다 새 요청이나 브라우저 이벤트를 등록한다면 구독자가 늘수록 같은 일이 반복됩니다. 반대로 객체를 만들 때 모든 자원을 준비하고 영원히 유지한다면 실제로 아무도 보지 않는 객체도 계속 일을 합니다. 원본은 공통 기반이 리스너 목록을 관리하게 하고, 자식 클래스가 그 목록의 크기를 보고 필요한 자원을 붙이거나 떼게 합니다.

그러므로 구독자를 세는 일은 알림을 몇 번 보낼지 계산하는 데만 쓰이지 않습니다. 객체가 활동 중인지 판단하는 입력이기도 합니다. QueryObserver는 첫 리스너가 생겼을 때 Query에 자신을 붙이고, 마지막 리스너가 사라지면 타이머를 정리합니다. FocusManager는 실제로 누군가 관심을 갖기 시작했을 때 브라우저 이벤트를 듣습니다. 같은 등록 API가 서로 다른 자원의 수명에 연결되는 것입니다.

## Set 하나와 바인딩 한 줄

클래스의 첫 부분을 보겠습니다. `listeners`는 인스턴스 필드이므로 객체마다 별도의 집합을 갖습니다. 한 캐시의 구독자가 다른 캐시의 알림까지 받는 전역 목록은 아닙니다.

```ts
// =======================
// 예제 2.1: 리스너 집합과 subscribe 바인딩 (packages/query-core/src/subscribable.ts 6~11행)
// =======================
export class Subscribable<TListener extends Function> {
  protected listeners = new Set<TListener>()

  constructor() {
    this.subscribe = this.subscribe.bind(this)
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/subscribable.ts#L6-L11)

`Set`은 같은 함수 참조를 한 번만 저장합니다. 함수 몸체가 같다는 뜻은 아닙니다. `() => update()`를 두 번 만들면 두 함수는 다른 참조이므로 모두 들어갑니다. 반면 동일한 함수를 두 번 넘기면 원소는 하나입니다. 중복 여부를 비교하는 별도의 조건문을 쓰지 않고 자료구조의 규칙을 사용한 것입니다.

이 선택은 등록 횟수를 세는 방식과 다릅니다. 같은 함수를 두 번 구독했다고 그 함수에 대한 소유권이 두 개 생기지 않습니다. 반환된 해제 함수 중 하나만 호출해도 집합에서 그 함수가 사라집니다. 두 독립적인 소비자가 같은 콜백을 공유하면서 각자의 해제 시점을 갖고 싶다면 이 계약을 주의해야 합니다. 독립적인 구독이라면 독립적인 함수 참조가 필요합니다.

생성자의 `bind`는 사용자가 `subscribe`를 따로 꺼내 호출할 때 필요합니다. 클래스의 일반 메서드는 호출 방식에 따라 `this`가 달라질 수 있습니다. 리액트 어댑터처럼 함수를 인자로 전달하는 코드가 올바른 인스턴스를 계속 가리키게 하려면 한 번 묶어 두는 편이 편리합니다. 원본 테스트의 `should keep a stable subscribe reference when destructured`도 메서드를 구조 분해한 뒤 등록과 해제가 되는지 확인합니다.

그렇다면 모든 메서드를 바인딩하면 더 안전하지 않을까요? 원본은 그렇게 하지 않습니다. 콜백으로 전달할 `subscribe`만 여기서 묶고, Observer의 결과에 들어가는 `refetch`나 MutationObserver의 `mutate`는 각 클래스의 `bindMethods`에서 묶습니다. 필요한 공개 호출 형태에만 비용을 지불하는 선택입니다. `hasListeners`를 무심코 따로 꺼내 호출하는 계약까지 이 생성자가 보장하는 것은 아닙니다.

제네릭도 같은 최소한의 역할을 합니다. `TListener extends Function`이라고만 적어서 리스너 인자를 고정하지 않습니다. QueryCache는 이벤트 객체를 넘기고, FocusManager는 boolean을 넘기며, QueryObserver는 파생 결과를 넘깁니다. 이들을 억지로 공통 이벤트 객체로 바꾸지 않고, 공통 기반에는 함수라는 사실만 남겨 둡니다. 알림 내용은 실제 사용자가 정하는 구조입니다.

## onSubscribe는 첫 번째 등록만 뜻하지 않습니다

등록 메서드는 짧아서 조건을 빠뜨리기 쉽습니다. 여기에는 집합의 크기가 1인지 확인하는 분기가 없습니다.

```ts
// =======================
// 예제 2.2: 등록과 해제의 공통 흐름 (packages/query-core/src/subscribable.ts 28~37행)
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

`listeners.add`를 실행한 뒤 언제나 `onSubscribe`를 호출합니다. 같은 함수라서 Set의 크기가 늘지 않았어도 마찬가지입니다. 반환하는 해제 함수도 `delete`가 실제로 원소를 지웠는지 확인하지 않고 `onUnsubscribe`를 호출합니다. 따라서 이 두 메서드의 의미는 처음 시작과 마지막 종료가 아니라, 등록 호출 뒤와 해제 호출 뒤에 해당합니다.

원본 `subscribable.test.tsx`에는 `should call onSubscribe once per subscribe call`이라는 테스트가 있습니다. 여기서 보장하는 것은 메서드 호출마다 훅을 한 번 실행한다는 사실입니다. 또 `should deduplicate the same listener reference`는 같은 함수를 반복해서 넣어도 하나만 남고, 한 해제만으로 없어지는지를 따로 확인합니다. 등록 호출 횟수와 리스너 수가 다른 축이라는 점이 테스트에서도 분리되어 있습니다.

해제 함수를 두 번 호출하면 어떻게 될까요? 첫 호출은 함수를 지우고, 두 번째 호출의 `delete`는 아무것도 지우지 않습니다. 그러나 `onUnsubscribe`는 두 번 모두 실행됩니다. 따라서 집합의 최종 상태만 보면 반복 해제는 안전하지만, 훅에 연결된 모든 부수 효과까지 한 번만 실행된다고 일반화할 수는 없습니다. 자식 클래스가 남은 리스너와 자원 상태를 확인해야 합니다.

이런 구현이 거칠어 보일 수도 있습니다. 기반 클래스에 첫 등록과 마지막 해제 조건을 넣으면 자식이 더 편하지 않을까요? 하지만 자식마다 필요한 신호가 다릅니다. 어떤 객체는 매 등록 때 결과를 갱신하고 싶을 수 있고, 어떤 객체는 자원이 실제로 설치되어 있는지를 봐야 합니다. 공통 기반이 너무 구체적인 수명 정책을 약속하면 자식은 그 정책을 우회하는 코드를 다시 갖게 됩니다.

`subscribe`가 현재 값을 즉시 돌려주거나 리스너에게 호출해 주지 않는 점도 중요합니다. 등록만으로 알림이 오지 않을 수 있습니다. 현재 값이 필요하면 별도의 읽기 API를 사용해야 합니다. 읽기와 등록을 하나로 합치면 초기 통지인지 실제 변경 통지인지 구분하는 약속이 추가로 필요합니다. 원본은 그 부분을 Observer의 `getCurrentResult`와 프레임워크 연결에 맡깁니다.

## 빈 메서드가 책임의 경계를 만듭니다

기반 클래스가 제공하는 판단은 리스너가 하나라도 있는지뿐입니다. 훅 자체는 아무 일도 하지 않습니다.

```ts
// =======================
// 예제 2.3: 리스너 존재 여부와 확장 지점 (packages/query-core/src/subscribable.ts 43~61행)
// =======================
  hasListeners(): boolean {
    return this.listeners.size > 0
  }

  /**
   * Called after a listener is added. Does nothing here; subclasses override it, e.g. to start
   * tracking what they observe once the first listener subscribes.
   */
  protected onSubscribe(): void {
    // Do nothing
  }

  /**
   * Called after a listener is removed. Does nothing here; subclasses override it, e.g. to clean up
   * once the last listener unsubscribes.
   */
  protected onUnsubscribe(): void {
    // Do nothing
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/subscribable.ts#L43-L61)

`protected`는 밖에서 호출하는 API가 아니라 자식 클래스가 사용하는 자리라는 뜻입니다. 앱 코드가 `onSubscribe`를 직접 호출해서 생명주기를 흉내 낼 필요는 없습니다. 먼저 리스너 목록을 바꾼 뒤 훅을 호출하는 순서가 기반 클래스의 계약이기 때문입니다. 목록이 바뀌기 전에 훅을 부르면 자식이 보는 크기는 실제 새 상태와 어긋납니다.

이처럼 부모가 순서를 정하고 자식이 일부 단계를 채우는 구조는 **템플릿 메서드(template method)**의 작은 형태로 볼 수 있습니다. 다만 여기서는 거대한 상속 계층을 만들려는 것이 아닙니다. 등록과 해제의 반복 코드를 한곳에 두고, 그 직후의 판단만 열어 둔 정도입니다. 공통화한 부분보다 공통화하지 않은 부분을 보는 편이 이 클래스의 의도를 더 잘 설명합니다.

특히 기반에는 `notify`가 없습니다. 알림의 인자도 없고, 순회 중 리스너가 바뀌면 어떻게 할지도 여기서는 정하지 않습니다. 오류를 던지는 리스너를 격리할지, 예약해서 호출할지, 특정 속성이 바뀐 경우에만 호출할지는 각 자식의 책임입니다. 같은 구독 API를 물려받았다는 사실만으로 알림의 모든 동작까지 같다고 생각하면 안 됩니다.

## Observer는 리스너 수를 보고 Query에 붙습니다

공통 기반의 빈자리를 가장 잘 보여 주는 곳은 `queryObserver.ts`입니다. 이 클래스는 첫 리스너가 생기면 Query를 관찰하기 시작합니다.

```ts
// =======================
// 예제 2.4: 첫 리스너와 마지막 리스너 (packages/query-core/src/queryObserver.ts 113~131행)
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

등록 직후의 Set 크기가 1일 때만 `addObserver`를 호출합니다. Observer 하나에 리스너가 두 개 붙어도 Query에는 Observer 하나만 등록됩니다. 즉 Query가 세는 것은 리액트 컴포넌트 수라는 고정된 개념도, 임의의 콜백 수라는 개념도 아닙니다. 자신을 관찰하는 Observer 객체의 수입니다. 리액트 훅은 보통 하나의 Observer를 만들지만 코어는 그 사용 방식에 묶여 있지 않습니다.

첫 등록에서는 마운트 시 요청 조건을 검사하고, 요청하지 않는 경우에는 결과를 갱신합니다. 이어서 신선도 타이머와 주기적 재요청 타이머를 준비합니다. 생성자에서 이것을 모두 실행하지 않기 때문에, Observer를 만들어 결과를 미리 읽는 것과 실제로 지속해서 관찰하는 것을 나눌 수 있습니다. 6장에서 리액트 렌더와 커밋 사이를 읽을 때 이 구분이 다시 필요합니다.

마지막 해제에서는 `destroy`를 부릅니다. 그 메서드는 리스너 집합을 비우고 두 타이머를 정리하며 현재 Query에서 Observer를 제거합니다. 데이터 자체를 삭제하지는 않습니다. 화면이 관심을 거두는 일과 캐시가 값을 버리는 일은 다른 수명입니다. Query는 다른 Observer가 남았는지 확인하고, 없다면 자신의 GC 정책에 따라 나중에 제거될 기회를 얻습니다.

```ts
// =======================
// 예제 2.5: Observer의 자원 정리 (packages/query-core/src/queryObserver.ts 166~171행)
// =======================
  destroy(): void {
    this.listeners = new Set()
    this.#clearStaleTimeout()
    this.#clearRefetchInterval()
    this.#currentQuery.removeObserver(this)
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L166-L171)

여기서 `listeners = new Set()`은 기존 집합을 비우는 것과 비슷해 보이지만 새 집합으로 교체하는 코드입니다. 이전에 반환된 해제 함수는 `this.listeners`를 다시 읽기 때문에 새 집합을 대상으로 동작합니다. 오래된 해제 함수가 어느 인스턴스와 어떤 함수 참조를 기억하는지 생각하면, 구독 토큰을 아무 곳에나 보관해서 재사용하는 방식이 왜 위험한지 이해할 수 있습니다. 등록한 연결은 등록한 쪽에서 끝내는 것이 가장 명확합니다.

동일한 리스너를 반복 등록하면 크기가 계속 1인 상태에서 `onSubscribe`가 다시 실행될 수 있다는 점도 보입니다. 기반 클래스가 첫 번째 호출을 보장하지 않는다는 앞의 설명과 연결됩니다. Query의 `addObserver`는 이미 들어 있는 Observer를 다시 넣지 않지만, 이것이 모든 자식의 부수 효과가 자동으로 중복 제거된다는 뜻은 아닙니다. 자료구조의 중복 제거와 동작의 중복 제거를 각각 확인해야 합니다.

## Query가 관찰자를 세는 이유

Observer의 첫 구독이 도착한 뒤 Query 쪽에서는 무엇을 할까요? 배열에 Observer를 추가하고, 예정된 GC를 취소합니다.

```ts
// =======================
// 예제 2.6: 관찰자가 생기면 GC를 중단합니다 (packages/query-core/src/query.ts 612~621행)
// =======================
  addObserver(observer: QueryObserver<any, any, any, any, any>): void {
    if (!this.observers.includes(observer)) {
      this.observers.push(observer)

      // Stop the query from being garbage collected
      this.clearGcTimeout()

      this.#cache.notify({ type: 'observerAdded', query: this, observer })
    }
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L612-L621)

이 코드는 리스너 등록이 메모리 수명에 영향을 주는 지점을 보여 줍니다. 데이터가 최근에 갱신되었는지보다 지금 누군가 보고 있는지가 삭제 여부에 먼저 영향을 줍니다. 반대로 마지막 Observer가 사라지면 Query는 진행 중인 작업의 취소 가능성을 살피고 GC를 예약합니다. 요청이 신호를 사용하지 않는 경우에는 작업 자체를 끝까지 진행해 결과를 캐시에 남길 수도 있습니다.

여기서 기반 `Subscribable`이 네트워크 취소까지 담당했다면 문제가 생겼을 것입니다. QueryCache의 구독자가 사라졌다는 이유로 모든 Query 요청을 취소해서는 안 됩니다. 개발 도구가 캐시 이벤트를 듣다가 그만둔 것일 수도 있기 때문입니다. 같은 구독 해제라도 무엇의 관심이 사라졌는지에 따라 의미가 다릅니다. 각 객체가 자기 자원만 정리하게 하는 것이 이 계층의 핵심입니다.

캐시 구독과 데이터 관찰도 구분해야 합니다. `queryCache.subscribe`는 Query가 추가되거나 갱신되었다는 이벤트를 받습니다. 이 구독 자체는 각 Query의 Observer 목록에 들어가지 않습니다. 따라서 캐시 전체를 감시하는 리스너가 존재한다고 모든 데이터가 사용 중인 것으로 계산되지 않습니다. 로그와 개발 도구를 붙였다는 이유로 캐시가 영원히 수집되지 않는 일을 피하는 구조입니다.

## 같은 기반 위에서도 알림 정책은 다릅니다

QueryCache의 `notify`는 이벤트를 모든 리스너에게 전달합니다. 이 메서드는 부모가 아니라 QueryCache에 있습니다.

```ts
// =======================
// 예제 2.7: 캐시가 직접 정한 알림 내용 (packages/query-core/src/queryCache.ts 362~368행)
// =======================
  notify(event: QueryCacheNotifyEvent): void {
    notifyManager.batch(() => {
      this.listeners.forEach((listener) => {
        listener(event)
      })
    })
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryCache.ts#L362-L368)

`notifyManager.batch`가 감싸고 있지만 이 안의 `forEach`는 즉시 실행됩니다. `batch`는 그 안에서 별도로 예약되는 알림을 묶는 경계이지, 전달받은 함수를 무조건 나중으로 보내는 함수가 아닙니다. 그래서 `setQueryData`를 호출한 바로 다음 줄에서 캐시 리스너가 기록한 이벤트를 확인할 수 있습니다. 리액트 쪽에서는 별도의 `batchCalls`를 거쳐 예약되는 경로가 있으므로 두 경로를 섞어 이해하지 않아야 합니다.

QueryCache는 Set을 직접 순회합니다. 알림 중 아직 방문하지 않은 리스너를 삭제하면 그 리스너는 호출되지 않을 수 있고, 새 리스너를 추가하면 같은 순회에 포함될 수 있습니다. 반면 앞 장의 Query는 Observer 배열을 `slice()`로 복사했습니다. 두 곳 모두 구독을 다루지만 자료구조와 보호하려는 동작이 다르므로 같은 순회 방식을 강요하지 않습니다.

또 이 `forEach`에는 리스너 오류를 잡는 `try/catch`가 없습니다. 한 리스너가 동기 오류를 던지면 이후 순회가 끝까지 실행된다는 보장을 이 코드에서 찾을 수 없습니다. 이를 보고 오류 격리 기능을 실습에 덧붙이면 원본과 다른 계약을 만들게 됩니다. 이 책에서는 그런 기능을 상상해 확장하기보다, 알림 콜백에서 오류가 나지 않도록 호출자가 책임져야 하는 경계를 그대로 읽습니다.

QueryObserver는 또 다른 정책을 가집니다. 전체 결과가 달라도 사용자가 읽은 속성은 그대로라면 자신의 리스너에게 알리지 않을 수 있습니다. 그렇더라도 캐시에는 Observer 결과가 갱신되었다는 이벤트를 보냅니다. 같은 변화가 서로 다른 구독자에게 다른 의미를 갖기 때문입니다. 자세한 속성 추적은 5장에서 읽지만, 여기서는 공통 기반이 그 선택을 막지 않는다는 점만 기억하면 됩니다.

## 브라우저 리스너도 구독자의 수명에 맞춥니다

FocusManager는 콜백 목록보다 브라우저 이벤트 등록 여부가 중요합니다. 이 클래스는 정리 함수가 있는지 확인하고 필요한 경우에만 이벤트를 설치합니다.

```ts
// =======================
// 예제 2.8: 환경 이벤트의 설치와 정리 (packages/query-core/src/focusManager.ts 39~50행)
// =======================
  protected override onSubscribe(): void {
    if (!this.#cleanup) {
      this.setEventListener(this.#setup)
    }
  }

  protected override onUnsubscribe() {
    if (!this.hasListeners()) {
      this.#cleanup?.()
      this.#cleanup = undefined
    }
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/focusManager.ts#L39-L50)

여기서는 `listeners.size === 1` 대신 `#cleanup`의 존재를 검사합니다. 현재 설치된 이벤트를 제거할 방법이 있으면 이미 자원이 준비된 것으로 보는 것입니다. 모든 리스너가 사라지면 정리 함수를 실행하고 `undefined`로 돌려놓습니다. 다음 구독이 왔을 때 다시 설치할 수 있게 종료 기록까지 초기화합니다.

이벤트 설치 함수를 바꾸는 `setEventListener`도 이전 정리 함수를 먼저 실행합니다. 그래야 같은 브라우저 사건을 새 리스너와 옛 리스너가 동시에 보고 중복 통지하지 않습니다. 구독자가 있다는 논리 상태와 실제 환경 자원이 설치되었다는 상태를 같이 맞추는 것입니다. 따라서 단순히 boolean 하나로 활성 여부를 기록하는 것보다, 자원을 해제할 함수 자체를 보관하는 방식이 유용합니다.

FocusManager가 현재 값을 알아내는 방법까지 Subscribable에 넣지 않은 이유도 분명해집니다. QueryCache에는 브라우저 가시성이 필요 없고, MutationObserver에는 `document`가 없어야 합니다. 공통 기반은 등록·해제의 순서만 제공하고 외부 환경은 Manager에 남깁니다. 이 덕분에 코어 구독 모델을 테스트하려고 브라우저 이벤트를 모두 모방할 필요도 없습니다.

## 실습에서는 작은 기반을 공개 객체를 통해 확인합니다

`Subscribable`은 패키지의 공개 진입점에서 직접 내보내는 런타임 API가 아닙니다. 그래서 이 장의 `labs/03-tanstack-query/02-subscribable/subscribable.test.ts`는 설치된 `QueryCache`를 통해 물려받은 등록 동작을 확인합니다. 같은 리스너를 두 번 등록한 뒤 한 번 해제하면 더 이상 알림을 받지 않는지, 구조 분해한 `subscribe`도 같은 인스턴스를 사용하는지 검사합니다.

훅의 호출 횟수를 확인할 때는 QueryCache를 상속한 테스트용 클래스에서 보호된 훅만 기록합니다. 등록이나 해제 알고리즘을 다시 만들지는 않습니다. 이 작은 관찰 장치는 원본이 실제로 호출하는 확장 지점을 드러내기 위한 것입니다. 빈 메서드를 가진 기반 클래스를 통째로 복제해서 테스트하면 원본 계약이 바뀌어도 실습이 혼자 통과하는 문제가 생깁니다.

Observer 수명 테스트에서는 서로 다른 두 리스너를 붙이고 하나씩 해제합니다. 첫 해제 뒤에도 Query의 관찰자 수는 1이어야 하고, 마지막 해제 뒤에야 0이 되어야 합니다. 이 테스트는 리스너 수와 Observer 수를 의도적으로 구분합니다. 둘을 같은 것으로 세는 구현이라면 중간 상태에서부터 실패해야 합니다.

이 테스트들에는 실제 시간 대기가 필요하지 않습니다. 등록과 해제, 캐시 알림은 동기적인 경계에서 확인할 수 있습니다. 다만 Observer가 만들어 둔 타이머는 정리해야 하므로 테스트가 끝날 때 Observer와 Client의 수명을 닫습니다. 구독 테스트의 마지막 단언만 맞는 것보다, 테스트 자체가 만든 연결을 남기지 않는 것이 이 장의 내용에도 맞습니다.

## 정리하면

- Subscribable은 리스너 집합과 등록·해제 순서만 제공하며 알림 내용은 정하지 않습니다.
- Set은 같은 함수 참조를 중복 저장하지 않지만 등록 호출 횟수까지 줄이지는 않습니다.
- `onSubscribe`와 `onUnsubscribe`는 매 호출 뒤 실행되므로 자식이 수명 조건을 판단합니다.
- Observer의 구독, Query의 관찰자 수, 캐시 이벤트 구독은 서로 다른 연결입니다.
- 자식 클래스는 자신의 요청·타이머·브라우저 이벤트를 필요한 동안만 유지합니다.

이 파일에서 배울 점은 공통 기능을 만들 때 사건의 의미보다 사건이 지나가는 순서를 먼저 찾는 방법입니다. 등록한 뒤 확인하고, 해제한 뒤 확인한다는 작은 순서만 같아도 여러 객체가 같은 기반을 쓸 수 있습니다. 반대로 알림의 내용과 실행 정책까지 공통화했다면 각 객체의 책임은 더 흐려졌을 것입니다.

다음 장에서는 이 구독 기반 위에 있는 QueryCache를 읽습니다. 이제 관심을 등록하는 방법은 알았으니, 서로 다른 호출이 관심을 갖는 대상이 정말 같은 Query인지 판단할 차례입니다.
