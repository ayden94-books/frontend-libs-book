# 1장. 한 글자가 폼 전체의 일이 되기까지

입력창에 글자 하나를 넣었는데, 입력창과 관계없는 버튼과 안내 문구까지 다시 실행됩니다. 저는 이런 코드를 읽을 때 처음에는 메모이제이션을 넣을 위치부터 찾았습니다. 그런데 React Hook Form의 `useForm`을 읽으면서 질문이 달라졌습니다. 애초에 그 글자를 폼을 그리는 컴포넌트의 상태로 올려야 했을까요? 값이 바뀌는 것과 그 값을 읽는 화면이 바뀌는 것은 정말 같은 일일까요?

이 질문은 제어 입력을 피하자는 주장과는 다릅니다. 값을 리액트에 두면 얻는 편리함이 분명히 있습니다. 다만 폼이 커지면 값, 검증 결과, 사용자가 만진 흔적, 제출 진행 상태가 서로 다른 속도로 움직입니다. 그 모든 변화를 같은 렌더의 이유로 묶으면, 입력과 관계없는 비용까지 따라옵니다. 이 장에서는 실제 `src/useForm.ts`를 읽으며 그 묶음을 어디서 푸는지 살펴보겠습니다.

## 입력값의 주인은 어디에 있을까요

**제어 입력(controlled input)**에서는 컴포넌트가 전달한 `value`가 화면 값의 기준입니다. 사용자가 입력하면 이벤트로 새 값을 받고, 상태를 갱신하고, 다음 렌더에서 새 `value`를 내려줍니다. 이 흐름은 값을 기반으로 화면을 계산하기 좋습니다. 입력과 동시에 글자 수를 표시하거나 다른 입력을 비활성화하는 코드를 같은 렌더 안에서 설명할 수 있습니다.

하지만 그 상태가 폼의 맨 위 컴포넌트에 있다면, 글자를 입력할 때마다 그 컴포넌트가 다시 실행됩니다. 자식 모두의 DOM이 매번 교체된다는 뜻은 아닙니다. 리액트는 이전 결과와 새 결과를 비교할 수 있습니다. 그래도 컴포넌트 함수를 실행하는 일과 DOM에 실제 변경을 적용하는 일은 별개입니다. 성능을 설명할 때 이 둘을 섞으면, 변경된 DOM이 적으니 비용도 없다는 잘못된 결론에 도달하기 쉽습니다.

**비제어 입력(uncontrolled input)**에서는 브라우저의 입력 요소가 현재 표시값을 보관합니다. 처음 값을 전달한 뒤 사용자가 입력하면 DOM의 값이 바뀝니다. 이 변화를 보여 주기 위해 반드시 폼 부모의 상태를 바꿀 필요는 없습니다. 그렇다고 애플리케이션이 값을 전혀 모르는 것은 아닙니다. 이벤트에서 읽거나 참조를 통해 읽어서 별도의 저장소에 보관할 수 있습니다.

React Hook Form은 이 마지막 가능성을 이용합니다. 입력은 브라우저에서 자연스럽게 움직이고, 라이브러리는 등록한 참조와 이벤트를 통해 값을 수집합니다. 폼의 데이터는 코어에 있고, 리액트는 그중 화면에 필요한 부분을 구독합니다. 따라서 비제어라는 말은 상태가 없다는 뜻이 아니라, 입력에 매번 `value`를 내려보내는 렌더 경로를 기본 경로로 삼지 않는다는 뜻입니다.

그렇다면 입력값을 ref 하나에 넣으면 모든 문제가 끝날까요? 값만 생각하면 그럴듯하지만, 오류를 보여 줄 때는 화면을 다시 그려야 합니다. 저장 버튼을 잠그려면 제출 중인지 알아야 하고, 초기값으로 돌아갔는지 확인하려면 비교도 해야 합니다. 비제어 입력은 표시값의 소유권에 대한 답일 뿐, 폼 전체의 상태 전이에 대한 답은 아닙니다. 그 나머지를 어디에 두었는지 훅의 첫머리에서 확인해 보겠습니다.

## useRef에는 값 한 개가 아니라 폼의 연결이 들어 있습니다

