# 5장. 원래 값으로 돌아왔는데 만진 흔적은 남습니다

이름을 `Ada`에서 `Grace`로 고쳤다가 다시 `Ada`로 되돌려 봅시다. 사용자는 분명 입력을 했지만 저장할 차이는 없어졌습니다. 이때 폼은 수정된 상태일까요? 저는 dirty를 변경 이벤트의 기록처럼 생각했을 때 이 질문에 자꾸 모순된 답을 하게 됐습니다. 원본은 이벤트 횟수를 세지 않습니다. 현재값과 기본값의 관계를 봅니다.

그래서 기본값은 첫 화면에 넣고 잊어버릴 데이터가 아닙니다. 폼이 살아 있는 동안 계속 비교할 기준입니다. 이 장에서는 그 기준을 지키는 복제와 깊은 비교를 읽고, `reset`과 `resetField`가 값뿐 아니라 기준과 상태까지 어떻게 바꾸는지 따라가겠습니다.

## dirty는 과거가 아니라 현재의 차이입니다

```ts
// =======================
// 예제 5.1: 폼 전체의 수정 여부 계산 (src/logic/createFormControl.ts 949~952행)
// =======================
  const _getDirty: GetIsDirty = (name, data) => (
    name && data && set(_formValues, name, data),
    !deepEqual(_state.mount ? _formValues : _defaultValues, _defaultValues)
  );
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L949-L952)

`_getDirty`의 중심은 현재값과 기본값의 깊은 비교입니다. 마운트 전에는 기본값을 기준으로 읽고, 사용이 시작된 뒤에는 `_formValues`를 비교합니다. 같은 내용을 가진 새 객체가 들어왔다고 반드시 dirty인 것은 아닙니다. 반대로 같은 필드의 값이 초기 기준과 다르면 사용자가 여러 번 입력하지 않았더라도 차이가 있습니다.

**수정 여부(dirty state)**와 **상호작용 흔적(touched state)**은 이 때문에 나뉩니다. dirty는 현재 기준과의 관계이고, touched는 입력을 떠나는 등의 상호작용에서 표시됩니다. 값을 되돌리는 일은 dirty를 없앨 수 있지만 사용자가 그 필드를 다뤘다는 사실까지 없애지는 않습니다. 초기화가 두 상태에 별도 보존 옵션을 제공하는 이유도 여기에 있습니다.

이 함수 앞부분에는 이름과 데이터가 있으면 값을 쓰는 표현식도 있습니다. 배열 연산처럼 특정 경로의 새 값을 반영하면서 전체 차이를 확인하는 호출에서 사용할 수 있습니다. 따라서 내부 함수를 순수한 비교 함수라고만 설명하면 정확하지 않습니다. 공개 API의 동작을 읽을 때 내부 도우미의 이름만 보고 부수 효과 유무를 추측하지 않는 것이 좋습니다.

실습에서는 실제 코어에 dirty 구독을 먼저 설치합니다. 그 뒤 이름을 바꾸면서 `shouldDirty: true`를 전달하고, 다시 기본 이름을 넣습니다. 마지막 값이 원래와 같으면 전체 수정 여부가 꺼지는지 확인합니다. 단순히 한 번 `setValue`를 호출했다는 사실만 기록하는 구현이라면 이 테스트를 통과할 수 없습니다.

## 비교 기준을 지키려면 복제가 먼저입니다

```ts
// =======================
// 예제 5.2: 원시값과 날짜, 브라우저 객체의 복제 경계 (src/utils/cloneObject.ts 3~18행)
// =======================
export default function cloneObject<T>(data: T): T {
  if (data === null || typeof data !== 'object') {
    return data;
  }

  if (data instanceof Date) {
    return new Date(data) as T;
  }

  const isBlobInstance = typeof Blob !== 'undefined' && data instanceof Blob;
  const isFileListInstance =
    typeof FileList !== 'undefined' && data instanceof FileList;

  if (isWeb && (isBlobInstance || isFileListInstance)) {
    return data;
  }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/cloneObject.ts#L3-L18)

`cloneObject`는 모든 값을 무조건 재귀 순회하지 않습니다. `null`이나 객체가 아닌 값은 그대로 반환하고, 날짜는 새 `Date`로 만듭니다. 웹 환경의 `Blob`과 `FileList`는 그대로 둡니다. 함수 이름이 복제라고 해서 모든 종류의 자바스크립트 값을 독립된 객체로 만든다고 읽으면 안 됩니다.

날짜를 따로 다루는 이유는 값의 의미가 열거 가능한 속성에 들어 있지 않기 때문입니다. 빈 객체를 만들고 키만 복사하면 시간 정보가 사라집니다. 반면 파일과 같은 브라우저 객체를 일반 객체처럼 재귀 복제하는 것도 원래 계약을 보존하지 못합니다. 원본은 폼에서 다루는 값 종류에 맞춰 복제와 공유의 경계를 정합니다.

```ts
// =======================
// 예제 5.3: 배열 길이와 프로토타입을 보존하는 복제 (src/utils/cloneObject.ts 20~36행)
// =======================
  const isArray = Array.isArray(data);
  const prototype = Object.getPrototypeOf(data);

  if (!isArray && prototype && (data as object).constructor !== Object) {
    return data;
  }

  const copy = isArray ? new Array(data.length) : Object.create(prototype);

  for (const key in data) {
    if (Object.prototype.hasOwnProperty.call(data, key)) {
      copy[key] = cloneObject(data[key]);
    }
  }

  return copy;
}
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/cloneObject.ts#L20-L36)

배열이 아니고, 프로토타입이 있으며, 일반 `Object` 생성자가 아닌 경우에는 원래 값을 반환합니다. 클래스 인스턴스를 속성만 복사한 불완전한 객체로 바꾸지 않으려는 경계입니다. 사용자 정의 객체까지 항상 깊게 복제된다고 기대하면 기준값과 현재값 사이의 공유를 놓칠 수 있습니다. 폼의 기본 데이터는 단순한 값 구조로 준비하는 편이 추적하기 쉽습니다.

일반 객체는 원래 프로토타입을 가진 새 객체로 만듭니다. 따라서 null 프로토타입 객체도 그대로 공유하지 않고 별도의 복사본으로 만들 수 있습니다. 원본의 코어 테스트에는 이런 기본값이 현재값과 공유되지 않는지 확인하는 사례가 있습니다. 단순한 `{ ...data }`와 달리 프로토타입도 고려한 복제입니다.

배열은 먼저 원래 길이로 생성합니다. 그리고 실제 소유 키만 재귀 복사합니다. 이 순서 덕분에 뒤쪽 빈 슬롯이 있어도 길이가 사라지지 않고, 빈 슬롯을 명시적인 `undefined` 원소로 전부 채우지도 않습니다. `cloneObject.sparse.test.ts`는 값이 하나도 대입되지 않은 배열과 중간 일부만 대입된 배열을 모두 검사합니다.

이 차이는 중첩 오류와 필드 배열을 다루는 라이브러리에서 작지 않습니다. 앞 장의 `unset`은 배열 원소를 앞으로 당기지 않고 지웁니다. 복제 과정이 배열의 빈 슬롯과 길이를 임의로 바꾸면, 삭제에서 지키려던 위치 정보가 다른 단계에서 손실될 수 있습니다. 유틸리티 하나의 계약이 다른 유틸리티의 전제를 이어받습니다.

또한 `for...in` 안에서는 직접 소유한 키만 복사합니다. 상속된 열거 속성을 폼 데이터로 끌어오지 않도록 하는 조건입니다. 다만 이 구현은 심벌과 비열거 속성, 속성 기술자까지 완전하게 복제하는 도구는 아닙니다. 폼 값의 트리를 다루는 함수라는 범위 안에서 읽어야 합니다.

## deepEqual은 JSON 문자열 비교가 아닙니다

```ts
// =======================
// 예제 5.4: 빠른 동일성 검사와 원시값·날짜 비교 (src/utils/deepEqual.ts 9~25행)
// =======================
export default function deepEqual(
  object1: unknown,
  object2: unknown,
  isErrorObject = false,
  visited = new WeakMap<object, WeakSet<object>>(),
) {
  if (object1 === object2) {
    return true;
  }

  if (isPrimitive(object1) || isPrimitive(object2)) {
    return Object.is(object1, object2);
  }

  if (isDateObject(object1) && isDateObject(object2)) {
    return Object.is(object1.getTime(), object2.getTime());
  }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/deepEqual.ts#L9-L25)

가장 먼저 `===`로 같은 값이나 참조를 확인합니다. 그다음 원시값은 `Object.is`로 비교합니다. 따라서 `NaN`끼리도 같다고 판단할 수 있습니다. 다만 맨 앞의 `===`가 이미 0과 -0을 같다고 반환하므로, 이 함수 전체가 모든 위치에서 `Object.is`와 같은 규칙을 쓴다고 말하면 안 됩니다. 조건의 순서가 최종 의미를 정합니다.

날짜는 시간값을 비교합니다. 서로 다른 날짜 객체라도 같은 시간을 나타내면 같을 수 있습니다. 잘못된 날짜의 시간값은 `NaN`이고, 여기에도 `Object.is`를 사용하므로 두 잘못된 날짜를 같은 값으로 판단하는 사례가 있습니다. 원본 테스트는 이 경계를 직접 확인합니다. 값의 유효성과 비교상 동일성은 서로 다른 질문입니다.

문자열로 직렬화한 결과를 비교하지 않는 이유도 생각해 볼 수 있습니다. JSON 변환은 `undefined`나 날짜, 배열의 빈 슬롯을 다른 형태로 바꿉니다. 폼이 보관한 자료의 의미를 먼저 바꾼 뒤 비교하면 원래 값의 차이를 잃을 수 있습니다. 원본은 키와 값을 직접 순회하면서 비교 정책을 명시합니다.

```ts
// =======================
// 예제 5.5: 키와 객체 종류를 확인하는 단계 (src/utils/deepEqual.ts 27~43행)
// =======================
  const keys1 = Object.keys(object1);
  const keys2 = Object.keys(object2);

  if (keys1.length !== keys2.length) {
    return false;
  }

  if (
    isEmptyObjectWithCustomPrototype(object1, keys1) ||
    isEmptyObjectWithCustomPrototype(object2, keys2)
  ) {
    return Object.is(object1, object2);
  }

  if (!keys1.length && Array.isArray(object1) !== Array.isArray(object2)) {
    return false;
  }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/deepEqual.ts#L27-L43)

키 개수가 다르면 바로 실패합니다. 하지만 키가 모두 비어 있다고 모든 객체를 같은 것으로 보지는 않습니다. 일반 객체가 아닌 빈 객체에는 참조 비교를 사용하고, 비어 있는 배열과 비어 있는 객체도 구분합니다. 키가 없다는 사실만으로 객체의 의미까지 같다고 볼 수 없기 때문입니다.

반대로 키가 있는 배열과 숫자 키를 가진 일반 객체의 비교에서는 예상과 다른 결과가 나올 수 있습니다. 원본 테스트에는 희소 배열과 같은 숫자 키를 가진 객체를 같다고 판단하는 사례가 있습니다. 이 함수는 모든 값에 대해 생성자와 프로토타입을 엄격히 일치시키는 범용 동등성 정의가 아닙니다. 폼의 구조적 값을 비교하는 데 선택한 규칙을 읽어야 합니다.

배열 길이 역시 `Object.keys`에 나타나는 열거 키는 아닙니다. 따라서 복제 함수가 길이를 보존한다는 사실과 깊은 비교가 길이를 모든 경우에 별도로 비교한다는 주장은 다릅니다. 두 유틸리티가 같은 데이터를 다루더라도 목적이 다릅니다. 하나는 구조를 복사하고 다른 하나는 선택된 관찰 기준으로 차이를 판정합니다.

## 순환을 막을 때는 객체 하나가 아니라 쌍을 기억합니다

```ts
// =======================
// 예제 5.6: 이미 비교한 두 객체의 조합을 기록 (src/utils/deepEqual.ts 45~57행)
// =======================
  const visitedPairs = visited.get(object1);

  if (visitedPairs && visitedPairs.has(object2)) {
    return true;
  }

  if (visitedPairs) {
    visitedPairs.add(object2);
  } else {
    const ws = new WeakSet();
    ws.add(object2);
    visited.set(object1, ws);
  }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/deepEqual.ts#L45-L57)

방문 기록은 `WeakMap<object, WeakSet<object>>`입니다. 왼쪽 객체를 한 번 방문했다는 사실만 기록하지 않고, 그 왼쪽 객체를 어떤 오른쪽 객체와 비교했는지 함께 기억합니다. 공유 참조가 있는 구조에서 왼쪽 객체 하나를 여러 오른쪽 객체와 비교해야 할 수 있기 때문입니다.

예를 들어 왼쪽의 두 속성이 같은 객체를 가리키고, 오른쪽의 두 속성은 내용이 다른 별도 객체를 가리킨다고 합시다. 왼쪽 객체를 처음 봤다는 표시만으로 다음 비교를 건너뛰면 두 번째 차이를 놓칩니다. 원본 테스트는 이런 공유 참조 조합을 검사합니다. 순환을 끊는 장치가 정상적인 반복 비교까지 지워 버리지 않도록 방문 단위를 고른 것입니다.

다만 깊은 비교가 순환 구조를 처리한다고 해서 폼의 모든 연산이 순환값을 지원한다는 뜻은 아닙니다. 방금 읽은 `cloneObject`에는 같은 방문 쌍 기록이 없습니다. 비교 함수 하나의 보장을 저장, 초기화, 제출까지 확대하면 안 됩니다. 라이브러리의 데이터 계약은 그 값을 통과시키는 모든 경로의 교집합으로 생각해야 합니다.

오류 비교에서는 또 다른 옵션이 있습니다. `isErrorObject`가 켜졌을 때 순회 중 `ref` 값 비교를 건너뜁니다. 오류의 종류와 메시지가 그대로인데 DOM 참조 변화만으로 오류 화면을 계속 갱신하지 않으려는 용도입니다. 같은 깊은 비교 함수를 쓰더라도 무엇을 같은 것으로 볼지는 호출 맥락에서 달라집니다.

## dirty는 필드 하나에서 시작해 전체로 이어집니다

```ts
// =======================
// 예제 5.7: 현재 필드 비교와 폼 전체 dirty의 연결 (src/logic/createFormControl.ts 577~592행)
// =======================
    // an explicit programmatic update (e.g. setValue with shouldDirty: true)
    // opts into dirty tracking even when the form is disabled
    if (!_options.disabled || shouldDirty === true) {
      if (!isBlurEvent || shouldDirty) {
        const isCurrentFieldPristine = deepEqual(
          get(_defaultValues, name),
          fieldValue,
        );

        if (_isTracked('isDirty')) {
          isPreviousDirty = _formState.isDirty;

          _formState.isDirty = output.isDirty =
            !isCurrentFieldPristine || _getDirty();
          shouldUpdateField = isPreviousDirty !== output.isDirty;
        }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L577-L592)

필드값과 같은 경로의 기본값을 먼저 비교합니다. 현재 필드가 다르면 폼 전체도 다르므로, `!isCurrentFieldPristine`에서 바로 true를 얻을 수 있습니다. 현재 필드가 기본값과 같아졌다고 해서 폼 전체가 깨끗한 것은 아니므로 그때는 `_getDirty`가 필요합니다. 다른 필드에 변경이 남아 있을 수 있기 때문입니다.

이 순서는 흔한 입력 경로의 비용을 줄입니다. 이미 어떤 필드를 기본값과 다르게 입력하는 중이라면 매번 전체 폼의 깊은 비교를 할 필요가 줄어듭니다. 원본 코어 테스트도 폼이 dirty인 동안 모든 변경마다 전체 dirty 트리를 다시 계산하지 않는지를 확인합니다. 최적화가 상태의 의미를 바꾸는 대신, 결론을 빨리 낼 수 있는 경우를 먼저 둡니다.

하지만 계산 조건에는 구독 여부가 들어 있습니다. `_isTracked('isDirty')`가 켜져 있어야 전체 플래그 갱신을 수행하는 경로입니다. 실습에서 상태를 관찰하려면 공개 구독 또는 훅의 상태 읽기를 먼저 준비해야 합니다. 아무도 읽지 않는 파생 상태를 내부 필드에서 직접 꺼내 검사하는 테스트는 라이브러리의 지연 계산 정책과 충돌할 수 있습니다.

프로그램 변경에서는 `shouldDirty`가 별도의 선택입니다. 값을 넣는 일과 사용자 수정으로 표시할지를 분리하기 때문입니다. 원본 주석은 비활성화된 폼에서도 명시적으로 `shouldDirty: true`를 준 프로그램 변경은 dirty 추적에 참여한다고 설명합니다. 비활성화는 모든 메서드를 무조건 no-op으로 만드는 스위치가 아닙니다.

`dirtyFields`는 경로별 차이를 표현하고 `isDirty`는 폼 전체의 차이를 표현합니다. 둘이 비슷해 보여도 보존 옵션과 계산 시점 때문에 항상 같은 문장으로 설명할 수는 없습니다. 특히 reset에서 dirty 표시를 남기는 선택을 했다면 값은 바뀌었어도 이전 표시를 잠시 유지할 수 있습니다. 상태 이름만 보고 매 순간 새로운 전체 비교 결과라고 가정하지 않아야 합니다.

## resetField는 그 필드의 기준도 바꿀 수 있습니다

```ts
// =======================
// 예제 5.8: 등록된 필드의 값과 기본값 초기화 (src/logic/createFormControl.ts 2043~2055행)
// =======================
  const resetField: UseFormResetField<TFieldValues> = (name, options = {}) => {
    if (get(_fields, name)) {
      unset(_formState.validatingFields, name);

      if (isUndefined(options.defaultValue)) {
        setValue(name, cloneObject(get(_defaultValues, name)));
      } else {
        setValue(
          name,
          options.defaultValue as Parameters<typeof setValue<typeof name>>[1],
        );
        set(_defaultValues, name, cloneObject(options.defaultValue));
      }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L2043-L2055)

첫 조건은 해당 이름의 등록 정보가 있는지입니다. `resetField`는 아무 경로에나 새 값을 넣는 일반 대입 함수가 아닙니다. 등록된 필드의 상태를 초기화하는 메서드입니다. 존재하지 않는 이름에 호출했다고 기본값 트리 전체가 자유롭게 확장되는 API로 읽으면 안 됩니다.

새 `defaultValue`가 없으면 기존 기본값을 복제해 현재값으로 넣습니다. 새 기본값이 있으면 현재값도 바꾸고 `_defaultValues`의 해당 경로도 바꿉니다. 따라서 한 번의 호출로 “이제부터 이 값을 원래 값으로 봅니다”라는 기준 변경이 일어날 수 있습니다. 단순한 `setValue`와 가장 큰 차이입니다.

조건은 truthiness가 아니라 `isUndefined`입니다. 빈 문자열, false, 0도 새 기본값으로 줄 수 있습니다. 초기화 코드에서 `if (defaultValue)`만 사용했다면 이런 값은 전달하지 않은 것과 구분되지 않았을 것입니다. 값의 부재와 비어 보이는 실제 값을 구분하는 원칙이 여기서도 이어집니다.

그다음 touched, dirty, error를 각 보존 옵션에 따라 지웁니다. 오류를 지울 때는 지연 오류 타이머도 취소하고 유효성을 다시 확인합니다. 단지 errors 트리에서 한 키를 지우는 것으로 끝나지 않습니다. 이미 예약된 오류 표시가 나중에 돌아와 초기화한 필드를 다시 오류로 만드는 일을 막아야 하기 때문입니다.

실습은 새 기본값으로 `resetField`한 뒤 다른 값을 넣고, 다시 인자 없이 그 필드를 초기화합니다. 마지막에 처음 폼을 만들 때의 값이 아니라 새 기본값으로 돌아오는지 확인합니다. 이것이 기준 변경을 관찰하는 가장 짧은 방법입니다. 내부 `_defaultValues`를 직접 읽지 않아도 공개 동작으로 의미를 확인할 수 있습니다.

## reset은 저장소 사이의 관계를 다시 정합니다

```ts
// =======================
// 예제 5.9: 전체 초기화의 시작과 기준값 교체 (src/logic/createFormControl.ts 2082~2097행)
// =======================
  const _reset: UseFormReset<TFieldValues> = (
    formValues,
    keepStateOptions = {},
  ) => {
    _resetCallId++;
    const updatedValues = formValues ? cloneObject(formValues) : _defaultValues;
    const cloneUpdatedValues = cloneObject(updatedValues);
    const isEmptyResetValues = isEmptyObject(formValues);
    const values = cloneUpdatedValues;
    const fieldRefs = _fields;

    Object.keys(delayErrorCallbacks).forEach(cancelDelayedError);

    if (!keepStateOptions.keepDefaultValues) {
      _defaultValues = updatedValues;
    }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L2082-L2097)

`_reset`은 맨 먼저 호출 번호를 증가시킵니다. 값만 바꾸는 함수라면 필요 없어 보이지만 비동기 검증을 생각하면 이유가 드러납니다. 이전 값으로 시작한 검증이 reset 이후에 끝날 수 있습니다. 검증 경로는 시작할 때의 reset 번호와 현재 번호를 비교해 오래된 결과가 새 폼에 반영되지 않도록 합니다. 초기화는 데이터뿐 아니라 진행 중인 작업의 기준도 바꿉니다.

전달받은 값은 복제하고, 현재값으로 사용할 복사본도 따로 준비합니다. `keepDefaultValues`가 없으면 새 값을 기본값으로 교체합니다. 즉 일반적인 `reset(newValues)`는 새 화면 값만 넣는 것이 아니라, 그 값을 새 비교 기준으로 받아들이는 동작입니다. 이후 같은 값을 유지하는 동안에는 그 자체가 수정으로 취급되지 않습니다.

반대로 `keepDefaultValues`를 켜면 최초 기준을 유지한 채 현재값을 바꿀 수 있습니다. 새 현재값이 옛 기준과 다르면 dirty가 될 수 있습니다. “reset을 했는데 왜 dirty일까요”라는 질문은 reset이라는 이름보다 보존한 기준이 무엇인지 보면 설명됩니다. 초기화 함수도 선택한 옵션에 따라 서로 다른 관계를 만듭니다.

지연 오류 콜백을 취소하는 위치도 기준 교체보다 앞에 있습니다. 새 값과 상태를 만들면서 이전 사건에서 예약한 표시가 끼어들지 않도록 합니다. 값, 타이머, 검증 번호는 자료형은 다르지만 모두 이전 폼 상태에 속하는 정보입니다. reset은 그 수명들을 함께 다루기 때문에 긴 함수가 됩니다.

## keepDirty와 keepDirtyValues는 다른 약속입니다

이름이 비슷하지만 보존하는 대상이 다릅니다. `keepDirty`는 dirty 표시를 보존하는 선택입니다. `keepDirtyValues`는 사용자가 수정한 필드의 현재값을 새 데이터로 덮지 않으려는 선택입니다. 표시를 남기는 것과 데이터를 남기는 것을 같은 것으로 취급하면 서버 갱신 뒤의 화면을 예측하기 어렵습니다.

후자의 분기에서는 등록된 이름과 dirty 경로들을 모아 검사합니다. dirty인 경로의 기존 값이 있으면 새 값 트리에 그 값을 유지하고, dirty가 아닌 경로에 새 값이 있으면 그 값을 반영합니다. 예를 들어 사용자가 이름을 고치는 동안 서버에서 지역 정보가 갱신되었다면 이름은 남기고 지역은 바꾸는 정책을 표현할 수 있습니다.

다만 이 정책이 모든 중첩 충돌을 자동으로 사용자의 의도대로 해결한다는 뜻은 아닙니다. 어떤 필드가 하나의 객체값으로 등록됐는지, 어떤 경로가 dirty로 표시됐는지에 따라 보존 단위가 달라집니다. dirty 트리의 의미를 다음 중첩 상태 장에서 자세히 읽는 이유입니다. 주소와 등록 경계가 초기화 정책에도 영향을 줍니다.

`keepValues`는 더 넓게 현재값 교체 자체를 건너뛰는 선택입니다. 그렇더라도 기본값 교체는 그보다 앞에서 별도로 일어날 수 있습니다. 현재값을 유지하면서 비교 기준을 새 서버값으로 바꾸면 차이 판정은 달라질 수 있습니다. 값을 고정했으니 dirty도 그대로라는 추론은 성립하지 않습니다.

이 옵션들은 모두 true로 켜면 안전해지는 보호 장치가 아닙니다. 화면에 어떤 새 데이터를 보여 줄지, 무엇을 저장할 변경으로 볼지에 대한 정책입니다. 테스트에서는 각 옵션을 하나씩 고립해서 이름과 지역의 최종값, dirty 표시를 확인하는 편이 해석하기 좋습니다. 거대한 옵션 조합 하나만 검사하면 어느 관계를 보존하려는지 드러나지 않습니다.

## 값 알림과 상태 알림도 순서가 있습니다

```ts
// =======================
// 예제 5.10: 초기화된 값을 배열과 일반 구독에 전달 (src/logic/createFormControl.ts 2165~2174행)
// =======================
      _subjects.array.next({
        values: { ...values },
      });

      _subjects.state.next({
        name: undefined,
        type: undefined,
        values: { ...values } as TFieldValues,
      });
    }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L2165-L2174)

새 값이 준비되면 배열 채널과 상태 채널에 전달합니다. 배열 훅은 행 목록과 식별자를 다시 맞춰야 하고, 일반 값 구독자는 새 현재값을 읽어야 합니다. reset은 하나의 값 대입보다 넓은 사건이므로 관련된 관찰자들에게 각자의 통로로 알려야 합니다.

상태 payload에는 이름과 이벤트 종류를 명시적으로 비웁니다. 직전에 바뀐 필드 하나의 맥락이 전체 초기화에 남아 있으면 안 되기 때문입니다. 2장에서 본 `_setFormState`가 이벤트 정보를 지속 상태에 섞지 않는 결정과 맞물립니다. 전체 변경은 특정 입력의 change 사건과 다른 범위를 갖습니다.

이후 이름 집합과 배열 작업 상태, stale dirty 표시를 다시 정리하고, 제출 횟수와 오류, touched 같은 상태를 보존 옵션에 맞춰 알립니다. 따라서 구독 콜백에서 보는 payload가 모두 같은 모양일 필요는 없습니다. 값이 바뀌었다는 알림과 폼 상태가 바뀌었다는 알림은 관련되어 있지만 서로 다른 정보를 전달합니다.

UI 코드를 작성할 때 reset 직후 모든 내부 객체가 같은 참조로 남을 것이라고 기대하면 안 됩니다. 코어는 필요에 따라 저장소를 교체하고, 반환된 control의 getter가 현재 저장소를 가리키게 합니다. 오래전에 꺼내 보관한 내부 객체를 계속 읽는 대신 공개 메서드와 구독을 통해 현재 상태를 받아야 합니다.

## 테스트는 기준을 바꾸고 다시 돌아오는 과정을 봅니다

이 장의 실제 패키지 테스트는 세 관계를 중심으로 구성합니다. 첫째, 기본값으로 전달한 중첩 객체가 이후 폼 변경 때문에 바뀌지 않아야 합니다. 둘째, 값을 고쳤다가 원래 값으로 되돌리면 dirty가 해제되어야 합니다. 셋째, 새 값으로 reset하면 이후의 되돌리기 기준도 새 값이어야 합니다. 세 경우 모두 내부 구현을 복제하지 않고 공개 메서드로 관찰합니다.

희소 배열 사례도 공개 `createFormControl`과 `reset`으로 확인합니다. 길이가 3이지만 대입한 원소가 없는 배열을 기본값으로 넣었을 때 길이와 소유 키가 보존되는지 봅니다. 단순한 깊은 동등성 단언만으로는 빈 슬롯과 길이의 차이를 놓칠 수 있으므로 각각의 성질을 검사합니다.

날짜 비교에서는 동일한 시간의 새 객체를 넣는 경우를 선택합니다. 참조가 달라졌다는 이유만으로 수정이라고 판단하지 않는지 확인할 수 있습니다. 이 테스트가 날짜의 모든 동작이나 임의 클래스 인스턴스까지 보장하지는 않습니다. 원본 코드가 따로 다룬 값 종류를 하나씩 확인하는 방식입니다.

원래 이름으로 돌아가는 사건을 실행하면 dirty와 touched의 차이가 드러납니다. 표시를 읽을 구독을 먼저 설치한 뒤 두 상태를 따로 확인합니다.

```ts
// =======================
// 예제 5.11: 되돌린 값과 남은 touched
// labs/02-react-hook-form/05-defaults/reading-defaults.test.ts
// =======================
it('기본값으로 돌아오면 dirty는 사라지고 touched는 남습니다', () => {
  const form = createFormControl({ defaultValues: { name: 'Ada' } })
  const states: (boolean | undefined)[] = []
  const stop = form.subscribe({
    formState: { isDirty: true, dirtyFields: true, touchedFields: true },
    callback: ({ isDirty }) => states.push(isDirty),
  })
  form.register('name')
  form.setValue('name', 'Grace', { shouldDirty: true, shouldTouch: true })

  form.setValue('name', 'Ada', { shouldDirty: true })

  expect(states.at(-1)).toBe(false)
  expect(form.getFieldState('name')).toMatchObject({ isDirty: false, isTouched: true })
  stop()
})
```

## 정리하면

- 기본값은 첫 표시값이면서 현재값과 비교할 기준입니다.
- 복제는 일반 객체와 배열을 분리하지만 모든 객체 종류를 깊게 복제하지는 않습니다.
- 깊은 비교는 날짜, NaN, 방문한 객체 쌍과 오류의 ref를 서로 다른 조건으로 다룹니다.
- `resetField`와 `reset`은 현재값뿐 아니라 이후 비교 기준도 바꿀 수 있습니다.
- 보존 옵션은 값, 기준, 상태 표시의 수명을 각각 선택합니다.

제가 이 코드에서 배운 점은 “되돌린다”는 말에도 기준이 필요하다는 것입니다. 어디로 돌아갈지와 어떤 흔적을 남길지를 분리하면 reset의 많은 옵션이 덜 임의적으로 보입니다. 다음 장에서는 이 값이 규칙에 맞는지 확인하는 `validateField`를 읽겠습니다. 값의 변환, 수정 여부, 유효성은 이어져 있지만 같은 판단은 아닙니다.
