# 2장. 폼은 리액트 바깥에서도 살아 있습니다

훅을 호출하지 않고 폼을 만들 수 있을까요? React Hook Form이라는 이름만 보면 리액트가 폼의 모든 일을 맡으리라 예상하기 쉽지만, `createFormControl`이라는 공개 함수는 그 역할이 생각보다 좁다는 것을 보여 줍니다. 값을 바꾸고 검증하고 제출하는 일은 코어가 수행합니다. 훅은 그 코어를 보관하고, 필요한 알림을 렌더와 이어 줍니다. 그렇다면 훅이 사라진 자리에는 어떤 구조가 남을까요?

`src/logic/createFormControl.ts`는 짧은 파일이 아닙니다. 그렇지만 시작 부분의 변수와 마지막 부분의 반환값을 먼저 읽으면 길을 잡을 수 있습니다. 여러 메서드가 서로 다른 저장소를 가진 것이 아니라, 한 번의 함수 호출에서 만들어진 같은 변수들을 함께 사용합니다. 이 장에서는 그 저장 공간을 나누어 보고, 변화가 구독자에게 도달하는 길까지 따라가겠습니다.

## 폼마다 새로 생기는 네 개의 공간

```ts
// =======================
// 예제 2.1: 옵션과 상태, 등록 정보, 두 값 저장소 (src/logic/createFormControl.ts 159~180행)
// =======================
  let _options = {
    ...defaultOptions,
    ...props,
  };
  let _formState: FormState<TFieldValues> & {
    values?: TFieldValues;
    name?: string;
    type?: EventType;
  } = {
    ...cloneObject(DEFAULT_FORM_STATE),
    isLoading: isFunction(_options.defaultValues),
    errors: _options.errors || {},
    disabled: _options.disabled || false,
  };
  let _fields: FieldRefs = {};
  let _defaultValues =
    isObject(_options.defaultValues) || isObject(_options.values)
      ? cloneObject(_options.defaultValues || _options.values) || {}
      : {};
  let _formValues = _options.shouldUnregister
    ? ({} as TFieldValues)
    : (cloneObject(_defaultValues) as TFieldValues);
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L159-L180)

`_options`는 기본 옵션 위에 호출자가 준 props를 덮습니다. `_formState`는 제출 횟수나 dirty 표시처럼 폼의 상태를 담습니다. `_fields`는 처음에는 빈 객체입니다. 기본값이 아무리 많더라도 아직 입력을 등록한 것은 아니므로, 값 저장소와 등록 정보의 출발점이 다릅니다.

**등록 정보(field metadata)**에는 값 자체보다 입력을 다루는 방법이 들어 있습니다. 어떤 이름인지, 어떤 규칙으로 검증할지, 어떤 DOM에 포커스를 줄 수 있는지 같은 정보입니다. 반면 `_formValues`는 현재 제출할 데이터의 바탕입니다. 두 객체가 비슷한 중첩 경로를 사용한다고 해서 서로 교환해 쓸 수는 없습니다. 이름을 등록하지 않고도 값을 넣을 수 있고, 값을 가진 필드라도 DOM 참조가 없을 수 있습니다.

`_defaultValues`도 별도로 만들어집니다. 첫 화면의 값을 넣는 데 쓰이지만, 이후에는 현재값이 달라졌는지 판단하는 기준이 됩니다. 현재값과 기본값이 같은 참조를 공유하면 입력을 고칠 때 기준까지 고쳐집니다. 그래서 원본은 초기 입력을 복제하고, 현재값을 만들 때 다시 복제합니다. 복제는 보기 좋게 객체를 나누는 일이 아니라 비교의 의미를 보존하는 일입니다.

`shouldUnregister`가 켜진 경우 `_formValues`는 빈 객체에서 시작합니다. 모든 기본값을 현재값으로 미리 채우는 모델과, 실제 등록되는 필드의 수명을 더 강하게 따르는 모델이 달라지는 지점입니다. 옵션 하나가 단순히 언마운트 정리 코드만 바꾸는 것이 아니라 초기 저장소의 모양에도 영향을 준다는 점을 여기서 볼 수 있습니다.

이 변수들은 모듈 전역이 아니라 생성 함수 안의 지역 변수입니다. 따라서 `createFormControl`을 두 번 호출하면 값과 구독자도 두 벌이 됩니다. 한 폼에서 `setValue`를 호출해 다른 폼의 값을 바꾸지 않는 이유가 복잡한 식별자 관리에 있는 것은 아닙니다. **클로저(closure)**가 한 폼의 저장 공간을 묶고 있기 때문입니다.

공개 메서드를 테스트할 때도 이 사실이 유용합니다. 별도의 전역 초기화 함수를 만들 필요 없이 매 테스트에서 새로운 코어를 만들면 됩니다. 이전 테스트의 dirty 표시나 구독자가 다음 테스트로 이어질 이유가 없어집니다. 반대로 테스트 밖에서 만든 코어 하나를 여러 사례가 공유하면, 라이브러리와 무관한 상태 누적 때문에 결과가 흔들릴 수 있습니다.

## 값에 대한 정보와 동작 중의 정보를 나눕니다

```ts
// =======================
// 예제 2.2: 실행 상태와 이름 집합 (src/logic/createFormControl.ts 181~196행)
// =======================
  let _state = {
    action: false,
    actionArrayLengths: new Map<InternalFieldName, number>(),
    mount: false,
    watch: false,
    keepIsValid: false,
  };
  let _dirtyFieldsStale = false;
  let _names: Names = {
    mount: new Set(),
    disabled: new Set(),
    unMount: new Set(),
    array: new Set(),
    watch: new Set(),
    registerName: new Set(),
  };
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L181-L196)

