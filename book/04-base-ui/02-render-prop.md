# 2장. 버튼을 바꾸어도 연결은 남아야 합니다

컴포넌트에 `render={<a />}`를 넘기면 무엇이 바뀔까요? 기본 태그만 바꾸는 기능이라고 예상하기 쉽습니다. 하지만 버튼을 링크로 바꾼 뒤에도 내부 이벤트 핸들러와 사용자 핸들러가 함께 실행되어야 하고, 내부 ref와 사용자 ref도 같은 요소를 받아야 합니다. 상태를 나타내는 속성 역시 새 요소에 도착해야 합니다. 태그 하나를 바꾸는 일에는 생각보다 많은 연결이 따라옵니다.

지난 장의 `DialogTitle`과 `DialogClose`는 마지막에 같은 훅을 불렀습니다. `useRenderElement`입니다. 이 파일은 각 컴포넌트가 정한 상태와 행동을 받아 사용자가 고른 요소에 연결합니다. 이번에는 이 함수를 처음부터 끝까지 읽으며, 자동으로 이어 주는 부분과 호출자에게 맡기는 부분을 나누어 보겠습니다. 특히 요소를 전달하는 방식과 함수를 전달하는 방식은 비슷해 보이지만 같은 책임을 갖지 않습니다.

> 이 장의 원본은 Base UI 1.9.0의 `packages/react/src/internals/useRenderElement.tsx`입니다. 실습은 공개 훅인 `@base-ui/react/use-render`의 `useRender`를 통해 같은 렌더 경로를 실행합니다.

## 먼저 속성을 만들고, 그다음 요소를 고릅니다

함수의 타입 매개변수 뒤에 나오는 실행 부분을 보겠습니다. 반환값을 만드는 단계가 한 번에 붙어 있지 않습니다.

```tsx
// =======================
// 예제 2.1: 활성 여부 확인, 속성 계산, 렌더 평가의 순서 (packages/react/src/internals/useRenderElement.tsx 33~49행)
// =======================
  let renderProp = componentProps.render;
  if (params.enabled !== false) {
    // A pending lazy element suspends when unwrapped, so leave it wrapped while disabled.
    renderProp = unwrapLazyRenderProp(renderProp);
  }

  const outProps = useRenderElementProps(componentProps, params, renderProp);

  if (params.enabled === false) {
    return null as Enabled extends false ? null : React.ReactElement;
  }

  const state = params.state ?? (EMPTY_OBJECT as State);
  return evaluateRenderProp(element, renderProp, outProps, state) as Enabled extends false
    ? null
    : React.ReactElement;
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/useRenderElement.tsx#L33-L49)

먼저 `render`를 꺼내고, 활성 상태라면 지연된 요소를 풀어 봅니다. 다음으로 최종 요소에 붙일 `outProps`를 계산합니다. 마지막에야 `evaluateRenderProp`으로 어떤 요소를 돌려줄지 정합니다. 속성을 계산하는 책임과 요소를 만드는 책임을 나눈 덕분에, 기본 태그를 쓰든 대체 요소를 쓰든 앞부분의 연결을 공유할 수 있습니다.

여기서 `enabled`를 처리하는 위치가 중요합니다. `false`라고 해서 함수의 맨 처음에서 바로 반환하지 않습니다. `useRenderElementProps`를 호출한 뒤 `null`을 반환합니다. 그 내부에는 ref를 병합하는 훅이 있고, 활성 여부가 바뀌어도 훅의 호출 순서를 유지해야 하기 때문입니다. 화면에 요소를 만들지 않는다는 결정과 훅을 호출하지 않는다는 결정은 같지 않습니다.

반면 지연 요소를 풀어 보는 일은 비활성 상태에서 생략합니다. 주석은 아직 준비되지 않은 지연 요소를 풀면 렌더가 중단될 수 있다고 설명합니다. 렌더하지도 않을 요소 때문에 대기 상태에 들어가게 만들 필요는 없습니다. 같은 비활성 경로 안에서도 생략해도 되는 계산과 순서를 유지해야 하는 훅을 따로 취급한 것입니다. 조건부 렌더를 구현할 때 이 두 종류의 일을 한꺼번에 묶지 않는 태도를 배울 수 있습니다.

상태가 없으면 `EMPTY_OBJECT`를 씁니다. 요소를 만드는 함수는 언제나 상태 인자를 받을 수 있지만, 모든 컴포넌트가 특별한 상태를 공개해야 하는 것은 아닙니다. 지난 장의 제목처럼 상태가 비어 있는 부분도 같은 렌더 경로를 사용할 수 있습니다. 공통 훅이 반드시 공통 상태 모양까지 강요하지는 않습니다.

## 사용자 속성은 한 통로로 들어오지 않습니다

`useRenderElementProps`는 `componentProps`에서 `className`과 `style`을 꺼내고, 별도의 매개변수에서 상태, ref, 요소 속성, 상태 매핑을 꺼냅니다. 일반적인 DOM 속성을 모두 `componentProps`에서 자동으로 펼치는 함수가 아니라는 뜻입니다. 호출자는 어떤 속성을 최종 요소에 보낼지 `params.props`로 명시합니다.

```tsx
// =======================
// 예제 2.2: 상태와 사용자 표현을 해석해 새 속성 객체 만들기 (packages/react/src/internals/useRenderElement.tsx 74~88행)
// =======================
  const className = enabled ? resolveClassName(classNameProp, state) : undefined;
  const style = enabled ? resolveStyle(styleProp, state) : undefined;

  const stateProps = enabled
    ? getStateAttributesProps(state, stateAttributesMapping)
    : EMPTY_OBJECT;

  const resolvedProps = enabled && props ? resolveRenderFunctionProps<TagName>(props) : undefined;

  // Ensure outProps is always a new mutable object when enabled, never EMPTY_OBJECT.
  // This prevents potential TypeError when setting ref, className, or style properties,
  // since EMPTY_OBJECT is frozen and mutations would fail in strict mode.
  const outProps: React.HTMLAttributes<any> & React.RefAttributes<any> = enabled
    ? (mergeObjects(stateProps, resolvedProps) ?? {})
    : EMPTY_OBJECT;
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/useRenderElement.tsx#L74-L88)

