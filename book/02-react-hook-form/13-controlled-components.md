# 13장. 같은 코어에 제어 입력을 붙입니다

달력 컴포넌트가 선택한 날짜를 `onChange(date)`로 돌려줍니다. 드롭다운은 이벤트 대신 선택 객체를 반환하고, 값 prop의 이름도 value가 아닐 수 있습니다. 여기에 `register`의 반환값을 그대로 펼치면 충분할까요? 저는 비제어 입력을 기본으로 하는 라이브러리가 이런 위젯을 어떻게 다루는지 궁금했습니다. 원본은 새 폼 코어를 만들지 않고, 입력과 코어 사이의 방향을 바꿉니다.

`useController`는 코어 값을 구독해 컴포넌트의 값으로 공급하고, 컴포넌트가 내보낸 값을 코어의 이벤트 모양으로 바꿉니다. `Controller`는 그 훅을 render 함수로 감싼 컴포넌트입니다. 이번 장에서는 이 연결이 값 전달만으로 끝나지 않고 상태 읽기, 포커스, 초기값, 등록 해제까지 포함한다는 점을 읽겠습니다.

## 비제어 코어라는 별도의 제한은 없습니다

앞에서 본 코어는 값 트리와 등록 정보, 검증과 구독을 관리합니다. 값이 반드시 DOM의 `value`에서만 와야 하는 것은 아닙니다. 이벤트 경로는 입력 종류가 없는 target의 값도 받아들이고, 공개 setValue도 있습니다. 제어 위젯을 지원하려고 검증기와 reset 로직을 다시 만들 필요가 없습니다.

달라지는 것은 **어댑터(adapter)**의 역할입니다. 비제어 입력에서는 DOM에서 값을 읽고 필요할 때 직접 반영하는 참조가 중요합니다. 제어 입력에서는 코어 값을 구독해 prop으로 내려주는 흐름이 필요합니다. 두 방식은 같은 저장소를 사용할 수 있지만 값이 화면에 도달하는 경로가 다릅니다.

이 때문에 Controller를 사용한다고 폼 전체가 제어 방식으로 바뀌는 것은 아닙니다. 일반 input은 register로 연결하고, 특정 위젯만 Controller로 연결할 수 있습니다. 각 필드가 같은 코어에 참여하므로 제출, 오류, 기본값의 의미는 공유합니다. 하나의 폼 안에서 입력 어댑터를 섞을 수 있는 구조입니다.

반대로 같은 필드를 register와 Controller로 중복 연결할 이유는 없습니다. useController 내부가 이미 등록을 수행합니다. 사용자가 바깥에서 같은 이름을 다시 등록해 props를 겹쳐 펼치면 이벤트와 ref가 서로 덮일 수 있습니다. 어댑터가 소유한 연결과 호출자가 공급할 위젯 prop의 경계를 분명히 해야 합니다.

## 기본값은 현재값부터 찾습니다

