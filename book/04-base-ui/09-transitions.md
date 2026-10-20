# 9장. 닫혔지만 아직 사라지지 않았습니다

다이얼로그의 열림 값을 거짓으로 바꾸었는데 팝업 엘리먼트가 DOM에 남아 있다면 버그일까요? 이 상태만 보면 중간에 동기화가 늦어진 것으로 생각하기 쉽습니다. 하지만 종료 애니메이션을 떠올리면 오히려 엘리먼트가 즉시 사라지는 쪽이 문제입니다. 화면에서 천천히 투명해져야 할 대상이 이미 제거되었다면 CSS가 아무리 잘 작성되어 있어도 움직일 것이 없습니다.

6장에서 팝업 상태에 `open`과 `mounted`가 따로 있다는 사실을 확인했고, 7장에서는 포커스 매니저가 마운트 수명을 따른다는 사실을 읽었습니다. 이번 장은 그 둘 사이의 시간을 다룹니다. 닫기 요청이 승인된 순간부터 종료 애니메이션이 끝나고 트리거 연결이 정리되는 순간까지, 어떤 코드가 팝업을 남겨 두고 어떤 신호가 마지막 정리를 실행하는지 따라가 보겠습니다.

> 이 장은 Base UI 1.9.0을 기준으로 합니다. jsdom에는 실제 CSS 애니메이션 실행이 없으므로 데이터 속성과 DOM 수명, 공개 액션을 확인합니다. 애니메이션 완료 대기 테스트에서는 Web Animations API 경계의 완료 Promise만 제어하며 시각적인 애니메이션을 검증했다고 해석하지 않습니다.

## 루트는 열림과 마운트를 다른 값으로 전달합니다

다이얼로그 루트는 5장에서 읽은 셀렉터로 유효한 열림 값을 얻고, 그 값을 `useOpenStateTransitions`에 전달합니다. 이 함수가 반환하는 `forceUnmount`는 나중에 공개 `actionsRef.unmount`로도 연결됩니다. 전환을 관리하는 내부 경로와 외부 애니메이션이 종료를 알려 주는 경로가 같은 정리 작업으로 만나는 것입니다.

