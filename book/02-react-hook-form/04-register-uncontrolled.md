# 4장. register가 돌려주는 것은 이벤트만이 아닙니다

체크박스 두 개를 같은 이름으로 등록하면 값은 무엇일까요? 마지막으로 누른 체크박스의 문자열일까요, 체크 여부 하나일까요? 저는 `register`를 처음에는 `onChange`를 만들어 주는 함수로 이해했습니다. 그런데 그룹 입력을 따라가 보니 그 설명만으로는 부족했습니다. 같은 이름에 여러 DOM 참조가 매달리고, 그 참조들을 함께 읽어야 하나의 필드 값이 나왔습니다.

이번 장에서는 `createFormControl` 안의 등록 함수부터 실제 값을 읽는 유틸리티까지 이어서 보겠습니다. 이름을 저장하는 순간, DOM이 연결되는 순간, 이벤트가 발생하는 순간을 나누어 읽으면 기본값과 사용자 입력이 만나는 지점도 드러납니다. 비제어 입력을 지원한다는 것은 값을 방치하는 것이 아니라, DOM과 데이터 사이의 연결을 정확하게 유지하는 일입니다.

## 이름을 먼저 등록하고 DOM은 나중에 받습니다

```ts
// =======================
// 예제 4.1: 필드 메타데이터를 등록하는 시작 부분 (src/logic/createFormControl.ts 1820~1836행)
// =======================
  const register: UseFormRegister<TFieldValues> = (name, options = {}) => {
    let field = get(_fields, name);
    const disabledIsDefined =
      isBoolean(options.disabled) || isBoolean(_options.disabled);
    const shouldRevalidateRemount =
      !_names.registerName.has(name) && field && field._f && !field._f.mount;

    set(_fields, name, {
      ...(field || {}),
      _f: {
        ...(field && field._f ? field._f : { ref: { name } }),
        name,
        mount: true,
        ...options,
      },
    });
    _names.mount.add(name);
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1820-L1836)

`register`는 먼저 같은 이름의 기존 필드를 읽습니다. 그다음 `_fields`의 해당 위치에 `_f`를 만듭니다. `_f`에는 이름, 마운트 여부, 옵션이 들어갑니다. 실제 DOM이 아직 없다면 `{ name }` 모양의 참조를 넣습니다. JSX를 계산하는 시점과 리액트가 DOM을 연결하는 시점이 다르기 때문에 등록을 한 단계로 끝낼 수 없습니다.

**등록(registration)**은 값의 생성과도 다릅니다. 기본값으로 이미 이름이 들어 있어도 규칙과 DOM 참조는 별도로 등록해야 합니다. 반대로 DOM 없이 이름과 규칙만 등록해 수동 검증을 할 수도 있습니다. 값 저장소와 등록 정보가 분리되어 있으므로 가능한 조합입니다.

기존 `field`를 펼친 다음 `_f`를 갱신하는 부분도 중요합니다. 등록 객체는 중첩 경로의 트리이므로 같은 위치 아래에 다른 필드가 있을 수 있습니다. 단순히 새 메타데이터만 대입하면 주변 구조를 잃을 수 있습니다. 원본은 기존 정보를 바탕으로 이번 등록의 이름과 옵션을 반영합니다.

마지막으로 이름을 `_names.mount`에 추가합니다. 중첩 트리와 이름 집합을 함께 유지하는 이유는 앞 장에서 봤습니다. 이 집합은 제출 대상이나 포커스 순회처럼 이름들을 직접 다뤄야 하는 작업에 쓰입니다. DOM을 아직 받지 않았더라도 논리적으로 등록했다는 사실은 여기서 먼저 기록됩니다.

## 다시 등록할 때 규칙을 지우는 이유

```ts
// =======================
// 예제 4.2: 빠진 검증 규칙을 제거하고 값을 준비 (src/logic/createFormControl.ts 1838~1857행)
// =======================
    if (field && field._f) {
      const nextField = get(_fields, name) as Field;

      for (const rule of REGISTER_VALIDATION_RULES) {
        if (!(rule in options)) {
          delete nextField._f[rule];
        }
      }
    }

    if (field && !shouldRevalidateRemount) {
      _setDisabledField({
        disabled: isBoolean(options.disabled)
          ? options.disabled
          : _options.disabled,
        name,
      });
    } else {
      updateValidAndValue(name, true, options.value);
    }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1838-L1857)