```ts
// =======================
// 예제 13.1: 제어 필드의 초기값과 두 구독 (src/useController.ts 61~84행)
// =======================
  const defaultValueMemo = React.useMemo(() => {
    const resolved = get(
      control._formValues,
      name,
      get(control._defaultValues, name, defaultValue),
    );

    return isUndefined(resolved)
      ? getNullAncestorValue(control, name)
      : resolved;
  }, [control, name, defaultValue]);

  const value = useWatch({
    control,
    name,
    defaultValue: defaultValueMemo,
    exact,
  }) as FieldPathValue<TFieldValues, TName>;

  const formState = useFormState({
    control,
    name,
    exact,
  });
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useController.ts#L61-L84)

기본 출력은 현재값에서 먼저 찾고, 없으면 코어 기본값과 필드 defaultValue를 봅니다. 이미 사용자가 입력한 값이 있는데 필드가 다시 렌더링되었다는 이유로 prop의 defaultValue로 덮어쓰지 않으려는 우선순위입니다. 기본값은 현재값보다 앞에 서는 지속 제어값이 아닙니다.

값이 undefined로 해결되면 `getNullAncestorValue`를 확인합니다. 부모 객체가 명시적으로 null인 경우 단순히 경로가 없는 것과 구분하려는 경계입니다. 부모를 비운 뒤 자식 기본값이 예전 값으로 살아나는 것은 의도와 다를 수 있습니다. 중첩 값에서 부재와 명시적 비움의 차이를 제어 입력 연결에서도 유지합니다.

이렇게 얻은 기본 출력을 useWatch에 넘깁니다. 값 변화는 훅 위치의 리액트 상태를 통해 전달됩니다. 동시에 useFormState로 같은 이름의 오류와 dirty, touched 같은 상태를 구독할 준비를 합니다. 값 구독과 상태 구독이 서로 다른 훅이라는 점이 중요합니다. 이름이 같더라도 값과 평가 상태의 변화 시점은 다릅니다.

exact는 기본 true입니다. 12장에서 읽었듯 이 버전의 exact는 같은 이름뿐 아니라 조상 객체의 교체도 받습니다. profile.name을 제어하는 위젯이 profile 전체 교체를 무시하면 오래된 값을 prop으로 받을 수 있으므로, 이 이름 필터의 조상 조건이 여기서 실제 의미를 갖습니다.

## 등록 메서드는 같은 코어에서 가져옵니다

```ts
// =======================
// 예제 13.2: 등록 결과와 최신 props를 보관 (src/useController.ts 86~97행)
// =======================
  const _props = React.useRef(props);
  const _proxyRef = React.useRef<any>(null);

  const _registerProps = React.useRef(
    control.register(name, {
      ...props.rules,
      value,
      ...(isBoolean(props.disabled) ? { disabled: props.disabled } : {}),
    }),
  );

  _props.current = props;
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useController.ts#L86-L97)

control.register에 규칙과 현재값, 필요한 disabled 옵션을 넘깁니다. 반환된 onChange와 onBlur는 나중에 어댑터가 호출합니다. 별도의 검증 이벤트 체계를 만들지 않고 앞 장들에서 읽은 코어 이벤트로 다시 들어가는 구조입니다. 그래서 제어 입력도 같은 mode와 criteriaMode를 사용할 수 있습니다.

이 코드를 읽을 때 useRef의 초기 인자가 지연 실행이라고 생각하면 안 됩니다. `control.register(...)`라는 표현식은 렌더 중 평가됩니다. ref가 보관하는 값의 초기화와 인자 표현식의 실행은 다른 문제입니다. 원본은 재등록이 메타데이터를 갱신하는 동작이라는 전제 위에서 이 형태를 사용합니다.

`_props.current = props`는 최신 규칙과 옵션을 나중의 콜백에서 읽도록 합니다. 콜백 함수 참조를 매번 바꾸지 않으면서도 오래된 props에 갇히지 않게 하는 패턴입니다. 구독 콜백과 compute를 ref로 연결했던 useWatch와 같은 수명 분리 원리를 볼 수 있습니다.

reset처럼 코어가 등록 트리를 교체한 뒤에는 기존 이벤트 연결이 다시 등록을 보완해야 할 수 있습니다. 아래 onChange와 onBlur가 필드 존재 여부를 확인하는 이유입니다. 제어 컴포넌트는 화면에 남아 있는데 내부 메타데이터가 재구성된 상황까지 연결을 이어가야 합니다.

## fieldState도 읽을 때 관심을 기록합니다

