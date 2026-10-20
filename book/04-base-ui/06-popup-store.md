# 6장. 버튼은 밖에 있고, 상태는 안에 있습니다

다이얼로그를 여는 버튼이 꼭 다이얼로그 루트 아래에 있어야 할까요? 이 질문은 우선 컴포넌트 배치 문제로 보이기 쉽습니다. 버튼을 루트 안으로 옮기거나 열림 상태를 공통 부모로 올리면 해결할 수 있을 것 같습니다. 그런데 Base UI의 `Dialog.createHandle()`을 따라가 보면 배치뿐 아니라 수명도 함께 물어야 합니다. 버튼이 먼저 나타나고 루트가 나중에 생길 수도 있으며, 루트가 사라진 뒤에도 버튼은 남을 수 있습니다. 두 컴포넌트의 위치뿐 아니라 수명도 서로 달랐던 것입니다.

5장에서는 스토어가 구독자를 깨우는 방법과 제어 값을 읽는 방법을 살펴봤습니다. 이제는 그 저장소에 무엇을 넣는지 읽어 보겠습니다. 하나의 다이얼로그를 여러 버튼이 열 수 있다면 열림 여부만 저장해서는 부족합니다. 누가 열었는지, 그 버튼이 어떤 데이터를 전달했는지, 닫는 도중에도 어느 버튼을 기억해야 하는지까지 정해야 합니다. 이 장에서는 루트 밖 버튼 하나가 루트에 연결되어 팝업을 여는 경로를 따라가며 그 결정들을 확인합니다.

> 이 장은 Base UI 1.9.0을 기준으로 합니다. 원본의 공통 팝업 코드는 `packages/react/src/utils/popups`에 있으며, 실습은 실제 `@base-ui/react/dialog`을 렌더링합니다.

## 닫힘이라는 값에도 여러 칸이 필요합니다

공통 상태를 만드는 함수부터 보겠습니다. 다이얼로그 전용 옵션보다 먼저 만들어지는 부분입니다.

```ts
// =======================
// 예제 6.1: 팝업의 초기 상태 (packages/react/src/utils/popups/store.ts 90~125행)
// =======================
export function createInitialPopupStoreState<Payload>(
  triggerElements: PopupTriggerMap,
  floatingId?: string | undefined,
  nested = false,
): PopupStoreState<Payload> {
  return {
    open: false,
    openProp: undefined,
    mounted: false,
    transitionStatus: undefined,
    floatingRootContext: new FloatingRootStore({
      open: false,
      transitionStatus: undefined,
      floatingElement: null,
      referenceElement: null,
      triggerElements,
      floatingId,
      syncOnly: true,
      nested,
      onOpenChange: undefined,
    }),
    floatingId,
    triggerCount: 0,
    preventUnmountingOnClose: false,
    payload: undefined,
    activeTriggerId: null,
    activeTriggerElement: null,
    openedWithoutTrigger: false,
    triggerIdProp: undefined,
    popupElement: null,
    positionerElement: null,
    activeTriggerProps: EMPTY_OBJECT as HTMLProps,
    inactiveTriggerProps: EMPTY_OBJECT as HTMLProps,
    popupProps: EMPTY_OBJECT as HTMLProps,
  };
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/utils/popups/store.ts#L90-L125)

처음에는 `open`과 `mounted`가 모두 `false`입니다. 앞의 값은 사용자가 지금 팝업을 열어 두었는지를 나타내고, 뒤의 값은 팝업을 DOM에 남겨 둘지를 나타냅니다. 닫기 애니메이션이 있다면 사용자는 이미 닫기를 요청했지만 엘리먼트는 조금 더 있어야 합니다. 그래서 두 값은 처음에는 같아도 이후에는 달라질 수 있습니다. 9장에서 자세히 보겠지만, 그 가능성을 처음부터 상태의 모양에 반영한 것입니다.

`activeTriggerId`와 `activeTriggerElement`도 비슷해 보이지만 쓰임이 다릅니다. 식별자는 여러 버튼 중 어느 버튼이 활성 상태인지 비교하는 데 쓰이고, 엘리먼트 참조는 실제로 포커스를 돌려주거나 기준 엘리먼트를 전달하는 데 쓰입니다. 문자열만 저장하면 나중에 DOM에서 다시 찾아야 하고, 엘리먼트만 저장하면 사용자가 제어하는 `triggerId`와 연결하기 어렵습니다. 이름과 실물을 함께 저장하되 수명이 끝날 때 함께 정리하는 쪽을 고른 셈입니다.

`popupElement`와 `positionerElement`가 따로 있는 것도 공통 상태라는 사실과 연결됩니다. 모든 팝업이 화면 한가운데 뜨는 다이얼로그는 아닙니다. 위치를 계산하는 엘리먼트와 내용을 담은 엘리먼트가 구분되는 컴포넌트도 같은 바탕을 씁니다. 그렇다고 다이얼로그에 없는 구조를 억지로 만들지는 않습니다. 잠시 뒤 루트가 스토어를 만들 때 넘기는 인자 하나가 다이얼로그에서는 팝업 자체를 Floating UI의 엘리먼트로 다루게 합니다.

또 하나 눈에 띄는 값은 `openedWithoutTrigger`입니다. 트리거가 없다는 사실은 이미 `activeTriggerId === null`로 표현할 수 있는데 왜 불리언을 하나 더 둘까요? 아직 트리거를 정하지 않은 열기와, 일부러 트리거 없이 연 동작을 구별하기 위해서입니다. 기본값으로 열린 다이얼로그는 하나뿐인 버튼과 자연스럽게 연결할 수 있지만, 핸들의 `openWithPayload()`로 연 다이얼로그에 그 버튼의 데이터를 끌어오면 호출자가 전달한 데이터와 충돌합니다. 없는 값에도 이유가 필요하다는 사실이 이 필드에 드러납니다.

## 열린 버튼과 아직 남아 있는 버튼

5장에서 읽은 열림 셀렉터를 다시 펼쳐 설명하지는 않겠습니다. 이제 볼 것은 그 결과를 바탕으로 트리거마다 서로 다른 답을 내는 셀렉터들입니다.

```ts
// =======================
// 예제 6.2: 트리거의 소유권을 판정하기 (packages/react/src/utils/popups/store.ts 152~175행)
// =======================
const popupIdSelector = (state: S) => {
  const popupId = state.popupElement?.id ?? state.floatingId;
  return popupId || undefined;
};