컴포넌트가 다시 실행되면 `register('name', options)`도 다시 호출됩니다. 이때 옵션을 병합하기만 하면 문제가 생깁니다. 이전에는 `required`였지만 이번에는 그 규칙을 전달하지 않았다면, 기존 메타데이터 안의 규칙이 남아 있을 수 있기 때문입니다. 원본은 검증 규칙 목록을 순회하며 이번 옵션에 없는 규칙을 삭제합니다.

이것은 오래 살아 있는 객체의 전형적인 함정입니다. 값을 재사용하면 생성 비용과 정체성을 지킬 수 있지만, 새 입력에서 사라진 정보를 정리해야 합니다. 새 옵션을 덮어쓰는 일과 오래된 옵션을 제거하는 일은 대칭적이지 않습니다. `useForm`이 사라진 전역 옵션을 따로 다뤘던 것과 같은 문제가 필드 수준에서도 나타납니다.

이미 등록되어 있고 특별한 재마운트 상황이 아니라면 비활성화 상태를 갱신합니다. 새 등록이나 재연결에서는 `updateValidAndValue`로 값을 준비합니다. 여기서 `true`로 넘기는 플래그는 아직 실제 DOM 값을 읽는 단계가 아니라는 것을 나타냅니다. ref 콜백에서는 같은 함수에 다른 인자를 넘겨 실제 입력과 맞춥니다.

이 차이를 모르고 `register` 안에서 기본값을 무조건 다시 쓴다고 생각하면, 왜 사용자가 입력한 값이 재렌더마다 사라지지 않는지 설명하기 어렵습니다. 등록은 반복되어도 이미 존재하는 값과 참조를 고려합니다. 초기화와 재등록을 구분하는 분기들이 그 연속성을 지킵니다.

## 반환된 네 가지 연결이 각기 다른 일을 합니다

반환 객체에는 `name`, `onChange`, `onBlur`, `ref`가 있습니다. 이름은 이벤트와 저장소의 주소를 맞춥니다. 변경과 blur는 같은 내부 `onChange` 함수에 연결되지만 이벤트 종류로 분기합니다. ref는 실제 입력을 읽고 쓰며 포커스를 옮길 때 사용합니다. 네 속성 중 하나만 연결하고도 값이 잠깐 보인다고 완성된 등록은 아닙니다.

예를 들어 이벤트는 잘 전달하지만 ref를 버리면 텍스트 입력의 현재값이 일부 경로에서 수집될 수 있어도, DOM 기반 값 읽기나 초기값 반영, 포커스에서 문제가 생길 수 있습니다. 반대로 ref만 연결하고 이벤트를 다른 콜백으로 덮어쓰면 사용자의 변경을 코어가 제때 알지 못합니다. 커스텀 입력을 만들 때 이 계약을 한꺼번에 보아야 합니다.

`onBlur: onChange`는 blur를 change로 바꾸겠다는 뜻이 아닙니다. 이벤트 객체의 `type`은 그대로 전달됩니다. 내부 핸들러가 blur인지 판단해 touched를 표시하고 검증 시점을 고릅니다. 함수 이름보다 입력 이벤트의 종류가 실제 동작을 결정합니다.

옵션에 따라 `disabled`가 포함되고, `progressive`일 때는 HTML 속성으로 표현할 규칙도 반환됩니다. 따라서 등록 옵션이 언제나 브라우저의 내장 속성으로 그대로 펼쳐진다고 보면 안 됩니다. 폼 코어의 검증 규칙과 DOM 속성으로 전달하는 규칙은 연결되어 있지만 별도 경로입니다.

