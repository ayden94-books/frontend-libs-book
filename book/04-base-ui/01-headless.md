# 1장. 모양을 빼고 나면 무엇이 남을까요

컴포넌트 라이브러리의 소스를 열면 먼저 색상이나 크기를 정하는 코드를 찾게 됩니다. Base UI의 다이얼로그를 처음 읽는다면 팝업을 가운데 놓는 스타일이 어디에 있는지부터 궁금할 수 있습니다. 그런데 `DialogTitle`에는 제목의 글자 크기가 없고, `DialogRoot`에는 화면을 감싸는 `div`조차 없었습니다. 대신 제목의 ID를 스토어에 넣고 다른 부분이 그 ID를 읽는 코드가 있었습니다.

모양을 빼고 나면 컴포넌트에는 무엇이 남을까요? 이 질문은 단순히 CSS 파일이 있는지 없는지를 묻는 것보다 큽니다. 제목과 본문을 어떤 태그로 만들지, 제목을 팝업과 어떻게 연결할지, 닫는 버튼이 누구의 상태를 바꿀지까지 생각해야 하기 때문입니다. Base UI는 외형을 고정하지 않지만, 이 관계까지 사용자에게 처음부터 만들라고 하지는 않습니다. 이 장에서는 패키지의 입구에서 출발해 다이얼로그의 제목 하나가 팝업의 이름이 되는 길을 따라가겠습니다.

> 이 책은 Base UI 1.9.0을 기준으로 합니다. 원본은 `mui/base-ui`의 태그 `v1.9.0`(`ad7ecda`)이며, 실습은 설치된 `@base-ui/react` 1.9.0을 사용합니다.

## index.ts에는 완성된 화면이 없습니다

**헤드리스(headless)**라는 말은 컴포넌트가 외형을 미리 정하지 않는다는 뜻으로 읽을 수 있습니다. 그렇다고 DOM을 전혀 만들지 않는다는 뜻은 아닙니다. 실제 패키지의 입구인 `packages/react/src/index.ts`를 열어 보면 우리가 이미 아는 컴포넌트 이름들이 나옵니다.

```ts
// =======================
// 예제 1.1: 여러 컴포넌트와 기반 기능을 함께 공개하는 입구 (packages/react/src/index.ts 9~21행)
// =======================
export * from './combobox';
export * from './context-menu';
export * from './csp-provider';
export * from './dialog';
export * from './direction-provider';
export * from './drawer';
export * from './field';
export * from './fieldset';
export * from './form';
export * from './input';
export * from './menu';
export * from './menubar';
export * from './merge-props';
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/index.ts#L9-L21)

이 파일은 구현하지 않고 다시 내보냅니다. 다이얼로그도 있고 입력도 있지만, `merge-props`처럼 컴포넌트가 아닌 기능도 같은 입구에서 공개됩니다. 파일 끝에는 `use-render`도 있습니다. 사용자가 완성된 부품을 가져다 쓸 수 있을 뿐 아니라, 같은 방식으로 자기 컴포넌트를 조합할 수 있는 도구도 함께 제공하는 구조입니다. 2장과 3장에서 이 두 경로를 자세히 읽겠습니다.

여기서 재수출 목록을 곧바로 패키지의 모든 import 경로라고 생각해서는 안 됩니다. 소스의 `index.ts`는 이름을 묶는 곳이고, `package.json`의 `exports`는 외부에서 어떤 주소로 들어올 수 있는지 정하는 곳입니다. 이 버전에는 `.`이 `./src/index.ts`를 가리키는 항목과, `./dialog`가 `./src/dialog/index.ts`를 가리키는 항목이 모두 있습니다. 그래서 같은 `Dialog`를 읽더라도 전체 패키지 입구에서 출발할 수도 있고 다이얼로그 전용 입구에서 출발할 수도 있습니다.

이 구별은 소스를 찾는 데 실용적입니다. 애플리케이션이 `@base-ui/react/dialog`를 import했다면 우선 `dialog/index.ts`를 보면 됩니다. 루트 `index.ts`에 구현이 없다고 다른 저장소에서 함수를 찾을 필요가 없습니다. 반대로 내부 파일 이름을 안다고 그 파일 경로가 모두 공개 API라고 가정할 수도 없습니다. 해당 버전의 `exports`에 어떤 경로가 들어 있는지 함께 확인해야 합니다.

실제 `exports`에는 `internals` 아래의 일부 경로도 명시되어 있습니다. 폴더 이름에 내부라는 말이 있다고 물리적으로 import가 불가능하다는 뜻은 아닙니다. 다만 경로가 열려 있다는 사실과 애플리케이션의 일상적인 조합 도구라는 판단은 구별할 필요가 있습니다. 이 책의 실습은 가능한 한 `dialog`, `use-render`, `merge-props`처럼 읽는 기능의 공개 입구를 사용합니다. 내부 함수의 분기를 직접 확인하는 경우에는 그 경계를 본문에 밝히겠습니다.

## 같은 저장소에 다른 패키지가 있습니다

다음으로 `packages/react/package.json`의 의존성을 보겠습니다. 패키지 경계를 확인하면 이후 소스에서 서로 다른 경로의 import가 나와도 길을 잃지 않습니다.

```json
// =======================
// 예제 1.2: 컴포넌트 패키지가 사용하는 기반 도구 (packages/react/package.json 130~136행)
// =======================
  "dependencies": {
    "@babel/runtime": "^7.29.7 || ^8.0.0",
    "@base-ui/utils": "workspace:*",
    "@floating-ui/react-dom": "^2.1.9",
    "@floating-ui/utils": "^0.2.12",
    "use-sync-external-store": "^1.7.0"
  },
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/package.json#L130-L136)

