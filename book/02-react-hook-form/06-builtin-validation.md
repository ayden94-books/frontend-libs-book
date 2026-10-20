# 6장. 검증은 false를 반환하는 일보다 큽니다

빈 입력에 필수 규칙과 최소 길이를 함께 붙이면 오류는 몇 개여야 할까요? 비밀번호에 여러 규칙이 있다면 첫 실패만 보여 주는 편이 나을까요, 실패한 조건을 전부 보여 주는 편이 나을까요? 저는 검증 코드를 읽을 때 조건식보다 이런 반환 정책이 더 중요하다는 것을 자주 느낍니다. 같은 값을 검사해도 결과를 어떻게 모으느냐에 따라 화면이 받는 정보가 달라지기 때문입니다.

React Hook Form의 내장 필드 검증은 `src/logic/validateField.ts`에 모여 있습니다. 파일은 필수 여부, 범위, 길이, 패턴, 사용자 검증 순으로 내려갑니다. 그러나 조건을 차례대로 실행하는 것만으로 끝나지 않습니다. 입력 종류별 빈 값, 오류 메시지의 정규화, 여러 실패의 누적, 네이티브 오류 표시가 같은 흐름에 들어 있습니다. 이번 장에서는 그 경계를 나누어 읽겠습니다.

## 검증 대상은 값 하나보다 많은 정보입니다

함수는 등록된 필드, 비활성화된 이름 집합, 전체 폼 값, 모든 규칙을 검사할지 여부를 받습니다. DOM 참조와 규칙은 `field._f`에서 꺼내고 실제 입력값은 전체 값 트리에서 이름으로 찾습니다. 필드 메타데이터와 값 저장소가 다른 이유가 검증에서도 드러납니다. 같은 문자열이라도 어떤 입력에서 왔고 어떤 규칙을 가졌는지에 따라 해석이 달라집니다.

```ts
// =======================
// 예제 6.1: 마운트와 비활성화 상태를 확인 (src/logic/validateField.ts 57~61행)
// =======================
  const inputValue: NativeFieldValue = get(formValues, name);
  if (!mount || disabledFieldNames.has(name)) {
    return {};
  }
  const inputRef: HTMLInputElement = refs ? refs[0] : (ref as HTMLInputElement);
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/validateField.ts#L57-L61)

마운트되지 않았거나 disabled 집합에 있는 이름은 빈 오류 객체를 반환합니다. 값이 저장되어 있다는 사실만으로 모든 필드를 검사하지 않습니다. 화면에서 잠시 사라져 값은 남아 있는 필드와 현재 검사할 필드를 구분할 수 있습니다. 이때 빈 객체는 해당 필드 검증에서 새 오류가 없다는 결과이지, 폼 전체의 기존 오류를 모두 지우라는 명령은 아닙니다.

그룹 입력에서는 첫 참조를 `inputRef`로 사용합니다. 필수 오류의 참조와 네이티브 유효성 표시 등에 실제 입력 요소가 필요하기 때문입니다. 대표 `ref`가 종류와 이름만 담는 그룹 메타데이터일 수 있다는 사실을 앞 장에서 봤습니다. 검증은 값의 계산뿐 아니라 오류를 어느 입력과 연결할지도 준비합니다.

이 함수는 리액트 상태를 직접 갱신하지 않습니다. 반환된 오류를 코어가 오류 트리에 배치하고 알립니다. 그렇지만 완전히 부수 효과 없는 순수 함수라고 부를 수도 없습니다. 네이티브 검증 옵션을 켜면 DOM의 `setCustomValidity`와 `reportValidity`를 호출합니다. 테스트 경계를 정할 때 이 선택적 부수 효과를 구분해야 합니다.

## 빈 값은 입력 종류마다 다릅니다

```ts
// =======================
// 예제 6.2: 빈 값과 오류 누적 함수 준비 (src/logic/validateField.ts 77~93행)
// =======================
  const error: InternalFieldErrors = {};
  const isRadio = isRadioInput(ref);
  const isCheckBox = isCheckBoxInput(ref);
  const isRadioOrCheckbox = isRadio || isCheckBox;
  const isEmpty =
    ((valueAsNumber || isFileInput(ref)) &&
      isUndefined(ref.value) &&
      isUndefined(inputValue)) ||
    (isHTMLElement(ref) && ref.value === '' && !_c) ||
    inputValue === '' ||
    (Array.isArray(inputValue) && !inputValue.length);
  const appendErrorsCurry = appendErrors.bind(
    null,
    name,
    validateAllFieldCriteria,
    error,
  );
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/validateField.ts#L77-L93)

