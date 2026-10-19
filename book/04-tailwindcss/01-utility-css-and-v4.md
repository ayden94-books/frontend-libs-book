# 1장. 유틸리티 CSS를 컴파일 문제로 바라보기

## 이 장의 질문

`flex`, `p-4`, `hover:bg-red-500`을 썼을 때 필요한 CSS만 생성하려면 어떤 프로그램들이 협력해야 하는가. 이 장을 마치면 Tailwind CSS 4.3.3의 입력을 소스 텍스트와 스타일시트 설정으로 나누고, Rust 스캐너와 TypeScript 컴파일러, 빌드 도구 통합 패키지가 각각 어디까지 책임지는지 설명할 수 있다.

화면을 만들 때는 클래스 목록이 먼저 보인다. 그러나 라이브러리 내부를 읽을 때도 클래스 목록에서 출발해 모든 문제를 한꺼번에 해결하려고 하면 구조를 놓치기 쉽다. `p-4`에서 간격을 찾는 함수와 프로젝트 폴더에서 HTML 파일을 찾는 함수는 같은 자료를 다루지 않는다. 그 둘을 같은 코드에 넣지 않는 이유를 이해하는 것이 이 장의 출발점이다.

## 스타일 이름을 붙이는 두 가지 방식

컴포넌트마다 `.profile-card`, `.primary-button` 같은 이름을 정하면 마크업은 짧아진다. 대신 이름과 스타일의 관계를 별도 파일에서 찾아야 한다. 같은 간격과 배경색을 여러 컴포넌트가 사용해도 CSS 선언은 여러 곳에서 반복될 수 있다. 반복을 줄이려고 클래스를 너무 넓게 공유하면 한 컴포넌트를 수정할 때 다른 컴포넌트도 영향을 받는다. 이름을 어디까지 공유할지가 설계 문제가 된다.

유틸리티 CSS(utility CSS)는 공유 단위를 더 작은 시각적 규칙으로 잡는다. `flex`는 배치 방식, `p-4`는 안쪽 여백, `bg-red-500`은 배경색에 대응한다. 컴포넌트의 의미는 React 컴포넌트 이름이 맡고, 스타일 조합은 클래스 목록에 나타난다. 이것이 모든 스타일을 유틸리티로 바꿔야 한다는 주장은 아니다. 반복되는 낮은 수준의 선택을 작은 이름으로 표현하는 방식이다.

이때 긴 클래스 목록을 단순한 중복이라고만 보면 중요한 차이를 놓친다. 여러 요소에서 `p-4`를 사용해도 생성된 규칙은 공유할 수 있다. 컴포넌트가 하나 늘었다는 이유만으로 같은 선언을 다시 출력할 필요는 없다. 반대로 서로 다른 상태와 값이 필요하면 그 조합을 나타내는 새 후보가 생긴다. 입력 마크업의 길이와 출력 CSS 규칙 수는 같은 척도가 아니다.

유틸리티 이름을 고정된 사전으로만 제공하면 색, 간격, 상태 조합이 늘어날 때 문제가 생긴다. 이름을 모두 미리 작성할수록 사용하지 않는 규칙도 많아진다. `w-[23px]`처럼 사용자가 값을 직접 적는 임의 값(arbitrary value)은 유한한 사전으로 준비하기도 어렵다. 따라서 필요한 이름을 발견한 뒤 의미를 해석해서 규칙을 만드는 모델이 자연스럽다.

컴파일러(compiler)라는 표현은 이 변환을 정확하게 가리킨다. 입력 언어에는 클래스 후보뿐 아니라 `@theme` 같은 지시문(directive)이 있다. 중간 표현은 CSS AST와 구조화한 후보 객체다. 출력은 브라우저가 처리할 CSS다. 이름을 검색해 문자열 조각을 붙이는 것보다 단계가 많지만, 각 단계의 실패 원인을 좁힐 수 있다는 장점이 있다.

## 두 종류의 입력이 만나는 지점

