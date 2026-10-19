# 2장. React 밖에 폼의 코어를 둔다

이 장의 질문은 “컴포넌트가 다시 실행되어도 같은 폼을 유지하려면 무엇을 React 밖으로 꺼내야 하는가”다. 목표는 입력값을 일반 객체에 담는 데 그치지 않는다. 값의 수명, 등록 정보의 수명, 알림의 경계를 하나의 제어 객체로 묶고 React는 그 객체를 보관하고 관찰하도록 만든다.

## 컴포넌트 함수가 폼 저장소가 될 수 없는 이유

컴포넌트 본문에서 매번 빈 객체를 만들고 이벤트가 그 객체를 수정하게 하면 첫 렌더에서는 그럴듯하게 동작한다. 그러나 부모가 다른 이유로 다시 렌더링하면 새 객체가 만들어진다. 이전 이벤트 핸들러가 기억하는 객체와 새 렌더에서 읽는 객체가 달라질 수도 있다. 폼의 수명을 컴포넌트 함수의 한 번 실행과 같게 놓은 것이 문제다.

그렇다고 모든 내부 정보를 `useState`에 넣을 필요는 없다. DOM ref 목록, 검증 규칙, 구독자 목록은 화면에서 직접 보여 줄 데이터가 아니다. 이런 내부 정보가 바뀔 때마다 React가 렌더링해야 한다는 계약도 없다. 렌더링에 필요한 것은 현재 값의 일부나 오류 상태의 일부일 수 있다.

먼저 생성 함수를 만든다. 생성 함수는 한 폼에 필요한 변수와 함수를 클로저(closure)로 묶어 돌려준다. 클로저 안의 변수는 외부에서 함부로 교체할 수 없고, 반환된 메서드는 같은 변수를 계속 참조한다. React와 관계없는 테스트에서도 생성 함수를 호출할 수 있으므로 코어의 상태 전이를 DOM 없이 확인하기 쉬워진다.

## 네 저장 공간은 서로 다른 질문에 답한다

원본 [`src/logic/createFormControl.ts` L163-L199](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L163-L199)를 열고 `_fields`, `_defaultValues`, `_formValues`, `_formState`의 초기화를 읽는다. 이름이 비슷하지만 목적이 다르다.

`_fields`는 “이 이름의 입력을 어떻게 다룰 것인가”에 답한다. DOM ref, 등록 여부, 검증 규칙 같은 메타데이터가 들어간다. `_formValues`는 “지금 제출 대상으로 삼을 값이 무엇인가”에 답한다. `_defaultValues`는 “무엇과 비교해 수정 여부를 판단할 것인가”에 답한다. `_formState`는 “사용자와 UI에 알려야 할 폼의 상태가 무엇인가”에 답한다.

예를 들어 `name` 입력에 새 DOM ref가 연결되어도 값 자체는 그대로일 수 있다. 기본값을 바꾸면 현재 값이 변하지 않았는데도 dirty 판정은 달라질 수 있다. 검증을 실행하면 값은 그대로인데 errors가 변한다. 서로 다른 변화가 존재하므로 하나의 객체를 복사하고 모두 다시 계산하는 방식보다 책임을 나누는 편이 상태 전이를 설명하기 좋다.

미니 구현은 원본의 중첩 등록 트리 대신 `Map<string, Field>`를 사용한다. 값과 오류는 이후 장에서 중첩 객체로 저장하지만 등록 정보는 전체 경로를 키로 하는 평면 맵이다. 따라서 등록 메타데이터를 재귀 탐색하는 복잡함을 줄일 수 있다. 원본을 읽을 때는 이 선택 차이를 잊지 않아야 한다.

`labs/02-react-hook-form/mini/createMiniControl.ts`

```ts
export function createMiniControl(options: FormOptions = {}) {
  let defaultValues = clone(options.defaultValues ?? {})
  let values = clone(defaultValues)
  let state = emptyState()
  let revision = 0
  let validationRun = 0
  const fields = new Map<string, Field>()
  const subject = createSubject<FormEvent>()
  const arrayIds = new Map<string, string[]>()
  let nextId = 0
```

