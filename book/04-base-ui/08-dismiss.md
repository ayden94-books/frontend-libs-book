# 8장. 바깥을 눌렀다는 것은 언제 알 수 있을까요

다이얼로그를 닫는 코드를 찾는다면 문서에 `click` 리스너 하나를 달고 팝업 바깥인지 확인하는 함수를 예상하기 쉽습니다. 그런데 `useDismiss.ts`에는 `pointerdown`과 `click`이 함께 있었고, 누르기가 시작된 위치와 시점도 따로 기억했습니다. 팝업 안에서 누른 채 바깥으로 끌고 나간 경우, 팝업을 열었던 동작의 마지막 클릭이 늦게 도착한 경우를 모두 새로운 바깥 클릭처럼 취급해서는 안 되었기 때문입니다.

7장에서는 포커스가 들어갔다가 돌아오는 길을 읽었습니다. 이번에는 돌아갈 계기를 만드는 쪽을 보겠습니다. Escape와 바깥 누르기가 어떻게 닫기 요청이 되는지, 중첩된 팝업에서는 어떤 층이 먼저 그 요청을 처리하는지 따라갑니다. 중심 파일은 길지만 마지막 결정은 짧습니다. 실제로 어려운 부분은 `setOpen(false)`를 호출하기 전에 어떤 입력을 제외해야 하는지 정하는 데 있습니다.

> 이 장은 Base UI 1.9.0을 기준으로 합니다. 실습은 실제 Dialog에서 Escape, 비모달 바깥 누르기, `disablePointerDismissal`, 중첩 닫기를 확인합니다. FloatingTree의 일반 전파 규칙과 브라우저별 포인터 보정은 해당 소스의 설명과 구분합니다.

## 닫기 이유는 이벤트 이름과 다릅니다

사용자가 다이얼로그를 닫으면 콜백은 불리언뿐 아니라 이벤트 상세 객체를 받습니다. 그 객체의 `reason`은 어떤 의미의 사용자 동작이었는지를 나타냅니다. `internals/reasons.ts`는 다른 파일의 상수들을 `REASONS`라는 이름으로 내보내며, 실제 문자열은 `reason-parts.ts`에 있습니다.

```ts
// =======================
// 예제 8.1: 누르기의 의미를 구분하는 문자열 (packages/react/src/internals/reason-parts.ts 1~9행)
// =======================
export const none = 'none' as const;

export const triggerPress = 'trigger-press' as const;
export const triggerHover = 'trigger-hover' as const;
export const triggerFocus = 'trigger-focus' as const;

export const outsidePress = 'outside-press' as const;
export const itemPress = 'item-press' as const;
export const closePress = 'close-press' as const;
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/reason-parts.ts#L1-L9)

```ts
// =======================
// 예제 8.2: 포커스 이탈과 Escape의 이유 (packages/react/src/internals/reason-parts.ts 23~27행)
// =======================
export const focusOut = 'focus-out' as const;
export const escapeKey = 'escape-key' as const;
export const closeWatcher = 'close-watcher' as const;
export const listNavigation = 'list-navigation' as const;
export const keyboard = 'keyboard' as const;
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/reason-parts.ts#L23-L27)

Escape의 값은 `'escape-key'`이고 바깥 누르기는 `'outside-press'`입니다. 닫기 버튼은 `'close-press'`이므로 같은 `false`라도 발생 원인을 구별할 수 있습니다. 이 문자열들을 기억으로 추정해서 테스트에 적으면 라이브러리가 정상이어도 검증이 틀릴 수 있습니다. 이 장의 실습은 원본 상수에 적힌 값을 확인한 뒤 실제 콜백이 받은 이유를 검사합니다.

왜 `click`이나 `keydown`을 그대로 쓰지 않을까요? 같은 클릭이어도 트리거를 누른 것과 닫기 버튼을 누른 것, 바깥을 누른 것은 의미가 다르기 때문입니다. 반대로 바깥 누르기는 마우스나 터치 등 여러 이벤트로 표현될 수 있습니다. `event`는 원래 브라우저 이벤트를 보존하고, `reason`은 컴포넌트가 해석한 의미를 전달합니다. 두 정보를 분리하면 호출자는 입력 장치의 세부사항을 모두 다시 해석하지 않고도 정책을 정할 수 있습니다.

그 상세 객체는 6장에서 읽은 `createChangeEventDetails`로 만들어집니다. `cancel()`은 Base UI의 상태 변경을 취소하고 `allowPropagation()`은 라이브러리가 막으려는 전파를 허용합니다. 이름이 비슷해 보여도 네이티브 이벤트의 기본 동작과 전파를 직접 조작하는 메서드가 아니라, 이후 내부 코드가 읽을 의도를 기록하는 메서드입니다. 실제 `preventDefault()`와 `stopPropagation()`은 그 의도를 확인한 코드가 적절한 시점에 호출합니다.

## Escape는 바로 닫기 전에 조합 상태를 확인합니다

Escape 경로는 파일 앞쪽에 모여 있습니다. 하나의 연속된 함수에서 입력 조건, 자식 팝업, 취소와 전파를 모두 읽을 수 있습니다.