`_state`에는 화면에 바로 보여 주는 정보보다 내부 동작을 조정하는 값이 있습니다. 배열 연산 중인지, 마운트 이후인지, watch 알림을 다시 내보낼 필요가 있는지 등을 기억합니다. `_formState`와 이름이 비슷하지만 역할은 다릅니다. 사용자가 볼 상태와 알고리즘이 실행 도중 필요로 하는 상태를 한 객체로 합치지 않았습니다.

이 구분은 배열에서 특히 중요해집니다. 행을 이동하면 입력의 ref가 잠시 끊기고 다른 위치에 다시 연결될 수 있습니다. 그 순간을 평범한 필드 삭제로 오해하면 값이 사라집니다. `action`과 배열 길이에 관한 기록은 이런 작업 중의 맥락을 전달합니다. 14장에서 자세히 읽겠지만, 지금은 화면에 표시할 불리언만으로 코어의 모든 상태를 표현하지 않는다는 점을 봅니다.

`_names`는 용도별 `Set`입니다. 등록된 이름, 비활성화된 이름, 정리해야 할 이름, 배열 이름, 관찰하는 이름을 나누어 둡니다. 같은 이름이 여러 집합에 들어갈 수 있습니다. 하나의 이름에 상태 번호 하나만 붙이면 “등록되어 있으면서 관찰되고, 동시에 배열의 일부인 필드”를 표현하기 어렵습니다. 서로 독립적인 관계를 별도 집합으로 표현한 것입니다.

왜 등록 객체가 있는데 이름 집합도 필요할까요? 등록 객체는 중첩 트리입니다. 반면 제출 대상이나 포커스 순서, watch 여부처럼 이름의 집합을 직접 순회하면 편한 작업도 있습니다. 하나는 구조를 보존하고, 다른 하나는 작업에 필요한 색인을 제공합니다. 저장 정보가 조금 중복되더라도 각각의 조회 비용과 의미를 분명히 하는 선택입니다.