`revision`과 `validationRun`은 비동기 검증 장에서 사용한다. `arrayIds`는 마지막 장에서 행의 정체성을 관리한다. 지금은 이 변수들도 한 폼에 속한다는 사실만 확인하면 된다. 모듈의 전역 변수로 놓으면 서로 다른 폼이 검증 실행 번호나 배열 ID 정보를 공유하게 된다. 생성 함수 안에 두면 폼 사이의 독립성이 자연스럽게 생긴다.

현재 값과 기본값을 각각 복제하는 이유도 중요하다. 기본값 객체를 그대로 현재 값으로 사용하면 중첩 값을 수정할 때 비교 기준까지 수정될 수 있다. 얕은 복사만 해도 깊은 객체는 공유된다. 복제 정책의 세부 사항은 5장에서 다루지만, 두 저장소의 소유권을 분리한다는 목적은 여기서부터 유지한다.

## 구독자는 코어의 존재를 알지만 React는 몰라도 된다

코어가 값을 바꿀 때 직접 `setState`를 호출하지 않도록 작은 subject를 만든다. subject는 알림을 받을 함수를 보관하고, 새 이벤트가 오면 그 함수를 호출한다. 구독 해제 함수는 해당 콜백을 목록에서 제거한다. 이 구현 어디에도 React import가 필요하지 않다.

`labs/02-react-hook-form/mini/createSubject.ts`

```ts
export function createSubject<T>() {
  const listeners = new Set<(event: T) => void>()
  return {
    next(event: T) {
      for (const listener of [...listeners]) {
        listener(event)
      }
    },
    subscribe(listener: (event: T) => void) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
```

배열로 복사한 뒤 순회하는 이유는 전달 중 구독 목록이 바뀌는 경우다. 앞 구독자가 뒤 구독자를 해제하더라도 이미 시작한 알림의 스냅샷(snapshot)은 끝까지 전달한다. 다음 알림부터는 해제된 구독자가 빠진다. `core.test.tsx`는 첫 구독자가 두 번째 구독자를 해제하고 `next(1)`, `next(2)`를 호출했을 때 뒤 구독자가 1만 받는지 확인한다.

이 정책은 반드시 유일한 정답인 것은 아니다. 전달 도중 해제된 구독자를 즉시 건너뛰도록 만들 수도 있다. 중요한 것은 코드와 테스트가 같은 정책을 표현하는 것이다. 구독 함수가 상태 업데이트를 일으키고 그 결과 컴포넌트가 언마운트되는 상황에서는, 순회 중 컬렉션 변경이 실제로 일어날 수 있다.

