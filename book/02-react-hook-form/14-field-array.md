# 14장. 두 번째 행이 첫 번째로 이동할 때

사용자 두 명을 입력한 뒤 첫 번째 행을 지워 봅시다. 남은 사람의 이름은 맞는데 오류 메시지나 입력 내부 상태가 지워진 사람을 따라 남아 있다면 무엇이 잘못된 것일까요? 저는 배열을 단순히 값 목록으로 보았을 때 이 문제를 이해하기 어려웠습니다. 폼의 한 행에는 값뿐 아니라 등록 정보, 오류, touched, 리액트 컴포넌트의 정체성까지 매달려 있습니다.

이 부의 마지막 장에서는 `useFieldArray`를 읽습니다. 배열 연산 자체는 작지만, 같은 연산을 여러 상태에 적용하고 행의 ID를 유지하는 연결이 필요합니다. 지금까지 읽은 경로, 구독, 검증, 등록 수명이 배열의 위치 변경이라는 한 사건에서 어떻게 만나는지 살펴보겠습니다.

## 인덱스는 주소이고 ID는 정체성입니다

`users.1.name`은 현재 두 번째 행의 이름이라는 주소입니다. 두 번째 행이 첫 번째로 이동하면 주소는 `users.0.name`이 됩니다. 같은 사람을 편집하더라도 현재 위치는 달라집니다. 경로 문자열은 현재 데이터 구조를 설명하며, 행이 이동하기 전부터 같은 행이었다는 사실까지 표현하지 않습니다.

리액트의 key는 다른 역할을 합니다. 같은 행 컴포넌트를 이동 전후에 연결하려면 위치가 바뀌어도 유지할 식별자가 필요합니다. 인덱스를 key로 사용하면 첫 번째 위치에 있던 컴포넌트가 새로운 첫 번째 데이터와 연결될 수 있습니다. 비제어 입력의 DOM 값이나 지역 상태가 엉뚱한 행과 이어질 위험이 생깁니다.

따라서 **행 식별자(row identity)**와 **필드 경로(field path)**를 나눕니다. ID는 key에 쓰고, 인덱스는 register 이름에 씁니다. 둘 중 하나로 나머지까지 해결하려 하지 않습니다. 이 구분이 useFieldArray의 첫 상태 선언부터 나타납니다.

## 값 배열과 ID 배열을 따로 보관합니다

```ts
// =======================
// 예제 14.1: 화면 행과 별도 ID 목록의 초기화 (src/useFieldArray.ts 81~96행)
// =======================
  const {
    control = formControl,
    name,
    keyName = 'id',
    disabled,
    shouldUnregister,
    rules,
  } = props;
  const getCurrentFieldArray = () => control._getFieldArray(name);

  const [fields, setFields] = React.useState(getCurrentFieldArray);
  const ids = React.useRef<string[]>(
    control._getFieldArray(name).map(generateId),
  );

  const _actioned = React.useRef(false);
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useFieldArray.ts#L81-L96)

fields는 코어의 현재 배열에서 시작하고, ids는 같은 길이만큼 생성한 문자열을 ref에 보관합니다. ID를 원래 폼 값 객체에 직접 섞지 않습니다. 화면에서 행을 식별할 정보와 제출할 데이터를 별도 저장소로 유지한 뒤 반환할 때 합칩니다.

이 구조 덕분에 사용자의 데이터에도 id라는 필드가 있을 수 있습니다. 다만 fields로 반환하는 화면용 객체에는 keyName 위치에 생성 ID가 붙으므로, 그 객체의 id와 도메인의 id를 같은 의미로 읽지 않아야 합니다. 실제 제출값은 코어의 값 트리에서 나오고, fields는 행을 렌더링하기 위한 표면입니다.

ids를 ref에 둔다고 ID가 모든 경우 영원히 보존되는 것은 아닙니다. 이동과 교환에서는 함께 이동하지만, update와 replace, 외부 배열 재설정에서는 새 ID를 만드는 경로가 있습니다. ID의 수명은 연산의 의미에 따라 달라집니다. 이 장의 핵심은 어떤 연산이 정체성을 보존하고 어떤 연산이 새 행으로 보는지 구분하는 것입니다.

`_actioned`는 배열 메서드로 변경했는지 기억합니다. fields가 바뀌는 원인은 append 같은 메서드뿐 아니라 reset이나 외부 setValue도 있을 수 있습니다. 모든 fields 변화에 같은 후속 알림을 보내면 중복 발행이 생길 수 있으므로 원인을 구분합니다.

## ID 생성기는 테스트에서 고정할 필요가 없습니다

```ts
// =======================
// 예제 14.2: 행 ID를 만드는 실제 구현 (src/logic/generateId.ts 1~7행)
// =======================
export default () =>
  typeof crypto !== 'undefined' && crypto.randomUUID
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/generateId.ts#L1-L7)