```ts
// =======================
// 예제 1.1: 렌더를 넘어 보관하는 제어 객체와 화면 상태 (src/useForm.ts 52~68행)
// =======================
  const _formControl = React.useRef<
    UseFormReturn<TFieldValues, TContext, TTransformedValues> | undefined
  >(undefined);
  const _values = React.useRef<typeof props.values>(undefined);
  const _formControlProp = React.useRef(props.formControl);
  const _hadValidate = React.useRef(!!props.validate);
  const [formState, updateFormState] = React.useState<FormState<TFieldValues>>(
    () => ({
      ...cloneObject(DEFAULT_FORM_STATE),
      isLoading: isFunction(props.defaultValues),
      errors: props.errors || {},
      disabled: props.disabled || false,
      defaultValues: isFunction(props.defaultValues)
        ? undefined
        : props.defaultValues,
    }),
  );
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useForm.ts#L52-L68)

가장 먼저 만들어지는 `_formControl`은 문자열이나 값 객체를 담는 ref가 아닙니다. 타입이 `UseFormReturn`입니다. 등록, 값 변경, 제출처럼 폼을 다루는 메서드와 그 메서드가 연결된 코어를 렌더 사이에 보관합니다. 컴포넌트 함수가 다시 호출되어도 이 연결을 새로 만들지 않겠다는 결정이 맨 앞에 놓여 있는 셈입니다.

바로 아래에는 `useState`도 있습니다. 다만 이름은 `formState`이고, 초기 객체에는 오류, 비활성화 여부, 기본값 정보가 들어 있습니다. 사용자가 입력한 모든 값을 매번 상태로 옮기는 코드는 보이지 않습니다. 한쪽에는 오래 살아 있는 제어 객체가 있고 다른 한쪽에는 화면에 전달할 상태가 있습니다. 이 둘의 역할을 나누어야 뒤의 이펙트가 이해됩니다.

초기 상태를 만드는 함수 안에서 `DEFAULT_FORM_STATE`를 복제하는 것도 눈여겨볼 만합니다. 기본 상태 안에는 빈 객체인 `dirtyFields`와 `touchedFields`가 있습니다. 기본 객체를 여러 폼이 그대로 공유하면 한 폼에서 표시를 바꾼 일이 다른 폼으로 새어 나갈 수 있습니다. 폼마다 별도의 상태를 만드는 것은 성능보다 먼저 지켜야 할 소유권의 문제입니다.

`defaultValues`가 함수인지 확인하는 분기는 또 다른 시간을 드러냅니다. 기본값을 곧바로 알고 있으면 화면 상태에 넣을 수 있지만, 함수라면 아직 로딩 중일 수 있습니다. 그래서 `isLoading`을 켜고 `defaultValues`를 당장 확정하지 않습니다. 입력값의 저장소와 화면이 관찰하는 준비 상태를 나누면, 이런 비동기 초기화도 같은 구조 안에 표현할 수 있습니다.

`_values`와 `_formControlProp`도 서로 다른 기억을 담당합니다. 전자는 바깥에서 내려온 `values`를 비교할 때 사용하고, 후자는 외부에서 공급한 제어 객체의 교체를 알아내는 데 사용합니다. 둘 다 ref이지만 무엇을 기억하는지는 다릅니다. ref를 썼다는 사실만으로 최적화라고 부르기보다, 이전 렌더에서 무엇을 보존해야 하는지 먼저 읽는 편이 정확합니다.

## 같은 훅 호출이 같은 폼을 가리키게 합니다

```ts
// =======================
// 예제 1.2: 처음 생성하거나 외부 제어 객체가 바뀔 때의 분기 (src/useForm.ts 70~94행)
// =======================
  if (
    !_formControl.current ||
    (props.formControl && _formControlProp.current !== props.formControl)
  ) {
    _formControlProp.current = props.formControl;
    if (props.formControl) {
      _formControl.current = {
        ...props.formControl,
        formState,
      };

      if (props.defaultValues && !isFunction(props.defaultValues)) {
        props.formControl.reset(props.defaultValues, props.resetOptions);
      }
    } else {
      const { formControl, ...rest } = createFormControl(props);

      _formControl.current = {
        ...rest,
        formState,
      };
    }
  }

  const control = _formControl.current.control;
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useForm.ts#L70-L94)