처리 흐름을 두 갈래로 그려 보자. 아래는 실행 코드가 아니라 데이터 흐름도다.

```text
스타일시트 문자열
  -> CSS 파서
  -> @theme, @utility, @custom-variant 등 환경 구성
  -> 디자인 시스템
                              \
소스 파일 내용                  -> 후보 컴파일 -> CSS AST -> CSS 출력
  -> 텍스트 추출기             /
  -> 중복을 제거한 후보 목록
```

스타일시트 갈래는 클래스의 의미를 정한다. `red-500`이 어떤 색인지, `md`가 어떤 화면 크기인지, 사용자가 등록한 `badge`가 무엇인지 이 갈래에서 결정된다. 소스 갈래는 어떤 이름이 필요해 보이는지 알려 준다. `bg-red-500`이라는 문자열을 찾았다고 해서 그 문자열이 유효하다고 확정하는 것은 아니다.

두 갈래를 분리하면 변경의 종류도 분리할 수 있다. 컴포넌트에 `grid`가 하나 추가되면 기존 환경에 후보를 추가할 수 있다. 반면 `--spacing`을 바꾸면 같은 `p-4`도 다른 환경에서 해석해야 한다. 실제 빌드 통합은 이 차이를 이용해 어떤 경우에 컴파일러를 다시 만들고 어떤 경우에 후보만 추가할지 판단한다. 실습에서는 스타일시트가 고정된 빌더를 만들고 후보만 누적하는 계약으로 이 차이를 드러낸다.