가능하면 `crypto.randomUUID`를 사용하고, 그렇지 않으면 문자열 패턴에 난수를 채웁니다. 이 장에서 필요한 것은 특정 UUID 문자열이 아니라 같은 행의 식별 관계입니다. 이동 전후 ID가 같아야 하고 새로 추가한 행은 다른 ID를 가져야 한다는 관계를 검사하면 됩니다.

원본 테스트 중에는 generateId를 순차 숫자로 mock해 기대 배열을 읽기 쉽게 만드는 경우가 있습니다. 이 책의 실습은 실제 패키지를 실행하므로 생성 함수를 대체하지 않습니다. 처음 얻은 ID를 변수에 보관하고 이후의 배열에서 어디로 이동했는지 비교합니다. 우연한 출력값을 고정하지 않아도 계약을 검증할 수 있습니다.

이 ID를 서버 데이터의 영구 식별자로 사용해야 한다는 뜻은 아닙니다. 라이브러리 내부의 렌더 정체성을 위해 만들어진 값입니다. 서버 레코드 ID는 데이터 모델의 수명을 따르고, fields의 ID는 폼 행의 렌더 수명을 따릅니다. 같은 이름으로 표시되더라도 소유자가 다릅니다.

## append는 값만 뒤에 붙이지 않습니다

```ts
// =======================
// 예제 14.3: 새 값과 새 ID, 포커스와 상태 배열 갱신 (src/useFieldArray.ts 192~208행)
// =======================
    const appendValue = convertToArrayPayload(cloneObject(value));
    const updatedFieldArrayValues = appendAt(
      control._getFieldArray(name),
      appendValue,
    );
    control._names.focus = getFocusFieldName(
      name,
      updatedFieldArrayValues.length - 1,
      options,
    );
    ids.current = appendAt(ids.current, appendValue.map(generateId));
    updateValues(updatedFieldArrayValues);
    setFields(updatedFieldArrayValues);
    control._setFieldArray(name, updatedFieldArrayValues, appendAt, {
      argA: fillEmptyArray(value),
    });
  };
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useFieldArray.ts#L192-L208)

입력값을 먼저 복제하고 배열 payload로 정규화합니다. 한 행과 여러 행을 같은 연산 경로로 처리할 수 있습니다. 그다음 코어의 현재 배열 뒤에 값을 붙이고, 새 행의 포커스 대상 이름을 준비합니다. ID 목록에도 새 행 수만큼 생성한 ID를 붙입니다.

이후 `updateValues`로 코어 값을 갱신하고 `setFields`로 행 목록의 리액트 상태를 갱신합니다. 마지막으로 코어의 `_setFieldArray`에 같은 append 연산과 인자를 넘깁니다. 이 호출은 등록 정보와 오류, touched 같은 관련 배열의 모양을 맞추는 역할입니다. 값 배열 하나를 바꾸는 메서드였다면 마지막 호출이 필요 없었을 것입니다.

`fillEmptyArray(value)`는 새 행의 값 내용을 오류나 등록 상태에 복사하려는 것이 아닙니다. 새 항목이 차지할 위치를 준비하는 데 사용됩니다. 이름과 이메일이 담긴 데이터 객체를 오류 배열에도 그대로 넣으면 상태의 의미가 섞입니다. 같은 구조 연산을 적용하되 각 저장소에 들어갈 내용은 다릅니다.

append에 전달한 객체를 복제하는 것도 의미가 있습니다. 호출자가 나중에 원래 객체를 수정했다고 폼 행이 알림 없이 바뀌어서는 안 됩니다. 5장에서 읽은 cloneObject의 소유권 경계가 배열 추가에도 적용됩니다. 물론 그 복제 함수가 지원하는 값 종류의 범위 안에서 이해해야 합니다.

## 작은 배열 유틸리티의 반환 방식도 다릅니다

```ts
// =======================
// 예제 14.4: 배열 뒤에 항목을 붙이는 유틸리티 (src/utils/append.ts 3~6행)
// =======================
export default <T>(data: T[], value: T | T[]): T[] => [
  ...data,
  ...convertToArrayPayload(value),
];
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/append.ts#L3-L6)

