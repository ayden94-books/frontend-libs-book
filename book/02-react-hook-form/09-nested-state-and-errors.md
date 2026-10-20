# 9장. 중첩 필드 2: 같은 배열인데 dirty의 모양이 다릅니다

선택한 과일을 문자열 배열로 저장하는 필드와 사용자 행을 여러 개 가진 폼을 생각해 봅시다. 둘 다 값은 배열입니다. 그런데 하나의 dirty 표시는 `true`이고 다른 하나는 `[undefined, { name: true }]`일 수 있습니다. 저는 처음에는 배열이면 원소별로 비교하면 된다고 생각했습니다. 원본은 값의 자료형뿐 아니라 그 배열을 어떻게 등록했는지도 봅니다.

3장에서는 중첩 경로를 읽고 쓰는 방법을 봤습니다. 이번에는 같은 경로에 놓인 상태의 의미를 읽습니다. dirty 트리의 말단을 어디로 정할지, 스키마가 부모에 붙인 오류를 어떻게 찾을지, 배열 항목 오류가 사라져도 root 오류를 왜 남겨야 하는지 살펴보겠습니다. 주소가 같다는 사실만으로 상태의 모양까지 정해지는 것은 아닙니다.

## 값 트리를 그대로 복사하면 상태가 되지 않습니다

현재값의 말단에는 문자열, 숫자, boolean, null이 들어갈 수 있습니다. dirty 트리에는 현재값이 아니라 차이가 있다는 표시가 들어갑니다. touched 트리는 상호작용한 위치를 표시하고, 오류 트리는 실패한 규칙과 메시지를 담습니다. 구조는 서로 대응하지만 말단의 의미와 갱신 시점이 다릅니다.

이 때문에 상태 트리는 대개 값 트리보다 성깁니다. 바뀌지 않은 경로를 모두 false로 채우기보다 차이가 있는 위치만 남길 수 있습니다. 그러나 배열에서는 바뀌지 않은 앞 원소를 삭제하고 뒤 원소를 당기면 안 됩니다. `users.1.name`의 표시가 `users.0.name`으로 이동하면 다른 사람의 상태가 되기 때문입니다.

객체에서는 키를 지우고, 배열에서는 위치를 보존한 채 undefined를 남기는 결정이 여기서 나옵니다. “없음”을 같은 방식으로 표현하지 않는 것입니다. 상태 트리의 크기를 줄이는 일보다 주소의 의미를 유지하는 일이 먼저입니다.

또한 현재값에 없는 기본값 경로도 dirty일 수 있습니다. 사용자가 필드를 지운 것 역시 기준과의 차이입니다. 현재값만 순회하면 새로 생긴 값은 찾을 수 있지만 사라진 값은 놓칩니다. 반대로 기본값만 순회하면 추가된 경로를 놓칩니다. 원본 `getDirtyFields`의 두 단계 구조는 이 양쪽을 모두 다룹니다.

## 무엇을 더 내려가서 비교할까요