클래스와 스타일이 함수라면 상태를 넣어 계산합니다. 상태 자체에서도 `data-*` 속성을 만듭니다. 그 뒤 별도로 전달된 요소 속성과 합칩니다. 여기서는 상태 속성이 먼저이고 요소 속성이 나중입니다. 따라서 같은 이름이 있다면 명시적으로 전달한 요소 속성이 상태에서 만든 값을 덮을 수 있습니다. 자동 생성이 최종 결정권을 독점하는 구조는 아닙니다.

주석은 `outProps`가 활성 경로에서 수정 가능한 객체여야 한다고 강조합니다. 잠시 뒤 이 객체에 `ref`, `className`, `style`을 대입하기 때문입니다. 비활성 경로에서 공유하는 `EMPTY_OBJECT`는 얼려져 있으므로 그 객체를 실수로 재사용하면 대입에서 오류가 납니다. 빈 객체를 공유해 할당을 줄이는 선택과, 값을 쓸 객체를 소유해야 한다는 조건을 동시에 지키는 코드입니다.

여기서 `mergeObjects`라는 이름만 보고 언제나 새 객체를 만든다고 가정할 수는 없습니다. 그 유틸리티는 한쪽만 있으면 그쪽 객체를 그대로 돌려줍니다. 활성 경로에서 안전한 이유는 상태 속성을 만드는 함수가 새 객체를 만들고, 양쪽이 있으면 펼쳐서 합치기 때문입니다. 하나의 함수만 읽을 때 놓치기 쉬운 전제가 호출 순서에 있습니다.

`resolveRenderFunctionProps`도 확인해 두겠습니다. `props`가 배열이면 `mergePropsN`으로 합치고, 그렇지 않으면 `mergeProps(undefined, props)`를 호출합니다. 객체 하나를 받았다고 그대로 반환하지 않습니다. 3장에서 보겠지만 핸들러가 하나뿐이어도 Base UI의 중단 메서드를 준비해야 할 수 있기 때문입니다. 요소를 만들기 전부터 이벤트 계약이 정리되고 있는 셈입니다.

이 단계까지는 아직 사용자의 `render` 요소에 있던 일반 속성을 합치지 않았습니다. 내부 상태와 호출자가 넘긴 요소 속성을 먼저 준비하고, 대체 요소의 속성은 뒤의 평가 단계에서 합칩니다. 한 번의 병합처럼 보여도 층이 나뉘어 있으므로, 어떤 값이 왜 우선하는지 설명할 때는 어느 단계의 입력인지부터 구별해야 합니다.

