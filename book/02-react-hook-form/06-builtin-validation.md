# 6장. 검증 규칙을 오류 데이터로 바꾼다

이 장의 질문은 “여러 검증 규칙을 한 필드에 붙였을 때 어떤 오류를 어떤 순서로 돌려줄 것인가”다. 검증(validation)은 true나 false를 계산하는 함수 하나로 끝나지 않는다. 빈 값의 의미, 메시지의 저장 위치, 규칙의 우선순위, 여러 실패의 수집, 비동기 결과를 함께 설계해야 한다.

## 오류는 문자열 하나보다 많은 정보다

이메일 입력에 required와 pattern을 붙인다고 하자. 빈 값에서는 “필수 입력”을 보여 주고, 내용은 있지만 형식이 틀리면 “이메일 형식”을 보여 주고 싶다. 화면이 문자열만 받으면 어느 규칙이 실패했는지 알기 어렵다. 오류의 종류와 메시지를 분리하면 UI가 종류에 따라 아이콘이나 도움말을 다르게 표시할 수도 있다.

미니 구현의 `FieldError`는 `type`, `message`, 선택적인 `types`를 가진다. `type`은 대표 실패 규칙이고, `types`는 모든 실패를 수집할 때 규칙별 결과를 담는다. DOM ref는 넣지 않는다. 포커스는 별도 등록 맵에서 찾기 때문이다. 원본은 오류에 ref를 함께 넣는 경로가 있으므로 오류 객체의 정확한 전체 모양은 같지 않다.

검증기는 오류를 계산하고, 코어는 그 오류를 errors 트리의 올바른 경로에 넣는다. 검증기 안에서 React 상태를 갱신하지 않는다. 이 경계를 지키면 같은 규칙을 제출, blur, 수동 trigger에서 재사용할 수 있고, 언제 검증할지의 정책을 다음 장으로 분리할 수 있다.

## 규칙의 값과 메시지를 먼저 정규화한다

`minLength: 3`과 `minLength: { value: 3, message: '세 글자 이상' }`은 같은 조건에 다른 메시지 정보를 더한 표현이다. 각 검증 분기에서 두 모양을 반복해서 처리하면 규칙이 늘어날수록 코드가 지저분해진다. 입구에서 `{ value, message }`로 정규화(normalization)하면 조건 비교 부분을 단순하게 유지할 수 있다.