`isEmpty`는 단순한 `!inputValue`가 아닙니다. 숫자 변환이나 파일 입력에서 값이 없는 경우, 실제 입력 DOM의 빈 문자열, 저장된 빈 문자열, 빈 배열을 각각 확인합니다. 숫자 0을 빈 값으로 처리하지 않으면서 입력하지 않은 상태를 표현하려면 이런 구분이 필요합니다.

특히 DOM 값이 빈 문자열인 조건에는 `!_c`가 붙어 있습니다. 뒤에서 읽을 제어 컴포넌트 연결은 이 표시를 사용합니다. 제어 입력에서는 코어가 가진 값과 DOM 참조에 보이는 값의 관계가 일반 비제어 입력과 다를 수 있으므로, DOM의 빈 문자열만으로 값의 부재를 판단하지 않는 경계입니다. 내부 표시 하나도 다른 연결 방식과 함께 읽어야 의미가 보입니다.

체크박스와 라디오는 이 `isEmpty`만으로 끝나지 않습니다. required 분기에서 앞 장의 `getCheckboxValue`와 `getRadioValue`가 반환하는 선택 유효성을 봅니다. 선택된 값이 없는 상태를 각 입력 종류에 맞게 해석하는 것입니다. 텍스트의 빈 문자열과 라디오의 null을 무리하게 같은 자료형으로 바꾸지 않습니다.

`appendErrorsCurry`는 현재 이름, 전체 규칙 수집 여부, 현재 오류 객체를 미리 묶습니다. 뒤의 각 규칙은 자기 종류와 메시지만 전달하면 됩니다. 모든 규칙이 전체 폼의 오류 구조를 다시 이해할 필요는 없습니다. 누적 정책을 작은 함수 하나에 모아 두고 개별 검증 분기는 실패 조건에 집중합니다.

## 규칙값과 메시지를 한 모양으로 맞춥니다

```ts
// =======================
// 예제 6.3: 짧은 규칙과 메시지 포함 규칙의 정규화 (src/logic/getValueAndMessage.ts 5~11행)
// =======================
export default (validationData?: ValidationRule) =>
  isObject(validationData) && !isRegex(validationData)
    ? validationData
    : {
        value: validationData,
        message: '',
      };
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getValueAndMessage.ts#L5-L11)

`minLength: 3`과 `minLength: { value: 3, message: '세 글자 이상' }`은 같은 제한을 다른 형태로 전달합니다. 원본은 객체 형태라면 그대로 쓰고, 단순 값이라면 `value`와 빈 메시지를 가진 객체로 감쌉니다. 이후 규칙 코드는 두 입력 형식을 매번 분기하지 않아도 됩니다.

정규식은 객체이지만 예외입니다. `pattern: /.../`을 이미 정규화된 규칙 객체라고 취급하면 `value`를 찾을 수 없습니다. 그래서 `isRegex`를 제외합니다. “객체면 설정 객체입니다”라는 판별은 실제 입력에 객체값 자체가 들어올 때 불충분하다는 것을 보여 줍니다.

required 문자열은 `validateField`에서 별도로 정규화합니다. 비어 있지 않은 메시지 문자열을 전달하면 규칙을 켜면서 그 문자열을 오류 메시지로 사용합니다. 이 편의 표기와 일반적인 숫자·정규식 규칙의 정규화가 같은 함수 하나로 모두 처리되는 것은 아닙니다. 입력 형식이 비슷해 보여도 각 규칙의 의미가 다르기 때문입니다.

이 단계에서 메시지가 없다는 사실은 검증이 없다는 뜻이 아닙니다. `required: true`나 `minLength: 3`도 오류 종류를 만들 수 있습니다. 화면이 메시지 문자열의 truthiness만으로 오류 유무를 판단하면 메시지 없는 실패를 놓칩니다. 오류 객체의 존재와 메시지의 내용은 별도 정보입니다.

## required가 먼저 실행되는 까닭

```ts
// =======================
// 예제 6.4: 필수 규칙과 첫 오류 반환 (src/logic/validateField.ts 110~135행)
// =======================
  if (
    isFieldArray
      ? !Array.isArray(inputValue) || !inputValue.length
      : required &&
        ((!isRadioOrCheckbox && (isEmpty || isNullOrUndefined(inputValue))) ||
          (isBoolean(inputValue) && !inputValue) ||
          (isCheckBox && !getCheckboxValue(refs).isValid) ||
          (isRadio && !getRadioValue(refs).isValid))
  ) {
    const { value, message } = isString(required)
      ? { value: !!required, message: required }
      : getValueAndMessage(required);

    if (value) {
      error[name] = {
        type: INPUT_VALIDATION_RULES.required,
        message,
        ref: inputRef,
        ...appendErrorsCurry(INPUT_VALIDATION_RULES.required, message),
      };
      if (!validateAllFieldCriteria) {
        setCustomValidity(message);
        return error;
      }
    }
  }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/validateField.ts#L110-L135)

