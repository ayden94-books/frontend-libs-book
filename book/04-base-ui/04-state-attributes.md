# 4장. 상태를 CSS가 읽을 수 있게 만들기

팝업이 열려 있다는 사실은 JavaScript가 알고 있습니다. 그런데 CSS는 그 사실을 어떻게 알까요? 라이브러리가 열린 상태에 특정 클래스 이름을 붙일 것이라고 예상하기 쉽습니다. Base UI의 코드는 다른 선택을 보여 주었습니다. 상태를 `data-*` 속성으로 옮기고, 사용자가 원하면 같은 상태로 클래스와 스타일을 계산하게 했습니다.

이 방식에서는 라이브러리가 상태를 정하고 사용자가 그 상태의 표현을 정합니다. 하지만 그 연결을 이해하려면 두 질문을 따로 풀어야 합니다. 하나는 상태를 어떤 속성으로 바꾸는지이고, 다른 하나는 바깥에서 받은 값과 내부에서 가진 값 중 무엇을 현재 상태로 읽는지입니다. 이번 장은 앞의 질문에서 시작해 `useControlled`로 내려갑니다. 렌더된 속성 하나의 뒤에도 표현 방식과 값의 소유권이라는 서로 다른 결정이 있습니다.

> 원본 기준은 Base UI 1.9.0입니다. 상태 속성과 표현 함수는 `packages/react/src`에서, `useControlled`는 함께 사용되는 `@base-ui/utils` 0.5.0의 `packages/utils/src/useControlled.ts`에서 읽습니다.

## true는 문자열 true가 아니라 속성의 존재입니다

`getStateAttributesProps`는 상태 객체를 받아 새 props 객체를 만듭니다. 반복문 안에는 사용자 매핑을 처리하는 분기와 기본 변환 분기가 있습니다. 먼저 기본 변환부터 보겠습니다.

```ts
// =======================
// 예제 4.1: 불리언의 참과 나머지 참 같은 값을 구별하는 변환 (packages/react/src/internals/getStateAttributesProps.ts 24~32행)
// =======================
    if (value === true) {
      props[`data-${key.toLowerCase()}`] = '';
    } else if (value) {
      props[`data-${key.toLowerCase()}`] = value.toString();
    }
  }

  return props;
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/getStateAttributesProps.ts#L24-L32)

값이 정확히 `true`라면 빈 문자열을 넣습니다. 따라서 열린 상태를 뜻하는 `open: true`는 `data-open=""`으로 표현됩니다. CSS는 속성이 존재하는지 선택할 수 있습니다. 값이 `"true"`인지 비교하는 형식을 기본으로 고르지 않은 것입니다. 반대로 `false`인 키는 결과에 들어가지 않습니다. 참과 거짓을 두 문자열로 적기보다 속성의 존재와 부재로 나타냅니다.

두 번째 조건은 `value`의 참 같은 여부를 봅니다. 참인 문자열이나 숫자는 `toString()`으로 바뀌지만 `0`, 빈 문자열, `null`, `undefined`, `NaN`은 생략됩니다. 이 함수는 모든 상태 값을 손실 없이 직렬화하는 도구가 아닙니다. 스타일을 위한 속성 집합을 만드는 기본 규칙입니다. 상태를 DOM에서 그대로 복원할 수 있다고 기대하면 처음부터 목적을 잘못 읽게 됩니다.

숫자 `0`과 문자열 `"0"`도 결과가 다릅니다. 숫자 영은 거짓 같은 값이므로 빠지지만 문자열은 비어 있지 않아 남습니다. 불리언 `false`와 문자열 `"false"` 역시 다릅니다. 타입에 따른 JavaScript의 조건 평가가 속성 생성에 그대로 영향을 줍니다. 이름만으로 상태의 의미를 추측하지 말고, 실제 컴포넌트가 어떤 타입의 값을 넘기는지 함께 보아야 합니다.

키의 변환도 소문자화뿐입니다. `isActive`는 기본적으로 `data-isactive`가 됩니다. 대문자 앞에 하이픈을 넣는 케밥 표기 변환은 없습니다. 익숙한 속성 이름을 기대해 `data-is-active`를 찾으면 생성되지 않은 속성을 대상으로 스타일을 쓰게 됩니다. 이 작은 차이는 자동 변환 함수의 이름보다 정확한 문자열 연산을 읽어야 한다는 좋은 예입니다.

실습에서는 여러 종류의 값을 한 번에 넣어 어떤 키가 남는지 확인합니다. 단순히 열린 경우 하나만 보면 불리언 분기는 알 수 있지만, 숫자 영이나 빈 문자열이 생략되는 경계는 놓칩니다.

```tsx
// =======================
// 예제 4.2: 불리언, 숫자, 빈 값의 서로 다른 결과
// labs/04-base-ui/04-state-attributes/reading-state.test.tsx
// =======================
  it('true는 빈 속성이 되고 falsy 값은 생략되며 이름은 소문자가 된다', () => {
    const props = getStateAttributesProps({
      open: true,
      disabled: false,
      count: 0,
      empty: '',
      missing: undefined,
      nullable: null,
      invalid: NaN,
      isActive: true,
      side: 'top',
      index: 2,
    })

    expect(props).toEqual({
      'data-open': '',
      'data-isactive': '',
      'data-side': 'top',
      'data-index': '2',
    })
  })