조건은 두 가지입니다. 아직 제어 객체가 없거나, 외부 `formControl`이 들어왔는데 이전 것과 다른 경우입니다. 보통의 `useForm()` 호출은 첫 렌더에서만 `createFormControl`을 실행합니다. 이후 렌더는 ref에 저장된 객체를 계속 사용하므로, 이벤트 핸들러가 기억하는 저장소와 이번 렌더가 읽는 저장소가 서로 갈라지지 않습니다.

여기서 흔히 하는 설명 하나를 고쳐야 합니다. “`useForm`의 코어는 무조건 한 번만 만들어집니다”라고 외우면 외부 제어 객체를 바꾸는 분기를 놓칩니다. 기준 버전은 그 입력의 교체를 명시적으로 다룹니다. 한 컴포넌트의 수명 동안 같은 폼을 유지하는 것이 기본 동작이지만, 호출자가 다른 폼을 제공하면 그 폼으로 연결을 옮길 수 있는 것입니다.

외부 제어 객체가 있으면 메서드를 펼쳐 새 반환 객체를 만들고 화면용 `formState`를 붙입니다. 외부 객체가 없다면 코어 생성 결과에서 `formControl`이라는 중복 진입점을 제외한 메서드를 같은 방식으로 붙입니다. 이 대칭을 보면 훅의 책임이 드러납니다. 코어를 반드시 직접 소유해야 하는 것은 아니지만, 어떤 코어를 쓰든 리액트 화면 상태와 연결해야 합니다.

이 구조는 폼의 수명과 컴포넌트의 실행 횟수를 구분하게 만듭니다. 부모가 테마를 바꾸거나 다른 상태 때문에 다시 렌더링되어도, 사용자가 입력하던 폼은 같은 코어를 사용합니다. 반대로 컴포넌트가 완전히 사라졌다가 새로운 훅 인스턴스로 생기면 그 ref도 새로 생깁니다. 함수 본문이 다시 실행되는 일과 훅 인스턴스가 새로 만들어지는 일은 다릅니다.

실습에서는 `renderHook`으로 실제 `useForm`을 실행하고, 값을 바꾼 뒤 `rerender`합니다. 확인할 것은 반환 객체의 모든 속성이 영원히 같다는 주장이 아닙니다. `control`의 참조가 유지되고, 공개 메서드로 읽은 값이 남아 있는지를 봅니다. 화면용 `formState`는 새 스냅샷으로 바뀔 수 있으므로 코어와 같은 정체성 조건을 걸면 안 됩니다.

## 상태를 보관하는 것과 상태를 보여 주는 것 사이

코어가 오래 살아 있다고 해서 리액트가 그 안의 변화를 저절로 아는 것은 아닙니다. 일반 객체의 속성을 바꾸어도 리액트 렌더가 예약되지는 않습니다. 그러므로 두 세계 사이에는 알림을 받아 리액트 상태를 갱신하는 연결이 필요합니다. 이 연결을 설치하는 부분이 다음 이펙트입니다.

