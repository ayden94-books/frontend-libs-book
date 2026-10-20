# 11장. 읽는 순간 구독이 시작됩니다

오류 메시지만 보여 주는 컴포넌트가 왜 dirty 변화에도 다시 실행되어야 할까요? 폼 코어를 리액트 바깥으로 옮겼어도 모든 알림을 모든 화면에 전달하면 비용은 다른 곳으로 이동했을 뿐입니다. 저는 `formState`를 평범한 상태 객체라고 생각하다가, 속성을 읽는 코드에 기록 동작이 숨어 있다는 것을 보고 이 구조를 다시 보게 됐습니다.

React Hook Form은 화면이 어떤 상태 키를 읽었는지 기억합니다. 그리고 알림이 왔을 때 그 키와 관련이 있는지 확인합니다. 이번 장에서는 `getProxyFormState`와 `shouldRenderFormState`, `useFormState`를 이어 읽겠습니다. 프록시라는 이름이 실제로 어떤 자바스크립트 문법을 사용하는지도 소스에서 확인해 보겠습니다.

## 프록시지만 new Proxy는 없습니다

```ts
// =======================
// 예제 11.1: 상태 속성을 getter로 만드는 전체 핵심 (src/logic/getProxyFormState.ts 14~32행)
// =======================
  const result = {} as typeof formState;

  for (const key in formState) {
    Object.defineProperty(result, key, {
      get: () => {
        const _key = key as keyof FormState<TFieldValues> & keyof ReadFormState;

        if (control._proxyFormState[_key] !== VALIDATION_MODE.all) {
          control._proxyFormState[_key] = !isRoot || VALIDATION_MODE.all;
        }

        localProxyFormState && (localProxyFormState[_key] = true);
        return formState[_key];
      },
    });
  }

  return result;
};
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getProxyFormState.ts#L14-L32)

원본은 `Object.defineProperty`로 각 키에 getter를 정의합니다. `new Proxy`의 get 트랩을 사용하지 않습니다. 여기서 **프록시(proxy)**는 읽기 사이에 다른 동작을 끼우는 역할을 가리키는 이름입니다. 이름만 보고 구현 기법을 단정하지 않는 것이 소스를 읽는 첫걸음입니다.

getter가 실행되면 먼저 관심 표시를 남기고 실제 `formState`의 값을 반환합니다. 사용자는 `formState.errors`처럼 평범한 속성 접근을 하지만, 내부에는 “이 화면은 errors를 읽었습니다”라는 기록이 생깁니다. 구독 목록과 렌더에서 읽는 키를 별도로 두 번 작성하지 않게 하는 설계입니다.

이 방식은 모든 중첩 객체를 재귀 프록시로 감싸지 않습니다. 최상위 `errors`를 읽으면 errors 키에 관심이 기록되고, 그 안의 `profile.name`까지 자동으로 별도 경로 구독이 생기는 것은 아닙니다. 상태 종류의 구독과 필드 이름 범위의 구독은 서로 다른 장치입니다. 이름 범위는 `useFormState` 옵션과 코어의 필터가 담당합니다.

getter는 클로저로 전달받은 `formState`를 읽습니다. 언제나 코어의 최신 객체를 직접 조회하는 live view라고 생각하면 안 됩니다. 해당 렌더의 상태 스냅샷을 감싼 표면입니다. 새 알림으로 리액트 상태가 바뀌면 훅이 새 프록시 표면을 만들고, 다음 렌더에서 새 값을 읽습니다.

## root의 관심과 자식의 관심은 다르게 기록됩니다

코어의 `_proxyFormState`에는 true 또는 `'all'`이 들어갈 수 있습니다. 루트에서 읽으면 `'all'`을 기록하고, 지역 상태 훅에서 읽으면 true를 기록합니다. 여기서 all은 검증 모드 all과 같은 문자열 상수를 사용하지만 의미는 구독 범위입니다. 같은 상수를 참조한다고 두 기능이 같은 정책을 뜻하지는 않습니다.

왜 boolean 하나로 끝내지 않을까요? 자식이 isDirty를 읽었다고 폼 루트까지 그 변화로 다시 렌더링해야 하는 것은 아닙니다. 코어는 해당 상태를 계산할 필요가 있다는 사실은 알아야 하지만, 루트가 그 상태를 직접 읽었다는 표시와는 구분해야 합니다. 계산의 필요성과 렌더의 소유 위치를 나눈 것입니다.

이미 root 관심인 all이 기록되었다면 자식 getter가 그것을 true로 낮추지 않습니다. 한 자식의 읽기가 루트의 기존 요구를 지우면 루트 화면이 갱신되지 않을 수 있기 때문입니다. 관심 정보는 서로 덮어쓰는 단순한 마지막 값이 아니라, 더 넓은 요구를 보존하는 방향으로 쌓입니다.

`localProxyFormState`가 있으면 그 객체에도 true를 씁니다. 이 지역 표시는 특정 `useFormState` 호출이 어떤 키를 읽었는지 나타냅니다. 코어 전체의 계산 관심과 지역 렌더의 관심을 함께 기록하는 셈입니다. 둘 중 하나만 있으면 필요한 계산을 놓치거나 불필요한 루트 렌더를 만들기 쉽습니다.

이 구분은 자동 최적화처럼 보이지만 원리가 분명합니다. 읽기 시점에 관심을 등록하고, 알림 시점에 그 관심을 검사합니다. 개발자는 같은 데이터를 여러 곳에 복사하지 않고도 상태를 소비하는 위치를 옮겨 렌더 범위를 바꿀 수 있습니다.

## 읽지 않은 키는 조건식에 숨어 있을 수 있습니다

getter는 실제로 실행될 때만 기록됩니다. 조건식의 앞부분에서 short-circuit가 일어나 뒤의 `isValid` 접근이 실행되지 않으면, 그 렌더에서는 isValid 관심이 등록되지 않을 수 있습니다. 화면에 필요한 상태를 구조 분해로 먼저 읽는 패턴이 이해하기 쉬운 이유입니다. 읽기와 사용 조건을 분리하면 무엇을 구독하는지 코드에서 보입니다.

그렇다고 모든 키를 미리 읽는 것이 좋은 것은 아닙니다. 필요하지 않은 상태를 읽으면 계산과 알림의 범위가 넓어질 수 있습니다. 제출 버튼이 isSubmitting만 필요하다면 그 키만 읽고, 오류 목록은 errors를 읽는 별도 컴포넌트에서 구독할 수 있습니다. 정보가 필요한 위치와 읽기 위치를 맞추는 편이 좋습니다.

이벤트 핸들러 안에서만 상태를 읽는 경우도 렌더 구독과 구분해야 합니다. 클릭할 때 현재 오류를 한 번 확인하려는 것인지, 오류가 바뀔 때마다 화면을 갱신하려는 것인지 의도가 다릅니다. getter가 언제 호출되었는지는 구독 준비 시점에 영향을 줍니다. 렌더에 필요한 상태는 렌더 과정에서 명확히 읽는 편이 동작을 예측하기 쉽습니다.

원본은 매 렌더마다 관심 표시를 모두 false로 지우는 구조가 아닙니다. 한 번 읽은 키의 관심이 누적될 수 있습니다. 따라서 “이번 렌더에서 읽지 않았으니 즉시 구독이 해제됩니다”라는 모델은 맞지 않습니다. 이 getter는 읽기 추적을 제공하지만 완전한 동적 의존성 그래프를 매번 재구성하는 엔진은 아닙니다.

## 평범한 객체 복사와도 차이가 있습니다

`Object.defineProperty` 호출에는 enumerable을 true로 지정하지 않습니다. 따라서 이 getter 표면을 객체 전개로 복사하는 일이 직접 속성을 읽는 것과 같다고 가정하면 안 됩니다. 타입은 FormState처럼 보이지만 런타임 속성 기술자는 평범한 객체 리터럴과 다릅니다.

필요한 키를 직접 구조 분해하면 해당 getter를 읽습니다. 반면 모든 키를 열거해 평범한 스냅샷을 만들려는 코드는 어떤 속성이 열거 가능한지부터 확인해야 합니다. 이 소스는 `formState`를 자유롭게 복제할 DTO보다, 상태 접근을 기록하는 읽기 표면으로 설계합니다.

이 사실을 애플리케이션의 내부 구현 세부에 과도하게 의존할 이유는 없습니다. 공식 공개 사용 형태처럼 필요한 속성을 직접 읽으면 됩니다. 다만 디버깅 중 객체를 펼쳤는데 예상한 필드가 보이지 않는 상황을 데이터가 없어진 것으로 해석하지 않도록, 실제 getter 구현을 아는 것이 도움이 됩니다.

비슷한 프록시 설계를 다른 코드에 적용할 때는 열거 가능성과 속성 기술자도 계약의 일부입니다. get만 정의했다고 객체 리터럴의 모든 동작이 그대로 보존되는 것은 아닙니다. 읽기 인터페이스를 감싸는 장치는 사용자가 어떤 문법으로 접근하는지까지 고려해야 합니다.

## 알림의 키와 관심의 키를 비교합니다

```ts
// =======================
// 예제 11.2: 상태 알림을 렌더 후보로 판정 (src/logic/shouldRenderFormState.ts 9~28행)
// =======================
export default <T extends FieldValues, K extends ReadFormState>(
  formStateData: Partial<FormState<T>> & {
    name?: InternalFieldName;
    values?: T;
  },
  _proxyFormState: K,
  isRoot?: boolean,
) => {
  const keys = Object.keys(formStateData).filter((key) => key !== 'name');

  return (
    !keys.length ||
    (isRoot && keys.length >= Object.keys(_proxyFormState).length) ||
    keys.find(
      (key) =>
        _proxyFormState[key as keyof ReadFormState] ===
        (!isRoot || VALIDATION_MODE.all),
    )
  );
};
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/shouldRenderFormState.ts#L9-L28)

