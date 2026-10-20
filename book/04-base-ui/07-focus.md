# 7장. 포커스는 들어갈 때보다 돌아올 때 어렵습니다

팝업이 열리면 첫 입력에 포커스를 주고, 닫히면 버튼으로 돌아오게 하면 되지 않을까요? 이 질문만 놓고 보면 `FloatingFocusManager.tsx`도 두 번의 포커스 이동을 연결하는 파일이라고 예상하기 쉽습니다. 하지만 파일은 천 줄이 넘고, `focus()`를 호출하는 것뿐 아니라 호출하지 말아야 할 상황을 고르는 데도 많은 코드를 씁니다. 사용자가 이미 다른 곳으로 이동했거나 팝업이 그사이에 닫혔다면, 조금 전에 계산한 올바른 포커스 대상도 이제는 잘못된 대상이 될 수 있었던 것입니다.

이 장에서는 그 파일의 모든 기능을 따라가지 않습니다. 버튼을 눌러 다이얼로그를 열고, 내부에서 Tab으로 이동하고, 닫기 버튼으로 닫아 원래 버튼으로 돌아오는 한 경로를 읽습니다. 6장에서 스토어가 닫는 동안에도 활성 트리거를 기억한 이유가 여기서 드러납니다. 포커스 관리는 엘리먼트 하나를 찾는 문제이면서 동시에 어느 시점까지 그 엘리먼트를 기억해도 되는지 정하는 문제입니다.

> 이 장은 Base UI 1.9.0을 기준으로 합니다. 실습은 jsdom에서 실제 Dialog의 초기 포커스와 닫은 뒤 포커스를 확인합니다. 브라우저의 실제 Tab 순환, 화면 읽기 프로그램의 가상 커서, 스크롤 이동은 소스 읽기와 구분합니다.

## 팝업이 포커스 매니저에 넘기는 것

먼저 호출하는 쪽부터 보겠습니다. `Dialog.Popup`은 자신이 만든 엘리먼트를 포커스 매니저의 자식으로 넣습니다.

