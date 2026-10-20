# 7장. 검사할 수 있어도 지금 검사하지는 않습니다

같은 값과 같은 규칙인데, 글자를 바꿀 때는 조용하다가 입력을 떠나는 순간 오류가 나타납니다. 제출을 한 번 누른 뒤에는 글자를 고치자마자 오류가 사라집니다. 저는 처음에 이 차이를 이벤트 핸들러마다 다른 검증기를 붙인 결과라고 생각했습니다. 실제 코드는 같은 검증기를 두고, 그 앞에서 지금 실행해야 하는지를 결정합니다.

폼의 사용감은 이 앞단의 판단에 크게 좌우됩니다. 사용자가 아직 입력 중인데 매 글자마다 실패를 보여 줄지, 한 번 입력을 마쳤다고 볼 때 검사할지, 제출 후에는 어떻게 다시 검사할지 정해야 합니다. 이 장에서는 `getValidationModes`와 `skipValidation`을 읽고, 실패한 뒤 첫 오류 입력으로 포커스를 옮기는 과정까지 이어 보겠습니다.

## 첫 검증과 제출 이후 검증은 다른 정책입니다

```ts
// =======================
// 예제 7.1: 검증 시점과 포커스의 기본 옵션 (src/logic/createFormControl.ts 113~117행)
// =======================
export const defaultOptions = {
  mode: VALIDATION_MODE.onSubmit,
  reValidateMode: VALIDATION_MODE.onChange,
  shouldFocusError: true,
} as const;
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L113-L117)

기본 `mode`는 제출 시점이고, `reValidateMode`는 변경 시점입니다. 처음부터 오류를 계속 보여 주기보다 제출에서 검사하고, 이미 제출을 경험한 뒤에는 수정에 빠르게 반응하는 기본 정책입니다. 두 옵션을 따로 둔 이유는 같은 폼도 사용자가 어느 단계를 거쳤는지에 따라 피드백의 의미가 달라지기 때문입니다.

여기서 제출 이후라는 조건을 “오류가 있는 필드만”이라는 조건과 섞지 않는 것이 좋습니다. 시점 선택 함수가 받는 상태는 `isSubmitted`이고, 해당 필드의 오류 객체 자체는 인자로 받지 않습니다. 코어가 그 앞에서 검증 효과가 있는지 별도로 확인합니다. 시점과 검증 필요성은 두 단계의 판단입니다.

폼을 초기화하면 제출 여부도 보존 옵션에 따라 바뀝니다. 따라서 reset 이후 검증 방식이 달라지는 현상은 단순히 값이 바뀌어서가 아닐 수 있습니다. 검증 정책이 참고하는 상태가 바뀐 것입니다. 앞 장에서 값과 제출 표시를 별도로 읽었던 이유가 여기서 이어집니다.

이 옵션들을 외울 때는 이벤트 이름만 나열하기보다 시간축에 놓아 보는 편이 좋습니다. 제출 전, 첫 blur 전, 첫 blur 후, 제출 후라는 단계가 있고, 각 단계에서 change와 blur를 어떻게 다룰지 결정합니다. 같은 이벤트라도 단계가 다르면 결과가 달라집니다.

## 문자열 모드를 작은 플래그 집합으로 바꿉니다

```ts
// =======================
// 예제 7.2: 모드 문자열의 정규화 (src/logic/getValidationModes.ts 4~10행)
// =======================
export default (mode?: Mode): ValidationModeFlags => ({
  isOnSubmit: !mode || mode === VALIDATION_MODE.onSubmit,
  isOnBlur: mode === VALIDATION_MODE.onBlur,
  isOnChange: mode === VALIDATION_MODE.onChange,
  isOnAll: mode === VALIDATION_MODE.all,
  isOnTouch: mode === VALIDATION_MODE.onTouched,
});
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getValidationModes.ts#L4-L10)

`getValidationModes`는 모드 문자열을 여러 불리언으로 바꿉니다. 입력이 없으면 제출 모드로 봅니다. 이 함수가 검증을 실행하는 것은 아닙니다. 뒤의 조건식이 문자열 비교를 반복하지 않고 정책을 읽도록 모양을 맞추는 단계입니다.