append는 기존 배열과 새 값을 펼쳐 새 배열을 만듭니다. insert도 앞쪽 slice, 새 payload, 뒤쪽 slice를 연결합니다. 이 유틸리티들은 어디가 값 배열이고 어디가 ID 배열인지 모릅니다. 같은 위치 연산을 여러 종류의 데이터에 적용할 수 있습니다.

반면 swap은 두 위치를 제자리에서 교환하고 반환값이 없습니다. update도 지정한 인덱스에 새 값을 대입한 뒤 같은 배열을 반환합니다. move 역시 splice로 같은 배열을 바꿉니다. 모든 유틸리티가 불변 갱신을 하거나 모두 새 배열을 반환한다고 가정하면 코어의 호출 인자를 잘못 이해하게 됩니다.

그래서 코어에는 연산 결과를 다시 set할지 선택하는 인자가 있고, 오류 처리에는 반환값이 없으면 기존 배열을 사용하는 표현도 있습니다. 유틸리티의 작은 반환 계약이 호출자의 상태 갱신 방식에 영향을 줍니다. 함수 이름이 비슷하다는 이유로 같은 반환 모델을 가정하지 않는 것이 중요합니다.

이 유틸리티 자체는 폼의 기본값이나 검증을 모릅니다. 오직 배열 위치를 조작합니다. 폼의 의미는 useFieldArray와 createFormControl이 그 연산을 어떤 저장소에 어떤 순서로 적용하는지에서 생깁니다. 작은 함수의 재사용과 큰 동작의 일관성을 함께 읽어야 합니다.

## 여러 인덱스를 지울 때는 먼저 정렬합니다

```ts
// =======================
// 예제 14.5: 중복 인덱스를 정리하고 위치 보정으로 삭제 (src/utils/remove.ts 5~25행)
// =======================
function removeAtIndexes<T>(data: T[], indexes: number[]): T[] {
  let i = 0;
  const temp = [...data];

  for (const index of indexes) {
    temp.splice(index - i, 1);
    i++;
  }

  return compact(temp).length ? temp : [];
}

export default <T>(data: T[], index?: number | number[]): T[] =>
  isUndefined(index)
    ? []
    : removeAtIndexes(
        data,
        [...new Set(convertToArrayPayload(index) as number[])].sort(
          (a, b) => a - b,
        ),
      );
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/remove.ts#L5-L25)

remove는 삭제 인덱스를 집합으로 중복 제거하고 오름차순으로 정렬합니다. 실제 삭제에서는 앞에서 지운 개수만큼 인덱스를 보정합니다. 원래 1번과 3번을 지우려는데 첫 삭제 후에도 3번을 그대로 지우면 원래 4번을 지울 수 있기 때문입니다. 배열의 현재 위치와 요청 당시 위치를 구분하는 작은 알고리즘입니다.

인덱스를 전달하지 않으면 빈 배열을 반환해 전체 삭제를 표현합니다. 반면 3장의 unset은 특정 위치의 속성을 지우고 뒤 원소를 당기지 않았습니다. 이름은 둘 다 삭제처럼 보이지만 목적이 다릅니다. 오류 한 개를 없애는 것과 폼 행 하나를 제거하는 것은 다른 연산입니다.

useFieldArray의 remove는 값과 ID에 같은 인덱스 삭제를 적용합니다. 그리고 코어 상태 배열에도 같은 remove 함수를 전달합니다. 행이 없어졌으면 뒤의 행 주소가 앞으로 당겨져야 하므로 등록과 오류도 같은 위치 변화를 따라가야 합니다. 단순히 값만 제거하면 남은 행이 이전 행의 상태를 받게 됩니다.

실습에서는 중간 행을 제거한 뒤 남은 값의 순서와 ID를 함께 확인합니다. 숫자 배열만 잘 나왔다는 것보다, 해당 행의 정체성이 살아 있는지를 보는 것입니다. 같은 코드로 오류 이동까지 확인하면 구조 연산이 여러 트리에서 일관되는지도 검증할 수 있습니다.

## move는 데이터와 ID에 같은 순열을 적용합니다

```ts
// =======================
// 예제 14.6: 행 이동의 전체 처리 (src/useFieldArray.ts 301~321행)
// =======================
  const move = (from: number, to: number) => {
    if (disabled) {
      return;
    }

    const updatedFieldArrayValues = control._getFieldArray(name);
    moveArrayAt(updatedFieldArrayValues, from, to);
    moveArrayAt(ids.current, from, to);
    updateValues(updatedFieldArrayValues);
    setFields(updatedFieldArrayValues);
    control._setFieldArray(
      name,
      updatedFieldArrayValues,
      moveArrayAt,
      {
        argA: from,
        argB: to,
      },
      false,
    );
  };
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useFieldArray.ts#L301-L321)

