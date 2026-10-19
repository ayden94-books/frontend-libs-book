# 2장. 구독은 콜백 목록보다 수명에 가깝다

이 장의 질문은 “누군가 데이터를 보고 있다는 사실을 어떻게 표현하는가”다. 이벤트를 알리는 코드를 만들면서 첫 구독과 마지막 해제를 구분하는 작은 기반 클래스를 작성한다. 이 기반은 뒤에서 QueryCache, QueryObserver, MutationObserver, FocusManager가 함께 사용한다.

## 캐시의 값만 읽으면 화면은 멈춘다

컴포넌트 밖의 객체에서 값을 읽는 것과 그 값이 바뀔 때 React가 다시 렌더하는 것은 별개다. `cache.get(key)`가 올바른 값을 반환해도 이미 렌더한 화면에는 자동으로 알려지지 않는다. 공유 저장소를 만든 직후 필요한 두 번째 기능이 구독(subscribe)이다. 저장소는 관심 있는 함수를 등록하고, 변경 시 등록된 함수를 호출한다.

초기 구현을 배열로 생각할 수 있다. subscribe에서 배열 끝에 콜백을 넣고, 반환한 함수에서 해당 콜백을 제거한다. 그런데 같은 참조가 두 번 등록될 때 어떻게 처리할 것인가. 해제를 여러 번 호출하면 무엇이 일어나는가. 콜백이 자신을 해제하거나 다른 구독자를 추가하면서 알림을 받으면 순회는 어떻게 되는가. 이 질문의 답을 정하지 않으면 각 클래스의 구현이 서로 달라진다.

우리는 원본과 같은 핵심 선택을 한다. 저장소는 Set이다. 같은 함수 참조는 한 번만 남는다. subscribe 호출은 등록 이후 수명 훅을 호출하고, 반환된 해제 함수는 제거 이후 해제 훅을 호출한다. 기반 클래스는 어떤 사건을 알리는지, 알림을 동기 또는 비동기로 실행할지는 결정하지 않는다.

## 최소 구현: 저장과 수명만 갖는다

`labs/03-tanstack-query/mini/subscribable.ts`

```ts
export class Subscribable<TListener> {
  protected listeners = new Set<TListener>()

  subscribe = (listener: TListener): (() => void) => {
    this.listeners.add(listener)
    this.onSubscribe()
    return () => {
      this.listeners.delete(listener)
      this.onUnsubscribe()
    }
  }

  hasListeners(): boolean {
    return this.listeners.size > 0
  }

  protected onSubscribe(): void {}
  protected onUnsubscribe(): void {}
}
```

코드는 짧지만 순서가 계약이다. onSubscribe가 호출될 때 새 listener는 이미 Set에 들어 있다. 따라서 하위 클래스가 `listeners.size === 1`을 확인하면 자신이 처음 사용되기 시작했는지 알 수 있다. onUnsubscribe가 호출될 때 listener는 이미 제거되어 있다. 따라서 `!hasListeners()`는 마지막 사용자가 떠났다는 신호가 된다.

훅을 빈 메서드로 둔 이유는 모든 구독 가능한 객체가 외부 자원을 갖지는 않기 때문이다. 단순한 캐시 알림은 콜백만 보유하면 된다. 반면 FocusManager는 최초 구독에서 브라우저 이벤트를 붙이고 마지막 해제에서 제거할 필요가 있다. QueryObserver는 최초 구독에서 Query의 관찰자 목록에 들어가고 마지막 해제에서 빠져야 한다. 기반 클래스가 이 서로 다른 시작·종료 규칙을 직접 알 필요는 없다.

이름이 비슷하지만 여기서 onSubscribe는 React Hook이 아니다. 클래스가 하위 구현에 제공하는 확장 지점이다. React 렌더 규칙이나 Hook 호출 순서와 관계가 없다. 라이브러리 소스에서 “hook”이라는 단어를 읽을 때 함수 이름의 접두사만 보고 React API라고 추측하지 않아야 한다.