```ts
// =======================
// 예제 8.3: Escape를 닫기 요청으로 바꾸기 (packages/react/src/floating-ui-react/hooks/useDismiss.ts 201~233행)
// =======================
  const closeOnEscapeKeyDown = useStableCallback(
    (event: React.KeyboardEvent<Element> | KeyboardEvent) => {
      if (!open || !enabled || !escapeKey || event.key !== 'Escape') {
        return;
      }

      const native = isReactEvent(event) ? event.nativeEvent : event;

      // Wait until IME is settled. Pressing `Escape` while composing should
      // close the compose menu, but not the floating element. The ref covers Safari, which fires
      // `compositionend` before `keydown`; `isComposing` covers compositions that began while closed.
      if (isComposingRef.current || native.isComposing) {
        return;
      }

      if (!escapeKeyBubbles && hasBlockingChild('__escapeKeyBubbles')) {
        return;
      }

      const eventDetails = createChangeEventDetails(REASONS.escapeKey, native);

      store.setOpen(false, eventDetails);

      if (!eventDetails.isCanceled) {
        event.preventDefault();
      }

      if (!escapeKeyBubbles && !eventDetails.isPropagationAllowed) {
        event.stopPropagation();
      }
    },
  );

```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/hooks/useDismiss.ts#L201-L233)

첫 조건은 현재 열려 있는지, 훅이 활성화되어 있는지, Escape 닫기가 허용되어 있는지, 실제 키가 Escape인지 확인합니다. 그다음 리액트 합성 이벤트이면 `nativeEvent`를 꺼냅니다. 같은 처리 함수를 팝업의 리액트 핸들러와 문서의 네이티브 리스너에서 사용할 수 있기 때문입니다. 이벤트가 들어온 경로는 달라도 이후 판단은 같은 네이티브 정보로 진행됩니다.

그 뒤의 조합 상태 검사가 특히 눈에 띕니다. 한글이나 다른 문자를 입력하는 도중 Escape를 누르면 사용자는 글자 조합을 취소하려는 것일 수 있습니다. 다이얼로그까지 함께 닫아 버리면 입력기의 동작을 컴포넌트가 빼앗게 됩니다. 그래서 `isComposingRef`와 네이티브 이벤트의 `isComposing` 중 하나라도 참이면 닫기 요청을 만들지 않습니다. 두 값을 같이 보는 이유는 조합이 팝업이 닫혀 있을 때 이미 시작되었거나 플랫폼별 이벤트 순서가 다를 수 있기 때문입니다.

파일의 조합 이벤트 리스너는 `compositionend`가 왔다고 즉시 모든 보호를 풀지 않습니다. 원본 주석은 WebKit에서 종료 이벤트와 키 이벤트의 순서가 다를 수 있음을 설명하고, 플랫폼에 따라 짧은 타이머를 사용합니다. 이 장에서는 그 플랫폼 보정의 효과를 jsdom에서 검증했다고 말하지 않습니다. 중요한 것은 Escape를 키 이름만으로 해석하지 않고 입력기의 수명과 함께 해석한다는 결정입니다.

자식 팝업에 대한 검사를 통과하면 `'escape-key'` 상세 객체를 만들고 `store.setOpen(false, eventDetails)`를 호출합니다. 여기서 저장소는 Floating UI의 루트 문맥이며, 다이얼로그 루트가 연결한 콜백을 통해 5장의 상태 변경 경로로 이어집니다. 훅이 DOM을 직접 지우는 것은 아닙니다. 닫기 요청은 취소될 수도 있고, 제어된 컴포넌트라면 부모가 현재 열린 값을 유지할 수도 있습니다.

요청을 보낸 뒤 취소되지 않았을 때만 이벤트의 기본 동작을 막습니다. 한편 전파를 멈출지는 `escapeKeyBubbles`와 `isPropagationAllowed`로 따로 판단합니다. 취소 여부와 전파 여부를 하나의 플래그로 묶지 않았다는 점이 중요합니다. 사용자가 닫기는 취소했지만 이 Escape를 바깥 레이어에까지 보내고 싶지 않을 수 있고, 반대로 특정 상황에서는 전파를 허용할 수 있기 때문입니다.

이 동작은 실제 Dialog에서 바로 확인할 수 있습니다.

```tsx
// =======================
// 예제 8.4: Escape와 실제 닫기 이유
// labs/04-base-ui/08-dismiss/dialog-dismiss.test.tsx
// =======================
  it('Escape를 누르면 escape-key 이유로 Dialog가 닫힌다', async () => {
    const onOpenChange = vi.fn()
    render(<Example onOpenChange={onOpenChange} />)
    expect(screen.getByRole('dialog')).not.toBeNull()

    await act(async () => { fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' }) })

    expect(onOpenChange).toHaveBeenCalledWith(
      false, expect.objectContaining({ reason: 'escape-key' }),
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })
```

테스트는 처음에 팝업이 존재하는지 확인한 뒤 그 팝업에 키 이벤트를 보냅니다. 콜백의 불리언만 검사하지 않고 이유까지 검사하고, 실제 팝업이 사라졌는지도 봅니다. 콜백을 호출하는 것과 화면이 닫히는 것은 6장에서 확인했듯 별개의 결과이므로 두 관찰이 모두 필요합니다. 이 예제는 비제어 Dialog이기 때문에 승인된 닫기 요청이 곧 상태 변경으로 이어집니다.