```ts
// =======================
// 예제 13.3: 필드 상태를 이름별 getter로 제공 (src/useController.ts 99~127행)
// =======================
  const fieldState = React.useMemo(
    () =>
      Object.defineProperties(
        {},
        {
          invalid: {
            enumerable: true,
            get: () => !!get(formState.errors, name),
          },
          isDirty: {
            enumerable: true,
            get: () => !!get(formState.dirtyFields, name),
          },
          isTouched: {
            enumerable: true,
            get: () => !!get(formState.touchedFields, name),
          },
          isValidating: {
            enumerable: true,
            get: () => !!get(formState.validatingFields, name),
          },
          error: {
            enumerable: true,
            get: () => get(formState.errors, name),
          },
        },
      ) as ControllerFieldState,
    [formState, name],
  );
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useController.ts#L99-L127)

fieldState는 invalid, isDirty, isTouched, isValidating, error를 getter로 제공합니다. 각 getter는 지역 formState의 해당 트리에서 이름을 조회합니다. 별도의 필드 상태 저장소를 만들지 않고, 폼 상태를 필드 관점으로 읽는 표면을 만듭니다. 데이터 중복 없이 더 작은 API를 제공하는 방식입니다.

예를 들어 fieldState.isDirty를 읽으면 formState.dirtyFields를 읽습니다. 이 접근은 이전 장의 프록시 getter를 통해 관심을 기록합니다. fieldState 자체를 만들었다는 이유만으로 모든 상태 키가 구독되는 것은 아닙니다. 실제로 필요한 속성을 읽는 순간 해당 상태 종류와 연결됩니다.

invalid는 오류의 존재 여부이고 error는 오류 객체입니다. 둘 중 무엇을 읽는지에 따라 표시 방식은 달라지지만 내부에서는 같은 errors 트리를 봅니다. isTouched와 isDirty는 각각 touchedFields와 dirtyFields에서 읽으므로, 제어 입력에서도 상호작용 이력과 기준값의 차이가 분리됩니다.

이 getter에는 enumerable이 true로 지정되어 있습니다. 앞 장의 formState 읽기 표면과 속성 기술자가 다릅니다. 서로 모두 프록시처럼 동작한다고 객체 전개의 결과까지 같다고 가정해서는 안 됩니다. 작은 읽기 표면마다 어떤 접근 문법을 지원할지 선택이 다를 수 있습니다.

실습에서는 value 변경 뒤 isDirty가 켜지고 blur 뒤 isTouched가 켜지는지 확인합니다. 두 상태가 같은 순간에 무조건 바뀌는 것이 아니라 각 사건에 맞춰 움직여야 합니다. 제어 위젯이 onBlur 연결을 빠뜨리면 값은 바뀌어도 touched와 onBlur 검증 정책은 기대대로 동작하지 않을 수 있습니다.

## onChange는 값을 코어의 이벤트로 번역합니다

```ts
// =======================
// 예제 13.4: 외부 입력을 이름 있는 change 이벤트로 변환 (src/useController.ts 129~149행)
// =======================
  const onChange = React.useCallback(
    (event: unknown) => {
      const value = getEventValue(event);

      if (!get(control._fields, name)) {
        _registerProps.current = control.register(name, {
          ..._props.current.rules,
          value,
        });
      }

      return _registerProps.current.onChange({
        target: {
          value: getEventValue(event),
          name: name as InternalFieldName,
        },
        type: EVENTS.CHANGE,
      });
    },
    [name, control],
  );
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useController.ts#L129-L149)

외부 입력은 unknown으로 받습니다. `getEventValue`가 이벤트라면 그 안의 값을 읽고, 이벤트가 아니면 값 자체를 사용합니다. 따라서 일반 input의 이벤트와 문자열을 직접 주는 위젯을 같은 어댑터로 연결할 수 있습니다. 콜백 이름이 다르면 위젯의 콜백에 field.onChange를 연결하면 됩니다.

그다음 코어가 기대하는 `target: { value, name }`과 change 종류를 만듭니다. 여기에는 DOM의 type이 없습니다. 코어는 앞 장에서 본 분기에 따라 getEventValue로 이 값을 읽습니다. DOM 종류별 그룹 수집을 다시 수행하지 않고 이미 외부 컴포넌트가 만든 하나의 값을 받아들이는 경계입니다.

이 번역 덕분에 드롭다운이 선택 객체를 내보내거나 체크박스가 boolean을 내보낼 수 있습니다. 다만 그 값이 폼 모델에서 어떤 타입인지 정해야 합니다. 위젯의 선택 객체 전체를 저장할지 ID만 저장할지는 어댑터를 사용하는 애플리케이션의 결정입니다. 라이브러리가 외부 객체의 도메인 의미를 추론하지는 않습니다.

반환값은 등록 핸들러의 결과를 그대로 반환합니다. 코어 onChange가 비동기 검증을 수행하므로 프로미스 형태의 결과를 받을 수 있습니다. 원본 useController 테스트도 promise-like 반환을 확인합니다. 실습에서는 field.onChange의 결과를 await해 이벤트 처리가 끝난 시점에 단언할 수 있습니다.

이것은 이벤트가 끝날 때까지 실제 화면 사용자 입력을 멈춘다는 뜻이 아닙니다. 호출자는 필요한 경우 결과를 기다릴 수 있고, 리액트 이벤트 시스템은 자기 방식으로 처리합니다. 테스트에서 임의의 sleep을 넣지 않고 정확한 작업 결과를 기다릴 수 있는 계약으로 이해하면 좋습니다.