## ref 콜백은 중복 연결과 그룹 입력을 구분합니다

```ts
// =======================
// 예제 4.3: 실제 입력을 찾아 중복 ref를 거르는 부분 (src/logic/createFormControl.ts 1873~1897행)
// =======================
      name,
      onChange,
      onBlur: onChange,
      ref: (ref: HTMLInputElement | null): void => {
        if (ref) {
          _names.registerName.add(name);
          register(name, options);
          _names.registerName.delete(name);
          field = get(_fields, name);

          const fieldRef = isUndefined(ref.value)
            ? ref.querySelectorAll
              ? (ref.querySelectorAll('input,select,textarea')[0] as Ref) || ref
              : ref
            : ref;
          const radioOrCheckbox = isRadioOrCheckbox(fieldRef);
          const refs = field._f.refs || [];

          if (
            radioOrCheckbox
              ? refs.find((option: Ref) => option === fieldRef)
              : fieldRef === field._f.ref
          ) {
            return;
          }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1873-L1897)

ref를 받으면 이름을 임시 집합에 넣고 다시 `register`합니다. 등록 함수와 ref 콜백이 서로 완전히 독립된 저장 경로를 갖지 않고, 메타데이터 갱신을 같은 함수로 모으는 구조입니다. 임시 이름 표시는 ref 연결 과정의 재등록을 다른 재마운트 판단과 구분하는 데 쓰입니다.

전달받은 요소에 `value`가 없으면 내부의 `input`, `select`, `textarea`를 찾아보는 분기도 있습니다. 하지만 이것을 어떤 래퍼 컴포넌트든 자동으로 이해한다는 보장으로 읽으면 안 됩니다. 검색 결과의 첫 입력을 사용하므로, 여러 입력을 가진 복잡한 위젯의 의미까지 추론하지는 않습니다. 직접 ref를 적절한 입력에 연결하는 편이 계약을 명확하게 만듭니다.

일반 입력은 이미 같은 ref가 저장되어 있는지 비교하고, 라디오나 체크박스는 ref 배열 안에서 같은 요소를 찾습니다. 리액트의 연결 과정에서 같은 요소를 다시 받더라도 목록에 중복해서 넣지 않기 위해서입니다. 그룹 입력을 중복 등록하면 체크된 값이 배열에 두 번 들어가거나 같은 요소를 여러 번 처리할 수 있습니다.

```ts
// =======================
// 예제 4.4: 그룹 참조와 일반 참조를 저장 (src/logic/createFormControl.ts 1899~1918행)
// =======================
          const newField = {
            ...field._f,
          };
          if (radioOrCheckbox) {
            newField.refs = [
              ...refs.filter(live),
              fieldRef,
              ...(Array.isArray(get(_defaultValues, name)) ? [{}] : []),
            ];
            newField.ref = { type: fieldRef.type, name };
          } else {
            newField.ref = fieldRef;
            delete newField.refs;
          }

          set(_fields, name, {
            _f: newField,
          });

          updateValidAndValue(name, false, undefined, fieldRef);
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1899-L1918)

그룹 입력은 살아 있는 기존 참조를 남기고 새 참조를 더합니다. 대표 `ref`에는 실제 DOM 대신 입력 종류와 이름을 담고, 실제 요소들은 `refs`에 둡니다. 이렇게 해야 값 읽기 함수가 필드의 종류를 판단하면서도 그룹 전체를 순회할 수 있습니다. 하나의 필드가 반드시 하나의 DOM이라는 가정을 버린 것입니다.

