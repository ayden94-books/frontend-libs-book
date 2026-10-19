# 7장. 검증할 수 있다는 것과 지금 검증해야 한다는 것

이 장의 질문은 “같은 입력값과 규칙이 있는데도 어떤 이벤트에서는 검증을 건너뛰는 이유가 무엇인가”다. 앞 장의 검증기는 언제 호출하든 오류를 계산할 수 있다. 그러나 실제 폼의 사용성은 호출 시점에 크게 영향을 받는다. 이 장에서는 mode, reValidateMode, touched, 제출 여부를 작은 상태 기계로 정리하고 실패 후 첫 오류 필드에 포커스를 옮긴다.

## 사용자가 아직 입력하지 않았을 때

필수 입력칸이 여러 개인 화면을 열자마자 모든 오류를 보여 줄 수도 있고, 한 번 제출할 때까지 기다릴 수도 있다. 두 화면은 같은 검증 규칙을 사용해도 다른 경험을 만든다. 규칙을 함수 안에 넣고 모든 change에서 호출하면 이런 정책을 바꾸기 어렵다.

“blur에서만 검증한다”는 단순한 정책도 제출 이후에는 달라질 수 있다. 이미 오류가 보인 필드를 사용자가 고치는 동안에는 즉시 오류가 사라지길 원할 수 있다. 그래서 처음 검증 정책과 제출 후 재검증 정책을 분리한다. 원본의 기본 옵션은 onSubmit과 onChange를 각각 사용한다.

원본 [`src/logic/createFormControl.ts` L114-L118](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L114-L118)에서 기본값을 확인할 수 있다. 기본값을 기억으로 적지 말고 소스의 `defaultOptions`를 읽는 습관이 중요하다. 같은 API 이름이라도 기준 버전의 분기는 달라질 수 있다.

## 이벤트를 작은 입력 집합으로 줄인다

시점 판단 함수에는 검증할 실제 값이 필요하지 않다. 현재 이벤트가 blur인지, 해당 필드가 이미 touched인지, 폼이 제출된 적이 있는지, 두 mode가 무엇인지만 있으면 된다. 이 정보를 순수 함수에 전달하면 DOM 없이 정책을 검사할 수 있다.