`shouldRenderFormState`는 payload에서 name을 제외한 키 목록을 한 번 만듭니다. name은 상태 종류가 아니라 사건의 주소이기 때문입니다. 그다음 키가 없거나, 루트의 넓은 알림 조건에 해당하거나, 관심 있는 키를 찾으면 truthy 결과를 반환합니다.

이 함수는 이전값과 새값을 깊게 비교하지 않습니다. 그런 비교는 오류나 dirty를 계산하고 알림을 만드는 쪽에서 이미 수행될 수 있습니다. 여기서는 어떤 종류의 상태가 알림에 들어 있는지를 봅니다. 함수 이름에 render가 들어 있다고 최종 화면의 변화량까지 계산하는 것은 아닙니다.

또한 반환값이 항상 boolean은 아닙니다. `keys.find`가 찾은 키 문자열을 반환할 수 있습니다. 코어는 조건식에서 이를 사용하므로 truthy이면 충분합니다. 원본 테스트도 `'isDirty'` 같은 키를 기대합니다. 내부 도우미의 이름과 반환 타입을 읽을 때 이런 작은 차이를 놓치지 않는 것이 좋습니다.

name만 있는 알림은 name을 제외하면 키가 없습니다. 이 경우 통과합니다. 루트 watch처럼 특정 값 변화가 이미 다른 경로에서 관심 있는 것으로 판정되어 이름만 보내는 경우를 연결할 수 있습니다. “비어 있는 payload는 무조건 의미가 없습니다”라고 간주하지 않는 이유입니다.