그 대가로 일관성을 유지해야 합니다. 등록을 해제하면서 값만 지우고 이름 집합은 남겨 두면, 이후 작업이 사라진 필드를 다시 찾을 수 있습니다. 그래서 `unregister`는 여러 집합과 상태 트리를 함께 정리합니다. 코어의 긴 메서드를 읽을 때 “왜 지우는 코드가 이렇게 많을까”라는 질문은 보통 이 색인들이 어떤 책임을 갖는지로 돌아오게 됩니다.

## 알림 채널은 두 개입니다

```ts
// =======================
// 예제 2.3: 배열과 상태 알림 채널 (src/logic/createFormControl.ts 231~234행)
// =======================
  const _subjects: Subjects<TFieldValues> = {
    array: createSubject(),
    state: createSubject(),
  };
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L231-L234)

`_subjects`는 `array`와 `state` 두 채널을 만듭니다. 값이 바뀌는 모든 사건을 각각 새로운 채널로 늘리지는 않습니다. 일반 값 알림은 상태 채널의 payload에 들어갈 수 있고, 배열의 구조 변화는 배열 훅이 별도로 받아야 하므로 채널을 나눕니다. 채널의 구분은 변수 개수보다 누가 어떤 변화에 반응해야 하는지에 따라 정해집니다.

여기서 **발행과 구독(publish and subscribe)**이라는 말이 등장합니다. 변경한 쪽은 알림을 발행하고, 관심 있는 쪽은 콜백을 등록합니다. 코어는 그 콜백이 리액트 상태를 바꾸는지, 테스트에서 결과를 기록하는지 알 필요가 없습니다. 이 분리가 있어야 리액트 없이도 같은 공개 코어를 실행할 수 있습니다.

하지만 알림 통로가 있다고 해서 모든 상태가 자동으로 최신이 되는 것은 아닙니다. 누가 payload를 상태에 반영하는지, 이름이 없는 알림은 어떻게 해석하는지, 어떤 구독자가 값을 받을지까지 정해야 합니다. Subject는 이 모든 정책을 담당하지 않습니다. 우선 Subject 자체가 어느 정도의 일을 하는지 짧은 파일을 열어 보겠습니다.

## createSubject는 순회 중 해제를 기억합니다

```ts
// =======================
// 예제 2.4: 구독자 집합과 동기 알림 (src/utils/createSubject.ts 17~31행)
// =======================
export default <T>(): Subject<T> => {
  let _observers = new Set<Observer<T>>();
  let _iterationCount = 0;

  const next = (value: T) => {
    const observers = _observers;

    _iterationCount++;

    for (const observer of observers) {
      observer.next && observer.next(value);
    }

    observers === _observers && _iterationCount--;
  };
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/createSubject.ts#L17-L31)

구독자는 `Set`에 들어 있고, `next`는 그 집합을 순회하며 콜백을 호출합니다. 큐나 프로미스를 만들지 않습니다. 따라서 정상적으로 콜백이 끝나는 경우 `next`가 반환되기 전에 이번 알림이 전달됩니다. 이 동기성 덕분에 테스트에서도 임의의 시간을 기다릴 필요 없이 호출 직후 수신 결과를 확인할 수 있습니다.

구독 단위가 함수가 아니라 `{ next }` 모양의 객체라는 점도 눈에 띕니다. 같은 콜백 함수를 가진 서로 다른 객체 두 개를 구독하면 둘 다 등록됩니다. 반대로 같은 observer 객체를 두 번 추가하면 `Set`에서는 하나입니다. “같은 콜백이면 중복 제거합니다”라고 설명하면 실제 중복 기준과 어긋납니다. 원본 테스트도 객체 정체성에 따른 두 경우를 구분합니다.

또 하나 중요한 변수는 `_iterationCount`입니다. 단순한 `Set.forEach` 구현이라면 없어도 될 것처럼 보입니다. 그런데 알림을 받는 도중 누군가 다른 구독을 해제하면 어떻게 될까요? 현재 순회를 직접 바꿀지, 다음 알림부터 적용할지 결정해야 합니다. 이 카운터는 그 순간을 구분하기 위해 존재합니다.

```ts
// =======================
// 예제 2.5: 진행 중인 알림과 다음 알림의 집합을 분리 (src/utils/createSubject.ts 33~51행)
// =======================
  const subscribe = (observer: Observer<T>): Subscription => {
    _observers.add(observer);

    return {
      unsubscribe: () => {
        if (_iterationCount) {
          _observers = new Set(_observers);
          _iterationCount = 0;
        }

        _observers.delete(observer);
      },
    };
  };

  const unsubscribe = () => {
    _observers = new Set();
    _iterationCount = 0;
  };
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/createSubject.ts#L33-L51)

구독 해제가 일어났을 때 순회 중이라면 먼저 `Set`을 복사합니다. 그리고 새 집합에서 observer를 삭제합니다. 이미 실행 중인 `next`는 지역 변수 `observers`로 이전 집합을 기억하고 있으므로 이번 알림을 계속 전달합니다. 다음 `next`부터 새 집합을 사용합니다. 매 발행마다 복사하지 않고, 순회 중 해제라는 경계에서만 복사하는 것입니다.

원본의 `src/__tests__/utils/createSubject.test.ts`에는 먼저 실행된 observer가 뒤의 observer를 해제해도 현재값은 뒤의 observer에게 전달된다는 테스트가 있습니다. 일반적인 구독 해제 설명만 보고 이번 알림까지 취소된다고 예상하면 틀립니다. 여기서 해제는 진행 중인 전달을 되돌리는 것이 아니라 앞으로 사용할 구독 목록을 바꾸는 동작입니다.

중첩 알림에서는 차이가 더 잘 드러납니다. 첫 observer가 뒤의 observer를 해제한 뒤 다시 `next`를 호출하면, 안쪽 알림은 새 집합을 사용하므로 해제된 observer를 건너뜁니다. 하지만 바깥 알림은 이전 집합을 순회하므로 그 observer에게 원래 값을 전달할 수 있습니다. 두 알림은 같은 함수의 실행이지만 각자 시작할 때 붙잡은 집합이 다릅니다.

반대로 알림 도중 새로운 observer를 추가하면 어떻게 될까요? 해제로 집합이 교체되지 않은 상황에서는 현재 순회 중인 `Set`에 추가되므로 같은 알림에서 방문될 수 있습니다. 원본 테스트는 이 경우도 명시합니다. 추가와 삭제가 완전히 대칭적이지 않은 이유는 삭제 때만 진행 중인 순회를 보존하기 위해 집합을 교체하기 때문입니다.

이런 세부 사항을 공개 폼 코드에서 그대로 의존하는 것은 신중해야 합니다. 내부 Subject에 직접 연결하는 대신 공개 `subscribe`를 사용하면 이름 필터와 상태 키 추적을 함께 거칩니다. 이 장에서는 내부 메커니즘을 이해하기 위해 읽되, 실습의 주요 주장은 실제 패키지의 공개 구독과 값 변경으로 확인합니다. 내부의 순회 정책과 공개 API의 필터 정책을 같은 것으로 보지 않는 것이 중요합니다.

## payload 전체가 영구 상태는 아닙니다

```ts
// =======================
// 예제 2.6: 이벤트 정보와 지속할 폼 상태를 분리 (src/logic/createFormControl.ts 2283~2305행)
// =======================
  const _setFormState = (
    updatedFormState: Partial<FormState<TFieldValues>> & {
      name?: InternalFieldName;
      type?: EventType;
      values?: TFieldValues;
    },
  ) => {
    // `name`, `type`, and `values` describe the event that produced this
    // update, not the form's persisted state (they aren't part of
    // `FormState`). Merging them in would leak a stale `name`/`type` from
    // one event into a later, unrelated notification that doesn't specify
    // its own.
    const { name, type, values, ...formState } = updatedFormState;

    if (Object.keys(formState).length) {
      _formState = {
        ..._formState,
        ...formState,
      };
    }
  };

  _subjects.state.subscribe({ next: _setFormState });
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L2283-L2305)