subscribe를 화살표 필드로 선언했으므로 `const { subscribe } = source`로 분리해도 this가 유지된다. 외부 스토어 API에 메서드를 콜백으로 전달하는 경우가 많기 때문에 이 참조 계약이 필요하다. 원본은 같은 목적을 생성자의 bind로 달성한다.

## 알림 메서드를 넣지 않은 이유

Subscribable에 `emit(value)`까지 넣으면 더 완성된 이벤트 버스처럼 보인다. 그러나 원본에서 listener의 인자는 클래스마다 다르다. Cache는 추가·제거·갱신 같은 이벤트를 보낼 수 있고, Observer는 계산된 결과를 보내며, FocusManager는 집중 상태 boolean을 보낸다. 알림을 언제 묶을지, 어떤 변경을 무시할지도 다르다.

기반 클래스에 일률적인 emit을 넣으면 모든 하위 클래스가 같은 알림 정책을 따르거나, 나중에 기반 정책을 우회해야 한다. 이 실습에서는 등록과 수명이라는 공통 부분만 끌어올린다. 알림의 인자와 조건은 각 소유자가 정한다. 추상화의 크기를 “중복된 줄 수”보다 “동일하게 유지되어야 하는 계약”으로 정하는 예다.

또한 구독자 목록을 외부에 직접 노출하지 않는다. protected이므로 하위 클래스가 전달을 구현할 수 있지만 사용자 코드가 `listeners.clear()`로 무작정 삭제하는 API는 제공하지 않는다. 등록과 해제를 수명 훅과 함께 실행해야 자원 정리가 유지되기 때문이다. Set의 크기만 0으로 바꾸고 onUnsubscribe를 건너뛰면 브라우저 이벤트가 계속 붙어 있을 수 있다.

## 같은 콜백을 두 번 등록하면

실습 테스트의 Counter는 onSubscribe와 onUnsubscribe가 호출된 횟수를 기록하고 전달받은 숫자를 알린다.

`labs/03-tanstack-query/02-subscribable/subscribable.test.ts`

```ts
class Counter extends Subscribable<(value: number) => void> {
  starts = 0
  stops = 0
  protected override onSubscribe() { this.starts++ }
  protected override onUnsubscribe() { this.stops++ }
  emit(value: number) { this.listeners.forEach((listener) => listener(value)) }
}
```

하나의 listener를 두 번 등록하면 Set에는 하나만 남는다. emit을 한 번 실행했을 때 listener는 한 번 불린다. 그러나 onSubscribe는 두 번 불린다. 등록 메서드 호출의 수와 저장된 listener의 수가 다르다는 뜻이다. 그래서 onSubscribe가 불릴 때마다 무조건 네트워크 요청이나 전역 이벤트 등록을 하면 안 된다. 실제 수를 검사하는 책임은 하위 클래스에 있다.