`@base-ui/utils`는 이 저장소의 `packages/utils`에서 만날 패키지입니다. `workspace:*`라는 표기는 저장소 안에서 그 패키지를 연결한다는 뜻이지, 모든 배포 버전의 utils를 사용한다는 뜻이 아닙니다. 이 책에 설치된 `@base-ui/react` 1.9.0의 의존성은 `@base-ui/utils` 0.5.0입니다. 같은 저장소의 같은 커밋을 읽더라도 두 패키지의 버전 숫자는 다릅니다.

이 분리는 뒤에서 중요한 역할을 합니다. 컴포넌트에 붙는 `useRenderElement`는 `packages/react/src/internals`에 있지만, ref를 합치는 훅이나 제어 값을 다루는 훅은 `packages/utils/src`에 있습니다. 스토어 역시 utils 쪽에 있습니다. 다이얼로그를 읽다가 utils로 이동하는 것은 주제에서 벗어나는 일이 아니라, 그 다이얼로그가 이미 의존하는 공통 기능을 읽는 일입니다.

Floating UI의 패키지 두 개도 보입니다. 다만 이 목록만 보고 팝업의 모든 코드가 외부 패키지 한 곳에 있다고 생각하면 안 됩니다. 뒤에서 볼 `DialogPopup`의 `FloatingFocusManager` import는 저장소 내부의 `floating-ui-react`를 가리킵니다. 외부의 위치 계산 관련 의존성과 저장소 안에 들어 있는 상호작용 코드를 구별해야 합니다. 이름이 비슷해도 실제 import 주소는 다른 경계를 알려 줍니다.

마지막의 `use-sync-external-store`는 앞의 부를 읽은 독자에게 익숙할 것입니다. 왜 UI 컴포넌트 패키지에 외부 스토어 연결 도구가 필요할까요? 아직 답을 모두 펼치지는 않겠지만, 다이얼로그의 여러 부분이 하나의 상태를 나눠 읽는다는 사실을 기억해 두면 좋습니다. 5장에서는 이 의존성이 스토어의 구독과 어떻게 만나는지 확인합니다. 컴포넌트 라이브러리라는 분류가 내부 상태 관리의 필요성을 없애지는 않습니다.

Base UI의 계보에 대해서는 저장소의 `README.md`가 소개하는 범위만 말하겠습니다. 그 문서는 Radix, Floating UI, Material UI를 만든 사람들에게서 나온, 접근 가능한 인터페이스를 위한 스타일 없는 컴포넌트 라이브러리라고 자신을 소개합니다. 이 소개만으로 세 프로젝트의 코드를 합쳤다거나 특정 프로젝트를 그대로 대체한다고 결론 내릴 수는 없습니다. 우리가 읽는 대상의 구조는 제작자의 경력보다 현재 파일의 연결에서 확인해야 합니다.

## Dialog라는 이름 아래에 아홉 부분이 모입니다

`dialog/index.ts`는 `index.parts`를 `Dialog`라는 이름으로 다시 내보냅니다. 그다음 파일을 열면 사용 코드의 점 표기법이 어디서 왔는지 알 수 있습니다.