```ts
// =======================
// 예제 9.1: 순회 가능한 값과 등록된 말단 판별 (src/logic/getDirtyFields.ts 9~15행)
// =======================
function isTraversable<T>(value: T): boolean {
  return Array.isArray(value) || (isObject(value) && !objectHasFunction(value));
}

function isRegisteredLeaf(fieldRef: unknown): boolean {
  return !!(fieldRef && '_f' in (fieldRef as object));
}
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getDirtyFields.ts#L9-L15)

배열은 순회할 수 있고, 함수 속성이 없는 객체도 순회할 수 있다고 봅니다. 함수가 들어 있는 객체를 일반 데이터 컨테이너처럼 무작정 펼치지 않는 경계입니다. 폼 값으로 받은 객체가 내부 동작을 가진 하나의 값일 수 있기 때문입니다. 여기서도 범용 객체 복제기의 관점보다 폼 필드의 관점이 중요합니다.

`isRegisteredLeaf`는 해당 등록 정보에 `_f`가 있는지 확인합니다. **말단 필드(leaf field)**라는 말은 자바스크립트 값이 원시값이라는 뜻이 아닙니다. 폼이 하나의 입력 단위로 등록한 경계라는 뜻입니다. 배열 전체를 하나의 필드로 등록했다면 내부 원소가 있어도 사용자에게는 하나의 선택 입력일 수 있습니다.

이 판별은 아래 조건에서 배열과 함께 사용됩니다. 따라서 모든 객체값 필드가 무조건 boolean dirty 하나로 취급된다고 넓혀 설명하면 안 됩니다. 실제 조건은 순회 가능 여부와 배열인지, 등록 말단인지의 조합입니다. 이름이 추상적이어도 사용 조건은 구체적으로 읽어야 합니다.

타입과 데이터만으로 UI의 편집 단위를 완전히 알 수 없다는 점을 여기서 배울 수 있습니다. 같은 문자열 배열이 다중 선택 하나일 수도 있고 독립된 여러 입력일 수도 있습니다. dirty 표시의 적절한 단위는 화면이 어떤 동작으로 그 값을 바꾸는지와 연결됩니다. 원본은 등록 메타데이터를 그 판단의 근거로 사용합니다.

## 먼저 현재값 쪽에 표시를 만듭니다

```ts
// =======================
// 예제 9.2: 현재값 구조에서 dirty 후보를 만드는 과정 (src/logic/getDirtyFields.ts 31~56행)
// =======================
function markFieldsDirty<T>(
  data: T,
  fields: Record<string, any> = {},
  fieldRefs?: Record<string, any>,
) {
  for (const key in data) {
    const value = data[key];
    const fieldRef = fieldRefs && fieldRefs[key];

    if (
      isTraversable(value) &&
      (!Array.isArray(value) || !isRegisteredLeaf(fieldRef))
    ) {
      fields[key] = Array.isArray(value) ? [] : {};
      markFieldsDirty(value, fields[key], fieldRef);

      if (isEmptyDirtyContainer(fields[key])) {
        clearDirtyField(fields, key);
      }
    } else if (!isUndefined(value)) {
      fields[key] = true;
    }
  }

  return fields;
}
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getDirtyFields.ts#L31-L56)

`markFieldsDirty`는 현재값을 순회하며 일단 표시를 만듭니다. 더 내려갈 컨테이너라면 배열 또는 객체를 만들고 재귀 호출합니다. 배열이면서 등록된 말단이면 내려가지 않고 그 위치를 true로 표시할 수 있습니다. 값이 undefined인 말단은 표시하지 않습니다.

왜 먼저 전부 바뀐 것처럼 표시할까요? 현재값에만 새로 생긴 경로를 놓치지 않기 위해서입니다. 이후 기본값을 순회하며 같은 경로를 지우면, 새로 추가된 값은 자연스럽게 남습니다. 두 트리의 키를 매번 합친 별도 집합을 만드는 대신 한쪽으로 초기 결과를 만들고 다른 쪽으로 수정하는 접근입니다.

null과 0은 undefined가 아니므로 후보 표시를 갖습니다. 값이 falsy라는 이유로 추가된 차이를 놓치지 않습니다. 원본 테스트도 기본값에 없던 null과 0이 현재값에 생겼을 때 dirty에 포함되는지 확인합니다. 데이터의 부재를 truthiness로 판단하지 않는 원칙이 계속 이어집니다.

재귀 호출 뒤에는 빈 dirty 컨테이너를 지웁니다. 예를 들어 현재값에 새 빈 배열이 있어도 내부에 표시할 항목이 하나도 없다면 빈 가지를 남기지 않을 수 있습니다. 실제 테스트에는 기본값이 없던 필드 배열의 모든 행을 제거한 뒤 불필요한 빈 dirty 배열이 남지 않는 사례가 있습니다. 값 구조의 존재와 차이 표시의 존재는 같지 않습니다.

이 함수가 반환하는 것은 아직 최종 차이 트리가 아닙니다. 기본값에 있는 동일한 값까지 일단 표시된 상태일 수 있습니다. 중간 결과를 보고 모든 필드가 수정됐다고 해석하면 안 됩니다. 알고리즘의 초기 후보와 최종 출력은 서로 다른 단계입니다.

## 기본값을 읽으며 같은 가지를 지웁니다

