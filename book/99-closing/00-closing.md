# 맺으며

> 기준 버전: Zustand 5.0.15, React Hook Form 7.90.0, TanStack Query 5.104.4, Tailwind CSS 4.3.3

이 책은 네 라이브러리를 각각 하나의 부로 나눠 다뤘다. 마지막 장에서는 부를 가로질러 다시 본다. 세 런타임 라이브러리가 같은 구조를 어디까지 공유하고 어디서 갈라지는지, 빌드 도구인 Tailwind CSS는 무엇이 다른지, 그리고 처음 보는 라이브러리의 소스를 읽을 때 이 책의 방법을 어떻게 옮겨 쓸 수 있는지 정리한다.

## 세 라이브러리의 구독 구조

0부 4장에서 만든 구독 모델은 세 가지 약속으로 이루어져 있었다. 상태는 React 바깥의 객체가 가진다. 그 객체는 구독(subscribe) 함수를 제공하고, 구독 함수는 해제 함수를 돌려준다. React 컴포넌트는 구독해 두었다가 알림을 받으면 다시 렌더링한다. Zustand, React Hook Form, TanStack Query는 모두 이 세 약속을 따른다. 차이는 누가 상태를 갖는지, 알림을 얼마나 잘게 나누는지, React에 어떻게 연결하는지에 있다.

### 상태를 가진 객체

Zustand에서 상태를 가진 객체는 store 하나다. [`src/vanilla.ts`](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L60-L97)의 `createStoreImpl`은 클로저 안에 `state`와 `listeners` 집합을 두고, `setState`가 바뀐 값을 만들 때마다 모든 리스너를 호출한다. 리스너가 받는 것은 다음 상태와 이전 상태 전체다. 어떤 부분이 바뀌었는지 가려내는 일은 store가 아니라 selector를 쓰는 쪽의 책임이다.