루트에서는 들어온 상태 키 수가 관심 객체의 키 수 이상인 넓은 알림도 통과시킵니다. reset처럼 여러 상태를 함께 알리는 상황과 일반 필드별 부분 알림을 구분하는 조건입니다. 이 함수가 모든 키의 실제 값 변화를 비교하지 않는다는 점을 다시 확인할 수 있습니다.

## root에서는 true만으로 렌더하지 않습니다

마지막 비교는 `!isRoot || VALIDATION_MODE.all`입니다. 지역 구독이면 true를 찾고, 루트 구독이면 all을 찾습니다. 그래서 자식이 읽어서 코어에 true로 표시된 키가 바뀌어도, 루트가 직접 읽지 않았다면 그 부분 알림만으로 루트를 깨우지 않을 수 있습니다.

원본 테스트는 이 차이를 두 사례로 나눕니다. root 구독에서 관심 값이 all이면 해당 키를 반환하지만 true만 있으면 undefined를 반환합니다. getter와 렌더 필터를 따로 읽으면 이 문자열의 의미를 놓치기 쉽습니다. 쓰는 쪽과 읽는 쪽의 조건을 연결해야 계약이 완성됩니다.

이 구조는 전역적인 계산 필요성과 지역적인 표시 필요성을 동시에 다룹니다. 자식 하나가 isValid를 읽으면 검증 결과를 계산할 이유는 생기지만, 폼을 그리는 부모까지 모든 유효성 변화에 참여할 필요는 없습니다. 최적화의 단위가 저장소 하나가 아니라 구독자별 관심이라는 것을 보여 줍니다.