## pointerdown과 click 중 하나를 고르는 이유

바깥 누르기 경로에는 두 가지 모드가 있습니다. Base UI 1.9.0의 타입은 이벤트 이름을 직접 받기보다 `intentional`과 `sloppy`라는 정책 이름을 사용합니다. 훅 자체의 기본값은 `sloppy`이지만, 실제 다이얼로그는 다른 정책을 넘길 수 있습니다. 그래서 훅의 기본값만 읽고 Dialog가 언제 닫힌다고 결론 내리면 안 됩니다.

```ts
// =======================
// 예제 8.5: 입력 장치별 정책을 이벤트로 해석하기 (packages/react/src/floating-ui-react/hooks/useDismiss.ts 351~374행)
// =======================
    function getOutsidePressEvent(): PressType {
      const type = currentPointerTypeRef.current as 'pen' | 'mouse' | 'touch' | '';
      const computedType = type === 'pen' || !type ? 'mouse' : type;

      const outsidePressEventValue = getOutsidePressEventProp();
      const resolved =
        typeof outsidePressEventValue === 'function'
          ? outsidePressEventValue()
          : outsidePressEventValue;

      if (typeof resolved === 'string') {
        return resolved;
      }

      return resolved[computedType];
    }

    function shouldIgnoreEvent(event: Event) {
      const computedOutsidePressEvent = getOutsidePressEvent();
      return (
        (computedOutsidePressEvent === 'intentional' && event.type !== 'click') ||
        (computedOutsidePressEvent === 'sloppy' && event.type === 'click')
      );
    }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/hooks/useDismiss.ts#L351-L374)

마우스의 `sloppy`는 `pointerdown` 단계에서, `intentional`은 `click` 단계에서 닫기를 판단합니다. 펜이나 입력 종류가 없는 경우는 마우스 쪽 정책으로 정규화합니다. 설정은 문자열일 수도 있고 마우스·터치별 객체일 수도 있으며, 이벤트를 처리할 때 계산하는 함수일 수도 있습니다. 실제로 어떤 백드롭이 붙었는지 같은 DOM 상태에 따라 정책을 늦게 선택할 수 있게 한 형태입니다.

이벤트 이름만 바꿔 듣는 것처럼 보여도 사용자 경험은 다릅니다. 누르기 시작하자마자 닫히면 반응은 빠르지만, 드래그나 포커스 이동의 시작까지 닫기로 해석할 수 있습니다. 클릭을 기다리면 누름과 놓음을 한 동작으로 판단할 수 있지만, 팝업을 열었던 제스처의 끝이 새 바깥 클릭으로 들어오는 문제를 막아야 합니다. 뒤에서 읽을 시작 시점 기록은 두 번째 정책이 요구하는 추가 정보입니다.

다이얼로그가 선택하는 정책은 다음과 같습니다.

```ts
// =======================
// 예제 8.6: Dialog가 백드롭과 모드에 따라 고르는 시점 (packages/react/src/dialog/root/useDialogRoot.ts 26~42행)
// =======================
  const [ownNestedOpenDialogs, setOwnNestedOpenDialogs] = React.useState(0);
  const [ownNestedOpenDrawers, setOwnNestedOpenDrawers] = React.useState(0);
  const isTopmost = ownNestedOpenDialogs === 0;

  const dismiss = useDismiss(floatingRootContext, {
    outsidePressEvent() {
      if (store.context.internalBackdropRef.current || store.context.backdropRef.current) {
        return 'intentional';
      }
      // Ensure `aria-hidden` on outside elements is removed immediately
      // on outside press when trapping focus.
      return {
        mouse: modal === 'trap-focus' ? 'sloppy' : 'intentional',
        touch: 'sloppy',
      };
    },
    outsidePress(event) {
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/dialog/root/useDialogRoot.ts#L26-L42)

자신의 백드롭이 있으면 `intentional`을 사용합니다. 백드롭이 없다면 마우스는 일반 비모달에서 `intentional`이고, `'trap-focus'`일 때는 `sloppy`입니다. 주석은 포커스를 가두는 상황에서 바깥 누르기 직후 바깥 엘리먼트의 `aria-hidden`을 바로 제거하려는 이유를 설명합니다. 터치는 이 분기에서 `sloppy`를 선택하지만 터치의 처리 시점은 마우스와 동일하지 않습니다.

터치에서는 `touchstart`와 이동량을 기록하고 `touchend` 또는 스크롤로 해석되는 이동에서 닫기를 판단합니다. 시작하자마자 모두 닫으면 스크롤 의도와 누르기 의도를 구분하기 어렵기 때문입니다. 이 코드는 제한 시간과 이동 거리도 사용합니다. 실습은 마우스 경로를 확인하며, 터치의 실제 스크롤 감각과 브라우저가 만들어 내는 호환 마우스 이벤트까지 재현하지 않습니다.

중요한 것은 `disablePointerDismissal`이 이 정책을 `click`에서 `pointerdown`으로 바꾸는 옵션이 아니라는 사실입니다. 언제 평가할지는 이벤트 정책이 정하고, 그 평가 결과로 닫기를 허용할지는 별도의 술어가 정합니다. 시점과 허용 조건을 분리했으므로 같은 이벤트 시점을 유지한 채 특정 컴포넌트나 애플리케이션만 닫기를 막을 수 있습니다.

## 문서에서 듣되 대상의 처리도 기다립니다

팝업 바깥의 이벤트를 들으려면 팝업 자신에게만 핸들러를 달아서는 부족합니다. 원본은 소유 문서에 캡처 리스너를 등록합니다. 하지만 캡처 단계에서 모든 닫기 판단을 즉시 끝내지는 않습니다.

```ts
// =======================
// 예제 8.7: 캡처에서 시작을 기록하고 대상으로 넘기기 (packages/react/src/floating-ui-react/hooks/useDismiss.ts 586~614행)
// =======================
    function closeOnPressOutsideCapture(event: PointerEvent | MouseEvent) {
      cancelDismissOnEndTimeout.clear();

      // Only `pointerdown` marks a press; `mousedown` is its compatibility event, and
      // counting it would misattribute a gesture that started before open.
      if (event.type === 'pointerdown') {
        // Only a primary press can produce a `click`.
        if (event.button === 0) {
          sawPressWhileOpenRef.current = true;
        }
        currentPointerTypeRef.current = (event as PointerEvent).pointerType;
      }

      if (
        event.type === 'mousedown' &&
        touchStateRef.current &&
        !touchStateRef.current.dismissOnMouseDown
      ) {
        return;
      }

      addTargetEventListenerOnce(event, (targetEvent) => {
        if (targetEvent.type === 'pointerdown') {
          handlePointerDown(targetEvent as PointerEvent);
        } else {
          closeOnPressOutside(targetEvent as MouseEvent);
        }
      });
    }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/hooks/useDismiss.ts#L586-L614)

`pointerdown`이며 기본 버튼일 때만 열린 상태에서 새 누르기가 시작되었다고 기록합니다. `mousedown`은 호환 이벤트일 수 있어서 시작의 증거로 중복 계산하지 않습니다. 팝업이 열린 뒤 뒤따라온 `mousedown`만 보고 새 제스처라고 잘못 판단하면, 원래 시작은 팝업이 열리기 전이었던 동작까지 닫기 후보가 될 수 있기 때문입니다.

그다음 `addTargetEventListenerOnce`를 사용해 현재 이벤트의 대상에 일회성 처리를 연결합니다. 대상에 도달했을 때 실제 닫기 판단을 실행한 뒤 리스너를 지웁니다. 이는 캡처로 넓게 입력을 관찰하면서도 내부의 리액트 핸들러가 남긴 표시와 이벤트 처리 상태를 함께 읽기 위한 구조입니다. 캡처와 버블 중 하나를 고르는 단순한 선택이 아니라, 발견 시점과 결정 시점을 나눈 셈입니다.

실제 바깥 판정 전에 `insideReactTree`도 확인합니다. 포털에 렌더된 자식은 DOM상 팝업의 후손이 아닐 수 있지만 리액트 트리에서는 같은 내부 동작일 수 있습니다. DOM의 `contains` 하나만 쓰면 이런 입력을 바깥으로 오해할 수 있습니다. 그래서 내부 핸들러가 남기는 표시와 FloatingTree의 자식 정보까지 여러 층에서 안쪽을 판단합니다.

이처럼 이벤트가 어디에서 발생했는지 판단하는 데에는 적어도 두 구조가 관여합니다. 화면에 배치된 DOM 구조와 컴포넌트가 소유한 논리 구조입니다. 포털은 둘을 의도적으로 분리하는 기능이므로, 팝업 라이브러리는 둘 중 하나만 믿을 수 없습니다. 바깥 누르기는 단순히 DOM 조상 목록에 팝업이 없다는 뜻보다 더 좁은 의미가 됩니다.

## 같은 팝업의 다른 트리거는 바깥이 아닙니다

6장에서 읽은 트리거 등록부도 이 경로에 등장합니다. 현재 활성 트리거뿐 아니라 같은 팝업에 등록된 다른 버튼도 특별하게 취급합니다.

```ts
// =======================
// 예제 8.8: 등록된 다른 트리거를 바깥 닫기에서 제외하기 (packages/react/src/floating-ui-react/hooks/useDismiss.ts 414~423행)
// =======================
      const triggers = store.context.triggerElements;

      // If another trigger is clicked, don't close the floating element.
      if (
        target &&
        (triggers.hasElement(target as Element) ||
          triggers.hasMatchingElement((trigger) => contains(trigger, target as Element)))
      ) {
        return;
      }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/hooks/useDismiss.ts#L414-L423)

버튼 자체를 누른 경우는 `hasElement`가 찾고, 버튼 안의 아이콘이나 텍스트 엘리먼트를 누른 경우는 `hasMatchingElement`와 `contains`가 찾습니다. 바깥 핸들러가 여기서 먼저 닫아 버리면, 같은 팝업의 다른 트리거가 담당하는 열기나 활성 대상 변경과 충돌할 수 있습니다. 따라서 같은 기능에 속한 트리거의 입력은 트리거 쪽 로직이 처리하도록 남겨 둡니다.

여기서 등록부가 단순히 `aria-controls`를 위한 목록이 아니었음을 알 수 있습니다. 여러 버튼이 하나의 팝업을 공유한다는 정보는 이벤트 경계도 바꿉니다. 화면에서 멀리 떨어진 버튼이라도 같은 등록부에 있으면 완전히 무관한 바깥 엘리먼트와 같게 처리하지 않습니다. 컴포넌트의 의미상 경계를 상태가 설명하고 이벤트 훅이 그 설명을 읽는 것입니다.

원본은 이 밖에도 팝업이 열린 뒤 외부에서 삽입된 제삼자 엘리먼트와 스크롤바 누르기를 걸러 냅니다. 스크롤바는 엘리먼트의 크기와 넘침 상태, 좌우 방향, 이벤트 좌표로 판단합니다. 팝업을 스크롤하려는 동작을 바깥 클릭과 섞지 않기 위해서입니다. 이 분기는 실제 크기와 좌표에 의존하므로 이 장의 jsdom 실습으로 검증한 범위에 넣지 않습니다.

이후 자신의 팝업과 기준 엘리먼트, 자식 팝업 안에서 발생한 이벤트인지 다시 검사합니다. 여러 검사에 같은 `return`이 반복되지만 모두 같은 이유는 아닙니다. 등록된 다른 트리거, 나중에 삽입된 외부 UI, 스크롤바, 자식 팝업은 서로 다른 관계를 표현합니다. 하나의 거대한 불리언으로 합치지 않고 단계별로 빠져나가므로 각각 어떤 입력을 제외하는지 읽을 수 있습니다.

## 열린 뒤 시작된 누르기만 새 요청입니다

`intentional` 모드에서는 마지막으로 누르기의 시작 시점을 확인합니다.

```ts
// =======================
// 예제 8.9: 이전 제스처의 끝을 새 클릭으로 오해하지 않기 (packages/react/src/floating-ui-react/hooks/useDismiss.ts 488~520행)
// =======================
      // Only `click` events reach this point in intentional mode.
      if (getOutsidePressEvent() === 'intentional') {
        // Press-less clicks (keyboard, assistive technology, `element.click()`) report no
        // click count; `isVirtualClick` also catches the ones that do.
        if (
          (event as MouseEvent).detail !== 0 &&
          !isVirtualClick(event as MouseEvent) &&
          !sawPressWhileOpenRef.current
        ) {
          return;
        }

        // A press that starts inside and ends outside gets one suppressed
        // outside click. Run this after inside-target checks so inside clicks
        // don't consume the one-shot suppression.
        if (suppressNextOutsideClickRef.current) {
          preventedPressSuppressionTimeout.clear();
          suppressNextOutsideClickRef.current = false;
          return;
        }
      }

      if (typeof outsidePress === 'function' && !outsidePress(event)) {
        return;
      }

      if (hasBlockingChild('__outsidePressBubbles')) {
        return;
      }

      store.setOpen(false, createChangeEventDetails(REASONS.outsidePress, event));
      clearInsideReactTree();
    }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/hooks/useDismiss.ts#L488-L520)

클릭 횟수 정보가 있고 가상 클릭도 아닌데, 열린 동안 누르기를 본 적이 없다면 닫지 않습니다. 팝업을 열게 만든 드래그 종료 같은 동작의 마지막 클릭이 늦게 도착했을 수 있기 때문입니다. 반면 키보드나 보조 기술이 만든 누르기 없는 클릭은 허용합니다. `pointerdown`이 없다는 이유만으로 모든 클릭을 버리면 마우스를 쓰지 않는 입력 경로가 사라집니다.

다음 플래그는 내부에서 시작해 바깥에서 끝난 제스처의 클릭을 한 번 억제합니다. 내부 텍스트를 선택하다가 팝업 밖에서 버튼을 놓았다고 생각해 보겠습니다. 마지막 클릭의 대상만 검사하면 닫힐 수 있지만, 동작의 시작은 팝업 안이었습니다. 그래서 시작·끝 위치를 추적하고 그 제스처의 뒤따르는 클릭 한 번을 소비합니다. 영구적으로 바깥 클릭을 막지 않고 이번 동작의 꼬리만 제외하는 것이 핵심입니다.

플래그를 지우는 시점도 중요합니다. 내부 클릭이 먼저 들어왔다고 바깥 클릭 억제를 소비하면 실제로 막아야 할 뒤따르는 클릭을 놓칠 수 있습니다. 원본 주석은 안쪽 대상 검사 이후에 이 분기를 둔다고 설명합니다. 조건문의 순서는 취향 문제가 아니라 어떤 이벤트가 억제 권한을 소비하는지 결정하는 규칙입니다.

마지막에는 컴포넌트가 전달한 `outsidePress` 술어와 닫기를 막는 자식이 있는지 확인하고 나서야 `'outside-press'` 이유로 요청합니다. 훅이 입력을 해석한 결과가 컴포넌트의 정책보다 앞서 확정되지 않는 구조입니다. 일반적인 이벤트 판정은 공유 훅이 맡고, 어떤 다이얼로그의 백드롭인지나 닫기 금지 옵션은 다이얼로그가 정합니다.

## disablePointerDismissal은 마지막 허용 조건입니다

다이얼로그의 술어는 우선 바깥 누르기를 처리할 수 있는 상태인지 보고, 마우스의 보조 버튼과 여러 손가락의 터치를 제외합니다. 그런 다음 현재 자신이 최상위 다이얼로그인지와 닫기 금지 옵션을 검사합니다.

```ts
// =======================
// 예제 8.10: 다이얼로그가 최종적으로 허용하는 바깥 입력 (packages/react/src/dialog/root/useDialogRoot.ts 66~85행)
// =======================
      const target = getTarget(event) as Element | null;
      if (isTopmost && !disablePointerDismissal) {
        // Only close if the click occurred on the dialog's owning backdrop.
        // This supports multiple modal dialogs that aren't nested in the React tree:
        // https://github.com/mui/base-ui/issues/1320
        if (modal) {
          const internalBackdrop = store.context.internalBackdropRef.current;
          const backdrop = store.context.backdropRef.current;
          return internalBackdrop || backdrop
            ? internalBackdrop === target ||
                backdrop === target ||
                (contains(target, popupElement) && !target?.hasAttribute('data-base-ui-portal'))
            : true;
        }
        return true;
      }
      return false;
    },
    escapeKey: isTopmost,
  });
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/dialog/root/useDialogRoot.ts#L66-L85)