## onBlur는 외부 이벤트의 값에 기대지 않습니다

```ts
// =======================
// 예제 13.5: blur에는 코어의 현재값을 사용 (src/useController.ts 151~168행)
// =======================
  const onBlur = React.useCallback(() => {
    const value = get(control._formValues, name);

    if (!get(control._fields, name)) {
      _registerProps.current = control.register(name, {
        ..._props.current.rules,
        value,
      });
    }

    return _registerProps.current.onBlur({
      target: {
        value,
        name: name as InternalFieldName,
      },
      type: EVENTS.BLUR,
    });
  }, [name, control]);
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useController.ts#L151-L168)

onBlur는 인자를 읽지 않고 코어의 현재값을 가져옵니다. 커스텀 위젯은 blur 콜백에 값이나 DOM target을 제공하지 않을 수 있습니다. 이미 change에서 코어에 값이 반영되었다면 blur의 역할은 그 값을 다시 수집하기보다 상호작용이 끝났다는 사건을 알리는 것입니다.

이 방식은 위젯의 이벤트 형식에 대한 요구를 줄입니다. `onLeave`처럼 아무 인자 없는 콜백을 제공하는 컴포넌트도 field.onBlur를 연결할 수 있습니다. 값 변경과 포커스 이탈을 각각 코어 계약으로 바꾸면 외부 UI의 이름과 내부 API를 한곳에서 대응시킬 수 있습니다.

하지만 onChange를 빠뜨린 채 onBlur만 연결하면 최신값을 알 수 없습니다. 이 함수는 외부 위젯 안의 비공개 상태를 찾아 읽지 않습니다. 코어에 이미 있는 값을 사용하는 구조이므로, 값 변화의 경로가 정상적으로 연결되어 있어야 합니다. 어댑터의 각 연결이 어떤 전제를 갖는지 이해해야 합니다.

등록 정보가 사라졌다면 blur에서도 다시 등록합니다. reset 이후 첫 사건이 change가 아니라 blur일 수 있기 때문입니다. 같은 보완이 두 이벤트에 있는 것은 중복처럼 보여도 각 진입점의 수명을 지키는 역할입니다. 어느 사건이 먼저 올지 하나로 고정하지 않습니다.

## ref에는 값 대신 할 수 있는 동작을 남깁니다

```ts
// =======================
// 예제 13.6: 제어 위젯 참조의 기능을 감싸는 부분 (src/useController.ts 170~191행)
// =======================
  const ref = React.useCallback(
    (elm: any) => {
      if (elm) {
        _proxyRef.current = {
          focus: () => isFunction(elm.focus) && elm.focus(),
          select: () => isFunction(elm.select) && elm.select(),
          setCustomValidity: (message: string) =>
            isFunction(elm.setCustomValidity) && elm.setCustomValidity(message),
          reportValidity: () =>
            isFunction(elm.reportValidity) && elm.reportValidity(),
        };
      }

      const field = get(control._fields, name);

      if (field && field._f && elm) {
        field._f.ref = _proxyRef.current;
        field._f._c = true;
      }
    },
    [control._fields, name],
  );
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useController.ts#L170-L191)

제어 입력의 ref는 실제 요소 전체를 코어에 저장하는 대신 focus, select, setCustomValidity, reportValidity를 가진 작은 객체로 감쌉니다. 각 메서드가 실제로 함수인지 확인하고 호출합니다. 값은 useWatch와 onChange로 연결되어 있으므로, ref는 주로 입력에 수행할 동작을 제공하는 역할입니다.

이렇게 나누면 위젯이 반드시 HTMLInputElement와 동일한 객체를 노출할 필요는 줄어듭니다. 포커스를 줄 수 있는 핸들을 제공한다면 그 기능을 연결할 수 있습니다. 하지만 위젯이 focus를 제공하지 않으면 오류 포커스도 수행할 수 없습니다. 값을 잘 주고받는 것과 포커스 계약을 지원하는 것은 별도 확인 사항입니다.

`_c` 표시는 이 필드가 제어 연결이라는 사실을 메타데이터에 남깁니다. 6장의 빈 값 검사에서 DOM의 빈 문자열을 무조건 기준으로 삼지 않던 조건과 이어집니다. 값의 권위가 DOM 프로퍼티가 아니라 제어 흐름에 있다는 정보를 검증 쪽에 전달합니다.