이동할 배열을 코어에서 읽고 값 배열에 move를 적용합니다. ID 배열에도 같은 from과 to를 사용합니다. 그 뒤 코어와 화면 상태를 갱신하고, 등록·상태 배열에 같은 연산을 적용하도록 전달합니다. 하나의 순열을 여러 표현에 일관되게 적용하는 작업입니다.

값이 바뀐다는 말보다 위치가 바뀐다는 말이 더 정확합니다. 행 자체의 내용은 그대로여도 현재 경로는 달라집니다. ID를 함께 이동시키면 리액트는 같은 행 컴포넌트를 유지할 수 있고, register 이름은 새 인덱스를 사용합니다. 정체성과 주소가 다른 속도로 바뀝니다.

```ts
// =======================
// 예제 14.7: splice로 이동을 표현하는 유틸리티 (src/utils/move.ts 3~18행)
// =======================
export default <T>(
  data: (T | undefined)[],
  from: number,
  to: number,
): (T | undefined)[] => {
  if (!Array.isArray(data)) {
    return [];
  }

  if (isUndefined(data[to])) {
    data[to] = undefined;
  }
  data.splice(to, 0, data.splice(from, 1)[0]);

  return data;
};
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/move.ts#L3-L18)

먼저 원래 위치에서 한 항목을 빼고 목표 위치에 넣습니다. 두 위치를 맞바꾸는 swap과는 다릅니다. 0번을 2번으로 move하면 그 사이 행들이 한 칸씩 이동하지만, swap은 두 끝의 위치만 교환합니다. UI에서 위로 이동 버튼과 두 행 교환 기능을 구현할 때 원하는 순열을 구분해야 합니다.

유틸리티에는 목표 위치가 undefined인 경우를 다루는 조건도 있습니다. 그러나 이를 임의의 잘못된 인덱스를 항상 정상화하는 공개 보장으로 확대하지 않습니다. 실제 폼에서는 현재 fields의 유효한 위치를 기준으로 연산하는 것이 기본 계약입니다. 내부 보완 분기를 애플리케이션의 입력 검증 대신 사용하지 않습니다.

## 오류와 touched는 행을 따라가야 합니다

```ts
// =======================
// 예제 14.8: 코어가 등록 배열에 같은 연산을 적용 (src/logic/createFormControl.ts 316~336행)
// =======================
  const _setFieldArray: BatchFieldArrayUpdate = (
    name,
    values = [],
    method,
    args,
    shouldSetValues = true,
    shouldUpdateFieldsAndState = true,
  ) => {
    if (args && method && !_options.disabled) {
      _state.action = true;
      const fields = get(_fields, name);
      if (!_state.actionArrayLengths.has(name)) {
        _state.actionArrayLengths.set(
          name,
          Array.isArray(fields) ? fields.length : 0,
        );
      }
      if (shouldUpdateFieldsAndState && Array.isArray(fields)) {
        const fieldValues = method(fields, args.argA, args.argB);
        shouldSetValues && set(_fields, name, fieldValues);
      }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L316-L336)

코어는 배열 동작 중임을 표시하고, 작업 전 길이를 기록합니다. 그다음 해당 경로의 등록 정보가 배열이면 같은 method를 적용합니다. 현재 행들이 이동하는 동안 이전 이름의 ref가 다시 연결될 수 있으므로, 작업의 맥락과 이전 길이를 알아야 오래된 필드를 잘못 되살리지 않습니다.

```ts
// =======================
// 예제 14.9: 배열 오류와 root를 함께 보존 (src/logic/createFormControl.ts 338~353행)
// =======================
      const fieldArrayErrors:
        | (FieldError[] & { root?: FieldError })
        | undefined = get(_formState.errors, name);
      if (shouldUpdateFieldsAndState && Array.isArray(fieldArrayErrors)) {
        const rootError = fieldArrayErrors.root;
        const errors =
          method(fieldArrayErrors, args.argA, args.argB) || fieldArrayErrors;

        if (rootError) {
          errors.root = rootError;
        }

        shouldSetValues && set(_formState.errors, name, errors);
        unsetEmptyArray(_formState.errors, name);
        _formState.errors = { ..._formState.errors };
      }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L338-L353)

오류 배열에도 같은 연산을 수행합니다. 다만 root 오류는 숫자 인덱스의 항목이 아니므로 따로 기억했다가 다시 붙입니다. 배열을 펼치거나 slice하는 연산은 문자열 속성을 자동으로 같은 방식으로 보존하지 않을 수 있습니다. 9장에서 읽은 배열 전체 오류의 수명이 여기서 다시 중요합니다.

touched 배열도 같은 순열을 적용합니다. 사용자가 두 번째 사람의 이름을 만졌다면 그 사람이 첫 번째로 이동해도 touched는 같은 사람을 따라가야 합니다. 이전 위치에 표시를 고정하면 아직 다루지 않은 다른 사람이 만져진 것으로 보일 수 있습니다. 상태가 데이터의 어느 정체성에 속하는지 유지하는 작업입니다.

반면 dirty는 기본값과 현재 위치의 비교라는 측면이 있습니다. 원본은 dirty 배열을 움직이는 처리 뒤 필요하면 전체 dirty를 다시 계산합니다. 행을 옮겼다는 사실 자체가 원래 배열 순서와의 차이일 수 있기 때문입니다. touched처럼 과거의 상호작용을 행에 붙여 이동하는 것만으로 dirty의 최종 의미가 끝나지는 않습니다.

이 구분은 원본 move 테스트에서도 드러납니다. 값을 이동한 뒤 기본 배열과 비교해 여러 위치가 dirty가 될 수 있습니다. “ID가 같으니 dirty도 반드시 그대로입니다”라는 주장은 맞지 않습니다. ID는 렌더 정체성이고 dirty는 기준값과 현재값의 차이입니다. 같은 행에 붙어 보여도 기준이 다릅니다.

## update는 기존 행의 ID를 바꿉니다

```ts
// =======================
// 예제 14.10: 행 갱신 시 대상 ID를 새로 생성 (src/useFieldArray.ts 331~348행)
// =======================
    const updateValue = cloneObject(value);
    const updatedFieldArrayValues = updateAt(
      control._getFieldArray<
        FieldArrayWithId<TFieldValues, TFieldArrayName, TKeyName>
      >(name),
      index,
      updateValue as FieldArrayWithId<TFieldValues, TFieldArrayName, TKeyName>,
    );
    ids.current = [...updatedFieldArrayValues].map((item, i) =>
      !item || i === index ? generateId() : ids.current[i],
    );
    updateValues(updatedFieldArrayValues);
    setFields([...updatedFieldArrayValues]);
    control._setFieldArray(name, updatedFieldArrayValues, updateAt, {
      argA: index,
      argB: fillEmptyArray(value),
    });
  };
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useFieldArray.ts#L331-L348)

