# 13장. 같은 코어에 제어 컴포넌트를 연결한다

이 장의 질문은 “DOM에서 직접 값을 읽을 수 없는 입력 컴포넌트도 같은 폼에 참여할 수 있는가”다. 비제어 input을 기본으로 선택했다고 해서 모든 UI를 그 계약에 맞출 수는 없다. 값과 콜백을 명시적으로 받는 커스텀 입력을 연결하려면 코어를 바꾸기보다 어댑터의 방향을 바꾼다.

## register를 그대로 펼칠 수 없는 입력

일반 input은 name, onChange, onBlur, ref라는 익숙한 prop을 받는다. 하지만 디자인 시스템 컴포넌트는 `text`, `onTextChange`, `onLeave`, `inputRef` 같은 다른 이름을 사용할 수 있다. 이벤트 대신 선택된 객체나 문자열만 콜백으로 전달할 수도 있다.

여기에 register 반환값을 그대로 펼쳐도 원하는 연결이 생기지 않는다. name은 전달되지만 text가 없고, onChange라는 prop을 컴포넌트가 사용하지 않을 수도 있다. 이 문제는 폼 코어가 값을 저장할 수 없어서가 아니라 컴포넌트의 입출력 계약이 다르기 때문에 생긴다.

연결부는 코어에서 현재값을 구독하여 UI의 값 prop에 넣고, UI의 변경 콜백을 코어의 값 변경 메서드로 바꾸어 주면 된다. blur와 focus도 같은 방식으로 연결한다. 이렇게 하면 외부 UI의 이름과 폼 내부의 이름을 한곳에서 대응시킬 수 있다.

## field 계약의 다섯 구성 요소

원본 useController가 제공하는 field에는 name, value, onChange, onBlur, ref가 있다. 각각의 역할을 구분해야 연결을 빠뜨리지 않는다.

value는 이번 렌더가 보여 줄 값이다. onChange는 새 값이나 이벤트를 코어에 전달한다. onBlur는 사용자가 입력에서 떠났다는 사실을 전달하여 touched와 검증 시점에 영향을 준다. name은 필드 주소다. ref는 포커스와 입력 관련 명령을 전달할 통로다.

value와 onChange만 연결하면 입력은 바뀌므로 얼핏 완성된 것처럼 보인다. 그러나 onBlur가 빠지면 onTouched나 onBlur 검증이 기대대로 실행되지 않는다. ref가 빠지면 제출 실패 후 자동 포커스가 동작하지 않는다. 화면에서 글자가 바뀌는 것만으로 폼 통합이 완성되었다고 판단하면 안 된다.

미니의 useMiniController도 이 계약을 반환한다. register는 규칙과 필드 메타데이터를 만든다. useMiniWatch는 현재값을 지역 구독하고, useMiniFormState는 오류와 dirty/touched를 읽는다. 코어가 저장하는 값은 비제어 입력과 같은 values 트리다.

`labs/02-react-hook-form/mini/useMiniForm.tsx`

```tsx
  return {
    field: {
      name, value,
      onChange: (event: unknown) => control.change(name, getEventValue(event), 'change'),
      onBlur: () => control.change(name, control.getValues(name), 'blur'),
      ref: (ref: { focus(): void } | null) => control.setFocusRef(name, ref),
    },
    fieldState: {
      error: lookupError(state.errors, name).error,
      isDirty: Boolean(get(state.dirtyFields, name)),
      isTouched: Boolean(get(state.touchedFields, name)),
    },
  }
```

onChange에서 getEventValue를 쓰므로 이벤트 모양과 이미 추출한 문자열을 모두 처리할 수 있다. 제어 컴포넌트의 내부 DOM을 다시 찾아 읽지는 않는다. UI가 전달한 값이 이 연결의 입력이다.

## 원본은 두 종류의 구독을 조합한다