```ts
// =======================
// 예제 1.3: 코어의 알림을 루트 렌더와 연결 (src/useForm.ts 120~145행)
// =======================
  useIsomorphicLayoutEffect(() => {
    resyncIfNeeded(true, getCurrentFormState, updateFormState);

    const unsubscribe = control._subscribe({
      formState: control._proxyFormState,
      callback: () =>
        updateFormState({
          ...control._formState,
          defaultValues:
            control._defaultValues as FormState<TFieldValues>['defaultValues'],
        }),
      reRenderRoot: true,
    });

    updateFormState((data) => ({
      ...data,
      isReady: true,
    }));

    control._formState.isReady = true;

    return () => {
      unsubscribe();
      snapshot(true, getCurrentFormState);
    };
  }, [control, resyncIfNeeded, snapshot]);
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useForm.ts#L120-L145)

구독 요청에 전달하는 `formState`는 화면의 상태값 자체가 아니라 `control._proxyFormState`입니다. 이 객체에는 어떤 상태 키를 읽었는지에 관한 정보가 담깁니다. 오류를 읽는 화면과 수정 여부를 읽는 화면이 같은 알림에 모두 반응하지 않도록, 구독의 관심 범위를 전달하는 것입니다. 자세한 getter 구현은 11장에서 읽지만, 여기서는 알림과 렌더 사이에 필터가 있다는 사실을 기억하면 됩니다.

콜백이 실제로 실행되면 코어의 `_formState`를 펼쳐 리액트 상태를 갱신합니다. 코어 전체를 새로 만들지는 않습니다. 즉 폼의 값과 등록 정보는 기존 코어에 남고, 화면에 필요한 상태만 새로운 객체로 건넵니다. 같은 데이터를 두 군데 무작정 복사하는 구조라기보다, 변경을 수행하는 저장소와 렌더에 전달하는 스냅샷을 분리한 구조입니다.

구독을 설치한 다음 `isReady`를 `true`로 만드는 순서도 중요합니다. 준비됐다는 표시는 단순히 훅 함수가 한 번 호출됐다는 뜻이 아닙니다. 알림을 받을 연결이 설치된 뒤에 준비 상태를 알립니다. 자식에서 폼을 조작하는 코드가 있다면, 코어가 존재하는 시점과 화면 구독이 준비된 시점을 구분해야 하는 이유가 여기에 있습니다.

이 코드 때문에 첫 렌더 이후 한 번 더 렌더가 생길 수 있습니다. 그러므로 “세 글자를 입력했으니 전체 렌더는 처음 한 번뿐이어야 합니다” 같은 테스트는 실제 계약을 잘못 표현합니다. 마운트를 끝낸 뒤 현재 횟수를 기준으로 삼고, 입력 후 증가분을 비교해야 합니다. 초기 연결에 든 비용과 입력마다 반복되는 비용을 따로 보는 것입니다.

정리 함수는 `unsubscribe`를 호출하고 재연결에 사용할 스냅샷을 남깁니다. 라이브러리가 리액트의 생명주기를 몰라도 된다는 말은 코어에만 적용됩니다. 훅 연결부는 언제 구독을 붙이고 언제 떼는지 알아야 합니다. 코어에서 리액트를 지웠다고 생명주기 문제가 사라지는 것이 아니라, 그 문제를 담당할 위치가 분명해지는 것입니다.

## 제어 객체는 유지해도 옵션은 멈춰 있지 않습니다

ref에 코어를 보관한다는 설명을 들으면 또 하나의 의문이 생깁니다. 처음 넘긴 옵션만 끝까지 사용하는 것일까요? 검증 모드나 외부 오류가 바뀌어도 처음 클로저에 갇힌다면, 폼은 화면의 새 요구를 반영할 수 없을 것입니다. 원본은 객체의 정체성과 옵션의 내용을 따로 취급합니다.

```ts
// =======================
// 예제 1.4: 사라진 옵션까지 반영하는 갱신 (src/useForm.ts 96~109행)
// =======================
  const previousOptions = control._options;
  const removedOptions: Record<string, unknown> = {};

  for (const key in RESET_OPTIONS) {
    if (key in previousOptions && !(key in props)) {
      removedOptions[key] = RESET_OPTIONS[key as keyof typeof RESET_OPTIONS];
    }
  }

  control._options = {
    ...removedOptions,
    ...props,
    validate: props.validate,
  };
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useForm.ts#L96-L109)

매 렌더에서 현재 props를 `control._options`에 반영합니다. 그 전에 `RESET_OPTIONS`에 있는 키를 순회하면서 이전에는 있었지만 이번 props에는 없는 옵션을 찾습니다. 단순히 새 props를 이전 옵션 위에 병합하기만 하면, 호출자가 지운 옵션이 코어 안에는 계속 남을 수 있습니다. 원본은 삭제 역시 변경의 한 종류로 다룹니다.

예를 들어 어떤 렌더에서는 resolver를 전달했다가 다음 렌더에서는 전달하지 않는 경우를 생각해 보겠습니다. 빈 props를 펼치는 것만으로 기존 resolver가 지워지지는 않습니다. 따라서 사라진 키에 대해 기본값 또는 `undefined`를 명시적으로 넣어야 합니다. 이 분기는 성능과 직접 관계없어 보이지만, 오래 살아 있는 객체를 재사용하는 선택이 낳은 책임입니다.