update는 입력값을 복제해 해당 인덱스의 행을 교체합니다. 그리고 대상 인덱스에는 새 ID를 만듭니다. 다른 정상 행의 ID는 유지합니다. 따라서 update를 단순히 행 안의 속성 하나를 바꾸는 setValue와 같은 동작이라고 보면 안 됩니다. 행의 렌더 정체성까지 새로 만들 수 있습니다.

React key로 이 ID를 사용하면 대상 행 컴포넌트가 다시 마운트될 수 있습니다. 위젯 내부의 지역 상태나 포커스 수명에도 영향을 줄 수 있습니다. 원본 API가 이 연산을 통해 어떤 단위를 교체하는지 이해해야, 이름 한 글자를 바꾸기 위해 update를 호출하는 선택이 적절한지 판단할 수 있습니다.

행의 특정 필드만 바꾸려면 해당 경로에 setValue를 호출하는 방식과 비교할 수 있습니다. 그 경우 배열 행의 ID 목록을 새로 만드는 update 경로를 타지 않을 수 있습니다. 다만 어느 API를 사용할지는 원하는 상태 전이와 검증 옵션을 함께 고려해야 합니다. 이름이 비슷한 메서드가 같은 수명 효과를 갖는 것은 아닙니다.

실습에서는 update 전후 대상 행의 ID가 달라지고 이웃 행의 ID는 유지되는지 확인합니다. 이어 새 행 값이 getValues에서 읽히는지 봅니다. ID 문자열 자체를 예측하지 않고 관계만 검사하므로 실제 생성기를 그대로 사용할 수 있습니다.