파일 끝부분에는 코어 자신이 상태 채널을 구독하는 코드가 있습니다. `_setFormState`는 payload에서 `name`, `type`, `values`를 빼고 나머지만 `_formState`에 병합합니다. 상태 변경을 알리는 통로가 동시에 내부 상태 반영의 통로이기도 한 것입니다. 그러므로 `_subjects.state.next({ isSubmitting: true })`는 바깥에 알리는 것뿐 아니라 내부 상태를 바꾸는 경로와도 연결됩니다.

주석이 설명하는 실패 사례가 특히 좋습니다. `name`과 `type`은 이번 알림이 어떤 사건에서 나왔는지를 설명합니다. 이를 지속 상태에 합쳐 두면, 다음 알림에 이름이 없어도 이전 이름이 살아남을 수 있습니다. 폼 전체 초기화 알림이 직전에 바뀐 필드 하나의 알림처럼 보이는 문제가 생길 수 있는 것입니다.

`values` 역시 상태 표시 객체에 계속 저장하지 않습니다. 현재값의 본체는 이미 `_formValues`에 있습니다. 알림에 포함된 값은 구독자에게 전달할 스냅샷 또는 해당 사건에서 사용하는 값이지, 폼 상태 객체에 또 하나의 권위 있는 저장소를 만들라는 뜻이 아닙니다. 같은 이름의 데이터가 어디에 들어 있는지보다 누가 그것을 갱신할 책임을 갖는지를 보는 편이 정확합니다.

