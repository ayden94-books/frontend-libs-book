# 4부 실습: 작은 유틸리티 CSS 컴파일러

이 실습은 Tailwind CSS 4.3.3의 처리 경계를 이해하는 학습용 구현이다. 원본을 대체하지 않는다.

저장소 루트에서 실행한다.

```sh
npx vitest run labs/04-tailwindcss
npx tsc --noEmit -p tsconfig.json
```

`compiler/compile.ts`의 `compile(css)`는 동기식으로 빌더를 만든다. `build(candidates)`는 유효한 후보를 누적한다. 소스 문자열은 `compiler/scanner.ts`의 `scanCandidates(source)`로 후보 목록으로 바꾼다. 입력 CSS에서 `@tailwind utilities;`가 생성 위치다. `@theme`와 `@theme inline`, 정적 `@utility`, 중첩 `@apply`를 구현한다.

지원 유틸리티는 `utilities.ts`에 열거되어 있다. `hover`, `focus`, `disabled`, `group-`와 세 상태의 조합, 테마 중단점, `min-[48rem]`, `&`를 포함한 임의 선택자 변형을 지원한다. 임의 값의 밑줄은 단순히 공백으로 바꾸므로 원본의 `url()` 및 `var()` 예외를 지원하지 않는다. 타입 힌트, 분수 크기, 함수형 `@utility`, 선택자 파서 전체, import 로더, `@source`, `@variant`, `@custom-variant`는 구현하지 않는다.

CSS 파서는 문자열, 주석, 괄호, 중첩 규칙을 처리한다. 사용자 정의 속성 값 안의 중괄호 블록, 라이선스 주석 보존, 소스 맵은 지원하지 않는다. 테마는 사용 여부를 추적하지 않아 일반 테마 변수를 모두 출력한다. CSS 중첩을 평탄화하거나 브라우저 접두사를 추가하지 않는다. 입력은 신뢰하는 학습용 CSS이며 범용 CSS 검증기나 보안 필터가 아니다.

비교 테스트는 설치된 실제 `tailwindcss`의 `compile()`에 같은 CSS와 후보를 전달한다. 개별 후보 비교는 `Polyfills.None`을 지정해 미니 구현이 다루지 않는 호환 선언 생성을 끈다. 별도 테스트는 원본 기본 옵션이 색 혼합 fallback 선언을 추가한다는 차이도 검증한다. 주석, 공백, 테마 변수 가지치기, 선택자 평탄화 때문에 전체 문자열 대신 테마 블록을 제외한 선언을 정규화해 비교한다. 이 비교만으로 선택자와 미디어 조건의 동등성을 입증하지 않는다. 변형 중첩과 hover 조건은 별도의 구조 테스트로 확인한다. Rust Oxide 코드는 읽기 대상으로만 사용하며 이 실습은 Rust를 빌드하지 않는다.