required는 빈 값과 null 또는 undefined, false인 boolean, 선택되지 않은 그룹 입력을 다룹니다. 배열 루트라면 배열 여부와 길이를 먼저 봅니다. 그다음 실제 required 규칙값이 켜져 있는지 확인해 오류를 만듭니다. 단순히 값이 빈 배열이라는 이유만으로 모든 필드 배열이 필수라는 뜻은 아닙니다. 오류 생성 조건의 안쪽 규칙값까지 읽어야 합니다.

오류에는 `type`, `message`, `ref`가 들어갑니다. 여기에 필요하면 누적된 `types`가 더해집니다. 오류 문자열 하나만 반환하지 않는 이유는 화면 표시 외에도 규칙 종류를 구분하고 입력으로 포커스를 옮겨야 하기 때문입니다. 오류 데이터는 검증과 UI 사이의 계약입니다.

모든 규칙을 수집하지 않는다면 여기서 바로 반환합니다. 빈 필드에 대해 길이와 패턴까지 계속 검사할 필요가 없습니다. 첫 오류 정책은 단지 마지막에 배열에서 첫 항목을 고르는 방식이 아니라, 뒤의 작업 자체를 중단하는 방식입니다. 사용자 검증이 비동기라면 수행할 작업량에도 차이가 생깁니다.

그렇다고 `criteriaMode: 'all'`이면 모든 규칙이 무조건 실패 결과를 내는 것은 아닙니다. 뒤의 길이와 패턴 분기는 `!isEmpty`를 조건으로 갖습니다. 빈 선택 필드에 최소 길이만 주었다고 required와 같은 의미가 되지 않습니다. 모든 오류 수집은 적용 가능한 규칙의 실패를 모으는 정책이지, 규칙의 적용 조건을 없애는 정책이 아닙니다.

실습은 이 차이를 별도 사례로 확인합니다. 빈 문자열에 `minLength`만 둔 필드는 통과하고, required를 더하면 실패해야 합니다. 검증 규칙을 API 문서의 이름만 보고 조합하는 대신, 각 규칙이 어떤 값 영역에서 실행되는지 확인하는 것입니다.

## 범위 비교는 숫자 하나의 문제가 아닙니다

`min`과 `max`는 빈 값이 아닐 때 실행됩니다. 먼저 숫자로 비교할 수 있는 값인지 확인하고, DOM의 `valueAsNumber` 또는 입력값의 숫자 변환 결과를 사용합니다. 숫자 0도 실제 값이므로 null이나 undefined와 다른 조건으로 다룹니다. 숫자로 보이지 않는 값은 날짜·시간 쪽 분기로 이어집니다.

날짜 비교에서는 `valueAsDate`가 있으면 사용하고, 아니면 입력값에서 날짜를 만듭니다. 시간 입력은 같은 날의 시간으로 변환해 비교하고, 주 입력은 문자열 비교를 사용하는 별도 분기가 있습니다. “최솟값보다 작은가”라는 한 문장 뒤에 입력 종류별 해석이 숨어 있습니다. 폼 검증기가 HTML 입력의 모델과 연결되어 있다는 증거입니다.