```ts
// =======================
// 예제 1.3: Dialog의 부분들을 공개 이름으로 묶기 (packages/react/src/dialog/index.parts.ts 1~10행)
// =======================
export { DialogBackdrop as Backdrop } from './backdrop/DialogBackdrop';
export { DialogClose as Close } from './close/DialogClose';
export { DialogDescription as Description } from './description/DialogDescription';
export { DialogPopup as Popup } from './popup/DialogPopup';
export { DialogPortal as Portal } from './portal/DialogPortal';
export { DialogRoot as Root } from './root/DialogRoot';
export { DialogViewport as Viewport } from './viewport/DialogViewport';
export { DialogTitle as Title } from './title/DialogTitle';
export { DialogTrigger as Trigger } from './trigger/DialogTrigger';
export { createDialogHandle as createHandle, DialogHandle as Handle } from './store/DialogHandle';
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/dialog/index.parts.ts#L1-L10)

`Dialog.Title`은 거대한 `Dialog` 함수 안에 숨어 있는 조건 분기가 아닙니다. 자기 파일을 가진 `DialogTitle`을 `Title`이라는 이름으로 내보낸 것입니다. `Root`, `Trigger`, `Portal`, `Popup`도 마찬가지입니다. 사용자는 이 **부분(parts)**들을 JSX에서 조합해 화면을 만듭니다. 제목과 설명 사이에 레이아웃 요소를 넣거나, 닫기 버튼을 원하는 자리에 배치할 수 있는 이유가 여기에서 시작합니다.

여기서 공개 이름의 묶음과 실행 시점의 연결을 나누어 보겠습니다. `index.parts.ts`는 어떤 제목이 어떤 팝업에 속하는지 판단하지 않습니다. 모두 같은 `Dialog` 아래에 있다고 상태가 자동으로 하나가 되는 것도 아닙니다. 이 파일은 이름을 모을 뿐이고, 실제 소속은 렌더된 `Root`와 그 아래의 문맥이 정합니다. 같은 모듈에서 가져온 두 `Dialog.Root`가 서로 독립적으로 동작할 수 있어야 하기 때문입니다.

마지막 행의 `createHandle`과 `Handle`은 일반적인 시각 요소의 이름과 다릅니다. 다이얼로그의 연결이 언제나 한 DOM 부모 아래에 갇히지 않는다는 단서입니다. 이 장에서는 핸들의 구현을 읽지 않지만, 목록에 있다는 사실은 기억해 두겠습니다. 6장에서 트리거를 다룰 때 이 연결 방식이 다시 등장합니다. 지금 단계에서 모든 부분은 무조건 Root의 직접 자식이어야 한다고 적어 버리면 그 사용 형태를 설명할 수 없습니다.

부분을 공개하면 사용자에게 선택권이 생기는 대신, 라이브러리에는 새 일이 생깁니다. 각 부분이 서로를 직접 props로 받지 않아도 만나야 합니다. 팝업은 제목의 ID를 알아야 하고, 제목이 없어지면 그 관계도 정리되어야 합니다. 닫는 버튼은 어느 팝업의 상태를 바꿀지 알아야 합니다. 완성된 마크업을 한 함수 안에 두면 지역 변수로 이어질 수 있던 관계가, 파일과 컴포넌트 경계를 건너게 됩니다.

그래서 헤드리스의 자유도는 코드를 지우는 것만으로 얻어지지 않습니다. 고정된 JSX를 없앤 자리에, 부분들이 협력하는 통로가 필요합니다. 사용자에게 맡긴 것은 배치이고, 라이브러리가 유지해야 하는 것은 관계입니다. 이제 그 관계의 시작점인 `Root`로 이동해 보겠습니다.

## Root는 DOM의 부모보다 상태의 주인에 가깝습니다

`DialogRoot.tsx`의 실행 부분은 짧습니다. 주석부터 읽으면 이 컴포넌트가 만들지 않는 것을 먼저 알려 줍니다.

```tsx
// =======================
// 예제 1.4: 자체 HTML 요소 없이 부분들을 묶는 Root (packages/react/src/dialog/root/DialogRoot.tsx 10~20행)
// =======================
/**
 * Groups all parts of the dialog.
 * Doesn't render its own HTML element.
 *
 * Documentation: [Base UI Dialog](https://base-ui.com/react/components/dialog)
 */
export const DialogRoot = fastComponent(function DialogRoot<Payload>(
  props: DialogRoot.Props<Payload>,
) {
  return useRenderDialogRoot('dialog', props);
});
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/dialog/root/DialogRoot.tsx#L10-L20)