`validate`는 별도로 대입됩니다. 해당 prop이 없어지면 값도 `undefined`가 되도록 만들고, 다른 이펙트에서는 이전에 존재하던 폼 수준 검증이 사라졌을 때 그 오류를 정리합니다. 참조를 유지한다는 것은 내용까지 고정한다는 뜻이 아닙니다. 바깥의 설정 변화가 오래된 내부 상태와 충돌하지 않도록 동기화해야 합니다.

원본의 `src/__tests__/useForm/removedOptions.test.tsx`가 다루는 주제도 이 경계입니다. 훅을 한 번 호출하고 결과만 검사하는 테스트로는 옵션 제거를 확인할 수 없습니다. 같은 훅 인스턴스를 유지한 채 props를 바꾸어야 합니다. 소스에서 ref를 발견했다면, 테스트에서도 새 인스턴스를 만드는 경우와 같은 인스턴스에 새 입력을 주는 경우를 구분해서 읽어야 합니다.

## 기본값과 바깥에서 바뀌는 값은 다른 입력입니다

`defaultValues`와 `values`는 둘 다 값 객체처럼 보이지만, 훅 안에서는 다른 경로로 처리됩니다. 처음 폼을 만들 때의 기준을 제공하는 것과, 이미 존재하는 폼에 새 값을 계속 공급하는 것은 다른 일입니다. 이 차이를 놓치면 부모가 다시 렌더링될 때마다 기본값도 덮어써질 것이라고 기대하게 됩니다.