```ts
// =======================
// 예제 9.1: 마운트 완료를 저장소 정리와 연결하기 (packages/react/src/utils/popups/popupStoreUtils.ts 573~608행)
// =======================
export function useOpenStateTransitions<State extends PopupStoreState<unknown>>(
  open: boolean,
  store: ReactStore<State, PopupStoreContext<never>, typeof popupStoreSelectors>,
  onUnmount?: () => void,
  animateInitialOpen?: boolean,
) {
  const { mounted, transitionStatus, forceUnmount } = useUnmountAfterClose({
    open,
    ref: store.context.popupRef,
    preventUnmountOnClose: store.useState('preventUnmountingOnClose'),
    setPreventUnmountOnClose: (preventUnmountOnClose) =>
      store.set('preventUnmountingOnClose', preventUnmountOnClose),
    animateInitialOpen,
    onUnmount() {
      store.update({
        activeTriggerId: null,
        activeTriggerElement: null,
        mounted: false,
        preventUnmountingOnClose: false,
      });
      onUnmount?.();
      store.context.onOpenChangeComplete?.(false);
    },
  });

  // Seed the Root-owned store before parts subscribe, matching the hook's initial mounted state.
  // Otherwise, an initially open Root looks like a reopen until the layout effect syncs the store.
  useRefWithInit(() => {
    store.set('mounted', mounted);
    return null;
  });

  store.useSyncedValues({ mounted, transitionStatus });

  return { forceUnmount, transitionStatus };
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/utils/popups/popupStoreUtils.ts#L573-L608)

`useOpenStateTransitions`는 전환을 직접 계산하지 않고 `useUnmountAfterClose`에 맡깁니다. 그 결과를 스토어에 동기화하며, 언마운트될 때 할 일만 다이얼로그를 비롯한 팝업들의 공통 규칙으로 제공합니다. 이처럼 훅이 반환하는 값과 스토어에 저장할 값을 분리했기 때문에 전환 알고리즘 자체는 특정 스토어의 클래스에 묶이지 않습니다.

정리 콜백에서 활성 트리거 식별자와 엘리먼트를 지우는 순서가 눈에 띕니다. 6장에서 닫기 요청만으로는 트리거를 지우지 않았습니다. 종료 애니메이션과 포커스 복귀에 필요한 연결을 보존해야 했기 때문입니다. 이제 마운트 수명이 끝나는 지점에서 그 연결을 지우고, 자동 언마운트 억제 값도 초기화합니다. 같은 값을 무조건 오래 들고 있는 것이 아니라, 필요한 마지막 시점까지 보존하는 것입니다.

그다음 `onOpenChangeComplete(false)`를 호출합니다. 이름이 비슷한 `onOpenChange(false)`는 닫기를 요청할 때 호출되었지만, 완료 콜백은 이 정리 경로가 실행될 때 호출됩니다. 따라서 닫기를 요청했으나 부모가 열린 값을 유지하는 제어 모드에서는 요청과 완료가 같은 의미일 수 없습니다. 애플리케이션에서 두 콜백을 같은 작업에 무심코 연결하면 상태를 너무 일찍 정리할 수 있습니다.

초기 마운트 값을 한 번 스토어에 넣는 코드도 있습니다. 기본으로 열린 루트가 첫 렌더부터 열려 있다는 사실을 자식들이 읽을 수 있게 합니다. 이 시드를 주지 않으면 자식은 열려 있지만 아직 마운트되지 않은 상태를 잠깐 읽고, 처음부터 열린 콘텐츠를 재열기처럼 해석할 수 있습니다. 루트 소유 스토어를 자식이 구독하기 전 초기화하는 경로와 이후 레이아웃 이펙트로 값을 맞추는 경로를 구분한 것입니다.

## 전환 상태는 열림 값의 다른 이름이 아닙니다

마운트와 전환 상태의 실제 계산은 `useTransitionStatus`에서 시작합니다. 이 훅은 `starting`, `ending`, 선택적인 `idle`, 그리고 상태가 없는 경우를 구분합니다. 다이얼로그가 쓰는 기본 경로는 별도의 idle 상태를 켜지 않습니다.

```ts
// =======================
// 예제 9.2: 열림과 닫힘 사이에 남는 상태 (packages/react/src/internals/useTransitionStatus.ts 22~42행)
// =======================
) {
  const [transitionStatus, setTransitionStatus] = React.useState<TransitionStatus>(
    open && enableIdleState ? 'idle' : undefined,
  );
  // Starting at `false` while open lets the `open && !mounted` branch below run on the first
  // render, which is what produces the `'starting'` phase. React re-renders before committing, so
  // the element is still mounted in the same pass.
  const [mounted, setMounted] = React.useState(open && !animateInitialOpen);

  if (open && !mounted) {
    setMounted(true);
    setTransitionStatus('starting');
  }

  if (!open && mounted && transitionStatus !== 'ending' && !deferEndingState) {
    setTransitionStatus('ending');
  }

  if (!open && !mounted && transitionStatus === 'ending') {
    setTransitionStatus(undefined);
  }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/useTransitionStatus.ts#L22-L42)

처음부터 열린 팝업은 기본적으로 마운트된 상태로 출발하며 `starting`을 거치지 않습니다. 서버에서 이미 렌더된 내용이나 `defaultOpen`으로 처음부터 보이는 내용을 매번 등장 애니메이션으로 처리하지 않으려는 것입니다. 반면 닫혀 있던 팝업을 열면 `open && !mounted` 조건이 성립하고 마운트와 시작 상태를 함께 설정합니다. 시작 상태는 단순히 열림이 참이라는 뜻이 아니라, 이번에 닫힌 상태에서 들어오는 중이라는 뜻입니다.

닫을 때는 `open`이 거짓이어도 `mounted`를 곧바로 거짓으로 바꾸지 않습니다. 대신 `ending`으로 전환합니다. 그 상태가 남아 있어야 종료 스타일이 적용되고 애니메이션 완료를 관찰할 엘리먼트도 존재할 수 있습니다. 마운트가 정말 끝났을 때 비로소 `ending`을 없앱니다. 열림은 의도를, 마운트는 존재를, 전환 상태는 그 사이의 단계를 표현합니다.

이 조건들은 이펙트가 아니라 렌더 중에 자기 훅의 상태를 조정합니다. 같은 컴포넌트의 상태를 새 입력에 맞춰 바로 계산하여 커밋 전에 다시 렌더하게 하는 형태입니다. 5장에서 외부 스토어를 렌더 중 임의로 바꾸지 않는다고 읽었던 것과 구분해야 합니다. 여기서는 훅 자신이 소유한 리액트 상태를 다음 커밋에 맞추고, 루트는 그 결과를 이후 스토어와 연결합니다.

## starting과 ending은 CSS가 읽는 신호입니다

상태 문자열은 그대로 DOM 속성 값으로 출력되지 않습니다. 공통 속성 매핑이 상태를 CSS에서 사용할 빈 데이터 속성으로 바꿉니다.

```ts
// =======================
// 예제 9.3: 전환 상태를 속성의 존재로 표현하기 (packages/react/src/internals/stateAttributesMapping.ts 7~20행)
// =======================
const STARTING_HOOK = { [TransitionStatusDataAttributes.startingStyle]: '' };
const ENDING_HOOK = { [TransitionStatusDataAttributes.endingStyle]: '' };

export const transitionStatusMapping = {
  transitionStatus(value): Record<string, string> | null {
    if (value === 'starting') {
      return STARTING_HOOK;
    }
    if (value === 'ending') {
      return ENDING_HOOK;
    }
    return null;
  },
} satisfies StateAttributesMapping<{ transitionStatus: TransitionStatus }>;
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/stateAttributesMapping.ts#L7-L20)

상수의 실제 값은 `data-starting-style`과 `data-ending-style`입니다. 시작 상태이면 앞 속성을, 종료 상태이면 뒤 속성을 붙이고 나머지는 아무 속성도 만들지 않습니다. 스타일 코드는 해당 속성이 존재하는지를 선택자로 사용하면 됩니다. 라이브러리가 특정 클래스 이름이나 불투명도 값을 정하지 않으면서도 전환의 시점을 알려 줄 수 있는 이유입니다.

여기서 시작 속성이 계속 남아 있어서는 안 됩니다. 시작 스타일은 들어오기 전 상태를 만들고, 이후 속성을 없앴을 때 열린 기본 스타일로 이동해야 합니다. `useTransitionStatus`는 열린 상태의 시작 표시를 다음 애니메이션 프레임에서 제거합니다. 프레임 예약의 정리 함수도 함께 반환하여 오래된 예약이 다음 상태에 영향을 주지 않게 합니다. 이 경로의 주석은 특정 브라우저 때문에 `flushSync`를 사용하지 않는다고 설명하지만, 이 장에서는 그 브라우저 이슈 자체를 실험한 것으로 다루지 않습니다.

반대로 종료 속성은 닫기 단계가 끝날 때까지 유지됩니다. `open=false`라는 상태와 `data-ending-style`의 존재가 동시에 성립할 수 있습니다. 스타일 작성자는 이 조합을 통해 이미 닫기로 결정했지만 아직 화면에서 나가는 중인 엘리먼트를 표현합니다. 만약 `open`만 보고 조건부 렌더링으로 팝업을 직접 없애면 라이브러리의 마운트 수명을 우회하므로 종료 스타일을 보여 줄 기회가 사라집니다.

실제 Dialog에서 시작 속성의 수명은 다음 테스트로 확인합니다.

```tsx
// =======================
// 예제 9.4: 재열기의 시작 속성은 한 프레임 뒤 제거된다
// labs/04-base-ui/09-transitions/dialog-transitions.test.tsx
// =======================
  it('닫힌 팝업을 열면 starting 속성이 붙고 다음 프레임에 사라진다', async () => {
    render(
      <Dialog.Root>
        <Dialog.Trigger>열기</Dialog.Trigger>
        <Content />
      </Dialog.Root>,
    )

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '열기' })) })

    const popup = screen.getByRole('dialog')
    expect(popup.hasAttribute('data-starting-style')).toBe(true)
    expect(popup.hasAttribute('data-open')).toBe(true)

    await act(async () => { vi.advanceTimersToNextFrame() })

    expect(popup.hasAttribute('data-starting-style')).toBe(false)
  })