여기서 Root를 스타일링할 `div`를 기대하면 출발점부터 어긋납니다. Root는 부분을 묶지만 자체 HTML 요소를 렌더하지 않습니다. 시각적인 컨테이너가 필요하다면 `Popup`이나 사용자가 넣는 요소를 보아야 합니다. 실제 패키지를 렌더한 뒤 자식 요소의 DOM 부모를 확인하면 이 차이가 드러납니다.

```tsx
// =======================
// 예제 1.5: Root가 없는 것처럼 보이는 DOM
// labs/04-base-ui/01-headless/reading-headless.test.tsx
// =======================
  it('Root는 자식의 앞에 자체 DOM 래퍼를 만들지 않는다', () => {
    const view = render(
      <Dialog.Root>
        <section data-testid="content">내용</section>
      </Dialog.Root>,
    )

    expect(view.container.children).toHaveLength(1)
    expect(view.container.firstElementChild).toBe(view.getByTestId('content'))
  })
```

실험의 Root는 닫힌 초기 상태이며 별도 핸들도 받지 않습니다. 이 조건에서 컨테이너 바로 아래에 사용자 요소가 놓이는지 확인합니다. 이 결과를 팝업을 열었을 때 보조 요소가 하나도 생기지 않는다는 주장으로 넓히지는 않습니다. 자체 DOM 래퍼를 만들지 않는다는 사실과, 하위 상호작용 컴포넌트가 어떤 요소를 만드는지는 다른 문제입니다.

그렇다면 DOM에 보이지 않는 Root는 무엇을 할까요? 위 함수가 호출한 `useRenderDialogRoot`를 보면 스토어를 만들고, 제어 값과 콜백을 연결하고, 열린 상태와 마운트 상태를 읽습니다. 그 뒤 반환하는 JSX의 바깥에는 문맥 제공자가 있습니다.

```tsx
// =======================
// 예제 1.6: 스토어를 같은 Root의 부분들에게 전달하기 (packages/react/src/dialog/root/useRenderDialogRoot.tsx 94~106행)
// =======================
  return (
    <DialogRootContext.Provider value={store as DialogStore<unknown>}>
      {handle && <PopupHandleAttachment handle={handle} store={store} />}
      {shouldRenderInteractions && (
        <DialogInteractions
          store={store}
          parentContext={parentStore?.context}
          isDrawer={isDrawer}
        />
      )}
      {typeof children === 'function' ? children({ payload }) : children}
    </DialogRootContext.Provider>
  );
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/dialog/root/useRenderDialogRoot.tsx#L94-L106)

제공하는 값은 `open`이라는 불리언이 아니라 스토어 객체입니다. 자식은 그 스토어에서 필요한 상태를 읽거나 메서드를 호출할 수 있습니다. 1부에서 상태와 구독 통로를 함께 가진 객체를 보았던 것처럼, 이곳에서도 문맥은 단순한 값 전달 이상의 연결점을 운반합니다. 다만 문맥 제공과 스토어 구독을 같은 일로 묶지는 않겠습니다. 어떤 스토어를 쓸지 찾는 것과, 그 안에서 어떤 변화에 반응할지 정하는 것은 별개입니다.

`children`을 처리하는 마지막 줄도 눈여겨볼 만합니다. 보통 React 노드를 그대로 넣지만, 함수라면 현재 `payload`를 가진 객체를 전달합니다. 따라서 여기의 자식 함수와 2장에서 볼 `render` 함수는 서로 다른 입력 계약입니다. 둘 다 함수를 전달한다는 외형만 보고 같은 기능이라 부르면 인자를 잘못 이해하게 됩니다. 한쪽은 활성 트리거의 내용과 관련된 연결이고, 다른 쪽은 최종 요소와 속성의 조합입니다.

또 `DialogInteractions`는 항상 렌더되지 않습니다. 같은 파일의 바로 앞에서 `open`, `mounted`, `handle`을 보고 필요 여부를 정합니다. Root가 어떤 시점에 어떤 연결을 준비하는지는 나중 장의 주제이지만, 이 조건은 Root가 단순한 문맥 래퍼만은 아니라는 사실을 보여 줍니다. 상태를 소유하고 상호작용의 수명을 연결하는 자리이기도 합니다.

## 문맥이 없으면 빈 다이얼로그를 만들어 주지 않습니다

부분들이 스토어를 찾는 함수는 별도 파일에 있습니다. 기본값과 실패 분기를 함께 읽어 보겠습니다.

```ts
// =======================
// 예제 1.7: 필수 문맥과 선택적 문맥을 구분하는 훅 (packages/react/src/dialog/root/DialogRootContext.ts 5~19행)
// =======================
export const DialogRootContext = React.createContext<DialogStore<unknown> | undefined>(undefined);

