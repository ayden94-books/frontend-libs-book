# 4부 실습: 실제 Tailwind CSS 4.3.3의 동작 확인

각 장의 `reading-*.test.ts`는 설치된 실제 `tailwindcss`를 import합니다. 본문에서 읽은 준비와 빌드의 경계, CSS 파싱, 후보 문법, 테마 옵션, 유틸리티 값 해석, 변형 합성, 출력 순서, 지시문 의존성을 작은 입력으로 확인합니다. 테스트 이름은 확인하는 주장을 한국어 문장으로 적었습니다.

저장소 루트에서 실행합니다.

```sh
npx vitest run labs/05-tailwindcss
npx tsc --noEmit -p tsconfig.json
npm run check:links
npm run check:book
npm run check:style
```

| 장 | 실행하는 주장 |
| --- | --- |
| `01-utility-css-and-v4` | 후보 누적, 환경 격리, 삽입 위치, 외부 로더 |
| `02-css-parser-ast` | 문자열과 사용자 정의 속성의 경계, 오류 위치, 중첩 출력 |
| `03-scanning-candidates` | 넓은 후보 목록의 거절, 보간 비실행, 외부 변수 사용 |
| `04-parsing-candidates` | 괄호 안 구분자, 접두사, 분수와 수정자, 임의 값 디코딩 |
| `05-theme` | 인라인·참조·기본·정적 옵션, 삭제, 변수 의존성 |
| `06-utilities` | 토큰 우선순위, 간격 배수, 음수, 특별 색과 불투명도 |
| `07-variants` | hover 조건, 적용 순서, 복합 격리, 반응형 정렬 |
| `08-compile-output` | 입력 순서 독립성, 선언 개수, 숫자 이름, 출력 캐시 |
| `09-directives` | 뒤의 정의 참조, 순환, 함수형 정의, 사용자 변형, 소스 정보 |

`compiler/`는 원본의 결정을 짧게 손으로 따라가 보는 보조 도구로 유지합니다. 기존 `compiler.test.ts`의 실제 패키지 비교도 유지합니다. 선언 비교는 `Polyfills.None`을 지정하고 테마 블록을 제외한 선언을 정규화합니다. 기본 옵션의 색 혼합 fallback은 별도 테스트가 확인합니다.

새 장별 테스트는 주장에 맞는 관찰을 사용합니다. 선택자와 미디어 조건은 출력 구조를 확인하고, 입력 순서 독립성은 전체 CSS를 비교하며, 지시문 실패는 실제 `compile`의 거절을 확인합니다. 선언 값의 일치만으로 선택자의 동등성을 대신하지 않습니다.

Rust Oxide는 고정한 원본의 `scanner/`와 `extractor/`를 읽습니다. 이 실습은 Rust를 빌드하거나 실제 파일 탐색을 실행하지 않습니다. 3장의 실행 테스트는 추출 뒤 TypeScript 컴파일러의 입력 계약을 검증하며, 미니 추출기의 결과를 Rust 실행 결과로 취급하지 않습니다.