```ts
// =======================
// 예제 1.5: 외부 values 변화에 대한 초기화 (src/useForm.ts 193~212행)
// =======================
  React.useEffect(() => {
    if (props.values && !deepEqual(props.values, _values.current)) {
      control._reset(props.values, {
        keepFieldsRef: true,
        ...control._options.resetOptions,
      });
      if (
        !(
          control._options.resetOptions &&
          control._options.resetOptions.keepIsValid
        )
      ) {
        control._setValid();
      }
      _values.current = props.values;
      updateFormState((state) => ({ ...state }));
    } else {
      control._resetDefaultValues();
    }
  }, [control, props.values]);
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useForm.ts#L193-L212)

이펙트는 `props.values`가 있고 이전에 반영한 값과 깊게 다를 때 코어의 `_reset`을 호출합니다. 새 객체라는 이유만으로 무조건 초기화하지 않는다는 점이 중요합니다. 부모가 같은 내용의 객체를 새로 만들었다고 해서 사용 중인 폼까지 매번 초기화되어서는 안 되기 때문입니다. 비교 기준으로 사용되는 `_values` ref가 여기서 제 역할을 합니다.

초기화 옵션에는 `keepFieldsRef: true`가 먼저 들어갑니다. 이미 화면에 있는 입력과의 연결을 가능한 한 유지한 채 바깥의 값을 반영하려는 흐름입니다. 다만 그 뒤에 `resetOptions`를 펼치므로, 최종 정책은 호출자가 제공한 옵션까지 반영됩니다. 객체 전개의 순서도 공개 동작의 일부라는 점을 읽을 수 있습니다.

값이 달라지지 않은 경우에는 `_resetDefaultValues`를 호출합니다. 이름만 보면 동기 기본값을 매번 다시 쓰는 듯하지만, 코어의 해당 함수는 기본값이 함수인 경우를 처리합니다. 훅 파일 한 군데만 보고 함수 이름의 인상으로 결론 내리지 말아야 하는 이유입니다. 다음 장부터 코어로 내려가면, 호출한 함수가 실제로 어떤 조건에서 일하는지도 함께 볼 것입니다.

이런 경계를 UI 코드에 적용할 때는 먼저 의도를 골라야 합니다. 서버에서 새 레코드를 선택했으니 폼을 새 기준으로 바꾸려는 것인지, 같은 레코드의 일부만 프로그램으로 수정하려는 것인지, 사용자 수정은 보존하고 새 서버값만 받아들이려는 것인지에 따라 호출할 API와 보존 옵션이 달라집니다. 값을 객체 하나로 표현할 수 있다는 사실이 상태 전이까지 같다는 뜻은 아닙니다.

## 입력 이벤트 하나를 세 갈래로 나눠 봅니다

이제 한 글자를 입력하는 상황으로 돌아가 보겠습니다. 브라우저는 입력 요소의 표시값을 바꿉니다. 등록된 이벤트 핸들러는 그 값을 코어에 보관합니다. 그리고 필요한 경우 검증과 상태 알림을 수행합니다. 이 세 동작이 한 번의 사건에서 시작하더라도, 모두 폼 부모의 렌더를 요구하는 것은 아닙니다.

특히 검증 여부와 값 저장 여부를 구분해야 합니다. 제출할 때 검증하는 모드에서도 입력 중의 현재값은 계속 최신이어야 합니다. 검증을 건너뛴다는 이유로 값 수집까지 멈추면 제출 시 오래된 값이 나옵니다. 코어의 `onChange`는 값을 저장한 뒤 검증을 건너뛸지 결정한 경로로 진행합니다. 다음 장들에서 읽을 긴 함수는 이 책임들을 순서대로 나누고 있습니다.

dirty와 touched 역시 입력값과 다른 질문에 답합니다. 기본 이름을 지웠다가 다시 적으면 현재값은 기본값과 같아질 수 있지만, 입력을 떠난 적이 있다는 흔적은 남을 수 있습니다. 오류는 검증이 실행되는 시점에 달라집니다. 값 하나를 바꿀 때 모든 표시를 동시에 초기화하는 단순한 설계로는 이 관계를 표현하기 어렵습니다.

그래서 폼의 어려움은 필드 수에만 비례하지 않습니다. 같은 세 필드라도 서로 의존하는 검증이 있거나, 서버 오류가 들어오거나, 배열에서 행이 이동하면 수명이 얽힙니다. React Hook Form의 코어가 단순한 값 객체보다 큰 이유도 여기에 있습니다. 렌더를 줄이는 선택은 일을 없애는 것이 아니라, 각 일이 꼭 필요한 시점에만 실행되도록 경계를 세우는 선택입니다.

## 렌더 횟수를 읽을 때 지켜야 할 비교 기준

이 장의 실습은 같은 텍스트 입력을 두 방식으로 만듭니다. 비교용 컴포넌트는 `useState`의 문자열을 `value`로 내려보냅니다. 실제 패키지를 사용하는 컴포넌트는 `register`의 반환값을 입력에 연결하고, 폼 루트에서 값이나 상태를 구독하지 않습니다. 두 입력 모두 화면에 새 글자를 보여 주지만, 입력 후 부모 컴포넌트의 실행 횟수는 다를 수 있습니다.

여기서 “구독하지 않습니다”라는 조건을 빼면 주장이 달라집니다. 루트에서 `watch()`로 모든 값을 읽으면 입력 변화가 다시 루트의 관심사가 됩니다. 또는 `formState.isDirty`를 읽으면 처음 수정 상태로 바뀌는 순간 루트가 갱신될 수 있습니다. 라이브러리가 렌더를 무조건 막는 것이 아니라, 우리가 요구한 정보를 화면에 전달하는 것입니다.

따라서 실습은 절대 렌더 횟수보다 같은 조건에서의 증가분을 검사합니다. 또한 입력의 실제 DOM 값도 확인합니다. 렌더가 줄었지만 글자가 화면에 나타나지 않는 구현이라면 최적화가 아니라 연결 실패입니다. 값이 변하고 제출에서도 새 값이 읽히는데 불필요한 루트 렌더만 없는지를 함께 확인해야 의미 있는 비교가 됩니다.

이 테스트는 브라우저 전체의 성능 벤치마크는 아닙니다. 입력 처리 시간이나 복잡한 디자인 시스템의 비용을 숫자로 일반화하지 않습니다. 우리가 확인하는 것은 값 수집이 루트의 상태 갱신과 필수적으로 묶여 있지 않다는 구조적 주장입니다. 비용을 측정하려면 실제 화면의 구독 범위와 검증 규칙, 렌더 작업량까지 포함해야 합니다.

## 마지막 반환값에는 관찰 방법이 붙습니다

```ts
// =======================
// 예제 1.6: 반환 전에 화면 상태를 감싸는 부분 (src/useForm.ts 228~234행)
// =======================
  _formControl.current.formState = React.useMemo(
    () => getProxyFormState(formState, control),
    [control, formState],
  );

  return _formControl.current;
}
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useForm.ts#L228-L234)