`isOnSubmit`이 있는데 다음 함수에서 직접 사용하지 않는다는 점도 흥미롭습니다. change와 blur 처리에서 특별히 허용하는 모드가 아니면 마지막에 검증을 건너뛰므로, 제출 모드는 그 기본 분기에 해당합니다. 제출 자체는 `handleSubmit`의 별도 경로가 검증합니다. 이벤트 처리 함수 하나가 모든 사건을 담당하는 것은 아닙니다.

원본 테스트는 각 문자열이 어떤 플래그가 되는지 확인합니다. 작은 함수지만 기본값이 빠지거나 이름이 잘못 연결되면 모든 이벤트 정책이 바뀔 수 있습니다. 반면 이 함수 테스트만으로 제출 후 재검증까지 증명되지는 않습니다. 상태와 이벤트를 함께 넣는 다음 함수, 그리고 공개 코어의 통합 동작까지 보아야 합니다.

## skipValidation의 반환값은 반대 방향입니다

```ts
// =======================
// 예제 7.3: 검증을 건너뛸지 정하는 전체 조건 (src/logic/skipValidation.ts 3~20행)
// =======================
export default (
  isBlurEvent: boolean,
  isTouched: boolean,
  isSubmitted: boolean,
  reValidateMode: Pick<ValidationModeFlags, 'isOnBlur' | 'isOnChange'>,
  mode: Partial<ValidationModeFlags>,
) => {
  if (mode.isOnAll) {
    return false;
  } else if (!isSubmitted && mode.isOnTouch) {
    return !(isTouched || isBlurEvent);
  } else if (isSubmitted ? reValidateMode.isOnBlur : mode.isOnBlur) {
    return !isBlurEvent;
  } else if (isSubmitted ? reValidateMode.isOnChange : mode.isOnChange) {
    return isBlurEvent;
  }
  return true;
};
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/skipValidation.ts#L3-L20)

이 함수는 검증할 때 true가 아니라 건너뛸 때 true를 반환합니다. 조건을 읽으며 부호를 거꾸로 해석하기 쉽습니다. `all`이면 false, 즉 건너뛰지 않습니다. 제출 전의 `onTouched`에서는 이미 touched이거나 지금 blur일 때 검증할 수 있습니다. 그 밖에는 제출 여부에 따라 원래 모드와 재검증 모드 중 하나를 선택합니다.

`onBlur`에서는 blur가 아닌 사건을 건너뛰고, `onChange`에서는 blur를 건너뜁니다. 어느 허용 조건에도 들어가지 않으면 true입니다. 이 기본값은 보수적으로 모든 사건을 검사하는 쪽이 아니라, 명시적으로 해당하는 사건만 검사하는 쪽입니다. 필요하지 않은 검증을 피하는 정책이 함수의 마지막 한 줄에 있습니다.

분기 순서도 의미가 있습니다. `mode.isOnAll`은 제출 여부보다 먼저 검사됩니다. 따라서 모드가 all인 경우의 처리까지 단순히 “제출 후에는 무조건 reValidateMode만 봅니다”라고 설명하면 조건 순서를 놓칩니다. 일반적인 문서 요약보다 실제 조건식이 더 정확한 경계를 알려 줍니다.

`onTouched`도 특수합니다. 첫 blur에서는 아직 touched 표시가 없어도 현재 사건이 blur이므로 검증합니다. 이후에는 touched가 남아 있어 change에서도 검증할 수 있습니다. 이 정책은 “blur에서만 검사합니다”와 다릅니다. 한 번 상호작용을 마친 뒤에는 수정 과정에서 빠르게 피드백을 주는 상태 전이입니다.

## onTouched를 세 사건으로 따라가 봅니다

아직 만지지 않은 필드에서 change가 발생하면 `isTouched`도 false이고 `isBlurEvent`도 false입니다. 따라서 `!(false || false)`가 true가 되어 검증을 건너뜁니다. 그러나 현재값 저장까지 건너뛰는 것은 아닙니다. 사용자가 입력한 값은 계속 코어에 모입니다.

그다음 첫 blur가 발생하면 `isBlurEvent`가 true이므로 건너뛰지 않습니다. 코어는 이 사건에서 touched도 갱신합니다. 중요한 점은 skip 판단이 touched 갱신보다 앞에 있어도 현재 blur 자체로 허용된다는 것입니다. 이전 상태만 의존했다면 첫 blur를 놓치고 두 번째부터 검사하는 문제가 생겼을 것입니다.

이후 다시 change하면 이전 blur에서 남은 touched 표시가 true이므로 검증합니다. 같은 change 사건이 처음에는 생략되고 나중에는 실행되는 이유는 입력값의 내용 때문이 아니라 상호작용 상태 때문입니다. 검증 시점은 값만의 함수가 아니라 상태와 사건의 함수입니다.

실습에서는 실제 코어의 등록 핸들러에 change, blur, change를 순서대로 전달하고 사용자 검증 함수의 호출을 확인합니다. 고정 시간을 기다릴 필요가 없습니다. 등록 핸들러가 반환하는 프로미스를 직접 기다리면 해당 사건의 처리가 끝난 시점을 알 수 있습니다. 테스트의 시간 흐름이 코드의 사건 흐름과 일치합니다.

## 모드보다 먼저 검증할 이유가 있는지 봅니다

```ts
// =======================
// 예제 7.4: 검증 효과와 시점 정책을 결합 (src/logic/createFormControl.ts 1295~1317행)
// =======================
      const fieldValue = target.type
        ? getFieldValue(field._f)
        : getEventValue(event);
      const isBlurEvent =
        event.type === EVENTS.BLUR || event.type === EVENTS.FOCUS_OUT;
      const hasNoValidationEffect =
        !hasValidation(field._f) &&
        !_options.validate &&
        !_options.resolver &&
        !get(_formState.errors, name) &&
        !field._f.deps;
      const shouldSkipValidation =
        hasNoValidationEffect ||
        skipValidation(
          isBlurEvent,
          get(_formState.touchedFields, name),
          _formState.isSubmitted,
          _validationModeAfterSubmit,
          _validationModeBeforeSubmit,
        );
      const watched = isWatched(name, _names, isBlurEvent);

      set(_formValues, name, cloneObject(fieldValue));
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1295-L1317)

