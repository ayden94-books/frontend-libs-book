# 프론트엔드 라이브러리 소스 코드로 배우는 설계와 구현

Zustand부터 Tailwind CSS까지, 코드에 담긴 선택과 이유

이 책은 Zustand, React Hook Form, TanStack Query, Base UI, Tailwind CSS의 특정 버전 소스를 따라 읽으며, 그 코드가 왜 그렇게 생겼고 무엇을 배울 수 있는지 살펴본다. 각 장의 주장은 실제 패키지를 실행하는 테스트로 확인한다.

## 기준 버전

이 책은 항상 아래 버전을 기준으로 한다. 본문의 원본 링크는 모두 해당 릴리스 태그의 커밋을 가리킨다.

| 부 | 라이브러리 | 릴리스 태그 | 커밋 |
|---|---|---|---|
| 1부 | Zustand 5.0.15 | `v5.0.15` | `2115efb` |
| 2부 | React Hook Form 7.90.0 | `v7.90.0` | `8ac7cc0` |
| 3부 | TanStack Query 5.104.4 | `@tanstack/react-query@5.104.4` | `1219972` |
| 4부 | Base UI 1.9.0 | `v1.9.0` | `ad7ecda` |
| 5부 | Tailwind CSS 4.3.3 | `v4.3.3` | `c2b24dd` |

## 시작하기

```sh
npm install
npm run sources      # 기준 태그의 원본 소스를 sources/ 아래에 받는다
npm test             # 모든 실습 테스트
npm run typecheck
npm run check:links  # 본문 링크가 기준 커밋과 실제 파일을 가리키는지 검사
```

## 목차

<!-- TOC -->

- [0부. 매일 쓰던 함수의 안쪽](book/00-introduction/00-overview.md)
  - [1장. 사용하던 함수에 질문을 던지기](book/00-introduction/01-why-build.md)
  - [2장. 같은 두 줄에서 시작하기](book/00-introduction/02-versions-and-reading.md)
  - [3장. 읽는 코드와 실행하는 코드 사이](book/00-introduction/03-lab-setup.md)
  - [4장. 값이 바뀌었다는 것을 누가 알려 줄까요](book/00-introduction/04-subscription-model.md)
- [1부. Zustand: 작은 스토어의 결정들](book/01-zustand/00-overview.md)
  - [1장. 전역은 어디에서 생길까요](book/01-zustand/01-global-state.md)
  - [2장. 100줄짜리 파일 하나](book/01-zustand/02-vanilla-store.md)
  - [3장. 스토어와 리액트 사이의 세 인자](book/01-zustand/03-react-binding.md)
  - [4장. 같은 값을 골랐는데 왜 계속 바뀔까요](book/01-zustand/04-selectors.md)
  - [5장. 같은 스토어를 공유하면 안 되는 사람들](book/01-zustand/05-global-state-pitfalls.md)
  - [6장. 미들웨어를 실행하는 엔진은 어디 있을까요](book/01-zustand/06-middleware-principle.md)
  - [7장. 네 미들웨어가 바꾸는 네 통로](book/01-zustand/07-reading-middlewares.md)
  - [8장. 함수가 바꾼 API를 타입에 남기는 법](book/01-zustand/08-middleware-types.md)
  - [9장. 저장된 문자열이 다시 상태가 되기까지](book/01-zustand/09-persist.md)
  - [10장. 복원이 끝났다는 것은 언제일까요](book/01-zustand/10-hydration-and-ssr.md)
- [2부. 입력값의 주인과 화면의 구독자](book/02-react-hook-form/00-overview.md)
  - [1장. 한 글자가 폼 전체의 일이 되기까지](book/02-react-hook-form/01-why-forms-are-hard.md)
  - [2장. 폼은 리액트 바깥에서도 살아 있습니다](book/02-react-hook-form/02-form-core.md)
  - [3장. 중첩 필드 1: 이름 하나가 배열을 만듭니다](book/02-react-hook-form/03-nested-paths.md)
  - [4장. register가 돌려주는 것은 이벤트만이 아닙니다](book/02-react-hook-form/04-register-uncontrolled.md)
  - [5장. 원래 값으로 돌아왔는데 만진 흔적은 남습니다](book/02-react-hook-form/05-defaults-dirty-reset.md)
  - [6장. 검증은 false를 반환하는 일보다 큽니다](book/02-react-hook-form/06-builtin-validation.md)
  - [7장. 검사할 수 있어도 지금 검사하지는 않습니다](book/02-react-hook-form/07-validation-timing.md)
  - [8장. Zod가 만든 값을 누가 제출할까요](book/02-react-hook-form/08-resolver.md)
  - [9장. 중첩 필드 2: 같은 배열인데 dirty의 모양이 다릅니다](book/02-react-hook-form/09-nested-state-and-errors.md)
  - [10장. 중첩 필드 3: 이름을 문자열보다 좁게 봅니다](book/02-react-hook-form/10-path-types.md)
  - [11장. 읽는 순간 구독이 시작됩니다](book/02-react-hook-form/11-proxy-form-state.md)
  - [12장. 같은 값을 보는데 다른 곳이 다시 그려집니다](book/02-react-hook-form/12-watch.md)
  - [13장. 같은 코어에 제어 입력을 붙입니다](book/02-react-hook-form/13-controlled-components.md)
  - [14장. 두 번째 행이 첫 번째로 이동할 때](book/02-react-hook-form/14-field-array.md)