비모달에서는 최상위이고 금지 옵션이 꺼져 있으면 바깥 입력을 허용합니다. 모달에서는 자신이 소유한 내부 또는 외부 백드롭인지도 확인합니다. 여러 모달 다이얼로그가 리액트 트리에서 중첩되지 않은 채 존재할 수 있으므로, 다른 다이얼로그의 배경을 눌렀다고 자신까지 닫히면 안 됩니다. 이 검사는 단순한 DOM 바깥 판정 위에 소유권을 더합니다.

`disablePointerDismissal`이 참이면 이 술어는 거짓을 반환합니다. 하지만 Escape 옵션은 별도로 `isTopmost`에 연결되어 있습니다. 그래서 이 prop을 모든 닫기를 금지하는 옵션으로 설명하면 틀립니다. 비모달에서 포커스가 밖으로 나갈 때 닫는 동작도 막지만, Escape나 닫기 버튼까지 막는 전역 잠금은 아닙니다. 공개 API의 이름과 실제로 연결되는 각 경로를 함께 읽어야 합니다.

실습에서는 먼저 금지하지 않은 같은 비모달 구조를 사용해 눌림과 놓임을 나누어 보겠습니다. 바깥 대상은 포커스를 받는 버튼 대신 평범한 `div`를 사용합니다. 입력의 기본 포커스 이동이 `focus-out` 닫기를 먼저 일으키지 않도록, 바깥 누르기라는 한 경로를 관찰하기 위해서입니다.