원본 [`src/logic/getValueAndMessage.ts` L1-L12](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getValueAndMessage.ts#L1-L12)는 객체형 규칙과 원시 규칙을 구분한다. 정규식도 객체라는 점 때문에 RegExp를 규칙 포장 객체로 잘못 해석하지 않도록 한다.

`labs/02-react-hook-form/mini/validation.ts`

```ts
function normalize<T>(rule: Rule<T> | undefined): { value: T | undefined; message: string } {
  return rule && typeof rule === 'object' && 'value' in rule
    ? rule : { value: rule as T | undefined, message: '' }
}
```

미니 구현은 `value` 속성의 존재로 포장 객체를 구분한다. 타입 계약이 허용하는 규칙 입력만 받으므로 임의의 외부 객체 검증까지 이 함수에 추가하지 않는다. Zod 같은 외부 스키마는 다음 별도 어댑터에서 연결한다.

required의 문자열은 특별하다. 문자열 자체가 조건값이 아니라 메시지로 쓰인다. 비어 있지 않은 문자열이면 required를 활성화하고 그 문자열을 메시지로 사용한다. 다른 규칙의 문자열을 무조건 같은 방식으로 해석하면 안 된다. min/max의 문자열은 날짜나 숫자 경계값일 수 있다.

## 빈 값은 규칙마다 다르게 관여한다

필수 여부와 형식 검증을 분리해야 선택 입력을 만들 수 있다. 필수가 아닌 빈 이메일에 pattern 오류를 띄우면 사용자는 값을 넣지 않아도 되는지 알 수 없다. 따라서 빈 값에서 범위, 길이, pattern을 건너뛰고 required가 그 비어 있음을 판단하도록 하는 정책이 필요하다.

미니 구현에서 빈 값은 null, undefined, 빈 문자열, 길이 0인 배열이다. required는 false boolean도 실패로 본다. 숫자 0은 빈 값이 아니므로 required를 통과할 수 있다. `if (!value)`만 사용하면 0까지 실패시키는 흔한 오류가 생긴다.

원본 [`src/logic/validateField.ts` L42-L128](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/validateField.ts#L42-L128)는 이보다 풍부한 정보를 사용한다. 등록 여부와 disabled 필드를 먼저 확인하고, 실제 HTMLElement의 빈 문자열, 파일 입력, valueAsNumber, 라디오·체크박스의 유효 선택 상태를 고려한다.

특히 숫자 input의 빈 문자열은 저장 단계에서 NaN이 될 수 있다. 저장값만 보면 사용자가 칸을 비운 것인지 숫자가 아닌 문자열을 넣은 것인지 구분하기 어렵다. 원본은 ref의 값과 입력 종류를 함께 읽는다. 미니 검증기는 DOM을 받지 않으므로 이 세부 의미를 완전히 재현하지 않는다. 이는 버그를 숨기는 말이 아니라 명시한 지원 경계다.

등록된 필드가 비활성화되었을 때 검증하지 않는 원본 분기도 같은 맥락이다. 규칙 객체가 존재한다는 이유만으로 항상 실행하는 것은 아니다. 우리의 순수 검증 함수는 값과 규칙만 받으며, 폼 전체의 등록 수명과 disabled 정책은 제한적으로만 다룬다.

## 규칙의 순서와 첫 오류

미니 검증기는 required, min/max, 길이, pattern, 사용자 validate 순으로 실행한다. 첫 오류만 필요한 모드에서는 실패를 발견하자마자 반환한다. 이 순서는 UI에서 어떤 메시지를 먼저 보여 줄지 결정하므로 관찰 가능한 계약이다.

원본 [`validateField.ts` L100-L286](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/validateField.ts#L100-L286)에서도 규칙별 실패와 조기 반환이 반복된다. 단순히 규칙들을 객체 키 순서대로 순회하는 구조가 아니다. built-in 규칙의 우선순위가 함수 구조에 들어 있다.

동시에 `criteriaMode: 'all'`이면 첫 실패에서 멈추지 않아야 한다. 대표 오류와 전체 오류 모음을 분리하면 이 요구를 표현하기 쉽다. 대표 type과 message는 첫 실패를 유지하고, `types`에 뒤 실패를 더한다.

`labs/02-react-hook-form/mini/validation.ts`

```ts
  function fail(type: string, message = '') {
    error ??= { type, message }
    if (criteriaMode === 'all') {
      error.types = { ...error.types, [type]: message || true }
    }
    return criteriaMode !== 'all'
  }
```

반환하는 boolean은 검증 성공 여부가 아니라 “지금 조기 반환할 것인가”다. 호출부에서 `if (fail(...)) { return error }`로 사용한다. 작은 함수라도 반환값의 의미를 분명히 해야 이중 부정이나 잘못된 조건을 피할 수 있다.

원본 [`src/logic/appendErrors.ts` L7-L22](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/appendErrors.ts#L7-L22)는 기존 오류와 types를 합친다. 메시지가 빈 문자열일 때 true를 넣어 “메시지가 없지만 실패했다”는 사실을 유지한다. 빈 메시지를 성공으로 오해하면 안 된다.

## 수치와 날짜 범위

min/max는 단순 숫자 비교처럼 보이지만 입력의 종류를 고려해야 한다. `'10'`과 `'2'`를 문자열 순서로 비교하면 숫자의 크기와 다르다. 원본은 숫자로 해석 가능한 값에서는 숫자 비교를 하고, 날짜나 time/week 입력에서는 별도 분기를 사용한다.

미니 구현은 숫자로 해석 가능한 값이면 Number로 비교하고, 그렇지 않으면 Date의 timestamp를 비교한다. `max`를 먼저 검사하고 실패하지 않은 경우 `min`을 확인한다. 값이 비어 있으면 범위 검사를 하지 않는다.

이 축소 구현은 time과 week input의 원본 분기를 제공하지 않는다. 원본 [`validateField.ts` L131-L203](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/validateField.ts#L131-L203)는 time 문자열을 날짜와 연결해 비교하고 week는 형식에 맞는 비교를 한다. 입력 종류를 무시한 일반 Date 파싱이 이 모든 경우를 대신한다고 설명해서는 안 된다.

또한 파싱에 실패한 Date나 NaN을 범위 규칙만으로 모두 거부하려 하지 않는다. 데이터가 어떤 타입이어야 하는지 검증하는 책임과 최소·최대 조건을 검사하는 책임을 구분해야 한다. 더 엄격한 타입과 변환 계약이 필요하면 리졸버 스키마에 두는 선택도 있다.

## 문자열 길이와 pattern

길이 검사는 문자열의 length를 사용한다. 이 길이가 사용자에게 보이는 글자 수와 항상 같은 것은 아니다. 미니 구현은 JavaScript 문자열 길이를 기준으로 하며, 문자소 단위 길이 검증까지 추가하지 않는다. 그런 요구가 있으면 사용자 validate에서 명시적으로 구현하는 편이 낫다.

원본의 길이 분기는 일반 문자열과 필드 배열 상황을 구분한다. 배열 값이라고 해서 모든 배열이 자동으로 필드 배열 검증의 맥락을 가지는 것은 아니다. 미니 검증기는 DOM과 필드 배열 등록 정보를 받지 않으므로 문자열과 배열의 length를 같은 경로로 처리한다. 이 부분은 의도적으로 원본보다 넓은 단순 계약이다.

pattern은 문자열에서만 실행하고, 빈 값에서는 건너뛴다. 미니는 `value.match(pattern.value)`를 사용한다. 원본도 정규식 여부를 확인하고 match 결과를 검사한다. RegExp를 규칙 포장 객체로 오해하지 않도록 정규화 단계가 먼저 필요했던 이유를 다시 확인할 수 있다.

여러 실패를 수집하는 테스트에서는 짧고 숫자가 아닌 문자열에 minLength, pattern, custom validate를 함께 붙인다. 대표 type은 minLength이고, types에는 세 실패가 모두 들어 있어야 한다. 이것은 각 규칙이 개별적으로 작동한다는 것보다 더 강한 통합 계약이다.

## 사용자 validate와 반환값

사용자 함수는 필드 값과 전체 폼 값을 받는다. 비밀번호 확인처럼 다른 필드와 비교하는 검증을 할 수 있다. 미니의 `Validator`도 두 인수를 받는다. 다만 다른 필드가 바뀔 때 이 필드를 자동으로 다시 검증하는 의존성 등록까지 구현한 것은 아니다. 계산이 다른 값을 읽는 것과 재실행 조건을 등록하는 것은 별도 문제다.

원본 [`src/logic/getValidateError.ts` L6-L22](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getValidateError.ts#L6-L22)는 문자열, 문자열 배열, false를 오류로 해석한다. true나 undefined는 오류를 만들지 않는다. 빈 문자열도 문자열이므로 실패이되 메시지가 비어 있는 경우가 된다.

문자열 배열을 돌려주면 원본의 대표 message가 그 배열을 그대로 표시하는 것은 아니다. 이 함수는 문자열일 때만 message를 문자열로 두고 나머지 오류 결과에서는 빈 메시지를 만든다. 반환 타입에 배열이 있다는 이유만으로 화면이 자동으로 여러 메시지를 나열한다고 가정하지 않는다.

validate에는 함수 하나뿐 아니라 이름 붙인 함수 객체를 전달할 수 있다. `available`, `notReserved`처럼 이름을 붙이면 실패 type도 그 이름이 된다. firstError 모드에서는 앞 실패 뒤의 검증을 건너뛰고, all 모드에서는 뒤의 함수도 실행한다.

## async를 별도 문법으로 만들지 않는다

검증기는 사용자 함수의 결과를 `await`한다. 동기 함수가 boolean을 반환해도 await는 그 값을 처리할 수 있고, 비동기 함수가 프로미스를 반환하면 완료를 기다린다. 검증 함수 타입을 동기와 비동기로 완전히 나누지 않아도 된다.

`labs/02-react-hook-form/mini/validation.ts`

```ts
  const validators = typeof rules.validate === 'function' ? { validate: rules.validate } : rules.validate
  for (const [name, validator] of Object.entries(validators ?? {})) {
    const result = await validator(value, values)
    if (result === false || typeof result === 'string' || (Array.isArray(result) && result.every((item) => typeof item === 'string'))) {
      if (fail(name, typeof result === 'string' ? result : '')) { return error }
    }
  }
```

여기서는 이름 붙인 검증을 순서대로 기다린다. 모두를 `Promise.all`로 동시에 실행하면 firstError에서 뒤 검증을 아예 실행하지 않는 계약이 달라진다. 병렬화가 더 빨라 보이더라도 부수효과와 서버 요청 수, 대표 오류 순서를 바꾸므로 기계적으로 적용하면 안 된다.

검증 프로미스가 reject되면 그것은 false를 반환한 검증 실패와 다르다. 미니 코어는 오류를 일반 필드 오류로 바꾸어 숨기지 않고 전파하며, finally에서 validating을 정리한다. 네트워크 실패를 사용자 입력 오류로 표시할지 별도 제출 오류로 표시할지는 제품에서 결정할 정책이다.

## 원본과 비교하는 방법

`validation.test.ts`는 필수, min, max, 길이, pattern의 대표 type을 표 형태 테스트로 검사한다. 비동기 테스트는 테스트가 소유한 프로미스를 만들어 검증을 시작한 뒤 resolve한다. 실제 시간이나 서버 응답 순서에 의존하지 않는다.

특히 all 모드 테스트는 원본 `validateField`에 실제 input ref와 같은 값을 넘겨 비교한다. 원본 결과의 ref는 미니 오류에 없으므로 type, message, types를 비교 대상으로 뽑는다. 차이를 무시하는 것이 아니라 공통으로 약속한 결과 필드를 명확히 지정하는 것이다.

원본 [`src/__tests__/logic/validateField.test.tsx` L8-L178](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/__tests__/logic/validateField.test.tsx#L8-L178)는 required의 여러 표현과 ref 상태를 검사한다. 이 테스트를 보면 `required: true`, 문자열 메시지, `{ value, message }`가 같은 기능의 여러 입력 형태라는 점을 구체적으로 확인할 수 있다.

## 하나의 값이 규칙 목록을 통과하는 과정

필드값이 한 글자 `a`이고 minLength, 숫자 pattern, 사용자 금지어 검증이 있다고 하자. required가 없으므로 첫 단계에서는 오류가 생기지 않는다. 값은 비어 있지 않으므로 길이 검사가 실행된다. 최소 길이에 못 미치면 minLength 오류가 만들어진다.

firstError에서는 여기서 반환하므로 pattern과 사용자 검증은 실행되지 않는다. all에서는 대표 오류를 유지한 채 pattern도 검사한다. 숫자가 아니므로 두 번째 실패가 types에 추가된다. 마지막 사용자 함수가 실패 문자열을 반환하면 그 이름의 항목도 추가된다.

중요한 것은 all이 규칙의 순서를 제거하는 옵션이 아니라는 점이다. 대표 오류와 실행 순서는 여전히 존재한다. 모든 결과를 모으더라도 어떤 검증이 앞인지에 따라 대표 메시지가 달라질 수 있다. 메시지 우선순위가 중요한 화면에서는 이 계약을 테스트해야 한다.

빈 문자열을 같은 규칙에 넣으면 다른 경로를 따른다. 길이와 pattern은 생략되지만 사용자 validate는 실행될 수 있다. 사용자 검증은 선택 입력을 허용하려면 빈 값에 대해 직접 성공을 반환해야 할 수 있다. 내장 규칙이 빈 값을 건너뛴다는 사실을 사용자 함수에도 자동으로 적용하면 안 된다.

required를 추가한 빈 문자열에서는 firstError가 필수 오류에서 멈춘다. all은 필수 오류를 기록한 뒤에도 사용자 검증으로 갈 수 있다. 따라서 서버 요청을 하는 사용자 검증을 all과 결합할 때는 빈 값이나 선행 조건 실패에서 불필요한 요청이 생기지 않도록 함수 자체의 조건을 설계할 수 있다.

## 검증 결과와 오류 표시를 분리한다

검증기가 errors를 만들었다고 UI가 즉시 그것을 보여 주어야 하는 것은 아니다. 화면은 touched나 제출 여부를 함께 보고 메시지 표시 시점을 정할 수 있다. 반대로 오류가 화면에 아직 보이지 않는다고 검증이 실행되지 않았다는 뜻도 아니다.

이 구분이 없으면 화면 조건을 검증 함수 안에 넣기 쉽다. “아직 blur하지 않았으니 성공”처럼 반환하면 실제 유효성 계산과 표시 정책이 섞인다. 규칙 함수는 주어진 값의 결과를 계산하고, 시점 정책은 호출 여부를 정하며, UI는 표시 조건을 정하도록 나누면 같은 검증기를 여러 화면에서 사용할 수 있다.

메시지 번역도 비슷하다. error.type을 기준으로 화면에서 메시지를 정할지, 규칙에 이미 번역된 message를 넣을지는 애플리케이션 선택이다. 미니 오류 구조는 둘을 분리할 자리를 제공하지만 특정 국제화 방식까지 정하지 않는다.

오류가 없는 경우 undefined를 반환하는 것도 이 경계의 일부다. 빈 객체나 빈 문자열을 성공값으로 섞으면 코어가 무엇을 삭제해야 하는지 모호해진다. 검증기의 성공 표현을 하나로 정하고 코어에서 해당 오류 경로를 unset하도록 연결한다.

## 비동기 함수의 비용을 다루는 위치

사용자 validate가 async이면 입력마다 요청이 발생할 수 있다. 이를 줄이기 위해 검증 함수 내부에 임의의 sleep을 넣는 것은 호출 정책을 명확하게 만들지 못한다. onBlur를 선택하거나 별도의 지연 실행 정책을 두는 등 “언제 요청할 것인가”를 먼저 정해야 한다.

결과를 늦게 표시하는 것과 요청 자체를 늦게 시작하는 것도 다르다. 원본의 delayError 같은 이름을 볼 때 무엇을 지연하는지 소스 호출 위치를 확인해야 한다. 이 실습은 지연 정책을 제공하지 않으며, 비동기 결과 적용 순서만 실행 번호로 통제한다.

취소 가능한 요청이라면 이전 요청을 실제로 취소할 수도 있지만, 취소 여부와 결과를 적용하지 않는 판단은 별개다. 요청이 이미 완료되었거나 취소를 지원하지 않을 수도 있으므로 오래된 결과를 버리는 조건은 여전히 필요하다. 코어의 revision 검사가 이런 의미를 갖는다.

검증을 많이 실행하는 것이 더 정확하다고 단정할 수도 없다. 오래된 결과가 새 상태를 덮는 구조라면 요청 수가 많을수록 잘못된 표시 가능성도 커진다. 정확성은 적절한 입력 스냅샷과 적용 권한, 명확한 오류 계약에서 나온다.

## 경계값을 먼저 넣어 규칙을 점검한다

min과 max를 테스트할 때 경계보다 작은 값과 큰 값만 넣으면 비교 연산자의 실수를 놓칠 수 있다. 경계와 정확히 같은 값이 성공해야 하는지 확인해야 한다. 길이도 최소 길이 바로 아래, 같은 길이, 바로 위의 사례를 생각하면 규칙의 포함 관계가 분명해진다.

빈 값은 별도 경계다. required가 없는 빈 문자열에서 minLength와 pattern을 건너뛰는 계약을 검사하지 않으면 “선택 입력인데 오류가 뜬다”는 회귀가 생길 수 있다. false와 0의 차이도 required에서 중요한 경계다. 단순 truthy 검사로 구현하면 두 값을 함께 거부하게 된다.

정규식과 메시지를 가진 객체 규칙을 각각 테스트하는 이유는 정규화 단계가 잘못되어도 단순 숫자 규칙은 통과할 수 있기 때문이다. pattern 자체가 객체라는 점과 `{ value: pattern, message }`라는 포장 객체가 다르다는 점을 실제 입력으로 확인해야 한다.

사용자 validate 객체에서는 첫 함수가 성공하는 경우와 실패하는 경우를 나누어야 한다. 첫 함수가 항상 실패하는 테스트만 있으면 뒤 함수가 호출되는 정상 경로를 확인하지 못한다. all 모드에서는 뒤 함수의 결과가 types에 누적되는지도 확인한다.

메시지가 빈 문자열인 실패도 테스트 대상으로 생각할 수 있다. 화면 텍스트가 비어 있다고 오류가 없는 것은 아니다. type이나 types의 true 표시가 남아야 실패 의미가 유지된다. 오류 존재 판단을 message의 truthiness 하나로 구현하면 이런 실패를 놓친다.

이런 경계 사례를 모두 큰 React 화면에서 재현할 필요는 없다. 순수 validateField 테스트는 입력과 오류 결과를 짧게 비교하고, DOM 연결 테스트는 실제 ref가 필요한 의미만 다룬다. 테스트 층을 나누면 실패 원인이 규칙 계산인지 이벤트 연결인지 쉽게 구분된다.

단, 순수 함수 테스트만 있다고 통합을 생략할 수는 없다. valueAsNumber로 저장된 숫자가 검증기에 전달되는지, async 오류가 코어 errors에 반영되는지, 성공 후 이전 오류가 제거되는지는 코어와 React 경계의 책임이다. 4장과 7장, 8장의 테스트가 이 책임을 나누어 확인한다.

## 원본과의 차이

- 미니 검증기는 DOM ref, mount, disabled 목록을 받지 않는다. 저장값 중심의 축소된 검증기다.
- native validation의 `setCustomValidity`와 `reportValidity`를 호출하지 않는다.
- time/week 비교와 숫자 빈 입력의 DOM 기반 판정은 구현하지 않는다.
- 일반 배열의 길이도 검사한다. 원본의 필드 배열 맥락 구분과 같지 않다.
- 반환 오류에는 DOM ref가 없다. 초점 이동은 등록 맵을 통해 따로 처리한다.

## 정리와 연습

검증기는 규칙을 실행하는 순서와 실패를 표현하는 정책을 함께 가진다. 값과 메시지를 정규화하고, 빈 값을 먼저 구분하고, 대표 오류와 전체 오류를 나누면 각 분기의 의미가 드러난다. 동기와 비동기 사용자 검증도 같은 결과 계약으로 연결할 수 있다.

1. false, 빈 문자열, undefined를 반환하는 세 validator를 비교하라. 해답 방향은 truthy 검사 대신 반환 타입과 값을 구분하는 것이다.
2. firstError에서 두 번째 async validator가 호출되지 않는지 카운터로 검사하라. 해답 방향은 결과만 비교하지 말고 실행 여부를 관찰하는 것이다.
3. 다른 필드 값을 읽는 비밀번호 확인 검증을 추가하라. 해답 방향은 두 번째 인수와, 다른 필드 변경 시 재검증 요청의 분리다.
4. 사용자에게 보이는 글자 수를 기준으로 한 길이 검증을 validate로 추가하라. 해답 방향은 기본 length 계약을 바꾸지 않고 별도의 규칙을 만드는 것이다.