- [3부. 서버의 데이터를 내 화면에 빌려 놓는 방법](book/03-tanstack-query/00-overview.md)
  - [1장. 성공했는데 아직 가져오는 중입니다](book/03-tanstack-query/01-server-state.md)
  - [2장. 구독자가 생겼다는 사실도 상태입니다](book/03-tanstack-query/02-subscribable.md)
  - [3장. 같은 요청이라는 판단은 키에서 시작합니다](book/03-tanstack-query/03-query-and-cache.md)
  - [4장. 같은 일을 기다리는 사람은 여럿일 수 있습니다](book/03-tanstack-query/04-dedup-retry.md)
  - [5장. 같은 데이터를 보고도 다른 답을 돌려줍니다](book/03-tanstack-query/05-query-observer.md)
  - [6장. 렌더와 구독 사이의 짧은 틈](book/03-tanstack-query/06-react-binding.md)
  - [7장. 브라우저의 사건을 쿼리의 언어로 바꿉니다](book/03-tanstack-query/07-managers.md)
  - [8장. 시간이 지났다고 바로 지우지는 않습니다](book/03-tanstack-query/08-gc.md)
  - [9장. 저장이 끝났다는 말에는 순서가 들어 있습니다](book/03-tanstack-query/09-mutation-invalidation.md)
  - [10장. 페이지는 여럿인데 Query는 하나입니다](book/03-tanstack-query/10-infinite.md)
  - [11장. 아직 돌려줄 데이터가 없으면 무엇을 던질까요](book/03-tanstack-query/11-suspense-errors.md)
  - [12장. 데이터는 옮겨도 진행 중인 요청까지 복사하지는 않습니다](book/03-tanstack-query/12-hydration.md)
- [4부. 상태가 화면의 행동이 될 때](book/04-base-ui/00-overview.md)
  - [1장. 모양을 빼고 나면 무엇이 남을까요](book/04-base-ui/01-headless.md)
  - [2장. 버튼을 바꾸어도 연결은 남아야 합니다](book/04-base-ui/02-render-prop.md)
  - [3장. 두 onClick을 하나의 버튼에 넣기](book/04-base-ui/03-merge-props.md)
  - [4장. 상태를 CSS가 읽을 수 있게 만들기](book/04-base-ui/04-state-attributes.md)
  - [5장. 다이얼로그 하나에 스토어 하나](book/04-base-ui/05-store.md)
  - [6장. 버튼은 밖에 있고, 상태는 안에 있습니다](book/04-base-ui/06-popup-store.md)
  - [7장. 포커스는 들어갈 때보다 돌아올 때 어렵습니다](book/04-base-ui/07-focus.md)
  - [8장. 바깥을 눌렀다는 것은 언제 알 수 있을까요](book/04-base-ui/08-dismiss.md)
  - [9장. 닫혔지만 아직 사라지지 않았습니다](book/04-base-ui/09-transitions.md)
- [5부. 클래스 이름 뒤에 있는 컴파일러](book/05-tailwindcss/00-overview.md)
  - [1장. CSS를 준비하는 시간과 클래스를 받는 시간](book/05-tailwindcss/01-utility-css-and-v4.md)
  - [2장. 세미콜론을 만나도 멈추지 않는 파서](book/05-tailwindcss/02-css-parser-ast.md)
  - [3장. 클래스가 아닌 단어까지 찾는 스캐너](book/05-tailwindcss/03-scanning-candidates.md)
  - [4장. 콜론 세 개를 같은 콜론으로 읽지 않기](book/05-tailwindcss/04-parsing-candidates.md)
  - [5장. 테마는 값뿐 아니라 값을 쓰는 방법을 저장합니다](book/05-tailwindcss/05-theme.md)
  - [6장. flex는 사전이고 p-4는 함수입니다](book/05-tailwindcss/06-utilities.md)
  - [7장. hover는 이름 앞에 붙는 장식이 아닙니다](book/05-tailwindcss/07-variants.md)
  - [8장. 먼저 발견한 클래스가 먼저 출력되지는 않습니다](book/05-tailwindcss/08-compile-output.md)
  - [9장. 지시문은 같은 컴파일러를 다른 의도로 부릅니다](book/05-tailwindcss/09-directives.md)
- [맺으며. 다음 라이브러리의 첫 파일](book/99-closing/00-closing.md)