`hasNoValidationEffect`는 필드 규칙, 폼 수준 검증, resolver, 기존 오류, 의존성이 모두 없는지를 확인합니다. 아무 검증 규칙도 없고 관련 효과도 없다면 시점 정책을 자세히 따지기 전에 생략할 수 있습니다. 모든 입력 이벤트에서 비용이 같은 검증 작업을 시작할 필요가 없기 때문입니다.

기존 오류를 검사하는 조건이 들어 있다는 점이 중요합니다. 새 규칙이 없어도 이전 오류를 정리하거나 상태를 다시 맞춰야 할 수 있습니다. 의존성도 현재 필드 자신만의 규칙과 다릅니다. 이 필드의 변화가 다른 필드 검증을 요구할 수 있습니다. 그래서 “required가 없으면 검증을 하지 않습니다” 같은 간단한 설명은 실제 조건보다 좁습니다.

resolver가 있으면 필드의 register 옵션만 보고 검증이 없다고 할 수 없습니다. 스키마가 전체 데이터의 규칙을 갖고 있기 때문입니다. 폼 수준 `validate`도 같은 이유로 검사합니다. 입력별 규칙이 비어 있다는 사실과 폼에 검증 책임이 없다는 사실은 다릅니다.

마지막 줄에서 값은 이미 저장됩니다. skip 여부를 계산한 뒤 곧바로 현재값을 갱신하고, 나중에 실제 검증 경로를 선택합니다. 제출 모드에서도 입력 중 최신값을 읽을 수 있는 이유입니다. 검증 시점 옵션이 데이터 수집 시점까지 미루는 것이 아닙니다.

## 검증을 건너뛰어도 상태 알림은 남습니다

코어는 값을 저장한 뒤 등록 옵션의 사용자 콜백을 호출하고 `updateTouchAndDirty`를 실행합니다. change에서는 값 구독자에게 알림도 보낼 수 있습니다. 그런 다음 skip 분기에서 돌아갑니다. 따라서 검증을 안 했다는 이유로 아무 일도 하지 않았다고 볼 수 없습니다.

이 구분은 폼 성능을 설명할 때 중요합니다. onSubmit 모드는 매 입력의 검증 비용을 줄일 수 있지만, 값 수집과 필요한 구독 알림을 없애지는 않습니다. 루트에서 모든 값을 watch하면 제출 모드여도 입력마다 루트 렌더가 생길 수 있습니다. 검증 정책과 렌더 구독 범위는 별도 조절 지점입니다.