## ref는 덮어쓸 속성이 아니라 함께 연결할 참조입니다

이제 `outProps`의 ref를 준비합니다. 조건문 안에 훅이 있는 이유를 원본 주석과 함께 보겠습니다.

```tsx
// =======================
// 예제 2.3: 속성, 대체 요소, 호출자가 가진 ref를 함께 연결하기 (packages/react/src/internals/useRenderElement.tsx 90~105행)
// =======================
  // SAFETY: The `useMergedRefs` functions use a single hook to store the same value,
  // switching between them at runtime is safe. If this assertion fails, React will
  // throw at runtime anyway.
  // This also skips the `useMergedRefs` call on the server, which is fine because
  // refs are not used on the server side.
  /* eslint-disable react-hooks/rules-of-hooks */
  if (typeof document !== 'undefined') {
    if (!enabled) {
      // Called only to keep the hook order stable when disabled; the merged ref is unused.
      void useMergedRefs(null, null);
    } else if (Array.isArray(ref)) {
      outProps.ref = useMergedRefsN([outProps.ref, getReactElementRef(renderProp), ...ref]);
    } else {
      outProps.ref = useMergedRefs(outProps.ref, getReactElementRef(renderProp), ref);
    }
  }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/useRenderElement.tsx#L90-L105)

합칠 대상은 세 군데에서 옵니다. 이미 계산한 속성 안의 ref, 사용자가 `render` 요소에 적은 ref, 훅 매개변수로 받은 ref입니다. 마지막 인자가 배열이라면 그 안의 여러 참조까지 펼칩니다. 지난 장의 닫기 버튼이 사용자 ref와 내부 버튼 ref를 배열로 전달했던 것도 이 경로를 사용하기 위해서였습니다.

모든 ref가 최종 DOM을 알아야 하는 이유는 서로 다른 일이 같은 요소에 걸려 있기 때문입니다. 내부 코드는 버튼의 동작이나 팝업의 위치를 위해 요소를 읽고, 사용자는 자기 기능을 위해 같은 요소를 읽습니다. 마지막 ref 하나만 남기면 화면은 정상적으로 보여도 한쪽의 요소 참조가 끊어집니다. 그래서 ref 문제는 렌더된 글자만 검사해서는 발견하기 어렵습니다.

비활성 경로에서도 `useMergedRefs(null, null)`을 호출하지만 반환값은 쓰지 않습니다. 훅의 순서를 유지하는 호출입니다. 반대로 서버에서는 ref가 사용되지 않으므로 이 블록을 지나가지 않습니다. 원본은 두 ref 훅의 내부 훅 구성이 같다는 전제까지 주석에 남겼습니다. 이 코드의 조건부 호출을 일반 애플리케이션의 훅 패턴으로 복사하기보다, 어떤 불변 조건을 확인한 뒤 사용한 최적화인지 읽는 편이 맞습니다.

`getReactElementRef`는 React 버전에 따른 읽기 위치를 숨깁니다. 유효한 요소가 아니면 `null`을 돌려주고, React 19 이상에서는 `props.ref`를, 이전 버전에서는 요소의 `ref`를 읽습니다. 그러므로 함수형 `render`를 넘겼을 때 여기서 함수의 정체를 컴포넌트처럼 분석해 ref를 꺼내려 하지 않습니다. 유효한 요소인지부터 확인하는 작은 어댑터입니다.

실습은 세 개의 객체 ref를 각각 다른 통로로 전달합니다. 렌더 뒤 세 값이 같은 버튼인지 확인하고, 언마운트 뒤에는 모두 `null`인지 확인합니다. 연결될 때만 같고 끊어질 때 한쪽이 남는 구현도 잘못된 병합이기 때문입니다. ref는 현재 요소의 주소만이 아니라 연결과 정리라는 수명을 갖는다는 점을 이 테스트가 보여 줍니다.

ref 처리가 끝나면 비활성 경로는 빈 객체를 반환합니다. 활성 경로에서는 계산된 클래스와 스타일을 마지막으로 더합니다. 클래스는 `mergeClassNames`, 스타일은 `mergeObjects`를 사용합니다. 같은 객체의 속성을 채우지만 각 종류의 충돌 규칙은 다릅니다. 이 역시 단순한 객체 복사로 끝내지 않은 이유이며, 다음 장에서 별도로 읽을 주제입니다.

## 요소를 주면 Base UI가 병합을 마칩니다

준비한 속성은 `evaluateRenderProp`으로 넘어갑니다. `render`가 있으면 함수인지부터 검사하고, 함수가 아니면 요소의 속성과 합칩니다.

```tsx
// =======================
// 예제 2.4: 함수 호출과 요소 병합이 갈라지는 자리 (packages/react/src/internals/useRenderElement.tsx 163~173행)
// =======================
  if (render) {
    if (typeof render === 'function') {
      if (process.env.NODE_ENV !== 'production') {
        warnIfRenderPropLooksLikeComponent(render);
      }
      return render(props, state);
    }

    const mergedProps = mergeProps(props, render.props);

    mergedProps.ref = props.ref;
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/useRenderElement.tsx#L163-L173)

요소 경로에서는 준비된 속성이 먼저이고 `render.props`가 나중입니다. 일반 속성의 충돌에서는 대체 요소 쪽 값이 우선합니다. 다만 `mergeProps`는 이벤트, 클래스, 스타일에 별도 규칙을 적용합니다. 내부 클릭 동작을 그냥 지우지 않고 사용자 클릭 동작과 이어 붙이고, 클래스 문자열은 함께 남기며, 스타일은 속성 단위로 합칩니다.

바로 다음에 ref를 다시 대입하는 줄이 있습니다. 왜 방금 합친 값을 고칠까요? `mergeProps`는 ref를 병합하지 않기 때문입니다. 앞 단계에서 이미 세 통로의 ref를 연결해 둔 값이 `props.ref`입니다. 요소 쪽 ref가 단순 덮어쓰기로 그 연결을 잃게 하지 않도록 최종 결과에 되돌려 놓습니다. 앞의 ref 병합과 이 한 줄을 함께 읽어야 실제로 연결이 보존되는 이유를 설명할 수 있습니다.

개발 환경에서는 전달된 값이 유효한 React 요소인지 검사합니다. 잘못된 값이라면 `render` 속성의 문제라는 맥락을 담은 오류를 던집니다. 원본 주석은 여러 간접 호출을 거친 뒤 `cloneElement`가 내는 오류만으로는 사용자가 원인을 찾기 어렵다고 설명합니다. 개발 환경과 배포 환경의 정상 동작을 다르게 만들려는 분기가 아니라, 잘못된 입력에서 더 가까운 설명을 주려는 분기입니다.

검사를 지난 요소는 `React.cloneElement(render, mergedProps)`로 반환됩니다. 원래 요소 객체를 고치는 것이 아니라, 기존 요소의 타입과 내용을 바탕으로 병합된 속성을 가진 요소를 만드는 것입니다. 여기서 `cloneElement`가 핸들러를 자동으로 연결한다고 이해하면 안 됩니다. 연결 규칙은 이미 `mergeProps`가 계산했고 `cloneElement`는 그 결과를 받습니다.

실습은 내부 기본 태그를 버튼으로 두고, `render`에는 링크를 전달합니다. 서로 충돌하는 ID와 클래스, 색상을 주고 클릭 순서를 기록합니다. 결과는 링크이며, ID와 색은 요소 쪽 값이 되고, 내부 여백은 남으며, 클래스와 두 클릭 핸들러가 함께 유지됩니다. 이처럼 다른 종류의 속성을 함께 관찰하면 단순한 태그 교체와 연결 보존의 차이를 확인할 수 있습니다.

## 함수를 주면 속성을 쓰는 책임도 넘어갑니다

같은 분기에서 함수형 `render`는 훨씬 짧게 처리됩니다. `render(props, state)`를 호출하고 그 결과를 바로 반환합니다. 반환한 요소를 다시 복제해서 props를 덧붙이는 단계가 없습니다. 이 점이 요소형 `render`와 가장 큰 차이입니다.

**렌더 함수(render function)**는 준비된 요소 속성과 상태를 각각 인자로 받습니다. 사용자는 그 속성을 원하는 요소에 펼치고, 상태를 보고 자식 내용이나 표현을 고를 수 있습니다. 하지만 펼치지 않았다면 라이브러리가 대신 붙여 주지 않습니다. 더 많은 선택권을 얻는 대신 최종 요소와의 연결을 직접 완성해야 합니다.

```tsx
// =======================
// 예제 2.5: 전달받았다고 자동으로 붙는 것은 아닙니다
// labs/04-base-ui/02-render-prop/reading-render.test.tsx
// =======================
  it('함수형 render는 상태를 받지만 반환 요소에 속성을 자동으로 붙이지 않는다', () => {
    const click = vi.fn()
    const callback = vi.fn((props: React.HTMLAttributes<HTMLElement>, state: { open: boolean }) => (
      <span>{`${String(state.open)}:${props.id}`}</span>
    ))
    function View() {
      return useRender({
        state: { open: true },
        props: { id: 'source', onClick: click },
        render: callback,
      })
    }
    const view = render(<View />)
    const span = view.getByText('true:source')

    fireEvent.click(span)

    expect(span.id).toBe('')
    expect(span.hasAttribute('data-open')).toBe(false)
    expect(click).not.toHaveBeenCalled()
    expect(callback.mock.calls[0][1]).toEqual({ open: true })
  })
```

렌더 함수가 받은 ID와 상태는 텍스트로 확인됩니다. 그러나 `span`에 props를 펼치지 않았으므로 ID도, 상태 속성도, 클릭 핸들러도 붙지 않습니다. 단순히 내부 호출을 감시하는 것보다 반환된 DOM에서 연결이 없음을 확인하는 편이 이 계약을 더 분명하게 보여 줍니다. 함수가 호출되었다는 사실만으로 헤드리스 컴포넌트의 동작이 연결되었다고 말할 수 없습니다.

왜 반환 요소를 다시 자동 병합하지 않을까요? 이 경로의 코드는 사용자가 준 함수를 최종 결정자로 둡니다. 함수가 특정 속성을 바꾸거나 전달하지 않기로 했다면, 뒤에서 다시 덧붙이는 것은 그 결정을 뒤집습니다. 요소를 전달하는 간단한 경로와 함수로 직접 조합하는 경로가 같은 API 안에 있지만, 자동화의 끝은 서로 다르게 정한 것입니다.

실무에서 사용자 정의 컴포넌트를 넣을 때도 같은 질문을 할 수 있습니다. 받은 속성을 실제 DOM까지 전달하는지, ref가 그 요소를 가리키는지, 이벤트를 임의로 덮어쓰지 않는지 확인합니다. Base UI는 사용자가 만든 컴포넌트의 내부 구현까지 대신 연결할 수 없습니다. 조합이 실패했을 때는 라이브러리가 계산한 props와 최종 DOM 사이에 어느 단계가 빠졌는지 보면 됩니다.

## 대문자 함수 이름에 경고하는 까닭

함수형 `render`를 보면 `render={MyButton}`도 자연스러워 보입니다. 하지만 이 코드는 `MyButton`을 JSX 요소로 만드는 것이 아니라 일반 함수처럼 호출합니다. React가 별도의 컴포넌트로 조정하는 경계와 다릅니다. 그래서 개발 환경에서 이름을 확인하는 경고가 있습니다.

```tsx
// =======================
// 예제 2.6: 컴포넌트처럼 보이는 함수에 주는 안내 (packages/react/src/internals/useRenderElement.tsx 201~223행)
// =======================
function warnIfRenderPropLooksLikeComponent(renderFn: { name: string }) {
  const functionName = renderFn.name;
  if (functionName.length === 0) {
    return;
  }

  if (!COMPONENT_IDENTIFIER_PATTERN.test(functionName)) {
    return;
  }

  if (!LOWERCASE_CHARACTER_PATTERN.test(functionName)) {
    return;
  }

  warn(
    `The \`render\` prop received a function named \`${functionName}\` that starts with an uppercase letter.`,
    'This usually means a React component was passed directly as `render={Component}`.',
    'Base UI calls `render` as a plain function, which can break the Rules of Hooks during reconciliation.',
    'If this is an intentional render callback, rename it to start with a lowercase letter.',
    'Use `render={<Component />}` or `render={(props) => <Component {...props} />}` instead.',
    'https://base-ui.com/r/invalid-render-prop',
  );
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/useRenderElement.tsx#L201-L223)