다만 부모가 이미 같은 키를 읽고 있다면 자식으로 표시를 옮겼다고 루트 구독이 자동으로 사라진다고 보장할 수 없습니다. 읽기 위치를 설계할 때는 실제 루트의 접근도 함께 정리해야 합니다. 화면을 나누는 것과 구독을 나누는 것은 관련되어 있지만 별도의 코드 변경입니다.

## useFormState는 자기만의 리액트 상태를 가집니다

```ts
// =======================
// 예제 11.3: 지역 스냅샷과 읽기 표시를 준비 (src/useFormState.ts 38~55행)
// =======================
  const getCurrentFormState = () => ({
    ...control._formState,
    defaultValues:
      control._defaultValues as FormState<TFieldValues>['defaultValues'],
  });

  const [formState, updateFormState] =
    React.useState<FormState<TFieldValues>>(getCurrentFormState);
  const _localProxyFormState = React.useRef({
    isDirty: false,
    isLoading: false,
    dirtyFields: false,
    touchedFields: false,
    validatingFields: false,
    isValidating: false,
    isValid: false,
    errors: false,
  });
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useFormState.ts#L38-L55)

`useFormState`는 코어의 현재 상태에서 자기 리액트 상태를 초기화합니다. 그리고 지역 관심 객체를 ref에 보관합니다. 같은 control을 받더라도 이 훅을 호출한 컴포넌트마다 별도의 화면 상태와 관심 표시가 생깁니다. 이것이 렌더를 호출 위치에 격리하는 핵심입니다.

초기 스냅샷에는 코어의 기본값도 함께 넣습니다. 전체 폼 상태와 기본값 저장소가 내부에서는 분리되어 있지만, 화면에서는 formState.defaultValues라는 읽기 표면을 제공할 수 있습니다. 내부 저장 위치와 공개 객체의 모양이 반드시 일대일일 필요는 없습니다.

지역 관심 객체는 값이 아니라 boolean 표시입니다. `isDirty: false`는 폼이 깨끗하다는 뜻이 아니라 아직 이 훅이 isDirty를 읽지 않았다는 뜻입니다. 이름이 같기 때문에 실제 상태와 관심 상태를 혼동하기 쉽습니다. 하나는 데이터이고 다른 하나는 데이터를 계산하고 전달할 필요성에 관한 메타데이터입니다.

이 ref는 리렌더 때문에 초기화되지 않습니다. 매 렌더 새로 false 객체를 만들면 이전에 기록한 관심과 이미 설치한 구독이 다른 객체를 볼 수 있습니다. 읽기 기록의 수명도 훅 인스턴스의 수명과 맞춰야 합니다. 1장에서 코어를 ref에 보관한 것과 같은 수명 문제를 더 작은 단위에서 해결합니다.

## 이름 필터와 상태 키 필터는 함께 적용됩니다

```ts
// =======================
// 예제 11.4: 지역 상태 구독과 해제 (src/useFormState.ts 60~82행)
// =======================
  useIsomorphicLayoutEffect(() => {
    resyncIfNeeded(!disabled, getCurrentFormState, updateFormState);

    const unsubscribe = control._subscribe({
      name,
      formState: _localProxyFormState.current,
      exact,
      callback: (formState) => {
        !disabled &&
          updateFormState({
            ...control._formState,
            ...formState,
            defaultValues:
              control._defaultValues as FormState<TFieldValues>['defaultValues'],
          });
      },
    });

    return () => {
      unsubscribe();
      snapshot(!disabled, getCurrentFormState);
    };
  }, [control, name, disabled, exact, resyncIfNeeded, snapshot]);
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useFormState.ts#L60-L82)