ref 콜백이 null을 받는다고 여기서 즉시 unregister하지는 않습니다. 실제 정리 정책은 아래 이펙트 cleanup이 shouldUnregister와 배열 작업 상태를 보고 결정합니다. DOM 참조 수신과 논리 필드 수명을 한 콜백에 모두 몰아넣지 않습니다.

외부 컴포넌트가 ref를 `inputRef` 같은 다른 prop으로 받는다면 그 prop에 field.ref를 연결해야 합니다. field 객체를 그대로 펼치는 방식은 위젯의 prop 이름이 맞을 때만 유효합니다. 어댑터는 이름을 번역할 재료를 제공하지만, 외부 API의 실제 prop 계약을 확인하는 일까지 대신하지는 않습니다.

## field 객체는 한 방향의 값과 두 종류의 사건을 담습니다

```ts
// =======================
// 예제 13.7: 외부 컴포넌트에 전달할 필드 계약 (src/useController.ts 193~205행)
// =======================
  const field = React.useMemo(
    () => ({
      name,
      value,
      ...(isBoolean(disabled) || formState.disabled
        ? { disabled: formState.disabled || disabled }
        : {}),
      onChange,
      onBlur,
      ref,
    }),
    [name, disabled, formState.disabled, onChange, onBlur, ref, value],
  );
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useController.ts#L193-L205)

field에는 name, value, onChange, onBlur, ref가 모입니다. 필요하면 disabled도 포함됩니다. 값은 코어에서 위젯으로 내려가고, change와 blur는 위젯에서 코어로 올라갑니다. ref는 코어가 위젯에 동작을 요청할 통로입니다. 같은 객체 안에 있지만 방향과 책임은 서로 다릅니다.

메모이제이션의 의존성에는 value와 name뿐 아니라 disabled 상태와 콜백들이 들어 있습니다. 값이 변하면 field 객체도 갱신될 수 있습니다. field의 참조가 영원히 같을 것이라고 기대해서는 안 됩니다. 안정적인 콜백과 변화해야 하는 값 표면을 함께 담는 객체이기 때문입니다.

formState.disabled가 켜지면 필드의 개별 disabled와 합쳐 최종 속성을 만듭니다. 또 별도 이펙트가 코어의 disabled 이름 집합을 갱신합니다. UI를 비활성화하는 표시와 검증·제출에서 해당 이름을 다루는 정책을 연결해야 일관된 동작이 됩니다. 화면만 회색으로 만드는 것으로 폼 계약이 완성되는 것은 아닙니다.

체크박스처럼 값 prop이 아니라 checked를 사용하는 위젯은 field.value를 알맞게 대응시켜야 합니다. 문자열 필드처럼 value에 그대로 넣으면 체크 여부의 제어 계약과 다를 수 있습니다. 원본 테스트도 checked에 boolean을 연결하는 형태와 외부 값 변환을 하는 형태를 나누어 확인합니다.

## 등록 해제는 보존 정책과 배열 작업을 함께 봅니다

이펙트가 시작되면 코어 옵션과 필드 옵션을 합쳐 `_shouldUnregisterField`를 계산합니다. 등록을 다시 맞추고 mount와 제어 표시를 켭니다. shouldUnregister를 사용하는 필드는 기본값과 현재값의 출발점도 다시 준비합니다. 입력이 화면에 생기는 사건은 값과 기준의 수명에도 영향을 줍니다.

현재값이 이미 있으면 무조건 기본값으로 덮지 않고, undefined인 경우에만 보충하는 조건이 있습니다. 재마운트와 새 입력은 다를 수 있습니다. 같은 필드를 다시 보여 줄 때 이전 편집을 남길지 새 기준을 사용할지는 이 정책과 코어 옵션에 의해 정해집니다.

```ts
// =======================
// 예제 13.8: 배열 작업 중 해제를 보류하는 cleanup (src/useController.ts 264~273행)
// =======================
    return () => {
      (
        isArrayField
          ? _shouldUnregisterField && !control._state.action
          : _shouldUnregisterField
      )
        ? control.unregister(name)
        : updateMounted(name, false);
    };
  }, [name, control, isArrayField, shouldUnregister]);
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useController.ts#L264-L273)