같은 listener를 중복 등록한 뒤 어느 해제 함수를 호출해도 Set에서 그 listener가 제거된다. 이것은 참조 횟수를 보유하는 구독 방식이 아니다. 같은 함수가 독립된 두 소유자의 구독을 표현해야 한다면 두 개의 래퍼 함수로 참조를 구분해야 한다. 원본의 [Subscribable 테스트](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/__tests__/subscribable.test.tsx#L75-L99)도 같은 함수 참조의 중복 제거와 분리된 subscribe 호출을 검증한다.

이미 해제한 해제 함수를 다시 호출하면 Set.delete는 상태를 더 바꾸지 않는다. 다만 현재 실습과 원본 모두 onUnsubscribe 호출은 다시 실행한다. 따라서 “해제 함수가 멱등적이다”라는 표현도 조심해야 한다. listener 집합의 결과는 반복 호출에 안정적이지만, 하위 클래스의 훅이 실행되는 횟수까지 한 번이라고 보장하지 않는다. 정리 함수가 여러 번 불려도 안전하도록 설계하는 이유가 여기에 있다.

## 원본 읽기: bind와 수명 훅

원본 `packages/query-core/src/subscribable.ts` — [생성자와 subscribe](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/subscribable.ts#L6-L38)

```ts
  constructor() {
    this.subscribe = this.subscribe.bind(this)
  }
```

원본은 prototype 메서드인 subscribe를 인스턴스 생성 시 bind한다. 실습의 화살표 필드와 구현 모양은 다르지만 메서드를 분리해서 호출해도 인스턴스를 잃지 않는다는 학습 계약은 같다. 어느 방식이 항상 더 좋다고 일반화할 필요는 없다. 소스에서는 외부에 넘기는 메서드의 참조가 어떻게 고정되는지 확인하면 된다.

원본의 [등록·해제 본문과 hasListeners](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/subscribable.ts#L28-L45)는 실습과 같은 순서로 동작한다. 원본의 타입 매개변수에는 Function 제약이 있지만, 기반 클래스에서 직접 호출하지 않으므로 실습은 TListener 자체에 제약을 두지 않았다. 실제 하위 클래스에서는 함수 타입을 넣는다.

이 작은 파일만 읽고 “구독하면 요청한다”고 결론 내릴 수는 없다. 다음 파일을 따라가야 한다. [QueryObserver.onSubscribe](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryObserver.ts#L113-L135)는 listener 수가 1일 때 Query에 관찰자를 추가한다. 그 뒤 마운트 정책상 필요하면 요청하고, 아니면 결과를 다시 계산한다. 타이머도 그 경계에서 갱신한다. 요청을 결정하는 것은 Subscribable이 아니라 QueryObserver다.

FocusManager의 [onSubscribe와 onUnsubscribe](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/focusManager.ts#L39-L52)는 외부 이벤트 핸들러를 유지하는 데 같은 훅을 쓴다. 마지막 사용자가 사라지면 cleanup을 실행하고 참조를 비운다. 그 결과 나중에 새 사용자가 생기면 이벤트 등록을 다시 시작할 수 있다.

## 구독의 두 층을 그림으로 읽기

QueryObserver에는 listener 집합이 있고 Query에는 observer 목록이 있다. 둘을 같은 구독 목록이라고 보면 헷갈린다. React가 Observer 결과를 듣는 것이 한 층이다. Observer가 Query 변경을 듣는 것이 다른 층이다. 하나의 Observer에 listener가 여러 개 붙어도 Query에는 그 Observer 하나만 등록되는 것이 자연스럽다.

예를 들어 listener A가 등록되어 수가 1이 되면 Observer가 Query에 붙는다. listener B가 추가되어 수가 2가 되어도 Query에 또 붙일 필요는 없다. A가 떠나 수가 1이면 Query 관찰은 유지한다. B가 떠나 수가 0이면 그제야 Query에서 빠진다. 이 순서가 유지되어야 하나의 소비자가 떠났다는 이유로 다른 소비자의 갱신까지 멈추지 않는다.

Query 쪽에서도 마지막 Observer가 떠나는 순간이 중요하다. 그때 곧바로 데이터를 삭제하는 것이 아니라 GC 타이머를 예약할 수 있다. 따라서 구독 수명은 렌더링 성능의 문제가 아니라 데이터 보관 정책의 입력이 된다. 8장의 gcTime이 이 장의 hasListeners 및 관찰자 수와 연결된다.

반대로 화면의 숨김과 구독 해제는 동일하지 않을 수 있다. 컴포넌트가 여전히 마운트되어 있고 훅이 구독 중이면 화면에 보이지 않아도 Observer는 남아 있다. 비활성 탭에서의 재요청을 막는 것은 다른 정책이다. FocusManager와 Observer의 refetch 조건이 그 정책을 담당한다. 한 가지 “활성”이라는 단어로 구독 여부, enabled 여부, 탭 가시성을 모두 표현하지 않는 것이 중요하다.

## 재진입과 알림 순회

listener 안에서 구독을 해제할 수 있다. 더 나아가 새 listener를 추가하거나 다른 상태를 변경할 수도 있다. 이를 재진입(reentrancy)이라고 부를 수 있다. 등록과 해제를 만드는 것만으로 알림 순회의 모든 의미가 결정되지는 않는다.

실습 Counter는 Set을 그대로 순회한다. 따라서 순회 중 집합이 바뀌는 의미는 자바스크립트 Set 순회 규칙에 따른다. 이 Counter는 구독 계약을 설명하기 위한 테스트용 도구다. 실제 미니 Query의 dispatch는 `[...]`로 observer 목록을 복사한 뒤 순회한다. 현재 알림의 대상이 전달 도중 달라지지 않게 하려는 선택이다.

원본 [Query의 dispatch 끝부분](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/query.ts#L962-L1069)에서도 observer 배열의 복사본으로 통지한다. 반면 모든 Subscribable 하위 클래스가 같은 복사 정책을 사용하는 것은 아니다. 기반 클래스가 notify를 제공하지 않는다는 설계는 이런 차이를 허용한다.

알림 중 예외가 나면 나머지 listener에게도 계속 알릴 것인지 역시 별도의 계약이다. 미니 Subscribable은 예외를 잡지 않는다. 오류를 조용히 무시하는 공통 래퍼를 넣으면 디버깅할 오류가 사라질 수 있고, 사용자 콜백이 실패했다는 사실을 누가 다룰지도 불명확해진다. 학습 단계에서는 알림 콜백이 정상 종료한다는 전제를 분명히 두고 필요한 곳의 예외 정책만 나중에 다룬다.

## 무엇을 테스트해야 하는가

구독 코드의 테스트는 내부 Set 자체보다 외부 계약을 보면 된다. listener가 호출되는가, 해제 후 호출되지 않는가, 같은 참조가 중복 전달되지 않는가, hasListeners가 마지막 해제 후 false인가, 메서드를 분리해도 동작하는가를 확인한다. 순서가 중요한 훅은 Counter처럼 관찰 가능한 기록으로 검사한다.

시간이 필요하지 않으므로 타이머를 쓸 이유가 없다. subscribe를 호출한 직후 Set에 추가되고 훅도 동기적으로 실행된다. “잠시 기다리면 붙는다”는 테스트는 이 계약을 흐릴 뿐이다. 다음 장의 QueryCache도 생성과 조회는 동기적이다. 요청 완료만 비동기일 뿐, 요청의 소유 객체를 확보하는 과정까지 비동기일 필요는 없다.

테스트를 확장할 때는 구독자 수가 0에서 1, 1에서 2, 2에서 1, 1에서 0으로 변하는 경로를 명시적으로 적는다. 각 단계에서 외부 자원 등록이 몇 번 이루어져야 하는지 먼저 정하면 중복 이벤트 핸들러와 조기 해제 오류를 쉽게 찾을 수 있다. 이는 React의 개발 중 반복 마운트 같은 특정 실행 모드를 외우는 것보다 일반적인 자원 수명 검증법이다.

## 원본과의 차이

- 미니 subscribe는 화살표 필드이고 원본은 생성자에서 bind한 메서드다.
- 기반 타입의 함수 제약은 단순화했다. 구독 대상이 실제 함수라는 계약은 하위 클래스 타입에서 유지한다.
- 미니 테스트용 Counter의 emit은 Query의 알림 순회 정책을 대신하지 않는다. Query에서는 현재 observer 목록을 복사한다.
- 구독 함수 자체에 오류 격리, 비동기 예약, 이벤트 필터를 넣지 않는다. 원본도 그런 책임을 이 기반 클래스 하나에 몰아넣지 않는다.

## 정리와 연습 문제

Subscribable은 “변경을 알리는 클래스”라기보다 “관심을 등록하고 해제하는 수명 규약”이다. 첫 사용자가 생기고 마지막 사용자가 사라지는 시점은 네트워크, 이벤트, 타이머, 캐시 보관 정책을 연결하는 공통 입력이 된다.

1. Counter에 외부 자원 등록 횟수를 추가하되 첫 listener에서만 늘어나게 하라. onSubscribe 호출 횟수와 자원 등록 횟수가 다를 수 있음을 테스트한다.
2. 두 해제 함수를 서로 다른 순서로 호출하는 테스트를 작성한다. 마지막 해제 전에는 hasListeners가 true라는 계약을 보호한다.
3. 같은 listener의 중복 등록을 참조 횟수 방식으로 바꾸면 어떤 의미가 달라지는지 설명한다. Map에 횟수를 넣는 방향은 가능하지만 원본과 다른 계약이므로 비교 테스트를 함께 바꿔야 한다.