원본 [`src/useController.ts` L73-L85](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useController.ts#L73-L85)는 useWatch로 값을 구독하고 useFormState로 상태를 구독한다. 이름과 exact를 함께 전달한다. 제어 입력 전용의 별도 저장소를 만들지 않는다.

이 구조는 앞의 두 장을 조합한 결과다. 입력 화면에는 값 구독이 필요하고, 오류 표시에는 상태 구독이 필요하다. 두 변화의 빈도가 다르므로 하나의 무조건적인 전체 폼 구독으로 합치지 않는다.

fieldState는 원본 [`L99-L127`](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useController.ts#L99-L127)에서 getter들로 구성된다. invalid, isDirty, isTouched, isValidating, error를 읽을 때 해당 formState 정보를 참조한다. fieldState 객체가 있다고 모든 상태 키를 즉시 읽는 것은 아니다.

미니는 반환 객체를 만들면서 errors, dirtyFields, touchedFields를 모두 읽는다. 따라서 그 상태 키를 모두 구독하게 되어 원본보다 구독이 넓다. 본문 코드가 짧은 대신 읽기 지연을 완전히 재현하지 않는다는 점을 분명히 한다.

## onChange는 원본 register 경로로 들어간다

원본 [`useController.ts` L129-L149](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useController.ts#L129-L149)는 전달된 값에서 getEventValue를 얻고, 이름과 값을 가진 target을 만들어 등록 핸들러에 전달한다. 실제 DOM 이벤트와 모양이 비슷한 내부 이벤트로 번역하는 것이다.

이 target에는 일반 DOM input의 type을 반드시 넣지 않는다. 4장에서 본 원본 onChange는 target.type 유무에 따라 ref를 읽을지 이벤트 값을 읽을지 나눈다. 제어 컴포넌트가 보낸 값이 DOM 재조회로 덮이지 않도록 두 경로가 맞물린다.

미니는 합성 이벤트 객체를 만들지 않고 공통 `control.change`를 직접 호출한다. register의 비제어 이벤트도 결국 같은 change 함수로 들어간다. 중간 모양은 다르지만 저장 이후 dirty와 검증 정책을 공유한다는 설계는 같다.

값 변환을 어디에서 할지도 명확히 해야 한다. 커스텀 컴포넌트가 숫자를 반환한다면 문자열 DOM 변환을 다시 적용할 필요가 없다. 숫자 문자열을 반환한다면 어댑터에서 Number로 바꿀지 스키마에서 변환할지 선택한다. 하나의 입력에 여러 변환 단계를 겹치면 어떤 값을 검증하는지 불명확해진다.

## onBlur는 값 변경과 같은 뜻이 아니다

원본 [`useController.ts` L151-L168](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useController.ts#L151-L168)는 코어의 현재값을 읽어 blur 이벤트를 구성한다. 입력 컴포넌트가 blur 콜백에서 새 값을 반환하지 않아도 된다. 이미 저장된 값에 대해 상호작용 종료를 알리면 된다.

미니도 `control.getValues(name)`을 사용한다. custom UI가 onLeave라는 이름으로 blur 의미를 전달하면 field.onBlur를 연결한다. 이 연결이 없으면 touched가 남지 않으므로 validation mode뿐 아니라 “사용자가 만진 뒤에만 오류 표시” 같은 화면 조건도 달라진다.

변경 직후 blur가 이어지는 상황에서는 저장 순서가 중요하다. 미니 change는 await 이전에 값을 동기적으로 저장하고 알림을 보낸다. 따라서 다음 blur가 현재값을 읽을 때 최신 값을 얻는다. 검증 프로미스 완료가 값 저장의 전제는 아니다.

## ref는 반드시 DOM 전체일 필요가 없다

원본 [`useController.ts` L170-L191](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useController.ts#L170-L191)는 외부 요소에서 focus, select, setCustomValidity, reportValidity를 호출할 수 있는 프록시 ref를 만든다. 코어가 필요한 능력만 제공하는 방식이다.

커스텀 UI가 실제 input을 외부로 노출하지 않더라도 focus 메서드를 가진 핸들을 제공하면 포커스 연결이 가능할 수 있다. 미니는 그중 focus만 요구한다. 입력값은 이미 value와 onChange로 전달하므로 ref에서 value를 읽을 필요가 없다.

이것은 등록 ref를 생략해도 된다는 뜻과 다르다. 코어가 실패 후 어느 컴포넌트를 활성화할지 알 수 있어야 한다. 외부 UI의 ref가 감싼 div만 가리키고 그 div에 focus가 실제 입력으로 전달되지 않는다면, 타입상 함수가 있어도 사용자 경험은 다를 수 있다. 테스트는 실제 활성 요소를 확인해야 한다.

미니의 setFocusRef는 register로 만들어 둔 필드에 focus 함수를 저장한다. ref가 null이면 focus를 지운다. 값 저장과 포커스 능력을 분리했으므로 제어 입력을 비제어 DOM 목록에 넣지 않고도 첫 오류 포커스에 참여시킬 수 있다.

## 가짜 UI 컴포넌트로 계약을 증명한다

특정 디자인 시스템 패키지를 설치하지 않고도 어댑터를 테스트할 수 있다. prop 이름이 다른 FakeInput을 만들고 내부에는 실제 input을 렌더링한다. 라이브러리 특유의 복잡한 스타일보다 계약 번역이 올바른지에 집중한다.

`labs/02-react-hook-form/mini/react.test.tsx`

```tsx
  function FakeInput({ text, onTextChange, onLeave, inputRef }: {
    text: string; onTextChange(value: string): unknown; onLeave(): unknown;
    inputRef(ref: HTMLInputElement | null): void;
  }) {
    return <input aria-label="custom" ref={inputRef} value={text}
      onChange={(event) => { onTextChange(event.target.value) }} onBlur={() => { onLeave() }} />
  }
```

같은 테스트의 연결 컴포넌트다.

```tsx
  function Field() {
    const { field } = useMiniController(control, 'name', { required: 'required' })
    return <FakeInput text={String(field.value ?? '')} onTextChange={field.onChange} onLeave={field.onBlur} inputRef={field.ref} />
  }
```

표시값의 undefined를 빈 문자열로 바꾸는 부분은 UI 경계의 선택이다. 코어의 모든 undefined를 무조건 문자열로 바꾸지는 않는다. 이 FakeInput은 문자열 입력이므로 text prop에 문자열을 전달하는 계약을 만든다.

테스트는 실제 change와 blur를 발생시켜 코어 값과 touched를 확인한다. 이후 값을 비우고 실패 제출을 실행하여 input에 포커스가 돌아오는지 확인한다. 값 변경, 상호작용 기록, 오류 포커스라는 세 책임이 한 연결에서 작동해야 통합이 완성된다.

## 이중 등록을 피한다

Controller가 이미 register 경로를 사용한다면 같은 입력에 별도의 register 반환값을 또 펼칠 필요가 없다. 두 핸들러가 서로 덮이거나 동일 변경이 중복 전달될 수 있다. 제어 어댑터의 field를 사용하거나 비제어 register를 사용하거나, 한 입력의 입구를 명확히 정한다.

그렇다고 한 폼 전체에서 두 방식 중 하나만 골라야 하는 것은 아니다. 일반 텍스트 input은 register로 연결하고 날짜 선택기는 Controller로 연결할 수 있다. 둘 다 같은 control의 이름 공간을 사용하므로 기본값, 오류, 제출에 함께 참여한다.

이 공존이 중요한 설계 결론이다. 비제어를 기본으로 선택한 코어가 제어 UI를 지원하려고 완전히 다른 데이터 모델을 만들 필요는 없다. 입력에서 값이 들어오는 방식과 화면에 값을 내보내는 방식만 다르고, 저장·검증·제출은 공유할 수 있다.

## Controller 컴포넌트의 얇은 역할

원본 [`src/controller.tsx` L18-L25](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/controller.tsx#L18-L25)는 useController 결과를 render prop에 전달한다. 이 파일 자체는 짧다. 핵심 로직을 찾으려면 useController와 그 안의 useWatch, useFormState, register 호출을 따라가야 한다.

컴포넌트 API는 JSX에서 제어 입력을 연결하기 편한 형태이고, 훅 API는 사용자 컴포넌트 안에서 조합하기 편한 형태다. 두 API가 같은 코어를 공유하므로 동작을 중복 구현하지 않는다.

원본 [`src/__tests__/useController.test.tsx` L140-L180](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/__tests__/useController.test.tsx#L140-L180) 부근은 각 useController 수준의 구독 분리를 다룬다. 제어 입력이라고 해서 폼 전체가 항상 다시 렌더링되는 것은 아니다. 제어값을 보관하는 구독 상태가 어디에 있는지가 중요하다.

## 같은 폼에서 두 입력 방식을 함께 실행한다

일반 이름 input은 register로 연결하고 커스텀 표시 이름 입력은 useMiniController로 연결한다고 하자. 둘은 서로 다른 컴포넌트 계약을 가지지만 같은 control을 전달받는다. getValues는 두 이름을 같은 객체에서 읽고, handleSubmit은 같은 검증 흐름에서 두 규칙을 처리한다.

비제어 이름 입력의 change는 ref에서 문자열을 읽어 코어에 저장한다. 제어 표시 이름 입력의 change는 UI가 전달한 문자열을 코어에 저장한다. 그 뒤 dirty 계산과 mode 판정은 공통 change 함수가 담당한다. 값 추출이 다르다고 이후 상태 기계를 두 벌 만들지 않는다.

프로그램에서 reset을 호출하면 두 입력의 반영 경로는 다시 갈린다. 비제어 input은 ref에 값을 써 화면을 맞추고, 제어 컴포넌트는 값 구독 알림을 받아 다음 렌더의 value prop이 바뀐다. 둘 다 같은 reset 결과를 보지만 화면으로 전달하는 방식이 다르다.

이 관계를 이해하면 “Controller를 쓰면 폼이 완전히 제어 방식으로 바뀐다”는 오해를 피할 수 있다. 입력 하나의 계약을 바꾸는 것이며 다른 등록 입력까지 value prop을 받게 만드는 것은 아니다. 폼 전체의 저장소와 각 입력의 표시 방식은 다른 층이다.

## prop 이름을 바꾸는 것만으로 충분하지 않은 경우

커스텀 선택기가 onSelect에서 전체 option 객체를 반환하지만 폼에는 ID만 저장하고 싶을 수 있다. 이때 onChange를 그대로 연결하면 객체 전체가 values에 들어간다. 어댑터에서 option.id를 추출하거나, 반대로 저장된 ID를 UI가 요구하는 option 객체로 찾아 주는 변환이 필요하다.

이 변환은 4장의 DOM 문자열 변환과 목적이 다르다. UI의 표현 모델과 폼의 도메인 모델을 연결하는 작업이다. 어느 쪽 값이 기본값이고 dirty 비교 기준인지도 함께 정해야 한다. UI가 매 렌더 새 option 객체를 만들더라도 폼이 안정적인 ID만 저장하면 비교 의미가 단순해질 수 있다.

날짜 선택기도 비슷하다. 컴포넌트가 Date를 반환하는지 날짜 문자열을 반환하는지, 비어 있을 때 null인지 undefined인지 확인해야 한다. 타입을 맞추기 위해 assertion만 추가하면 런타임 계약은 바뀌지 않는다. 어댑터의 작은 함수가 실제 변환을 수행하고 그 결과를 테스트해야 한다.

다중 선택은 배열의 순서가 의미 있는지까지 결정할 수 있다. 선택 순서와 정렬된 ID 목록을 같은 값으로 볼지에 따라 dirty 결과가 달라진다. 폼 라이브러리가 외부 UI의 도메인 의미를 자동으로 추측할 수는 없다.

## 함수와 객체의 안정성을 별도로 본다

원본은 onChange, onBlur, ref에 useCallback을 사용하고 field 객체도 useMemo로 구성한다. 이는 값 변화와 관계없는 함수 참조 변경을 줄여 외부 컴포넌트의 최적화와 연결될 수 있다. 하지만 메모이제이션은 값 갱신을 멈추기 위한 장치가 아니다.

미니는 읽기 쉬운 함수 리터럴을 반환하므로 렌더마다 참조가 바뀔 수 있다. 단순 FakeInput에서는 문제가 없지만, 외부 UI가 콜백 identity를 effect 의존성으로 사용한다면 추가 작업이 생길 수 있다. 제품용 어댑터에서는 실제 소비자 계약을 보고 안정화할 수 있다.

안정화할 때는 name과 control이 바뀌면 새 대상을 사용해야 한다. 의존성을 비워 오래된 이름을 캡처하면 콜백 참조는 안정적이지만 잘못된 필드를 수정한다. 함수 참조의 안정성보다 대상의 정확성이 우선이다.

ref 콜백도 마찬가지다. null 처리와 새 핸들 연결이 정확해야 하고, 이전 필드의 focus 함수를 계속 보관하면 다른 입력으로 포커스를 보낼 수 있다. UI에서 이름이 동적으로 바뀌는 사례는 값 구독뿐 아니라 핸들러와 ref의 이름 캡처도 함께 확인해야 한다.

## 제어 입력 테스트가 놓치기 쉬운 실패

첫 번째 실패는 코어 값만 맞고 UI의 value prop이 갱신되지 않는 경우다. onChange를 코어에 연결했지만 useWatch 구독이 없으면 사용자가 입력한 문자가 제어값에 의해 되돌아갈 수 있다. 테스트에서 getValues만 검사하면 화면 문제를 놓칠 수 있다.

두 번째 실패는 화면만 바뀌고 코어가 이전 값을 가진 경우다. 커스텀 UI 내부 state가 입력을 표시하지만 onTextChange가 field.onChange로 연결되지 않았을 수 있다. 화면 문자열과 제출값을 함께 검사해야 한다.

세 번째 실패는 입력과 제출은 되지만 blur가 전달되지 않는 경우다. touched 표시나 onTouched 검증이 실패한다. 네 번째는 ref가 잘못 연결되어 오류 포커스만 실패하는 경우다. 실습의 통합 테스트는 이 네 계약 중 값, blur, focus를 실제 DOM 사건으로 확인한다.

오류 표시까지 포함한 제품 테스트에서는 사용자에게 표시되는 메시지와 입력의 연결도 확인할 수 있다. 다만 이 부는 특정 디자인 시스템의 접근성 속성 계약을 구현하는 장이 아니므로 FakeInput의 최소 이름과 실제 포커스 결과에 집중한다.

## Controller 래퍼를 직접 만든다면

useMiniController 결과를 render 함수에 넘기는 얇은 컴포넌트를 추가하는 것은 가능하다. 이때 새로운 register나 useWatch 로직을 컴포넌트 안에 다시 작성하지 않는다. 훅을 한 번 호출하고 그 결과를 전달하면 된다.

래퍼가 짧다는 이유로 중요하지 않은 API인 것은 아니다. 훅 호출 규칙을 사용자가 직접 다루지 않고 JSX 안에서 연결을 표현하게 해 줄 수 있다. 반대로 재사용 입력 컴포넌트를 만들 때는 훅 형태가 더 자연스러울 수 있다. 공개 사용 방식이 달라도 핵심 동작은 하나로 유지한다.

## 핸들러의 프로미스를 다루는 경계

원본 useController의 onChange는 등록 핸들러의 결과를 반환한다. 검증이 비동기일 수 있으므로 호출자가 완료를 관찰할 수 있는 반환값이 생긴다. 미니 field.onChange도 async change의 프로미스를 반환한다.

React의 일반 이벤트 사용에서는 반환된 프로미스를 화면 코드가 직접 await하지 않을 수 있다. 하지만 테스트나 명시적인 프로그램 호출에서는 이 반환값을 기다려 검증 완료를 결정적으로 확인할 수 있다. 임의의 timeout보다 정확한 완료 경계다.

FakeInput의 콜백 타입을 unknown 반환으로 둔 것은 UI가 그 결과의 구체적 타입을 강요하지 않기 위해서다. 이 예제의 화면 변화는 change에서 await 이전에 저장되고, 테스트는 제출이나 직접 검증 호출의 프로미스를 기다린다. 비동기 실패를 처리하는 제품 UI라면 오류 전달 경계도 명시해야 한다.

입력 컴포넌트가 onChange 결과를 자체적으로 사용한다면 그 계약을 확인해야 한다. 모든 UI 라이브러리가 같은 이벤트·반환값 규칙을 가진다고 가정하지 않는다. 폼 어댑터는 이름만 연결하는 코드가 아니라 값과 사건, 완료 의미를 번역하는 경계다.

## fieldState와 formState를 섞지 않는다

fieldState.isDirty는 해당 이름이 dirtyFields에 표시되어 있는지 나타낸다. formState.isDirty는 폼 전체 비교 결과다. 한 필드가 깨끗해도 다른 필드가 바뀌어 전체 폼이 dirty일 수 있다. 같은 단어가 붙어 있어도 범위가 다르다.

오류도 특정 필드의 error와 폼 전체 errors 트리를 구분한다. 커스텀 입력 컴포넌트에는 자기 오류만 전달하면 재사용이 쉬워진다. 전체 폼 구조를 입력 UI가 알아야 하는 결합을 줄일 수 있다.

미니는 lookupError를 사용하므로 부모 오류를 관련 필드 오류로 돌려줄 수 있지만, 표시 위치를 자동으로 정하지는 않는다. 부모 그룹 아래 메시지를 한 번 보여 줄지 각 자식에 표시할지는 화면의 책임이다. 어댑터가 제공하는 정보와 UI가 선택하는 표현을 분리하면 같은 코어를 여러 입력 디자인에 사용할 수 있다.

## 원본과의 차이

- 미니는 fieldState의 세 상태를 즉시 읽어 구독하며 원본처럼 각 fieldState getter까지 지연하지 않는다.
- disabled, shouldUnregister, defaultValue 우선순위, null 조상 처리와 전체 수명 분기는 생략한다.
- ref는 focus 능력만 연결한다. select와 native validation 명령은 없다.
- field 콜백과 객체의 메모이제이션을 원본 수준으로 세밀하게 맞추지 않는다.
- 별도 Controller 컴포넌트는 만들지 않고 useMiniController와 가짜 UI를 직접 연결한다.

## 정리와 연습

제어 컴포넌트 지원은 별도의 폼 엔진이 아니라 계약 번역이다. 값 구독을 value prop에 연결하고 변경·blur·ref를 코어로 돌려주면 같은 저장소와 검증 정책을 사용할 수 있다. 입력 화면이 바뀌는 것뿐 아니라 touched와 포커스까지 확인해야 통합을 증명할 수 있다.

1. FakeInput의 onLeave 연결을 제거하고 onTouched 모드 테스트를 작성하라. 해답 방향은 값 전달과 상호작용 종료가 별도 계약이라는 점이다.
2. 문자열 대신 `{ id, label }`을 반환하는 선택 컴포넌트를 연결하라. 해답 방향은 저장할 도메인 값과 UI 표시값을 어댑터에서 분리하는 것이다.
3. ref가 focus만 가진 핸들을 반환하도록 바꾸고 실패 포커스를 검사하라. 해답 방향은 DOM 참조 자체보다 필요한 능력의 계약이다.
4. fieldState를 원본처럼 getter로 바꾸려면 어떤 렌더 횟수 테스트를 추가해야 하는지 설계하라. 해답 방향은 읽지 않은 상태 변화에 반응하지 않는다는 관찰이다.