```ts
// =======================
// 예제 9.3: 현재값에서 시작하는 getDirtyFields (src/logic/getDirtyFields.ts 58~73행)
// =======================
export default function getDirtyFields<T>(
  data: T,
  formValues: T,
  dirtyFieldsFromValues?: Record<
    Extract<keyof T, string>,
    ReturnType<typeof markFieldsDirty> | boolean
  >,
  fieldRefs?: FieldRefs,
) {
  if (!dirtyFieldsFromValues) {
    dirtyFieldsFromValues = markFieldsDirty(
      formValues,
      Array.isArray(formValues) ? [] : {},
      fieldRefs,
    );
  }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getDirtyFields.ts#L58-L73)

초기 결과가 전달되지 않았으면 현재값으로 후보를 만듭니다. 현재값 자체가 배열이면 최상위 결과도 배열로 시작합니다. 재귀에서는 이미 만들어진 하위 결과를 넘겨 불필요한 초기화를 피합니다. 같은 함수가 루트 계산과 하위 비교를 함께 담당할 수 있는 이유입니다.

```ts
// =======================
// 예제 9.4: 기본값과 비교하며 표시를 지우거나 남김 (src/logic/getDirtyFields.ts 75~109행)
// =======================
  for (const key in data) {
    const value = data[key];
    const fieldRef = fieldRefs && (fieldRefs as Record<string, any>)[key];

    if (
      isTraversable(value) &&
      (!Array.isArray(value) || !isRegisteredLeaf(fieldRef))
    ) {
      if (isUndefined(formValues) || isPrimitive(dirtyFieldsFromValues[key])) {
        dirtyFieldsFromValues[key] = markFieldsDirty(
          value,
          Array.isArray(value) ? [] : {},
          fieldRef,
        );
      } else {
        getDirtyFields(
          value,
          isNullOrUndefined(formValues) ? {} : formValues[key],
          dirtyFieldsFromValues[key],
          fieldRef,
        );
      }

      if (isEmptyDirtyContainer(dirtyFieldsFromValues[key])) {
        clearDirtyField(dirtyFieldsFromValues, key);
      }
    } else if (deepEqual(value, formValues[key])) {
      clearDirtyField(dirtyFieldsFromValues, key);
    } else {
      dirtyFieldsFromValues[key] = true;
    }
  }

  return dirtyFieldsFromValues;
}
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getDirtyFields.ts#L75-L109)

기본값이 순회 가능한 컨테이너라면 그 안으로 내려갑니다. 현재값이 없거나 후보가 원시 표시인 경우에는 기본값 쪽 구조에서 다시 표시를 만듭니다. 현재값에서 사라진 하위 경로가 여전히 기준에는 존재하므로 그 차이를 남기기 위해서입니다. 두 트리의 형태가 같다는 가정 없이 비교합니다.

말단에서는 `deepEqual`로 비교합니다. 같으면 표시를 지우고 다르면 true를 남깁니다. 이때 5장에서 읽은 깊은 비교의 규칙이 그대로 적용됩니다. 같은 시간의 날짜 객체는 참조가 달라도 같을 수 있고, 객체의 단순 참조 차이만으로 모든 위치가 dirty가 되지는 않습니다.

재귀 후에는 비어 있는 컨테이너를 정리합니다. 이름 하나를 원래대로 되돌렸을 때 그 이름의 true만 지우고 빈 부모를 계속 남기면, 위쪽에서 상태를 해석하기 어려워집니다. 차이가 있는 가지까지는 유지하고, 더 이상 차이가 없는 가지는 지우는 정책입니다.

이 계산은 현재값을 기본값으로 덮어쓰지 않습니다. 출력은 차이에 관한 별도의 트리입니다. 상태 계산 함수가 원본 데이터도 함께 바꾸면 비교 기준이 흔들리므로, 무엇을 읽고 무엇을 수정하는지 구분해야 합니다. 이 함수가 수정하는 것은 전달받은 dirty 결과 컨테이너입니다.

## 배열에서는 false가 아니라 undefined가 남습니다

