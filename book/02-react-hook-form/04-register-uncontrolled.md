# 4장. register는 이름과 DOM 사이의 계약이다

이 장의 질문은 “같은 `register` 호출로 텍스트, 체크박스, 라디오를 다루려면 무엇을 기억해야 하는가”다. `register`를 단순히 `onChange`를 돌려주는 함수로 이해하면 초기값, 그룹 입력, 포커스, 언마운트에서 설명이 막힌다. 이 장에서는 이름, 규칙, ref, 이벤트를 한 필드의 계약으로 묶는다.

## 등록은 값을 저장하는 것과 다르다

코어에는 이미 `setValue`와 `getValues`가 있다. 그런데 input을 화면에 그리는 것만으로 코어가 그 input의 종류나 위치를 알 수는 없다. DOM에 어떤 값이 들어 있는지 읽으려면 ref가 필요하고, 프로그램으로 바꾼 값을 화면에 반영하려면 다시 그 ref가 필요하다. 검증 실패 시 포커스를 옮길 때도 ref가 필요하다.

등록(registration)은 이 연결 정보를 코어에 알려 주는 과정이다. 값이 이미 기본값으로 존재하더라도 등록은 별도로 필요할 수 있다. 반대로 등록된 input의 값이 아직 undefined일 수도 있다. 값 저장소와 등록 메타데이터를 분리한 2장의 선택이 여기서 의미를 갖는다.

원본 [`src/logic/createFormControl.ts` L1820-L1864](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1820-L1864)는 `_fields`의 해당 이름에 `_f`를 저장한다. `_f` 안에는 이름, 마운트 여부, ref와 등록 옵션이 들어간다. 같은 이름이 다시 등록되면 기존 정보를 고려하면서 옵션을 갱신한다.

원본은 이번 등록 옵션에서 빠진 검증 규칙도 제거한다. 이전 렌더에서는 required였지만 다음 렌더에서 required 옵션을 빼면, 예전 규칙을 영원히 유지하면 안 되기 때문이다. 단순히 `{ ...old, ...new }`만 수행하면 제거된 옵션이 남는다는 점을 보여 주는 사례다. 미니 구현은 매 등록 때 `field.rules = rules`로 규칙 객체를 교체해 이 문제를 피한다.

## ref 콜백의 두 방향을 구현한다

React는 ref 콜백에 연결된 DOM 노드를 전달하고, 연결을 끊을 때 null을 전달한다. 등록 함수는 이 두 경우를 모두 처리해야 한다. null을 무시하면 오래된 DOM 참조가 계속 남고, 같은 노드를 반복해서 추가하면 체크박스 그룹이 중복될 수 있다.

`labs/02-react-hook-form/mini/createMiniControl.ts`

```ts
      ref(ref: InputRef | null) {
        if (attached) { field.refs = field.refs.filter((item) => item !== attached) }
        attached = ref
        if (!ref) { return }
        if (!field.refs.includes(ref)) { field.refs.push(ref) }
        field.focus = () => ref.focus()
        if (get(values, name) === undefined) {
          set(values, name, readField(field.refs, rules, Array.isArray(get(defaultValues, name))))
        } else {
          writeField([ref], get(values, name))
        }
      },
```

`attached`는 이번 ref 콜백이 붙였던 노드를 기억한다. 새 노드가 들어오기 전에 기존 연결을 제거하므로 ref 함수가 교체되거나 노드가 바뀌어도 중복 참조가 쌓이지 않는다. 현재 값이 없으면 DOM에서 초기값을 읽고, 현재 값이 있으면 코어의 값을 DOM에 반영한다.

미니 구현에서 null은 연결 해제를 뜻하지만 값 삭제를 뜻하지는 않는다. 필드가 잠시 화면에서 사라져도 코어의 값은 남는다. 등록 정보를 지우는 정책과 값을 지우는 정책은 제품마다 다를 수 있다. 원본의 `shouldUnregister`를 구현하려면 언마운트 확인과 기본값, 배열 동작 중의 예외까지 함께 다뤄야 하므로 여기서는 범위를 넓히지 않는다.

