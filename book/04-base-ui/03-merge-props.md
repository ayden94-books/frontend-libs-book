# 3장. 두 onClick을 하나의 버튼에 넣기

버튼의 props를 합치는 코드는 짧게 쓸 수 있습니다. 앞의 객체를 펼치고 뒤의 객체를 펼치면 됩니다. 저도 처음 `mergeProps`라는 이름을 보았을 때는 그런 펼치기를 감싼 도구라고 생각했습니다. 그런데 닫기 버튼에 사용자의 `onClick`을 더하는 순간 질문이 달라졌습니다. 사용자의 핸들러를 남기면 내부 닫기 동작은 어디로 갈까요? 둘 다 실행한다면 어느 쪽이 먼저여야 할까요?

지난 장의 `useRenderElement`는 이 결정을 `mergeProps`에 맡겼습니다. 이 파일은 일반 속성, 이벤트 핸들러, 클래스, 스타일을 서로 다른 규칙으로 합칩니다. 같은 이름의 값이 충돌한다는 모양은 같아도, 각 값이 표현하는 책임이 다르기 때문입니다. 이번 장에서는 병합의 입구에서 시작해 실행 순서와 중단, 그리고 자동 병합을 벗어나는 함수 입력까지 읽겠습니다.

> 이 장은 Base UI 1.9.0의 `packages/react/src/merge-props/mergeProps.ts`를 기준으로 합니다. 실습은 `@base-ui/react/merge-props`에서 실제 `mergeProps`와 `mergePropsN`을 가져옵니다.

## 객체를 읽는 순서와 핸들러를 부르는 순서는 다릅니다

파일 앞부분에는 두 개부터 다섯 개까지의 입력을 받는 오버로드가 있습니다. 입력은 props 객체일 수도 있고, 앞에서 합친 props를 받아 새 props를 반환하는 함수일 수도 있으며, `undefined`일 수도 있습니다. 실행 구현은 고정된 다섯 자리를 차례로 확인합니다.