React Hook Form에서는 폼마다 control 객체가 상태를 가진다. 알림 통로는 [`src/utils/createSubject.ts`](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/createSubject.ts#L17-L61)의 subject다. Zustand의 리스너 집합과 거의 같지만, 순회 중에 구독이 해제되면 집합을 복사해서 진행 중인 순회를 보호하는 처리가 들어 있다. control은 이 subject를 통해 "어떤 필드에서 무엇이 바뀌었는지"를 담은 부분 상태를 보낸다. [`createFormControl.ts`의 `_subscribe`](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1689-L1720)는 그 알림을 받아 두 번 거른다. 먼저 `shouldSubscribeByName`으로 구독한 필드 이름과 맞는지 보고, 다음으로 `shouldRenderFormState`로 구독자가 읽은 formState 속성이 바뀌었는지 본다.

TanStack Query에서는 상태를 가진 객체가 여러 층으로 나뉜다. QueryCache가 Query들을 갖고, 각 Query가 서버 데이터와 요청 상태를 가지며, 컴포넌트는 Query에 직접 구독하지 않고 QueryObserver를 거친다. 이 객체들은 모두 [`subscribable.ts`](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/subscribable.ts#L6-L62)의 `Subscribable`을 상속한다. 이 기반 클래스는 리스너 집합과 `hasListeners`, 그리고 첫 구독과 마지막 해제 시점에 불리는 `onSubscribe`/`onUnsubscribe` 훅만 제공한다. 3부에서 보았듯 QueryObserver는 이 훅으로 첫 구독자가 생기면 Query에 붙고 요청을 시작하며, 마지막 구독자가 떠나면 Query에서 떨어진다. 그러면 Query는 관찰자가 없는 상태가 되어 `gcTime` 뒤에 정리될 수 있다.

| | Zustand | React Hook Form | TanStack Query |
|---|---|---|---|
| 상태를 가진 객체 | store | control | QueryCache, Query, QueryObserver |
| 알림이 담는 것 | 다음 상태, 이전 상태 전체 | 바뀐 부분과 필드 이름 | 관찰자가 계산한 결과 |
| 알림을 거르는 곳 | 구독하는 쪽의 selector | control의 이름 필터와 읽은 속성 추적 | QueryObserver의 결과 비교와 속성 추적 |
| 구독자 수가 의미를 갖는가 | 갖지 않는다 | 갖지 않는다 | 갖는다(요청 시작, 캐시 정리) |

마지막 줄이 세 라이브러리의 성격 차이를 가장 잘 보여 준다. Zustand store와 React Hook Form control은 구독자가 없어도 상태를 그대로 유지한다. TanStack Query에서는 구독자가 있다는 사실 자체가 "이 데이터를 화면에서 쓰고 있다"는 신호다. 서버 상태는 클라이언트가 소유하지 않으므로, 쓰는 사람이 없으면 버려도 다시 가져올 수 있다.

### 읽은 것만 구독하기

세 라이브러리는 불필요한 리렌더를 줄이는 방식도 다르다.

- Zustand는 selector를 명시적으로 받는다. 컴포넌트가 무엇에 의존하는지 사용자가 함수로 적고, React가 그 결과를 `Object.is`로 비교한다. 결과가 새 객체면 매번 다르다고 판단하므로 `useShallow`가 필요했다.
- React Hook Form은 Proxy로 formState를 감싸고, 컴포넌트가 실제로 읽은 속성만 기록한다. `errors`를 읽지 않은 컴포넌트는 에러가 바뀌어도 다시 렌더링하지 않는다.
- TanStack Query도 결과 객체의 접근을 추적한다(`trackResult`). `notifyOnChangeProps`를 주지 않으면 컴포넌트가 읽은 속성이 바뀔 때만 알린다.

명시적 selector와 접근 추적은 서로 장단점이 있다. selector는 코드만 읽어도 의존성이 드러나지만 사용자가 직접 써야 한다. 접근 추적은 사용자가 아무것도 하지 않아도 되지만, 렌더 중에 읽지 않고 이벤트 핸들러에서만 읽은 속성은 추적되지 않는다는 점을 알아야 한다.

### React에 연결하는 방법

Zustand와 TanStack Query는 `useSyncExternalStore`로 연결한다. Zustand의 [`useStore`](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/react.ts#L30-L34)는 store의 `subscribe`, selector를 적용한 `getState`, 서버 스냅샷용 `getInitialState`를 그대로 넘긴다. TanStack Query의 [`useBaseQuery`](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/react-query/src/useBaseQuery.ts#L104-L125)는 observer를 구독하되 `notifyManager.batchCalls`로 알림을 묶고, 구독 직후 `observer.updateResult()`를 호출해 observer를 만든 뒤 구독하기 전까지 놓친 변경을 반영한다.

React Hook Form 7.90.0은 `useSyncExternalStore`를 쓰지 않는다. [`useForm`](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useForm.ts#L120-L145)은 `useIsomorphicLayoutEffect` 안에서 `control._subscribe`로 구독하고, 알림이 오면 `useState`로 만든 formState를 갱신한다. 0부 4장에서 `useEffect`와 `useState`로 만든 단순한 연결 방식과 같은 계열이다. 이 방식은 동시성 렌더링 중에 외부 상태가 바뀌면 화면 일부가 서로 다른 값을 보여 주는 문제(tearing)를 원칙적으로는 막지 못한다. 대신 입력값은 DOM이 갖고, React 상태로는 formState처럼 화면에 필요한 요약만 옮긴다. 그래서 외부 상태가 렌더링 도중에 바뀌는 빈도 자체가 낮다. 비제어 입력을 중심에 둔 설계와 연결 방식이 서로 맞물려 있는 셈이다.

## 런타임 라이브러리와 빌드 도구

Tailwind CSS는 앞의 세 라이브러리와 문제를 푸는 시점이 다르다. 세 런타임 라이브러리는 브라우저에서 사용자의 입력이나 서버 응답에 반응한다. Tailwind CSS는 빌드할 때 소스 텍스트를 읽고 CSS를 만들어 낸 뒤 할 일을 마친다. 4부에서 만든 미니 컴파일러에는 구독도, 리렌더도, 시간에 따른 상태도 없다. 입력이 같으면 출력이 같은 함수에 가깝다.

그래서 설계의 관심사도 달라진다.

- 런타임 라이브러리는 "언제 다시 계산하고 누구에게 알릴까"를 고민한다. 4부의 컴파일러는 "무엇을 후보로 볼까, 그중 무엇이 유효할까"를 고민한다. 스캐너는 넉넉하게 후보를 모으고, 컴파일러는 디자인 시스템에 등록된 유틸리티와 variant로 해석되지 않는 후보를 조용히 버린다.
- 런타임 라이브러리의 비용은 사용자의 기기에서 매번 치른다. 빌드 도구의 비용은 개발자의 기기와 CI에서 치른다. Tailwind CSS v4가 소스 스캔을 Rust로 만든 Oxide 엔진에 맡긴 이유도 여기에 있다. 큰 저장소의 모든 파일을 반복해서 읽는 일이 빌드 시간의 대부분을 차지하기 때문이다.
- 그럼에도 공통점이 있다. 4부의 디자인 시스템은 theme, 유틸리티, variant를 등록하는 레지스트리이고, 컴파일 과정은 후보 파싱, 유틸리티 적용, variant 적용, 정렬이라는 작은 단계의 파이프라인이다. 1부의 미들웨어가 `set`을 감싸 기능을 덧붙였듯, variant는 생성된 규칙을 감싸 조건을 덧붙인다. 감싸서 합성한다는 생각은 런타임과 빌드 시점을 가리지 않는다.

4부의 원본은 [`packages/tailwindcss/src/compile.ts`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/compile.ts)에서 시작해 [`candidate.ts`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/candidate.ts), [`utilities.ts`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/utilities.ts), [`variants.ts`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/variants.ts)로 이어진다. 처음 읽는다면 이 순서를 권한다.

## 처음 보는 라이브러리의 소스를 읽는 순서

이 책에서 반복한 방법을 다른 라이브러리에 옮기면 다음 순서가 된다.

1. **동작 하나를 고른다.** "라이브러리 전체"가 아니라 "selector가 같은 값을 돌려주면 다시 렌더링하지 않는다"처럼 관찰할 수 있는 동작 하나를 정한다.
2. **기준 버전을 고정한다.** 릴리스 태그와 커밋을 적고, 그 커밋을 받아 둔다. 기본 브랜치를 읽으면 내일 다른 코드를 읽게 된다.
3. **공개 진입점에서 시작한다.** `package.json`의 `exports`와 `src/index.ts`에서 내보내는 이름을 보고, 고른 동작과 관련된 함수 하나를 따라 들어간다.
4. **테스트로 동작을 확인한다.** 원본 저장소의 테스트에서 같은 동작을 다루는 사례를 찾는다. 테스트 이름은 그 동작이 왜 필요한지를 가장 짧게 설명한 문장인 경우가 많다.
5. **작게 다시 만든다.** 확인한 동작만 만족하는 구현을 테스트와 함께 쓴다. 원본에 있는 분기를 처음부터 다 따라 하지 않는다.
6. **원본에만 있는 분기를 하나씩 설명한다.** 각 분기가 어떤 입력에서 우리 구현을 깨뜨리는지 테스트로 재현할 수 있으면 그 분기를 이해한 것이다.
7. **하지 않은 것을 적는다.** 작은 구현과 원본의 차이를 목록으로 남긴다. 이 목록이 다음에 읽을 부분의 지도가 된다.

## 다루지 않은 것

이 책은 핵심 설계를 이해하는 데 필요한 범위만 다뤘다. 각 부에서 원본과의 차이를 장마다 정리했고, 큰 덩어리로 다루지 않은 기능은 다음과 같다.

- Zustand: React Native와 같은 다른 렌더러 환경, 각 미들웨어의 모든 옵션.
- React Hook Form: `FormProvider`와 `useFormContext`를 이용한 컴포넌트 분리의 세부, 서버 컴포넌트용 진입점(`src/index.react-server.ts`), 정식 출시 전인 v8.
- TanStack Query: `useQueries`의 결합(`combine`), `streamedQuery`, React 외 다른 프레임워크 어댑터, persister 플러그인.
- Tailwind CSS: 플러그인 API와 v3 호환 계층, 업그레이드 도구(`@tailwindcss/upgrade`), IntelliSense용 API, Oxide 스캐너의 Rust 구현 자체.

이 목록의 항목도 앞의 순서로 읽을 수 있다. 동작 하나를 고르고, 기준 버전의 테스트에서 시작하면 된다.