## replace와 reset은 전체 목록의 경계를 바꿉니다

replace는 새 배열 전체를 복제하고 모든 행의 ID를 새로 만듭니다. 이전 행과 새 행의 내용이 우연히 같더라도 도메인 ID를 비교해 자동으로 같은 렌더 정체성으로 연결하는 알고리즘은 없습니다. 전체 교체라는 연산의 의미를 그대로 반영합니다.

외부 배열 채널 알림을 받는 구독도 fieldValues에서 ID를 다시 만듭니다. reset이나 배열 경로의 setValue가 들어오면 값과 행 목록을 새로 맞추는 경로입니다. 따라서 모든 값 갱신에 대해 ID 안정성을 보장한다고 말할 수 없습니다. 안정성이 필요한 이동과 교환, 교체를 의미하는 update·replace를 구분해야 합니다.

이 차이는 서버에서 새 배열을 받는 화면에서 중요합니다. 매번 전체 배열을 새로 reset하는 방식은 입력 중인 행의 지역 UI 수명에 영향을 줄 수 있습니다. 이것을 라이브러리의 무작위 ID 버그로 보기 전에 어떤 연산 경로를 호출했는지 확인해야 합니다. 데이터 동기화 정책과 렌더 정체성 정책이 연결되어 있습니다.

반대로 ID를 무조건 보존하는 것도 정답은 아닙니다. 완전히 다른 행으로 교체했는데 이전 위젯의 지역 상태가 남는 것이 더 잘못일 수 있습니다. 원본이 어떤 연산에 새 ID를 부여했는지 이해하면 애플리케이션이 원하는 교체 단위와 API를 맞출 수 있습니다.

## fields는 매 키 입력의 전체 스냅샷이 아닙니다

fields는 행 목록과 렌더용 ID를 제공하는 상태입니다. 개별 입력에서 값이 바뀔 때마다 모든 fields 객체를 새로 구성하는 경로만 있는 것은 아닙니다. 현재 입력값을 지속적으로 보여 주려면 register로 연결된 DOM이나 useWatch의 값 구독을 사용합니다. fields를 getValues의 항상 최신인 대체물로 취급하지 않아야 합니다.