훅은 마지막에 화면용 `formState`를 그대로 내보내지 않고 `getProxyFormState`로 감쌉니다. 리액트 상태와 코어는 이미 연결됐지만, 어떤 키를 읽는지 알아야 다음 알림에서 필요한 판단을 할 수 있기 때문입니다. 값을 보관하는 일, 변화 사실을 전달하는 일, 관심을 기록하는 일이 각기 다른 위치에 놓여 있습니다.

`useMemo`의 의존성은 `control`과 `formState`입니다. 코어가 같더라도 화면 상태가 바뀌면 새 읽기 표면이 만들어집니다. 반대로 같은 상태로 다시 실행되었다면 불필요하게 같은 getter 묶음을 만들지 않을 수 있습니다. 여기서도 오래 유지할 객체와 상태 변화에 맞춰 교체할 객체가 구분됩니다.

이 장만으로 프록시의 모든 조건을 외울 필요는 없습니다. 다만 `formState`를 읽는 행동이 단순한 데이터 접근 이상이라는 점은 기억해 두면 좋습니다. 나중에 필요한 키만 읽는 컴포넌트로 나누면, 코어를 분리하지 않고도 화면 갱신 범위를 좁힐 수 있습니다. 11장과 12장에서 그 차이를 실제 렌더 테스트로 확인하겠습니다.

아래 비교에서는 마운트가 끝난 뒤의 횟수를 기준으로 삼습니다. 실제 패키지의 입력이 새 글자를 보여 주면서도 루트를 다시 실행하지 않는지 함께 확인합니다.

```tsx
// =======================
// 예제 1.7: 입력 표시와 루트 렌더 비교
// labs/02-react-hook-form/01-rendering/reading-use-form.test.tsx
// =======================
it('비제어 입력은 표시값을 바꾸면서 구독하지 않은 폼 루트를 다시 렌더하지 않습니다', () => {
  const renders = { controlled: 0, registered: 0 }
  function Controlled() {
    renders.controlled++
    const [value, setValue] = useState('')
    return <input aria-label="controlled" value={value} onChange={(event) => setValue(event.target.value)} />
  }
  function Registered() {
    renders.registered++
    const { register } = useForm({ defaultValues: { name: '' } })
    return <input aria-label="registered" {...register('name')} />
  }
  const view = render(<><Controlled /><Registered /></>)
  const baseline = { ...renders }

  for (const label of ['controlled', 'registered']) {
    for (const value of ['a', 'ab', 'abc']) {
      fireEvent.change(view.getByLabelText(label), { target: { value } })
    }
  }

  expect(renders.controlled - baseline.controlled).toBe(3)
  expect(renders.registered - baseline.registered).toBe(0)
  expect(view.getByLabelText('registered')).toHaveProperty('value', 'abc')
})
```

## 정리하면

- 비제어 입력은 DOM의 표시값을 부모 렌더와 분리하지만, 값 수집과 검증을 없애지는 않습니다.
- `useForm`은 제어 객체를 ref에 보관하고, 화면에 전달할 상태는 별도의 리액트 상태로 관리합니다.
- 코어의 정체성을 유지하면서도 props의 변경과 옵션 제거는 따로 반영합니다.
- 구독이 준비되는 초기 렌더와 사용자 입력으로 생기는 렌더는 나누어 측정해야 합니다.
- 렌더 범위는 어떤 값을 어디서 구독하는지에 따라 달라집니다.

제가 이 훅에서 배운 점은 값이 바뀌었다는 사실만으로 화면 전체가 그 변화를 처리해야 하는 것은 아니라는 것입니다. 반대로 화면이 다시 실행되지 않는다고 데이터까지 멈춘 것도 아닙니다. 두 흐름을 구분하면 최적화할 위치뿐 아니라 상태를 보관할 위치도 달라집니다. 다음 장에서는 ref 안의 연결이 가리키는 `createFormControl`로 내려가, 리액트 바깥에 있는 폼의 저장 공간과 알림을 읽겠습니다.