```

닫힌 루트에서 트리거를 눌렀으므로 처음부터 열린 경우와 다르게 시작 상태를 기대합니다. `act`로 열기 갱신을 처리한 직후 속성이 있고, 다음 프레임을 진행한 뒤에는 없어야 합니다. 이 테스트는 CSS가 실제로 보간되는 모습을 확인하는 것이 아니라 라이브러리가 스타일 선택자에 제공하는 상태 신호의 수명을 확인합니다. 두 종류의 검증을 분리하면 jsdom에서도 의미 있는 주장을 남길 수 있습니다.

## 완료를 기다리는 훅은 닫힌 동안만 켜집니다

`useUnmountAfterClose`는 방금 본 전환 상태를 사용하면서, 닫기 완료가 자동 정리로 이어질 조건을 정합니다.

```ts
// =======================
// 예제 9.5: 닫혔고 아직 남아 있을 때만 자동 완료를 기다리기 (packages/react/src/internals/useUnmountAfterClose.ts 118~130행)
// =======================
  useOpenChangeComplete({
    enabled: mounted && !open && !preventUnmountingOnClose,
    open,
    ref,
    onComplete() {
      if (!open) {
        forceUnmount();
      }
    },
  });

  return { mounted, transitionStatus, preventUnmountingOnClose, forceUnmount };
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/useUnmountAfterClose.ts#L118-L130)

조건은 `mounted && !open && !preventUnmountingOnClose`입니다. DOM에 남아 있지만 닫힌 상태이고, 외부에서 자동 정리를 막지 않았을 때만 완료 감시를 켭니다. 아직 열려 있는 팝업을 애니메이션 하나가 끝났다는 이유로 없애면 안 되고, 이미 마운트가 끝난 팝업의 완료를 다시 처리해서도 안 됩니다. 각 불리언은 서로 다른 잘못된 호출을 제외합니다.

이때 사용하는 `useOpenChangeComplete`는 완료 작업에 취소 신호를 붙입니다. 열림 상태가 바뀌거나 효과가 정리되면 이전 작업이 더 이상 현재 전환의 완료를 알리지 못하게 합니다.