이 분리는 다른 이벤트 기반 코드에도 옮길 수 있습니다. 이벤트가 발생한 원인, 이번 요청의 이름, 일시적인 출력과 오래 보관할 상태를 한 객체로 병합하면 이전 사건의 정보가 새 사건에 섞입니다. 필드를 삭제하는 이 짧은 구조 분해는 데이터의 수명을 표현하는 장치입니다. 타입이 payload에 허용한 키라고 해서 모두 영구 저장해야 하는 것은 아닙니다.

내부 구독은 코어를 반환하기 전에 설치됩니다. 바깥에서 공개 구독을 추가할 때는 이미 상태 반영 구독자가 존재합니다. 그래서 바깥 콜백은 이번 변경이 반영된 코어 상태와 payload를 함께 받을 수 있습니다. 순서를 우연히 기대하는 것이 아니라 생성 과정에서 선행 구독을 설치한 구조입니다.

## 공개 subscribe는 관심의 수까지 관리합니다

```ts
// =======================
// 예제 2.7: 관심 키의 등록과 해제 (src/logic/createFormControl.ts 1729~1756행)
// =======================
  const subscribe: UseFormSubscribe<TFieldValues> = (props) => {
    _state.mount = true;

    const trackedKeys = (
      Object.keys(props.formState || {}) as (keyof ReadFormState)[]
    ).filter((key) => props.formState && props.formState[key]);

    for (const key of trackedKeys) {
      _proxySubscribeFormState[key] = (_proxySubscribeFormState[key] || 0) + 1;
    }

    const unsubscribe = _subscribe({
      ...props,
      formState: {
        ...defaultProxyFormState,
        ...props.formState,
      },
    });

    return () => {
      // splice(0) empties the list, so a repeated unsubscribe releases nothing
      for (const key of trackedKeys.splice(0)) {
        (_proxySubscribeFormState[key] as number)--;
      }

      unsubscribe();
    };
  };
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1729-L1756)

공개 `subscribe`를 호출하면 먼저 `_state.mount`를 켭니다. 리액트 훅이 없어도 공개 구독을 통해 코어를 사용하기 시작했다는 경계가 생깁니다. 현재값을 읽는 함수들은 마운트 전후에 기본값과 현재값 중 무엇을 사용할지 구분하므로, 테스트에서도 공개 구독을 설치한 뒤 값을 바꾸면 실제 사용 단계의 동작을 관찰할 수 있습니다.

관심 있는 상태 키는 불리언 하나가 아니라 카운터로 기록합니다. `dirtyFields`를 읽는 구독자가 두 명 있을 때 한 명이 해제해도 다른 한 명을 위해 추적이 계속되어야 하기 때문입니다. 단순히 해제 시 해당 키를 `false`로 바꾸면 남아 있는 구독자의 요구까지 잃어버립니다. 공개 구독의 수명과 계산을 켜 두어야 하는 수명이 연결되어 있습니다.

해제 함수 안의 `trackedKeys.splice(0)`에도 이유가 있습니다. 한 번 해제하면서 목록을 비우므로 같은 해제 함수를 다시 호출해도 카운터를 또 줄이지 않습니다. 정리 함수가 두 번 호출되었을 때 음수 카운터가 되는 일을 막는 것입니다. 새로운 상태를 계속 추가하기보다 이미 가진 목록의 소유권을 소비하는 방식으로 반복 해제를 처리합니다.

모든 구독이 끝난 뒤에는 내부 값 계산을 줄일 여지도 생깁니다. `_isTracked`는 루트의 관심 표시와 공개 구독 카운터를 함께 봅니다. 아무도 필요로 하지 않는 `isValid`나 상태 트리를 매 입력마다 계산하지 않으려는 구조입니다. 구독이 단지 알림을 걸러내는 역할만 하는 것이 아니라, 어떤 파생 상태를 계산해야 하는지도 알려 줍니다.

다만 “구독하지 않으면 모든 상태를 전혀 관리하지 않습니다”로 확대하면 안 됩니다. 이벤트 처리 중 유지해야 하는 필드별 표시와 필요할 때 다시 계산하는 표시가 섞여 있습니다. 이 장에서 확인하는 것은 관심 추적이 계산 조건에 쓰인다는 사실입니다. 구체적으로 어떤 계산이 생략되는지는 dirty 장과 프록시 장에서 해당 분기를 따로 읽습니다.

## 값 읽기는 구독을 만들지 않습니다

`getValues`는 현재값을 반환하는 공개 메서드입니다. 호출 자체로 화면의 관심 목록에 이름을 추가하지 않습니다. 따라서 JSX에서 `getValues('name')`을 호출했다고 이후 변경마다 그 컴포넌트가 자동으로 다시 실행되는 것은 아닙니다. 한 번 읽기와 계속 관찰하기를 분리한 API입니다.

코어의 구현은 전체 값 요청에서는 최상위 객체를 펼쳐 반환하고, 이름이 있으면 경로 유틸리티로 해당 위치를 읽습니다. 이것을 “항상 완전히 독립된 깊은 복사본을 줍니다”라고 설명할 수는 없습니다. 중첩 값을 직접 수정하는 식으로 공개 읽기 결과를 쓰기 저장소처럼 다루면 알림 경로를 우회하게 됩니다. 변경은 `setValue`나 다른 공개 변경 메서드로 전달해야 합니다.

이 구분은 테스트의 설계에도 영향을 줍니다. 값을 읽어 온 객체에 직접 대입한 뒤 결과가 바뀌었다고 확인하는 테스트는 코어의 변경 계약을 검증하지 않습니다. 이벤트나 공개 메서드를 통해 값을 바꾸고, 구독 콜백과 `getValues`가 그 결과를 어떻게 보는지 확인해야 합니다. 우리가 읽는 것은 객체가 수정 가능한지 여부보다 변경과 알림을 연결한 설계입니다.

원본 `createFormControl` 테스트에는 값 구독자들에게 같은 발행 스냅샷을 재사용하는 사례도 있습니다. 구독자가 늘어날 때마다 같은 전체 트리를 다시 복제하면 필드 수와 구독자 수가 곱해진 비용이 생깁니다. 코어는 값 구독자가 있는지 확인하고, 필요한 곳에서 복제한 값을 여러 수신자에게 전달할 수 있도록 구성되어 있습니다. 객체 복제 위치가 성능 정책의 일부인 셈입니다.

## 초기값이 있다고 등록까지 끝난 것은 아닙니다

기본값에 `profile.name`이 들어 있으면 `getValues`는 그 값을 보여 줄 수 있습니다. 하지만 등록하지 않았다면 그 이름에 어떤 내장 규칙이 있는지, 어느 DOM에 포커스를 줄지 코어는 알 수 없습니다. 값의 존재와 필드의 존재를 하나로 판단하지 않는 이유가 다시 드러납니다.

반대로 `register`는 DOM 없이도 이름과 규칙을 등록할 수 있습니다. 처음에는 실제 입력 대신 이름을 담은 참조 형태가 들어가고, 나중에 ref 콜백에서 실제 DOM을 연결합니다. 그러므로 공개 코어 테스트에서도 등록과 검증을 리액트 렌더 없이 실행할 수 있습니다. DOM이 필요한 포커스와 입력 종류 해석은 별도 통합 테스트로 확인하면 됩니다.

이것은 모든 폼 테스트를 DOM 없이 쓰라는 권유는 아닙니다. 체크박스 그룹이나 비제어 입력의 실제 표시값을 검증하려면 DOM 경계를 포함해야 합니다. 다만 오류 객체를 만들고 지우는 일까지 매번 전체 화면을 렌더해야 한다는 제약이 없습니다. 책임을 나눈 코드에서는 테스트 경계도 그 책임에 맞춰 고를 수 있습니다.

한 폼 안에서도 값과 규칙의 수명이 다를 수 있습니다. 화면에서 입력을 잠시 숨겼다고 저장한 값을 버려야 하는 것은 아닙니다. 반대로 등록을 해제할 때 값도 버려야 하는 제품 요구가 있을 수 있습니다. `shouldUnregister`와 `unregister`의 보존 옵션은 이런 차이를 표현합니다. 코어를 읽을 때 옵션을 외우기보다 어떤 저장 공간의 수명을 바꾸는지 질문하면 관계가 선명해집니다.

## 실제 패키지에서 독립성과 해제를 확인합니다

이 장의 실습은 실제 `createFormControl`을 두 번 호출합니다. 한쪽 폼에 구독을 설치하고 이름을 바꾸어도 다른 쪽의 값은 그대로여야 합니다. 검증할 관계는 생성 호출과 저장소의 독립성입니다. 내부 변수 이름을 테스트에 고정할 필요 없이 공개 `getValues`만으로 확인할 수 있습니다.

또 다른 사례에서는 값 알림을 구독한 뒤 `setValue`를 호출합니다. 콜백에 전달된 값이 갱신된 값인지 확인하고, 반환된 해제 함수를 호출한 다음에는 새 변경이 수신되지 않는지 확인합니다. 구독을 설치하기 전의 사건을 나중에 기다리는 대신, 관찰자를 먼저 설치하고 행동을 한 번 실행합니다. 동기 알림의 계약에 맞는 결정적인 검사입니다.

같은 값을 다시 넣는 경우도 따로 볼 가치가 있습니다. 기준 버전의 `_setValue`는 이전 값과 복제한 새 값을 깊게 비교하고, 값이 실제로 달라진 경우의 알림 경로를 구분합니다. 단순히 API를 호출했다는 사실과 값 변화 알림이 생겼다는 사실이 같지 않습니다. 호출 횟수를 그대로 이벤트 로그라고 생각하면 이 차이를 놓칩니다.

폼 상태 구독에서는 오류를 넣고 지우는 흐름도 확인합니다. `setError`로 만든 오류는 `getFieldState`에서 관찰할 수 있고, `clearErrors` 뒤에는 사라집니다. 입력 DOM이나 리액트 렌더 없이도 성립하는 공개 동작입니다. 이런 작은 테스트가 있어야 긴 코어에서 읽은 저장 공간의 관계를 추측으로 남기지 않을 수 있습니다.

## 긴 파일을 읽는 순서를 정합니다

이제 파일을 처음부터 다시 열면 import가 많다는 이유만으로 길을 잃을 필요는 없습니다. 각 유틸리티가 어느 저장 공간을 다루는지 분류해 볼 수 있습니다. `get`, `set`, `unset`은 경로로 저장 공간을 찾습니다. `cloneObject`와 `deepEqual`은 현재값과 기준값의 관계를 지킵니다. 검증 함수는 오류를 계산하고, 구독 함수는 그 변화가 누구에게 필요한지 판단합니다.

긴 메서드 역시 한 번에 다 외우지 않고 입력과 출력을 따라가면 됩니다. 먼저 값을 어디에 쓰는지 찾고, 그다음 어떤 파생 상태를 바꾸는지 보고, 마지막으로 어떤 payload를 보내는지 확인합니다. 그 사이에 비동기 경계가 있다면 작업을 시작했을 때의 값과 끝났을 때의 값이 여전히 관련 있는지도 봅니다. 뒤의 장들은 이 읽기 순서를 서로 다른 사건에 적용합니다.

이 방식의 장점은 복잡한 분기를 버리지 않는다는 것입니다. 코어를 작은 복제품으로 바꾸면 이해하기 쉬워지는 대신 실제 라이브러리가 막고 있던 실패도 사라집니다. 우리는 원본을 그대로 두고 읽는 범위를 나눕니다. 등록의 ref 중복 처리, reset 이후 오래된 검증 결과 차단, 배열 작업 중 언마운트 보류 같은 분기도 각자의 장에서 제자리를 찾게 됩니다.

공개 구독에서도 동기 전달과 해제의 경계가 보입니다. 같은 해제 함수를 두 번 호출한 뒤에도 이미 받은 값은 남고 새 알림만 멈춥니다.

```ts
// =======================
// 예제 2.8: 공개 값 구독의 전달과 해제
// labs/02-react-hook-form/02-core/reading-core.test.ts
// =======================
it('값 구독은 변경을 동기적으로 받고 해제 뒤에는 받지 않습니다', () => {
  const form = createFormControl({ defaultValues: { name: '' } })
  const received: string[] = []
  const stop = form.subscribe({
    formState: { values: true },
    callback: ({ values }) => received.push(values.name),
  })

  form.setValue('name', 'Ada')
  expect(received).toEqual(['Ada'])
  stop()
  stop()
  form.setValue('name', 'Grace')

  expect(received).toEqual(['Ada'])
})
```

## 정리하면

- `createFormControl`은 한 폼의 변수와 메서드를 클로저로 묶으며, 호출마다 독립된 코어를 만듭니다.
- 등록 정보, 현재값, 기본값, 폼 상태는 같은 경로를 사용해도 서로 다른 책임을 갖습니다.
- Subject는 동기적으로 알리고, 순회 중 해제에서는 다음 알림에 사용할 집합을 분리합니다.
- 이벤트의 `name`과 `type`은 영구 상태에 섞지 않습니다.
- 공개 구독은 관심 키의 수명과 계산 필요성까지 관리합니다.

이 파일에서 배울 점은 상태를 하나로 합치는 것보다 수명이 다른 정보를 구분하는 일이 먼저라는 것입니다. 값과 기준, 입력 참조와 화면 상태를 나누고 나면, 긴 메서드는 그 관계를 유지하는 코드로 읽힙니다. 다음 장에서는 이 저장 공간들이 공통으로 사용하는 주소를 살펴보겠습니다. `users.0.name`이라는 이름이 실제 객체와 배열을 어떻게 찾아가는지 읽을 차례입니다.