원본 [`createFormControl.ts` L1875-L1937](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1875-L1937)는 일반 input과 라디오·체크박스 그룹의 ref 저장 방식이 다르다. 그룹에는 여러 실제 ref를 보관하고 대표 ref에는 이름과 종류를 둔다. 감싼 DOM을 전달받았을 때 내부 input, select, textarea를 찾는 분기도 있다. 미니 구현은 실제 입력 요소를 직접 전달하는 계약만 지원한다.

## 이벤트의 값과 필드의 값이 다른 이유

텍스트 input에서는 `event.target.value`가 곧 원하는 값처럼 보인다. 하지만 체크박스에서는 value가 아니라 checked가 필요할 수 있고, 같은 이름을 공유하는 여러 체크박스에서는 선택된 항목 전체가 필요하다. 라디오에서도 이벤트가 난 항목 하나만 보지 말고 그룹의 유효한 선택을 읽어야 한다.

원본의 [`src/logic/getEventValue.ts` L7-L14](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getEventValue.ts#L7-L14)와 [`src/logic/getFieldValue.ts` L11-L31](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getFieldValue.ts#L11-L31)를 나란히 읽는다. 전자는 이벤트 모양의 값이나 이미 추출된 값을 처리하고, 후자는 등록된 DOM ref의 종류와 그룹 정보를 이용한다.

원본 `onChange`는 target에 type이 있으면 `getFieldValue`를, 그렇지 않으면 `getEventValue`를 사용하는 분기를 갖는다. 이것은 뒤에서 제어 컴포넌트가 합성한 이벤트를 같은 코어에 전달하는 연결점이 된다. DOM에서 읽는 경로와 값 자체를 전달받는 경로를 모두 수용한다.

우리의 `register.onChange`도 연결된 ref가 있으면 `readField`를 사용하고, 없으면 `getEventValue`로 값을 해석한다. 반면 `useMiniController`는 직접 값을 전달하므로 DOM 값 읽기를 거치지 않는다. 하나의 함수에 모든 입력을 억지로 밀어 넣는 대신, 값 추출의 입구를 분리하고 저장 이후의 흐름을 공유한다.

## 텍스트와 변환 옵션

HTML input의 문자열 값을 숫자 필드에 저장하고 싶다고 타입 선언만 숫자로 바꾸어서는 안 된다. 런타임 값이 실제로 변환되어야 한다. `valueAsNumber`, `valueAsDate`, `setValueAs`는 그 변환 단계에 관여한다.

`labs/02-react-hook-form/mini/fieldValue.ts`

```ts
export function getValueAs(value: unknown, options: ValueOptions) {
  if (value === undefined) { return value }
  if (options.valueAsNumber) {
    return value === '' ? NaN : value ? Number(value) : value
  }
  if (options.valueAsDate && typeof value === 'string') { return new Date(value) }
  return options.setValueAs ? options.setValueAs(value) : value
}
```

원본 [`src/logic/getFieldValueAs.ts` L5-L21](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getFieldValueAs.ts#L5-L21)의 우선순위를 따랐다. undefined는 그대로 반환한다. 숫자 변환이 켜져 있으면 빈 문자열은 NaN이 되고, 그 분기가 선택되면 사용자 변환을 다시 적용하지 않는다. 날짜 변환은 문자열일 때만 수행한다. 그 뒤에 `setValueAs`가 온다.

세 옵션을 연속 파이프라인으로 해석하면 결과가 달라진다. 예를 들어 숫자 변환 후 사용자 함수가 다시 실행된다고 가정하면 값이 두 번 바뀔 수 있다. 이 구현은 우선순위를 가진 선택이다. 테스트는 숫자 옵션과 사용자 변환을 함께 주어 숫자 결과가 우선함을 확인한다.

변환은 검증과도 다르다. 문자열 `'abc'`를 숫자로 변환하면 NaN이 될 수 있지만, 이것만으로 오류 메시지를 만들지는 않는다. 어떤 값이 허용되는지는 검증 규칙이 결정한다. 빈 숫자 input의 required 판정에는 DOM의 빈 문자열 정보가 중요할 수도 있다. 원본 검증기가 저장된 값뿐 아니라 ref를 함께 받는 이유를 다음 검증 장에서 확인한다.

기본값까지 이 변환을 자동 적용한다고 가정해서도 안 된다. 기본값은 이미 폼 데이터 모델의 값으로 제공하는 편이 명확하다. 미니 등록은 코어의 기존 값을 DOM에 반영하고, DOM에서 읽는 변경값에 변환을 적용한다. 프로그램의 `setValue`는 등록된 변환 옵션을 참고한다. 어느 입구를 거쳤는지에 따라 변환 시점이 달라진다는 점을 추적해야 한다.

## 체크박스는 언제 boolean이고 언제 배열인가

선택 여부 하나만 표현하는 약관 동의는 boolean이 자연스럽다. 단일 체크박스에 명시적인 value가 없고 체크되어 있으면 true, 체크되어 있지 않으면 false로 읽는다. 값이 있는 단일 체크박스에서는 체크 시 그 문자열을 반환할 수 있다.

같은 이름의 체크박스가 여러 개면 선택된 value 목록을 배열로 읽는다. 원본 [`src/logic/getCheckboxValue.ts` L15-L42](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getCheckboxValue.ts#L15-L42)는 disabled인 항목을 제외한다. 체크되어 있다는 사실만으로 제출 값에 포함되는 것은 아니다.

항목이 하나뿐이어도 기본값을 배열로 주면 배열 계약을 유지할 필요가 있다. 동적 옵션 목록에서 지금은 한 항목만 보이더라도 값의 타입이 boolean으로 바뀌면 곤란하기 때문이다. 원본 등록 코드는 배열 기본값을 확인하여 그룹 의미를 유지하는 참조 구성을 만든다. 미니 구현은 이를 `arrayDefault` boolean으로 명시적으로 전달한다.

`labs/02-react-hook-form/mini/fieldValue.ts`

```ts
  if (first instanceof HTMLInputElement && first.type === 'checkbox') {
    const checked = refs.filter((ref) => ref instanceof HTMLInputElement && ref.checked && !ref.disabled)
    if (refs.length > 1 || arrayDefault) { return checked.map((ref) => ref.value) }
    if (!checked.length) { return false }
    return first.hasAttribute('value') && first.value !== '' ? first.value : true
  }
```

이 코드는 같은 이름으로 묶인 refs가 이미 정리되어 있다는 전제에서 동작한다. 이름이 잘못되어 서로 다른 그룹의 ref가 섞이면 값 추출 함수만으로 문제를 고칠 수 없다. 등록 단계와 값 추출 단계의 계약이 맞아야 한다.

## 라디오와 다중 select, 파일 입력

라디오는 선택된 활성 항목의 value를 반환하고 선택이 없으면 null을 반환한다. 원본 [`src/logic/getRadioValue.ts` L11-L23](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getRadioValue.ts#L11-L23)는 그룹을 순회한다. 미니 구현은 정상적인 라디오 그룹에서 하나만 선택된다는 계약으로 첫 선택 항목을 찾는다. 강제로 여러 ref를 checked로 만든 비정상 그룹에서 원본과 선택 순서가 같다고 주장하지 않는다.

다중 select는 `selectedOptions`를 배열로 바꾸고 각 option의 value를 수집한다. 문자열 하나를 읽는 일반 select와 다르다. 프로그램에서 값을 쓸 때는 반대로 모든 option을 돌며 값 배열에 포함되는지를 `selected`에 반영해야 한다.

파일 input에서는 value 문자열을 파일로 취급하지 않는다. 원본 `getFieldValue`는 `ref.files`를 반환한다. 화면에 보이는 경로 문자열은 파일 데이터 자체가 아니다. 파일을 읽는 코드와 파일 선택을 지우는 코드는 다른 계약을 가진다.

프로그램에서 파일 input에 임의의 파일 경로 문자열을 대입할 수는 없다. 원본 [`createFormControl.ts` L1035-L1045](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1035-L1045)의 파일 분기는 value를 빈 문자열로 만든다. 미니 `writeField`도 파일 종류에서는 항상 빈 문자열만 쓴다. 파일 선택 이벤트에서 값을 저장할 때 다시 `writeField`를 호출하지 않는 이유도 여기에 있다. 사용자 선택을 읽자마자 지워 버리면 안 된다.

이 구분은 모든 input에 공통이다. 사용자 이벤트는 이미 DOM을 바꾸었으므로 코어에 기록하면 된다. 반대로 프로그램의 `setValue`는 코어와 DOM 양쪽을 맞춰야 한다. 두 입구를 같은 “값 갱신”이라는 말로 뭉치면 불필요한 DOM 쓰기와 커서 문제를 만들기 쉽다.

## onChange와 onBlur가 공유하는 것

값 변경과 포커스 이탈은 다른 의미의 이벤트다. change는 현재 값을 바꾸고 dirty 계산을 요청한다. blur는 touched를 기록한다. 검증을 실행할지는 현재 mode와 제출 여부에 따라 다르다. 그러므로 핸들러를 만든 뒤 검증을 무조건 호출하는 방식은 다음 장들에서 곧 한계에 부딪힌다.

원본은 반환 객체에서 `onBlur: onChange`를 사용한다. 같은 함수를 연결하지만 함수 안에서 이벤트 종류를 판별한다. 따라서 “onBlur와 onChange가 같은 동작이다”가 아니라 “하나의 상태 전이 함수가 이벤트 종류를 받아 분기한다”가 정확한 설명이다.

미니 구현은 `change(name, value, event)`에 명시적인 `'change' | 'blur'`를 전달한다. blur에서는 기존 저장값을 사용하고 touched만 갱신한다. 원본은 blur 경로에서도 실제 입력값을 읽는 등 더 많은 상황을 처리한다. 커스텀 컴포넌트나 브라우저가 값 변경 이벤트를 다르게 발생시키는 경우까지 이 단순화가 같다고 가정하지 않는다.

## 원본과 비교하는 테스트

`core.test.tsx`에는 실제 input을 렌더링하고 숫자 문자열을 입력한 뒤 코어에서 숫자 42가 읽히는지 확인하는 사례가 있다. 단순히 `getValueAs`만 테스트하면 register가 그 함수를 실제로 호출하지 않는 버그를 놓칠 수 있으므로 DOM 연결 테스트를 함께 둔다.

체크박스 테스트는 value 속성 유무, 배열 기본값, disabled를 바꾸어 반환 모양이 달라지는지 확인한다. 라디오 테스트는 disabled 선택이 제외되는지 검사한다. 다중 select는 프로그램으로 선택을 쓴 뒤 다시 읽어 배열이 일치하는지 검사한다. 파일 테스트는 읽기에서 FileList 참조를 유지하고 쓰기에서는 빈 문자열만 허용하는지 확인한다.

원본의 [`src/__tests__/useForm/register.test.tsx` L131-L164](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/__tests__/useForm/register.test.tsx#L131-L164)는 하나의 체크박스라도 배열 기본값이면 배열로 제출되는 사례를 다룬다. 사용 예제만 읽을 때는 보이지 않던 “초기 데이터의 모양이 입력 해석에 영향을 준다”는 계약을 테스트가 설명한다.

## 필드 하나의 생애를 기록한다

텍스트 필드의 생애를 생성, 연결, 입력, 프로그램 갱신, 해제 순서로 따라가 보자. 생성에서는 name과 rules만 코어에 알려진다. 연결에서는 ref가 실제 DOM을 가리키고 코어의 기존 값이 화면에 반영된다. 입력에서는 DOM이 이미 바뀌었으므로 그 값을 읽어 코어에 기록한다.

프로그램 갱신에서는 반대 방향이 필요하다. 서버에서 받은 이름을 setValue로 넣으면 코어만 바꾸어서는 비제어 input 화면이 갱신되지 않는다. writeField가 ref에 새 값을 써야 한다. 해제에서는 ref 목록에서 노드를 제거하되, 이 실습의 값 유지 정책에 따라 values는 그대로 둔다.

이 다섯 시점을 구분하면 “왜 ref에서도 값을 읽고 onChange에서도 값을 읽는가”라는 질문에 답할 수 있다. ref 연결 시점은 DOM의 초기 상태와 코어의 초기 상태를 맞추는 순간이고, onChange는 이후 사용자 변경을 전달하는 순간이다. 같은 readField 함수를 사용할 수 있지만 호출 이유가 다르다.

등록 함수가 렌더마다 호출되는 것도 오류가 아니다. 최신 규칙을 반영할 수 있고 새로운 ref 콜백이 연결을 정리할 수 있다. 다만 등록 함수 호출과 DOM 마운트를 같은 사건으로 취급하면 중복 등록이나 불필요한 초기화가 생긴다. 값은 이미 존재하는지 확인하고, ref는 실제 노드의 중복 여부를 확인해야 한다.

## 그룹 입력을 작은 데이터 모델로 본다

체크박스 그룹의 배열은 각 DOM의 checked 상태를 집계한 결과다. 코어에는 refs 목록과 하나의 배열값이 있다. 한 항목을 클릭하면 그 항목만 새로 읽는 대신 현재 그룹에서 선택된 활성 항목을 모아 값을 만든다. 선택 해제와 disabled 변경의 의미가 집계에 반영될 수 있다.

프로그램에서 배열값을 바꾸면 각 DOM은 그 배열에 자신의 value가 포함되는지 확인한다. 읽기는 여러 DOM에서 하나의 값으로 모으고, 쓰기는 하나의 값에서 여러 DOM으로 펼친다. 일반 텍스트의 한 ref·한 value 관계를 그대로 일반화할 수 없는 이유다.

라디오도 여러 ref가 하나의 선택값을 표현하지만 결과는 배열이 아니다. 선택되지 않은 상태는 null이고, 선택된 활성 항목의 value가 대표값이 된다. 체크박스와 라디오가 둘 다 checked 속성을 가진다고 같은 함수로 합치면 반환 타입과 선택 규칙을 놓치기 쉽다.

미니의 InputRef 타입은 세 DOM 요소의 유니온이다. 분기 안에서 instanceof로 좁히면 files나 checked, selectedOptions에 접근할 수 있다. 모든 입력을 거대한 any 객체로 취급하는 대신 가능한 종류를 명시하면 각 분기에서 읽을 수 있는 속성도 분명해진다.

## 변환과 표시가 항상 왕복 대칭은 아니다

문자열 `'0042'`를 숫자로 저장하면 코어의 값은 42다. 다시 writeField로 표시하면 문자열 `'42'`가 될 수 있다. 숫자 변환은 원래 입력 문자열의 표현 정보를 잃는다. 따라서 사용자 입력마다 변환된 값을 DOM에 다시 쓰면 앞의 0이나 입력 중간 표현이 사라질 수 있다.

미니 change 경로가 저장만 하고 DOM을 매번 다시 쓰지 않는 이유가 여기에 있다. 사용자 입력의 표시 흐름은 DOM에 두고, 코어에는 폼이 사용할 값을 저장한다. 프로그램이 명시적으로 setValue나 reset을 호출할 때 표시를 맞추는 것은 다른 사건이다.

날짜와 파일도 완전한 역변환이 존재하지 않는다. Date 객체를 어떤 문자열 형식으로 표시할지 결정해야 하고, 파일은 저장값에서 임의로 input 선택을 복원할 수 없다. readField와 writeField를 같은 추상 함수 하나의 역연산처럼 생각하면 입력 종류별 제약을 가리게 된다.

커스텀 UI에서는 이 표시 정책을 컴포넌트 자체가 관리할 수 있다. 예를 들어 숫자 편집기가 입력 중 문자열과 확정 숫자를 따로 가진다면 폼에 언제 무엇을 전달할지 어댑터에서 정해야 한다. 13장의 제어 컴포넌트 연결은 이런 서로 다른 계약을 한 코어에 연결하는 방법이다.

## 규칙 변경과 ref 변경을 따로 검증한다

같은 name을 유지하면서 required 옵션만 바꾸는 렌더와, 같은 규칙을 유지하면서 DOM 노드가 교체되는 렌더는 다른 사건이다. 전자는 등록 메타데이터의 규칙을 갱신해야 하고 후자는 ref 연결을 갱신해야 한다. 둘을 하나의 “이미 등록됨” 조건으로 모두 건너뛰면 최신 상태를 놓칠 수 있다.

미니 register는 매 호출에서 rules를 새 객체로 대입한다. 이벤트에서는 처음 클로저에 들어온 규칙만 계속 읽는 대신 field.rules를 사용하여 현재 등록 규칙을 참고한다. ref 연결 시에는 이번 콜백이 붙인 노드를 기억하고 제거하므로 노드 목록이 중복되지 않게 한다.

원본이 규칙 목록을 따로 순회하며 빠진 규칙을 삭제하는 부분도 이 관점에서 읽을 수 있다. 등록 정보를 일부 병합하면서도 제거 의미는 따로 처리해야 한다. 옵션이 undefined로 전달된 경우와 옵션 자체가 빠진 경우를 같은 방식으로 취급할지 역시 API 계약의 일부다.

실습은 모든 등록 옵션의 동적 변경을 완벽하게 재현하지 않는다. 그러나 최소한 “등록은 최초 한 번의 값 저장”이 아니라 이름에 연결된 현재 메타데이터를 유지하는 작업임을 보여 준다. 이 이해가 있어야 조건부 검증과 재마운트 관련 원본 테스트를 읽을 수 있다.

입력 종류를 바꾸는 경우에는 더 주의해야 한다. 텍스트 ref 목록을 체크박스 그룹처럼 읽거나, 이전 라디오 ref가 새 텍스트와 섞이면 값 추출 계약이 깨진다. 실제 제품에서 입력 종류를 동적으로 바꾸는 기능이 있다면 값 변환과 ref 정리를 함께 확인해야 한다. 미니 실습은 각 등록 입력의 종류가 안정적인 사례를 중심으로 한다.

마지막으로 register가 반환한 name을 외부 UI가 덮어쓰면 이벤트의 주소와 코어 등록 주소가 달라질 수 있다. 이 부의 어댑터는 이름을 한곳에서 정하고 모든 연결에 같은 name을 사용한다. DOM 속성은 단순한 장식이 아니라 값 저장소로 돌아오는 주소의 일부다.

## 원본과의 차이

- 실제 input, select, textarea ref만 받는다. 감싼 요소에서 내부 input을 찾는 기능은 없다.
- `shouldUnregister`, disabled 필드의 전체 제출 제외 정책, progressive HTML 속성 생성은 구현하지 않는다.
- 미니 blur는 저장값을 사용한다. 원본의 전체 이벤트 값 재수집과 사용자 핸들러 연결을 모두 재현하지 않는다.
- 라디오의 비정상적인 다중 선택 상태, 기본 체크 상태와 disabled가 겹치는 세부 분기는 범위 밖이다.
- 파일의 실제 업로드나 브라우저 보안 정책 전체를 테스트하지 않는다. 값 읽기와 초기화 계약만 다룬다.

## 정리와 연습

register의 핵심은 이름과 DOM을 연결하는 메타데이터다. ref는 초기값 동기화와 포커스, 값의 역방향 반영에 쓰인다. 이벤트에서 읽을 값은 input 종류에 따라 다르며, 변환 옵션은 검증 이전의 데이터 해석 단계다.

1. 같은 이름의 체크박스 두 개를 연결하고 하나를 언마운트하라. 남은 ref만으로 값을 읽는지 검사한다. 해답 방향은 ref 콜백의 null 처리다.
2. 사용자 변환에서 호출 횟수를 세어 한 번의 변경에 한 번만 호출되는지 확인하라. 해답 방향은 DOM 읽기와 저장 단계에서 변환을 중복하지 않는 것이다.
3. 다중 select의 값 배열을 `setValue`로 바꾸고 실제 selected 상태를 확인하라. 해답 방향은 프로그램 변경의 역방향 DOM 동기화다.
4. 파일 선택 이벤트와 reset을 같은 함수로 처리했을 때 생길 오류를 설명하라. 해답 방향은 읽기와 쓰기의 권한이 서로 다르다는 점이다.