```ts
// =======================
// 예제 3.1: 왼쪽부터 입력을 병합하는 실행 부분 (packages/react/src/merge-props/mergeProps.ts 61~83행)
// =======================
export function mergeProps(a: any, b: any, c?: any, d?: any, e?: any) {
  if (!c && !d && !e && !a) {
    return createInitialMergedProps(b);
  }

  // We need to mutably own `merged`.
  let merged = createInitialMergedProps(a);

  if (b) {
    merged = mergeInto(merged, b);
  }
  if (c) {
    merged = mergeInto(merged, c);
  }
  if (d) {
    merged = mergeInto(merged, d);
  }
  if (e) {
    merged = mergeInto(merged, e);
  }

  return merged;
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/merge-props/mergeProps.ts#L61-L83)

입력은 왼쪽부터 처리됩니다. `a`로 시작한 결과에 `b`, `c`, `d`, `e`를 순서대로 반영합니다. 일반 속성은 오른쪽 값이 나중에 들어와 앞의 값을 덮습니다. 이 점에서는 `Object.assign`의 사용 감각과 비슷합니다. 다만 어떤 속성인지에 따라 덮어쓰기 대신 다른 처리가 일어나므로, 입력 순서가 곧 모든 결과의 순서라고 생각하면 안 됩니다.

첫 조건은 `b`만 실질적인 입력인 경로를 짧게 처리합니다. 지난 장에서 객체 하나를 `mergeProps(undefined, props)`에 넣었던 호출을 떠올릴 수 있습니다. 그렇다고 이 경로가 원래 객체를 그대로 반환하는 것은 아닙니다. `createInitialMergedProps`를 거칩니다. 병합할 상대가 없는 상황에서도 준비할 일이 있기 때문입니다.

주석의 소유라는 표현도 중요합니다. 뒤에서 결과 객체를 직접 수정하므로 처음 입력의 객체를 그대로 수정해서는 안 됩니다. 사용자가 전달한 props가 다른 곳에서도 쓰일 수 있기 때문입니다. 그래서 객체 입력은 먼저 펼쳐 복사한 뒤, 그 복사본을 병합의 작업 공간으로 삼습니다. 입력을 보호하면서 중간 결과마다 불필요한 전체 복사를 하지 않으려는 구조입니다.

다섯 개보다 많은 입력에는 `mergePropsN`이 있습니다. 빈 배열이면 공유된 빈 객체를 반환하고, 하나면 초기화 함수를 호출하며, 둘 이상이면 첫 입력으로 시작해 반복문으로 나머지를 합칩니다. 파일의 주석은 고정 인자 방식보다 배열 방식의 성능이 조금 낮다고 설명합니다. 이 장에서 별도로 속도를 측정하지는 않겠습니다. 코드로 확인할 수 있는 것은 두 입구가 같은 `mergeInto`를 공유하고, 배열 생성과 순회라는 차이를 갖는다는 사실입니다.

이러한 작은 입구 차이는 컴포넌트 호출부에도 영향을 줍니다. 합칠 집합의 수가 고정되어 있으면 일반 함수를 쓸 수 있고, 여러 동작이 만든 props 목록을 전달해야 하면 배열을 사용할 수 있습니다. 입력 형태를 둘로 나누면서도 충돌 정책은 한곳에 둔 것입니다. 서로 다른 함수 이름이 있다고 서로 다른 이벤트 계약까지 생기지는 않습니다.

## 첫 객체의 핸들러도 미리 감쌉니다

첫 입력을 처리하는 함수는 getter인지 확인합니다. 객체라면 `copyInitialProps`로 들어가며, 여기서 복사뿐 아니라 핸들러를 감싸는 작업을 합니다.

```ts
// =======================
// 예제 3.2: 첫 입력을 복사하고 이벤트 핸들러를 준비하기 (packages/react/src/merge-props/mergeProps.ts 133~148행)
// =======================
function copyInitialProps<T extends ElementType>(
  inputProps: React.ComponentPropsWithRef<T> | undefined,
) {
  const copiedProps = { ...inputProps } as Record<string, any>;

  // `copiedProps` is our fresh own-object copy, so iterating with `for...in` is safe here.
  // eslint-disable-next-line guard-for-in
  for (const propName in copiedProps) {
    const propValue = copiedProps[propName];
    if (isEventHandler(propName, propValue)) {
      copiedProps[propName] = wrapEventHandler(propValue);
    }
  }

  return copiedProps;
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/merge-props/mergeProps.ts#L133-L148)

왜 아직 다른 핸들러와 충돌하지도 않았는데 감쌀까요? Base UI가 전달하는 이벤트에는 라이브러리 핸들러만 막는 메서드가 필요할 수 있습니다. 실제로 합칠 함수가 둘 이상일 때만 그 메서드를 붙이면, 같은 사용자 핸들러가 어떤 컴포넌트에서는 동작하고 다른 컴포넌트에서는 메서드를 찾지 못하게 됩니다. 그래서 객체에서 받은 단독 핸들러도 같은 준비를 거칩니다.

이 구조는 함수 참조에도 영향을 줍니다. 결과의 핸들러가 입력과 반드시 같은 함수라고 기대할 수 없습니다. 이 함수의 목표는 입력 객체와 참조를 최대한 동일하게 돌려주는 메모이제이션이 아니라, 하나의 props 집합이 만족해야 하는 실행 계약을 만드는 것입니다. 병합 결과를 캐시할지의 질문은 호출자가 다룰 수 있지만, 원본에는 입력 객체별 결과를 보관하는 캐시가 없습니다.

복사는 얕습니다. 스타일 객체나 다른 중첩 값까지 여기서 깊게 복제하지 않습니다. 뒤에서 스타일 충돌이 실제로 있을 때 별도 병합 규칙이 적용됩니다. 따라서 입력 객체를 수정하지 않는다는 말과 모든 중첩 참조를 독립시킨다는 말도 구분해야 합니다. 전자를 위해 후자의 비용까지 항상 치를 필요는 없습니다.

`for...in` 앞의 주석은 새로 펼친 자기 객체를 순회하므로 안전하다고 설명합니다. 이것은 모든 뒤쪽 입력까지 임의의 프로토타입 객체로 받아 정규화한다는 약속은 아닙니다. 다음 병합 함수는 외부 props를 직접 순회합니다. 일반적인 props 객체라는 사용 맥락에서 구현을 읽어야 하며, 범용 데이터 정제 함수의 계약을 이 코드에 덧씌우면 안 됩니다.

## 속성의 이름이 병합 정책을 고릅니다

객체 입력을 합치는 본체에는 `switch`가 있습니다. 두 이름을 먼저 골라내고, 나머지는 이벤트 핸들러인지 확인합니다.

```ts
// =======================
// 예제 3.3: 스타일, 클래스, 이벤트, 일반 속성의 네 경로 (packages/react/src/merge-props/mergeProps.ts 165~185행)
// =======================
    switch (propName) {
      case 'style': {
        mergedProps[propName] = mergeObjects(
          mergedProps.style as React.CSSProperties | undefined,
          externalPropValue as React.CSSProperties | undefined,
        );
        break;
      }
      case 'className': {
        mergedProps[propName] = mergeClassNames(mergedProps.className, externalPropValue as string);
        break;
      }
      default: {
        if (isEventHandler(propName, externalPropValue)) {
          mergedProps[propName] = mergeEventHandlers(mergedProps[propName], externalPropValue);
        } else {
          mergedProps[propName] = externalPropValue;
        }
      }
    }
  }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/merge-props/mergeProps.ts#L165-L185)

`id`나 `title` 같은 일반 속성은 마지막 대입으로 갑니다. 외부 값이 `undefined`여도 대입합니다. 오른쪽에 키가 아예 없는 경우와, 키는 있고 값이 `undefined`인 경우가 다른 이유입니다. 전자는 반복문에서 방문하지 않지만 후자는 앞의 값을 지웁니다. 기본값을 남길지 지울지 표현할 때 이 차이가 드러납니다.

이벤트는 다릅니다. 이름이 핸들러로 판별되고 값이 `undefined`라면 `mergeEventHandlers`가 기존 핸들러를 남깁니다. 클래스에 빈 문자열을 주어도 기존 클래스가 남고, 스타일 객체 자체가 `undefined`여도 기존 스타일이 남습니다. 같은 `undefined`를 받았는데 결과가 다르다고 모순은 아닙니다. 종류마다 무엇을 유지할지 다르게 정한 것입니다.

반대로 스타일 객체 안의 특정 키를 `undefined`로 주면 이야기가 달라집니다. 객체 자체가 없는 것이 아니라 병합할 객체가 있으므로, 그 키는 펼치기 과정에서 앞선 값을 덮을 수 있습니다. 객체의 부재와 객체 안의 값의 부재를 구별해야 합니다. 소스의 두 단계, 즉 `style` 분기와 `mergeObjects`의 펼치기를 함께 보면 이 결과를 예상할 수 있습니다.

이제 핸들러라는 판별이 얼마나 구체적인지도 보겠습니다. 함수인 속성을 전부 이벤트로 취급하면 `render`나 값을 계산하는 다른 함수까지 잘못 연결할 수 있습니다. 이 파일은 속성 이름과 값의 모양을 함께 봅니다.

```ts
// =======================
// 예제 3.4: on과 대문자, 함수 값을 확인하는 판별 (packages/react/src/merge-props/mergeProps.ts 190~202행)
// =======================
function isEventHandler(key: string, value: unknown) {
  // This approach is more efficient than using a regex.
  const code0 = key.charCodeAt(0);
  const code1 = key.charCodeAt(1);
  const code2 = key.charCodeAt(2);
  return (
    code0 === 111 /* o */ &&
    code1 === 110 /* n */ &&
    code2 >= 65 /* A */ &&
    code2 <= 90 /* Z */ &&
    (typeof value === 'function' || typeof value === 'undefined')
  );
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/merge-props/mergeProps.ts#L190-L202)

앞 두 문자가 `on`이고 세 번째 문자가 대문자 A부터 Z 사이여야 합니다. 값은 함수 또는 `undefined`여야 합니다. `onClick`은 해당하지만 `onclick`은 해당하지 않습니다. 문자열 전체가 어떤 표준 DOM 이벤트 이름 목록에 있는지 검사하지는 않습니다. 그래서 사용자 컴포넌트의 `onValueChange` 같은 콜백도 이 규칙을 통과할 수 있습니다.

`charCodeAt`을 사용한 이유는 주석에 적혀 있습니다. 정규식보다 효율적인 접근이라는 판단입니다. 이미 모든 props를 반복해서 읽는 곳이므로 첫 세 문자의 코드만 확인하는 작은 검사를 택한 것입니다. 그렇다고 이 선택이 전체 렌더 시간에서 어느 정도 이득인지 소스만으로 수치를 붙일 수는 없습니다. 우리가 여기서 확인한 것은 검사 범위를 좁혔다는 구현과 그 의도를 설명한 주석입니다.

길이가 짧은 키를 따로 검사하지 않는 점도 볼 수 있습니다. 해당 위치의 문자가 없으면 코드가 대문자 범위를 통과하지 않으므로 결과는 거짓입니다. 또 세 번째 문자 뒤의 모든 문자를 검증하지도 않습니다. 목적은 JavaScript 식별자 문법을 판정하는 것이 아니라 React 스타일 이벤트 속성 이름을 빠르게 구분하는 데 있습니다.

## 오른쪽 핸들러가 먼저 실행됩니다

핸들러 둘이 만났을 때의 함수 전체를 보겠습니다. 이 블록이 파일의 핵심입니다.

```ts
// =======================
// 예제 3.5: 먼저 외부 핸들러를 부르고 내부 실행 여부를 정하기 (packages/react/src/merge-props/mergeProps.ts 210~239행)
// =======================
function mergeEventHandlers(ourHandler: Function | undefined, theirHandler: Function | undefined) {
  if (!theirHandler) {
    return ourHandler;
  }
  if (!ourHandler) {
    return wrapEventHandler(theirHandler);
  }

  return (...args: unknown[]) => {
    const event = args[0];

    if (isSyntheticEvent(event)) {
      const baseUIEvent = event as BaseUIEvent<typeof event>;

      makeEventPreventable(baseUIEvent);

      const result = theirHandler(...args);

      if (!baseUIEvent.baseUIHandlerPrevented) {
        ourHandler?.(...args);
      }

      return result;
    }

    const result = theirHandler(...args);
    ourHandler?.(...args);
    return result;
  };
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/merge-props/mergeProps.ts#L210-L239)

첫 두 분기는 한쪽이 없는 경우입니다. 외부 핸들러가 없으면 기존 것을 남기고, 내부 것이 없으면 외부 것을 감싸서 돌려줍니다. 둘 다 있을 때만 새로운 연결 함수를 만듭니다. 그 연결 함수는 `theirHandler`를 먼저 부르고, 조건에 따라 `ourHandler`를 부릅니다. 왼쪽부터 객체를 처리했지만 실행은 오른쪽부터라는 말이 여기에서 나옵니다.

세 객체를 합치면 먼저 첫째와 둘째의 연결이 만들어지고, 그 연결 바깥에 셋째를 먼저 부르는 함수가 만들어집니다. 따라서 셋째, 둘째, 첫째 순서가 됩니다. 별도의 핸들러 배열을 뒤집어 저장하는 코드가 없어도 함수가 감싸지는 순서로 같은 결과를 얻습니다. 입력 순서와 실행 순서를 분리해서 이해하면 긴 props 목록도 따라가기 쉬워집니다.

지난 장의 요소형 `render`에서는 내부 props가 왼쪽이고 대체 요소의 props가 오른쪽이었습니다. 그러므로 사용자가 요소에 적은 핸들러가 먼저 실행되고, 그 뒤 라이브러리의 기본 동작으로 이어질 수 있습니다. 사용자에게 기본 동작을 막을 기회를 주려면 이 순서가 필요합니다. 이미 닫아 버린 뒤 사용자의 의사를 물으면 취소 계약을 구현하기 어렵습니다.

단, 이 함수는 이름으로 어느 핸들러가 실제 라이브러리 코드인지 검사하지 않습니다. `ourHandler`와 `theirHandler`는 병합의 상대적 위치를 나타냅니다. 사용자가 세 개의 사용자 핸들러를 넣어도 같은 순서가 적용됩니다. 따라서 중단 메서드가 특정 패키지에서 작성된 함수만 찾아 막는다고 설명하면 틀립니다. 왼쪽에 위치한 병합 경로를 막는 것입니다.

반환값은 먼저 실행한 오른쪽 핸들러의 결과입니다. 왼쪽 핸들러가 다른 값을 반환하더라도 연결 함수의 결과를 바꾸지 않습니다. 이벤트 핸들러에서 반환값을 자주 사용하지는 않지만, 일반 값을 받는 사용자 콜백도 같은 이름 규칙을 통과할 수 있으므로 이 선택은 관찰 가능합니다. 뒤의 실습은 두 호출의 순서와 함께 반환값도 확인합니다.

## preventDefault와 다른 중단 통로

합성 이벤트 경로에는 `makeEventPreventable` 호출이 있습니다. 그 함수는 이벤트에 작은 메서드를 붙입니다.

```ts
// =======================
// 예제 3.6: 기본 동작과 별도로 기록하는 중단 플래그 (packages/react/src/merge-props/mergeProps.ts 257~263행)
// =======================
export function makeEventPreventable<T extends React.SyntheticEvent>(event: BaseUIEvent<T>) {
  event.preventBaseUIHandler = () => {
    (event.baseUIHandlerPrevented as boolean) = true;
  };

  return event;
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/merge-props/mergeProps.ts#L257-L263)

`preventBaseUIHandler`는 `baseUIHandlerPrevented`를 `true`로 만듭니다. 브라우저의 기본 동작을 막는 `preventDefault`를 호출하지 않고, 이벤트 전파를 막는 메서드도 호출하지 않습니다. 그래서 링크의 기본 동작을 유지하면서 Base UI의 왼쪽 핸들러만 실행하지 않게 하는 식의 구분이 가능합니다.

반대 방향도 같습니다. 사용자 핸들러에서 `preventDefault`만 호출했다고 이 병합 함수가 왼쪽 핸들러를 자동으로 건너뛰지는 않습니다. 조건문이 읽는 것은 `defaultPrevented`가 아니라 별도의 플래그입니다. 물론 개별 핸들러가 자기 본문에서 `defaultPrevented`를 확인할 수는 있습니다. 그것은 핸들러 자체의 정책이고, 지금 읽는 병합기의 자동 중단 규칙과는 다른 층입니다.

```tsx
// =======================
// 예제 3.7: 라이브러리 핸들러를 막아도 기본 동작의 취소 여부는 바뀌지 않습니다
// labs/04-base-ui/03-merge-props/reading-merge.test.tsx
// =======================
  it('preventBaseUIHandler는 앞선 핸들러만 막고 기본 동작을 취소하지 않는다', () => {
    const internal = vi.fn()
    const defaults: boolean[] = []
    const props = mergeProps<'button'>(
      { onClick: internal },
      {
        onClick(event) {
          event.preventBaseUIHandler()
          defaults.push(event.defaultPrevented)
        },
      },
    )
    const view = render(<button {...props}>실행</button>)

    fireEvent.click(view.getByRole('button'))

    expect(internal).not.toHaveBeenCalled()
    expect(defaults).toEqual([false])
  })
```

실습 파일에는 `preventDefault`만 호출하는 반대 경우도 있습니다. 그때 클릭 이벤트는 취소되지만 앞선 핸들러는 한 번 실행됩니다. 서로 반대인 두 입력을 함께 두면 두 메서드의 차이를 문장으로만 기억할 필요가 없습니다. 같은 핸들러를 둘 다 막는 구현으로 바뀌어도 한쪽 테스트가 그 변화를 발견합니다.

중단 플래그는 중첩된 병합에서도 유지됩니다. `makeEventPreventable`은 메서드를 다시 대입할 뿐 플래그를 `false`로 초기화하지 않습니다. 셋째 핸들러가 플래그를 켜면 바깥 연결이 왼쪽 묶음 전체를 건너뜁니다. 둘째에서 켜면 이미 실행된 셋째를 되돌릴 수는 없지만 첫째로 이어지지 않습니다. 실행이 지나간 쪽과 아직 남은 쪽을 나누어 보면 중단의 범위가 분명해집니다.

핸들러 자체를 실행한 뒤의 모든 JavaScript 문장까지 이 메서드가 중단시키는 것은 아닙니다. 같은 사용자 함수 안에서 메서드를 호출한 다음 문장은 그대로 실행됩니다. 병합기가 읽을 플래그를 설정하는 것뿐이므로, 자기 함수의 남은 동작도 멈추려면 반환 등으로 직접 흐름을 정해야 합니다. 작은 중단 API의 이름보다 실제 조건문이 놓인 위치가 효력 범위를 정합니다.

## 합성 이벤트가 아니면 두 콜백을 모두 부릅니다

그렇다면 첫 인자가 숫자인 `onValueChange`에도 이벤트 메서드를 붙일까요? 원본은 **합성 이벤트(synthetic event)**인지 먼저 구별합니다. 판별은 짧습니다.

```ts
// =======================
// 예제 3.8: nativeEvent 속성의 존재로 합성 이벤트를 구분하기 (packages/react/src/merge-props/mergeProps.ts 281~283행)
// =======================
function isSyntheticEvent(event: unknown): event is React.SyntheticEvent {
  return event != null && typeof event === 'object' && 'nativeEvent' in event;
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/merge-props/mergeProps.ts#L281-L283)

`null`이 아닌 객체이고 `nativeEvent`라는 속성이 있으면 합성 이벤트 경로로 갑니다. React의 특정 클래스에 대한 `instanceof` 검사가 아닙니다. 모든 이벤트 메서드가 있는지 하나씩 검증하는 것도 아닙니다. 이 함수가 사용하는 구조적 단서를 정확히 읽어야, 평범한 객체를 넣는 실험이 어느 경로를 타는지 예상할 수 있습니다.

합성 이벤트가 아니면 오른쪽 핸들러와 왼쪽 핸들러를 모두 호출하고 오른쪽 결과를 반환합니다. 인자 목록도 그대로 양쪽에 전달합니다. 첫 인자가 일반 값인 콜백에 임의의 중단 메서드를 붙이려 하지 않는 것입니다. 특히 원시값은 객체처럼 속성을 추가할 수도 없으므로 이벤트 전용 계약을 강요하면 범용 콜백의 입력을 깨뜨리게 됩니다.

여기서 “모두 실행”은 정상적으로 반환하는 핸들러 사이의 연결 규칙입니다. 예외를 잡아 다음 핸들러를 강제로 실행하는 오류 격리 코드는 없습니다. 오른쪽 핸들러가 예외를 던지면 일반적인 JavaScript 호출 흐름대로 뒤의 줄에 도달하지 않습니다. 중단 플래그가 없다는 사실을 어떤 오류가 있어도 반드시 끝까지 실행한다는 보장으로 바꾸어 읽지는 않겠습니다.

실습에서는 숫자를 받는 `onValueChange`를 가진 사용자 컴포넌트 타입을 정의하고 병합합니다. 두 핸들러가 같은 숫자를 받고 오른쪽부터 호출되는지, 반환값은 오른쪽의 것인지 확인합니다. 실제 DOM 클릭 테스트와 이 순수 함수 테스트를 나누면 React 이벤트가 필요한 계약과 그렇지 않은 계약도 분리해 볼 수 있습니다.

## 클래스의 문자열 순서는 스타일의 승자를 정하지 않습니다

이벤트에서 벗어나 클래스 병합을 보겠습니다. 이 함수도 오른쪽을 우선하지만 우선의 의미가 다릅니다.

```ts
// =======================
// 예제 3.9: 오른쪽 클래스 문자열을 앞에 붙이기 (packages/react/src/merge-props/mergeProps.ts 265~279행)
// =======================
export function mergeClassNames(
  ourClassName: string | undefined,
  theirClassName: string | undefined,
) {
  if (theirClassName) {
    if (ourClassName) {
      // eslint-disable-next-line prefer-template
      return theirClassName + ' ' + ourClassName;
    }

    return theirClassName;
  }

  return ourClassName;
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/merge-props/mergeProps.ts#L265-L279)

둘 다 있으면 외부 문자열, 공백, 내부 문자열 순서로 연결합니다. 세 입력이라면 클래스 문자열 역시 셋째, 둘째, 첫째 순서로 놓입니다. 중복 클래스를 제거하거나 공백을 정규화하는 과정은 없습니다. `repeated`가 양쪽에 들어 있으면 결과에도 두 번 남습니다. 클래스 목록을 의미 단위로 분석하는 함수가 아니라 문자열을 이어 주는 함수입니다.

그래서 이 순서를 CSS의 우선순위로 해석하면 안 됩니다. 클래스 문자열의 앞뒤만으로 같은 속성의 스타일 중 어느 쪽이 적용될지 정해지지는 않습니다. 실제 CSS 규칙의 캐스케이드와 선언 순서 같은 조건은 별도입니다. 특히 다음 부에서 Tailwind CSS를 읽을 때, 여기의 문자열 연결이 유틸리티 충돌을 해소한다고 생각하지 않도록 구별해 두면 좋습니다.

스타일은 객체 단위의 병합입니다. `mergeObjects`가 두 객체를 펼치므로 오른쪽의 같은 키가 앞선 값을 덮고, 충돌하지 않는 왼쪽 키는 남습니다. 색상만 바꾸면 기존 여백을 유지할 수 있는 이유입니다. 클래스가 두 이름을 함께 남기는 것과 달리, 같은 스타일 키의 값은 하나로 정해집니다.

두 값의 의미가 달라 규칙도 달라진 것입니다. 클래스 이름은 여러 CSS 규칙을 참조할 수 있으니 문자열을 이어 붙이고, 인라인 스타일 객체의 같은 키는 동시에 두 값을 가질 수 없으니 마지막 값을 선택합니다. 병합을 일반적인 데이터 결합 문제로만 보면 이 차이를 놓치기 쉽습니다. 최종 소비자가 각 속성을 어떻게 해석하는지부터 알아야 적절한 정책을 고를 수 있습니다.

ref는 이 둘과도 다릅니다. `switch`에 ref 전용 분기가 없으므로 일반 속성처럼 마지막 값으로 덮습니다. 파일 앞의 주석도 ref는 병합하지 않는다고 명시합니다. 2장에서 별도로 ref 훅을 사용하고, 요소 속성을 합친 뒤 병합된 ref를 되돌려 넣었던 이유가 바로 이 경계입니다. 함수 하나가 모든 종류의 React 연결을 책임지도록 만들지 않았습니다.

## getter는 추가할 조각이 아니라 다음 결과를 만듭니다

이제 마지막 입력 형태인 **속성 getter(props getter)**를 읽겠습니다. 객체와 달리 함수 입력은 자동 병합을 통과하지 않습니다.

```ts
// =======================
// 예제 3.10: 함수가 반환한 결과를 다음 병합의 출발점으로 삼기 (packages/react/src/merge-props/mergeProps.ts 117~131행)
// =======================
function createInitialMergedProps<T extends ElementType>(inputProps: InputProps<T>) {
  if (isPropsGetter(inputProps)) {
    // Getter-returned handlers intentionally keep their existing semantics.
    return { ...inputProps(EMPTY_PROPS as PropsOf<T>) };
  }

  return copyInitialProps(inputProps);
}

function mergeInto<T extends ElementType>(merged: Record<string, any>, inputProps: InputProps<T>) {
  if (isPropsGetter(inputProps)) {
    return inputProps(merged as PropsOf<T>);
  }
  return mutablyMergeInto(merged, inputProps);
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/merge-props/mergeProps.ts#L117-L131)

첫 입력이 함수라면 빈 props를 전달하고 반환 객체를 펼쳐 복사합니다. 중간 입력이 함수라면 그때까지 병합한 결과를 전달하고, 함수가 돌려준 객체를 그대로 다음 결과로 사용합니다. 반환 객체를 기존 결과 위에 다시 자동 병합하지 않습니다. 함수가 일부 속성만 반환했다면 앞에 있던 나머지 속성은 사라질 수 있습니다.

이 차이를 놓치면 getter를 단순히 나중에 평가되는 객체 조각처럼 사용하게 됩니다. 예를 들어 앞에서 제목과 클래스를 합쳐 두었어도 getter가 ID만 반환하면 결과에는 ID만 남습니다. 기존 값을 유지하고 싶다면 getter가 이전 props를 펼치거나 필요한 값을 직접 옮겨야 합니다. 자동화의 책임이 함수 입력에서 넘어가는 모습은 지난 장의 함수형 `render`와 닮았습니다.

getter가 받는 값의 순서도 중요합니다. 입력을 왼쪽부터 처리하므로 함수는 자기 왼쪽의 결과만 봅니다. 오른쪽에 아직 처리하지 않은 객체를 미리 전달받지 않습니다. 이름이 같다고 이벤트 실행 순서와 혼동할 수 있지만, getter는 병합 시점의 함수이고 이벤트 핸들러는 나중에 사용자 입력이 왔을 때 실행되는 함수입니다. 두 시간축을 나누면 같은 파일의 서로 다른 순서가 모순되지 않습니다.

핸들러를 연결하는 일도 getter의 책임입니다. 원본의 주석은 getter가 반환한 핸들러의 기존 의미를 유지한다고 말합니다. 자동으로 `wrapEventHandler`를 적용하거나 getter 내부의 두 함수를 분석해 연결하지 않습니다. 필요하다면 이전 핸들러를 부른 다음 중단 플래그를 확인해야 합니다.

```tsx
// =======================
// 예제 3.11: getter 안에서 직접 이어 붙이는 중단 계약
// labs/04-base-ui/03-merge-props/reading-merge.test.tsx
// =======================
  it('getter가 연결한 핸들러는 중단 플래그를 직접 확인해야 한다', () => {
    const calls: string[] = []
    const props = mergeProps<'button'>(
      {
        onClick(event) {
          calls.push('external')
          event.preventBaseUIHandler()
        },
      },
      (previous) => ({
        ...previous,
        onClick(event) {
          previous.onClick?.(event)
          if (event.baseUIHandlerPrevented) return
          calls.push('getter')
        },
      }),
    )
    const view = render(<button {...props}>실행</button>)

    fireEvent.click(view.getByRole('button'))

    expect(calls).toEqual(['external'])
  })
```

여기서는 첫 객체의 핸들러가 이미 포장되어 있으므로 호출될 때 중단 메서드가 준비됩니다. getter가 그 핸들러를 호출하고 난 뒤 플래그를 확인합니다. 확인하는 줄을 없애면 자기 뒤의 동작은 계속됩니다. `preventBaseUIHandler`가 JavaScript 함수의 실행을 바깥에서 끊는 장치가 아니라 협력하는 코드가 읽는 신호라는 사실을 다시 확인할 수 있습니다.

getter가 반환한 핸들러도 뒤에 오는 객체의 핸들러와 다시 병합될 수는 있습니다. 그 경우 바깥 병합이 제공하는 중단과 getter 내부의 수동 연결을 구별해야 합니다. 자동 규칙이 완전히 사라지는 것이 아니라, 함수가 맡아 작성한 내부 흐름까지 대신 관리하지 않는 것입니다. 어느 층에서 플래그를 검사하는지 따라가면 복잡한 조합에서도 중단 범위를 설명할 수 있습니다.

1장의 `DialogClose`는 내부 클릭, 요소 props, 버튼 getter를 순서대로 전달했습니다. 이제 그 배열을 다시 보면 이유가 보입니다. 마지막 getter는 앞에서 준비된 사용자 및 내부 props를 보고 버튼 동작에 맞는 결과를 만들 수 있습니다. 단순한 객체를 합칠 때의 편리함과, 더 정교한 조합을 직접 작성할 수 있는 통로를 한 입력 계약 안에 나누어 둔 것입니다.

## 정리하면

- 객체는 왼쪽부터 병합하지만 이벤트 핸들러는 오른쪽부터 실행합니다. 사용자 쪽이 기본 동작을 막을 기회를 먼저 얻습니다.
- `preventBaseUIHandler`는 별도 플래그를 설정합니다. `preventDefault`나 전파 중단과는 다른 계약입니다.
- 합성 이벤트가 아닌 입력에는 중단 메서드를 더하지 않고 두 콜백을 순서대로 부릅니다.
- 클래스는 오른쪽 문자열을 앞에 붙이고, 스타일은 오른쪽의 같은 키가 우선합니다. ref는 병합하지 않습니다.
- getter는 앞선 결과를 받아 다음 결과를 직접 만들며, 그 내부 핸들러 연결과 중단 확인도 직접 책임집니다.

제가 이 파일에서 배운 점은 병합 함수의 어려움이 객체 복사보다 의미의 구분에 있다는 사실입니다. 같은 키가 충돌해도 ID는 하나를 골라야 하고, 클래스는 함께 남겨야 하며, 이벤트는 순서와 중단을 정해야 합니다. getter가 있는 순간에는 자동으로 합칠 부분과 사용자가 직접 만든 흐름의 경계까지 분명해야 합니다. 작은 유틸리티가 컴포넌트 전체의 사용자화 계약을 지키고 있었습니다.

다음 장에서는 이렇게 합칠 속성의 또 다른 출발점인 상태를 읽겠습니다. `open`이나 `disabled` 같은 값이 어떻게 DOM 속성과 스타일 함수로 전달되고, 제어 값과 내부 값 중 어느 쪽을 읽을지 어떻게 정하는지 살펴보겠습니다.