```

이 테스트는 설치된 패키지의 `internals/getStateAttributesProps` 진입점을 사용합니다. 함수를 복사해 만든 테스트가 아니므로 실제 패키지의 규칙이 바뀌면 결과도 바뀝니다. 이어지는 실습에서는 공개 `useRender`를 통해 같은 변환이 DOM까지 전달되는지도 확인합니다. 변환 함수의 결과와 최종 요소의 결과를 각각 보는 이유는 그 사이에서 다른 props가 값을 덮을 수도 있기 때문입니다.

## 사용자 매핑은 기본 변환보다 먼저 결정합니다

모든 상태가 존재와 부재만으로 충분하지는 않습니다. 닫힌 상태를 명시적으로 표현하거나 숫자 영을 남기고 싶을 수도 있습니다. 그때는 상태 키마다 변환 함수를 지정할 수 있습니다.

```ts
// =======================
// 예제 4.3: 기본 규칙에 앞서 실행되는 사용자 매핑 (packages/react/src/internals/getStateAttributesProps.ts 1~22행)
// =======================
export type StateAttributesMapping<State> = {
  [Property in keyof State]?: (state: State[Property]) => Record<string, string> | null;
};

export function getStateAttributesProps<State extends Record<string, any>>(
  state: State,
  customMapping?: StateAttributesMapping<State>,
) {
  const props: Record<string, string> = {};

  /* eslint-disable-next-line guard-for-in */
  for (const key in state) {
    const value = state[key];

    if (customMapping?.hasOwnProperty(key)) {
      const customProps = customMapping[key]!(value);
      if (customProps != null) {
        Object.assign(props, customProps);
      }

      continue;
    }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/getStateAttributesProps.ts#L1-L22)

매핑 타입은 상태의 각 키를 따라갑니다. `open`의 변환 함수는 `open` 값의 타입을 받고, 다른 키의 함수는 그 키의 타입을 받습니다. 전체 상태 객체를 받는 클래스 함수와 다르게, 여기에서는 키 하나의 값을 어떻게 속성들로 옮길지 정합니다. 반환값은 하나의 문자열이 아니라 속성 객체이므로 하나의 상태에서 여러 속성을 만들 수도 있습니다.

분기의 위치가 핵심입니다. 값이 참인지 검사하기 전에 매핑이 있는지 확인합니다. 그래서 `false`나 `0`도 사용자 함수에 전달됩니다. 함수는 닫힌 상태를 뜻하는 문자열이나 숫자 영의 문자열을 반환할 수 있습니다. 기본 변환에서 생략된 값이라고 사용자 변환에서도 사용할 수 없는 것은 아닙니다.

매핑이 `null`을 반환하면 아무 속성도 추가하지 않고 `continue`로 다음 키로 갑니다. 기본 변환으로 다시 내려가지 않습니다. `null`은 기본 규칙을 써 달라는 뜻이 아니라, 이 상태 키에서는 아무 속성도 만들지 않겠다는 결과입니다. 내부에 필요하지만 DOM에는 공개하지 않을 상태를 걸러 낼 수 있는 이유입니다.

여기서는 매핑 객체 자신의 키인지 `hasOwnProperty`로 확인합니다. 이름이 우연히 프로토타입 쪽에 존재한다고 사용자 변환으로 호출하지 않으려는 경계입니다. 동시에 해당 키가 있으면 호출 가능한 변환 함수를 넣는다는 계약을 전제합니다. 타입에서 허용한 모양과 달리 임의의 값을 넣었을 때까지 복구하는 검증기는 아닙니다.

반환된 속성은 `Object.assign`으로 누적합니다. 서로 다른 상태 키의 매핑이 같은 속성 이름을 돌려주면 나중에 순회한 쪽이 앞선 값을 덮을 수 있습니다. 일반적인 상태 매핑에서는 충돌하지 않는 이름을 고르는 편이 읽기 쉽습니다. 함수가 어떤 DOM 속성을 만드는지 알기 어렵다면 상태의 이름만 볼 것이 아니라 이 반환 객체를 확인해야 합니다.

실습은 `open: false`를 `data-state="closed"`로 바꾸고, `count: 0`을 문자열 영으로 남기며, 참인 내부 플래그는 `null`로 숨깁니다. 세 결과는 하나의 매핑이 기본 규칙을 대체한다는 같은 원리를 보여 줍니다. DOM에는 사용자 매핑의 결과가 있고, 원래 키의 기본 속성은 생기지 않는지 함께 확인합니다.

실제 컴포넌트에서도 이 통로를 사용합니다. `stateAttributesMapping.ts`의 `transitionStatusMapping`은 시작 상태와 종료 상태를 각각 별도의 스타일 훅 객체로 바꾸고, 그 외에는 `null`을 반환합니다. 내부의 상태 문자열을 그대로 속성 값으로 노출하는 대신 표현 계층이 사용할 표지를 선택하는 것입니다. 전환 자체의 수명은 9장에서 읽되, 내부 상태 이름과 외부 속성 이름이 꼭 같아야 하는 것은 아니라는 점을 기억해 두겠습니다.

## 상태 속성은 최종 렌더의 한 재료입니다

상태에서 만든 props가 그대로 DOM의 모든 속성이 되는 것은 아닙니다. 2장에서 읽은 `useRenderElementProps`는 상태 props와 호출자가 준 요소 props를 합칩니다. 그때 요소 props가 뒤에 옵니다. 사용자가 같은 이름을 명시했다면 자동 상태 속성을 덮을 수 있습니다.

이 장의 실습은 상태에 `open: true`를 주면서 요소 props에는 `data-open: 'custom'`을 줍니다. 최종 DOM 값은 빈 문자열이 아니라 `custom`입니다. 이 결과를 보면 상태 변환 함수가 틀렸다고 생각할 수 있지만, 실제로는 변환 뒤의 병합 단계가 다른 입력을 우선한 것입니다. 어떤 상태를 넘겼는지와 어떤 props를 최종적으로 합쳤는지를 나누어 읽어야 합니다.

기본 변환은 속성의 이름과 값을 정하지만 그 속성에 반응할 CSS까지 만들지는 않습니다. 열린 속성이 있다고 스스로 불투명도나 위치가 바뀌지는 않습니다. 사용자가 그 표지에 맞는 스타일을 작성해야 합니다. 5부의 Tailwind CSS와 만나는 지점도 여기에 있습니다. 한쪽은 실행 중의 상태를 표시하고, 다른 쪽은 선택한 표현을 CSS 규칙으로 만들 수 있게 합니다.

또 상태 객체 전체를 DOM의 보관소처럼 사용해서는 안 됩니다. 이 함수는 불필요한 값까지 자동으로 안전하게 정제하는 직렬화기가 아닙니다. 문자열 변환 가능한 참 같은 값이라면 그 결과를 넣습니다. 컴포넌트는 표현에 공개할 상태를 고르고, 필요하면 매핑으로 속성을 정합니다. 스토어의 모든 필드를 그대로 넘기는 것과 렌더에 필요한 상태를 구성하는 것은 다른 설계입니다.

## 클래스와 스타일도 같은 상태를 받습니다

속성 선택자로 표현하는 대신 JavaScript에서 클래스 이름을 계산하고 싶을 수도 있습니다. Base UI의 컴포넌트 props는 문자열뿐 아니라 상태를 받는 함수도 허용합니다. 계산하는 함수 자체는 짧습니다.

```ts
// =======================
// 예제 4.4: 클래스가 함수라면 상태를 전달하기 (packages/react/src/utils/resolveClassName.ts 8~13행)
// =======================
export function resolveClassName<State>(
  className: string | ((state: State) => string | undefined) | undefined,
  state: State,
) {
  return typeof className === 'function' ? className(state) : className;
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/utils/resolveClassName.ts#L8-L13)

```ts
// =======================
// 예제 4.5: 스타일이 함수라면 같은 상태를 전달하기 (packages/react/src/utils/resolveStyle.ts 8~13행)
// =======================
export function resolveStyle<State>(
  style: React.CSSProperties | ((state: State) => React.CSSProperties | undefined) | undefined,
  state: State,
) {
  return typeof style === 'function' ? style(state) : style;
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/utils/resolveStyle.ts#L8-L13)

두 함수 모두 입력이 함수인지 확인할 뿐입니다. 클래스 함수에는 상태를 넣고 문자열 또는 `undefined`를 받으며, 스타일 함수에는 상태를 넣고 스타일 객체 또는 `undefined`를 받습니다. 결과를 자체적으로 캐시하거나 상태의 일부만 추적하는 기능은 없습니다. 컴포넌트가 렌더하는 경로에서 현재 상태로 표현을 계산합니다.

반면 입력이 문자열이나 객체이면 그대로 반환합니다. 정적인 클래스와 동적인 클래스를 서로 다른 속성 이름으로 나눌 필요가 없습니다. 같은 `className` 안에서 함수인지 값인지로 결정합니다. 다만 함수가 반환한 값을 상태 자체로 취급하지는 않습니다. 클래스는 상태를 읽어 만든 표현이며 그 함수를 호출했다고 컴포넌트의 상태가 바뀌는 것은 아닙니다.

2장에서 읽은 순서를 떠올리면 상태 속성과 클래스, 스타일이 같은 상태에서 나온다는 점도 보입니다. 컴포넌트가 가진 `disabled`를 CSS 선택자로 읽을 수도 있고, 클래스 함수에서 읽을 수도 있습니다. 사용자가 비활성 상태를 또 하나의 React state에 복사해서 두 표현을 맞출 필요가 없습니다. 값의 원천은 유지한 채 표현 통로만 고르는 것입니다.

실습에서는 `Dialog.Close`의 `disabled`를 바꾸며 클래스와 불투명도, `data-disabled`를 함께 확인합니다. 같은 요소가 처음에는 비활성 표현을 갖고, 다시 렌더하면 활성 표현을 갖는지 봅니다. 단순히 함수가 호출되었다는 감시보다 상태의 변화가 세 표현으로 전달되었는지 확인하는 편이 이 주장을 더 잘 지킵니다.

공개 `useRender`의 타입과 컴포넌트의 `className` 계약은 구분하겠습니다. 이 실습은 함수형 클래스와 스타일을 지원하는 실제 `Dialog.Close`를 사용합니다. 일반 DOM props에 클래스 함수를 아무렇게나 넣어도 모든 공개 API가 이를 같은 방식으로 처리한다고 가정하지 않습니다. 호출자가 어떤 통로로 값을 전달하는지는 앞 장의 렌더 코드에서 이미 보았습니다.

## 상태를 표시하기 전에 누가 값을 정하는지 고릅니다

지금까지는 상태가 이미 정해져 있다고 가정했습니다. 하지만 컴포넌트에는 바깥에서 전달한 값이 있을 수도 있고, 처음 값만 받은 뒤 내부에서 바꾸는 상태가 있을 수도 있습니다. **제어(controlled)**와 **비제어(uncontrolled)**를 나누는 문제입니다. Base UI의 공통 훅인 `useControlled`는 이 선택을 작은 반환 쌍으로 표현합니다.

이 이름은 2부의 `useController`, 다음 장의 `useControlledProp`과 비슷하지만 서로 같은 함수가 아닙니다. 이번에는 `packages/utils/src/useControlled.ts`가 반환하는 값과 setter만 읽겠습니다. 비슷한 이름을 근거로 다른 장의 초기화나 동기화 계약을 그대로 가져오지 않으면 됩니다.

훅은 `controlled`, `default`, `name`, 선택적인 `state`를 받습니다. 앞의 둘은 값과 관련되고, 뒤의 둘은 개발 경고에서 어떤 컴포넌트의 어떤 상태인지 설명하는 데 사용됩니다. 실행 부분의 중심은 몇 줄입니다.

```ts
// =======================
// 예제 4.6: 초기 모드를 기억하고 현재 값을 선택하기 (packages/utils/src/useControlled.ts 40~46행)
// =======================
  // isControlled is ignored in the hook dependency lists as it should never change.
  const { current: isControlled } = React.useRef(controlled !== undefined);
  // Wrap the default so a function value is stored as-is instead of being called as an initializer.
  const [valueState, setValue] = React.useState(() => defaultProp);
  // Keep the initial mode, but use the initial default if a controlled value disappears.
  // This preserves the defined-default overload while the mode-switch warning is emitted below.
  const value = isControlled && controlled !== undefined ? controlled : valueState;
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/utils/src/useControlled.ts#L40-L46)

제어 여부는 매번 새로 결정하는 지역 불리언이 아닙니다. `useRef`의 초기값으로 넣고 `.current`를 읽으므로 첫 렌더의 판단이 유지됩니다. 처음 `controlled`가 `undefined`가 아니면 제어 모드입니다. `false`, `0`, 빈 문자열, `null`도 모두 정의된 값이므로 제어 값으로 취급합니다. 상태 속성을 만들 때의 참 같은 검사와 전혀 다른 기준입니다.

모드를 고정하지 않고 매 렌더마다 바꾸면 사용자의 상호작용 중에 값의 주인이 바뀔 수 있습니다. 내부 상태로 시작했다가 외부 값이 잠시 들어왔을 때 그 값을 읽고, 다시 사라지면 오래된 내부 값으로 돌아오는 식의 전환을 자연스러운 갱신과 구별하기 어려워집니다. 이 훅은 처음 정한 모드를 유지하고 잘못된 변경을 개발 경고로 드러내는 쪽을 택했습니다.

다만 모드 고정과 값 선택을 완전히 같은 조건으로 쓰지는 않았습니다. 마지막 줄은 초기 모드가 제어인지뿐 아니라 현재 `controlled`가 여전히 정의되어 있는지도 확인합니다. 이 추가 조건이 제어 값 소실이라는 경계 사례를 만듭니다. 잠시 뒤 실습에서 원래 기본값으로 돌아가는 결과를 확인하겠습니다.

## 기본값이 함수여도 실행하지 않습니다

`useState(() => defaultProp)`는 흔히 보던 지연 초기화 모양입니다. 그런데 여기서는 비싼 계산을 늦추는 것보다 다른 이유가 있습니다. 기본값 자체가 함수일 수 있기 때문입니다. `useState(defaultProp)`라고 쓰면 React는 그 함수를 초기화 함수로 해석해 호출할 수 있습니다.

Base UI는 함수를 한 겹 감싸 원래 기본값을 그대로 반환합니다. 따라서 저장되는 것은 함수의 실행 결과가 아니라 함수 자체입니다. 제네릭 상태 훅이 문자열이나 불리언만 받는다고 가정하지 않았다는 뜻입니다. 파일의 주석도 이 목적을 직접 설명합니다.

```tsx
// =======================
// 예제 4.7: 함수 값을 초기화 계산과 구별하기
// labs/04-base-ui/04-state-attributes/reading-state.test.tsx
// =======================
  it('함수 기본값은 초기화 함수로 실행하지 않고 값으로 보관한다', () => {
    const initial = vi.fn(() => 'initial')
    const next = vi.fn(() => 'next')
    const { result } = renderHook(() =>
      useControlled({ controlled: undefined, default: initial, name: 'FunctionReading' }),
    )

    expect(result.current[0]).toBe(initial)
    expect(initial).not.toHaveBeenCalled()
    act(() => result.current[1](() => next))

    expect(result.current[0]).toBe(next)
    expect(next).not.toHaveBeenCalled()
  })
```

첫 두 단언은 초기 함수가 그대로 저장되고 실행되지 않았는지 확인합니다. 뒤에서는 setter로 다른 함수를 저장할 때 다시 한 겹 감싼 함수를 전달합니다. 초기 기본값을 보호하는 것과 이후 setter의 갱신 함수 문법을 바꾸는 것은 별개이기 때문입니다. setter는 React의 `SetStateAction` 계약을 유지합니다.

1부에서 함수 자체를 상태로 다룰 때 값과 갱신 함수가 충돌하는 문제를 읽었습니다. 이 훅도 같은 종류의 모호함을 만납니다. 다만 기본값 인자는 갱신 함수일 필요가 없으므로 무조건 값으로 보관할 수 있고, setter 인자는 이전 값으로 다음 값을 만드는 문법도 지원해야 하므로 호출자가 구별해 주어야 합니다. 같은 함수 타입이어도 API의 자리마다 의미가 다릅니다.

기본값이 이후 렌더마다 다시 초기화되는 것도 아닙니다. React state의 초기화에 사용한 값은 마운트 시점의 출발점입니다. 나중에 `defaultProp`이 바뀌었다고 그 값을 현재 상태로 자동 대입하는 코드가 없습니다. 이름에 기본값이라는 말이 붙은 이유를 타입보다 이 초기화 위치에서 확인할 수 있습니다.

## setter는 초기 모드에 맞춰 움직입니다

반환하는 setter도 같은 초기 모드를 사용합니다. 함수의 마지막 부분입니다.

```ts
// =======================
// 예제 4.8: 비제어로 시작한 경우에만 내부 상태를 바꾸기 (packages/utils/src/useControlled.ts 83~93행)
// =======================
  const setValueIfUncontrolled = React.useCallback(
    (newValue: React.SetStateAction<T | undefined>) => {
      if (!isControlled) {
        setValue(newValue);
      }
    },
    [],
  );

  return [value, setValueIfUncontrolled];
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/utils/src/useControlled.ts#L83-L93)

초기 모드가 비제어라면 내부 `setValue`를 호출합니다. 제어라면 아무 내부 갱신도 하지 않습니다. 여기에는 부모의 값을 바꾸는 콜백을 호출하는 코드도 없습니다. 외부에 변경을 요청하는 이벤트는 이 훅을 사용하는 컴포넌트가 별도로 다룰 일입니다. 값을 읽는 계약과 사용자에게 변경을 알리는 계약을 한 함수에서 모두 처리하지 않은 것입니다.

의존성 배열은 비어 있습니다. 처음 정한 `isControlled`가 바뀌지 않는다는 전제와 맞물립니다. 매 렌더의 prop을 함수 안에서 직접 비교하는 방식이 아니라, 컴포넌트 수명 동안 유지할 모드를 닫아 둔 콜백입니다. 그래서 반환 setter의 참조도 재렌더 사이에 유지됩니다. 실습은 비제어 값 갱신 뒤 재렌더에서도 같은 함수를 받는지 확인합니다.

제어 모드에서는 setter로 새 값을 전달해도 반환 값이 바뀌지 않습니다. 부모가 새 `controlled`를 전달하면 그 값을 읽습니다. 비제어 모드에서는 setter가 내부 상태를 바꾸며, 나중에 외부 값이 생겨도 그것을 읽는 모드로 전환하지 않습니다. 두 경로를 별도 테스트로 두면 모드 고정이라는 말이 실제 값 선택과 쓰기 모두에 영향을 준다는 것을 확인할 수 있습니다.

## 제어 값이 사라져도 비제어로 바뀐 것은 아닙니다

처음에는 제어 값이 있었는데 이후 `undefined`가 전달되면 어떻게 될까요? 값을 고르는 줄은 내부 `valueState`로 돌아갑니다. 제어 모드에서 내부 setter는 무시되었으므로 이 값은 처음 보관한 기본값입니다. 현재 렌더의 새 기본값이 아닙니다.

```tsx
// =======================
// 예제 4.9: 읽기의 대체 경로와 쓰기의 모드를 따로 확인하기
// labs/04-base-ui/04-state-attributes/reading-state.test.tsx
// =======================
  it('제어 값이 사라지면 최초 기본값으로 돌아가지만 setter는 계속 무시한다', () => {
    const warning = vi.spyOn(console, 'error').mockImplementation(() => {})
    const initialProps: { controlled: number | undefined; defaultValue: number } = {
      controlled: 8,
      defaultValue: 3,
    }
    const { result, rerender } = renderHook(
      ({ controlled, defaultValue }: { controlled: number | undefined; defaultValue: number }) =>
        useControlled({ controlled, default: defaultValue, name: 'MissingControlledReading' }),
      { initialProps },
    )

    rerender({ controlled: undefined, defaultValue: 10 })
    expect(result.current[0]).toBe(3)
    act(() => result.current[1](12))

    expect(result.current[0]).toBe(3)
    expect(warning).toHaveBeenCalled()
  })
```

초기 제어 값은 8이고 기본값은 3입니다. 재렌더에서 제어 값을 없애면서 기본값도 10으로 바꾸지만 반환되는 값은 3입니다. 이어서 setter로 12를 넣어도 그대로입니다. 값을 선택할 때 내부 값으로 돌아왔다고 쓰기의 소유권까지 바뀐 것은 아니기 때문입니다. 읽기의 대체 경로와 모드 전환을 같은 것으로 취급하면 이 결과를 설명할 수 없습니다.

이 추가 조건은 타입의 약속과도 연결됩니다. 파일 앞의 오버로드는 정의된 기본값이 있으면 정의된 값을 반환한다고 표현합니다. 제어 값이 사라졌다는 잘못된 입력에서도 처음 기본값을 읽으면 그 반환 계약을 유지할 수 있습니다. 원본 주석이 이 경로와 정의된 기본값 오버로드를 함께 언급하는 이유입니다.

그렇다고 제어와 비제어를 자유롭게 오가는 사용을 권장하는 것은 아닙니다. 다음에 읽을 개발 경고는 바로 이 상황을 지적합니다. 실행 결과를 정의해 둔 것과 정상적인 사용 계약으로 권하는 것은 다릅니다. 라이브러리 소스를 설명할 때는 둘을 함께 적어야 독자가 경계 사례를 의도한 전환 API로 오해하지 않습니다.

## 개발 경고는 상태를 고치는 코드가 아닙니다

`useControlled`의 가운데에는 개발 환경에서만 실행하는 두 이펙트가 있습니다. 첫째는 제어 여부의 변화를 확인합니다.

```ts
// =======================
// 예제 4.10: 첫 렌더의 모드와 현재 입력을 비교하는 경고 (packages/utils/src/useControlled.ts 48~64행)
// =======================
  if (process.env.NODE_ENV !== 'production') {
    React.useEffect(() => {
      if (isControlled !== (controlled !== undefined)) {
        error(
          [
            `A component is changing the ${
              isControlled ? '' : 'un'
            }controlled ${state} state of ${name} to be ${isControlled ? 'un' : ''}controlled.`,
            'Elements should not switch from uncontrolled to controlled (or vice versa).',
            `Decide between using a controlled or uncontrolled ${name} ` +
              'element for the lifetime of the component.',
            "The nature of the state is determined during the first render. It's considered controlled if the value is not `undefined`.",
            'More info: https://fb.me/react-controlled-components',
          ].join('\n'),
        );
      }
    }, [state, name, controlled]);
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/utils/src/useControlled.ts#L48-L64)

조건은 초기 모드와 현재 값의 정의 여부가 다른지입니다. 경고에 쓰는 `state`와 `name`도 의존성에 들어갑니다. 이 이펙트는 내부 state를 수정하지 않습니다. 잘못된 입력을 발견한 뒤 자동으로 새 모드에 맞추는 동기화가 아니라, 이미 정한 수명 계약을 어겼다는 진단입니다.

둘째 경고는 비제어 기본값의 변경을 봅니다. 최초 기본값을 ref에 기억한 뒤 현재 기본값과 비교합니다. 앞에서 설명했듯 기본값 변경이 내부 상태를 갱신하지 않으므로, 사용자가 기본값을 현재 값처럼 쓰고 있다면 혼동을 일찍 알려 주는 역할입니다. 제어 모드에서는 이 기본값 변경 경고의 조건을 통과하지 않습니다.

```ts
// =======================
// 예제 4.11: 비제어 기본값의 변경을 알리는 비교 (packages/utils/src/useControlled.ts 66~80행)
// =======================
    const { current: defaultValue } = React.useRef(defaultProp);

    React.useEffect(() => {
      if (
        !isControlled &&
        serializeToDevModeString(defaultValue) !== serializeToDevModeString(defaultProp)
      ) {
        error(
          [
            `A component is changing the default ${state} state of an uncontrolled ${name} after being initialized. ` +
              `To suppress this warning opt to use a controlled ${name}.`,
          ].join('\n'),
        );
      }
    }, [defaultProp]);
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/utils/src/useControlled.ts#L66-L80)

여기서는 참조 비교를 하지 않습니다. 두 값을 `serializeToDevModeString`으로 바꾼 뒤 비교합니다. 같은 내용을 가진 새 객체가 들어왔다고 매번 경고하면, 렌더마다 객체 리터럴을 쓰는 코드에 불필요한 진단이 생길 수 있습니다. 실습은 `{ count: 1 }`을 새로 만들어 다시 전달해도 경고하지 않고 최초 객체를 값으로 유지하는지 확인합니다.

그렇다고 이 비교 함수를 상태 갱신의 깊은 동등성 검사로 일반화할 수는 없습니다. 이름부터 개발 모드 문자열을 만드는 함수이고, 호출 위치도 경고 조건 안입니다. 현재 값을 무엇으로 반환할지와 setter가 무엇을 쓸지는 이미 앞에서 정했습니다. 비교 결과는 진단 여부를 바꿀 뿐 상태의 소유권이나 갱신 정책을 바꾸지 않습니다.

## 경고를 만들다가 렌더를 망가뜨리지 않기

마지막 보조 함수는 단순한 `JSON.stringify`보다 조금 길습니다. 값에 `bigint`나 순환 참조가 있어도 진단을 위해 문자열을 만들 수 있도록 처리합니다. 일부를 보겠습니다.

```ts
// =======================
// 예제 4.12: bigint와 이미 본 객체를 진단용 표지로 바꾸기 (packages/utils/src/useControlled.ts 105~117행)
// =======================
      if (typeof value === 'bigint') {
        return `__bigint__:${value}`;
      }

      if (value !== null && typeof value === 'object') {
        const id = seen.get(value);
        if (id !== undefined) {
          return `__object__:${id}`;
        }

        seen.set(value, nextId);
        nextId += 1;
      }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/utils/src/useControlled.ts#L105-L117)

함수는 호출할 때마다 `WeakMap`과 숫자 카운터를 만듭니다. 객체를 처음 만나면 번호를 기록하고, 이미 본 객체라면 그 번호를 담은 문자열로 바꿉니다. 순환 참조뿐 아니라 같은 객체가 여러 자리에 반복되는 경우도 이 표지로 표현됩니다. `bigint`는 전용 접두사가 붙은 문자열로 바뀝니다.

앞부분에는 React 요소처럼 `$$typeof`를 가진 객체의 `_owner` 키를 생략하는 조건도 있습니다. 진단에 필요하지 않은 소유자 연결을 그대로 따라가지 않으려는 처리입니다. 마지막에는 직렬화 결과가 없을 때 최상위 타입을 나타내는 표지를 반환하고, 변환 과정에서 오류가 나면 별도의 문자열을 반환합니다. 경고를 위한 비교 자체가 값의 사용을 망가뜨리지 않게 한 것입니다.

이 문자열을 완전한 값의 식별자로 사용할 수는 없습니다. 서로 다른 함수가 같은 진단 결과를 가질 수 있고, 직렬화할 수 없는 값들은 같은 실패 표지를 받을 수 있습니다. 따라서 경고가 없었다는 사실이 두 기본값이 모든 의미에서 동일하다는 증명은 아닙니다. 개발자가 흔한 사용 실수를 알아채도록 돕는 비교에 맞춰 비용과 정확도를 선택한 것으로 읽어야 합니다.

실습은 자기 자신을 가리키고 `bigint`도 가진 두 기본값을 만들어 다시 렌더합니다. 두 값은 다른 객체지만 같은 진단 구조를 가지며, 비교 때문에 렌더가 실패하지 않아야 합니다. 원본의 모든 직렬화 경계를 나열하려는 테스트가 아니라, 평범한 `JSON.stringify`로 줄였을 때 깨질 수 있는 대표 입력을 확인하는 테스트입니다.

여기까지 내려오면 짧은 제어 훅 안에도 서로 다른 비교가 함께 있다는 사실이 보입니다. 모드 판단은 `undefined`인지, 값 선택은 초기 모드와 현재 정의 여부인지, 개발 경고는 진단 문자열이 다른지 묻습니다. 같은 값이라는 말을 한 기준으로 통일하려 하기보다 각 질문에 필요한 비교를 골랐습니다. 앞의 부에서 상태 참조와 셀렉터 결과의 비교를 나누었던 태도와 이어집니다.

## 정리하면

- 기본 상태 변환은 `true`를 빈 속성으로, 나머지 참 같은 값을 문자열로 옮기고 거짓 같은 값은 생략합니다.
- 사용자 매핑은 기본 변환보다 먼저 실행하며, `null`을 반환하면 해당 키의 기본 속성도 만들지 않습니다.
- 클래스와 스타일 함수는 같은 상태를 받아 표현을 계산합니다. DOM 속성 변환과 값의 소유권 결정은 다른 책임입니다.
- `useControlled`는 첫 렌더의 제어 여부를 고정하고, 함수 기본값을 실행하지 않도록 감싸서 보관합니다.
- 제어 값이 사라졌을 때의 기본값 복귀는 모드 전환이 아닙니다. 개발 경고는 계약 위반을 알려 줄 뿐 상태를 고치지 않습니다.

제가 이 코드에서 중요하게 보는 점은 상태를 공개하는 일에도 번역이 필요하다는 사실입니다. 내부 값이 곧바로 DOM 속성의 모양이 되는 것은 아니며, 같은 값도 제어 여부를 판단할 때와 스타일을 만들 때 다른 질문을 받습니다. 그 경계를 나누어 두면 사용자에게 표현의 자유를 주면서도 값의 주인을 분명히 유지할 수 있습니다.

다음 장에서는 여러 부분이 함께 읽는 상태를 어떻게 보관하는지 살펴보겠습니다. 다이얼로그 하나가 `Store`와 `ReactStore`를 가지는 이유를 따라가면, 앞의 세 부에서 읽은 구독 패턴이 컴포넌트 내부의 행동과 만나는 자리를 확인할 수 있습니다.