export function useDialogRootContext(optional?: false): DialogStore<unknown>;
export function useDialogRootContext(optional: true): DialogStore<unknown> | undefined;
export function useDialogRootContext(optional?: boolean) {
  const store = React.useContext(DialogRootContext);

  if (!optional && store === undefined) {
    throw new Error(
      'Base UI: DialogRootContext is missing. Dialog parts must be placed within <Dialog.Root>.',
    );
  }

  return store;
}
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/dialog/root/DialogRootContext.ts#L5-L19)

기본 문맥 값은 가짜 스토어가 아니라 `undefined`입니다. 제목이 Root 밖에 놓였는데 조용히 독립된 스토어를 만들어 버리면 어떻게 될까요? 제목 자체는 렌더되더라도 팝업이 읽는 스토어에는 제목 ID가 들어가지 않습니다. 겉으로는 글자가 보이니 오류를 알아채기 어려워집니다. 이 코드는 그런 상태를 정상적인 조합처럼 이어 가지 않고, 소속이 없다는 사실을 호출 지점에서 드러냅니다.

타입의 오버로드도 그 계약을 따라갑니다. 인자를 생략하거나 `false`를 주면 스토어를 얻는다고 약속합니다. 실제 스토어가 없으면 반환하기 전에 오류가 납니다. 반면 `true`를 주는 호출은 `undefined`를 받을 가능성을 타입에 남깁니다. 같은 문맥을 읽어도 어떤 호출자는 소속을 요구하고, 어떤 호출자는 소속이 있는지 탐색할 수 있게 나누었습니다.

선택적 읽기의 실제 호출자는 앞에서 본 `useRenderDialogRoot`입니다. 그 함수는 자신의 제공자를 만들기 전에 `useDialogRootContext(true)`로 부모의 스토어가 있는지 확인합니다. 가장 바깥 Root라면 없어도 정상이고, 다른 Root 안에 있다면 중첩 관계를 읽을 수 있습니다. 자기 부분에게는 필수인 문맥이 자기 부모를 찾을 때는 선택적인 것입니다. 같은 함수를 무조건 필수나 무조건 선택적으로 만들지 않은 이유가 이 두 호출자에 있습니다.

실습에서는 `Dialog.Title`을 Root 밖에 렌더해 오류를 확인합니다. 오류 문구 전체를 고정하려는 목적이 아니라, 잘못된 소속을 조용히 허용하지 않는다는 동작을 확인하기 위해서입니다. 제목의 글자가 보이는지만 검사했다면 이 경계를 놓쳤을 것입니다. 헤드리스의 테스트는 모양 대신 이렇게 연결의 존재와 부재를 관찰하는 경우가 많습니다.

또한 문맥은 DOM의 직접 부모를 검사하는 함수가 아닙니다. `Title`과 `Root` 사이에 사용자의 `section`이나 별도 컴포넌트가 있어도 React 트리의 연결이 유지되면 같은 제공자를 찾습니다. 실제 실험에서도 제목과 설명을 `section` 안에 두겠습니다. 부분을 조합하는 자유가 정확히 어느 관계에서 나오는지 확인하는 데 이 한 겹이 도움이 됩니다.

## 제목은 글자보다 먼저 ID를 등록합니다

이제 `DialogTitle.tsx`를 읽겠습니다. 제목 요소를 만드는 코드 앞에 스토어에 값을 연결하는 줄이 있습니다.