더 미묘하게는 `isValid`를 구독하는 경우 skip 분기 안에서도 `_setValid`가 호출될 수 있습니다. 화면이 전체 유효성을 요구하면 그 값을 유지하기 위한 계산이 필요하기 때문입니다. “skipValidation이 true였으니 어떤 검증 함수도 절대로 실행되지 않습니다”라는 주장은 너무 강합니다. 여기서 생략하는 것은 주된 필드 이벤트 검증 경로이고, 파생 상태 계산은 별도 조건을 가집니다.

실습의 호출 횟수 테스트는 이 점을 반영해 관심 상태를 명시합니다. 검증 모드의 순수한 차이를 확인할 때는 불필요하게 `isValid`를 구독하지 않습니다. 반대로 전체 유효성 구독의 비용을 확인하려면 그것을 별도 사례로 둡니다. 테스트 환경에서 읽은 상태 키도 실행 경로를 바꿀 수 있습니다.

## 제출은 이벤트 검증과 다른 진입점입니다

`handleSubmit`은 브라우저 제출의 기본 동작을 막고, 현재값을 준비한 뒤 resolver 또는 내장 검증을 실행합니다. onSubmit 모드가 change와 blur에서 검사하지 않는 것은 이 별도 경로가 있기 때문입니다. 검증을 아예 하지 않는 모드가 아니라 제출 사건에 책임을 모으는 모드입니다.

검증이 성공하면 성공 콜백을 기다리고, 실패하면 실패 콜백과 포커스 처리를 수행합니다. 끝에는 `isSubmitted`와 제출 횟수, 제출 중 상태를 알립니다. 이후 change가 어떤 정책을 사용할지 결정하는 상태가 여기서 바뀝니다. 검증 시점의 전이는 제출 코드의 마지막 상태 갱신과 연결되어 있습니다.

성공 콜백이 비동기라면 제출 중 상태가 그 작업을 포함합니다. 유효한 값이라는 사실과 저장 작업이 성공했다는 사실은 다르기 때문입니다. 콜백이 오류를 던지면 제출 성공 여부도 그 결과를 반영하고 오류를 다시 던지는 경로가 있습니다. 필드 검증 오류와 제출 작업의 예외를 같은 오류 트리로 자동 변환하는 구조는 아닙니다.

이 장의 재검증 테스트는 빈 required 필드를 제출해 실패를 만든 뒤 올바른 값을 change로 전달합니다. 기본 옵션에서는 제출 전 change만으로 검증하지 않았지만 제출 후 change에서는 오류가 지워져야 합니다. 같은 핸들러를 새로 만들지 않고도 정책이 바뀌는지 확인하면, 모드 선택이 실제 상태를 읽고 있다는 것을 증명할 수 있습니다.

## trigger는 시점 정책을 기다리지 않습니다

수동 `trigger`는 change나 blur를 흉내 내는 API가 아닙니다. 호출자가 지금 검증하라고 명시하는 별도의 진입점입니다. 이름 하나, 이름 목록, 전체 폼에 대해 실행할 수 있고 프로미스로 성공 여부를 반환합니다. 따라서 테스트나 다음 단계 버튼에서 반환값을 직접 기다릴 수 있습니다.

이름 하나를 넘겼을 때와 전체 폼을 검증했을 때 알림 범위도 달라질 수 있습니다. 코어는 필요한 이름을 payload에 남길 수 있지만 전체 유효성 변화처럼 더 넓은 상태를 알려야 하면 이름 범위가 넓어질 수 있습니다. 이름 기반 구독을 읽는 12장에서 이 조건을 다시 만나게 됩니다.

`trigger`의 `shouldFocus`는 제출 실패의 `shouldFocusError`와 다른 옵션 위치입니다. 하나는 수동 검증 호출의 선택이고 다른 하나는 폼 제출 실패의 기본 정책입니다. 비슷한 이름 때문에 어느 옵션이 어느 사건에 적용되는지 섞기 쉽습니다. 실제 호출 경로를 따라가면 두 경계가 분명합니다.