배열 필드이면 unregister 조건에 `!control._state.action`이 추가됩니다. 행 이동 과정에서 이름과 ref가 재연결되는 것을 실제 삭제로 오해하지 않으려는 장치입니다. shouldUnregister를 켰더라도 배열 연산 중에는 무조건 값을 버리지 않습니다.

등록 해제를 하지 않는 경우에는 mount를 false로 표시합니다. 값이 남아 있다고 현재 화면에 마운트된 필드인 것은 아닙니다. 검증은 mount 여부를 별도로 보므로, 값 보존과 활성 검증 대상의 수명을 나눌 수 있습니다. 6장에서 마운트 조건을 먼저 확인한 이유가 여기서 이어집니다.

이 cleanup은 name이 바뀔 때도 이전 이름의 연결을 정리하는 역할을 합니다. 같은 컴포넌트 인스턴스가 다른 경로를 편집하게 되면, 이전 필드와 새 필드를 동시에 소유하는 상태를 남겨서는 안 됩니다. 12장의 useWatch가 같은 렌더에서 새 이름의 값을 반환하는 경로와 함께 동작합니다.

## Controller는 useController를 한 번 감쌉니다

```ts
// =======================
// 예제 13.9: render 함수로 훅 결과를 전달 (src/controller.tsx 18~25행)
// =======================
export const Controller = <
  TFieldValues extends FieldValues = FieldValues,
  TName extends FieldPath<TFieldValues> = FieldPath<TFieldValues>,
  TTransformedValues = TFieldValues,
>(
  props: ControllerProps<TFieldValues, TName, TTransformedValues>,
) =>
  props.render(useController<TFieldValues, TName, TTransformedValues>(props));
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/controller.tsx#L18-L25)

실행 코드는 useController를 호출한 결과를 props.render에 넘기는 것이 전부입니다. Controller를 사용한다고 또 다른 저장소나 검증기가 생기지 않습니다. 컴포넌트 문법으로 연결할지 훅을 직접 호출하는 컴포넌트를 만들지는 표현 방식의 차이입니다.

훅은 재사용 가능한 입력 컴포넌트를 만들 때 편리합니다. 컴포넌트 내부에서 field와 fieldState를 읽고 외부 위젯의 prop 이름에 맞춰 연결할 수 있습니다. Controller는 폼을 작성하는 자리에서 render 함수를 통해 연결을 바로 표현하기 좋습니다. 어느 쪽이든 실제 구독과 수명은 같은 useController 구현을 사용합니다.

타입 매개변수는 폼 값과 필드 이름, 변환 출력의 관계를 전달합니다. 실행 부분이 짧아도 타입 선언이 필요한 이유입니다. name이 어떤 값 타입을 가리키는지 알아야 field.value가 외부 컴포넌트의 입력과 맞는지 검사할 수 있습니다. 10장의 경로 타입이 다시 사용자 API에 연결됩니다.

## 별도 useState를 더하면 무엇이 달라질까요

제어 위젯을 연결하면서 field.value를 다시 지역 useState에 복사하고 그 값을 화면에 쓰는 코드를 생각해 볼 수 있습니다. 그러면 코어와 지역 상태라는 두 개의 값 원천이 생깁니다. change에서는 둘 다 갱신하고, reset에서는 지역 상태도 맞추고, 외부 values 변경에서도 동기화해야 합니다.

원본 어댑터는 그 복사본을 요구하지 않습니다. useWatch가 코어를 구독해 value를 공급하므로 reset과 프로그램 변경도 같은 경로로 위젯에 전달됩니다. 별도 편집 버퍼가 제품 요구라면 의도적으로 둘 수 있지만, 단순 연결을 위해 복제하면 수명과 동기화 책임이 늘어납니다.

특히 reset 테스트가 이 차이를 잘 드러냅니다. 입력 이벤트로는 정상 동작해도 폼의 reset을 호출했을 때 위젯이 이전 지역값을 계속 보여 줄 수 있습니다. 따라서 제어 컴포넌트 실습은 사용자 change뿐 아니라 프로그램 setValue와 reset도 확인해야 합니다. 양방향 연결의 두 방향이 모두 살아 있어야 합니다.

## 렌더 격리는 제어 입력에서도 필요합니다

제어 입력은 value가 바뀌면 그 값을 받는 컴포넌트가 다시 렌더링되는 것이 자연스럽습니다. 목표는 그 렌더를 없애는 것이 아니라 관련 없는 형제와 루트까지 불필요하게 확장하지 않는 것입니다. useController가 값과 상태 구독을 훅 수준에 둔 이유입니다.

원본 테스트는 두 Controller 필드 중 하나를 바꿨을 때 각 필드의 렌더 수가 어떻게 달라지는지 확인합니다. 한 필드가 dirty와 touched를 읽으면 그 상태 전이에도 반응하지만, 다른 필드가 그 키를 읽지 않으면 같은 알림을 모두 소비하지 않습니다. 제어 여부와 선택 구독은 독립적으로 조합할 수 있습니다.

실습에서도 두 필드를 나누고 마운트 이후 증가분을 비교합니다. 동시에 바뀐 필드의 실제 value와 fieldState를 확인합니다. 화면을 갱신하지 않는 잘못된 어댑터가 렌더 횟수만 적어서 통과해서는 안 됩니다. 필요한 변화는 반영하고 관련 없는 변화만 격리하는 것이 계약입니다.

## 실습에서 네 방향을 확인합니다

첫째, 문자열을 직접 field.onChange에 전달해 코어 값과 위젯 표시가 함께 바뀌는지 확인합니다. 둘째, field.onBlur를 호출해 touched가 기록되는지 봅니다. 셋째, 코어 reset으로 값을 바꾸었을 때 위젯이 새 기본값을 표시하는지 확인합니다. 넷째, 실제 입력 ref가 오류 포커스나 명시적 포커스 연결에 참여할 수 있는지 검사합니다.

이 네 방향을 함께 보면 어댑터가 값 하나를 옮기는 함수보다 넓다는 것을 알 수 있습니다. 입력에서 코어로, 코어에서 입력으로, 상호작용에서 상태로, 오류에서 포커스로 이어지는 통로가 각각 필요합니다. 외부 UI 라이브러리를 연결할 때도 어떤 통로를 제공하는지 먼저 확인하면 누락을 찾기 쉽습니다.

테스트는 실제 react-hook-form을 import하고 실제 리액트 훅을 렌더링합니다. 작은 useController 복제품이 같은 결과를 낸다는 것만으로는 설치 버전의 reset·구독·ref 조합을 확인할 수 없습니다. 이 장의 주장은 원본 연결 전체를 통과하는 테스트에서 확인합니다.

이 테스트는 DOM 이벤트 없이 문자열을 직접 전달합니다. 같은 코어에서 값과 dirty, blur에 따른 touched가 연결되는지 확인합니다.

```tsx
// =======================
// 예제 13.10: 직접 값과 blur의 제어 연결
// labs/02-react-hook-form/13-controller/reading-controller.test.tsx
// =======================
it('직접 전달한 값과 blur를 같은 코어의 dirty와 touched에 연결합니다', async () => {
  const { result } = renderHook(() => {
    const form = useForm({ defaultValues: { name: '' } })
    const controller = useController({ control: form.control, name: 'name' })
    void controller.fieldState.isDirty
    void controller.fieldState.isTouched
    return { form, ...controller }
  })

  await act(async () => { await result.current.field.onChange('Ada') })
  await act(async () => { await result.current.field.onBlur() })

  expect(result.current.field.value).toBe('Ada')
  expect(result.current.form.getValues('name')).toBe('Ada')
  expect(result.current.fieldState).toMatchObject({ isDirty: true, isTouched: true })
})
```

## 정리하면

- useController는 같은 폼 코어에 값 구독과 이벤트 변환을 붙입니다.
- fieldState의 getter는 필요한 상태 종류를 지역 구독에 연결합니다.
- onChange는 외부 값이나 이벤트를 이름 있는 코어 이벤트로 바꿉니다.
- onBlur는 코어의 현재값을 사용하고, ref는 포커스와 유효성 표시 기능을 제공합니다.
- shouldUnregister와 배열 작업 상태가 필드 정리의 수명을 함께 결정합니다.

제가 이 어댑터에서 배운 점은 입력 방식이 달라도 코어의 책임을 다시 만들 필요가 없다는 것입니다. 차이는 경계에서 번역하고, 값과 검증의 규칙은 한곳에 남길 수 있습니다. 마지막 장에서는 같은 입력이 배열에서 다른 위치로 이동하는 경우를 읽겠습니다. 값의 주소와 컴포넌트의 정체성이 갈라지는 순간입니다.