```ts
// =======================
// 예제 9.5: 객체와 배열에서 표시를 제거하는 방식 (src/logic/getDirtyFields.ts 17~29행)
// =======================
function isEmptyDirtyContainer(value: Record<string, any>): boolean {
  return Array.isArray(value)
    ? !value.some((item) => !isUndefined(item))
    : !Object.keys(value).length;
}

function clearDirtyField(container: Record<string, any>, key: string) {
  if (Array.isArray(container)) {
    (container as any)[key] = undefined;
  } else {
    delete container[key];
  }
}
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getDirtyFields.ts#L17-L29)

배열의 표시를 지울 때는 해당 위치에 undefined를 넣습니다. 객체에서는 키를 삭제합니다. 그래서 두 번째 행만 바뀐 경우 결과가 `[undefined, { name: true }]`처럼 될 수 있습니다. 바뀌지 않은 첫 행의 위치를 건너뛰면서 두 번째 행의 주소는 유지합니다.

배열이 비었는지 확인할 때도 길이가 아니라 undefined가 아닌 항목이 있는지 봅니다. 표시가 전부 사라졌지만 길이가 남아 있는 배열은 비어 있는 dirty 컨테이너로 정리할 수 있습니다. 앞 장의 오류 삭제와 비슷해 보이지만 여기서는 dirty 전용 결과 구조를 다룹니다.

이 트리를 서버에 보낼 값으로 바로 사용해서는 안 됩니다. true는 실제 데이터가 아니라 표시이고, undefined 슬롯은 주소를 보존하기 위한 자리입니다. 수정된 값만 추출하려면 이 표시와 현재값을 함께 읽는 별도 작업이 필요합니다. 상태 트리와 값 트리가 같은 모양을 공유해도 서로 대체되는 것은 아닙니다.

직렬화하면 undefined 배열 슬롯이 다른 표현으로 바뀔 수 있다는 점도 유의해야 합니다. 테스트에서 JSON 출력만 보고 dirty 트리의 자료형까지 판단하면 세부 차이를 놓칠 수 있습니다. 원본 테스트처럼 객체와 배열의 구조를 직접 단언하는 편이 이 계약을 더 정확하게 확인합니다.

## 같은 배열값이 하나의 필드일 때

원본 테스트에는 `fruits` 배열을 `_f`가 있는 필드로 등록한 사례가 있습니다. 기본값이 사과 하나이고 현재값에 바나나가 더해지면 결과는 `{ fruits: true }`입니다. 내부의 두 번째 원소가 바뀌었다는 표시가 아니라 과일 선택 필드가 바뀌었다는 표시입니다.

반면 `users.0.name`과 `users.1.name`을 별도로 등록한 필드 배열은 원소별로 내려갑니다. 두 번째 이름만 바뀌면 해당 인덱스 아래의 이름 표시만 남습니다. 값의 바깥 형태는 배열이지만 등록 구조가 편집 단위를 다르게 표현합니다.

이 차이는 `Controller`로 다중 선택을 연결할 때 특히 중요합니다. 여러 선택값을 배열로 반환하더라도 UI는 하나의 필드입니다. dirty를 원소별 boolean 배열로 강제하면 선택 순서 변화나 전체 선택 변경을 화면에서 다루기 어색할 수 있습니다. 원본은 배열값 필드와 반복 행 구조를 구분할 근거를 등록 트리에서 얻습니다.

실습에서는 공개 코어에 배열값 필드를 등록한 경우와 개별 행의 이름을 등록한 경우를 나누어 확인합니다. `shouldDirty: true`로 값을 바꾸고 구독 결과를 읽습니다. 내부 `getDirtyFields`를 그대로 복사하지 않아도, 실제 패키지의 dirty 표시가 등록 단위를 반영하는지 확인할 수 있습니다.

## dirty와 touched, errors는 함께 지우지 않습니다

값을 기본값으로 되돌리면 dirty 가지는 사라질 수 있지만 touched는 남을 수 있습니다. 오류는 검증을 다시 실행하거나 명시적으로 지울 때 바뀝니다. 같은 주소에 있는 세 표시를 하나의 상태처럼 초기화하면 사용자가 이미 본 오류나 상호작용 이력을 잃을 수 있습니다.

예를 들어 이름을 수정하고 blur한 뒤 원래 값으로 되돌렸다고 합시다. dirty는 없어져도 touched는 true일 수 있습니다. 만약 그 값이 규칙상 여전히 잘못되었다면 오류도 남거나 다시 생깁니다. 원래 값과 같다는 사실이 유효한 값이라는 뜻은 아닙니다. 초기 데이터 자체가 검증 규칙을 만족하지 않을 수 있기 때문입니다.

반대로 서버에서 오류를 받았다고 현재값이 dirty가 되는 것도 아닙니다. 오류는 값에 대한 평가이고 dirty는 기준과의 비교입니다. 두 축을 분리하면 저장 버튼의 활성화 조건과 오류 표시 조건을 각각 설계할 수 있습니다. “폼 상태”라는 큰 이름 안에 서로 다른 질문이 들어 있습니다.

코어의 reset 옵션이 `keepDirty`, `keepTouched`, `keepErrors`를 나누는 것도 이 때문입니다. 같은 경로 트리라도 수명이 다릅니다. 중첩 상태를 다룬다는 것은 자료구조를 재귀로 걷는 일뿐 아니라 각 상태의 의미가 언제 끝나는지 정하는 일입니다.

## 자식이 바뀌었는데 오류는 부모에 있을 수 있습니다

스키마는 개별 문자열뿐 아니라 객체 전체나 배열 전체를 검사할 수 있습니다. 두 필드의 조합이 잘못됐거나 배열의 원소 수가 부족하면 오류가 부모 경로에 놓일 수 있습니다. 이때 변경 사건의 이름만 정확히 조회하면 관련 오류를 찾지 못할 수 있습니다.

`schemaErrorLookup`은 이런 경계를 다룹니다. 오류와 등록 트리, 현재 이름을 받아 오류뿐 아니라 실제로 찾은 이름도 반환합니다. 결과가 `{ error, name }`인 이유는 코어가 어느 경로의 오류를 갱신해야 하는지 알아야 하기 때문입니다. 메시지만 반환하면 부모 오류를 지울 주소를 잃습니다.

```ts
// =======================
// 예제 9.6: 정확한 이름의 오류를 우선 확인 (src/logic/schemaErrorLookup.ts 4~19행)
// =======================
export default function schemaErrorLookup<T extends FieldValues = FieldValues>(
  errors: FieldErrors<T>,
  _fields: FieldValues,
  name: string,
): {
  error?: FieldError;
  name: string;
} {
  const error = get(errors, name);

  if ((error && (error.type || error.message)) || Array.isArray(error)) {
    return {
      error,
      name,
    };
  }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/schemaErrorLookup.ts#L4-L19)

먼저 해당 이름에서 오류를 찾습니다. type이나 message가 있거나 배열이면 바로 반환합니다. 정확한 경로에 이미 의미 있는 결과가 있으면 굳이 부모로 올라가지 않습니다. 자식 오류와 부모 오류가 함께 존재할 때 가까운 결과를 우선하는 출발점입니다.

여기서 단순히 객체가 있다는 이유만으로 오류라고 판단하지 않습니다. 중간 컨테이너에는 하위 오류만 들어 있을 수도 있습니다. type과 message는 오류 말단의 특징이고 배열은 별도 구조로 취급됩니다. 오류 트리의 컨테이너와 실제 오류 객체를 구분해야 탐색이 엉뚱한 위치에서 멈추지 않습니다.

## 부모로 올라가되 등록 경계를 넘지 않습니다

```ts
// =======================
// 예제 9.7: 부모 오류와 배열 root 탐색 (src/logic/schemaErrorLookup.ts 21~52행)
// =======================
  const names = name.split('.');

  while (names.length) {
    const fieldName = names.join('.');
    const field = get(_fields, fieldName);
    const foundError = get(errors, fieldName);

    if (field && !Array.isArray(field) && name !== fieldName) {
      return { name };
    }

    if (foundError && foundError.type) {
      return {
        name: fieldName,
        error: foundError,
      };
    }

    if (foundError && foundError.root && foundError.root.type) {
      return {
        name: `${fieldName}.root`,
        error: foundError.root,
      };
    }

    names.pop();
  }

  return {
    name,
  };
}
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/schemaErrorLookup.ts#L21-L52)

이름을 점으로 나눈 뒤 한 토큰씩 제거하며 부모를 확인합니다. 각 단계에서 등록 트리와 오류 트리를 함께 읽습니다. 부모에 오류가 있다고 해서 무조건 자식의 오류로 채택하지 않습니다. 배열이 아닌 등록 구조를 만나고 원래 이름과 달라졌다면 탐색을 멈추는 조건이 있습니다.

이 조건은 하나의 필드로 식별된 경계 너머의 오류를 무분별하게 가져오지 않게 합니다. 원본 테스트에는 등록된 필드 아래의 임의 하위 이름으로 검색했을 때 부모 오류를 반환하지 않는 사례가 있습니다. 경로 문자열이 접두 관계라고 해서 같은 논리 필드의 오류라는 보장은 없습니다.

단순히 부모를 계속 올라가 가장 가까운 truthy 값을 찾는 유틸리티였다면 이런 등록 정보가 필요 없었을 것입니다. 이 함수는 범용 경로 조회가 아니라 폼의 오류 적용 경로를 고르는 함수입니다. 따라서 `get`과 별도로 존재하며, 값의 구조뿐 아니라 등록의 의미를 함께 읽습니다.

부모의 직접 오류가 없으면 `root` 오류도 확인합니다. 배열 전체 규칙이 실패한 경우 개별 행의 오류와 함께 존재할 수 있기 때문입니다. 찾으면 반환 이름에도 `.root`를 붙입니다. 코어가 실제 오류를 저장하거나 제거할 주소까지 결과에 담습니다.

원본 테스트는 중첩된 배열에서 더 가까운 root 오류를 먼저 찾는지 확인합니다. 최상위 배열의 root와 내부 배열의 root가 동시에 있다면, 현재 이름에서 올라가며 먼저 만난 관련 오류를 사용합니다. 모든 root 오류를 하나의 전역 오류처럼 취급하지 않습니다.

## 이전 오류의 주소를 새 결과에서도 찾습니다

코어의 resolver change 경로는 이전 오류 트리에서 먼저 `schemaErrorLookup`을 수행합니다. 그 결과의 이름을 바탕으로 새 resolver 오류 트리에서도 조회합니다. 왜 현재 이벤트 이름만 새 결과에 넣지 않을까요? 이전에 부모에 붙어 있던 오류를 이번 변화로 지워야 할 수 있기 때문입니다.

예를 들어 배열의 자식 입력이 바뀌어 배열 전체 조건이 충족되었다면, 새 오류에는 부모 오류가 없을 수 있습니다. 기존 부모 오류의 위치를 기억하지 않으면 자식 경로만 지우고 부모 오류는 남겨 둘 수 있습니다. 이전 주소를 이어받는 조회는 오류의 생성뿐 아니라 해제도 올바른 위치에서 수행하게 합니다.

이 결과는 `shouldRenderByError`로 이어집니다. 오류가 같은지 비교하고, 필요하면 상태를 알립니다. 따라서 탐색 함수가 반환하는 이름은 단순한 부가 설명이 아니라 이후 상태 전이의 입력입니다. 결과 객체의 각 필드가 어디에 쓰이는지 따라가면 함수의 책임이 선명해집니다.

실습에서는 배열 루트에 오류를 반환하는 resolver를 실제 코어에 연결하고, 행 전체를 `users.0`이라는 필드로 등록합니다. 이 행의 change가 조건을 해결하면 배열 부모까지 탐색해 이전 오류를 지웁니다. 반면 `users.0.name`을 등록하면 중간의 `users.0` 객체가 탐색 경계가 됩니다. 이 경우 자식 change만으로 배열 부모 오류가 자동으로 지워지지 않으며, 전체 `trigger()`로 다시 검사하면 사라집니다. 두 사례를 함께 실행해야 “부모 오류는 언제나 자동으로 따라갑니다”라는 잘못된 일반화를 막을 수 있습니다.

## 배열 root는 항목이 아닙니다

배열 오류에는 숫자 인덱스의 오류뿐 아니라 `root` 속성이 붙을 수 있습니다. 배열의 행 개수가 부족하다는 오류는 특정 행의 이름 오류와 다르기 때문입니다. 숫자 인덱스를 순회하는 코드만으로는 배열의 모든 오류를 볼 수 없습니다.

`updateFieldArrayRootError`는 기존 배열 오류를 유지하고 root 위치에 새 오류를 넣습니다. 행별 오류가 있으면 그 배열을 사용하고, 그렇지 않으면 배열 컨테이너를 준비합니다. 배열 전체 오류를 첫 번째 행에 억지로 넣지 않으므로 행을 옮겨도 오류의 의미가 바뀌지 않습니다.

자바스크립트 배열에 문자열 속성이 붙는 모양은 일반적인 JSON 배열 모델과 다르게 보일 수 있습니다. 그렇지만 내부 오류 객체에서는 숫자 인덱스와 배열 전체 정보를 함께 표현할 수 있습니다. 이를 서버로 직렬화할 일반 DTO와 동일하게 취급하기보다 UI 상태 구조로 읽는 편이 정확합니다.

이 차이는 배열 오류를 렌더링할 때도 드러납니다. 행별 메시지는 각 인덱스에서 읽고, 배열 전체 메시지는 root에서 읽어야 합니다. 행이 하나도 없는 상태에서도 배열 전체 오류는 존재할 수 있으므로, 행 반복문 안에만 오류 표시를 두면 사용자에게 보여 줄 위치가 없어집니다.

## 빈 배열 정리는 root를 먼저 보존합니다

```ts
// =======================
// 예제 9.8: 항목 오류가 없어도 root 오류가 있으면 유지 (src/logic/unsetEmptyArray.ts 5~11행)
// =======================
export default <T>(ref: T, name: string) => {
  const array = get(ref, name);

  !compact(array).length &&
    !(array && (array as { root?: unknown }).root) &&
    unset(ref, name);
};
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/unsetEmptyArray.ts#L5-L11)

`compact(array)`의 길이가 없더라도 root가 있으면 삭제하지 않습니다. 숫자 인덱스에 살아 있는 오류가 없다는 사실과 배열 전체에 오류가 없다는 사실을 분리합니다. 필드 배열을 수정하면서 항목 오류를 제거했더라도 최소 행 개수 같은 오류는 남아 있을 수 있습니다.

이 함수가 단순히 `if (!array.length) unset(...)`였다면 희소 배열의 빈 상태도 잘못 읽고 root도 놓칠 수 있습니다. 앞 장들에서 본 배열의 길이, 소유 키, 표시 항목의 수가 서로 다르다는 사실이 여기서 다시 중요해집니다. 같은 배열이라는 자료형 안에서도 관찰할 의미가 여러 개입니다.

root가 없는 빈 오류 배열은 `unset`으로 지웁니다. 그러면 3장에서 읽은 빈 부모 정리까지 이어집니다. 작은 함수들이 각자의 한 단계 정책을 제공하고, 코어가 이들을 조합해 전체 상태를 유지합니다. 오류 배열의 의미를 아는 조건은 여기 있고, 경로 삭제와 부모 정리는 아래 유틸리티에 남습니다.

원본 테스트는 `unset` 호출 여부를 mock으로 확인하지만, 이 책의 실습은 가능한 한 공개 배열 동작에서 오류가 실제로 남거나 지워지는 결과를 확인합니다. 유틸리티를 호출했다는 사실과 최종 폼 상태가 맞다는 사실은 다르기 때문입니다. 내부 테스트는 구현 경계를, 실습은 독자가 사용하는 경계를 각각 보여 줍니다.

## 트리의 참조를 바꾸는 일도 상태 정책입니다

코어는 어떤 오류 변경 뒤에는 최상위 errors 객체를 펼쳐 새 객체를 만듭니다. 반면 dirty 트리는 내용이 같으면 기존 참조를 유지하려는 경로가 있습니다. 두 상태가 같은 중첩 유틸리티를 사용한다고 참조 정책까지 같은 것은 아닙니다. 구독과 비교가 관찰하는 표면에 맞춰 선택합니다.

원본 코어 테스트에는 한 필드가 이미 dirty인 채 여러 번 다른 값으로 바뀌어도 dirty 표시의 참조가 유지되는 사례가 있습니다. 실제 값은 계속 바뀌지만 dirty 트리는 같은 `{ name: true }` 의미를 유지합니다. 값 변화와 상태 표시 변화가 다른 사건이라는 것을 참조 수준에서도 드러냅니다.

반대로 필드가 기본값으로 돌아가거나 다른 가지가 바뀌면 dirty 표시도 바뀌어야 합니다. 참조 보존이 내용 갱신을 막는 이유가 되어서는 안 됩니다. 최적화의 기준은 “객체를 덜 만듭니다”가 아니라 “관찰할 의미가 같을 때 불필요한 변경을 만들지 않습니다”입니다.

이런 차이를 테스트할 때는 모든 객체 참조를 무조건 고정하지 않습니다. 공개 계약에서 필요한 값과 상태를 먼저 확인하고, 특정 참조 정책이 본문의 주제일 때만 그 관계를 검사합니다. 내부 구현의 이름이나 임시 객체까지 단언하면 같은 동작을 유지하는 수정도 불필요하게 막을 수 있습니다.

## 실습에서는 세 가지 주소 관계를 확인합니다

첫 사례는 이웃 필드입니다. 같은 부모 아래 두 이름 중 하나만 바꾸면 dirty 표시도 그 이름에만 생겨야 합니다. 둘째는 배열값 필드와 필드 배열입니다. 같은 배열 자료형이라도 등록 경계에 따라 boolean과 중첩 표시가 달라지는지 봅니다. 셋째는 부모 오류입니다. 행 전체 등록에서는 change가 부모 오류의 해제로 이어지고, 더 깊은 자식 등록에서는 탐색 경계 때문에 전체 검증이 필요할 수 있다는 차이를 확인합니다.

이 세 사례는 서로 다른 버그를 잡습니다. 이웃 상태를 함께 지우는 문제, 배열의 위치를 잘못 당기는 문제, 부모 오류를 남기는 문제입니다. 하나의 거대한 스냅샷보다 각 관계를 따로 설명하는 테스트가 실패 원인을 찾기 쉽습니다. 테스트 이름도 본문의 주장을 한국어 문장으로 적습니다.

중첩 상태는 눈으로 보면 복잡하지만, 한 번에 한 주소의 의미를 따라가면 읽을 수 있습니다. 현재값은 무엇이고 기본값은 무엇인지, 등록의 말단은 어디인지, 오류는 개별 입력의 실패인지 배열 전체의 실패인지 차례로 묻습니다. 이 질문이 정해지면 어떤 트리 모양이 맞는지 판단할 근거가 생깁니다.

부모 오류를 항상 자동으로 지운다고 일반화하지 않도록, 탐색이 멈추는 사례도 실행합니다. 자식 change와 전체 trigger의 결과가 다릅니다.

```ts
// =======================
// 예제 9.9: 등록 경계에서 멈추는 부모 오류 탐색
// labs/02-react-hook-form/09-nested-state/reading-state-trees.test.ts
// =======================
it('더 깊은 자식은 객체 등록 경계를 넘어 부모 오류를 자동으로 지우지 않습니다', async () => {
  type Values = { users: { name: string }[] }
  const form = createFormControl<Values>({
    defaultValues: { users: [{ name: '' }] },
    mode: 'onChange',
    resolver: (values): ResolverResult<Values> => values.users[0].name
      ? { values, errors: {} }
      : { values: {}, errors: { users: { type: 'group', message: 'a name is required' } } },
  })
  const field = form.register('users.0.name')
  await form.trigger()

  await field.onChange({ target: { name: 'users.0.name', value: 'Ada' }, type: 'change' })

  expect(form.getErrors('users')).toMatchObject({ type: 'group' })
  expect(await form.trigger()).toBe(true)
  expect(form.getErrors()).toEqual({})
})
```

## 정리하면

- dirty 트리는 값의 복사본이 아니라 차이가 있는 주소의 표시입니다.
- 배열값 필드와 반복 행 배열은 등록 경계에 따라 다른 dirty 모양을 가질 수 있습니다.
- 객체 키를 지우는 것과 배열 위치를 비우는 것은 다른 작업입니다.
- 부모 오류 탐색은 오류 트리뿐 아니라 등록 경계도 함께 봅니다.
- 배열 항목 오류가 없어져도 root 오류가 있으면 배열 오류를 남깁니다.

제가 이 코드에서 배운 점은 중첩 상태의 모양이 데이터 타입만으로 결정되지 않는다는 것입니다. 같은 배열도 편집 단위와 오류의 범위가 다르면 다른 표시가 필요합니다. 다음 장에서는 이런 주소를 실행 전에 검사하는 타입을 읽겠습니다. 런타임의 경로 문자열을 타입스크립트가 어떤 집합으로 표현하는지 살펴볼 차례입니다.