프로그램 값 변경의 `shouldValidate`도 이 수동 검증 경로와 연결됩니다. 값을 넣는 순간 검증할지를 호출자가 선택하는 것입니다. 사용자 입력의 mode를 모든 프로그램 변경에 그대로 적용하지 않습니다. 값 변경의 원인이 다르면 검증 정책을 고를 책임도 다른 위치에 있습니다.

## 첫 오류를 찾는 일과 포커스를 주는 일을 나눕니다

```ts
// =======================
// 예제 7.5: 오류가 있는 참조에 포커스를 주는 동작 (src/logic/createFormControl.ts 1456~1462행)
// =======================
  const _focusInput = (ref: Ref, key: string) => {
    if (get(_formState.errors, key) && ref.focus) {
      ref.focus();
      return 1;
    }
    return;
  };
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1456-L1462)

`_focusInput`은 해당 이름의 오류가 있고 참조에 `focus`가 있으면 호출한 뒤 1을 반환합니다. 숫자 1은 오류의 개수가 아니라 순회를 멈추라는 신호입니다. 오류를 어디서 찾을지는 이름과 오류 트리가 정하고, 실제 포커스를 줄 수 있는지는 등록 참조가 정합니다.

오류 객체가 있다고 반드시 포커스를 줄 수 있는 것은 아닙니다. 서버에서 받은 폼 전체 오류나 아직 DOM이 없는 가상 필드도 있을 수 있습니다. ref 연결을 빠뜨린 커스텀 입력도 마찬가지입니다. 그래서 포커스 실패를 검증 규칙만 바꾸어 해결하려 하면 원인을 놓칠 수 있습니다. 등록과 ref 계약부터 확인해야 합니다.

```ts
// =======================
// 예제 7.6: 제출 실패 시 포커스의 조건 (src/logic/createFormControl.ts 1934~1937행)
// =======================
  const _focusError = () =>
    _options.shouldFocusError &&
    !_options.shouldUseNativeValidation &&
    iterateFieldsByAction(_fields, _focusInput, _names.mount);
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1934-L1937)

`shouldFocusError`가 켜져 있어야 하고, 네이티브 검증을 사용하는 경우에는 이 경로를 사용하지 않습니다. 브라우저의 유효성 표시와 라이브러리의 포커스 이동을 무조건 중복시키지 않으려는 분리입니다. 둘 다 오류를 사용자에게 연결하는 방법이지만 같은 책임을 동시에 수행하도록 만들지는 않습니다.

순회 대상은 `_names.mount`입니다. 화면의 모든 DOM을 검색해서 위쪽에 보이는 요소를 찾는 방식이 아닙니다. 등록된 이름의 순서와 참조를 따라갑니다. 따라서 CSS로 보이는 순서를 바꾸었다고 포커스 정책이 자동으로 그 시각적 순서를 재계산하는 것은 아닙니다. 어떤 입력이 먼저 등록되었는지도 동작에 영향을 줄 수 있습니다.

## 재귀 순회는 성공 신호를 끝까지 올려야 합니다