기본값이 배열이면 빈 객체 하나를 더 넣는 부분이 의외입니다. 뒤에서 볼 체크박스 값 읽기는 ref 목록의 길이가 하나보다 큰지로 단일 값과 배열 값을 구분합니다. 기본값이 배열인 필드는 화면에 체크박스가 하나뿐이어도 배열 형태를 유지해야 하는 경우가 있습니다. 이 보조 항목은 그 분기와 함께 읽어야 의미가 보입니다. 실제 DOM이 아닌 항목도 필터에서 안전하게 건너뛸 수 있도록 값 읽기 쪽이 작성되어 있습니다.

일반 입력에서는 실제 DOM을 `ref`에 넣고 이전 `refs`를 삭제합니다. 같은 이름의 입력 종류가 바뀌었을 때 오래된 그룹 정보가 남지 않도록 합니다. 메타데이터를 재사용하는 설계에서는 새 정보 추가뿐 아니라 더 이상 맞지 않는 연결을 지우는 일이 계속 등장합니다.

## getFieldValue는 입력 종류를 먼저 봅니다

```ts
// =======================
// 예제 4.5: DOM 종류별 값 수집 (src/logic/getFieldValue.ts 11~31행)
// =======================
export default function getFieldValue(_f: Field['_f']) {
  const ref = _f.ref;

  if (isFileInput(ref)) {
    return ref.files;
  }

  if (isRadioInput(ref)) {
    return getRadioValue(_f.refs).value;
  }

  if (isMultipleSelect(ref)) {
    return [...ref.selectedOptions].map(({ value }) => value);
  }

  if (isCheckBox(ref)) {
    return getCheckboxValue(_f.refs).value;
  }

  return getFieldValueAs(ref.value, _f);
}
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getFieldValue.ts#L11-L31)

파일 입력은 `files`를 반환합니다. 라디오는 ref 목록에서 선택된 항목을 찾습니다. 다중 선택은 `selectedOptions`를 문자열 배열로 바꿉니다. 체크박스 역시 별도 함수에서 그룹을 해석합니다. 마지막으로 일반 입력만 `ref.value`를 읽어 변환 함수에 넘깁니다.

이 순서는 “모든 입력의 값은 `event.target.value`입니다”라는 가정을 깨뜨립니다. 체크박스의 `value` 속성은 체크 여부와 다르고, 파일의 경로 문자열은 선택된 파일 목록과 다릅니다. 다중 선택은 하나의 문자열로 표현할 수 없습니다. UI 종류마다 값의 의미가 다르므로 먼저 종류를 분기해야 합니다.

또한 그룹 입력은 마지막 이벤트를 일으킨 요소만 읽어서는 부족합니다. 체크박스 여러 개 중 하나를 해제했을 때 나머지 체크된 요소를 알아야 최종 배열을 만들 수 있습니다. 등록 때 ref 목록을 보관한 비용은 여기서 필요해집니다. 이벤트는 값 전체라기보다 지금 그룹의 상태를 다시 읽어야 한다는 신호가 될 수 있습니다.

반면 값 변환은 일반 입력 경로의 마지막에 있습니다. 숫자 변환 옵션을 모든 입력 종류에 무조건 적용하는 형태가 아닙니다. 파일 목록이나 체크박스 배열에 단항 플러스를 적용하는 식의 일반화는 원본 코드와 다릅니다. 같은 옵션 이름을 보더라도 어느 경로에서 소비되는지 확인해야 합니다.

## 체크박스 하나와 여러 개는 값의 모양부터 다릅니다

```ts
// =======================
// 예제 4.6: 체크박스 그룹에서 선택값 모으기 (src/logic/getCheckboxValue.ts 15~26행)
// =======================
export default (options?: HTMLInputElement[]): CheckboxFieldResult => {
  if (!Array.isArray(options)) {
    return defaultResult;
  }

  if (options.length > 1) {
    const values = options
      .filter((option) => option && option.checked && !option.disabled)
      .map((option) => option.value);

    return { value: values, isValid: !!values.length };
  }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getCheckboxValue.ts#L15-L26)

목록이 여러 항목이면 체크되어 있고 비활성화되지 않은 요소만 남깁니다. 그 요소들의 `value`를 모아 배열을 만듭니다. 아무것도 선택하지 않았으면 빈 배열이고, `isValid`는 배열 길이에 따라 정해집니다. 여기서 `isValid`는 폼 전체의 유효성 상태가 아니라 이 선택 그룹에 선택된 유효 항목이 있는지를 뜻합니다.

이 작은 결과 객체는 값 수집과 required 판정에서 함께 쓰입니다. 값만 반환하면 필수 체크 여부를 다른 코드가 다시 계산해야 합니다. 값을 읽는 함수가 선택 상태에 관한 최소한의 판정도 돌려주므로, 검증 쪽이 DOM의 세부 구조를 반복해서 해석하지 않아도 됩니다.

```ts
// =======================
// 예제 4.7: 단일 체크박스의 boolean과 문자열 (src/logic/getCheckboxValue.ts 28~41행)
// =======================
  const option = options[0];

  if (!option || !option.checked || option.disabled) {
    return defaultResult;
  }

  if (!option.attributes || !('value' in option.attributes)) {
    return validResult;
  }

  return isUndefined(option.value) || option.value === ''
    ? validResult
    : { value: option.value, isValid: true };
};
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getCheckboxValue.ts#L28-L41)

하나뿐인 체크박스가 체크되지 않았거나 비활성화되어 있으면 기본 결과를 돌려줍니다. 체크된 경우에도 명시적인 `value` 속성이 없으면 값은 `true`입니다. 값 속성이 있고 실제 값이 비어 있지 않다면 문자열을 반환합니다. 따라서 체크박스의 결과가 항상 boolean이라고 단정할 수 없습니다.

왜 `attributes`까지 볼까요? 브라우저의 checkbox에는 명시적으로 쓰지 않아도 `value` 프로퍼티가 존재할 수 있습니다. 프로퍼티를 읽는 것만으로는 사용자가 값 속성을 설정했는지 구분하기 어렵습니다. 원본은 속성의 존재와 프로퍼티의 실제 값을 함께 보아 의미를 결정합니다. DOM의 속성과 프로퍼티가 항상 같은 질문에 답하지 않는 사례입니다.

실습에서는 실제 DOM 체크박스를 사용합니다. 속성이 없는 단일 체크박스를 누르면 boolean을 얻고, 같은 이름을 가진 두 체크박스에서는 문자열 배열을 얻는지 확인합니다. 단순 객체로 `checked`만 흉내 내면 속성의 존재에 따른 분기를 놓칠 수 있으므로, 이 주장은 입력 요소를 포함한 테스트가 더 적합합니다.

비활성화된 체크박스가 선택되어 있어도 그룹 값에서 제외하는 조건도 함께 읽습니다. 화면에서 체크 표시가 보인다는 사실과 제출 가능한 선택이라는 사실은 다를 수 있습니다. 원본 테스트는 선택 여부와 disabled를 조합합니다. 필드 전체를 비활성화하는 옵션과 그룹 안의 개별 요소를 비활성화하는 상황도 구분해서 생각해야 합니다.

## 라디오와 파일은 또 다른 빈 값을 갖습니다

```ts
// =======================
// 예제 4.8: 라디오의 선택값과 null 기본값 (src/logic/getRadioValue.ts 6~23행)
// =======================
const defaultReturn: RadioFieldResult = {
  isValid: false,
  value: null,
};

export default (options?: HTMLInputElement[]): RadioFieldResult =>
  Array.isArray(options)
    ? options.reduce(
        (previous, option): RadioFieldResult =>
          option && option.checked && !option.disabled
            ? {
                isValid: true,
                value: option.value,
              }
            : previous,
        defaultReturn,
      )
    : defaultReturn;
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getRadioValue.ts#L6-L23)

라디오는 기본 결과의 값이 `null`입니다. 선택된 비활성화되지 않은 요소를 만나면 그 값을 새 결과로 사용합니다. 배열에 여러 체크 표시가 있는 비정상 입력을 만들어 주면 순회 뒤쪽의 값이 남을 수 있지만, 일반 DOM 라디오 그룹의 배타적 선택 계약과 함께 사용할 때는 선택된 하나의 값을 얻습니다.

체크박스 그룹은 빈 배열, 단일 체크박스는 `false`, 라디오는 `null`이라는 차이가 있습니다. 폼의 “빈 값”을 문자열 하나로 통일하면 이런 의미를 잃습니다. 내장 검증이 입력 종류를 알고 required를 계산하는 이유도 여기에 있습니다. 단순히 값의 truthiness만으로 모든 입력을 판정할 수 없습니다.

파일 입력은 `FileList`를 읽는 경로를 가집니다. 문자열을 직접 써서 선택 파일을 바꾸는 일반 텍스트 입력과 같은 모델이 아닙니다. 코어의 값 설정 쪽도 파일 입력에서는 DOM의 `value`를 빈 문자열로 만드는 별도 분기를 둡니다. 읽기와 쓰기의 계약이 비대칭인 입력 종류가 있다는 뜻입니다.

이 차이를 커스텀 컴포넌트에 연결할 때는 위젯이 실제로 무엇을 값으로 내보내는지 먼저 알아야 합니다. 이벤트를 내보내는지, 파일 배열을 내보내는지, 선택 객체를 내보내는지에 따라 어댑터의 역할이 달라집니다. 13장에서 볼 `useController`는 이런 외부 계약을 코어의 이벤트 계약으로 바꾸는 위치입니다.

## 이벤트처럼 생기지 않은 입력도 받을 수 있습니다

```ts
// =======================
// 예제 4.9: 이벤트 또는 값을 해석하는 함수 (src/logic/getEventValue.ts 7~14행)
// =======================
export default (event: unknown) =>
  isObject(event) && (event as Event).target
    ? isCheckBoxInput((event as Event).target)
      ? (event as Event).target.checked
      : isFileInput((event as Event).target)
        ? (event as Event).target.files
        : (event as Event).target.value
    : event;
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getEventValue.ts#L7-L14)

`getEventValue`는 객체이고 `target`이 있으면 이벤트 형태로 읽습니다. 체크박스는 `checked`, 파일은 `files`, 나머지는 `value`를 봅니다. 그렇지 않으면 받은 값 자체를 반환합니다. 일반 DOM 읽기와 이 함수가 모두 존재하는 이유는 입력 통로가 하나가 아니기 때문입니다.

코어의 `onChange`는 `target.type`이 있으면 등록된 참조에서 `getFieldValue`를 호출하고, 그렇지 않으면 `getEventValue`를 사용합니다. DOM 이벤트에서는 현재 입력 종류와 그룹 참조를 함께 읽고, 제어 컴포넌트가 만든 이벤트 모양에서는 전달된 값을 읽는 경계입니다.

이 함수만 보고 `register`의 `onChange`에 임의의 값 하나를 바로 넘겨도 된다고 결론 내리면 안 됩니다. 코어 핸들러는 먼저 `event.target`과 이름을 사용합니다. 값을 직접 받는 편의는 `useController`가 적절한 이름을 붙인 이벤트를 만들어 연결하는 경로에서 완성됩니다. 작은 유틸리티의 입력 범위와 상위 공개 메서드의 입력 범위를 구분해야 합니다.

## 숫자 변환은 빈 문자열을 0으로 만들지 않습니다

```ts
// =======================
// 예제 4.10: 일반 입력값의 변환 우선순위 (src/logic/getFieldValueAs.ts 5~21행)
// =======================
export default <T extends NativeFieldValue>(
  value: T,
  { valueAsNumber, valueAsDate, setValueAs }: Field['_f'],
) =>
  isUndefined(value)
    ? value
    : valueAsNumber
      ? value === ''
        ? NaN
        : value
          ? +value
          : value
      : valueAsDate && isString(value)
        ? new Date(value)
        : setValueAs
          ? setValueAs(value)
          : value;
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getFieldValueAs.ts#L5-L21)

가장 먼저 `undefined`를 그대로 반환합니다. 그다음 `valueAsNumber`가 있으면 숫자 변환 경로를 탑니다. 특히 빈 문자열은 `NaN`입니다. 자바스크립트의 `+''`가 0이라는 사실을 그대로 사용하지 않습니다. 숫자를 입력하지 않은 상황을 실제 숫자 0과 구분하기 위한 선택입니다.

그다음에는 `valueAsDate`와 문자열 여부를 확인하고, 그 뒤에 사용자 `setValueAs`를 적용합니다. 세 변환을 순서대로 모두 실행하는 파이프라인이 아니라 하나를 고르는 조건식입니다. 숫자 변환을 선택한 값이 다시 사용자 변환을 거칠 것이라고 기대하면 결과가 달라집니다.

변환은 값을 유효하게 만드는 보증이 아닙니다. 숫자 변환의 결과가 `NaN`일 수 있고, 날짜 변환도 유효하지 않은 날짜를 만들 수 있습니다. 변환과 검증은 별도 책임입니다. 다음 장들에서 깊은 비교와 검증이 이런 값을 다룰 때 왜 일반 문자열과 다른 조건을 갖는지 다시 만나게 됩니다.

기본값을 전달하는 일도 같은 변환 경로라고 가정하면 안 됩니다. 등록 준비 단계는 `shouldSkipSetValueAs`라는 플래그를 통해 이미 주어진 값을 그대로 다루는 경우가 있습니다. 기본값의 타입은 호출자가 폼 모델에 맞춰 준비하는 편이 명확합니다. DOM의 문자열을 읽어 변환하는 책임을 초기 데이터 정규화까지 무조건 확장하지 않는 것입니다.

실습에서는 숫자 입력을 문자열로 변경한 뒤 공개 `getValues`에서 숫자가 나오는지 확인합니다. 이어 입력을 비웠을 때 `Number.isNaN`으로 결과를 검사합니다. 문자열 `'NaN'`이나 0과 혼동하지 않기 위해서입니다. 같은 테스트에서 화면의 입력값은 여전히 DOM의 문자열 계약을 따른다는 점도 확인할 수 있습니다.

## 초기값과 이미 입력된 값이 만나는 순간

ref가 연결되면 `updateValidAndValue`는 현재값, 기본값, DOM 값을 비교해 어느 쪽을 반영할지 고릅니다. 현재값에 이미 사용자의 편집이 있으면 기본값으로 무조건 덮지 않아야 하고, 아무 값도 없다면 DOM에서 읽어 올 수 있어야 합니다. 이름 등록 때와 ref 연결 때 같은 함수를 다른 인자로 부르는 이유가 여기에 있습니다.

기준 버전에는 폼 구독이 준비되기 전에 입력이 편집됐는지 확인하는 분기도 있습니다. 입력이 화면에 존재하는 시간과 훅이 구독을 설치하는 시간이 완전히 같지는 않기 때문입니다. 이때 준비 전 편집을 기본값으로 덮어쓰면 사용자가 방금 넣은 값이 사라질 수 있습니다. 값 수집을 DOM 참조와 연결한다는 선택은 초기 연결 시점까지 다뤄야 완성됩니다.

중간 경로의 명시적인 `null`과 배열 작업 뒤 사라진 필드도 확인합니다. 오래된 ref가 다시 연결되었다는 이유만으로 제거된 배열 행을 되살리거나 null로 바꾼 부모를 객체로 재생성해서는 안 됩니다. 3장의 `set`은 경로를 만들 수 있지만, 코어는 언제 그 쓰기를 해도 되는지 따로 판단합니다. 주소 유틸리티와 폼 수명 정책의 경계가 드러나는 부분입니다.

## ref가 null이 되어도 즉시 삭제하지 않습니다

```ts
// =======================
// 예제 4.11: 언마운트 표시와 나중에 정리할 이름 (src/logic/createFormControl.ts 1919~1932행)
// =======================
        } else {
          field = get(_fields, name, {});

          if (field._f) {
            field._f.mount = false;
          }

          (_options.shouldUnregister || options.shouldUnregister) &&
            !(isNameInFieldArray(_names.array, name) && _state.action) &&
            _names.unMount.add(name);
        }
      },
    };
  };
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1919-L1932)

ref가 사라지면 먼저 해당 필드의 `mount`를 끕니다. 그리고 `shouldUnregister`가 켜져 있을 때 정리할 이름 집합에 추가합니다. 기본 정책에서는 DOM이 사라졌다는 사실만으로 값이 무조건 삭제되지 않습니다. 접었다 펴는 폼 영역에서 값을 유지할 수 있는 이유입니다.

배열 작업 중인 필드는 예외가 있습니다. 행 이동 과정에서 ref가 끊기는 것은 사용자가 필드를 삭제한 것과 같지 않습니다. 원본은 배열 이름과 `_state.action`을 확인해 이때의 등록 해제를 보류합니다. 마지막 장에서 볼 배열 연산이 단순히 값 배열 하나를 바꾸는 작업이 아닌 이유입니다.

실제 정리는 코어의 `_removeUnmounted`가 살아 있는 참조가 남아 있는지 확인한 뒤 수행합니다. 그룹 입력은 여러 참조를 갖기 때문에 하나의 ref가 사라졌다고 필드 전체가 없어졌다고 할 수 없습니다. 논리 필드의 수명과 DOM 한 요소의 수명을 분리한 설계가 등록 해제에도 이어집니다.

숫자 변환의 경계는 실제 입력을 비워 보면 분명해집니다. DOM의 빈 문자열과 코어의 NaN을 각각 확인합니다.

```tsx
// =======================
// 예제 4.12: 빈 숫자 입력의 변환 결과
// labs/02-react-hook-form/04-register/reading-inputs.test.tsx
// =======================
it('숫자 입력은 숫자로 수집하고 빈 문자열은 NaN으로 구분합니다', () => {
  const { result } = renderHook(() => useForm<{ amount: number }>({ defaultValues: { amount: 0 } }))
  const view = render(<input aria-label="amount" type="number" {...result.current.register('amount', { valueAsNumber: true })} />)
  const input = view.getByLabelText('amount')

  fireEvent.change(input, { target: { value: '42' } })
  expect(result.current.getValues('amount')).toBe(42)
  fireEvent.change(input, { target: { value: '' } })

  expect(Number.isNaN(result.current.getValues('amount'))).toBe(true)
  expect(input).toHaveProperty('value', '')
})
```

## 정리하면

- `register`는 이름과 규칙을 먼저 등록하고, ref 콜백에서 실제 입력을 연결합니다.
- 같은 이름의 체크박스와 라디오는 여러 DOM을 가진 하나의 필드가 될 수 있습니다.
- 값 수집은 입력 종류에 따라 문자열, boolean, 배열, null, 파일 목록으로 달라집니다.
- `getFieldValueAs`의 변환은 우선순위가 있고, 빈 숫자 입력은 `NaN`으로 구분합니다.
- ref의 단절과 논리 필드의 삭제는 같지 않으며, 배열 작업에서는 그 차이가 중요합니다.

제가 이 코드에서 배운 점은 이벤트 핸들러보다 연결의 수명이 더 큰 문제라는 것입니다. 어떤 값을 읽을지 알려면 먼저 어느 입력이 같은 필드에 속하는지 알아야 하고, 언제 그 연결이 끝나는지도 알아야 합니다. 다음 장에서는 그렇게 모은 값을 무엇과 비교하는지 읽겠습니다. 기본값과 현재값이 따로 있어야 dirty와 reset이 제 의미를 갖습니다.