[`packages/tailwindcss/src/index.ts`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.ts#L817-L850)의 짧은 연결부를 읽는다.

```ts
  let ast = CSS.parse(css, { from: opts.from })
  let api = await compileAst(ast, opts)
  let compiledAst = ast
  let compiledCss = css
```

문자열을 받는 공개 진입점과 AST를 받는 진입점이 분리되어 있다. 두 진입점이 있다는 사실은 통합 방식에 따라 입력 자료가 다를 수 있음을 보여 준다. 이미 CSS를 AST로 처리하는 도구는 문자열로 되돌렸다가 다시 파싱할 필요 없이 AST 경로를 이용할 수 있다. 이 부의 실습은 문자열 경로 하나를 사용하지만 원본을 읽을 때는 이 두 층을 구별한다.

같은 파일의 반환 객체에는 `build(newCandidates)`가 있다. 앞에서 준비한 `api`의 빌드 결과가 이전 AST와 같은 참조라면 기존 CSS 문자열을 반환한다. 단순히 한 후보를 한 문자열로 바꾸는 함수보다 수명이 긴 객체가 등장하는 이유다. 환경을 만드는 비용과 후보가 추가될 때의 비용을 다른 단계에 둘 수 있다.

## CSS-first 설정은 무엇이 입력 언어가 된다는 뜻인가

CSS-first라는 표현에서 중요한 단어는 설정 파일의 확장자가 아니다. 색과 간격, 사용자 정의 유틸리티 같은 정보가 컴파일러가 읽는 CSS 안에 존재한다는 점이다. 우리가 직접 읽을 `@theme`는 브라우저가 그 이름 자체를 실행해서 유틸리티를 만드는 규칙이 아니다. 컴파일러가 소비하고 CSS 변수 선언으로 바꾸는 입력 구문이다.

기본 진입 스타일시트인 [`packages/tailwindcss/index.css`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/index.css#L1-L5)는 짧아서 구조를 보기 좋다.

```css
@layer theme, base, components, utilities;

@import './theme.css' layer(theme);
@import './preflight.css' layer(base);
@import './utilities.css' layer(utilities);
```

여기서 읽어야 할 것은 클래스 이름보다 계층(layer)과 import의 관계다. 기본 테마, 기본 스타일, 유틸리티 삽입 위치가 한 파일에 전부 섞여 있지 않다. 최상위 파일이 각 책임을 가진 CSS 파일을 연결한다. 애플리케이션에서 `@import 'tailwindcss'`를 쓰는 경로는 이 연결 구조와 만난다.

라이브러리의 `package.json`에서 JavaScript 진입점만 살펴보면 CSS-first 구조를 놓칠 수 있다. [`packages/tailwindcss/package.json`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/package.json#L19-L67)의 export에는 스타일 진입점과 CSS 파일들이 함께 나타난다. 같은 패키지 이름을 JavaScript에서 가져올 때와 CSS import에서 해석할 때 필요한 진입점이 다르다.

실습의 입력은 전체 기본 테마를 가져오지 않는다. 테스트에 있는 작은 `@theme` 블록은 색 두 개, 간격 기준값, 이름 붙인 큰 간격, 중단점 하나만 정의한다. 이 선택은 설치를 간단히 하려는 편의뿐 아니라 관찰을 위한 제한이다. `bg-red-500`이 출력되는 이유를 기본값으로 돌리지 않고 입력 안의 `--color-red-500` 선언으로 직접 연결할 수 있다.

`@theme`를 일반적인 `:root`와 동일하게 생각해서도 안 된다. 둘 다 CSS 변수와 관련 있지만, `@theme`는 컴파일러의 이름 해석 공간에 정보를 등록한다. 브라우저가 아는 변수 선언과 컴파일러가 아는 토큰 목록은 서로 다른 자료구조다. 원본은 테마를 수집한 뒤 디자인 시스템을 만든다. 일반 CSS 변수 하나를 썼다는 이유로 모든 종류의 유틸리티 이름이 자동 등록되는 모델은 아니다.

설정을 CSS에 적는다고 해서 JavaScript가 내부에서 사라지는 것도 아니다. 이 책의 기준 소스에는 모듈을 읽는 훅과 호환 계층이 있다. 이 장에서는 새 설정 방식과 호환 기능을 대립시키지 않는다. 핵심 경로를 CSS 중심으로 읽고, 호환 계층이 있다는 사실과 우리가 그 계층을 구현하지 않는다는 사실을 별도로 표시한다.

## Oxide는 CSS 생성기인가

Rust로 작성된 Oxide에서 먼저 찾을 구조체는 `Scanner`다. [`crates/oxide/src/scanner/mod.rs`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/crates/oxide/src/scanner/mod.rs#L58-L129)에는 소스 목록, 파일 집합, 디렉터리 집합, 후보 집합, 수정 시각 정보가 있다. 이 상태들은 유틸리티의 색을 결정하는 데 필요한 자료가 아니다. 읽어야 할 텍스트를 찾고 중복 작업을 줄이는 데 필요한 자료다.

더 안쪽의 `Extractor`는 이미 읽은 바이트를 받는다. [`extractor/mod.rs`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/crates/oxide/src/extractor/mod.rs#L55-L140)는 CSS 변수 기계와 후보 기계를 따로 실행한다. 기계(machine)는 현재 바이트와 내부 상태를 바탕으로 다음 위치로 이동하는 작은 어휘 분석기다. 후보의 내용이 색상표에 존재하는지까지 판단하지 않는다.

이 분리는 스캐너의 관대함을 설명한다. 일반 소스에는 `class`, `true`, 함수 이름, 문장 조각처럼 유틸리티가 아닌 단어가 많다. 추출기가 일부를 후보처럼 반환해도 뒤의 컴파일러가 등록된 루트와 값으로 해석하지 못하면 CSS는 생기지 않는다. 반대로 추출 단계에서 너무 엄격하게 거르면 나중 단계는 잃어버린 후보를 복구할 수 없다.

다만 관대하다는 말은 모든 문자를 아무렇게나 자른다는 뜻이 아니다. 원본은 문자열 경계와 괄호 균형을 검사하고 변형과 유틸리티가 붙어 있는지 확인한다. 이 장에서는 책임의 분리를 이해하고, 3장에서 실제 상태 기계를 읽는다. 스캐너를 정규식 하나로 요약하면 소스의 중요한 부분을 생략하게 된다.

Rust로 작성되었다는 사실만으로 성능 향상 비율을 추측하지 않는다. 이 부는 벤치마크를 실행하지 않는다. 확인한 것은 바이트 슬라이스를 사용하고, 추출과 파일 검색에 맞는 자료구조를 두며, 결과를 TypeScript 컴파일러와 연결한다는 구조다. 언어 선택의 동기를 설명하는 것과 측정하지 않은 속도를 주장하는 것은 다른 일이다.

## TypeScript 코어가 맡는 일

[`design-system.ts`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/design-system.ts#L62-L108)에서 테마를 받아 유틸리티와 변형을 만들고 파싱 결과를 저장하는 맵을 구성한다. 디자인 시스템(design system)은 여기서 단순한 색상표의 별칭이 아니다. 후보의 문법을 해석하고 해당 후보를 CSS로 생성할 수 있는 환경 전체다.

그 환경에는 실패한 후보 집합도 있다. 실패가 무조건 예외라는 생각으로 보면 이 집합은 이상해 보일 수 있다. 그러나 스캐너가 넓게 찾은 문자열을 넣는 경로에서는 유효하지 않은 후보가 정상적으로 등장한다. 같은 불필요한 단어를 반복해서 파싱하지 않도록 실패 결과도 환경 안에 기억할 수 있다.

[`compile.ts`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/compile.ts#L11-L119)의 `compileCandidates`는 후보들을 파싱하고, 각 후보가 만드는 AST를 모으며, 변형과 속성 순서 정보를 이용해 정렬한다. 원본이 이름 하나에 후보 하나만 가정하지 않는 점도 중요하다. 등록된 유틸리티의 루트가 겹칠 수 있기 때문에 한 문자열에서 여러 해석과 생성 결과를 검토할 수 있다.

이 부의 구현은 그 구조를 축소한다. 후보 하나에서 해석 하나를 선택하고 유틸리티 생성 함수도 하나만 호출한다. 대신 테마를 찾지 못했을 때 출력하지 않는 계약, 임의 값을 받는 계약, 변형을 안쪽부터 적용하는 계약은 유지한다. 무엇을 생략했는지 자료구조 차원에서 말할 수 있어야 작은 구현을 원본과 혼동하지 않는다.

## 통합 패키지는 같은 이름의 다른 컴파일러가 아니다

빌드 도구 통합을 읽을 때는 패키지 이름의 개수만큼 핵심 알고리즘이 복제되었다고 생각하지 않는다. Vite, PostCSS, CLI는 파일과 변경 이벤트를 얻는 방식이 다르고 결과를 돌려주는 방식도 다르다. 그 차이를 코어 바깥에서 연결한다.

[`packages/@tailwindcss-vite/package.json`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/@tailwindcss-vite/package.json#L24-L41)에는 `@tailwindcss/node`, `@tailwindcss/oxide`, `tailwindcss` 의존성이 있다. 진입점인 [`src/index.ts`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/@tailwindcss-vite/src/index.ts#L1-L96)는 Node 쪽 컴파일 함수와 Oxide의 `Scanner`, Vite의 플러그인 타입을 함께 가져온다. 반환형도 `Plugin[]`다. Vite의 해석기와 환경, 개발 서버에 연결하는 책임이 이 층에 있다.

Vite에 연결한다는 말은 CSS 생성 규칙을 Vite가 정의한다는 뜻이 아니다. Vite는 import와 모듈을 어떻게 해석하는지 알고 있다. Tailwind 코어는 어떤 후보가 어떤 선언을 만드는지 알고 있다. 통합은 서로의 지식을 전달할 수 있는 함수를 제공한다. 그래서 별칭이나 프로젝트 해석 규칙을 컴파일러 내부에 하드코딩하는 대신 빌드 환경의 해석기를 사용한다.

[`packages/@tailwindcss-postcss/package.json`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/@tailwindcss-postcss/package.json#L24-L43)은 PostCSS 자체와 코어 연결 패키지들을 의존한다. [`src/index.ts`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/@tailwindcss-postcss/src/index.ts#L1-L94)에서는 PostCSS AST와 Tailwind AST 사이를 변환하는 함수를 가져오고, `postcssPlugin`과 `Once` 훅을 구성한다. 입력과 출력이 이미 PostCSS의 트리라서 AST 경로가 유용한 경우다.

같은 파일 앞부분의 캐시 항목에는 입력 CSS, 컴파일러, 스캐너, 변환된 AST가 함께 있다. 이 목록은 통합이 단순히 `compile` 한 번을 감싼 함수만은 아니라는 증거다. 빌드 도구가 같은 파일을 반복해서 처리할 때 어떤 상태를 재사용할지 결정한다. 코어의 후보 캐시와 통합의 파일별 캐시는 수명과 키가 다르다.

[`packages/@tailwindcss-cli/package.json`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/@tailwindcss-cli/package.json#L17-L39)은 `tailwindcss` 실행 파일을 등록한다. [`commands/build/index.ts`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/@tailwindcss-cli/src/commands/build/index.ts#L1-L80)의 옵션은 입력, 출력, 감시, 최적화, 작업 디렉터리, 소스 맵처럼 명령행 경계에 필요한 정보를 받는다. CLI의 책임은 터미널 사용자의 입력을 읽고 파일이나 표준 출력으로 결과를 보내는 것이다.

마지막으로 [`packages/@tailwindcss-node/src/compile.ts`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/@tailwindcss-node/src/compile.ts#L1-L106)를 읽으면 공통 연결층이 보인다. 이 파일은 코어의 `compile`을 다른 이름으로 가져오고 `loadModule`, `loadStylesheet`를 가진 옵션을 만들어 전달한다. Node의 파일과 모듈 해석을 코어에 주입하는 것이다. 여러 통합이 같은 로더 기능을 매번 새로 구현하지 않아도 된다.

## import 로더를 코어 밖에 두는 이유

코어의 `CompileOptions`에는 스타일시트를 읽는 함수가 선택적으로 들어간다. [`index.ts`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.ts#L47-L82)에서 기본 함수는 실제로 파일을 찾는 대신 로더가 없다는 오류를 낸다. 따라서 코어 `compile`에 import가 있는 CSS를 주었다고 해서 임의의 파일 시스템 규칙으로 자동 해결되는 것은 아니다.

이 설계 덕분에 해석 정책을 호출 환경이 제공할 수 있다. 테스트는 메모리에 있는 CSS 문자열을 반환하는 로더를 사용할 수 있고, Node 통합은 파일을 읽을 수 있으며, 빌드 도구는 자체 해석 규칙을 반영할 수 있다. 코어가 파일을 찾는 방법을 하나로 정해 버리면 이러한 환경마다 코어를 수정해야 한다.

실습은 이 경계를 줄인다. import가 없는 CSS를 입력으로 받으며 `@import`가 들어오면 지원하지 않는 지시문이라는 오류를 낸다. 누락된 로더를 임시로 흉내 내거나 기본 테마를 몰래 주입하지 않는다. 학습용 프로그램의 입력 계약을 좁히는 것이 원본의 책임 분리를 더 잘 보여 준다.

원본 테스트도 이 경계를 확인하는 데 도움이 된다. [`index.test.ts`](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/packages/tailwindcss/src/index.test.ts#L109-L145)는 스타일시트 로더를 전달해 import를 처리하는 사례를 담고 있다. API를 추측해서 테스트에 끼워 맞추는 대신 이런 호출부를 먼저 읽으면 로더가 돌려주는 `path`, `base`, `content`의 역할을 구분할 수 있다.

## 작은 프로그램으로 옮기는 순서

먼저 CSS 문자열을 구조로 바꾼다. CSS를 문자열 상태로 둔 채 `@apply`를 정규식으로 제거하면 중첩 규칙과 문자열 안의 세미콜론을 구별하기 어렵다. 작은 AST라도 만든 뒤 변환해야 다음 단계의 책임이 좁아진다.

다음으로 소스 문자열에서 후보를 찾는다. 이 단계는 테마를 받지 않는다. 스캐너에 테마 인자를 넣고 싶어진다면 유효성 판단을 너무 앞에서 하려는 것은 아닌지 점검한다. 스캐너 테스트에는 유효한 클래스뿐 아니라 일반 단어가 섞인 입력도 포함한다.

그다음 후보를 분해하고 값을 해석한다. `hover:md:bg-red-500/50`을 하나의 정규식으로 선언까지 바꾸지 않는다. 변형 목록, 루트, 값, 수정자(modifier), 중요 표시를 먼저 분리한 뒤 유틸리티 생성 함수가 필요한 조각만 사용하게 한다.

마지막으로 규칙을 정렬하고 생성 위치에 넣는다. 소스에서 우연히 먼저 읽힌 파일이 스타일 우선순위를 결정하지 않게 하는 단계다. 캐시는 이 흐름이 제대로 동작한 뒤 같은 환경에서 같은 후보를 다시 해석하지 않도록 추가한다. 빠른 오답을 만들기 전에 캐시 없이도 설명 가능한 정답 경로가 있어야 한다.

## 원본과의 차이

- 실습은 파일 시스템 자동 탐색과 감시를 하지 않는다. 호출자가 소스 텍스트를 전달한다.
- 실제 통합 패키지의 Vite 훅, PostCSS AST 변환, CLI 입출력을 구현하지 않는다. 코어 입출력 경계만 재현한다.
- 기본 테마와 Preflight를 자동으로 불러오지 않는다. 비교 테스트가 필요한 토큰을 명시한다.
- import 및 JavaScript 모듈 로더, 호환 설정과 플러그인 계층을 생략한다.
- 미니 컴파일러는 동기식이다. 원본처럼 비동기 로딩을 기다릴 작업이 없기 때문이다.

이 목록은 빠진 기능을 숨기기 위한 면책 문구가 아니다. 같은 이름의 기능을 어느 층에서 다시 구현해야 하는지 알려 주는 지도다. 예를 들어 파일 감시를 추가하고 싶다면 후보 파서를 수정하는 것이 아니라 소스 목록과 빌더의 수명을 관리하는 바깥 층이 필요하다.

## 정리와 연습 문제

유틸리티 CSS를 내부 구현 관점에서 보면 여러 입력을 하나의 CSS 출력으로 연결하는 컴파일 파이프라인이다. CSS는 의미를 정하는 환경을 만들고, 소스 텍스트는 필요한 후보를 제공한다. Rust Oxide와 TypeScript 코어의 경계, 코어와 통합 패키지의 경계는 이 서로 다른 책임을 반영한다.

1. 소스에 `p-4`를 추가했을 때와 `--spacing`을 바꿨을 때 다시 해야 하는 작업을 나누어 적는다. 해답 방향은 후보 목록의 변화와 해석 환경의 변화를 구분하는 것이다.
2. 메모리 안의 CSS만 사용하는 테스트에서 import 로더를 만드는 방법을 설계한다. 해답 방향은 파일을 실제로 만들지 않고 식별자에 따라 `path`, `base`, `content`를 돌려주는 함수를 생각하는 것이다.
3. PostCSS 통합이 문자열 대신 AST 경로를 이용할 때 줄일 수 있는 작업을 설명한다. 해답 방향은 직렬화와 재파싱의 왕복을 찾아보는 것이다.
4. 스캐너가 `className` 같은 단어를 반환했다고 실패로 처리해야 하는지 판단한다. 해답 방향은 잘못된 후보를 거르는 단계가 어디인지, 너무 이른 거절이 어떤 정보를 잃는지 따져 보는 것이다.