원본 [`src/logic/getValidationModes.ts` L1-L10](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getValidationModes.ts#L1-L10)는 문자열 mode를 여러 boolean 플래그로 바꾼다. 이후 [`src/logic/skipValidation.ts` L3-L20](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/skipValidation.ts#L3-L20)가 이벤트에 따라 건너뛸지 결정한다.

미니 구현은 중간 플래그 객체를 만들지 않고 mode 문자열을 직접 비교한다. 또한 이름을 `shouldValidate`로 정해 true가 실행을 뜻하게 했다. 원본의 `skipValidation`은 true가 생략을 뜻하므로 값을 그대로 비교할 때는 반대 의미라는 점을 주의해야 한다.

`labs/02-react-hook-form/mini/validation.ts`

```ts
export function shouldValidate(
  mode: Mode, event: 'change' | 'blur', isTouched: boolean,
  isSubmitted: boolean, reValidateMode: Mode,
) {
  if (mode === 'all') { return true }
  if (!isSubmitted && mode === 'onTouched') { return isTouched || event === 'blur' }
  const active = isSubmitted ? reValidateMode : mode
  return active === 'onBlur' ? event === 'blur' : active === 'onChange' && event === 'change'
}
```

조건의 순서도 계약이다. `mode === 'all'`을 먼저 처리하므로 제출 후에도 all 정책이 적용된다. 그다음 제출 전 onTouched를 처리하고, 나머지는 제출 여부에 따라 사용할 mode를 고른다. 모든 경우를 무조건 `isSubmitted ? reValidateMode : mode` 하나로 시작하면 원본의 all 우선 분기를 놓칠 수 있다.

## 다섯 mode를 상태 전이로 읽는다

onSubmit은 change나 blur에서 이 정책 함수가 검증을 요청하지 않는다. 그렇다고 제출 시에도 검증하지 않는다는 뜻은 아니다. 제출은 `handleSubmit`이 별도로 전체 trigger를 호출한다. 자동 이벤트 검증과 명시적 제출 검증은 서로 다른 진입점이다.

onChange는 값 변경에서 검증하고 blur에서는 건너뛴다. onBlur는 그 반대다. all은 두 이벤트 모두에서 검증한다. onTouched는 첫 blur 전에는 change를 건너뛰지만, 첫 blur 자체와 그 이후 change에서는 검증한다.

onTouched를 “blur에서만 검증”이라고 설명하면 onBlur와 구분되지 않는다. 핵심은 첫 상호작용이 끝난 뒤부터 계속 피드백을 준다는 데 있다. 상태가 처음에는 untouched이고 blur 후 touched로 바뀌므로 같은 change 이벤트라도 전후 결과가 달라진다.

미니 코어는 이벤트 처리 전에 `wasTouched`를 읽는다. blur 처리를 통해 touched를 갱신한 뒤에도 정책 함수에는 이전 상태와 현재 이벤트를 전달한다. 첫 blur에서는 `event === 'blur'` 조건이 검증을 허용한다. 이후 change에서는 이전 touched가 true이므로 검증한다. 이 순서를 명시하면 첫 blur가 잘못 건너뛰어지는 버그를 피할 수 있다.

| 제출 전 mode | 첫 change | 첫 blur | blur 이후 change |
| --- | --- | --- | --- |
| onSubmit | 생략 | 생략 | 생략 |
| onChange | 실행 | 생략 | 실행 |
| onBlur | 생략 | 실행 | 생략 |
| onTouched | 생략 | 실행 | 실행 |
| all | 실행 | 실행 | 실행 |

이 표는 자동 이벤트 정책만 나타낸다. `trigger()`를 호출하거나 `setValue`에 shouldValidate를 주는 것은 명시적 요청이다. 그런 요청까지 mode 표로 차단하면 사용자가 API로 검증을 요청할 방법이 없어지므로 별도로 처리한다.

## reValidateMode는 제출이라는 경계를 따른다

제출이 끝난 뒤에는 reValidateMode가 적용되는 분기가 있다. 기본 onChange라면 입력이 바뀔 때 다시 검증한다. 이름 때문에 “현재 오류가 있는 필드만 재검증한다”라고 단정하기 쉽지만, 실제 시점 함수는 현재 오류 객체를 인수로 받지 않는다. 이 함수가 판단하는 핵심은 isSubmitted다.

원본의 전체 onChange에는 검증할 규칙이나 resolver, 기존 오류, 의존성 여부를 확인하는 다른 조건도 있다. [`createFormControl.ts` L1291-L1314](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1291-L1314)의 `hasNoValidationEffect`와 `skipValidation`을 함께 읽어야 한다. 시점 정책 하나만으로 실제 검증 호출의 모든 조건을 설명할 수 없다.

미니 구현은 그런 생략 최적화를 모두 넣지 않는다. 등록된 규칙이 없어도 시점 정책이 허용하면 trigger에 들어갈 수 있다. 이 선택은 불필요한 validating 알림을 만들 수 있지만, 학습 코드에서는 시점 전이와 규칙 실행의 연결이 명확하다는 장점이 있다. 원본보다 호출이 적다고 주장하지 않는다.

isSubmitted는 제출 성공 여부와도 다르다. 오류 때문에 성공 콜백이 실행되지 않아도 제출 시도는 발생했다. 제출 후 오류 수정 경험을 바꾸려면 실패한 제출도 경계로 인식해야 한다. 미니는 제출 완료의 finally에서 isSubmitted를 true로 만든다.

## 제출은 검증과 콜백을 묶는 트랜잭션이다

제출 이벤트는 브라우저 기본 동작을 막고, submitting 상태를 알리고, 검증을 실행한 뒤 성공 또는 실패 콜백을 호출한다. 마지막에는 submitting을 정리해야 한다. 성공 콜백이 비동기이거나 예외를 던질 수도 있으므로 단순한 순차 대입만으로는 상태가 남을 수 있다.

미니 `handleSubmit`은 try/finally로 submitting을 정리한다. `core.test.tsx`는 성공 콜백이 reject되어도 isSubmitting이 false로 돌아오고 오류가 호출자에게 전파되는지 확인한다. 실패를 숨겨서 제출이 성공한 것처럼 보이게 만들지 않는다.

원본 [`createFormControl.ts` L1961-L2040](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1961-L2040)는 resolver 출력값, 비활성화된 이름의 제거, 성공 콜백 오류, submitCount, isSubmitSuccessful 등을 함께 처리한다. 미니는 isSubmitSuccessful을 제공하지 않으며 동시 제출과 reset이 겹치는 모든 이력을 재현하지 않는다.

여기서 검증을 통과한 값과 코어의 현재값이 같지 않을 수도 있다. 리졸버가 문자열을 trim하거나 숫자로 변환하면 제출 콜백에는 변환 결과를 전달할 수 있다. 이 관계는 다음 장에서 구현한다. 제출 흐름을 먼저 잡아 두면 검증기의 반환값이 왜 boolean 하나로 끝나지 않는지도 이해할 수 있다.

## 첫 오류에 포커스를 옮긴다

실패 후 오류 메시지만 화면 아래에 표시하면 사용자가 어느 입력으로 돌아가야 하는지 찾기 어렵다. 등록된 필드의 순서를 따라 오류가 있는 첫 필드를 찾고 focus를 호출한다. 여기서 오류 객체의 키 순서와 화면의 필드 순서가 같다고 가정하면 안 된다.

미니 구현은 등록 Map의 순서를 사용한다. 각 필드에 오류가 있고 focus 함수가 있으면 호출하고 멈춘다. 따라서 첫 오류의 의미는 “등록 순서에서 처음 만난 포커스 가능한 오류 필드”다. 실제 DOM 시각 순서를 자동 계산하지는 않는다.

`labs/02-react-hook-form/mini/createMiniControl.ts`

```ts
  function focusError() {
    for (const [name, field] of fields) {
      if (get(state.errors, name) && field.focus) { field.focus(); break }
    }
  }
```

원본 [`src/logic/iterateFieldsByAction.ts` L5-L39](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/iterateFieldsByAction.ts#L5-L39)는 중첩 등록 트리를 순회한다. 그룹 ref의 첫 원소와 단일 ref를 처리하고, action이 중단 신호를 반환하면 순회를 멈춘다. 원본의 focus 정책은 이 범용 순회 도구와 `_focusInput`, `_focusError`가 함께 만든다.

`shouldFocusError`가 false면 자동 포커스를 생략한다. 원본은 native validation을 사용하는 경우와도 구분한다. 브라우저의 native validation과 라이브러리의 포커스 정책을 동시에 무작정 실행하면 사용자에게 중복 동작을 줄 수 있기 때문이다.

## getFocusFieldName은 제출 오류 함수가 아니다

이름이 비슷하다고 모든 포커스 함수를 한 흐름으로 묶어 설명하면 안 된다. [`src/logic/getFocusFieldName.ts` L4-L13](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getFocusFieldName.ts#L4-L13)는 필드 배열에 행을 추가하거나 삽입할 때 포커스할 이름 접두사를 만든다.

예를 들어 배열 이름과 인덱스로 `users.2.` 같은 접두사를 만들고, 지정한 focusName이나 focusIndex가 있으면 그것을 사용한다. shouldFocus가 false면 빈 문자열을 반환한다. 이것은 “오류가 있는 첫 필드 찾기”와 다르다. 마지막 장에서 새 행의 첫 입력에 포커스를 줄 때 관련된다.

미니 필드 배열은 이 자동 포커스를 구현하지 않는다. 제출 실패 포커스만 구현했다. 같은 focus라는 동작을 쓰지만 발생 원인과 선택 정책이 다르므로 지원 범위도 나누어 설명한다. 원본을 따라갈 때는 호출 위치를 확인하는 것이 함수 이름을 추측하는 것보다 정확하다.

## 타이머 없이 시점 테스트를 만든다

onTouched 테스트는 검증 함수의 호출 횟수를 센다. 첫 change 후 0회, blur 후 1회, 다음 change 후 2회가 된다. 검증 함수가 동기여도 핸들러는 async이므로 반환된 프로미스를 직접 await한다. 화면이 언젠가 바뀌기를 임의의 시간 동안 기다리지 않는다.

첫 오류 포커스 테스트는 이름과 도시 input을 등록한 뒤 `handleSubmit`을 직접 await한다. 제출 콜백이 호출되지 않았고 document.activeElement가 첫 input인지 검사한다. focus 함수가 호출되었다는 mock 단언만으로 끝내지 않고 실제 DOM의 활성 요소를 본다.

원본 [`src/__tests__/logic/skipValidation.test.ts` L1-L196](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/__tests__/logic/skipValidation.test.ts#L1-L196)는 mode 플래그 조합의 참·거짓을 검사한다. 이 테스트를 읽을 때 함수 이름이 skip이라는 점을 계속 기억해야 한다. 우리의 shouldValidate와 방향이 반대다.

## 사건 순서로 onTouched를 다시 읽는다

정책표를 암기하는 대신 실제 사건 목록을 적어 보자. 처음 필드는 untouched이고 폼은 미제출이다. 사용자가 첫 문자를 입력하면 값과 dirty는 바뀌지만 onTouched 정책은 검증을 생략한다. 이때 touched를 change에서 true로 만들면 첫 문자부터 검증되어 onTouched의 목적이 사라진다.

사용자가 포커스를 옮기면 blur가 발생한다. 코어는 touched를 기록하고, 정책 함수는 현재 사건이 blur이므로 검증을 허용한다. 여기서 touched를 갱신한 뒤의 값만 보고 판단해도 결과가 우연히 맞을 수 있지만, 이전 상태와 사건을 분리해 전달하면 전이의 원인이 더 명확하다.

다시 돌아와 글자를 고치면 이제 이전 touched가 true다. 따라서 같은 change라도 검증한다. 이 전이는 “한 번 상호작용을 마친 필드에는 이후 즉각적인 피드백을 준다”는 정책을 표현한다. 값을 지웠다가 다시 입력해도 touched가 자동으로 false가 되지 않으므로 이력은 유지된다.

resetField를 호출하면 기본적으로 touched를 지운다. 다음 입력은 다시 첫 상호작용 이전처럼 취급할 수 있다. keepTouched를 선택하면 검증 경험도 달라질 수 있다. 초기화 옵션이 단순한 데이터 정리 이상으로 이후 이벤트 정책에 영향을 준다는 사례다.

이 사건 목록을 테스트의 await 순서로 옮기면 결정적인 검증이 된다. 첫 change의 프로미스를 기다리고 호출 수를 확인한 뒤 blur를 실행한다. 여러 이벤트를 한 번에 발생시키고 마지막 숫자만 보는 것보다 어느 전이에서 문제가 생겼는지 알기 쉽다.

## 자동 실행과 명시적 실행의 충돌을 피한다

mode가 onSubmit이어도 사용자가 특정 버튼에서 trigger를 호출할 수 있다. 예를 들어 다음 단계로 넘어가기 전에 현재 페이지의 값만 확인하고 싶을 수 있다. 이 명시적 요청은 change와 blur의 자동 실행 규칙과 별도다.

setValue의 shouldValidate도 마찬가지다. 프로그램으로 값을 넣은 뒤 검증을 요청할지 호출자가 선택한다. 이때 mode를 다시 확인해 요청을 취소하면 옵션의 의미가 사라진다. 미니 setValue는 shouldValidate가 있으면 trigger를 직접 호출한다.

반대로 사용자 change를 처리하면서 무조건 shouldValidate 옵션을 넣은 setValue만 호출하면 mode가 우회될 수 있다. 그래서 미니의 사용자 이벤트 입구는 저장과 dirty 갱신을 수행한 뒤 shouldValidate 정책을 따로 적용한다. 메서드를 재사용할 때는 비슷한 동작이라는 이유만으로 서로 다른 실행 정책을 섞지 않는다.

제출 검증은 보통 전체 폼을 대상으로 한다. 이미 오류가 표시된 필드만 검사하면 아직 건드리지 않은 필수 필드를 놓칠 수 있다. 자동 이벤트 검증에서 범위를 좁히는 것과 최종 제출에서 필요한 데이터를 확인하는 것은 서로 다른 책임이다.

## 포커스의 성공 조건을 구체적으로 정한다

focus 함수가 호출되었다는 로그와 사용자가 실제 입력으로 이동했다는 결과는 다를 수 있다. ref가 이미 DOM에서 떨어진 노드를 가리키거나, 외부 컴포넌트의 focus 메서드가 내부 input에 전달되지 않을 수 있다. 그래서 실습은 document.activeElement를 확인한다.

오류가 부모 객체에만 있는 경우도 판단이 필요하다. 어느 자식에 포커스를 줄지 정하지 않으면 단순히 오류 경로와 등록 이름이 완전 일치하는 필드만 찾게 된다. 미니의 focusError는 이 제한된 정책을 사용한다. 부모 오류 lookup을 UI 표시에서 지원한다고 포커스까지 자동으로 같은 의미로 확장되는 것은 아니다.

비활성화되었거나 숨겨진 입력을 첫 오류 대상으로 삼을지도 고려해야 한다. 원본의 등록과 disabled 처리, native validation 분기는 이런 실제 DOM 조건과 맞물린다. 미니는 단순한 활성 입력을 대상으로 테스트한다. 테스트하지 않은 화면 조건을 지원한다고 표현하지 않는다.

새 행 추가 포커스는 또 다른 성공 조건을 가진다. 먼저 값이 추가되고 React가 새 행을 렌더링하고 ref가 연결되어야 한다. 함수 호출 직후 바로 이전 refs 목록을 순회하면 새 input은 아직 없을 수 있다. 여기서 임의의 시간 지연보다 정확한 렌더·ref 연결 시점을 관찰하는 설계가 필요하다.

정책을 테스트할 때는 포커스가 이동해야 하는 경우뿐 아니라 이동하지 않아야 하는 경우도 정한다. shouldFocusError가 false이거나 성공 제출이면 현재 포커스를 유지해야 할 수 있다. 양쪽을 구분하면 포커스 유틸리티가 과도하게 실행되는 회귀도 찾을 수 있다.

## 제출 상태를 하나의 boolean으로 줄이지 않는다

isSubmitting은 지금 제출 작업이 진행 중인지 나타내고 isSubmitted는 제출을 시도한 이력을 나타낸다. 제출 작업이 끝나면 전자는 false가 되지만 후자는 true로 남을 수 있다. 이 차이가 없다면 재검증 정책을 유지하면서 버튼의 로딩 상태만 종료할 수 없다.

submitCount도 별도의 정보다. 사용자가 오류를 고치지 않고 여러 번 제출할 수 있고, 성공 콜백이 서버 오류로 실패할 수도 있다. 단순히 isSubmitted만으로 몇 번 시도했는지 알 수는 없다. 미니는 제출 finally에서 횟수를 증가시키지만 원본의 모든 성공 여부 상태는 구현하지 않는다.

검증 중이라는 isValidating과 제출 중이라는 isSubmitting도 같지 않다. 입력 이벤트의 async 검증은 제출 없이 실행될 수 있다. 제출은 검증이 끝난 뒤 성공 콜백의 비동기 작업을 기다릴 수 있다. 따라서 검증 완료와 제출 완료의 시점이 다르다.

UI가 어느 상태를 읽을지 정할 때 이 차이를 활용한다. 입력 옆 검증 표시에는 validating이 필요할 수 있고, 저장 버튼의 중복 실행 방지에는 submitting이 필요할 수 있다. 두 상태를 하나로 묶으면 입력 중 검사 때문에 폼 전체 버튼이 막히거나, 서버 저장 중인데 로딩 표시가 사라지는 문제가 생길 수 있다.

미니 테스트에서 제출 콜백 rejection을 확인하는 이유도 상태 정리의 범위 때문이다. 검증 성공 이후 callback에서 오류가 나더라도 submitting은 종료되어야 한다. 오류를 호출자에게 전파하면서 상태를 정리하는 finally가 이 계약을 표현한다.

다만 미니 handleSubmit은 동시에 여러 제출을 시작하거나 제출 중 reset이 발생하는 모든 이력 정책을 모델링하지 않는다. UI에서 중복 제출을 막는 정책과 코어에서 동시 작업을 식별하는 정책은 별도로 확장할 수 있다. 비동기 검증 결과를 버리는 로직이 있다고 제출 이력 전체가 자동으로 해결되는 것은 아니다.

이처럼 상태를 나누는 이유는 플래그 수를 늘리기 위해서가 아니다. 서로 다른 사건에서 시작되고 끝나는 사실을 각각 표현하기 위해서다. 어떤 두 플래그가 항상 같다고 생각된다면 시작과 종료 사건을 목록으로 적어 실제로 같은지 확인하는 습관이 도움이 된다.

## 원본과의 차이

- 원본의 “검증 효과가 전혀 없는 필드” 생략 최적화와 의존성 deps 재검증은 구현하지 않는다.
- 포커스는 등록 Map 순서이며, 원본의 중첩 등록 트리와 그룹 ref 순회 전체를 재현하지 않는다.
- native validation과 지연 오류(delayError)는 지원하지 않는다.
- 추가 행 포커스는 구현하지 않는다. getFocusFieldName은 원본의 별도 배열 기능으로 읽는다.
- 동시 제출·초기화가 겹칠 때 제출 이력을 보존하는 모든 정책은 미니 구현 범위 밖이다.

## 정리와 연습

검증 시점은 값의 유효성과 독립적인 정책이다. mode는 제출 전 이벤트를, reValidateMode는 제출 이후의 재검증 분기를 결정한다. touched는 onTouched 정책의 기억이고, submitting과 submitted는 서로 다른 제출 상태다. 실패 후 포커스는 검증 결과와 등록 메타데이터를 연결하는 별도 동작이다.

1. onBlur로 시작하고 reValidateMode를 onChange로 둔 뒤 제출 전후의 change 호출 수를 비교하라. 해답 방향은 isSubmitted 경계다.
2. shouldFocusError를 false로 두고 실패 제출 후 활성 요소가 유지되는지 검사하라. 해답 방향은 오류 생성과 포커스 동작을 분리하는 것이다.
3. 입력을 두 개 등록한 뒤 화면 표시 순서를 반대로 바꾸어 첫 오류 포커스를 확인하라. 해답 방향은 등록 순서와 DOM 순서가 다를 수 있다는 점이다.
4. 새 배열 행의 첫 입력 포커스를 추가하려면 무엇을 기다려야 하는지 설계하라. 해답 방향은 값 추가 완료가 아니라 새 ref 연결 완료를 관찰하는 것이다.