```tsx
// =======================
// 예제 1.8: 제목의 ID를 공유한 뒤 요소를 렌더하기 (packages/react/src/dialog/title/DialogTitle.tsx 14~30행)
// =======================
export const DialogTitle = React.forwardRef(function DialogTitle(
  componentProps: DialogTitle.Props,
  forwardedRef: React.ForwardedRef<HTMLHeadingElement>,
) {
  const { render, className, style, id: idProp, ...elementProps } = componentProps;

  const store = useDialogRootContext();

  const id = useBaseUiId(idProp);

  store.useSyncedValueWithCleanup('titleElementId', id);

  return useRenderElement('h2', componentProps, {
    ref: forwardedRef,
    props: [{ id }, elementProps],
  });
});
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/dialog/title/DialogTitle.tsx#L14-L30)

처음 줄에서 `render`, `className`, `style`, `id`를 나머지 속성과 분리합니다. 이것은 나머지만 DOM에 전달하고 이 네 속성은 버린다는 뜻이 아닙니다. 마지막에 `componentProps` 전체를 `useRenderElement`에 넘깁니다. 특별한 해석이 필요한 속성과 보통 요소 속성을 별도 통로로 전달하는 것입니다. 특히 함수일 수도 있는 `className`을 그대로 DOM에 펼치면 안 되므로, 렌더 유틸리티가 처리할 수 있도록 남겨 둡니다.

다음으로 문맥에서 스토어를 찾고 제목의 ID를 얻습니다. 그 ID를 `titleElementId`라는 키에 연결합니다. 이 장에서 등록 훅의 내부를 모두 읽지는 않겠습니다. 지금 확인할 것은 제목이 자신의 ID를 오직 자기 요소의 속성으로만 쓰지 않는다는 점입니다. 다른 부분이 읽을 수 있는 상태에도 함께 전달합니다. 5장에서 스토어를 다룰 때 이 공유가 어떤 알림으로 이어지는지 다시 볼 수 있습니다.

마지막 기본 태그는 `h2`입니다. 헤드리스라고 태그를 정하지 않는 것은 아닙니다. 사용자가 별도 렌더를 지정하지 않았을 때 쓸 의미 있는 출발점을 정해 놓았습니다. 제목에 어떤 크기와 색을 줄지는 없지만 제목이라는 역할을 표현하는 HTML은 있습니다. 그래서 기본 브라우저 스타일로 글자가 크게 보일 수 있다는 사실과, 라이브러리가 디자인 시스템의 제목 스타일을 제공한다는 주장은 다릅니다.

`DialogDescription`도 같은 구조로 읽을 수 있습니다. 문맥을 찾고 ID를 얻은 뒤 `descriptionElementId`에 연결하며, 기본 태그는 `p`입니다. 두 파일의 비슷한 모양은 무의미한 중복이라기보다 각 부분이 어떤 관계를 소유하는지 보여 줍니다. 제목 ID와 설명 ID는 팝업에서 서로 다른 접근성 속성에 들어가기 때문에, 하나의 임의 문자열로 합쳐 둘 수 없습니다.

이 지점에서 데이터의 흐름은 아래로만 가지 않습니다. Root가 스토어를 아래에 제공하고, 제목은 그 스토어에 자신의 ID를 연결하며, 팝업은 다시 그 값을 읽습니다. React의 props는 부모에서 자식으로 흐르지만, 공유 객체를 통한 협력은 형제 사이의 관계를 표현할 수 있습니다. 앞의 부에서 구독을 읽었던 이유가 여기에서도 유용해집니다. 눈앞의 제목 하나를 이해하려면 값의 쓰기와 읽기를 함께 찾아야 합니다.

## Popup은 다른 부분의 정보를 받아 의미를 완성합니다

`DialogPopup`을 열면 먼저 여러 `store.useState` 호출이 보입니다. 그중에는 `titleElementId`와 `descriptionElementId`가 있습니다. 팝업이 제목 요소를 직접 찾아 DOM을 탐색하는 대신, 제목이 등록한 값을 읽는 구조입니다. 이어지는 렌더 속성에서 두 값의 용도를 확인할 수 있습니다.

```tsx
// =======================
// 예제 1.9: 제목과 설명을 팝업의 접근성 속성으로 연결하기 (packages/react/src/dialog/popup/DialogPopup.tsx 71~81행)
// =======================
  const element = useRenderElement('div', componentProps, {
    state,
    props: [
      rootPopupProps,
      {
        id: floatingId,
        'aria-labelledby': titleElementId,
        'aria-describedby': descriptionElementId,
        role,
        ...FOCUSABLE_POPUP_PROPS,
        hidden: !mounted,
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/dialog/popup/DialogPopup.tsx#L71-L81)

팝업은 자기 ID뿐 아니라 제목과 설명을 가리키는 속성을 가집니다. 제목을 어디에 배치했는지보다, 같은 Root의 제목이 어떤 ID를 공유했는지가 중요합니다. 이 관계가 있어야 사용자에게 보이는 제목과 보조 기술이 읽는 팝업의 이름을 연결할 수 있습니다. 글자가 화면에 있다는 사실만으로는 두 요소 사이의 의미 관계가 자동으로 생기지 않습니다.

`role` 역시 이 자리에서 붙습니다. Root의 동작 모드에서 정한 역할을 받아 최종 요소로 옮기는 것입니다. 같은 렌더 유틸리티를 사용한다고 모든 팝업의 역할이 같아지는 것은 아닙니다. 일반 다이얼로그인지 경고 다이얼로그인지 같은 의미는 상위 코드가 정하고, 이 부분은 전달받은 값을 요소에 연결합니다. 공통화하는 층과 의미를 결정하는 층을 나누어 읽으면 재사용의 경계가 보입니다.

또 `hidden`은 단순히 `!open`이 아니라 `!mounted`입니다. 처음 볼 때는 둘이 같은 값처럼 느껴질 수 있지만, 닫힘 전환 중에는 열림 상태와 DOM 유지 상태를 나눌 필요가 있습니다. 이 장에서는 그 전환을 구현하지 않고, 팝업이 별도의 상태를 읽는다는 사실만 확인하겠습니다. 9장에서 이 구분이 왜 종료 애니메이션의 조건이 되는지 연결합니다.

실제 패키지를 사용하면 제목과 설명 사이의 관계를 다음처럼 확인할 수 있습니다. 테스트는 색이나 좌표 대신 역할과 접근 가능한 이름으로 팝업을 찾습니다.

```tsx
// =======================
// 예제 1.10: 배치를 바꾸어도 유지되는 제목과 설명의 관계
// labs/04-base-ui/01-headless/reading-headless.test.tsx
// =======================
  it('Title과 Description은 같은 Root의 Popup에 이름과 설명을 연결한다', () => {
    const view = render(
      <Dialog.Root defaultOpen modal={false}>
        <Dialog.Portal>
          <Dialog.Popup initialFocus={false} finalFocus={false}>
            <section>
              <Dialog.Title id="settings-title">설정</Dialog.Title>
              <Dialog.Description id="settings-description">표시 방법을 고릅니다</Dialog.Description>
            </section>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>,
    )

    const popup = view.getByRole('dialog', { name: '설정' })
    expect(popup.getAttribute('aria-labelledby')).toBe('settings-title')
    expect(popup.getAttribute('aria-describedby')).toBe('settings-description')
    expect(view.getByRole('heading').tagName).toBe('H2')
    expect(view.getByRole('heading').className).toBe('')
  })
```

포커스 이동은 이 실험의 질문이 아니므로 해당 옵션을 꺼 두었습니다. `Portal`을 사용해 팝업을 렌더하면서도 제목과 팝업이 같은 문맥을 사용하는지 확인합니다. 제목에는 사용자 클래스가 없고 Base UI도 자체 클래스 이름을 더하지 않았습니다. 하지만 제목의 HTML 태그와 팝업을 가리키는 관계는 남아 있습니다. 외형을 비워 두었다는 말과 동작을 비워 두었다는 말이 다른 이유가 이 결과에 드러납니다.

실습 파일에는 Root 두 개를 동시에 렌더하는 경우도 있습니다. 각 팝업의 이름이 자기 제목을 가리키는지 따로 확인합니다. 하나의 제목이 정상적으로 연결되는 것만으로는 저장소가 전역에 하나 있는 잘못된 구현도 통과할 수 있습니다. 둘을 나란히 놓으면 같은 모듈에서 가져온 부분이라도 인스턴스별 소속이 분리되는지 확인할 수 있습니다. 1부에서 스토어를 어디서 만드는지가 전역 여부를 결정한다고 했던 질문이 여기에서도 다시 쓰입니다.

## 스타일을 맡긴다는 것은 행동까지 포기하는 일이 아닙니다

제목은 비교적 정적인 부분이었습니다. 닫기 버튼을 읽으면 행동과 외형의 분리가 더 분명해집니다. `DialogClose`는 문맥에서 스토어를 얻고, `open`을 읽고, 버튼의 동작을 준비한 뒤 클릭 핸들러를 만듭니다.

```tsx
// =======================
// 예제 1.11: 닫기 동작을 정한 뒤 렌더 방식을 맡기는 버튼 (packages/react/src/dialog/close/DialogClose.tsx 37~49행)
// =======================
  const state: DialogCloseState = { disabled };

  function handleClick(event: React.MouseEvent) {
    if (open) {
      store.setOpen(false, createChangeEventDetails(REASONS.closePress, event.nativeEvent));
    }
  }

  return useRenderElement('button', componentProps, {
    state,
    ref: [forwardedRef, buttonRef],
    props: [{ onClick: handleClick }, elementProps, getButtonProps],
  });
```

[원본 보기](https://github.com/mui/base-ui/blob/ad7ecda5296b0295b41a51ecb01fce6204acd099/packages/react/src/dialog/close/DialogClose.tsx#L37-L49)

닫기 버튼은 배경색을 정하지 않지만, 열려 있을 때 닫기 요청을 한다는 행동은 정합니다. 요청에는 `closePress`라는 이유와 원래 이벤트가 함께 들어갑니다. 그다음 최종 요소를 만드는 책임은 `useRenderElement`에 넘깁니다. 같은 함수에 내부 핸들러, 사용자의 요소 속성, 버튼 속성 getter가 함께 전달됩니다. 각 통로에 든 `onClick`을 그냥 객체 펼치기로 덮어쓰면 내부 닫기나 사용자 동작 중 하나를 잃을 수 있습니다.

ref도 하나가 아닙니다. 사용자가 넘긴 ref와 버튼 로직이 사용하는 ref를 배열에 담습니다. 두 쪽 모두 같은 실제 요소를 알아야 합니다. 이 배열을 하나의 ref로 연결하는 일은 렌더 유틸리티가 맡습니다. 그래서 헤드리스 컴포넌트를 읽을 때는 태그가 무엇인지에 더해 어떤 속성과 참조가 그 태그에 도착해야 하는지 물어야 합니다. 태그를 바꿀 수 있는 자유와 연결을 유지하는 책임이 같은 위치에서 만납니다.

`disabled` 역시 두 용도로 이어집니다. 버튼 행동을 준비할 때 쓰이고, 렌더에 넘기는 상태에도 들어갑니다. 하나는 입력을 어떻게 처리할지의 문제이고 다른 하나는 상태를 사용자 스타일에 어떻게 드러낼지의 문제입니다. 4장에서는 이 상태가 `data-*`와 클래스 함수로 전달되는 과정을 읽습니다. 같은 값이 행동과 표현의 공통 근거가 되면 사용자가 별도 불리언을 만들어 두 세계를 억지로 맞출 필요가 줄어듭니다.

물론 태그를 바꾼다고 원래 태그의 모든 브라우저 동작이 따라오는 것은 아닙니다. `DialogClose`가 `nativeButton`이라는 입력을 받고 `useButton`에 넘기는 것도 그 구별의 흔적입니다. 이 부는 모든 버튼 동작을 다시 구현하지 않지만, 외형의 자유를 무제한 의미 보존과 혼동하지 않겠습니다. 사용자 정의 컴포넌트가 받은 속성과 ref를 실제 요소로 전달하는지에 따라 조합의 결과도 달라집니다.

여기까지 읽으면 왜 CSS 없이도 코드가 많아지는지 이해할 수 있습니다. 고정된 화면을 만들 때는 한 함수 안에서 자연스럽게 연결되던 제목, 이벤트, DOM 참조가 여러 부분으로 흩어집니다. Base UI는 그 흩어진 관계를 문맥과 스토어, 속성 병합과 렌더 도구로 다시 잇습니다. 사용자가 자유롭게 고르는 부분이 늘어날수록, 라이브러리가 명확하게 약속해야 할 경계도 늘어나는 것입니다.

## 정리하면

- 루트 재수출과 패키지의 `exports`는 다른 목록입니다. 사용한 import 경로에서 해당 부분의 구현으로 내려갑니다.
- `Dialog`는 부분들의 공개 이름을 묶고, 실행 중의 소속은 Root와 문맥이 정합니다.
- Root는 자체 HTML 래퍼 없이 스토어를 제공하며, 부분은 같은 스토어를 통해 관계를 공유합니다.
- 제목과 설명은 ID를 등록하고, 팝업은 그 값을 읽어 접근성 속성으로 연결합니다.
- 외형은 사용자가 정하지만, 의미 있는 기본 태그와 상태, 이벤트, ref의 연결은 라이브러리 구현에 남습니다.

제가 이 경로에서 중요하게 보는 점은 자유로운 조합이 책임의 부재에서 나오지 않는다는 사실입니다. 제목을 어디에 놓을지는 열어 두었지만, 어떤 팝업의 제목인지는 분명히 정해야 합니다. 하나의 완성된 마크업 대신 작은 부분을 내보내려면, 그 부분들이 함께 지킬 관계부터 설계해야 합니다. 파일이 나뉘어 있다는 사실보다 그 사이를 어떤 값이 오가는지가 더 중요했습니다.

다음 장에서는 여러 부분이 마지막에 호출한 `useRenderElement`를 읽겠습니다. 사용자가 `render`에 요소를 주었을 때와 함수를 주었을 때, 무엇을 자동으로 합치고 무엇을 사용자에게 맡기는지 확인해 보겠습니다.