이 검사는 함수의 본문을 분석하지 않습니다. 이름이 비어 있으면 지나가고, 대문자로 시작하는 식별자 모양인지 확인하며, 소문자가 하나라도 있는지도 봅니다. 파일 앞의 패턴은 첫 글자가 대문자이고 뒤에는 영문자, 숫자, `$`가 오는 모양입니다. 따라서 대문자로 시작하는 모든 함수에 무조건 경고한다고 설명하면 정확하지 않습니다. 오류를 확정하는 장치가 아니라 흔한 오용을 알려 주는 장치입니다.

경고 뒤에도 함수는 호출됩니다. 이름만으로 컴포넌트인지 렌더 콜백인지 완전히 판단할 수 없기 때문입니다. 의도적으로 만든 콜백이라면 소문자로 시작하는 이름을 쓰라고 안내하고, 실제 컴포넌트라면 요소를 전달하거나 콜백 안에서 JSX로 만들라고 안내합니다. 이 두 대안은 겉모양을 바꾸는 요령이 아니라 React가 컴포넌트 경계를 보게 하는 방법입니다.

실습은 `RenderButton`이라는 함수를 전달하고 경고 호출과 최종 버튼을 확인합니다. 함수 안에서 훅을 잘못 호출하는 실패를 일부러 만들어 React 내부 오류 문구를 고정하지는 않습니다. 우리가 확인하려는 것은 Base UI가 이 이름에 개발 경고를 내면서도 호출 흐름은 계속한다는 계약입니다. 경고의 문장 자체보다 그 경계가 중요합니다.