이 분기들을 일반적인 데이터 검증 엔진처럼 확대해서 읽을 필요는 없습니다. 브라우저 입력을 다루는 내장 규칙의 범위에서 선택한 해석입니다. 서버 DTO나 도메인 객체의 복잡한 범위 규칙을 공유하려면 다음 리졸버 장의 스키마 경계가 더 적합할 수 있습니다. 내부 규칙과 외부 스키마는 같은 문제를 완전히 같은 방식으로 해결하지 않습니다.

범위 초과가 발견되면 `getMinMaxMessage`가 어느 종류의 실패인지 정합니다. 최대와 최소 조건을 검사하는 방식과 대표 메시지 선택은 일관되어야 합니다. 서로 모순된 제한을 동시에 주는 구성까지 좋은 사용자 경험으로 자동 변환해 주지는 않습니다. 규칙의 유효한 조합을 정하는 책임도 호출자에게 있습니다.

## 길이는 문자열과 필드 배열에서 읽습니다

```ts
// =======================
// 예제 6.5: 길이 규칙의 적용 대상과 경계 비교 (src/logic/validateField.ts 197~222행)
// =======================
  if (
    (maxLength || minLength) &&
    !isEmpty &&
    (isString(inputValue) || (isFieldArray && Array.isArray(inputValue)))
  ) {
    const maxLengthOutput = getValueAndMessage(maxLength);
    const minLengthOutput = getValueAndMessage(minLength);
    const exceedMax =
      !isNullOrUndefined(maxLengthOutput.value) &&
      inputValue.length > +maxLengthOutput.value;
    const exceedMin =
      !isNullOrUndefined(minLengthOutput.value) &&
      inputValue.length < +minLengthOutput.value;

    if (exceedMax || exceedMin) {
      getMinMaxMessage(
        exceedMax,
        maxLengthOutput.message,
        minLengthOutput.message,
      );
      if (!validateAllFieldCriteria) {
        setCustomValidity(error[name]!.message);
        return error;
      }
    }
  }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/validateField.ts#L197-L222)

길이 검사는 값이 비어 있지 않고, 문자열이거나 필드 배열인 배열일 때 수행합니다. 임의의 객체에 `length` 속성이 있다고 모두 길이 필드로 취급하지 않습니다. 입력의 의미를 알고 있는 분기입니다. 일반적인 숫자값에 `minLength`를 붙이는 것으로 숫자의 자릿수를 검사할 수 있다고 기대하면 안 됩니다.

비교는 최소보다 작거나 최대보다 큰 경우의 실패입니다. 경계값 자체는 허용됩니다. 테스트에서는 길이가 정확히 제한과 같은 문자열, 하나 짧은 문자열을 구분하면 규칙의 포함 관계를 확인할 수 있습니다. 흔한 정상값 하나와 실패값 하나만 고르면 경계 연산자가 잘못되어도 놓칠 수 있습니다.

이 길이는 자바스크립트 문자열의 `length`입니다. 화면에서 사람이 한 글자로 느끼는 단위와 모든 경우에 같다고 보장하지 않습니다. 원본은 별도의 문자 분할 알고리즘을 사용하지 않습니다. 제품에서 사용자 인식 글자 수를 요구한다면 사용자 검증에서 그 계약을 명시해야 합니다. 이 소스에 없는 국제화 정책을 함수 이름에 덧붙이지 않아야 합니다.

필드 배열의 길이 검사는 배열 루트 규칙으로 동작합니다. 개별 행의 문자열 길이와 배열의 행 개수는 서로 다른 경로의 규칙입니다. 같은 `minLength` 이름을 사용하더라도 어느 필드에 등록했는지에 따라 읽는 값이 달라집니다. 마지막 장에서 배열 루트 오류가 일반 행 오류와 다른 위치에 들어가는 이유까지 이어서 보겠습니다.

## 패턴 오류도 빈 값은 건너뜁니다

패턴 분기는 규칙이 있고 값이 비어 있지 않으며 문자열일 때 실행됩니다. 정규식인지 확인한 뒤 문자열의 `match` 결과로 실패를 판단합니다. 따라서 pattern은 입력이 존재한다는 조건을 대신하지 않습니다. 이메일 형식과 필수 여부를 별도 규칙으로 두는 이유가 여기에 있습니다.

정규식 자체가 전달된 경우와 메시지를 포함한 객체의 `value`에 정규식이 들어 있는 경우는 앞서 본 `getValueAndMessage`를 통해 같은 모양이 됩니다. 실패하면 `pattern`이라는 종류와 메시지를 만들고, 첫 오류 정책이면 즉시 반환합니다. 앞선 길이 규칙이 먼저 실패했다면 패턴까지 도달하지 않을 수 있습니다.

이 순서를 실습에서는 짧으면서 숫자가 아닌 문자열로 확인합니다. `minLength`와 숫자 패턴을 함께 등록하면 첫 오류 모드에서는 길이 오류 하나를 받고, 전체 수집 모드에서는 두 종류가 `types`에 모입니다. 규칙 선언 객체에 어떤 순서로 속성을 적었는지보다 `validateField`의 실행 순서가 우선한다는 점도 확인할 수 있습니다.

## 사용자 검증은 전체 폼 값도 받습니다

```ts
// =======================
// 예제 6.6: 사용자 검증 함수의 실행과 결과 변환 (src/logic/validateField.ts 241~258행)
// =======================
  if (validate) {
    if (isFunction(validate)) {
      const result = await validate(inputValue, formValues);
      const validateError = getValidateError(result, inputRef);

      if (validateError) {
        error[name] = {
          ...validateError,
          ...appendErrorsCurry(
            INPUT_VALIDATION_RULES.validate,
            validateError.message,
          ),
        };
        if (!validateAllFieldCriteria) {
          setCustomValidity(validateError.message);
          return error;
        }
      }
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/validateField.ts#L241-L258)

사용자 함수에는 현재 필드값과 전체 폼 값이 함께 전달됩니다. 비밀번호 확인처럼 다른 필드와 비교하는 규칙을 표현할 수 있습니다. 함수 결과는 `await`하므로 동기 반환과 프로미스 반환이 같은 흐름에 들어옵니다. 함수가 비동기라고 별도의 필드 API를 사용할 필요는 없습니다.

하지만 전체 폼 값을 받을 수 있다는 사실이 다른 필드가 바뀔 때 이 검증이 자동으로 항상 다시 실행된다는 뜻은 아닙니다. 어떤 사건에서 어떤 이름을 검증할지는 코어가 결정하고, 필요하면 의존성이나 명시적인 `trigger`를 사용합니다. 검증 함수가 읽을 수 있는 데이터와 검증 스케줄의 범위는 별개입니다. 다음 장에서 시점 정책을 따로 읽는 이유입니다.

```ts
// =======================
// 예제 6.7: 사용자 반환값을 오류로 해석 (src/logic/getValidateError.ts 5~21행)
// =======================
export default function getValidateError(
  result: ValidateResult,
  ref: Ref,
  type = 'validate',
): FieldError | void {
  if (
    isString(result) ||
    (Array.isArray(result) && result.every(isString)) ||
    (isBoolean(result) && !result)
  ) {
    return {
      type,
      message: isString(result) ? result : '',
      ref,
    };
  }
}
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getValidateError.ts#L5-L21)

문자열, 문자열 배열, false는 실패로 해석합니다. 문자열은 메시지가 되고, false처럼 메시지가 없는 실패는 빈 문자열 메시지를 갖습니다. `undefined`와 true는 오류를 만들지 않습니다. 일반적인 truthy/falsy 규칙보다 구체적인 반환 계약이므로, 검증 함수가 무심코 반환한 값이 어떤 의미가 되는지 확인해야 합니다.

특히 빈 문자열도 문자열이므로 오류 결과가 될 수 있습니다. “메시지가 비었으니 성공입니다”라는 해석은 이 함수와 다릅니다. 실패 여부와 표시할 문구를 나누어야 하는 이유가 다시 드러납니다. 문자열 배열은 실패로 인식되지만 대표 `message`는 문자열일 때만 그대로 들어갑니다. 배열의 모든 메시지를 화면에 어떻게 보여 줄지는 별도 데이터 경로를 확인해야 합니다.

사용자 함수가 예외를 던지는 경우는 false를 반환하는 경우와 같지 않습니다. 이 함수 주변에는 모든 예외를 필드 오류로 바꾸는 catch가 없습니다. 검증 실패와 실행 실패는 다른 흐름입니다. 네트워크 요청을 포함한 검증을 작성한다면 어떤 실패를 사용자 오류 문자열로 돌릴지 호출자 코드에서 정해야 합니다.

## 이름 붙인 검증들은 순서대로 실행됩니다

`validate`에 객체를 전달하면 각 키가 오류 종류의 이름이 됩니다. 원본은 `for...in`으로 순회하면서 각 함수를 `await`합니다. 모든 함수를 한 번에 `Promise.all`로 실행하는 구조가 아닙니다. 첫 오류 정책에서는 앞선 실패가 나오면 나머지 검증을 중단할 수 있어야 하기 때문입니다.

전체 수집 모드에서는 뒤의 검증도 계속 실행하고 오류를 누적합니다. 따라서 규칙 수와 비동기 작업의 순서가 비용에 영향을 줍니다. 빠른 로컬 검사 뒤에 느린 검사를 배치하면 첫 오류 모드에서 불필요한 요청을 줄일 수 있지만, 이 선택은 실제 규칙의 의미와 함께 판단해야 합니다. 단순히 함수 목록이라는 이유만으로 병렬 작업이라고 생각하면 안 됩니다.

검증 함수들은 같은 현재값과 전체 폼 값을 받습니다. 앞 검증의 변환 결과를 다음 검증에 넘기는 파이프라인은 아닙니다. 값 변환은 앞 장의 수집 단계나 다음 장의 resolver 출력 계약에서 별도로 다룹니다. 검증 함수에서 원본 값을 제자리 수정하는 식으로 다음 검증에 영향을 주면 이 읽기 모델이 흐려집니다.

실습에서는 두 개의 이름 붙인 함수를 사용하고, 첫 함수가 실패했을 때 두 번째 함수의 호출 여부를 비교합니다. 반환된 오류만 보면 우연히 같은 결과가 나와도 실행 정책이 달라질 수 있으므로 콜백 실행 순서도 필요한 범위에서 확인합니다. 시간 지연을 넣지 않고 프로미스 반환을 직접 기다리면 결정적으로 검증할 수 있습니다.

## criteriaMode는 오류의 자료구조를 바꿉니다

```ts
// =======================
// 예제 6.8: 대표 오류를 보존하며 types를 누적 (src/logic/appendErrors.ts 7~22행)
// =======================
export default (
  name: InternalFieldName,
  validateAllFieldCriteria: boolean,
  errors: InternalFieldErrors,
  type: string,
  message: ValidateResult,
) =>
  validateAllFieldCriteria
    ? {
        ...errors[name],
        types: {
          ...(errors[name] && errors[name]!.types ? errors[name]!.types : {}),
          [type]: message || true,
        },
      }
    : {};
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/appendErrors.ts#L7-L22)

전체 수집이 아니면 빈 객체를 반환합니다. 전체 수집이면 기존 오류를 펼치고 `types`에 이번 규칙을 추가합니다. 이 함수가 반환한 객체를 각 규칙의 오류 뒤에 펼치므로, 이미 존재하는 대표 오류의 정보가 보존되는 경우가 생깁니다. 객체 전개 순서를 읽지 않고 “마지막 오류가 대표입니다”라고 결론 내리면 틀릴 수 있습니다.

`types`의 값은 메시지가 있으면 메시지이고, 없으면 true입니다. 따라서 화면은 문자열만 있다고 가정해서는 안 됩니다. 규칙이 실패했다는 표시와 사람이 읽을 문장을 함께 담을 수 있는 형태입니다. 메시지가 없는 required도 types 안에서는 실패한 규칙으로 남을 수 있습니다.

`criteriaMode: 'all'`은 폼의 모든 필드를 검사하라는 의미도 아닙니다. 어느 필드를 검증할지는 `trigger`나 이벤트 처리의 대상 이름이 정합니다. 이 옵션은 한 필드에서 여러 규칙의 실패를 수집할지 정합니다. 필드 범위와 규칙 수집 범위를 분리하면 이름이 비슷한 옵션을 혼동하지 않을 수 있습니다.

원본 테스트는 실행 중 `criteriaMode`를 바꾸는 사례도 확인합니다. firstError에서 all로 바꾸면 다음 검증에 여러 종류가 모이고, 다시 firstError로 바꾸면 `types` 목록이 사라집니다. 이 옵션은 생성 시점에만 고정된 상수가 아니라 코어 옵션 갱신에서 다시 계산됩니다. 오래 살아 있는 코어가 새 정책을 반영하는 또 하나의 예입니다.

## 검증 결과가 오류 트리에 들어가는 곳

`validateField`는 `error[name]` 형태의 결과를 만듭니다. 중첩 이름이더라도 이 단계의 결과 키는 해당 이름을 나타냅니다. 코어의 `executeBuiltInValidation`이 그 결과를 받아 실제 `_formState.errors`의 중첩 경로에 `set`하거나 `unset`합니다. 검증 계산과 오류 저장 구조를 나누어 둔 것입니다.

코어에는 유효한지만 확인하는 모드도 있습니다. 이 경우 오류 트리 전체를 갱신하는 대신 첫 실패에서 멈춰 boolean을 얻을 수 있습니다. 오류 메시지를 새로 보여 주는 일과 제출 가능 여부를 계산하는 일은 같은 규칙을 쓰더라도 필요한 출력이 다릅니다. 모든 검증이 반드시 같은 알림과 UI 변화를 낳는다고 보면 안 됩니다.

비동기 결과를 기다린 뒤에는 reset 번호를 확인합니다. 이전 폼 기준에서 시작된 결과가 새 기준을 덮지 않아야 하기 때문입니다. 이 보호는 `validateField` 자체가 아니라 그 결과를 적용하는 코어에 있습니다. 계산 함수가 결과의 최신성까지 모두 알아야 하는 구조를 피하고, 상태를 적용할 권한이 있는 쪽에서 판단합니다.

같은 입력과 규칙으로 criteriaMode만 바꿉니다. 대표 오류는 유지하면서 types의 수집 여부가 달라지는지 실제 패키지로 확인합니다.

```ts
// =======================
// 예제 6.9: 첫 오류와 전체 오류 수집
// labs/02-react-hook-form/06-validation/reading-validation.test.ts
// =======================
it.each(['firstError', 'all'] as const)('criteriaMode %s는 첫 오류와 전체 오류 수집을 구분합니다', async (criteriaMode) => {
  const form = createFormControl({ defaultValues: { name: 'ab' }, criteriaMode })
  form.register('name', {
    minLength: { value: 3, message: 'short' },
    pattern: { value: /^\d+$/, message: 'digits' },
  })

  expect(await form.trigger('name')).toBe(false)

  const error = form.getFieldState('name').error
  expect(error).toMatchObject({ type: 'minLength', message: 'short' })
  expect(error?.types).toEqual(criteriaMode === 'all' ? { minLength: 'short', pattern: 'digits' } : undefined)
})
```

## 정리하면

- 내장 검증은 입력 종류와 마운트·disabled 상태를 함께 고려합니다.
- required와 길이·패턴은 적용 조건이 다르며, 빈 선택값을 같은 방식으로 처리하지 않습니다.
- 사용자 검증은 현재값과 전체 폼 값을 받고, 반환값을 정해진 오류 계약으로 바꿉니다.
- `criteriaMode`는 필드 범위가 아니라 한 필드의 실패 수집 방식을 정합니다.
- 오류 계산, 중첩 트리 반영, 오래된 비동기 결과의 차단은 서로 다른 위치에서 수행됩니다.

제가 이 파일에서 배운 점은 검증기의 출력이 boolean보다 훨씬 풍부하다는 것입니다. 실패한 규칙, 메시지, 입력 참조, 누적 정책을 나누어야 화면이 필요한 정보를 잃지 않습니다. 다음 장에서는 같은 검증기를 언제 실행할지 읽겠습니다. 검사할 수 있다는 사실과 지금 검사해야 한다는 결정은 같지 않습니다.