```tsx
// =======================
// 예제 8.11: 비모달의 마우스 닫기는 click에서 일어난다
// labs/04-base-ui/08-dismiss/dialog-dismiss.test.tsx
// =======================
  it('비모달 Dialog는 바깥에서 누르기 시작할 때가 아니라 click에서 닫힌다', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    render(<Example onOpenChange={onOpenChange} />)
    const outside = screen.getByTestId('outside')

    await user.pointer({ target: outside, keys: '[MouseLeft>]' })

    expect(screen.getByRole('dialog')).not.toBeNull()
    expect(onOpenChange).not.toHaveBeenCalled()

    await user.pointer({ target: outside, keys: '[/MouseLeft]' })

    expect(onOpenChange).toHaveBeenCalledWith(
      false, expect.objectContaining({ reason: 'outside-press' }),
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })
```

첫 `user.pointer`는 마우스 왼쪽 버튼을 누른 상태로 둡니다. 그때는 팝업이 남고 콜백도 호출되지 않습니다. 두 번째 입력으로 버튼을 놓으면 클릭이 완성되고, 그제야 `outside-press`가 전달됩니다. 단순히 완성된 클릭 하나를 보내는 테스트보다 어느 단계에서 닫혔는지를 정확하게 확인할 수 있습니다. 실제 라이브러리의 문서 리스너와 대상 리스너를 그대로 지나갑니다.