앞에서 본 요소형 경로의 유효성 검사와 비교해 보면 정책도 다릅니다. 잘못된 요소는 렌더를 진행할 수 없으므로 오류를 던지지만, 컴포넌트처럼 보이는 함수는 의도한 콜백일 가능성이 있으므로 경고에 그칩니다. 입력의 모양만으로 확정할 수 있는 사실과 추측만 가능한 사실을 다르게 다룬 것입니다.

## 지연 요소는 props를 읽기 전에 풀어야 합니다

파일 앞부분에서 잠시 미뤄 둔 `unwrapLazyRenderProp`으로 돌아가겠습니다. 이 함수는 일반적인 태그 교체 설명에는 잘 나타나지 않는 호환성 경계입니다.

```tsx
// =======================
// 예제 2.7: 지연 래퍼를 유효한 요소로 풀 수 있을 때만 교체하기 (packages/react/src/internals/useRenderElement.tsx 146~155행)
// =======================
export function unwrapLazyRenderProp<Render>(render: Render): Render {
  // `$$typeof` is a React internal, absent from the public element types.
  if ((render as { $$typeof?: symbol | undefined } | undefined)?.$$typeof !== REACT_LAZY_TYPE) {
    return render;
  }
  // Keep the wrapper unless it unwraps to an element, so an invalid render prop is still
  // reported as one instead of silently falling back to the default element.
  const unwrapped = React.Children.toArray(render as React.ReactNode)[0];
  return React.isValidElement(unwrapped) ? (unwrapped as Render) : render;
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/useRenderElement.tsx#L146-L155)

`REACT_LAZY_TYPE`은 `Symbol.for('react.lazy')`입니다. 입력의 `$$typeof`가 그 값이 아니면 원래 입력을 그대로 돌려줍니다. 맞다면 `React.Children.toArray`로 풀어 본 뒤 첫 값이 유효한 요소인지 확인합니다. 유효할 때만 그 요소로 바꾸고, 그렇지 않으면 원래 래퍼를 유지합니다.

주석이 연결한 [React 이슈 #32392](https://github.com/react/react/issues/32392)는 React 19에서 비동기 서버 컴포넌트로부터 받은 자식을 클라이언트 컴포넌트의 `cloneElement`로 다룰 때 유효하지 않은 요소 타입 오류가 난다는 보고입니다. Base UI의 주석은 Flight 클라이언트가 요소 대신 지연 래퍼를 전달할 수 있고, 그 래퍼에는 읽으려는 `.props`나 `.ref`가 없다고 설명합니다. 그래서 두 속성을 읽기 전에 풀어야 합니다.

순서가 중요한 이유는 앞에서 이미 보았습니다. 속성을 계산할 때 대체 요소의 ref를 읽고, 평가할 때 대체 요소의 props를 읽습니다. 두 지점마다 호환성 분기를 복사하는 대신 시작점에서 요소를 정규화합니다. 이후 단계는 정상적인 요소를 대상으로 일할 수 있습니다. 다양한 입력 모양을 한 경계에서 정리하는 설계가 여기에서도 쓰입니다.

풀린 값이 유효한 요소가 아닐 때 기본 태그로 조용히 돌아가지 않는 것도 중요합니다. 그런 대체는 화면을 표시해 줄 수는 있지만 잘못된 `render` 입력을 숨깁니다. 원본 래퍼를 유지하면 뒤의 유효성 검사에서 문제를 보고할 수 있습니다. 호환성 처리가 오류를 정상 입력으로 바꾸는 임의의 복구 장치가 되어서는 안 된다는 선택입니다.

이 호환 경로의 설명은 원본 주석과 연결된 이슈를 읽은 근거입니다. 이 장의 jsdom 실습이 실제 서버 컴포넌트의 Flight 전송을 재현하는 것은 아닙니다. 일반 요소와 함수의 렌더 계약을 검증하는 테스트와 전송 계층의 재현은 다른 범위입니다. 내부 심벌과 비공개 필드를 흉내 낸 객체 하나로 서버 환경 전체를 확인했다고 말하지 않겠습니다.

## 기본 태그에만 붙는 작은 기본값

`render`가 없다면 마지막 경로는 `renderTag`입니다. 보통 태그는 `React.createElement`를 호출하지만 버튼과 이미지는 별도로 처리합니다.

```tsx
// =======================
// 예제 2.8: 기본 버튼과 이미지에만 준비하는 속성 (packages/react/src/internals/useRenderElement.tsx 225~233행)
// =======================
function renderTag(Tag: string, props: Record<string, any>) {
  if (Tag === 'button') {
    return <button type="button" {...props} key={props.key} />;
  }
  if (Tag === 'img') {
    return <img alt="" {...props} key={props.key} />;
  }
  return React.createElement(Tag, props);
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/useRenderElement.tsx#L225-L233)

버튼은 `type="button"`으로 출발합니다. 폼 안에서 버튼이 의도하지 않은 제출 동작을 갖지 않도록 하는 기본값입니다. 이미지는 빈 `alt`로 출발합니다. 하지만 둘 다 props를 뒤에 펼치므로 호출자가 명시한 값이 우선합니다. 모든 버튼을 영원히 일반 버튼으로 고정하거나, 의미 있는 이미지의 설명까지 비워 버리는 규칙은 아닙니다.

이미지의 빈 기본 설명을 모든 이미지의 접근성 처리가 끝났다는 보증으로 읽을 수도 없습니다. 이미지가 어떤 의미를 가지는지 아는 쪽은 사용자입니다. 이 함수는 일반적인 기본값과 덮어쓸 통로를 제공할 뿐입니다. 헤드리스라는 선택이 의미의 책임을 완전히 없애 주지 않는다는 점을 작은 태그 분기에서도 볼 수 있습니다.

더 미묘한 차이는 이 함수가 호출되는 경로입니다. 사용자가 `render={<button />}`을 주었다면 기본 태그가 버튼이어도 `renderTag`를 거치지 않습니다. 그래서 이 함수의 `type="button"`이 대체 요소에 자동으로 붙지 않습니다. 개별 컴포넌트가 `params.props`에 추가하는 속성은 별개지만, 렌더 유틸리티의 기본 태그 보정 자체는 대체 요소에 적용되지 않습니다.

```tsx
// =======================
// 예제 2.9: 기본 태그의 보정을 대체 요소까지 넓히지 않기
// labs/04-base-ui/02-render-prop/reading-render.test.tsx
// =======================
  it('대체 요소에는 기본 태그의 button type을 덧붙이지 않는다', () => {
    function View() {
      return useRender({ defaultTagName: 'button', render: <button>대체</button> })
    }
    const view = render(<View />)

    expect(view.getByRole('button').hasAttribute('type')).toBe(false)
  })
```

이 테스트는 `button.type` 프로퍼티 대신 HTML 속성의 존재를 확인합니다. 브라우저가 해석한 기본 프로퍼티 값과 Base UI가 실제로 붙인 속성을 구별하기 위해서입니다. 소스에서 특정 속성을 추가한다는 주장을 확인하려면, 환경이 별도로 제공하는 기본값에 가려지지 않는 관찰을 골라야 합니다.

`key`도 props를 펼친 뒤 명시합니다. 최종 요소 생성에 쓰이는 값이지만 일반 DOM 속성과 같은 방식으로 관찰할 대상은 아닙니다. 이처럼 요소를 만드는 마지막 몇 줄에는 DOM의 속성 규칙과 React 요소의 규칙이 함께 있습니다. 이 둘을 구분하면 무엇을 DOM에서 검사하고 무엇을 렌더 구조에서 읽어야 할지 정할 수 있습니다.

## 공개 useRender는 같은 구현으로 들어오는 얇은 입구입니다

지금까지 읽은 함수는 내부 구현이었습니다. 실제 실습에서 import한 `useRender`는 얼마나 다를까요?

```ts
// =======================
// 예제 2.10: 공개 훅에서 내부 렌더 구현으로 연결하기 (packages/react/src/use-render/useRender.ts 11~19행)
// =======================
export function useRender<
  State extends Record<string, unknown>,
  RenderedElementType extends Element,
  Enabled extends boolean | undefined = undefined,
>(
  params: useRender.Parameters<State, RenderedElementType, Enabled>,
): useRender.ReturnValue<Enabled> {
  return useRenderElement(params.defaultTagName ?? 'div', params, params);
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/use-render/useRender.ts#L11-L19)

기본 태그가 없으면 `div`를 고르고, 같은 매개변수 객체를 내부 함수의 두 자리에 넘깁니다. 하나는 렌더 사용자화를 읽는 자리이고 다른 하나는 상태와 ref, 요소 속성을 읽는 자리입니다. 공개 훅이 같은 구현을 사용하므로, 우리가 만든 실험도 별도의 모방 구현이 아니라 실제 컴포넌트가 사용하는 규칙을 확인합니다.

그렇다고 공개 타입과 내부 타입이 완전히 같지는 않습니다. 내부 `props`에는 여러 객체와 getter를 담은 배열이 들어올 수 있지만, 공개 `useRender`의 `props`는 객체로 선언되어 있습니다. 공개 매개변수 타입은 상태, 상태 매핑, ref, 활성 여부, 기본 태그 등을 명시합니다. 내부에 더 많은 조합 경로가 있다는 이유만으로 사용자 코드에서도 모두 같은 타입으로 허용된다고 설명하면 안 됩니다.

반환 타입에는 `Enabled`가 사용됩니다. `false`인 경우 `null`, 그 외에는 React 요소라는 관계를 표현합니다. 실행 코드의 비활성 분기와 타입의 분기가 같은 결정을 가리킵니다. 타입 단언이 보이더라도 실제로 아무것도 렌더하지 않는 조건은 앞에서 확인한 실행 분기에 있습니다. 타입만으로 런타임 결과가 만들어지는 것은 아닙니다.

파일 뒤의 `ComponentProps`, `ElementProps`, `RenderProp` 같은 타입은 사용자 정의 컴포넌트의 공개 모양을 적을 수 있도록 돕습니다. 이들은 DOM을 만들거나 이벤트를 실행하지 않습니다. 같은 파일에서 실행 함수와 타입 도구를 나누어 읽으면 짧은 구현 뒤에 많은 선언이 이어지는 이유를 이해할 수 있습니다. 공통 렌더 규칙은 한 곳에 두고, 그 규칙을 사용하는 컴포넌트의 입력 모양은 여러 형태로 표현하는 것입니다.

## 정리하면

- 렌더 과정은 속성 계산과 요소 선택으로 나뉩니다. 비활성 상태에서도 ref 훅의 순서는 유지합니다.
- 요소형 `render`는 `mergeProps`로 속성을 합친 뒤 복제하고, 미리 병합한 ref를 최종 결과에 다시 넣습니다.
- 함수형 `render`는 속성과 상태를 받지만, 반환 요소에 그 속성을 연결할 책임은 호출한 함수에 있습니다.
- 대문자 함수 이름 경고는 컴포넌트를 일반 함수로 잘못 호출하는 상황을 안내합니다. 지연 요소 보정은 props와 ref를 읽기 전에 수행합니다.
- 버튼과 이미지의 기본 속성은 기본 태그 경로에서만 준비하며, 공개 `useRender`도 같은 내부 구현을 사용합니다.

제가 이 파일에서 중요하게 보는 점은 사용자화 API가 무엇을 바꾸는지뿐 아니라 무엇을 이어 주는지 설명해야 한다는 사실입니다. 요소를 바꾸는 권한을 열어 두면서 ref와 이벤트를 잃지 않으려면, 병합의 순서와 자동화가 끝나는 지점이 명확해야 합니다. 짧은 `render` 속성 하나가 실제로는 그런 연결의 계약이었습니다.

다음 장에서는 이 연결을 맡은 `mergeProps`를 읽겠습니다. 특히 오른쪽 핸들러가 먼저 실행되는 이유와, 브라우저 기본 동작을 막는 일과 Base UI 핸들러를 막는 일이 왜 별도의 통로인지 확인해 보겠습니다.