구독 요청에는 name, exact, 지역 관심 객체가 들어갑니다. 코어의 `_subscribe`는 이름 관계를 먼저 확인하고 상태 키 필터도 통과한 경우 콜백을 호출합니다. 오류라는 종류가 맞더라도 관련 없는 필드의 오류라면 해당 지역 화면을 갱신할 필요가 없을 수 있습니다.

name을 지정했다고 반환 데이터에서 다른 이름의 상태를 잘라 내는 것은 아닙니다. 콜백은 코어 상태와 payload를 합쳐 지역 상태를 갱신합니다. name은 주로 어떤 알림에 반응할지 정하는 범위입니다. 따라서 `useFormState({ name: 'email' })`가 이메일만 들어 있는 완전히 별도의 폼 상태를 만드는 것은 아닙니다.

이 차이는 전체 상태인 isDirty를 읽을 때 중요합니다. 특정 이름으로 알림을 좁히면서 폼 전체 플래그를 기대하면 다른 필드의 변경이 항상 같은 시점에 전달된다고 가정할 수 없습니다. 필드별 수정 여부를 원한다면 dirtyFields의 해당 경로와 이름 구독을 함께 생각해야 합니다. 데이터 의미와 알림 범위가 맞아야 화면도 정확합니다.

exact는 이름 관계를 얼마나 엄격하게 볼지 정합니다. 자세한 문자열 조건은 다음 장에서 읽겠지만, 상태 키를 정확하게 구독한다는 뜻이 아니라 필드 이름 일치 방식의 옵션입니다. 두 필터의 축을 구분하면 왜 errors를 읽는 것만으로는 필드 하나의 구독이 되지 않는지 이해할 수 있습니다.

## disabled는 폼을 비활성화하는 옵션과 다릅니다

이 훅의 disabled는 지역 구독 결과를 리액트 상태에 반영할지에 사용됩니다. 콜백 안에서도 `!disabled`를 확인합니다. 입력 DOM의 disabled나 폼 전체의 검증 제외와 같은 뜻으로 읽으면 안 됩니다. 옵션이 선언된 API의 책임에 따라 같은 단어도 다른 동작을 가집니다.

이펙트의 의존성에는 control, name, disabled, exact가 있습니다. 이름이나 범위가 바뀌면 이전 구독을 해제하고 새 구독을 설치합니다. 이때 기존 연결을 남겨 두면 한 화면이 이전 필드와 새 필드의 알림을 모두 받을 수 있습니다. 선택 구독의 정확성에는 필터 조건뿐 아니라 구독의 교체 수명도 필요합니다.

정리 함수는 unsubscribe를 호출하고 재연결용 스냅샷을 남깁니다. 기준 버전은 `useResyncOnReconnect`를 통해 연결이 끊겼다 돌아올 때 상태를 맞출 경로를 갖습니다. 단순히 “마운트할 때 구독하고 언마운트할 때 해제합니다”로만 설명하면 이 재연결 상태 확인을 놓칠 수 있습니다.

이 장의 실습은 일반적인 마운트와 해제, 필드별 오류 구독을 확인합니다. Activity의 모든 숨김·재표시 조합까지 실행했다고 주장하지 않습니다. 코드는 재연결 장치를 포함하지만, 테스트가 다룬 경계와 읽기만 한 경계는 구분해서 보고해야 합니다.

## isValid 읽기는 계산을 요청할 수도 있습니다