```ts
// =======================
// 예제 14.11: 반환할 행에 렌더용 ID를 붙임 (src/useFieldArray.ts 561~569행)
// =======================
    fields: React.useMemo(
      () =>
        fields.map((field, index) => ({
          ...field,
          ...(isBoolean(disabled) ? { disabled } : {}),
          [keyName]: ids.current[index] || generateId(),
        })) as FieldArrayWithId<TFieldValues, TFieldArrayName, TKeyName>[],
      [fields, keyName, disabled],
    ),
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useFieldArray.ts#L561-L569)

반환할 때 각 행을 펼치고 keyName 위치에 ID를 붙입니다. 이 결과는 렌더를 위한 결합 표면입니다. 코어의 원본 값 객체에 ID를 대입하는 코드가 아니라는 점을 다시 확인할 수 있습니다. 제출 데이터와 화면 메타데이터를 마지막 경계에서 합칩니다.

그러므로 서버로 보낼 데이터는 handleSubmit이 제공한 값이나 공개 값 읽기에서 얻는 것이 맞습니다. fields를 그대로 직렬화하면 생성 ID와 화면용 속성이 포함될 수 있고, 개별 입력의 최신값과도 차이가 있을 수 있습니다. 화면 목록과 폼 데이터의 역할을 나누는 것이 중요합니다.

## 추가한 행의 포커스는 DOM이 생긴 뒤에 줍니다

append와 insert는 즉시 focus를 호출하는 대신 목표 이름을 `_names.focus`에 기록합니다. 새 행의 DOM은 리액트가 다음 렌더를 마쳐야 연결될 수 있습니다. 행을 추가한 함수 안에서 아직 없는 입력에 포커스를 주려 하면 실패할 수 있기 때문에 시점을 나눕니다.

fields 변경 뒤 이펙트는 등록된 필드를 순회해 목표 이름 접두에 맞는 ref를 찾고 focus합니다. 7장에서 읽은 `iterateFieldsByAction`을 재사용합니다. 첫 성공에서 중단하는 재귀 순회 계약이 여기서도 필요합니다. 여러 새 입력 중 하나를 선택한 뒤 계속 순회해 포커스를 다시 옮기면 안 됩니다.

작업이 끝나면 focus 이름을 비웁니다. 다음의 관련 없는 배열 변경이 이전 포커스 요청을 다시 수행하지 않도록 일회성 사건의 수명을 끝냅니다. 2장에서 이벤트 name과 type을 영구 상태에서 분리한 원리와 닮았습니다. 요청의 문맥을 끝난 뒤까지 남기지 않습니다.

## 배열 검증도 모드와 실제 작업 여부를 봅니다

fields가 바뀌었다고 항상 같은 검증을 실행하지 않습니다. `_actioned`와 검증 모드, 제출 여부, 재검증 모드를 확인합니다. 배열 메서드로 바뀐 사건과 외부 reset으로 바뀐 사건을 구분하고, 현재 정책에서 검사해야 하는지 고릅니다. 7장의 시점 설계가 배열 전용 후속 처리에도 적용됩니다.

resolver가 있으면 배열 이름으로 스키마를 실행하고 기존 오류와 비교합니다. 내장 배열 규칙이면 `validateField`에 배열 표시를 전달합니다. 오류는 root 위치로 연결될 수 있습니다. 행 목록의 변화가 단순한 값 갱신뿐 아니라 배열 전체 규칙의 성립 여부도 바꿀 수 있기 때문입니다.

이펙트의 주석은 외부 reset이나 배열 setValue는 이미 최신값을 구독자에게 알렸으므로, 진짜 배열 메서드 호출일 때만 값을 다시 발행한다고 설명합니다. 같은 fields 변화라도 원인에 따라 중복 알림 여부가 달라집니다. 이벤트 기반 설계에서 누가 이미 알렸는지 구분하는 일은 성능뿐 아니라 불필요한 계산을 막는 데 중요합니다.

## 이동 중의 언마운트는 삭제와 다릅니다

코어의 action 표시는 register와 useController의 cleanup에도 전달됩니다. 배열 작업 중 ref가 끊겨도 곧 새 인덱스에 연결될 수 있으므로, 이를 즉시 값 삭제로 해석하면 이동한 행의 데이터가 사라집니다. 지금까지 여러 장에서 보았던 작은 조건들이 이 한 사건을 지키고 있었습니다.

배열 훅의 cleanup도 shouldUnregister와 action을 함께 봅니다. 값 보존 정책이면 mount 표시를 바꾸고, 실제 해제 정책이면 적절한 시점에 unregister합니다. 행 이동과 폼 영역 자체의 제거는 외형상 컴포넌트가 사라지는 일처럼 보여도 데이터의 의미가 다릅니다.

이 수명 문제는 단순 배열 유틸리티 테스트만으로 확인할 수 없습니다. 값 배열의 순서가 맞아도 DOM 재연결에서 값이 사라질 수 있기 때문입니다. 실제 useFieldArray와 register 또는 Controller를 함께 렌더링하는 테스트가 필요합니다. 작은 순수 함수 테스트와 통합 테스트가 서로 다른 실패를 잡습니다.

## 실습은 값, ID, 오류의 이동을 함께 봅니다

실습에서는 두 행을 만든 뒤 두 번째 행에 오류와 touched를 남깁니다. move로 그 행을 앞으로 옮기면 값과 ID가 함께 이동하고 오류와 touched도 새 인덱스에서 읽혀야 합니다. 그다음 해당 행을 제거하면 남은 행이 삭제된 행의 상태를 물려받지 않아야 합니다.

별도 사례에서는 append, insert, swap, update를 실행해 각 연산의 ID 관계를 확인합니다. append와 insert는 새 행만 새 ID를 갖고, swap과 move는 기존 ID를 같은 순서로 옮깁니다. update는 대상 ID를 새로 만듭니다. 연산을 모두 “배열 변경”이라는 한 사례로 묶지 않고 수명 효과에 따라 나눕니다.

마지막으로 제출값에 생성 ID가 섞이지 않는지도 확인합니다. fields에 ID가 있다는 사실과 폼 값에 ID가 추가됐다는 사실을 구분하는 검사입니다. 이 테스트가 통과하면 화면의 정체성과 데이터의 주소를 분리한 설계를 공개 동작으로 확인할 수 있습니다.

생성 ID의 문자열을 예상하지 않고 이동 전후의 관계를 비교합니다. 값과 오류, touched까지 같은 행을 따라 움직여야 합니다.

```tsx
// =======================
// 예제 14.12: 행 이동에 동반되는 상태
// labs/02-react-hook-form/14-field-array/reading-field-array.test.tsx
// =======================
it('move는 값과 ID와 오류와 touched를 같은 행의 새 위치로 옮깁니다', () => {
  const { result } = renderHook(() => {
    const form = useForm({ defaultValues: { users: [{ name: 'Ada' }, { name: 'Grace' }] } })
    const array = useFieldArray({ control: form.control, name: 'users' })
    array.fields.forEach((_, index) => form.register(`users.${index}.name`))
    void form.formState.errors
    void form.formState.touchedFields
    return { form, array }
  })
  const ids = result.current.array.fields.map((field) => field.id)
  act(() => {
    result.current.form.setError('users.1.name', { type: 'server', message: 'second' })
    result.current.form.setValue('users.1.name', 'Grace', { shouldTouch: true })
  })

  act(() => result.current.array.move(1, 0))

  expect(result.current.form.getValues('users')).toEqual([{ name: 'Grace' }, { name: 'Ada' }])
  expect(result.current.array.fields.map((field) => field.id)).toEqual([ids[1], ids[0]])
  expect(result.current.form.getFieldState('users.0.name')).toMatchObject({ isTouched: true, error: { message: 'second' } })
  expect(result.current.form.getFieldState('users.1.name')).toMatchObject({ isTouched: false, invalid: false })
})
```

## 정리하면

- 배열 인덱스는 현재 필드 주소이고 생성 ID는 행의 렌더 정체성입니다.
- 배열 연산은 값뿐 아니라 등록 정보, 오류, touched의 위치도 함께 바꿉니다.
- move와 swap은 기존 ID를 이동시키고, update와 replace는 교체할 정체성을 새로 만듭니다.
- dirty는 기본값과의 비교이므로 단순한 상태 이동 뒤 재계산이 필요할 수 있습니다.
- fields는 렌더용 행 표면이며, 제출값의 항상 최신인 대체물이 아닙니다.

제가 이 파일에서 배운 점은 동적인 목록이 값 배열 하나로 끝나지 않는다는 것입니다. 주소, 정체성, 상호작용 상태, 검증 결과가 같은 행을 가리키도록 함께 움직여야 합니다. 이 부에서 읽은 작은 유틸리티와 구독 경계가 마지막 장에서 하나의 동작으로 모였습니다. 다음 부에서는 입력값 대신 서버에서 온 데이터를 다루며, 상태의 주인과 관찰자의 수명이 다시 어떻게 나뉘는지 살펴보겠습니다.
