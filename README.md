# 만들면서 이해하는 프론트엔드 라이브러리

실제 소스 코드로 배우는 설계와 구현.

이 책은 Zustand, React Hook Form, TanStack Query, Tailwind CSS의 특정 버전 소스를 따라 읽으며 핵심 동작을 직접 구현하고, 그 설계가 왜 필요한지 확인한다. 각 장에는 본문과 함께 테스트로 동작을 확인하는 실습 코드가 있다.

## 기준 버전

이 책은 항상 아래 버전을 기준으로 한다. 본문의 원본 링크는 모두 해당 릴리스 태그의 커밋을 가리킨다.

| 부 | 라이브러리 | 릴리스 태그 | 커밋 |
|---|---|---|---|
| 1부 | Zustand 5.0.15 | `v5.0.15` | `2115efb` |
| 2부 | React Hook Form 7.90.0 | `v7.90.0` | `8ac7cc0` |
| 3부 | TanStack Query 5.104.4 | `@tanstack/react-query@5.104.4` | `1219972` |
| 4부 | Tailwind CSS 4.3.3 | `v4.3.3` | `c2b24dd` |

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

- [0부. 라이브러리 내부로 들어가기 전에](book/00-introduction/00-overview.md)
  - [라이브러리를 만들면서 배운다는 것](book/00-introduction/01-why-build.md)
  - [이 책의 기준 버전과 소스 읽는 법](book/00-introduction/02-versions-and-reading.md)
  - [실습 환경](book/00-introduction/03-lab-setup.md)
  - [공통 기반: React 바깥의 상태](book/00-introduction/04-subscription-model.md)
- [1부. Zustand: 공유 변수에서 외부 스토어까지](book/01-zustand/00-overview.md)
  - [1장. 전역 상태란 무엇인가](book/01-zustand/01-global-state.md)
  - [2장. 30줄로 만드는 store](book/01-zustand/02-vanilla-store.md)
  - [3장. React에 연결하기](book/01-zustand/03-react-binding.md)
  - [4장. selector와 리렌더](book/01-zustand/04-selectors.md)
  - [5장. 전역 상태의 함정](book/01-zustand/05-global-state-pitfalls.md)
  - [6장. 미들웨어의 원리](book/01-zustand/06-middleware-principle.md)
  - [7장. 원본 미들웨어 읽기](book/01-zustand/07-reading-middlewares.md)
  - [8장. 미들웨어의 타입 설계](book/01-zustand/08-middleware-types.md)
  - [9장. 하이드레이션 1: persist 만들기](book/01-zustand/09-persist.md)
  - [10장. 하이드레이션 2: 복원 시점과 SSR](book/01-zustand/10-hydration-and-ssr.md)
- [2부. 입력값의 주인과 화면의 구독자를 분리한다](book/02-react-hook-form/00-overview.md)
  - [1장. 입력 한 번이 왜 폼 전체의 일이 되는가](book/02-react-hook-form/01-why-forms-are-hard.md)
  - [2장. React 밖에 폼의 코어를 둔다](book/02-react-hook-form/02-form-core.md)
  - [3장. 중첩 필드 1: 이름 경로로 값 다루기](book/02-react-hook-form/03-nested-paths.md)
  - [4장. register는 이름과 DOM 사이의 계약이다](book/02-react-hook-form/04-register-uncontrolled.md)
  - [5장. 기본값은 첫 화면이 아니라 비교 기준이다](book/02-react-hook-form/05-defaults-dirty-reset.md)
  - [6장. 검증 규칙을 오류 데이터로 바꾼다](book/02-react-hook-form/06-builtin-validation.md)
  - [7장. 검증할 수 있다는 것과 지금 검증해야 한다는 것](book/02-react-hook-form/07-validation-timing.md)
  - [8장. Zod의 결과를 폼의 계약으로 번역한다](book/02-react-hook-form/08-resolver.md)
  - [9장. 중첩 필드 2: 중첩된 상태와 에러](book/02-react-hook-form/09-nested-state-and-errors.md)
  - [10장. 중첩 필드 3: 경로를 타입으로 표현하기](book/02-react-hook-form/10-path-types.md)
  - [11장. 읽은 상태 키만 구독한다](book/02-react-hook-form/11-proxy-form-state.md)
  - [12장. watch와 useWatch는 어디를 다시 실행하는가](book/02-react-hook-form/12-watch.md)
  - [13장. 같은 코어에 제어 컴포넌트를 연결한다](book/02-react-hook-form/13-controlled-components.md)
  - [14장. 필드 배열에서 위치와 정체성을 분리한다](book/02-react-hook-form/14-field-array.md)
- [3부. 서버의 데이터를 내 화면에 빌려 놓는 방법](book/03-tanstack-query/00-overview.md)
  - [1장. 서버 상태는 왜 effect 하나로 끝나지 않는가](book/03-tanstack-query/01-server-state.md)
  - [2장. 구독은 콜백 목록보다 수명에 가깝다](book/03-tanstack-query/02-subscribable.md)
  - [3장. Query의 이름과 상태를 만든다](book/03-tanstack-query/03-query-and-cache.md)
  - [4장. 진행 중인 작업을 공유하고 실패를 다시 시도한다](book/03-tanstack-query/04-dedup-retry.md)
  - [5장. 같은 데이터를 서로 다른 정책으로 관찰한다](book/03-tanstack-query/05-query-observer.md)
  - [6장. Observer를 React의 외부 스토어로 연결한다](book/03-tanstack-query/06-react-binding.md)
  - [7장. 환경의 사건을 코어의 언어로 바꾼다](book/03-tanstack-query/07-managers.md)
  - [8장. 아무도 보지 않는 Query는 언제 사라지는가](book/03-tanstack-query/08-gc.md)
  - [9장. 변경 명령과 낙관적 갱신의 순서를 만든다](book/03-tanstack-query/09-mutation-invalidation.md)
  - [10장. 여러 페이지를 하나의 Query로 다룬다](book/03-tanstack-query/10-infinite.md)
  - [11장. 기다림과 오류를 렌더 경계에 맡긴다](book/03-tanstack-query/11-suspense-errors.md)
  - [12장. 서버가 준비한 캐시를 클라이언트에 넘긴다](book/03-tanstack-query/12-hydration.md)
- [4부. 클래스 이름을 읽어서 CSS를 만드는 컴파일러](book/04-tailwindcss/00-overview.md)
  - [1장. 유틸리티 CSS를 컴파일 문제로 바라보기](book/04-tailwindcss/01-utility-css-and-v4.md)
  - [2장. CSS를 문자열이 아니라 트리로 다루기](book/04-tailwindcss/02-css-parser-ast.md)
  - [3장. 소스 텍스트에서 후보 찾기](book/04-tailwindcss/03-scanning-candidates.md)
  - [4장. 후보 문자열을 의미 있는 조각으로 나누기](book/04-tailwindcss/04-parsing-candidates.md)
  - [5장. 테마를 이름 해석 공간으로 만들기](book/04-tailwindcss/05-theme.md)
  - [6장. 유틸리티를 등록하고 값을 해석하기](book/04-tailwindcss/06-utilities.md)
  - [7장. 변형으로 선택자와 조건을 합성하기](book/04-tailwindcss/07-variants.md)
  - [8장. 후보를 모아 정렬하고 CSS로 출력하기](book/04-tailwindcss/08-compile-output.md)
  - [9장. 지시문으로 사용자 CSS와 컴파일러 연결하기](book/04-tailwindcss/09-directives.md)
- [맺으며](book/99-closing/00-closing.md)