같은 구조에서 옵션만 켜면 결과가 바뀝니다.

```tsx
// =======================
// 예제 8.12: 바깥 누르기 차단과 Escape를 구분하기
// labs/04-base-ui/08-dismiss/dialog-dismiss.test.tsx
// =======================
  it('disablePointerDismissal은 바깥 누르기를 막지만 Escape는 막지 않는다', async () => {
    const user = userEvent.setup()
    const onOpenChange = vi.fn()
    render(<Example blocked onOpenChange={onOpenChange} />)

    await user.click(screen.getByTestId('outside'))

    expect(screen.getByRole('dialog')).not.toBeNull()
    expect(onOpenChange).not.toHaveBeenCalled()

    await act(async () => { fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' }) })
    expect(onOpenChange).toHaveBeenCalledWith(
      false, expect.objectContaining({ reason: 'escape-key' }),
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })
```

바깥을 클릭한 뒤에도 팝업은 존재하고 닫기 콜백은 호출되지 않습니다. 이어서 Escape를 보내면 실제로 닫히므로, 옵션이 포인터 경로만 제한한다는 사실을 확인합니다. 금지 테스트만 있었다면 이벤트가 잘못 전달되어 닫히지 않은 경우도 통과할 수 있지만, 앞의 같은 구조에서 바깥 클릭이 닫기를 일으켰으므로 그 가능성을 함께 줄였습니다.

