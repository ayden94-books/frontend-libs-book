# 실제 React Hook Form을 읽는 실습

모든 테스트는 설치된 `react-hook-form` 7.90.0의 공개 API를 실행합니다. 8장은 `@hookform/resolvers` 6.0.0과 Zod 4.6.7을 함께 사용합니다. 별도의 폼 구현이나 원본 내부 함수 import는 없습니다.

`01-rendering`의 `Controlled` 컴포넌트만 렌더 증가분을 비교하기 위한 짧은 비교용 코드입니다. 나머지는 본문의 주장을 실제 패키지로 확인합니다.

| 장 폴더 | 확인하는 계약 |
| --- | --- |
| `01-rendering` | 입력 표시와 루트 렌더의 분리, control 수명 |
| `02-core` | 코어 독립성, 동기 구독과 해제, 같은 값 알림 |
| `03-paths` | 중첩 값, null, 평면 키, 오류 가지 삭제 |
| `04-register` | 숫자, 체크박스, 라디오, 다중 선택, 파일 수집 |
| `05-defaults` | 복제, dirty 복귀, reset의 기준 변경과 보존 |
| `06-validation` | 내장 규칙, 빈 값, criteriaMode, 비동기 검증 |
| `07-timing` | mode, onTouched, 제출 이후 재검증, 오류 포커스 |
| `08-resolver` | 입력·출력, raw, 중첩 오류, 일반 예외와 비동기 refinement |
| `09-nested-state` | 등록 단위별 dirty, touched, 배열 부모 오류 |
| `10-types` | 실제 배포 타입의 경로·값·튜플·깊이 제한 |
| `11-form-state` | 상태 키와 필드 이름별 렌더 격리 |
| `12-watch` | 지역 값 구독, exact 조상 교체, compute, Watch |
| `13-controller` | 값·blur·reset·ref 및 제어 필드 수명 |
| `14-field-array` | 행 연산의 값·ID·오류·touched 관계 |

저장소 루트에서 `npx vitest run labs/02-react-hook-form`과 `npx tsc --noEmit -p tsconfig.json`을 각각 실행합니다. Vitest 성공만으로 타입 테스트가 검증되지는 않습니다.

렌더 횟수는 마운트 이후 증가분을 검사합니다. 비동기는 반환 프로미스나 직접 완료하는 신호로 기다리며 고정 sleep과 polling은 사용하지 않습니다. jsdom에서 실제 DOM 값과 포커스를 확인하지만, 실제 브라우저의 IME·파일 선택 창·스크린 리더·Activity의 모든 재연결 조합까지 검증하는 것은 아닙니다.