```ts
// =======================
// 예제 7.7: 필드와 그룹 참조를 순회하며 첫 성공에서 중단 (src/logic/iterateFieldsByAction.ts 5~38행)
// =======================
const iterateFieldsByAction = (
  fields: FieldRefs,
  action: (ref: Ref, name: string) => 1 | undefined | void,
  fieldsNames?: Set<InternalFieldName> | InternalFieldName[] | 0,
) => {
  for (const key of fieldsNames || Object.keys(fields)) {
    if (key === '_f') {
      continue;
    }

    const field = fieldsNames ? get(fields, key) : fields[key];

    if (field) {
      const { _f } = field;

      if (_f) {
        if (_f.refs && _f.refs[0] && action(_f.refs[0], _f.name)) {
          return true;
        } else if (_f.ref && action(_f.ref, _f.name)) {
          return true;
        } else {
          if (iterateFieldsByAction(field, action)) {
            return true;
          }
        }
      } else if (isObject(field) || Array.isArray(field)) {
        if (iterateFieldsByAction(field as FieldRefs, action)) {
          return true;
        }
      }
    }
  }
  return;
};
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/iterateFieldsByAction.ts#L5-L38)

이 함수는 이름 목록이 있으면 그 목록의 경로를 `get`으로 찾고, 없으면 현재 객체의 키를 순회합니다. `_f` 자체는 메타데이터이므로 건너뜁니다. 실제 필드를 만나면 그룹의 첫 참조를 먼저 시도하고, 다음으로 대표 ref를 시도합니다. 하위 객체나 배열에도 재귀적으로 내려갑니다.

가장 중요한 부분은 안쪽 재귀 호출이 true를 반환했을 때 바깥에서도 바로 true를 반환한다는 점입니다. 깊은 곳에서 포커스를 한 번 주었는데 바깥 순회를 계속하면 다음 오류로 포커스가 다시 이동할 수 있습니다. 첫 성공에서 멈추려면 중단 신호가 모든 재귀 층을 통과해야 합니다.

원본 테스트에는 서로 다른 최상위 그룹 아래에 오류 필드가 있는 사례가 있습니다. 첫 그룹의 깊은 필드에 포커스를 준 뒤 두 번째 그룹을 방문하지 않는지 확인합니다. 단일 평면 객체 테스트로는 재귀 중단 신호가 빠진 버그를 놓칠 수 있습니다. 자료구조가 중첩되어 있다면 중단 조건도 같은 깊이에서 검증해야 합니다.

함수 이름이 포커스 전용이 아닌 것도 의미가 있습니다. 행동을 콜백으로 받으므로 폼 비활성화처럼 모든 참조에 작업하는 경로에도 사용할 수 있습니다. 콜백이 중단 신호를 반환하지 않으면 계속 순회합니다. 순회 방법과 어떤 작업을 할지를 나누어 중복된 트리 탐색을 줄인 것입니다.

그렇다고 추상화가 모든 순회 정책을 숨기지는 않습니다. 그룹 참조의 우선순위, 이름 목록 사용 여부, `_f`를 건너뛰는 규칙이 코드에 그대로 남습니다. 재사용 함수가 작아도 그 계약은 구체적입니다. 일반 객체 순회기처럼 아무 구조에나 적용할 수 있는 함수는 아닙니다.

## 지연 오류는 검증 자체를 미루는 것과 다릅니다

코어에는 `delayError`도 있습니다. 이 옵션을 읽을 때 검증 함수를 일정 시간 뒤에 시작한다고 생각하기 쉽지만, 주된 경로는 계산된 오류를 나중에 표시하도록 예약합니다. 검증의 시점과 오류가 화면에 나타나는 시점이 다시 분리됩니다. 값이 올바르게 바뀌면 예약된 오류를 취소해야 합니다.

타이머는 필드 이름별로 관리됩니다. 다른 필드의 입력이 서로의 오류 표시 예약을 덮지 않도록 하기 위해서입니다. blur에서는 이미 예약된 오류 표시를 즉시 실행하도록 연결하는 분기도 있습니다. 사용자가 입력을 마쳤다고 볼 수 있는 사건에서는 지연 정책을 다르게 적용합니다.

reset이나 clearErrors가 지연 콜백을 취소하는 이유도 여기서 분명해집니다. 오류 트리에서 값을 지운 뒤 오래된 타이머가 실행되면 사용자가 지운 오류가 되살아납니다. 비동기 작업은 결과를 계산한 시점뿐 아니라 적용할 권한이 남아 있는지도 관리해야 합니다. 앞 장에서 reset이 타이머를 정리하는 것은 부수적인 청소가 아니라 동작의 일관성입니다.

시간 자체를 확인하는 테스트에서는 가짜 타이머를 사용할 수 있습니다. 반면 검증 모드 테스트에 임의의 대기를 넣어서는 안 됩니다. 실제로 무엇을 기다리는지, 검증 완료인지 지연 표시인지 구분해야 합니다. 이 책의 실습은 반환 프로미스를 기다리고, 타이머 동작을 검사할 때만 시계를 직접 제어합니다.

## 오래된 검증 결과는 현재 입력의 오류가 아닐 수 있습니다

비동기 검증은 시작 순서와 완료 순서가 다를 수 있습니다. 먼저 입력한 짧은 이름의 검사가 오래 걸리고, 뒤에 입력한 올바른 이름의 검사가 먼저 끝날 수 있습니다. 나중에 도착했다는 이유만으로 앞선 실패를 현재 필드에 반영하면 화면은 잘못된 오류를 보여 줍니다.

코어의 change 경로는 검증 후 시작 시점의 필드값과 현재값을 깊게 비교하는 확인을 거칩니다. reset 번호도 함께 확인합니다. 값이 이미 달라졌거나 폼의 기준이 바뀌었다면 해당 결과를 그대로 적용하지 않습니다. 검증 함수가 무엇을 반환했는지와 그 결과가 지금도 유효한지는 별도 판단입니다.

이 보호가 모든 비동기 작업을 자동으로 취소한다는 뜻은 아닙니다. 검증 함수 내부의 네트워크 요청 자체를 중단하는 코드와 결과 적용을 막는 코드는 다릅니다. 원본에서 읽을 수 있는 것은 적용 시점의 검사입니다. 요청 비용까지 줄이려면 외부 검증 코드의 취소 정책도 따로 고려해야 합니다.

## 실습은 사건과 관찰을 먼저 정합니다

검증 시점 실습은 모드별 호출 여부를 공개 등록 핸들러로 검사합니다. onBlur에서는 change 때 값이 저장되지만 검증은 호출되지 않고, blur 뒤에 호출되어야 합니다. onTouched에서는 첫 blur 전후의 change가 달라져야 합니다. 기본 모드에서는 제출 전후의 change가 달라져야 합니다. 이 세 사례가 정책의 서로 다른 축을 보여 줍니다.

포커스 실습은 실제 DOM 입력을 등록하고 수동 `trigger`에 `shouldFocus: true`를 전달합니다. 반환 프로미스를 기다린 뒤 `document.activeElement`가 첫 실패 입력인지 봅니다. 오류 객체만 검사하면 포커스 연결의 누락을 잡을 수 없고, focus 함수를 모두 mock하면 실제 참조가 잘못 연결된 문제를 놓칠 수 있습니다.

이 결과를 브라우저의 모든 보조기술 동작으로 일반화하지는 않습니다. 테스트는 실제 라이브러리와 DOM 참조의 연결, 첫 오류 선택을 확인합니다. 화면 배치와 스크롤, 스크린 리더의 안내까지 검증하려면 별도의 실제 화면 검사가 필요합니다. 어떤 경계를 실행했는지 분명히 해야 테스트가 보장하는 의미도 정확해집니다.

onTouched는 세 사건을 차례로 실행하면 이해하기 쉽습니다. 등록 핸들러의 프로미스를 기다리므로 임의의 대기는 필요하지 않습니다.

```tsx
// =======================
// 예제 7.8: 첫 blur 전후의 검증
// labs/02-react-hook-form/07-timing/reading-timing.test.tsx
// =======================
it('onTouched는 첫 blur 이후의 change도 검증합니다', async () => {
  const validate = vi.fn(() => true)
  const form = createFormControl({ defaultValues: { name: '' }, mode: 'onTouched' })
  const field = form.register('name', { validate })

  await field.onChange({ target: { name: 'name', value: 'A' }, type: 'change' })
  expect(validate).not.toHaveBeenCalled()
  await field.onBlur({ target: { name: 'name', value: 'A' }, type: 'blur' })
  await field.onChange({ target: { name: 'name', value: 'Ada' }, type: 'change' })

  expect(validate).toHaveBeenCalledTimes(2)
  expect(form.getFieldState('name').isTouched).toBe(true)
})
```

## 정리하면

- mode와 reValidateMode는 제출 전후의 검증 정책을 나눕니다.
- onTouched는 첫 blur를 경계로 이후 change의 동작이 달라집니다.
- 검증을 생략해도 값 수집과 dirty·touched·구독 알림은 수행될 수 있습니다.
- 수동 trigger와 프로그램 값 변경은 이벤트 모드와 다른 명시적 진입점입니다.
- 첫 오류 포커스는 등록 참조를 순회하며, 재귀 중단 신호가 모든 층에 전달되어야 합니다.

제가 이 흐름에서 배운 점은 검사와 피드백의 시간을 분리하는 방법입니다. 같은 규칙을 다시 작성하지 않고도 상태와 사건의 조합으로 다른 사용감을 만들 수 있습니다. 다음 장에서는 검증 규칙 자체를 외부 라이브러리에 맡겨 보겠습니다. 폼 코어가 Zod의 세부 오류 형태를 알지 않으면서도 결과를 사용할 수 있게 하는 resolver 계약을 읽겠습니다.