```tsx
// =======================
// 예제 7.1: 다이얼로그의 정책을 포커스 매니저에 전달하기 (packages/react/src/dialog/popup/DialogPopup.tsx 97~110행)
// =======================
  return (
    <FloatingFocusManager
      context={floatingRootContext}
      openInteractionType={openMethod}
      disabled={!mounted}
      closeOnFocusOut={!disablePointerDismissal}
      initialFocus={resolvedInitialFocus}
      returnFocus={finalFocus}
      modal={modal !== false}
      restoreFocus="popup"
    >
      {element}
    </FloatingFocusManager>
  );
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/dialog/popup/DialogPopup.tsx#L97-L110)

`disabled`가 `!open`이 아니라 `!mounted`라는 점이 중요합니다. 닫기 요청이 들어와도 DOM이 남아 있는 동안에는 포커스 관리의 수명이 바로 끝나지 않습니다. 이전 장에서 구분한 두 불리언이 실제 소비자에게 다른 의미로 쓰이는 첫 장면입니다. 팝업이 마운트되어 있는 동안 기억할 정보가 있고, 정말 제거되거나 관리가 비활성화될 때 돌려줄 포커스가 있습니다.

`initialFocus`와 `finalFocus`는 각각 초기 대상과 복귀 정책으로 전달됩니다. 두 prop 모두 단순한 엘리먼트만 받지 않습니다. 기본 동작을 뜻하는 참, 이동하지 않음을 뜻하는 거짓, ref, 입력 방식에 따라 대상을 결정하는 함수까지 받을 수 있습니다. 매니저가 할 일은 무조건 첫 버튼을 찾는 것이 아니라, 이 정책을 실제 엘리먼트와 현재 사용자 동작에 맞춰 해석하는 것입니다.

특히 다이얼로그의 `modal` 값은 그대로 전달되지 않고 `modal !== false`로 바뀝니다. 따라서 `true`와 `'trap-focus'`는 포커스 매니저 안에서는 둘 다 모달입니다. 반면 `false`만 비모달 경로를 탑니다. 이 한 줄을 읽지 않고 이름만 비교하면 세 모드가 모두 서로 다른 포커스 트랩을 가진다고 오해할 수 있습니다. 세 모드의 차이는 포커스뿐 아니라 루트의 스크롤 잠금과 배경 처리까지 함께 봐야 합니다.

## 첫 후보를 고르기 전에 한 번 기다립니다

매니저는 루트 스토어에서 현재 열림 상태와 기준 엘리먼트, 팝업 엘리먼트를 읽습니다. 이 중 `floatingFocusElement`는 실제로 포커스를 관리할 컨테이너이며, 다이얼로그에서는 팝업에 붙인 포커스 가능한 속성과 이어집니다. 초기 이동을 수행하는 레이아웃 이펙트는 다음과 같이 시작합니다.

```tsx
// =======================
// 예제 7.2: 열림 상태와 기존 포커스를 먼저 확인하기 (packages/react/src/floating-ui-react/components/FloatingFocusManager.tsx 679~708행)
// =======================
  // Focus the initial element when the floating element opens.
  useIsoLayoutEffect(() => {
    if (!open || disabled || !isHTMLElement(floatingFocusElement)) {
      return;
    }

    closeTypeRef.current = '';
    lastInteractionTypeRef.current = '';

    const doc = ownerDocument(floatingFocusElement);
    const previouslyFocusedElement = activeElement(doc);

    // Wait for any layout effect state setters to execute to set `tabIndex`.
    queueMicrotask(() => {
      const initialFocusValueOrFn = initialFocusRef.current;
      const resolvedInitialFocus =
        typeof initialFocusValueOrFn === 'function'
          ? initialFocusValueOrFn(openInteractionTypeRef.current || '')
          : initialFocusValueOrFn;

      // `null` should fallback to default behavior in case of an empty ref.
      if (resolvedInitialFocus === undefined || resolvedInitialFocus === false) {
        return;
      }

      const focusAlreadyInsideFloatingEl = contains(floatingFocusElement, previouslyFocusedElement);

      if (focusAlreadyInsideFloatingEl) {
        return;
      }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/components/FloatingFocusManager.tsx#L679-L708)

열려 있지 않거나 비활성 상태이거나 실제 HTML 엘리먼트가 없으면 아무 일도 하지 않습니다. 이 조건은 단순한 방어 코드가 아니라 실행 가능한 시점을 정합니다. 스토어의 열림 값이 참이어도 아직 ref가 연결되지 않았다면 포커스를 줄 대상은 없습니다. 상태 변화와 DOM 연결이 서로 다른 단계에서 완료된다는 사실을 이펙트가 받아들이는 것입니다.

이후 현재 포커스를 저장하고 마이크로태스크를 예약합니다. 원본 주석은 레이아웃 이펙트의 상태 변경이 `tabIndex`를 설정할 때까지 기다리기 위해서라고 설명합니다. 아직 이펙트가 실행 중인 시점에 후보를 즉시 고르면, 같은 커밋에서 다른 부분이 준비할 포커스 가능 상태를 놓칠 수 있습니다. 무조건 긴 타이머를 두는 대신 같은 작업 뒤의 마이크로태스크를 사용해 준비 단계와 이동 단계를 나눕니다.

함수형 `initialFocus`는 열게 된 입력 방식을 받습니다. 그래서 마우스로 열었을 때와 터치로 열었을 때 다른 대상을 고를 수 있습니다. 실제 다이얼로그의 기본 resolver는 터치인 경우 팝업 자체를 돌려줍니다. 입력에 곧바로 포커스를 주면 가상 키보드가 나타날 수 있기 때문이라는 주석이 붙어 있습니다. 이 장의 실습은 데스크톱과 모바일의 키보드 표시를 재현하지 않으며, 이 부분은 호출 코드에 드러난 정책으로 읽습니다.

`false`나 `undefined`가 해석 결과이면 이동하지 않습니다. `null`은 다릅니다. 비어 있는 ref 같은 경우 기본 동작으로 돌아가기 위한 값입니다. 모든 빈 값을 같은 뜻으로 처리하지 않은 것입니다. 정책 함수에서 아무것도 반환하지 않는 것과 명시적으로 기본값을 선택하는 것은 API 사용자의 의도가 다르므로, 조건도 그 차이를 그대로 유지합니다.

또한 초기 포커스가 이미 팝업 안에 있었다면 이동하지 않습니다. 자식이 직접 포커스를 준비했는데 부모가 다시 첫 입력으로 끌고 가면 사용자의 설정을 덮어쓰게 됩니다. 라이브러리가 기본값을 제공한다는 것은 모든 경우에 우선권을 갖는다는 뜻이 아닙니다. 이 코드는 이미 성립한 내부 포커스를 기본 자동 이동보다 먼저 존중합니다.

```tsx
// =======================
// 예제 7.3: 기본 대상은 첫 Tab 후보와 팝업 (packages/react/src/floating-ui-react/components/FloatingFocusManager.tsx 710~727행)
// =======================
      let focusableElements: Array<FocusableElement> | null = null;
      const getDefaultFocusElement = () => {
        if (focusableElements == null) {
          focusableElements = getTabbableContent(floatingFocusElement);
        }

        return focusableElements[0] || floatingFocusElement;
      };

      let elToFocus: FocusableElement | null | undefined;
      if (resolvedInitialFocus === true || resolvedInitialFocus === null) {
        elToFocus = getDefaultFocusElement();
      } else {
        elToFocus = resolveRef(resolvedInitialFocus);
      }
      elToFocus = elToFocus || getDefaultFocusElement();

      const hadFocusInside = contains(floatingFocusElement, activeElement(doc));
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/components/FloatingFocusManager.tsx#L710-L727)

기본 후보 목록은 필요할 때 한 번만 구합니다. 명시적인 ref가 유효하면 모든 자식을 검색할 이유가 없습니다. 참이나 `null`을 받았을 때만 기본 후보를 고르고, 명시 대상이 비어 있어도 마지막 줄에서 기본 후보로 돌아갑니다. 이 짧은 코드에는 정책 우선순위와 검색 비용을 줄이는 결정이 함께 들어 있습니다.

첫 번째 후보가 없으면 팝업 자체를 고릅니다. 제목과 설명만 있는 다이얼로그도 열릴 수 있으므로, 내부에 버튼이나 입력이 반드시 있다는 가정은 할 수 없습니다. `Dialog.Popup`이 `tabIndex: -1`을 갖는 이유도 여기와 연결됩니다. Tab 순서에 불필요한 자리를 더하지 않으면서 프로그램에서 팝업을 포커스할 수 있게 합니다. 포커스할 수 있다는 사실과 Tab으로 방문한다는 사실은 같지 않습니다.

## tabbable은 태그 이름 목록보다 많은 것을 봅니다

그렇다면 첫 번째 후보는 어떻게 고를까요? `querySelector('button, input')` 정도로 찾으면 충분할 것 같지만, 실제로는 숨겨진 조상 안의 버튼이나 비활성 입력을 제외해야 합니다. Base UI는 `utils/tabbable.ts`의 함수를 사용합니다.

```ts
// =======================
// 예제 7.4: 엘리먼트와 조상의 포커스 가능 조건 (packages/react/src/floating-ui-react/utils/tabbable.ts 59~85행)
// =======================
function isFocusableElement(element: Element | null): element is FocusableElement {
  if (!isFocusableCandidate(element) || !element.isConnected || element.matches(':disabled')) {
    return false;
  }

  for (let current: Element | null = element; current; current = getParentElement(current)) {
    const isAncestor = current !== element;
    const isSlot = getNodeName(current) === 'slot';

    if (current.hasAttribute('inert')) {
      return false;
    }

    if (
      (isAncestor &&
        getNodeName(current) === 'details' &&
        !(current as HTMLDetailsElement).open &&
        !isWithinOpenDetailsSummary(element, current)) ||
      current.hasAttribute('hidden') ||
      (!isSlot && !isVisibleInTabbableTree(current, isAncestor))
    ) {
      return false;
    }
  }

  return true;
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/utils/tabbable.ts#L59-L85)

후보인지 검사하는 것에 더해 문서에 연결되어 있는지, 비활성화되어 있지 않은지 확인합니다. 이어서 조상을 따라 올라가며 `inert`와 `hidden`, 닫힌 `details`의 내부인지, 보이는 상태인지를 봅니다. 자기 자신은 멀쩡한 버튼이어도 숨겨진 조상 안에 있으면 방문할 수 없습니다. 유효성 판단이 엘리먼트 하나에서 끝나지 않는 이유입니다.

조상을 찾는 코드 역시 `parentElement`만 쓰지 않습니다. 슬롯에 할당된 엘리먼트와 섀도 루트의 호스트를 고려합니다. 우리가 JSX에서 보는 부모, 일반 DOM의 부모, 사용자가 이동하는 합성 트리의 부모가 언제나 같지는 않기 때문입니다. 다이얼로그 안에 웹 컴포넌트가 들어간 경우에도 후보 판정이 실제 사용자에게 보이는 구조를 따라야 합니다.

후보를 모은 뒤에는 `tabIndex`가 음수가 아닌 것과 라디오 그룹의 규칙을 적용합니다. 같은 이름과 폼을 가진 라디오 중 체크된 항목이 있으면 그 항목을 Tab 후보로 삼고, 없으면 첫 후보를 고릅니다. 단순히 포커스 가능한 모든 엘리먼트를 배열로 반환하면 라디오 그룹 하나에 불필요한 Tab 정류장이 여러 개 생길 수 있습니다. 표준 입력의 동작을 컴포넌트 내부 탐색에서도 보존하려는 것입니다.

이처럼 `focusable`과 `tabbable`은 서로 다른 질문입니다. 전자는 프로그램에서 포커스를 줄 수 있는 후보를 모으고, 후자는 Tab 순서에 포함할 후보를 좁힙니다. 초기 대상이 없는 경우 팝업 자체로 돌아갈 수 있는 것도 두 개념을 분리했기 때문입니다. 코드가 같은 엘리먼트를 어떤 순간에는 후보로 사용하고 어떤 순간에는 Tab 순서에서 제외하더라도 모순이 아닙니다.

다만 이 판정 코드를 읽었다고 브라우저의 모든 가시성 규칙을 jsdom에서 검증했다고 말할 수는 없습니다. jsdom에는 실제 레이아웃과 화면 페인트가 없으므로 CSS가 만들어 내는 공간적 가시성이나 스크롤 위치를 그대로 재현하지 못합니다. 실습에서는 실제로 존재하는 간단한 입력과 버튼만 놓고 포커스 대상이 바뀌는지를 확인합니다. 후보 선택 알고리즘 전체의 브라우저 적합성은 별도의 환경에서 확인해야 하는 범위입니다.

## 예약한 포커스는 실행 직전에도 유효해야 합니다

대상을 찾은 다음에도 곧바로 `focus()`를 호출하지 않는 경우가 있습니다. 매니저는 `enqueueFocus`를 사용하고, 실제 호출 직전의 조건까지 함께 넘깁니다.

```tsx
// =======================
// 예제 7.5: 이미 닫혔거나 내부로 이동했다면 끌어오지 않기 (packages/react/src/floating-ui-react/components/FloatingFocusManager.tsx 729~758행)
// =======================
      // Screen readers re-sync focus to their cursor right after a synthesized press. A focus
      // that lands a frame later reads as a stray move and gets pulled back to the reference.
      const openEvent = dataRef.current.openEvent;
      const openedByVirtualPress =
        openEvent?.type === 'mousedown' && isVirtualClick(openEvent as MouseEvent);

      // enqueueFocus returns a rAF-cancel function; we intentionally don't cancel this focus.
      void enqueueFocus(elToFocus, {
        sync: openedByVirtualPress,
        preventScroll: elToFocus === floatingFocusElement,
        shouldFocus() {
          // If the floating element has closed before this runs — e.g. tabbing out of a
          // kept-mounted popup — don't pull focus back onto the initial element after it has
          // legitimately moved elsewhere.
          if (!openRef.current) {
            return false;
          }

          if (hadFocusInside) {
            return true;
          }

          const currentActiveElement = activeElement(doc);
          const focusMovedInside =
            currentActiveElement !== elToFocus &&
            contains(floatingFocusElement, currentActiveElement);

          return !focusMovedInside;
        },
      });
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/components/FloatingFocusManager.tsx#L729-L758)

여기에는 시간의 순서가 세 겹으로 있습니다. 이펙트가 시작될 때 기억한 포커스, 마이크로태스크에서 후보를 계산한 뒤의 포커스, 예약된 이동이 실행될 때의 포커스입니다. 그 사이 자식이 포커스를 옮길 수 있고 사용자가 팝업을 닫을 수도 있습니다. 처음 계산한 대상이 유효했다고 마지막 시점에도 강제로 적용하면, 닫힌 팝업에 포커스를 되돌리거나 사용자가 선택한 다른 입력을 빼앗게 됩니다.

`shouldFocus`는 먼저 최신 `openRef`를 읽습니다. 이미 닫혔다면 예약된 이동을 버립니다. 열려 있어도 다른 내부 엘리먼트로 포커스가 이동했다면 그 이동을 존중합니다. 여기서 ref는 렌더를 줄이는 도구인 동시에 지연된 작업이 최신 값을 읽게 하는 도구입니다. 이펙트를 만들 당시의 `open`만 클로저로 잡으면 나중에 닫힌 사실을 보지 못할 수 있습니다.

가상 클릭으로 판단되는 특정 입력은 동기적으로 처리합니다. 원본 주석은 화면 읽기 프로그램이 합성 누르기 직후 커서와 포커스를 다시 맞추는 상황을 설명합니다. 한 프레임 늦게 들어온 포커스가 엉뚱한 이동으로 취급되어 기준 엘리먼트로 되돌아갈 수 있으므로, 이 경로에서는 지연을 생략합니다. 모든 포커스를 빠르게 하거나 느리게 하는 단일 규칙보다 입력의 종류에 맞는 규칙을 선택한 것입니다.

```ts
// =======================
// 예제 7.6: 예약과 취소를 함께 제공하는 enqueueFocus (packages/react/src/floating-ui-react/utils/enqueueFocus.ts 11~37행)
// =======================
let rafId = 0;
export function enqueueFocus(el: FocusableElement | null, options: Options = {}) {
  const { preventScroll = false, sync = false, shouldFocus } = options;

  cancelAnimationFrame(rafId);

  function exec() {
    if (shouldFocus && !shouldFocus()) {
      return;
    }
    el?.focus({ preventScroll });
  }

  if (sync) {
    exec();
    return NOOP;
  }

  const currentRafId = requestAnimationFrame(exec);
  rafId = currentRafId;
  return () => {
    if (rafId === currentRafId) {
      cancelAnimationFrame(currentRafId);
      rafId = 0;
    }
  };
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/utils/enqueueFocus.ts#L11-L37)

이 함수는 이전에 예약한 프레임을 취소하고 새 작업을 등록합니다. 동기 옵션이면 같은 실행 함수를 바로 호출하고, 아니면 `requestAnimationFrame`으로 예약합니다. 반환된 함수는 자신이 만든 예약이 아직 현재 예약일 때만 취소합니다. 예전 작업의 정리 함수가 뒤늦게 실행되어 더 새로운 작업까지 취소하는 일을 막습니다. 작업의 식별자를 비교하는 이유가 여기에 있습니다.

매니저는 초기 포커스 예약의 취소 함수를 일부러 사용하지 않는다는 주석을 남깁니다. 대신 실행 순간의 `shouldFocus`가 유효성을 판정합니다. 취소와 무효화는 비슷해 보여도 다른 방법입니다. 모든 이펙트 정리에서 예약을 끊는 방식이 적합하지 않을 때는, 작업이 실행되더라도 현재 상태에 맞지 않으면 아무 동작도 하지 않게 만들 수 있습니다. 여기서는 팝업의 최신 상태와 이미 이동한 포커스를 확인하는 쪽을 택했습니다.

## Tab이 경계에 닿으면 보이지 않는 엘리먼트를 만납니다

초기 포커스가 들어갔다면 이제 사용자가 Tab으로 움직입니다. Base UI는 모든 키 입력마다 전체 순서를 직접 구현하는 대신, 콘텐츠 앞뒤에 **포커스 가드(focus guard)**를 둡니다. 이름은 거창하지만 실제 모양은 숨겨진 `span`입니다.

```tsx
// =======================
// 예제 7.7: Tab 순서에 들어가는 보이지 않는 가드 (packages/react/src/utils/FocusGuard.tsx 14~41행)
// =======================
  const [role, setRole] = React.useState<'button' | undefined>();

  useIsoLayoutEffect(() => {
    // Unlike NVDA and JAWS, VoiceOver's virtual cursor triggers `onFocus` as
    // it moves — but only on focusable/role-button elements through WebKit's
    // NSAccessibility path. Setting `role="button"` lets the focus trap catch
    // the cursor.
    if (platform.screenReader.voiceOver && platform.engine.webkit) {
      setRole('button');
    }
  }, []);

  const restProps = {
    tabIndex: 0,
    // Role is only for VoiceOver
    role,
  };

  return (
    <span
      {...props}
      ref={ref}
      style={visuallyHidden}
      aria-hidden={role ? undefined : true}
      {...restProps}
      data-base-ui-focus-guard=""
    />
  );
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/utils/FocusGuard.tsx#L14-L41)

`tabIndex: 0`이므로 브라우저의 Tab 이동이 이 엘리먼트에 도착할 수 있습니다. 시각적으로는 숨기지만 포커스 대상 자체를 제거하지는 않습니다. `display: none`으로 없애 버리면 경계에 도달했다는 사실을 감지할 수 없으므로, 가드는 보이지 않는 것과 존재하지 않는 것을 구분해야 합니다. `data-base-ui-focus-guard`는 다른 로직이 이 특별한 엘리먼트를 알아보는 표시입니다.

일반 경로에서는 접근성 트리에 불필요하게 나타나지 않도록 `aria-hidden`을 붙입니다. 그런데 WebKit에서 VoiceOver가 사용하는 경로에서는 `role="button"`을 설정하고 이 속성 처리도 달라집니다. 주석은 가상 커서의 이동이 포커스 이벤트로 이어지게 하기 위해서라고 설명합니다. 보이는 UI만 생각하면 이상한 버튼 역할이지만, 다른 입력 경로에서 같은 경계를 포착하기 위한 결정입니다. 이 플랫폼 분기는 jsdom 테스트에서 확인한 결과가 아니라 소스가 설명하는 의도입니다.

매니저의 앞쪽 가드는 다음과 같이 연결됩니다.

```tsx
// =======================
// 예제 7.8: 앞 경계에서 마지막 후보로 이동하기 (packages/react/src/floating-ui-react/components/FloatingFocusManager.tsx 1003~1028행)
// =======================
  const shouldRenderGuards =
    !disabled && (modal ? !isUntrappedTypeableCombobox : true) && (isInsidePortal || modal);

  return (
    <React.Fragment>
      {shouldRenderGuards && (
        <FocusGuard
          data-type="inside"
          ref={mergedBeforeGuardRef}
          onFocus={(event) => {
            if (modal) {
              const els = getTabbableContent();
              // enqueueFocus returns a rAF-cancel function we don't need here.
              void enqueueFocus(els[els.length - 1]);
            } else if (portalContext?.portalNode) {
              preventReturnFocusRef.current = false;
              if (isOutsideEvent(event, portalContext.portalNode)) {
                const nextTabbable = getNextTabbable(domReference);
                nextTabbable?.focus();
              } else {
                resolveRef(previousFocusableElement ?? portalContext.beforeOutsideRef)?.focus();
              }
            }
          }}
        />
      )}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/components/FloatingFocusManager.tsx#L1003-L1028)

모달이면 앞 가드로 들어온 포커스를 마지막 후보로 보냅니다. 첫 항목에서 Shift+Tab을 누르면 앞 경계에 닿고, 그 경계가 마지막 항목으로 이어지는 구조입니다. 비모달이면 포털 바깥에서 들어왔는지 안에서 나왔는지를 판단해 다른 위치로 연결합니다. 포털 때문에 DOM의 순서와 논리적인 호출 위치가 달라졌더라도 사용자가 이동을 이어 갈 수 있게 하는 경로입니다.

뒤쪽도 대칭적으로 생겼습니다.

```tsx
// =======================
// 예제 7.9: 뒤 경계에서 첫 후보로 이동하기 (packages/react/src/floating-ui-react/components/FloatingFocusManager.tsx 1029~1052행)
// =======================
      {children}
      {shouldRenderGuards && (
        <FocusGuard
          data-type="inside"
          ref={mergedAfterGuardRef}
          onFocus={(event) => {
            if (modal) {
              // enqueueFocus returns a rAF-cancel function we don't need here.
              void enqueueFocus(getTabbableContent()[0]);
            } else if (portalContext?.portalNode) {
              if (closeOnFocusOut) {
                preventReturnFocusRef.current = true;
              }

              if (isOutsideEvent(event, portalContext.portalNode)) {
                const prevTabbable = getPreviousTabbable(domReference);
                prevTabbable?.focus();
              } else {
                resolveRef(nextFocusableElement ?? portalContext.afterOutsideRef)?.focus();
              }
            }
          }}
        />
      )}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/components/FloatingFocusManager.tsx#L1029-L1052)

모달에서는 뒤 경계가 첫 후보로 돌아갑니다. 반면 비모달에서는 다음 바깥 후보나 포털의 바깥 가드 쪽으로 전달할 수 있습니다. 따라서 가드가 DOM에 존재한다는 사실만으로 포커스가 반드시 갇힌다고 판단하면 안 됩니다. 가드는 경계를 감지하는 장치이고, 그 경계에서 순환할지 밖으로 나갈지는 `modal`과 포털 문맥이 결정합니다.

후보가 하나도 없으면 앞뒤 가드로 돌려보낼 대상도 없습니다. 이 경우 매니저는 별도의 `keydown` 처리에서 팝업 안에 포커스가 있고 Tab 후보가 비어 있는지 확인한 뒤 기본 이동을 막습니다. 일반 경로는 브라우저의 이동과 가드를 사용하고, 빈 목록이라는 경계에서만 키 이벤트를 직접 다룹니다. 두 경로를 함께 봐야 제목과 설명만 있는 다이얼로그에서도 밖으로 빠져나가지 않으려는 의도를 이해할 수 있습니다.

## modal과 trap-focus가 갈라지는 지점

다시 다이얼로그 루트 쪽을 보면 스크롤 잠금은 `open && modal === true`일 때만 켜집니다. 포털의 내부 백드롭도 `mounted && modal === true`일 때만 렌더합니다. `'trap-focus'`는 포커스 매니저에서는 참으로 해석되지만 이 두 조건에서는 참이 아닙니다. 즉, 포커스 순환을 유지하면서 배경 스크롤 잠금과 내부 백드롭의 동작은 분리할 수 있습니다.

이 차이는 문서에 적힌 이름보다 실제 비교 연산자로 읽는 편이 정확합니다. `modal !== false`는 세 값 중 두 값을 묶고, `modal === true`는 하나만 고릅니다. 라이브러리의 옵션 하나가 여러 하위 기능을 결정하더라도 각 기능이 같은 방식으로 해석할 필요는 없습니다. 상위 API가 의미 있는 조합을 제공하고 하위 구현은 자기에게 필요한 불리언으로 좁히는 형태입니다.

바깥 엘리먼트에 접근성 표시를 적용하는 매니저의 경로도 `modal`을 사용합니다. 그래서 `'trap-focus'`를 단순히 키보드 이벤트 하나만 막는 모드라고 설명하면 부족합니다. 포커스 매니저의 모달 동작을 유지하지만, 다이얼로그 루트의 완전한 모달 배경 처리와는 구분된다고 이해하는 편이 맞습니다. 바깥 누르기를 언제 닫기로 해석하는지도 달라지며 그 부분은 다음 장의 이벤트 경로에서 읽습니다.

## 돌아갈 곳은 닫기 버튼이 아닙니다

포커스를 되돌리는 효과는 활성화될 때 이미 돌아갈 후보를 기억합니다. 그때 포커스되어 있던 엘리먼트와 기준 엘리먼트가 각각 후보가 됩니다. 6장에서 닫는 동안 트리거 참조를 지우지 않았던 이유가 여기와 연결됩니다. 닫기 버튼이 이번 이벤트의 대상이어도 복귀할 곳은 보통 그 버튼이 아니라 다이얼로그를 열었던 버튼입니다.

```tsx
// =======================
// 예제 7.10: 복귀 대상을 정책과 연결 상태로 고르기 (packages/react/src/floating-ui-react/components/FloatingFocusManager.tsx 847~882행)
// =======================
    function getReturnElement(closeType: InteractionType) {
      const returnFocusValueOrFn = returnFocusRef.current;
      let resolvedReturnFocusValue =
        typeof returnFocusValueOrFn === 'function'
          ? returnFocusValueOrFn(closeType)
          : returnFocusValueOrFn;

      // `null` should fallback to default behavior in case of an empty ref.
      if (resolvedReturnFocusValue === undefined || resolvedReturnFocusValue === false) {
        return null;
      }

      if (resolvedReturnFocusValue === null) {
        resolvedReturnFocusValue = true;
      }

      const referenceReturnElement = domReference?.isConnected ? domReference : null;
      const previousReturnElement =
        elementFocusedBeforeOpen?.isConnected && getNodeName(elementFocusedBeforeOpen) !== 'body'
          ? elementFocusedBeforeOpen
          : null;

      let defaultReturnElement = preferPreviousFocus
        ? previousReturnElement || referenceReturnElement
        : referenceReturnElement || previousReturnElement;

      if (!defaultReturnElement) {
        defaultReturnElement = getPreviouslyFocusedElement() || null;
      }

      if (typeof resolvedReturnFocusValue === 'boolean') {
        return defaultReturnElement;
      }

      return resolveRef(resolvedReturnFocusValue) || defaultReturnElement || null;
    }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/components/FloatingFocusManager.tsx#L847-L882)

`returnFocus`도 함수이면 닫은 입력 방식을 받아 해석됩니다. 거짓이나 `undefined`면 복귀하지 않고, `null`은 기본 동작으로 돌아갑니다. 기준 엘리먼트가 아직 문서에 연결되어 있는지 먼저 확인하고, 열기 전에 포커스되었던 엘리먼트도 연결되어 있고 `body`가 아닌지 확인합니다. 사라진 버튼을 기억하고 있다는 사실만으로 그 버튼에 포커스를 줄 수는 없습니다.

명령형 열기를 나타내는 입력 종류에서는 이전 포커스를 우선하고, 일반적인 트리거 입력에서는 기준 엘리먼트를 먼저 선택합니다. 버튼을 눌러 연 경우와 코드로 띄운 경우는 자연스러운 복귀 대상이 다르기 때문입니다. 명시적인 복귀 ref가 있으면 그것을 사용하되 비어 있으면 다시 기본 후보로 돌아갑니다. 기본값과 사용자 지정 대상의 관계가 초기 포커스와 비슷한 모양을 가집니다.

대상을 골랐다고 바로 복귀하지는 않습니다. 정리 함수는 현재 포커스가 팝업이나 그 자식 팝업 안에 있는지도 계산하고, 마이크로태스크에서 마지막 검사를 합니다.

```tsx
// =======================
// 예제 7.11: 늦은 복귀가 새 포커스를 빼앗지 않도록 하기 (packages/react/src/floating-ui-react/components/FloatingFocusManager.tsx 902~937행)
// =======================
      const job = { cancelled: false };
      pendingReturnFocusRef.current = job;

      queueMicrotask(() => {
        if (pendingReturnFocusRef.current === job) {
          pendingReturnFocusRef.current = null;
        }
        // `returnElement` if it is tabbable, otherwise its first tabbable child,
        // otherwise `returnElement` itself (which may not be tabbable at all).
        const tabbableReturnElement = getFirstTabbableElement(returnElement);
        // Read in the cleanup on purpose: the latest `explicitReturnFocus` decides.
        const hasExplicitReturnFocus =
          // eslint-disable-next-line react-hooks/exhaustive-deps
          explicitReturnFocusRef.current ?? typeof returnFocusValueOrFn !== 'boolean';

        if (
          !job.cancelled &&
          returnFocusValueOrFn &&
          !preventReturnFocusRef.current &&
          isHTMLElement(tabbableReturnElement) &&
          // If the focus moved somewhere else after mount, avoid returning focus
          // since it likely entered a different element which should be
          // respected: https://github.com/floating-ui/floating-ui/issues/2607
          (!hasExplicitReturnFocus && tabbableReturnElement !== activeEl && activeEl !== doc.body
            ? isFocusInsideFloatingTree
            : true)
        ) {
          const focusOptions: FocusOptions = { preventScroll: true };
          if (closeType === 'keyboard') {
            focusOptions.focusVisible = true;
          }
          tabbableReturnElement.focus(focusOptions);
        }

        // A cancelled return must also clear suppression before the next close.
        preventReturnFocusRef.current = false;
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/floating-ui-react/components/FloatingFocusManager.tsx#L902-L937)

예약에는 `cancelled` 플래그가 있습니다. 그사이 매니저가 다시 활성화되면 이전 복귀 작업을 취소된 것으로 표시할 수 있습니다. 빠르게 닫았다가 다시 연 팝업에서 옛 정리 함수가 포커스를 바깥 버튼으로 돌려 버리는 일을 막습니다. 여기서도 늦게 실행되는 작업은 자신이 아직 현재 동작에 속하는지 확인해야 합니다.

사용자가 이미 다른 바깥 엘리먼트에 포커스를 옮겼다면 기본 복귀는 그 선택을 존중합니다. 다만 사용자가 명시적인 복귀 대상을 제공한 경우에는 그 정책의 우선순위가 다릅니다. 코드의 `hasExplicitReturnFocus`가 바로 이 차이를 표현합니다. 자동으로 돌아갈 장소를 제공하는 것과 애플리케이션이 특정 장소로 돌려달라고 요구하는 것은 다른 계약입니다.

실제 호출은 `preventScroll: true`를 사용하고 키보드로 닫았다면 `focusVisible`도 설정합니다. 포커스 복귀가 페이지를 갑자기 스크롤하거나 키보드 사용자의 위치 표시를 잃게 하지 않으려는 것입니다. 다만 앞선 이벤트 추적에는 바깥 누르기와 플랫폼별 `preventScroll` 지원에 따른 복귀 억제도 있습니다. 따라서 모든 바깥 클릭 뒤에 무조건 트리거로 돌아간다고 단정하지 않겠습니다. 여기서 따라온 것은 닫기 버튼으로 끝나는 경로입니다.

## jsdom에서 확인할 수 있는 두 시점

이제 실제 Dialog를 렌더합니다. 제목과 설명 아래에 이름 입력과 닫기 버튼을 두고, 트리거를 먼저 포커스합니다. 팝업이 열린 뒤에는 입력이 활성 엘리먼트가 되어야 하고 닫은 뒤에는 다시 트리거여야 합니다.

```tsx
// =======================
// 예제 7.12: 열기와 닫기 뒤 실제 활성 엘리먼트
// labs/04-base-ui/07-focus/dialog-focus.test.tsx
// =======================
  it.each([true, 'trap-focus', false] as const)(
    'modal이 %s인 Dialog를 열면 입력에 포커스하고 닫으면 트리거로 돌아온다',
    async (modal) => {
      render(<Example modal={modal} />)
      const trigger = screen.getByRole('button', { name: '열기' })
      trigger.focus()
      expect(document.activeElement).toBe(trigger)

      await act(async () => { fireEvent.click(trigger) })
      await act(async () => { vi.advanceTimersToNextFrame() })

      expect(document.activeElement).toBe(screen.getByRole('textbox', { name: '이름' }))

      await act(async () => { fireEvent.click(screen.getByRole('button', { name: '닫기' })) })

      expect(document.activeElement).toBe(trigger)
    },
  )
```

이 테스트는 내부 포커스 함수를 직접 호출하지 않습니다. 실제 `Dialog.Trigger`를 클릭하고, 그 결과로 설치된 매니저가 동작한 뒤 `document.activeElement`를 확인합니다. 시작 전에 트리거에 포커스가 있음을 확인하고, 닫기 직전에는 입력으로 이동했음을 확인하므로 우연히 같은 초기 상태가 남아 통과하는 테스트가 아닙니다. 포커스가 들어갔다가 돌아오는 두 번의 변화가 모두 필요합니다.

파일은 가짜 타이머를 사용하지만 임의의 몇 밀리초를 기다리지는 않습니다. 초기 이동이 `requestAnimationFrame`으로 예약된다는 소스를 읽었으므로, `act`로 마이크로태스크와 리액트 갱신을 처리한 뒤 다음 프레임을 정확히 진행합니다. 닫기 뒤에는 정리 함수가 예약한 마이크로태스크를 `act`가 처리합니다. 느린 컴퓨터에서는 더 오래 자야 한다는 식의 시간 의존성을 만들지 않는 이유입니다.

세 모드 모두에서 같은 주장이 통과합니다. 하지만 이 실습에는 실제 Tab 키 순환 검증을 넣지 않았습니다. jsdom에서 `userEvent.tab()`을 호출하더라도 그것은 테스트 도구가 흉내 낸 이동이며, 실제 브라우저의 레이아웃과 섀도 DOM, 플랫폼별 접근성 이동 전체를 증명하지 못합니다. 가드의 모양과 분기에서 순환을 읽고, 실습에서는 활성 엘리먼트라는 관찰 가능한 범위만 확인합니다.

다음 경계도 확인해 두겠습니다. 초기 포커스를 거짓으로 설정하면 열린 팝업이 생겨도 기존 트리거에서 포커스를 옮기지 않아야 합니다.

```tsx
// =======================
// 예제 7.13: 초기 이동을 생략하는 정책
// labs/04-base-ui/07-focus/dialog-focus.test.tsx
// =======================
  it('initialFocus가 false이면 열 때 트리거에서 포커스를 옮기지 않는다', async () => {
    render(
      <Dialog.Root modal={false}>
        <Dialog.Trigger>열기</Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Popup initialFocus={false}>
            <Dialog.Title>설정</Dialog.Title>
            <Dialog.Description>자동 포커스를 생략합니다.</Dialog.Description>
            <input aria-label="이름" />
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>,
    )
    const trigger = screen.getByRole('button', { name: '열기' })
    trigger.focus()

    await act(async () => { fireEvent.click(trigger) })
    await act(async () => { vi.advanceTimersToNextFrame() })

    expect(screen.getByRole('dialog')).not.toBeNull()
    expect(document.activeElement).toBe(trigger)
  })
```

이 테스트는 비모달로 구성하여 초기 이동 정책을 따로 관찰합니다. 팝업이 실제로 열렸다는 단언이 있으므로, 열기 자체가 실패해서 포커스가 그대로였던 경우를 배제합니다. 그다음 예약될 수 있는 프레임을 진행해도 트리거가 활성 엘리먼트인지 확인합니다. 자동 포커스의 기본값이 편리하더라도, 사용자가 명시적으로 이동을 생략했을 때 라이브러리가 그 선택을 지켜야 합니다.

가짜 프레임과 실제 DOM의 포커스를 함께 사용했다고 브라우저 검증을 대체한 것은 아닙니다. 터치 입력이 가상 키보드를 열지 않는지, 화면 읽기 프로그램이 가드를 지나지 않는지, 스크롤이 튀지 않는지, 실제 Tab과 Shift+Tab이 양쪽 경계에서 자연스럽게 순환하는지는 이 실습에서 확인하지 않았습니다. 그 항목들은 실제 브라우저와 해당 보조 기술에서 관찰해야 합니다. 소스에서 의도를 설명한 부분과 실행으로 확정한 부분을 나누어 두면 테스트 결과의 의미도 더 분명해집니다.

## 정리하면

- 초기 포커스는 정책을 해석하고 후보를 찾은 뒤, 실행 직전에도 열린 상태와 이미 이동한 포커스를 확인합니다.
- 포커스 가능 여부와 Tab 후보 여부는 다르며, 후보 탐색은 비활성 상태와 조상, 합성 트리까지 고려합니다.
- 앞뒤 포커스 가드는 모달에서는 내부 순환을, 비모달 포털에서는 바깥 이동의 연결을 돕습니다.
- `modal=true`와 `'trap-focus'`는 포커스 매니저에서 같은 모달 경로를 쓰지만 스크롤 잠금과 내부 백드롭은 다릅니다.
- 복귀는 연결된 후보와 현재 포커스, 새로 열린 팝업의 존재를 확인한 뒤 실행됩니다.

제가 이 파일에서 가장 중요하게 보는 점은 포커스의 정확성이 대상뿐 아니라 시점에 달려 있다는 사실입니다. 첫 입력을 잘 찾았더라도 이미 닫힌 뒤라면 틀린 이동이고, 트리거를 잘 기억했더라도 사용자가 다른 곳으로 옮겼다면 기본 복귀를 멈추는 편이 맞을 수 있습니다. 라이브러리는 이동을 예약하는 만큼 그 이동을 포기할 조건도 함께 적어 두었습니다. 다음 장에서는 포커스를 돌려주는 계기가 되는 Escape와 바깥 누르기를 어떻게 닫기 요청으로 바꾸는지 읽습니다.