```tsx
// =======================
// 예제 9.6: 완료 작업의 수명을 AbortSignal로 묶기 (packages/react/src/internals/useOpenChangeComplete.tsx 9~27행)
// =======================
export function useOpenChangeComplete(parameters: UseOpenChangeCompleteParameters) {
  const { enabled = true, open, ref, batch = false, onComplete: onCompleteParam } = parameters;

  const onComplete = useStableCallback(onCompleteParam);
  const runOnceAnimationsFinish = useAnimationsFinished(ref, open, batch);

  React.useEffect(() => {
    if (!enabled) {
      return undefined;
    }

    const abortController = new AbortController();

    runOnceAnimationsFinish(onComplete, abortController.signal);

    return () => {
      abortController.abort();
    };
  }, [enabled, open, onComplete, runOnceAnimationsFinish]);
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/useOpenChangeComplete.tsx#L9-L27)

효과가 실행될 때마다 `AbortController`를 만들고 그 신호를 완료 대기 함수에 넘깁니다. 정리에서는 abort를 호출합니다. 닫는 도중 다시 열린 경우를 생각해 보면 이 장치가 왜 필요한지 알 수 있습니다. 이전 닫기 애니메이션의 Promise가 나중에 끝나더라도 그것이 새로 열린 팝업을 제거하는 명령이 되어서는 안 됩니다. Promise 자체를 취소할 수 없어도 그 결과를 적용할 권한은 취소할 수 있습니다.

열림 완료는 팝업 쪽에서도 같은 완료 훅을 사용합니다. `Dialog.Popup`은 열린 애니메이션이 끝났을 때 `onOpenChangeComplete(true)`를 호출하며, 닫힘 완료는 앞에서 읽은 루트의 언마운트 경로가 맡습니다. 이름이 같은 콜백이지만 실행 주체는 다릅니다. 열기에서는 팝업이 생긴 뒤 애니메이션을 관찰해야 하고, 닫기에서는 저장소의 마운트 정리까지 끝내야 하기 때문입니다.

## 애니메이션의 이름 대신 완료 Promise를 봅니다

실제 대기는 `useAnimationsFinished`로 내려갑니다. 먼저 엘리먼트를 해석하고, Web Animations API를 사용할 수 없는 환경이면 완료 함수를 바로 호출합니다. 그래서 jsdom에 단순히 CSS 문자열만 넣고 오래 기다려도 실제 종료 애니메이션의 수명을 검증할 수는 없습니다. API가 없는 경우의 경로는 애니메이션을 기다리지 않기 때문입니다.

API가 있다면 `element.getAnimations()`로 현재 애니메이션들을 가져오되, 그대로 모두 기다리지는 않습니다.

```ts
// =======================
// 예제 9.7: 끝나지 않는 애니메이션은 완료 조건에서 제외하기 (packages/react/src/utils/getFiniteAnimations.ts 1~9행)
// =======================
/**
 * Excludes infinite animations, whose finished promises never resolve while they run.
 */