원본 [`src/utils/createSubject.ts` L17-L61](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/createSubject.ts#L17-L61)는 `Set`과 반복 횟수를 사용한다. 전달 중 unsubscribe가 발생하면 새 Set을 만들어 다음 전달의 목록을 바꾼다. 매 알림마다 전체 배열을 만드는 미니 구현과 달리, 변경이 필요한 순간에 복사한다.

두 구현은 완전히 같지는 않다. 원본은 현재 순회 중 같은 Set에 새 구독자가 추가되면 그 구독자도 현재 알림을 받을 수 있다. 미니 구현은 이미 배열 스냅샷을 만들었으므로 다음 알림부터 받는다. 이 차이는 [`src/__tests__/utils/createSubject.test.ts` L70-L160](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/__tests__/utils/createSubject.test.ts#L70-L160)의 전달 도중 추가·해제 사례를 읽으면 드러난다. 간단한 observer 패턴이라는 설명만으로는 이런 계약을 알 수 없다.

## 이벤트와 지속 상태를 섞지 않는다

폼 알림에는 두 종류의 정보가 필요하다. 하나는 `isDirty`, `errors`처럼 다음 렌더에서도 읽을 지속 상태다. 다른 하나는 “이번 변화가 `user.name`에서 발생했다”처럼 해당 알림에만 속하는 정보다. 후자를 영구 상태 객체에 계속 병합하면 다음 오류 갱신에 이전 이름이 붙어 전달될 수 있다.

미니 구현은 이 구분을 타입으로 드러낸다. `FormEvent`에는 `name`, `values`, `state`가 있고, `state`만 실제 `FormState`의 일부다. `name`은 선택적으로 붙는 변화의 원인이고, `values`는 값 구독자에게 제공할 스냅샷이다. `getState()`는 이벤트의 이름을 반환하지 않는다.

원본도 같은 문제를 처리한다. [`src/logic/createFormControl.ts` L2284-L2305](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L2284-L2305)의 `_setFormState`는 `name`, `type`, `values`를 분리하고 나머지 상태만 병합한다. 상태 subject의 페이로드(payload)가 곧 지속 상태 객체라는 가정은 이 코드에서 깨진다.

미니 구현은 `publish`에서 실제로 바뀐 상태 키만 추린다. `isDirty`가 이미 true인데 두 번째 문자를 입력했다고 다시 true 알림을 보낼 필요는 없다. 다만 값 자체는 바뀌었으므로 값 알림은 보낸다. 상태 구독자와 값 구독자가 같은 입력에 다르게 반응할 토대가 이곳에 생긴다.

`labs/02-react-hook-form/mini/createMiniControl.ts`

```ts
  function publish(patch: Partial<FormState>, name?: string, withValues = false) {
    const changed: Partial<FormState> = {}
    for (const key of Object.keys(patch) as (keyof FormState)[]) {
      if (!deepEqual(state[key], patch[key])) {
        Object.assign(changed, { [key]: patch[key] })
      }
    }
    state = { ...state, ...patch }
    if (withValues || Object.keys(changed).length) {
      subject.next({ name, state: changed, ...(withValues ? { values: clone(values) } : {}) })
    }
  }
```

이 함수는 먼저 이전 상태와 비교하고, 그다음 현재 상태를 교체하고, 마지막에 알림을 보낸다. 순서를 바꾸어 알림부터 보내면 구독자가 `getState()`로 읽는 값이 아직 과거 상태일 수 있다. “알림을 받았을 때 코어는 이미 새 상태다”라는 간단한 불변식이 구독자 구현을 쉽게 만든다.

복제된 `values`는 알림을 받은 구독자가 값을 수정해 코어를 몰래 바꾸지 못하게 한다. 이 정책은 안전한 학습 경계를 제공하지만 비용도 있다. 원본은 값 구독자가 있는지와 이름 매칭을 추적하여 필요한 경우에만 복제하는 분기를 가진다. [`createFormControl.ts` L213-L249](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L213-L249)의 `_valuesSubscribers`와 `_hasValuesSubscriber`를 함께 읽으면 알림 최적화가 단순한 렌더 차단보다 넓은 문제임을 알 수 있다.

## React에는 객체를 보관할 자리만 먼저 만든다

이제 `useMiniForm`이 생성 함수를 호출하도록 연결한다. 호출할 때마다 생성하면 처음 문제로 돌아간다. `useRef`에 한 번 만들어 둔 코어를 넣고 이후 렌더에서는 같은 객체를 사용한다.

`labs/02-react-hook-form/mini/useMiniForm.tsx`

```tsx
export function useMiniForm(options: FormOptions = {}) {
  const controlRef = useRef<MiniControl | null>(null)
  if (controlRef.current === null) { controlRef.current = createMiniControl(options) }
  const control = controlRef.current
  const formState = useMiniFormState(control)
```

`useRef(createMiniControl(options))`처럼 인수 자리에서 생성 함수를 직접 실행하지 않은 이유가 있다. ref가 이후 값을 무시하더라도 JavaScript는 인수 표현식을 먼저 평가한다. 그러면 매 렌더마다 버릴 코어를 만들게 된다. 조건문 안에서 null일 때만 생성하면 필요한 한 번만 만든다.

원본 [`src/useForm.ts` L51-L105](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useForm.ts#L51-L105)도 ref를 사용하지만, 외부에서 전달한 `formControl`이 바뀌는 경우까지 처리한다. 또한 옵션 변경을 코어에 전달하고, 제거된 옵션을 기본값으로 되돌리는 작업도 한다. 미니 구현은 처음 전달한 옵션으로 고정한다. 따라서 props로 `mode`를 바꾸는 실험을 할 때는 원본과 같은 동작을 기대해서는 안 된다.

구독은 렌더 본문이 아니라 layout effect에서 설치한다. 렌더는 여러 번 시작되거나 취소될 수 있는 계산 단계이고, 구독은 수명에 연결되는 자원이기 때문이다. effect의 반환값은 구독 해제 함수다. 컴포넌트가 사라지거나 control이 바뀌면 이전 구독을 제거한다. 구독을 생성해 놓고 반환값을 버리면 이미 사라진 화면을 위한 콜백이 계속 남는다.

## React 스냅샷과 코어의 현재 상태

원본은 React의 상태로 폼 상태 스냅샷을 보관하고, 그 스냅샷을 getter로 감싼다. 미니 구현의 `useMiniFormState`는 더 단순하게 현재 코어를 읽는 getter를 반환하고 필요한 알림에 렌더 카운터를 증가시킨다. 후자는 같은 객체를 오래 보관해도 최신 코어를 읽지만, 렌더마다 일관된 스냅샷이라는 원본의 모델과는 다르다.

이 차이는 코드를 짧게 만들기 위한 선택이며, 동시 렌더링(concurrent rendering) 전체를 설명하는 구현으로 받아들이면 안 된다. 외부 저장소를 React에 연결할 때는 구독 이전의 변화, 렌더 중 읽기와 commit 사이의 변화, 재연결 시점까지 고려해야 한다. 원본에는 `useResyncOnReconnect`를 사용하는 별도 경로도 있다. 이 부는 그 모든 생명주기까지 복제하지 않고, 구독 관심 범위를 이해하는 데 집중한다.

이 장의 코어 테스트는 React와 무관하게 현재값을 바꾸고 기본값과 반환된 스냅샷이 오염되지 않는지 검사한다. 훅 테스트는 `rerender()` 이후에도 control의 참조가 같고 사용자가 수정한 값이 유지되는지 검사한다. 두 테스트를 나누면 코어의 저장 책임과 React의 수명 책임을 따로 실패시킬 수 있다.

## 설계 판단을 테스트로 고정한다

`core.test.tsx`의 `values: nested writes` 사례에서는 `getValues()`가 돌려준 객체를 고의로 수정한다. 그 뒤 다시 읽은 코어의 값이 변하지 않아야 한다. 이 테스트는 외부 코드가 내부 값을 직접 바꿀 수 없다는 우리 구현의 계약이다. 원본의 공개 `getValues`가 모든 깊이에서 같은 복제 계약을 가진다고 일반화하는 테스트는 아니다.

`useMiniForm: parent rerender` 사례에서는 렌더 전후 control을 `toBe`로 비교한다. 단순히 값이 같다는 비교로는 새 코어가 만들어졌는지 알 수 없다. 객체 참조를 비교해야 “동일한 폼 인스턴스를 보관한다”는 요구를 증명할 수 있다.

subject 테스트는 구독 해제 순서를 검사한다. 만약 Set을 그대로 순회하도록 구현을 바꾸면 현재 알림에서 뒤 구독자까지 제거될 수 있다. 테스트는 이 정책 변경을 드러낸다. 작은 유틸리티라도 동작을 구체적으로 이름 붙여 두면, 최적화하면서 무심코 계약을 바꾸는 일을 막을 수 있다.

## 한 번의 변경을 코어 경계에서 해부한다

코어를 만들고 기본값으로 이름 하나를 제공했다고 하자. 첫 순간에는 defaultValues와 values의 내용은 같지만 객체는 분리되어 있다. state의 isDirty는 false이고, fields는 비어 있다. 여기서 값이 존재한다는 이유만으로 ref나 검증 규칙이 저절로 생기지 않는다.

다음으로 register를 호출한다. fields에 해당 이름과 규칙이 들어간다. 아직 DOM ref가 연결되지 않았어도 이름은 등록될 수 있다. 실제 ref 콜백이 실행되면 현재 코어 값을 input에 쓰거나, 코어 값이 없을 때 input의 초기값을 읽는다. 생성, 등록, DOM 연결이 서로 다른 시점이라는 점을 이 순서에서 확인한다.

이제 사용자가 이름을 바꾸면 이벤트 입구에서 값을 읽고 values에 저장한다. 기본값은 그대로다. dirty 계산 결과를 publish에 전달하면 state가 새 객체로 교체되고, 알림에는 바뀐 상태 키와 값 스냅샷이 담긴다. 구독자는 알림의 이름으로 자신의 필드와 관련되는지 판단할 수 있다.

구독자가 둘이어도 저장을 두 번 하지 않는다. 저장은 코어의 동작이고 구독자는 그 결과를 관찰한다. React의 오류 표시 컴포넌트가 하나 더 생겼다고 값을 별도 저장소에 복제해 소유하지 않는다. 필요한 스냅샷을 보관할 수는 있지만 수정 권한은 코어의 메서드에 모인다.

이 경계를 역으로 읽으면 디버깅 순서도 정할 수 있다. input은 바뀌는데 getValues가 그대로면 등록·이벤트 입구를 확인한다. getValues는 바뀌는데 구독 로그가 없으면 publish 조건을 확인한다. 알림은 오는데 화면이 그대로면 이름·상태 키 필터와 React 수명을 확인한다. 모든 문제를 “React가 렌더링하지 않는다”로 묶지 않는 것이다.

## 읽기 API와 수정 API의 권한

우리의 getValues는 복사본을 반환한다. 이 반환값을 수정하는 것은 코어 수정 요청이 아니다. 폼 데이터를 임시로 가공하거나 제출용 객체를 구성하는 작업과, 현재 입력 상태를 바꾸는 작업을 구분한다. 코어를 바꾸려면 setValue나 reset 같은 메서드를 사용해야 알림과 DOM 동기화도 함께 실행된다.

반면 getState는 학습 구현에서 내부 상태 객체를 그대로 반환한다. 그래서 외부에서 이 객체를 직접 바꾸면 publish를 우회할 수 있다. 본문과 실습은 getState를 읽기 관찰용으로 사용한다. 제품용 API라면 읽기 전용 타입, 동결, 복제 스냅샷 중 무엇을 제공할지 별도로 정해야 한다.

모든 객체를 깊게 동결하면 사고를 빨리 발견할 수 있지만 DOM ref나 사용자 인스턴스에까지 같은 정책을 적용하면 곤란하다. 모든 읽기마다 깊게 복제하면 경계는 명확해지지만 큰 폼에서 비용이 늘어난다. 작은 라이브러리 설계에서도 안전성과 성능은 어떤 데이터를 경계 밖으로 내보내는지에 따라 달라진다.

실습은 이 판단을 감추지 않기 위해 반환 메서드를 직접 노출한다. 공개 API로 정리하는 마지막 단계에서는 내부 전용 메서드와 사용자 메서드를 분리할 수 있다. 그러나 먼저 실제 호출 관계를 본 뒤 나누어야 한다. 이름만 내부처럼 바꾸거나 모든 것을 클래스 private으로 감싸는 것은 책임 분리 자체를 대신하지 않는다.

## 구독 수명에서 자주 놓치는 세 순간

첫 순간은 구독을 설치하기 전이다. 렌더에서 읽은 값과 effect에서 구독한 값 사이에 변화가 있다면, 설치 후 현재값을 다시 읽는 처리가 필요할 수 있다. 두 번째 순간은 구독 콜백 안이다. 콜백이 다른 구독을 해제하거나 중첩 알림을 발생시킬 수 있으므로 subject의 순회 정책이 중요하다.

세 번째 순간은 구독 해제 뒤다. 화면에서 사라진 구독자가 다음 알림을 받으면 불필요한 작업이 남는다. cleanup이 정확한 구독 함수에 연결되어 있는지 확인해야 한다. control prop이 바뀌는 훅에서는 이전 control의 구독을 제거하고 새 control의 구독을 설치하는 순서도 중요하다.

이 세 순간은 주제마다 따로 등장한다. 11장의 상태 구독, 12장의 값 구독, 14장의 배열 구독이 모두 같은 수명 문제를 가진다. subject를 공통으로 만든 이유는 함수 호출을 줄이기 위해서만이 아니라, 알림의 기본 정책을 한곳에서 설명하고 테스트하기 위해서다.

## 알림 도중 다시 쓰는 경우를 생각한다

subject의 콜백은 일반 함수이므로 안에서 다시 코어 메서드를 호출할 수 있다. 예를 들어 이름 변경을 관찰한 콜백이 별칭 값을 갱신하면 첫 알림이 끝나기 전에 두 번째 알림이 시작된다. 이때 저장 상태는 두 번째 변경까지 진행되어 있고, 첫 알림의 values 스냅샷은 첫 변경 시점의 값을 나타낼 수 있다.

따라서 이벤트에 담긴 스냅샷을 읽는 것과 콜백 안에서 getValues를 다시 호출하는 것은 항상 같은 관찰이 아니다. 전자는 해당 사건의 값이고 후자는 호출 시점의 최신 코어 값이다. 어느 쪽이 필요한지 구독 API의 계약으로 정해야 한다. 미니 React 훅은 최신값을 다시 읽는 쪽을 사용한다.

구독 콜백에서 무조건 같은 값을 다시 쓰면 알림이 반복될 수도 있다. 값 구독은 파생값을 계산해 표시하는 데 사용하고, 코어의 다른 값을 수정하는 연결을 만들 때는 순환 의존성을 피해야 한다. 이 실습은 구독자의 쓰기를 위한 자동 순환 감지기를 제공하지 않는다.

알림 중 구독자 하나가 예외를 던지는 경우도 있다. 미니 subject는 예외를 삼키거나 나머지 구독자에게 보장 전달하는 오류 격리 계층을 만들지 않는다. 일반적인 동기 함수 호출의 예외 전파를 따른다. 학습 구현의 계약을 넘어 모든 구독 오류를 숨기는 try/catch를 추가하면 실제 문제를 발견하기 어려워질 수 있다.

이런 사례는 코어를 React 밖으로 꺼냈다고 복잡함이 사라진 것이 아니라, 복잡함의 위치가 명확해졌다는 것을 보여 준다. React 렌더링 문제, 값 상태 전이 문제, observer 순회 문제를 분리해서 테스트할 수 있다. 각 책임의 작은 계약을 명시하는 것이 제어 객체를 만드는 가장 큰 이점이다.

## 원본과의 차이

- 등록 정보는 평면 Map이며 원본의 `_fields` 중첩 트리를 재현하지 않는다.
- 미니 subject는 전달 시작 시 배열 스냅샷을 만든다. 전달 중 추가한 구독자를 같은 알림에 포함하는 원본 정책과 다르다.
- 값 알림에는 항상 값 복사본을 넣는다. 원본의 구독자 수와 이름을 이용한 복제 생략을 하지 않는다.
- 옵션은 생성 시 고정하며 외부 `formControl` 교체나 비동기 기본값은 지원하지 않는다.
- React 연결은 학습용 getter 방식이다. 원본의 렌더 스냅샷과 재연결 처리 전체를 대신하지 않는다.

## 정리와 연습

코어를 React 밖에 둔다는 것은 React를 전혀 사용하지 않는다는 뜻이 아니다. 폼 데이터와 등록 정보를 같은 수명의 객체로 묶고, React가 필요한 부분을 관찰하도록 책임을 나눈다는 뜻이다. 이 분리를 마친 뒤에는 경로 처리, 검증, 제어 입력, 배열 연산을 같은 코어에 붙일 수 있다.

1. 같은 기본값 객체로 코어 두 개를 만들고 한쪽만 수정하라. 다른 코어와 원래 객체가 유지되는지 검사한다. 답의 방향은 생성 함수별 상태와 깊은 복제다.
2. subject 전달 도중 새 구독자를 추가하는 테스트를 작성하라. 미니와 원본의 차이를 예상한 뒤 비교한다. 답의 방향은 배열 스냅샷과 Set 순회 정책이다.
3. 값은 바뀌지 않고 `isSubmitting`만 바뀌는 알림을 관찰하라. 값 구독자가 그 알림 때문에 다시 렌더링해야 하는지 설명한다. 답의 방향은 이벤트의 선택적 `values` 필드다.
4. `getState()`의 결과를 외부에서 직접 수정하면 어떤 계약이 깨지는지 조사하라. 답의 방향은 공개 API로 읽기 전용 타입을 제공하거나 스냅샷을 제공하는 선택이며, 둘의 비용도 비교한다.
