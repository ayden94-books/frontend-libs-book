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
- [1부. Zustand: 공유 변수에서 외부 스토어까지](book/01-zustand/00-overview.md)
  - [1장. 전역 상태란 무엇인가](book/01-zustand/01-global-state.md)
- [맺으며](book/99-closing/00-closing.md)