function triggerOwnsOpenPopup(state: S, triggerId: string | undefined) {
  return (
    triggerId !== undefined && openSelector(state) && activeTriggerIdSelector(state) === triggerId
  );
}

function triggerOwnsOpenPopupOrIsOnlyTrigger(state: S, triggerId: string | undefined) {
  if (triggerOwnsOpenPopup(state, triggerId)) {
    return true;
  }

  return (
    triggerId !== undefined &&
    openSelector(state) &&
    activeTriggerIdSelector(state) == null &&
    !state.openedWithoutTrigger &&
    state.triggerCount === 1
  );
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/utils/popups/store.ts#L152-L175)

`triggerOwnsOpenPopup`은 트리거 식별자가 있고, 팝업이 열려 있고, 활성 식별자가 일치할 때만 참입니다. 같은 루트를 공유하는 버튼이 열 개 있어도 열렸다고 표시되는 버튼은 실제로 연결된 버튼입니다. 모든 버튼에 공통 `open`을 그대로 내려주면 아무 버튼이나 한 번 누른 순간 나머지 아홉 개도 자기 팝업이 열린 것처럼 보이게 됩니다. 팝업 전체의 상태와 버튼 하나의 상태는 같은 질문이 아니었던 것입니다.

다음 함수는 이름 그대로 조금 더 넓은 질문을 합니다. 이미 소유권이 있으면 참을 반환하고, 그렇지 않더라도 활성 식별자가 없고 등록된 버튼이 하나뿐이면 그 버튼을 후보로 인정합니다. 단, 앞에서 본 `openedWithoutTrigger`가 거짓이어야 합니다. 이 예외는 아무 버튼이나 임의로 고르는 규칙이 아닙니다. 선택지가 하나이고 명시적으로 연결을 거부한 열기도 아닐 때만 기본 연결을 제공하는 규칙입니다. 버튼이 두 개가 되는 순간에는 더 이상 이 조건으로 소유권을 추론할 수 없습니다.

`popupIdSelector`은 실제 팝업 엘리먼트의 `id`를 먼저 쓰고, 없으면 준비해 둔 `floatingId`를 씁니다. 마지막에 빈 문자열을 `undefined`로 바꾸는 줄까지 있습니다. 이 값은 단순한 내부 비교뿐 아니라 트리거의 `aria-controls`로 전달되므로, 의미 없는 빈 문자열을 연결 대상처럼 내보내지 않으려는 것입니다. 같은 셀렉터라도 하나는 소유권을 판단하고 다른 하나는 DOM 속성으로 내보낼 값을 정리합니다.

```ts
// =======================
// 예제 6.3: 현재 열림과 마운트 수명을 나누어 읽기 (packages/react/src/utils/popups/store.ts 179~218행)
// =======================
  mounted: (state: S) => state.mounted,
  // `open` is written synchronously on an open change; `mounted`/`transitionStatus` sync in a
  // layout effect. Match useTransitionStatus so a retained popup does not miss its starting phase.
  transitionStatus: (state: S) =>
    openSelector(state) && !state.mounted ? 'starting' : state.transitionStatus,
  floatingRootContext: (state: S) => state.floatingRootContext,
  triggerCount: (state: S) => state.triggerCount,
  preventUnmountingOnClose: (state: S) => state.preventUnmountingOnClose,
  payload: (state: S) => state.payload,

  activeTriggerId: activeTriggerIdSelector,
  activeTriggerElement: (state: S) => (state.mounted ? state.activeTriggerElement : null),
  popupId: popupIdSelector,
  /**
   * Whether the trigger with the given ID was used to open the popup.
   */
  isTriggerActive: (state: S, triggerId: string | undefined) =>
    triggerId !== undefined && activeTriggerIdSelector(state) === triggerId,
  /**
   * Whether the popup is open and was activated by a trigger with the given ID.
   */
  isOpenedByTrigger: (state: S, triggerId: string | undefined) =>
    triggerOwnsOpenPopup(state, triggerId),
  /**
   * Whether the popup is mounted and was activated by a trigger with the given ID.
   */
  isMountedByTrigger: (state: S, triggerId: string | undefined) =>
    triggerId !== undefined && activeTriggerIdSelector(state) === triggerId && state.mounted,
  triggerProps: (state: S, isActive: boolean) =>
    isActive ? state.activeTriggerProps : state.inactiveTriggerProps,
  /**
   * Popup id for the trigger that currently owns the open popup.
   */
  triggerPopupId: (state: S, triggerId: string | undefined) =>
    triggerOwnsOpenPopupOrIsOnlyTrigger(state, triggerId) ? popupIdSelector(state) : undefined,
  popupProps: (state: S) => state.popupProps,

  popupElement: (state: S) => state.popupElement,
  positionerElement: (state: S) => state.positionerElement,
};
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/utils/popups/store.ts#L179-L218)

`isTriggerActive`는 식별자만 확인합니다. 반면 `isOpenedByTrigger`는 열림까지, `isMountedByTrigger`는 DOM에 남아 있는지까지 확인합니다. 닫는 중인 팝업을 떠올리면 이 셋을 나눈 이유가 분명해집니다. 사용자가 닫기를 눌렀으므로 버튼의 열린 표시는 꺼져야 하지만, 애니메이션과 포커스 복귀에 필요한 버튼 연결은 아직 유지해야 합니다. 한 불리언으로 모든 소비자를 만족시키려 하면 어느 한쪽은 너무 일찍 또는 너무 늦게 바뀝니다.

`activeTriggerElement` 셀렉터 역시 `mounted`가 거짓이면 `null`을 반환합니다. 저장소 안에 참조가 있다는 사실과 지금 그 참조를 공개해도 된다는 판단을 나눈 것입니다. 셀렉터를 그저 필드를 짧게 꺼내는 문법이라고 보면 이 줄을 지나치기 쉽습니다. 여기서는 소비자가 사용할 수 있는 시점을 제한하는 경계이기도 합니다. 닫기 완료 뒤의 코드가 지난번 버튼을 여전히 현재 기준점이라고 착각하지 않도록 합니다.

`transitionStatus`는 조금 더 적극적입니다. 열림 값은 동기적으로 바뀌었는데 마운트 값은 레이아웃 이펙트 동기화 전이라 아직 거짓이면 `starting`을 돌려줍니다. 특히 DOM을 유지하는 팝업이 다시 열릴 때 이 짧은 틈이 중요합니다. 실제 필드가 나중에 맞춰질 때까지 기다렸다가 시작 상태를 알리면 첫 스타일을 적용할 기회를 놓칠 수 있습니다. 셀렉터가 새 상태를 저장하지 않고도 일관된 관찰 결과를 만드는 사례입니다.

`triggerProps`는 활성 여부로 속성 묶음을 고르고, `popupProps`와 나머지 단순 셀렉터는 보관한 값을 그대로 꺼냅니다.

## 닫을 때는 버튼을 잊지 않습니다

사용자 입력이 승인되면 5장의 `DialogStore.setOpen`은 공통 함수가 만든 부분 상태를 스토어에 반영합니다. 이 함수에는 리액트 코드가 없고, 이전 상태와 이번 요청을 받아 다음 값을 계산하는 일만 들어 있습니다.

```ts
// =======================
// 예제 6.4: 열기 요청이 갱신하는 값 (packages/react/src/utils/popups/popupStoreUtils.ts 189~226행)
// =======================
export function createPopupOpenState(
  state: PopupOpenState,
  open: boolean,
  trigger: Element | undefined,
  preventUnmountOnClose = false,
): PopupOpenState {
  let preventUnmountingOnClose = state.preventUnmountingOnClose;
  if (open) {
    // Opening starts a new close cycle, so clear any previous request to keep the popup mounted.
    preventUnmountingOnClose = false;
  } else if (preventUnmountOnClose) {
    preventUnmountingOnClose = true;
  }

  const triggerId = trigger?.id ?? null;
  let activeTriggerId = state.activeTriggerId;
  let activeTriggerElement = state.activeTriggerElement;

  // If a popup is closing, the `trigger` may be undefined.
  // We want to keep the previous value so that exit animations are played and focus is returned correctly.
  if (triggerId || open) {
    activeTriggerId = triggerId;
    activeTriggerElement = trigger ?? null;
  }

  return {
    open,
    preventUnmountingOnClose,
    activeTriggerId,
    activeTriggerElement,
    // An open request without a trigger (a handle's `open(null)` or `openWithPayload()`) must not
    // be reassociated with a lone registered trigger later on. Controlled and default opens never
    // pass through here, so they keep claiming a lone trigger. A close request keeps the flag: a
    // controlled root may decline it and stay open, so the Root clears the flag only once the
    // popup is effectively closed.
    openedWithoutTrigger: open ? trigger == null : state.openedWithoutTrigger,
  };
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/utils/popups/popupStoreUtils.ts#L189-L226)

함수 앞쪽은 이번 열기가 새 닫기 주기의 시작임을 표시합니다. 이전 닫기에서 사용자가 자동 언마운트를 막았더라도 다시 열면 그 요청을 지웁니다. 이전 동작의 옵션을 다음 동작까지 끌고 가면 한 번의 애니메이션 연동 때문에 이후의 모든 닫기가 멈출 수 있기 때문입니다. 반대로 닫는 요청에 유지 옵션이 명시되면 그때는 참으로 바꿉니다. 특정 렌더의 설정과 특정 열기·닫기 주기의 요청을 구분하고 있습니다.

그다음 조건문은 `if (triggerId || open)`입니다. 열 때는 트리거가 없어도 현재 트리거를 새 값으로 바꿉니다. 트리거 없는 열기를 이전 버튼과 연결해서는 안 되기 때문입니다. 닫을 때는 식별자를 가진 트리거가 전달되지 않았다면 예전 값을 보존합니다. Escape로 닫거나 명령형으로 닫을 때 새 버튼이 없는 것은 자연스러운 일이므로, 그 사실을 곧 이전 버튼을 지우라는 명령으로 해석하지 않습니다.

저는 이 조건문에서 상태 전이 함수가 기존 값을 언제까지 보존해야 하는지에 주목합니다. 새 입력에 값이 없다는 사실만으로 기존 값을 초기화하면, 종료 작업에 필요한 정보를 너무 일찍 잃을 수 있습니다. 팝업은 닫기 요청을 받은 뒤에도 포커스를 돌려주고 종료 스타일을 적용해야 합니다. 어떤 값은 작업이 시작될 때 교체하고, 어떤 값은 작업이 완전히 끝날 때 지워야 합니다. 같은 함수에 있다고 해서 모든 필드의 갱신 시점까지 같아야 하는 것은 아닙니다.

마지막의 `openedWithoutTrigger`도 닫기 요청만으로 지우지 않습니다. 제어된 루트에서는 부모가 그 요청을 받아들이지 않아 여전히 열린 상태일 수 있습니다. 요청을 만들었다는 이유만으로 플래그를 없애면, 화면은 계속 열려 있는데 하나뿐인 버튼이 갑자기 소유권을 갖는 문제가 생길 수 있습니다. 그래서 실제로 닫혔음을 아는 루트 쪽에서 정리합니다. 여기서도 요청과 확정된 상태를 분리한 5장의 결정이 다음 필드의 수명까지 이어집니다.

## Map 하나가 버튼들을 기억합니다

여러 버튼의 실제 엘리먼트는 상태 객체가 아니라 `context.triggerElements`에 있는 **등록부(registry)**가 기억합니다. 그 구현은 `PopupTriggerMap`이라는 작은 클래스입니다.

```ts
// =======================
// 예제 6.5: 등록 비용과 식별자의 관계 (packages/react/src/utils/popups/popupTriggerMap.ts 22~60행)
// =======================
/**
 * Data structure to keep track of popup trigger elements by their IDs.
 *
 * Element lookups iterate the id map rather than maintaining a parallel Set. Registration is O(1),
 * while `hasElement` and `hasMatchingElement` are linear in the number of triggers.
 */
export class PopupTriggerMap {
  private idMap: Map<string, Element> = new Map();

  /**
   * Adds a trigger element with the given ID.
   *
   * Note: The provided element is assumed to not be registered under multiple IDs.
   */
  public add(id: string, element: Element) {
    if (process.env.NODE_ENV !== 'production') {
      const elementIds = getDevElementIds(this);

      const existingId = elementIds.get(element);
      if (existingId !== undefined && existingId !== id) {
        // TODO: fix mui/no-guarded-throw
        // eslint-disable-next-line mui/no-guarded-throw
        throw new Error(
          'Base UI: A trigger element cannot be registered under multiple IDs in PopupTriggerMap.',
        );
      }

      // Reusing an id for a different element evicts the previous one, so it must lose its claim
      // on the id or a later registration under a different id would be reported as a duplicate.
      const previousElement = this.idMap.get(id);
      if (previousElement !== undefined && previousElement !== element) {
        elementIds.delete(previousElement);
      }

      elementIds.set(element, id);
    }

    this.idMap.set(id, element);
  }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/utils/popups/popupTriggerMap.ts#L22-L60)

기본 자료구조는 식별자를 키로 하는 `Map` 하나입니다. 식별자로 찾는 일과 등록하는 일은 직접 할 수 있지만, 특정 엘리먼트가 등록되어 있는지 확인할 때는 값들을 순회합니다. 주석은 엘리먼트 전용 `Set`을 함께 두지 않는다고 명시합니다. 두 구조를 함께 관리하면 검색은 빨라질 수 있어도 추가와 삭제가 항상 양쪽에 정확하게 반영되어야 합니다. 이 코드는 빈번한 등록을 단순하게 유지하고 일부 검색의 선형 비용을 받아들입니다.

개발 모드에서는 엘리먼트에서 식별자로 돌아가는 별도 색인을 씁니다. 같은 엘리먼트가 서로 다른 식별자로 중복 등록되는 실수를 찾아내기 위해서입니다. 이 검사까지 매번 전체 맵을 순회하면 버튼이 많이 마운트될 때 등록 비용이 누적됩니다. 그래서 개발용 색인은 `WeakMap`으로 따로 보관하고, 배포용 경로에서는 검사 자체를 제외합니다. 사용자 동작에 필요한 구조와 개발자의 실수를 발견하기 위한 구조를 같은 비용으로 유지하지 않는 것입니다.

이 등록부가 `context`에 있다는 이유로 화면과 관계없다고 생각해서는 안 됩니다. 맵 자체를 구독하지 않는 대신 필요한 시점에 `triggerCount`를 상태로 맞춥니다. 등록 훅은 어떤 스토어에 어떤 식별자로 어떤 엘리먼트를 등록했는지 세 값을 함께 기억합니다. 핸들이 가리키는 스토어가 바뀌면 그 기록을 이용해 옛 등록을 지우고 새 등록을 만듭니다. 현재 스토어만 보고 해제하면 원래 등록된 다른 스토어에 항목이 남을 수 있기 때문입니다.

## 핸들은 스토어를 소유하지 않습니다

이제 루트로 올라가 보겠습니다. `Dialog.Root`를 렌더하는 훅은 스토어를 이렇게 만듭니다.

```tsx
// =======================
// 예제 6.6: 루트가 자기 스토어를 만들기 (packages/react/src/dialog/root/useRenderDialogRoot.tsx 45~63행)
// =======================
  // The store is owned by this Root instance and created exactly once. It is not tied to the handle:
  // the handle attaches to it, so swapping the handle re-attaches rather than recreating state.
  // Default values are only initial values; controlled values and root state are synced after creation.
  // Dialogs pass the popup element to Floating UI as the floating element (`treatPopupAsFloatingElement`).
  const store = usePopupRootStore(
    (floatingId, floatingNested) =>
      new DialogStore<Payload>(
        {
          open: defaultOpen,
          openProp,
          activeTriggerId: defaultTriggerIdProp,
          triggerIdProp,
          ...rootState,
        },
        floatingId,
        floatingNested,
      ),
    true,
  );
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/dialog/root/useRenderDialogRoot.tsx#L45-L63)

이 코드를 읽을 때 가장 먼저 볼 것은 인자 목록보다 주석입니다. 스토어는 핸들이 아니라 루트 인스턴스의 소유이고 한 번만 만들어집니다. 핸들을 교체하는 것은 다른 리모컨을 연결하는 일이지 다이얼로그의 상태를 새로 만드는 일이 아닙니다. 핸들이 상태를 소유했다면 핸들을 바꾸는 순간 열림 상태와 등록부를 어떻게 옮길지 또 다른 규칙이 필요했을 것입니다. 여기서는 루트의 수명을 상태의 기준으로 삼았습니다.

`defaultOpen`과 기본 트리거 식별자는 생성자에 들어가지만, 제어 값과 루트 옵션은 이후 별도 경로에서 동기화됩니다. 기본값을 현재 값처럼 매 렌더마다 덮어쓰지 않는다는 점은 중요합니다. 기본값은 처음 출발점을 고르는 계약이고, 이미 사용자가 바꾼 상태를 다시 복원하라는 계약은 아닙니다. 제어 값의 우선순위와 동기화 자체는 5장의 설명을 그대로 이어서 읽으면 됩니다.

```ts
// =======================
// 예제 6.7: 한 번 생성하고 Floating UI와 연결하기 (packages/react/src/utils/popups/popupStoreUtils.ts 68~91행)
// =======================
export function usePopupRootStore<
  State extends PopupStoreState<unknown>,
  SetOpenEventDetails extends BaseUIChangeEventDetails<string>,
  Store extends PopupStoreWithOpen<State, SetOpenEventDetails>,
>(
  createStore: (floatingId: string | undefined, nested: boolean) => Store,
  treatPopupAsFloatingElement = false,
): Store {
  const floatingId = useId();
  const nested = useFloatingParentNodeId() != null;

  const store = useRefWithInit(() => createStore(floatingId, nested)).current;

  useSyncedFloatingRootContext({
    popupStore: store,
    treatPopupAsFloatingElement,
    floatingRootContext: store.state.floatingRootContext,
    floatingId,
    nested,
    onOpenChange: store.setOpen,
  });

  return store;
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/utils/popups/popupStoreUtils.ts#L68-L91)

`useRefWithInit`이 생성 함수를 한 번 실행하고 그 결과를 유지합니다. 여기에는 이미 만들어진 스토어를 반환하는 전역 캐시가 없습니다. 루트 하나에 스토어 하나라는 관계가 훅의 ref에 의해 만들어집니다. 뒤이어 `useSyncedFloatingRootContext`에 팝업 스토어와 `setOpen`을 넘기므로, Floating UI에서 감지한 열기·닫기 동작도 루트의 결정 경로로 돌아옵니다. 이벤트를 감지하는 쪽과 최종 상태를 소유하는 쪽을 이어 주는 지점입니다.

다이얼로그가 두 번째 인자로 넘긴 `true`는 `treatPopupAsFloatingElement`입니다. 위치 조절용 컨테이너가 따로 있어야 한다는 가정 대신, 다이얼로그에서는 팝업 엘리먼트 자체를 사용합니다. 앞에서 초기 상태에 팝업과 포지셔너 칸이 모두 있었던 이유를 이제 확인할 수 있습니다. 공통 저장소는 여러 구조를 표현할 수 있게 두고, 실제 연결 방식은 컴포넌트의 루트가 선택합니다.

핸들 연결은 렌더 본문에서 곧바로 이루어지지 않습니다. `PopupHandleAttachment`라는 작은 컴포넌트를 루트의 자식들보다 앞에 둡니다.

```ts
// =======================
// 예제 6.8: 커밋된 루트에만 핸들을 붙이기 (packages/react/src/utils/popups/popupStoreUtils.ts 103~115행)
// =======================
export function PopupHandleAttachment<Store>({
  handle,
  store,
}: {
  handle: PopupRootStoreHandle<Store>;
  store: Store;
}) {
  useIsoLayoutEffect(() => {
    return handle.attachStore(store);
  }, [handle, store]);

  return null;
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/utils/popups/popupStoreUtils.ts#L103-L115)

렌더 중 핸들에 스토어를 기록하면 아직 화면에 커밋되지 않은 루트가 바깥 버튼에 노출될 수 있습니다. 렌더가 중단되거나 버려지면 그 연결은 실제 화면과 맞지 않습니다. 레이아웃 이펙트에 두는 이유는 단순히 실행을 늦추기 위해서가 아니라, 커밋된 수명에 연결과 해제를 묶기 위해서입니다. 반환된 정리 함수는 같은 연결을 끊습니다. 원본 주석은 이 컴포넌트를 자식보다 먼저 렌더하여 자식의 레이아웃 이펙트에서도 핸들을 사용할 수 있게 한다고 설명합니다.

## 루트가 없는 동안에도 읽기는 가능합니다

그렇다면 루트보다 먼저 렌더된 버튼은 어떤 스토어를 읽을까요? 핸들의 getter 두 개를 보면 답이 나옵니다.

```ts
// =======================
// 예제 6.9: 현재 스토어와 서버 스토어 (packages/react/src/utils/popups/popupHandle.ts 112~141행)
// =======================
  /**
   * Store that detached triggers read from: the attached root's store, or an inert fallback store
   * used while no root is attached.
   * @internal
   */
  get store(): HandleStore {
    return this.attachedStoreValue ?? this.fallbackStore;
  }

  /**
   * Stable fallback store used for server rendering and hydration. Root stores cannot be recorded on
   * the handle during render because a handle can be shared by concurrent server-rendered requests.
   * @internal
   */
  get serverStore(): HandleStore {
    return this.fallbackStore;
  }

  /**
   * Subscribes to changes of the attached store pointer so detached triggers re-render and re-bind
   * when a root attaches or detaches. Returns a function that removes the listener.
   * @internal
   */
  subscribeStore(listener: () => void) {
    this.storeListeners.add(listener);

    return () => {
      this.storeListeners.delete(listener);
    };
  }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/utils/popups/popupHandle.ts#L112-L141)

브라우저에서는 붙어 있는 루트의 스토어가 있으면 그 값을 반환하고, 없으면 대체 스토어를 반환합니다. 서버 스냅샷은 항상 안정적인 대체 스토어입니다. 서버 렌더 중 공유 핸들에 요청별 루트를 기록하면 요청 사이의 경계가 흐려질 수 있기 때문입니다. 핸들의 참조가 같다고 그 안에 들어 있는 루트 참조까지 항상 같다고 가정하지 않는 구조입니다.

그 대체 스토어는 아무 메서드도 없는 빈 객체가 아닙니다. 정상 스토어와 같은 읽기·구독 인터페이스를 제공하지만 상태 변경은 받아들이지 않는 `NullStore`입니다.

```ts
// =======================
// 예제 6.10: 읽을 수 있지만 바뀌지 않는 스토어 (packages/react/src/utils/NullStore.ts 11~26행)
// =======================
export class NullStore<
  State extends object,
  Context = Record<string, never>,
  Selectors extends Record<string, SelectorFunction<State>> = Record<string, never>,
> extends ReactStore<State, Context, Selectors> {
  // `update`/`set`/`notifyAll` funnel through `setState` in the base `Store`, so overriding
  // `setState` alone would neutralize them today. They are overridden explicitly so the store stays
  // inert even if a future base-class change stops routing a mutator through `setState`.
  setState(_newState: State) {}

  update<const Key extends keyof State>(_changes: Pick<State, Key>) {}

  set<Key extends keyof State>(_key: Key, _value: State[Key]) {}

  notifyAll() {}
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/utils/NullStore.ts#L11-L26)

5장에서 본 `set`과 `update`는 결국 `setState`로 모이므로 지금 구현만 보면 하나만 막아도 됩니다. 그런데 여기서는 네 메서드를 모두 비워 둡니다. 주석은 미래에 기반 클래스의 갱신 경로가 바뀌어도 이 스토어가 계속 비활성 상태를 유지하게 하려는 의도라고 설명합니다. 중복 구현처럼 보이는 부분이 오히려 하위 클래스의 계약을 분명하게 지킵니다.

상태가 바뀌지 않는다고 모든 내부 객체까지 불변인 것은 아닙니다. `context`의 트리거 등록부에는 버튼을 등록할 수 있습니다. 버튼은 닫힌 스냅샷을 안정적으로 읽으면서 자기 엘리먼트를 미리 알려 둡니다. 이후 루트가 붙으면 새 스토어로 등록을 옮깁니다. 이벤트가 발생할 때마다 루트 유무를 모든 컴포넌트에서 특별 취급하는 대신, 읽기 계약이 같은 대체 객체를 제공하는 방식입니다.

여기서 대체 객체에 한 쓰기를 나중에 실제 스토어로 재생한다고 생각하면 안 됩니다. 이 스토어의 상태 변경은 의도적으로 아무 일도 하지 않습니다. 루트 없는 동안 눌렀던 버튼이 루트가 생기자마자 갑자기 팝업을 열어 버리는 동작을 예약하지 않습니다. 보존되는 것은 등록 가능한 엘리먼트와 연결 정보이지, 아직 존재하지 않는 다이얼로그에 대한 모든 과거 입력이 아닙니다.

## 상태의 변경과 스토어의 교체는 다른 구독입니다

대체 스토어에서 실제 스토어로 바뀌었다는 사실은 누가 버튼에 알려 줄까요? `NullStore`는 상태를 바꾸지 않으므로 그 스토어만 구독해서는 교체를 알 수 없습니다.

```ts
// =======================
// 예제 6.11: 핸들이 가리키는 스토어를 구독하기 (packages/react/src/utils/popups/usePopupHandleStore.ts 17~36행)
// =======================
export function usePopupHandleStore<HandleStore>(
  handle: PopupHandleStoreProvider<HandleStore> | undefined,
): HandleStore | undefined {
  const subscribe = React.useCallback(
    (listener: () => void) => {
      if (handle === undefined) {
        return NOOP;
      }

      return handle.subscribeStore(listener);
    },
    [handle],
  );

  const getSnapshot = React.useCallback(() => {
    return handle === undefined ? undefined : handle.store;
  }, [handle]);

  return useSyncExternalStore(subscribe, getSnapshot, () => handle?.serverStore);
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/utils/popups/usePopupHandleStore.ts#L17-L36)

여기서 `useSyncExternalStore`가 읽는 스냅샷은 상태 객체가 아니라 스토어 객체 자체입니다. 핸들이 루트에 붙거나 떨어질 때 `subscribeStore`의 리스너가 호출되고, 트리거는 새 스토어를 읽어 다시 렌더합니다. 그다음에는 그 스토어의 셀렉터를 통해 열림 여부 같은 값을 구독합니다. 즉, 어느 스토어를 사용할지에 대한 구독과 그 스토어의 값에 대한 구독이 두 층으로 나뉩니다.

핸들이 없으면 이 훅은 `undefined`를 반환합니다. `Dialog.Trigger`는 그 경우 루트 컨텍스트를 사용합니다. 핸들이 있으면 핸들 쪽 스토어를 우선하므로 트리거가 우연히 다른 루트 아래에 있어도 명시적인 연결을 따릅니다. 두 경로 모두 없을 때만 사용 오류입니다. 이 선택 순서를 알아 두면 외부 트리거 API를 별도의 팝업 구현으로 오해하지 않게 됩니다. 입력 경로가 하나 늘었을 뿐 실제 루트의 저장소는 같습니다.

핸들 내부는 붙어 있는 스토어를 배열로도 관리합니다. 한 핸들은 지속적으로 하나의 루트에 연결하는 것이 의도된 사용이지만, 전환 도중 두 루트가 잠깐 겹칠 수 있습니다. 이때 나중에 붙은 루트가 우선하고 그 루트가 먼저 떨어지면 아직 살아 있는 앞 루트로 돌아갑니다. 단순히 정리할 때 현재 참조를 `null`로 만들면 살아 있는 루트까지 제어 불가능해집니다. 배열은 다중 루트를 새 기능으로 권장하려는 장치가 아니라 겹친 수명을 정확하게 정리하는 장치입니다.

## 바깥 버튼을 실제 다이얼로그에 연결해 봅니다

이제 내부 클래스를 직접 만들지 않고 공개 API만으로 확인해 보겠습니다. 같은 핸들을 바깥 트리거와 루트의 `handle` prop에 전달합니다. 실습의 `Content`는 `Dialog.Portal` 안에 제목, 설명, 닫기 버튼을 가진 실제 `Dialog.Popup`을 렌더합니다.

```tsx
// =======================
// 예제 6.12: 루트의 수명보다 오래 사는 트리거
// labs/04-base-ui/06-popup-store/dialog-root.test.tsx
// =======================
  it('루트 밖 트리거는 루트가 붙기 전에는 닫혀 있고 붙은 뒤 같은 핸들로 연다', async () => {
    const handle = Dialog.createHandle<string>()
    function Example({ attached }: { attached: boolean }) {
      return (
        <>
          <Dialog.Trigger handle={handle} id="external" payload="문서">바깥 열기</Dialog.Trigger>
          {attached && (
            <Dialog.Root handle={handle}>
              {({ payload }) => <><output>{payload}</output><Content /></>}
            </Dialog.Root>
          )}
        </>
      )
    }
    const view = render(<Example attached={false} />)
    const trigger = screen.getByRole('button', { name: '바깥 열기' })

    await act(async () => { fireEvent.click(trigger) })
    expect(handle.isOpen).toBe(false)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')

    view.rerender(<Example attached />)
    await act(async () => { fireEvent.click(trigger) })

    expect(handle.isOpen).toBe(true)
    expect(screen.getByRole('dialog').id).toBe(trigger.getAttribute('aria-controls'))
    expect(screen.getByText('문서').textContent).toBe('문서')

    view.rerender(<Example attached={false} />)
    expect(handle.isOpen).toBe(false)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })
```

첫 클릭에서는 루트가 없으므로 열리지 않습니다. 같은 트리거를 남겨 둔 채 루트를 붙이고 다시 클릭하면 팝업이 열리고, 트리거의 `aria-controls`와 실제 팝업의 식별자가 일치합니다. 버튼의 `payload`도 루트의 렌더 prop까지 도착합니다. 마지막에는 루트만 제거하여 핸들이 다시 닫힌 상태를 보고하고 트리거의 열린 표시도 꺼지는지 확인합니다. 연결뿐 아니라 연결 해제까지 관찰하는 이유는 바깥 버튼이 바로 그 해제 이후에도 남기 때문입니다.

같은 파일의 다음 테스트는 `openWithPayload('핸들 값')`을 호출합니다. 버튼은 하나뿐이고 그 버튼에도 별도의 데이터가 있지만, 루트는 핸들 값을 읽으며 버튼의 `aria-expanded`는 거짓으로 남습니다. 앞에서 읽은 `openedWithoutTrigger`가 필요한 경계입니다. 닫힌 기본 상태를 확인하는 것만으로는 이 경계를 증명할 수 없습니다. 실제로 열린 상태에서 자동 연결이 일어나지 않는지 확인해야 합니다.

## 5장의 두 주장을 렌더링으로 확인합니다

5장에서는 상태 변경 전 취소와 제어 값 우선순위를 소스로 읽었습니다. 이제 실제 클릭과 실제 팝업으로 확인할 수 있습니다. 먼저 `cancel()`의 구현을 짧게 보겠습니다.

```ts
// =======================
// 예제 6.13: 취소 상태를 같은 상세 객체에서 읽기 (packages/react/src/internals/createBaseUIEventDetails.ts 135~157행)
// =======================
  let canceled = false;
  let allowPropagation = false;
  const custom = customProperties ?? (EMPTY_OBJECT as CustomProperties);
  const details: BaseUIChangeEventDetail<Reason, CustomProperties> = {
    reason,
    event: (event ?? new Event('base-ui')) as ReasonToEvent<Reason>,
    cancel() {
      canceled = true;
    },
    allowPropagation() {
      allowPropagation = true;
    },
    get isCanceled() {
      return canceled;
    },
    get isPropagationAllowed() {
      return allowPropagation;
    },
    trigger,
    ...custom,
  };
  return details as BaseUIChangeEventDetails<Reason, CustomProperties>;
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/createBaseUIEventDetails.ts#L135-L157)

`cancel()`은 닫힌 지역 변수 `canceled`를 참으로 만들고, `isCanceled` getter는 그 값을 읽습니다. 네이티브 이벤트의 `preventDefault()`와 같은 메서드가 아닙니다. Base UI가 자신의 상태 변경을 진행할지 판단하기 위한 별도 계약입니다. 같은 이벤트 상세 객체를 콜백에 건넸다가 다시 검사하므로, 콜백 안에서 취소한 결과를 즉시 읽을 수 있습니다. 반환값을 해석하거나 새 객체를 받아 올 필요가 없습니다.

```tsx
// =======================
// 예제 6.14: 취소하면 트리거 클릭으로도 열리지 않는다
// labs/04-base-ui/06-popup-store/dialog-root.test.tsx
// =======================
  it('onOpenChange에서 cancel을 호출하면 트리거를 눌러도 닫힌 상태를 유지한다', async () => {
    const cancellations: boolean[] = []
    const onOpenChange = vi.fn((_open: boolean, details: Dialog.Root.ChangeEventDetails) => {
      cancellations.push(details.isCanceled)
      details.cancel()
      cancellations.push(details.isCanceled)
    })
    render(
      <Dialog.Root onOpenChange={onOpenChange}>
        <Dialog.Trigger>열기</Dialog.Trigger>
        <Content />
      </Dialog.Root>,
    )
    const trigger = screen.getByRole('button', { name: '열기' })
    expect(screen.queryByRole('dialog')).toBeNull()

    await act(async () => { fireEvent.click(trigger) })

    expect(onOpenChange).toHaveBeenCalledTimes(1)
    expect(onOpenChange.mock.calls[0][0]).toBe(true)
    expect(cancellations).toEqual([false, true])
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
  })
```

콜백이 실제로 실행되었고 열기를 요청했다는 사실부터 확인합니다. 단순히 팝업이 없다는 단언만 있으면 클릭 자체가 전달되지 않은 실패도 통과할 수 있기 때문입니다. 이어서 취소 전후의 getter가 거짓과 참을 반환하고, 실제 팝업과 트리거 표시가 모두 닫힌 상태로 남는지 봅니다. 이 결과는 5장에서 읽은 `isCanceled` 조기 반환이 실제 사용자 입력 경로에서도 작동함을 확인합니다.

다음은 제어된 다이얼로그입니다. 부모는 `open`을 참으로 유지한 채 닫기 요청을 받기만 합니다.

```tsx
// =======================
// 예제 6.15: 닫기 요청과 부모의 확정을 분리하기
// labs/04-base-ui/06-popup-store/dialog-root.test.tsx
// =======================
  it('제어된 Dialog는 닫기를 요청해도 부모가 open을 바꿀 때까지 열린다', async () => {
    const onOpenChange = vi.fn()
    const view = render(
      <Dialog.Root open onOpenChange={onOpenChange}>
        <Dialog.Trigger>열기</Dialog.Trigger>
        <Content />
      </Dialog.Root>,
    )
    const popup = screen.getByRole('dialog')

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '닫기' })) })

    expect(onOpenChange).toHaveBeenCalledWith(
      false, expect.objectContaining({ reason: 'close-press' }),
    )
    expect(screen.getByRole('dialog')).toBe(popup)
    expect(popup.hasAttribute('data-open')).toBe(true)

    view.rerender(
      <Dialog.Root open={false} onOpenChange={onOpenChange}>
        <Dialog.Trigger>열기</Dialog.Trigger>
        <Content />
      </Dialog.Root>,
    )
    expect(screen.queryByRole('dialog')).toBeNull()
  })
```

닫기 버튼은 `onOpenChange(false)`를 호출하지만 기존 팝업 엘리먼트는 그대로 남고 열린 속성도 유지됩니다. 부모가 `open={false}`로 다시 렌더한 뒤에야 팝업이 사라집니다. 이것이 5장의 `openProp ?? open`이 실제 렌더에서 갖는 의미입니다. 내부 요청이 실패한 것이 아니라, 화면을 결정할 권한이 부모에게 있는 것입니다. 취소 테스트는 요청을 거절하는 경로를, 이 테스트는 요청을 받아도 확정을 미루는 경로를 보여 줍니다.

여기까지의 실습은 jsdom에서 상태 변화와 DOM 연결을 확인합니다. CSS 애니메이션이 실제로 보이는 모습이나 브라우저의 포커스 이동 전체를 이 결과로 주장하지는 않습니다. 이 장의 대상은 버튼과 루트가 같은 저장소를 읽는지, 취소와 제어 값이 그 저장소의 관찰 결과를 어떻게 바꾸는지입니다. 다음 장에서는 이 저장소에 남겨 둔 트리거 엘리먼트가 실제 포커스 복귀에 쓰이는 경로를 따로 읽습니다.

## 정리하면

- 팝업 상태는 열림 여부뿐 아니라 마운트 수명, 활성 트리거, 전달 데이터, 트리거 없는 열기의 의도까지 구분합니다.
- 셀렉터는 버튼마다 다른 소유권과 사용 가능한 시점을 계산하며, 닫는 중에도 필요한 연결을 유지합니다.
- 루트는 스토어를 소유하고 핸들은 커밋된 루트의 스토어를 가리킵니다. 연결 전후에는 상태가 바뀌지 않는 `NullStore`를 제공합니다.
- 바깥 트리거는 스토어 참조의 교체와 스토어 안의 값 변경을 각각 구독합니다.
- 실제 Dialog 테스트에서 취소는 열기를 막았고, 제어된 닫기는 부모가 `open`을 바꿀 때까지 화면을 바꾸지 않았습니다.

제가 이 코드에서 중요하게 보는 점은 컴포넌트를 자유롭게 배치하려면 먼저 상태의 소유자와 수명을 정확히 정해야 한다는 사실입니다. 버튼을 루트 밖으로 옮기는 API 하나 뒤에는 대체 스토어, 참조 교체 구독, 등록 이동, 커밋 시점의 연결이 함께 있습니다. 각 장치는 서로 다른 시점에 존재하는 컴포넌트들이 같은 현재를 읽도록 돕습니다. 다음 장에서는 그 현재를 바탕으로 포커스가 팝업 안으로 들어갔다가 다시 버튼으로 돌아오는 길을 따라가 보겠습니다.