## 중첩에서는 전파 정책과 자식 상태를 함께 봅니다

팝업 안에 다른 팝업이 있을 때 문서 리스너를 각각 등록하면 같은 Escape를 여러 층이 받을 수 있습니다. `useDismiss`는 **플로팅 트리(FloatingTree)**를 통해 논리적인 부모와 자식 관계를 읽을 수 있습니다. 포털로 DOM 위치가 바뀌어도 이 관계는 노드의 `id`와 `parentId`로 표현됩니다.

```tsx
// =======================
// 예제 8.13: 논리 트리에 노드를 등록하기 (packages/react/src/floating-ui-react/components/FloatingTree.tsx 32~50행)
// =======================
export function useFloatingNodeId(externalTree?: FloatingTreeStore): string | undefined {
  const id = useId();
  const tree = useFloatingTree(externalTree);
  const parentId = useFloatingParentNodeId();

  useIsoLayoutEffect(() => {
    if (!id) {
      return undefined;
    }

    const node = { id, parentId };
    tree?.addNode(node);
    return () => {
      tree?.removeNode(node);
    };
  }, [tree, id, parentId]);

  return id;
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/components/FloatingTree.tsx#L32-L50)

노드는 레이아웃 이펙트에서 트리에 들어가고 정리 때 빠집니다. 자식을 찾는 유틸은 직접 자식을 고른 뒤 재귀적으로 아래 노드까지 찾아갑니다. 기본적으로 열린 자식만 결과에 포함하므로 닫힌 팝업이 영구적으로 부모의 닫기를 막지 않습니다. 화면 위에 무엇이 겹쳐 있는지를 CSS 순서만으로 추측하는 것이 아니라, 열림 상태와 논리 관계를 함께 관리합니다.

기본 전파 정책은 두 입력에서 다릅니다.

```ts
// =======================
// 예제 8.14: Escape와 바깥 누르기의 기본 전파 값 (packages/react/src/floating-ui-react/hooks/useDismiss.ts 35~44행)
// =======================
export function normalizeProp(
  normalizable?: boolean | { escapeKey?: boolean | undefined; outsidePress?: boolean | undefined },
) {
  return {
    escapeKey:
      typeof normalizable === 'boolean' ? normalizable : (normalizable?.escapeKey ?? false),
    outsidePress:
      typeof normalizable === 'boolean' ? normalizable : (normalizable?.outsidePress ?? true),
  };
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/hooks/useDismiss.ts#L35-L44)

Escape는 기본적으로 위로 전파하지 않고, 바깥 누르기는 기본적으로 전파를 허용합니다. Escape 한 번에 전체 팝업 계층을 모두 닫는 동작과, 전체 계층 바깥을 눌렀을 때 관련 팝업들을 정리하는 동작은 의미가 다르기 때문입니다. 따라서 중첩 팝업은 항상 최상위 하나만 닫힌다고 모든 이벤트에 일반화할 수 없습니다. 이벤트 종류와 전파 설정을 함께 봐야 합니다.

```ts
// =======================
// 예제 8.15: 닫기를 막는 열린 자식을 찾기 (packages/react/src/floating-ui-react/hooks/useDismiss.ts 169~179행)
// =======================
  const hasBlockingChild = useStableCallback(
    (bubbleKey: '__escapeKeyBubbles' | '__outsidePressBubbles') => {
      const nodeId = dataRef.current.floatingContext?.nodeId;
      const children = tree ? getNodeChildren(tree.nodesRef.current, nodeId) : [];

      return children.some(
        (child) => child.context?.open && !child.context.dataRef.current[bubbleKey],
      );
    },
  );

```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/hooks/useDismiss.ts#L169-L179)

이 함수는 해당 입력의 전파를 허용하지 않는 열린 자식이 있으면 참을 반환합니다. Escape 처리와 바깥 누르기 처리에서 각각 다른 키로 호출됩니다. 자식이 닫기를 처리할 권한을 갖고 있다면 부모가 같은 입력에 성급하게 반응하지 않게 하는 장치입니다. DOM 버블링이 우연히 어떤 순서로 실행되는지만 믿지 않고, 관계와 정책을 직접 확인합니다.

다만 실제 Dialog에는 여기에 더해 다이얼로그 전용 중첩 추적이 있습니다. `DialogInteractions`는 자식이 열린 개수를 부모 컨텍스트 콜백으로 전달하고, 자기 안에 열린 다이얼로그가 없을 때만 `isTopmost`를 참으로 둡니다. 이 값을 Escape 허용과 바깥 누르기 술어 모두에 사용합니다. 따라서 아래 실습이 통과했다는 사실만으로 FloatingTree의 모든 옵션을 검증했다고 말하지 않겠습니다. 실제 Dialog의 한 층씩 닫히는 결과를 검증하고, 일반 훅의 트리 정책은 별도의 소스로 읽은 것입니다.

```tsx
// =======================
// 예제 8.16: 중첩 Dialog는 안쪽부터 닫힌다
// labs/04-base-ui/08-dismiss/dialog-dismiss.test.tsx
// =======================
  it('중첩 Dialog에서 Escape를 한 번 누르면 안쪽만 닫힌다', async () => {
    const outerChange = vi.fn()
    const innerChange = vi.fn()
    render(
      <Dialog.Root defaultOpen onOpenChange={outerChange}>
        <Dialog.Portal>
          <Dialog.Popup>
            <Dialog.Title>바깥 대화상자</Dialog.Title>
            <Dialog.Description>부모입니다.</Dialog.Description>
            <Dialog.Root defaultOpen onOpenChange={innerChange}>
              <Dialog.Portal>
                <Dialog.Popup>
                  <Dialog.Title>안쪽 대화상자</Dialog.Title>
                  <Dialog.Description>자식입니다.</Dialog.Description>
                </Dialog.Popup>
              </Dialog.Portal>
            </Dialog.Root>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>,
    )

    await act(async () => {
      fireEvent.keyDown(screen.getByRole('dialog', { name: '안쪽 대화상자' }), { key: 'Escape' })
    })

    expect(innerChange).toHaveBeenCalledWith(
      false, expect.objectContaining({ reason: 'escape-key' }),
    )
    expect(outerChange).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog', { name: '바깥 대화상자' })).not.toBeNull()
    expect(screen.queryByRole('dialog', { name: '안쪽 대화상자' })).toBeNull()
  })
```

안쪽 팝업에서 Escape를 보낸 뒤 자식 콜백은 닫기를 보고하지만 부모 콜백은 호출되지 않습니다. DOM에서도 안쪽만 사라지고 바깥 다이얼로그는 남습니다. 단지 콜백 순서를 기록하는 것보다 사용자가 보는 결과에 가까운 확인입니다. 부모를 별도의 형제 루트로 두는 경우와 리액트 트리에서 중첩하는 경우는 관계가 다르므로, 이 테스트의 결론도 실제로 만든 중첩 구조에 한정합니다.

## 리스너의 수명도 열린 상태를 따릅니다

`useDismiss`는 필요한 문서 리스너를 열림 상태에 맞춰 설치하고 정리합니다. 반환된 정리 함수에서는 리스너뿐 아니라 이번 누르기에서 사용한 타이머와 플래그도 정리합니다. 닫힌 뒤 남은 억제 플래그가 다음 열기에서 첫 바깥 클릭을 무시하게 만들면, 이벤트 판정 자체는 맞아도 사용자는 버튼이 한 번 먹지 않는 것처럼 느낄 수 있습니다. 입력 상태의 수명 역시 팝업의 열기 주기에 맞춰야 합니다.

이 장에서 읽은 ref들은 화면에 직접 표시할 값이 아닙니다. 누름이 내부에서 시작되었는지, 열린 동안 시작을 봤는지, 다음 클릭 한 번을 무시할지 같은 일시적인 사건 기록입니다. 그래서 매번 리액트 상태를 갱신해 렌더할 필요 없이 이벤트 처리 사이에서 기억합니다. 반면 실제 열림 상태는 스토어로 돌아갑니다. 사건을 해석하기 위한 메모리와 화면을 결정하는 상태를 분리한 구조입니다.

실습은 고정된 시간만큼 기다리지 않고 `user-event`가 만든 눌림·놓임과 `act`의 갱신 완료를 기준으로 단언합니다. 일반 Escape와 마우스 입력은 실제 패키지를 거치지만, IME의 플랫폼별 순서, 터치 이동량, 스크롤바 좌표, 제삼자 삽입 UI, 전체 FloatingTree 조합은 실행으로 확인한 범위가 아닙니다. 그 범위를 명시해야 `useDismiss`의 긴 조건문을 읽은 것과 모든 환경에서 검증한 것을 혼동하지 않게 됩니다.

## 정리하면

- 닫기 요청은 원래 이벤트와 의미를 나타내는 `reason`을 함께 전달하며, 취소와 전파 허용은 별도로 처리합니다.
- Escape는 열림과 활성 상태뿐 아니라 문자 조합 상태와 자식 팝업의 권한을 확인합니다.
- 바깥 누르기의 판단 시점은 정책으로 정하고, 시작 위치와 시작 시점을 기억하여 이전 제스처의 끝을 제외합니다.
- 같은 팝업의 다른 트리거와 논리적인 자식 팝업은 단순한 바깥 DOM으로 취급하지 않습니다.
- 실제 Dialog 실습에서 비모달은 마우스 클릭 완성 뒤 닫혔고, 포인터 닫기 금지 상태에서도 Escape는 동작했으며, 중첩 Escape는 안쪽만 닫았습니다.

제가 이 파일에서 중요하게 보는 점은 사용자 동작의 의미가 이벤트 하나에 전부 들어 있지 않다는 사실입니다. 같은 클릭도 어디서 시작했고 언제 팝업이 열렸으며 어떤 트리거와 연결되어 있는지에 따라 다른 입력이 됩니다. Base UI는 그 문맥을 기억한 뒤 마지막에 짧은 닫기 요청을 보냅니다. 다음 장에서는 그렇게 닫기로 결정한 팝업이 왜 DOM에서 곧바로 사라지지 않는지, 종료 애니메이션과 마운트 수명이 만나는 부분을 읽어 보겠습니다.