```ts
// =======================
// 예제 11.5: 유효성 계산 요청과 지역 프록시 반환 (src/useFormState.ts 84~98행)
// =======================
  React.useEffect(() => {
    _localProxyFormState.current.isValid && control._setValid(true);
  }, [control]);

  return React.useMemo(
    () =>
      getProxyFormState(
        formState,
        control,
        _localProxyFormState.current,
        false,
      ),
    [formState, control],
  );
}
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useFormState.ts#L84-L98)

지역에서 isValid를 읽었다면 이펙트가 `control._setValid(true)`를 호출합니다. 화면이 이 값을 필요로 한다는 사실이 계산을 켜는 요청이 될 수 있습니다. 상태 읽기는 알림 필터만 바꾸는 것이 아니라 아직 계산하지 않은 파생 상태를 준비하도록 만들기도 합니다.

따라서 성능을 분석할 때 “리렌더가 몇 번인가”만 세면 일부 비용을 놓칩니다. isValid를 새로 읽으면 전체 규칙 확인이 필요할 수 있고, errors만 읽는 경우와 다른 작업량을 가질 수 있습니다. 구독하는 데이터의 의미가 계산 비용과 연결됩니다. 항상 모든 상태를 펼쳐 보관하는 패턴은 이 선택성을 약하게 만들 수 있습니다.

마지막 `getProxyFormState` 호출의 네 번째 인자는 false입니다. 이 훅이 루트가 아니라 지역 소비자임을 표시합니다. 같은 getter 구현을 사용하되 전역 관심에는 true를 남기고 지역 관심을 기록합니다. 1장의 useForm은 기본 인자인 root 모드를 사용했으므로, 두 훅이 같은 함수를 다른 계약으로 재사용하는 것입니다.

`useMemo`는 상태와 control이 바뀌었을 때 새 읽기 표면을 만듭니다. 관심 ref 자체는 유지됩니다. 오래 살아야 할 관심 기록과 렌더에 맞춰 바뀌어야 할 값 표면을 다시 분리합니다. 이 장 전체의 구조가 수명이 다른 정보를 나누는 반복이라는 것을 볼 수 있습니다.

## 루트에서 꺼내 자식에게 주면 구독도 옮겨질까요

루트에서 `const { errors } = formState`로 읽은 뒤 자식에게 errors를 prop으로 주면 읽기는 이미 루트에서 일어났습니다. 자식이 화면을 그리더라도 관심 표시는 루트 getter에 남습니다. 컴포넌트 파일을 나누는 것만으로 구독 위치가 바뀌지는 않습니다.

반면 부모는 control만 넘기고 자식이 `useFormState`를 호출해 errors를 읽으면 지역 상태 갱신이 자식에 생깁니다. 같은 코어를 사용하지만 리액트 상태의 소유 위치가 달라집니다. 렌더 범위를 좁히는 핵심은 데이터 전달의 외형보다 누가 구독 상태를 소유하는지입니다.

물론 부모가 다른 이유로 렌더링하면 일반적인 리액트 자식 렌더 규칙이 적용됩니다. useFormState가 부모로부터 오는 모든 렌더를 차단하는 것은 아닙니다. 이 훅이 격리하는 것은 폼 상태 알림이 직접 일으키는 갱신입니다. 메모이제이션이나 부모 props의 안정성은 별도의 문제입니다.

실습에서 렌더 횟수를 세는 이유도 이 경계를 확인하기 위해서입니다. 부모를 일부러 다시 렌더시키지 않은 상태에서 특정 오류를 넣고, 해당 상태를 구독한 자식만 반응하는지 봅니다. 폼 라이브러리의 알림과 리액트 부모 렌더를 섞으면 어떤 장치가 일을 줄였는지 판단하기 어렵습니다.

## errors만 읽은 화면에 dirty 알림을 보내 봅니다

실제 패키지 테스트는 errors만 읽는 컴포넌트와 dirtyFields만 읽는 컴포넌트를 나눕니다. 값을 바꾸어 dirty가 생길 때 오류 화면이 불필요하게 다시 실행되지 않는지 확인할 수 있습니다. 반대로 setError를 호출하면 오류 화면이 새 메시지를 보여 주어야 합니다. 알림을 막기만 하고 필요한 갱신도 놓치는 구현은 실패해야 합니다.

이 테스트에서는 마운트가 끝난 뒤의 렌더 횟수를 기준으로 사용합니다. 초기 준비와 구독 설치에서 생기는 렌더를 입력 변경 비용과 분리하기 위해서입니다. 또한 상태의 실제 표시값을 함께 확인합니다. 렌더 횟수 하나만 맞추는 것은 올바른 상태 전달을 증명하지 못합니다.

이름을 지정한 오류 화면에서는 다른 이름에 오류를 넣는 사례도 필요합니다. 상태 종류가 errors로 같더라도 이름 필터가 관련 없는 변경을 걸러내는지 확인합니다. 그리고 관심 이름의 오류를 지웠을 때 화면도 지워지는지 봅니다. 생성과 해제 양쪽을 검사해야 오래된 오류가 남는 문제를 잡을 수 있습니다.

해제 뒤에는 새 알림으로 화면을 갱신하지 않아야 합니다. 실제 훅의 cleanup과 코어 구독 해제가 연결되었는지 확인하는 부분입니다. 단순히 콜백을 mock으로 바꾸어 함수 호출 횟수만 검사하면 리액트 연결의 누락을 놓칠 수 있으므로, 필요한 사례는 실제 훅을 렌더링해 확인합니다.

## 선택 구독은 데이터를 더 작게 만드는 기술이 아닙니다

이 장의 구조를 보면 코어는 여전히 전체 폼 상태를 알고 있습니다. 지역 훅도 콜백에서 전체 상태를 바탕으로 스냅샷을 만들 수 있습니다. 최적화는 전체 데이터를 여러 작은 저장소로 찢는 데서만 나오지 않습니다. 어떤 변화가 누구의 화면 작업을 요구하는지 분리하는 것만으로도 효과가 있습니다.

이 방식의 장점은 관련된 상태를 한 코어에서 일관되게 유지할 수 있다는 것입니다. reset이나 제출처럼 여러 필드가 함께 바뀌는 작업은 같은 저장소에서 수행하고, 화면은 자기 관심에 따라 반응합니다. 반면 필터와 관심 추적이 잘못되면 필요한 알림을 놓칠 수 있으므로 그 경계가 테스트의 중요한 대상이 됩니다.

선택 구독을 설계할 때는 발행 payload도 중요합니다. 매번 모든 상태 키를 보내면 어떤 종류가 실제로 달라졌는지 필터가 활용할 정보가 줄어듭니다. 원본 코어가 dirty, touched, errors의 변화에 맞춰 부분 payload를 만드는 이유가 여기에 있습니다. 읽기 추적과 부분 알림은 함께 있어야 의미가 커집니다.

두 화면이 같은 control을 사용해도 읽은 상태 키가 다르면 다른 알림에 반응합니다. 렌더 증가분과 실제 표시값을 함께 확인합니다.

```tsx
// =======================
// 예제 11.6: 상태 키별 렌더 격리
// labs/02-react-hook-form/11-form-state/reading-form-state.test.tsx
// =======================
it('errors만 읽은 화면은 dirty 변화에 다시 렌더하지 않습니다', () => {
  const { result } = renderHook(() => useForm<Values>({ defaultValues: { name: '', city: '' } }))
  const renders = { errors: 0, dirty: 0 }
  function Errors({ control }: { control: Control<Values> }) {
    renders.errors++
    const { errors } = useFormState({ control })
    return <output aria-label="error">{errors.name?.message}</output>
  }
  function Dirty({ control }: { control: Control<Values> }) {
    renders.dirty++
    const { dirtyFields } = useFormState({ control })
    return <output aria-label="dirty">{String(!!dirtyFields.name)}</output>
  }
  const view = render(<><Errors control={result.current.control} /><Dirty control={result.current.control} /></>)
  const baseline = { ...renders }

  act(() => result.current.setValue('name', 'Ada', { shouldDirty: true }))

  expect(renders.errors).toBe(baseline.errors)
  expect(renders.dirty).toBeGreaterThan(baseline.dirty)
  expect(view.getByLabelText('dirty').textContent).toBe('true')
  act(() => result.current.setError('name', { type: 'server', message: 'taken' }))
  expect(view.getByLabelText('error').textContent).toBe('taken')
})
```

## 정리하면

- formState는 최상위 속성 getter가 읽기를 기록하는 표면입니다.
- 코어의 계산 관심, 루트 렌더 관심, 지역 훅 관심은 서로 구분됩니다.
- 렌더 필터는 payload의 상태 키를 보고 이름 필터는 필드 경로를 봅니다.
- useFormState는 자체 리액트 상태를 가져 폼 알림의 갱신 위치를 옮깁니다.
- 필요한 값을 실제로 읽는 시점과 위치가 구독의 일부가 됩니다.

제가 이 코드에서 배운 점은 상태를 읽는 행위도 API가 될 수 있다는 것입니다. 별도 구독 목록을 적지 않아도 읽기와 관심을 연결할 수 있지만, 그만큼 어디서 읽는지가 중요해집니다. 다음 장에서는 상태 키가 아니라 값의 이름을 구독하겠습니다. watch와 useWatch가 같은 값을 보면서도 다른 컴포넌트를 갱신하는 이유를 살펴보겠습니다.