export function getFiniteAnimations(element: Element, options?: GetAnimationsOptions): Animation[] {
  return element.getAnimations(options).filter((animation) => {
    const timing = animation.effect?.getTiming();
    return timing?.duration !== Infinity && timing?.iterations !== Infinity;
  });
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/utils/getFiniteAnimations.ts#L1-L9)

지속 시간이나 반복 횟수가 `Infinity`이면 제외합니다. 팝업 안의 장식 효과가 계속 반복된다고 팝업을 영원히 제거하지 못하면 안 됩니다. 기다림의 조건을 모든 애니메이션으로 정하는 대신 끝날 수 있는 애니메이션으로 좁힌 것입니다. 함수 이름의 `Finite`는 최적화 수식어가 아니라 완료가 가능하려면 필요한 조건을 나타냅니다.

이 함수는 선택적인 옵션을 `getAnimations`에 전달할 수 있지만, 여기서 읽는 완료 훅의 호출은 옵션을 넘기지 않습니다. 따라서 이 경로를 팝업 아래 모든 후손의 모든 애니메이션까지 자동으로 기다리는 장치라고 설명해서는 안 됩니다. 어떤 엘리먼트의 어떤 애니메이션을 기다리는지 확인해야 자식의 별도 움직임이 끝나기 전에 팝업이 사라지는 이유도 추적할 수 있습니다.

```ts
// =======================
// 예제 9.8: 유한한 애니메이션의 완료와 교체를 기다리기 (packages/react/src/internals/useAnimationsFinished.ts 101~132행)
// =======================
      function exec() {
        // Discard fulfilled Animation values so unfinished animations cannot retain their targets.
        Promise.all(
          getFiniteAnimations(resolvedElement).map((animation) => animation.finished.then(NOOP)),
        ).then(
          () => {
            if (!signal?.aborted) {
              done();
            }
          },
          () => {
            if (signal?.aborted) {
              return;
            }

            const currentAnimations = getFiniteAnimations(resolvedElement);

            if (
              currentAnimations.some(
                (animation) => animation.pending || animation.playState !== 'finished',
              )
            ) {
              // Sometimes animations can be aborted because a property they depend on changes while the animation plays.
              // In such cases, we need to re-check if any new animations have started.
              exec();
              return;
            }

            done();
          },
        );
      }
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/useAnimationsFinished.ts#L101-L132)

각 애니메이션의 `finished` Promise가 끝날 때까지 `Promise.all`로 기다립니다. 성공 값은 `NOOP`으로 버립니다. 원본 주석은 아직 끝나지 않은 다른 애니메이션 때문에 완료된 Animation 객체와 그 대상까지 계속 붙잡지 않으려는 이유를 설명합니다. 결과 값 자체가 필요하지 않은 대기에서는 완료 여부만 남기는 것이 수명 관리에도 도움이 됩니다.

성공했을 때는 취소 신호를 확인한 뒤 완료 처리를 실행합니다. 실패 분기도 무조건 정리하지 않습니다. 애니메이션이 취소되면 `finished`가 거절될 수 있고, 같은 스타일 변화 때문에 새 애니메이션이 시작되었을 수도 있기 때문입니다. 현재 애니메이션을 다시 읽어 아직 진행 중이거나 대기 중인 것이 있으면 다시 완료를 기다립니다. 애니메이션의 취소를 곧 팝업 종료 완료와 같은 뜻으로 보지 않습니다.

반대로 현재 더 기다릴 애니메이션이 없으면 정리를 진행합니다. 이 코드는 오류를 감추려는 무조건 재시도가 아니라, 스타일 변화로 대체된 애니메이션의 현재 상태를 다시 확인하는 절차입니다. 오래된 Promise 하나에 팝업의 수명을 영구히 맡기지 않고, 그 Promise가 현재 대상의 움직임을 아직 설명하는지 확인하는 것입니다.

완료 시점에는 기본 경로에서 `ReactDOM.flushSync`로 콜백을 실행합니다. 원본 주석은 브라우저가 불필요한 중간 프레임을 그리기 전에 언마운트를 반영하려는 의도라고 설명합니다. 다만 시작 속성을 제거하는 앞선 경로는 `flushSync`를 피했습니다. 같은 라이브러리 안에서도 시작 프레임을 만드는 일과 종료 프레임을 없애는 일은 목적이 다르므로 같은 실행 전략을 쓸 필요가 없습니다.

## 시작 스타일이 사라지기 전에 너무 일찍 세면 안 됩니다

열림 완료를 관찰할 때는 한 가지 순서가 더 필요합니다. 시작 속성을 아직 붙인 상태에서 애니메이션 목록을 읽으면, 열린 기본 스타일로 이동하며 생길 애니메이션이 아직 등록되지 않았을 수 있습니다. 빈 목록을 읽고 바로 완료했다고 알리면 실제 움직임보다 콜백이 앞서게 됩니다.

```ts
// =======================
// 예제 9.9: 시작 속성 제거를 관찰한 뒤 목록을 읽기 (packages/react/src/internals/useAnimationsFinished.ts 134~161행)
// =======================
      if (waitForStartingStyleRemoved) {
        const startingStyleAttribute = TransitionStatusDataAttributes.startingStyle;

        // If `[data-starting-style]` isn't present, fall back to waiting one more frame
        // to give "open" animations a chance to be registered.
        if (!resolvedElement.hasAttribute(startingStyleAttribute)) {
          frame.request(exec);
          return;
        }

        // Wait for `[data-starting-style]` to have been removed.
        const attributeObserver = new MutationObserver(() => {
          if (!resolvedElement.hasAttribute(startingStyleAttribute)) {
            attributeObserver.disconnect();
            exec();
          }
        });

        attributeObserver.observe(resolvedElement, {
          attributes: true,
          attributeFilter: [startingStyleAttribute],
        });

        signal?.addEventListener('abort', () => attributeObserver.disconnect(), { once: true });
        return;
      }

      frame.request(exec);
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/useAnimationsFinished.ts#L134-L161)

시작 속성이 있으면 `MutationObserver`로 그 속성의 제거를 기다립니다. 제거를 확인하면 관찰자를 끊고 애니메이션 목록을 읽습니다. 처음부터 시작 속성이 없었다면 한 프레임 뒤에 목록을 읽어 열림 애니메이션이 등록될 기회를 줍니다. 여기서 프레임은 막연히 안정될 때까지 기다리는 임의의 지연이 아니라, CSS 상태 전환과 애니메이션 등록의 순서를 맞추기 위한 단계입니다.

닫기 완료도 프레임을 거쳐 현재 애니메이션을 읽습니다. 닫힌 스타일이 반영되기 전에 이전 열림 애니메이션 목록만 보는 일을 피하려는 순서입니다. 팝업이 닫혔지만 남아 있는 짧은 시간은 실수로 늦어진 렌더가 아니라 종료 스타일을 적용하고 그 결과를 관찰할 수 있게 마련한 시간입니다. 여기까지 읽으면 `mounted`를 `open`과 별도로 관리하는 비용이 무엇을 위한 것인지 분명해집니다.

## 완료 신호를 직접 제어해서 수명을 확인합니다

실제 CSS 애니메이션이 없는 jsdom에서 이 경로를 어떻게 확인할 수 있을까요? 실습은 팝업 엘리먼트의 `getAnimations` 경계만 준비합니다. 반환하는 애니메이션은 유한한 시간과 반복 횟수, 아직 완료되지 않은 `finished` Promise를 가집니다. 실제 Dialog와 전환 훅, 포털의 제거 판단은 바꾸지 않습니다.

```tsx
// =======================
// 예제 9.10: 완료 전후의 DOM 수명을 구분하기
// labs/04-base-ui/09-transitions/dialog-transitions.test.tsx
// =======================
  it('닫기 애니메이션의 완료 신호 전까지 ending 속성을 가진 팝업이 남는다', async () => {
    let finishExit: () => void = () => { throw new Error('완료 신호가 준비되지 않았습니다.') }
    const exit = new Promise<void>((resolve) => { finishExit = resolve })
    const completed = vi.fn()
    const getAnimations = vi.fn(() => [{
      finished: exit,
      effect: { getTiming: () => ({ duration: 100, iterations: 1 }) },
      pending: false,
      playState: 'running',
    }])
    render(
      <Dialog.Root defaultOpen onOpenChangeComplete={completed}>
        <Content popupRef={(element) => {
          if (element) Object.defineProperty(element, 'getAnimations', { value: getAnimations })
        }} />
      </Dialog.Root>,
    )
    const popup = screen.getByRole('dialog')
    expect(popup.hasAttribute('data-starting-style')).toBe(false)

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '닫기' })) })
    await act(async () => { vi.advanceTimersToNextFrame() })

    expect(getAnimations).toHaveBeenCalled()
    expect(popup.isConnected).toBe(true)
    expect(popup.hidden).toBe(false)
    expect(popup.hasAttribute('data-closed')).toBe(true)
    expect(popup.hasAttribute('data-ending-style')).toBe(true)
    expect(completed).not.toHaveBeenCalledWith(false)

    await act(async () => { finishExit() })

    expect(popup.isConnected).toBe(false)
    expect(completed).toHaveBeenCalledWith(false)
  })
```

팝업은 `defaultOpen`으로 시작하므로 시작 속성이 없음을 먼저 확인합니다. 닫기 버튼을 눌러 다음 프레임의 애니메이션 조회까지 실행한 뒤에는, 팝업이 여전히 연결되어 있고 `hidden`도 거짓이며 종료 속성과 닫힌 속성이 붙어 있어야 합니다. 이는 논리적으로 닫혔지만 마운트 수명이 아직 끝나지 않았음을 DOM에서 관찰한 것입니다. 내부 스토어를 테스트용으로 바꾸거나 복제하지 않습니다.

마지막에 준비한 Promise를 완료시키면 팝업은 제거되고 닫힘 완료 콜백이 호출됩니다. 완료 전에는 그 콜백이 호출되지 않았다는 단언도 있으므로, 단순히 늦게 제거되었다는 사실뿐 아니라 완료 신호와 제거의 인과관계를 확인합니다. 테스트가 실제 시간을 재는 대신 신호를 직접 제어하는 이유입니다. 소스가 기다리는 것이 100밀리초라는 숫자가 아니라 `finished`의 해결임을 테스트도 그대로 따릅니다.

이 대역은 브라우저가 애니메이션을 발견하는 과정 자체를 검증하지 않습니다. CSS가 정확한 속성을 움직이는지, 여러 전환이 실제 브라우저에서 어떻게 취소되고 교체되는지, 프레임이 부드러운지는 남아 있습니다. 확인한 것은 실제 컴포넌트가 유한한 애니메이션 완료 Promise를 받을 때 그 신호까지 팝업을 남겨 두고 이후 제거한다는 계약입니다. 보이지 않는 환경에서 확인할 수 있는 것을 넓히되, 경계를 흐리지 않는 방식입니다.

## 외부 애니메이션이 끝날 때까지 남기려면

CSS 대신 다른 애니메이션 도구가 종료 시점을 관리할 수도 있습니다. 그 경우 Base UI가 자신의 기준으로 먼저 언마운트하면 외부 도구는 제거된 대상의 종료 작업을 계속하게 됩니다. `preventUnmountOnClose()`는 이 정리 책임을 외부로 넘기는 요청입니다. `onOpenChange`에서 호출하면 이번 닫기 동안 자동 정리를 막습니다.

이 메서드는 `cancel()`과 다릅니다. 취소는 상태 변경 자체를 막지만, 자동 언마운트 방지는 닫힌 상태로 가는 것을 허용하면서 DOM 수명만 남깁니다. 따라서 버튼의 열림 표시와 팝업의 닫힘 속성은 바뀔 수 있습니다. 화면에 남아 있다는 이유만으로 여전히 열린 다이얼로그라고 판단해서는 안 됩니다. 6장에서 본 `preventUnmountingOnClose`라는 별도 상태가 이 차이를 표현합니다.

루트는 이 경우를 위해 공개 액션을 다음과 같이 연결합니다.

```tsx
// =======================
// 예제 9.11: 닫기 요청과 종료 작업을 다른 액션으로 제공하기 (packages/react/src/dialog/root/useRenderDialogRoot.tsx 78~87행)
// =======================
  const { forceUnmount } = useOpenStateTransitions(open, store);

  React.useImperativeHandle(
    actionsRef,
    () => ({
      unmount: forceUnmount,
      close: () => store.setOpen(false, createChangeEventDetails(REASONS.imperativeAction)),
    }),
    [forceUnmount, store],
  );
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/dialog/root/useRenderDialogRoot.tsx#L78-L87)

`close`는 `'imperative-action'` 이유의 닫기 요청을 보냅니다. `unmount`는 전환 훅의 `forceUnmount`를 호출합니다. 두 액션이 같은 일을 하는 별명이라면 나눌 필요가 없었을 것입니다. 앞 액션은 상태 변경 절차를 시작하고 뒤 액션은 이미 닫는 중인 팝업의 마운트 단계를 끝냅니다. 외부 도구는 자기 종료 신호가 왔을 때 뒤 액션을 호출할 수 있습니다.

```tsx
// =======================
// 예제 9.12: 자동 제거를 막았다면 액션으로 완료하기
// labs/04-base-ui/09-transitions/dialog-transitions.test.tsx
// =======================
  it('preventUnmountOnClose로 남긴 팝업은 unmount 액션으로 한 번만 제거된다', async () => {
    const actions = createRef<Dialog.Root.Actions>()
    const completed = vi.fn()
    render(
      <Dialog.Root defaultOpen actionsRef={actions} onOpenChangeComplete={completed}
        onOpenChange={(open, details) => { if (!open) details.preventUnmountOnClose() }}>
        <Content />
      </Dialog.Root>,
    )
    const popup = screen.getByRole('dialog')

    await act(async () => { actions.current?.close() })

    expect(popup.isConnected).toBe(true)
    expect(popup.hasAttribute('data-ending-style')).toBe(true)
    expect(completed).not.toHaveBeenCalledWith(false)

    await act(async () => {
      actions.current?.unmount()
      actions.current?.unmount()
    })

    expect(popup.isConnected).toBe(false)
    expect(completed.mock.calls.filter(([open]) => open === false)).toHaveLength(1)
  })
```

실습에서는 실제 CSS 애니메이션이 없어도 자동 제거 방지가 팝업을 남기는지 확인합니다. `close()` 뒤에는 종료 속성이 붙은 팝업이 남고 완료 콜백은 아직 호출되지 않습니다. 그다음 `unmount()`를 같은 배치에서 두 번 호출해도 실제 닫힘 완료는 한 번이어야 합니다. 애니메이션 도구의 완료 알림이 중복되거나 정리 경로가 겹쳐도 같은 팝업의 종료를 반복 처리하지 않는 경계를 확인합니다.

이 보장은 `mountedRef`에서 나옵니다. 리액트 상태 갱신이 다음 렌더에 반영되기 전이라도 정리 함수는 ref를 동기적으로 거짓으로 바꿉니다. 그래서 같은 배치의 두 번째 호출은 이미 완료되었다는 사실을 볼 수 있습니다. 리액트 상태만 확인했다면 두 호출 모두 이전 렌더의 참을 읽고 콜백을 두 번 실행할 수 있습니다. 화면 상태와 즉시 중복 방지를 위한 기록이 서로 다른 역할을 맡습니다.

## 열린 팝업을 오래된 완료 알림으로 지우면 안 됩니다

외부 도구와 연결하면 한 가지 문제가 더 생깁니다. 닫기 애니메이션이 끝나기 전에 팝업을 다시 열었는데, 옛 애니메이션의 완료 콜백이 뒤늦게 `unmount()`를 호출할 수 있습니다. 이름이 강제 언마운트라고 해서 현재 열린 팝업까지 무조건 지우면 사용자의 새 동작을 취소하는 셈이 됩니다.

```ts
// =======================
// 예제 9.13: 열려 있을 때는 배치의 최종 결과를 기다리기 (packages/react/src/internals/useUnmountAfterClose.ts 92~116행)
// =======================
  useIsoLayoutEffect(() => {
    mountedRef.current = mounted;
    if (pendingUnmountRef.current) {
      pendingUnmountRef.current = false;
      if (!open && mounted) {
        unmount();
      }
    }
  });

  const forceUnmount = useStableCallback(() => {
    if (!mountedRef.current) {
      return;
    }
    if (open) {
      // The rendered `open` can't tell a stale exit-animation callback after a quick reopen from a
      // close batched with this call (`close(); unmount()`). Decide once the batch commits: unmount
      // if the popup closed, otherwise drop the call rather than run the host's unmount cleanup and
      // the close completion against a live popup.
      pendingUnmountRef.current = true;
      rerender();
      return;
    }
    unmount();
  });
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/internals/useUnmountAfterClose.ts#L92-L116)

이미 마운트가 끝났으면 아무 일도 하지 않습니다. 아직 열려 있다면 즉시 정리하지 않고 `pendingUnmountRef`에 요청을 기록하고 렌더를 유도합니다. 다음 커밋에서 실제로 닫혔고 마운트되어 있을 때만 정리합니다. 여전히 열려 있다면 그 요청은 버립니다. 오래된 종료 알림이 현재 열림을 파괴하지 않도록 최종 상태를 기준으로 판단하는 것입니다.

왜 열린 상태에서는 그냥 항상 무시하지 않을까요? 같은 이벤트 배치에서 `close(); unmount()`를 연속 호출할 수도 있기 때문입니다. 두 번째 호출 시점의 렌더 클로저는 아직 열린 값을 기억하지만, 커밋될 결과는 닫힘일 수 있습니다. 오래된 종료 알림인지 같은 배치의 정상 종료 요청인지 호출 순간의 값만으로 구분할 수 없으므로, 한 번 기록한 뒤 커밋된 상태로 결론을 냅니다.

이 경로는 제어된 컴포넌트의 권한도 존중합니다. 닫기를 요청해도 부모가 계속 `open=true`를 내려주면 다음 커밋에서도 열려 있으므로 강제 정리를 진행하지 않습니다. 내부 액션 이름이 `unmount`라고 해서 부모의 제어 값을 우회하는 권한까지 가진 것은 아닙니다. 5장에서 읽은 제어 값 우선순위는 이런 명령형 경계에서도 유지되어야 합니다.

실습은 가장 단순한 경계, 열린 상태에서 종료 액션만 호출하는 경우를 확인합니다.

```tsx
// =======================
// 예제 9.14: 열린 상태의 오래된 종료 호출은 닫기가 아니다
// labs/04-base-ui/09-transitions/dialog-transitions.test.tsx
// =======================
  it('열린 상태에서 unmount만 호출하면 팝업을 닫거나 종료 완료를 알리지 않는다', async () => {
    const actions = createRef<Dialog.Root.Actions>()
    const completed = vi.fn()
    render(
      <Dialog.Root defaultOpen actionsRef={actions} onOpenChangeComplete={completed}>
        <Content />
      </Dialog.Root>,
    )
    const popup = screen.getByRole('dialog')

    await act(async () => { actions.current?.unmount() })

    expect(screen.getByRole('dialog')).toBe(popup)
    expect(popup.hasAttribute('data-open')).toBe(true)
    expect(completed).not.toHaveBeenCalledWith(false)
  })
```

팝업은 같은 엘리먼트로 남고 열린 속성도 유지되며 닫힘 완료 콜백은 호출되지 않습니다. 테스트가 이 결과를 확인하는 것은 외부 도구 전체를 흉내 내기 위해서가 아닙니다. 외부 도구가 호출하는 공개 경계에서 현재 열린 상태가 보호되는지 확인하기 위해서입니다. 실제로 어떤 애니메이션 도구가 언제 콜백을 보내는지는 그 도구와 통합하는 애플리케이션의 별도 검증 범위입니다.

## keepMounted는 또 다른 층의 선택입니다

마지막으로 마운트 종료와 DOM 제거가 항상 같은 결과인지 확인해야 합니다. `Dialog.Portal`은 내부 `mounted` 외에 `keepMounted` prop도 봅니다.

```tsx
// =======================
// 예제 9.15: 포털을 남길지 결정하는 마지막 조건 (packages/react/src/dialog/portal/DialogPortal.tsx 21~41행)
// =======================
  const { keepMounted = false, ...portalProps } = props;

  const store = useDialogRootContext();
  const mounted = store.useState('mounted');
  const modal = store.useState('modal');
  const open = store.useState('open');

  const shouldRender = mounted || keepMounted;
  if (!shouldRender) {
    return null;
  }

  return (
    <DialogPortalContext.Provider value={keepMounted}>
      <FloatingPortal ref={forwardedRef} {...portalProps}>
        {mounted && modal === true && (
          <InternalBackdrop ref={store.context.internalBackdropRef} inert={inertValue(!open)} />
        )}
        {props.children}
      </FloatingPortal>
    </DialogPortalContext.Provider>
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/dialog/portal/DialogPortal.tsx#L21-L41)

기본값에서는 마운트가 끝나면 포털이 더 이상 렌더되지 않으므로 앞 실습에서 팝업이 DOM에서 사라집니다. 반면 `keepMounted`가 참이면 포털을 유지할 수 있습니다. `Dialog.Popup`은 별도로 `hidden: !mounted`를 적용하므로 마운트 단계가 끝났을 때 숨겨집니다. `unmount()` 액션을 무조건 DOM 노드를 삭제하는 저수준 명령으로 설명하면 이 옵션에서 틀리게 됩니다.

`preventUnmountOnClose`와 `keepMounted`도 서로 대체하지 않습니다. 앞의 요청은 이번 닫기의 완료 시점을 외부에서 정하도록 하고, 뒤의 옵션은 완료 후에도 DOM 구조를 유지할지를 정합니다. 완료를 미루는 것과 완료된 구조를 숨겨 보관하는 것은 다른 수명입니다. 처음에는 둘 다 팝업이 DOM에 남는 모습일 수 있지만, 완료 콜백과 포커스 관리의 활성 상태를 보면 차이가 드러납니다.

## 정리하면

- `open`은 열림 의도이고 `mounted`는 마운트 수명이며, `starting`과 `ending`은 CSS에 전달할 전환 단계입니다.
- 자동 닫힘 완료는 유한한 애니메이션의 `finished`를 기다리며, 이전 작업의 결과는 취소 신호로 무효화합니다.
- 시작 속성 제거와 애니메이션 조회의 순서를 맞추고, 끝없는 애니메이션은 완료 조건에서 제외합니다.
- `preventUnmountOnClose()`는 닫기를 취소하지 않고 완료를 외부에 맡기며, `actionsRef.unmount()`가 그 마운트 단계를 끝냅니다.
- 종료 액션은 중복 완료와 열린 팝업의 잘못된 제거를 막고, 실제 DOM 유지 여부는 포털의 `keepMounted`까지 함께 결정합니다.

제가 이 경로에서 중요하게 보는 점은 애니메이션이 스타일의 문제이면서 동시에 상태의 수명 문제라는 사실입니다. 닫기 요청을 받았다는 이유로 모든 정보를 바로 지울 수 없고, 오래된 완료 신호가 왔다고 현재 화면을 지울 수도 없습니다. Base UI는 의도, 존재, 전환 단계와 완료 권한을 나누어 이 시간을 관리합니다. 다음 부에서는 UI가 내보낸 클래스와 속성이 실제 CSS 규칙으로 이어지는 쪽으로 시선을 옮겨, Tailwind CSS가 소스를 읽고 스타일을 만들어 내는 과정을 살펴보겠습니다.

