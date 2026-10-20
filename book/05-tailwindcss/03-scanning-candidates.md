# 3장. 클래스가 아닌 단어까지 찾는 스캐너

`class`라는 단어도 후보로 나온다면 스캐너가 잘못된 것일까요? Rust 쪽의 테스트를 처음 읽는다면 기대값에 일반 단어가 섞여 있는 것이 이상하게 보일 수 있습니다. CSS를 만들려고 클래스를 찾는 프로그램인데, 클래스 속성의 이름까지 돌려주고 있었습니다. 그런데 다음 단계의 컴파일러와 연결해서 읽으면, 이 느슨함이 어디에서 멈추도록 설계되어 있는지 확인할 수 있습니다.

이 장에서 읽을 코드는 `crates/oxide/src`에 있습니다. TypeScript로 만든 실습 추출기를 원본이라고 설명하지 않고, 실제 Rust 스캐너와 그 아래 `extractor`의 상태 기계를 따라갑니다. 후보를 넓게 발견하는 일과 그 후보를 CSS로 허락하는 일이 왜 다른지, 그 경계를 코드에서 확인하겠습니다.

## lib.rs는 입구이고 상태는 scanner에 있습니다

파일 이름만 보고 `lib.rs`에서 모든 동작을 찾으려고 하면 길을 잃기 쉽습니다. 이 버전의 `lib.rs`는 모듈과 공개 이름을 연결하는 짧은 입구입니다.

```rs
// =======================
// 예제 3.1: Oxide의 공개 모듈과 Scanner 연결 (crates/oxide/src/lib.rs 1~12행)
// =======================
pub mod cursor;
pub mod extractor;
pub mod fast_skip;
pub mod glob;
pub mod paths;
pub mod scanner;
pub mod throughput;

pub use glob::GlobEntry;
pub use scanner::sources::PublicSourceEntry;
pub use scanner::ChangedContent;
pub use scanner::Scanner;
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/crates/oxide/src/lib.rs#L1-L12)

`Scanner`는 `scanner`에서, `PublicSourceEntry`는 그 아래 `sources`에서 내보냅니다. 반면 `extractor`는 별도 모듈입니다. 이 구분은 폴더 배치 취향만이 아닙니다. 어떤 파일을 읽을지 결정하는 문제와 이미 읽은 바이트에서 어떤 문자열 구간을 찾을지 결정하는 문제가 서로 다른 상태를 필요로 합니다.

파일을 찾는 쪽에는 탐색 기준과 무시 규칙, 이미 본 경로, 수정 시각이 필요합니다. 텍스트를 읽는 쪽에는 현재 위치와 문자열 경계, 괄호의 깊이가 필요합니다. 파일의 수정 시각을 아는 코드가 `hover:`의 문법도 알아야 할 이유는 없습니다. 반대로 대괄호 안의 값을 읽는 상태 기계에 작업 디렉터리를 넘길 필요도 없습니다.

실제 `Scanner`에는 두 경계를 연결하기 위한 상태가 들어 있습니다. 여기서는 후보와 증분 스캔에 관계된 부분을 보겠습니다.

```rs
// =======================
// 예제 3.2: 후보 집합과 파일 변경 추적을 구분 (crates/oxide/src/scanner/mod.rs 77~92행)
// =======================

    /// Track unique set of candidates
    candidates: FxHashSet<String>,

    /// Track mtimes for files so incremental scans can skip unchanged files.
    mtimes: FxHashMap<PathBuf, SystemTime>,

    /// Files that were scanned during the last `scan()` call.
    scanned_files: Vec<String>,

    /// Whether we've completed at least one full scan. When false, we skip
    /// mtime tracking entirely so the initial build stays fast.
    has_scanned_once: bool,

    /// Whether sources have been scanned since the last `scan()` call
    sources_scanned: bool,
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/crates/oxide/src/scanner/mod.rs#L77-L92)

`candidates`는 중복을 제거한 이름 집합이고, `mtimes`는 파일별 수정 시각입니다. 같은 후보가 여러 파일에서 발견되면 후보 집합에서는 하나면 충분하지만, 어떤 파일을 다시 읽어야 하는지는 파일별 정보가 있어야 판단할 수 있습니다. 서로 다른 키를 가진 두 캐시가 함께 있다고 볼 수 있습니다.

`scanned_files`는 마지막 스캔에서 읽은 파일을 나타냅니다. 전체로 알고 있는 파일 목록과 이번에 읽은 파일 목록도 같지 않습니다. 통합 도구가 변경 범위나 관찰 대상을 알아야 할 때 이 구분이 필요합니다. '스캔 결과'라는 이름 하나로 파일 목록, 후보 목록, 변경 목록을 섞지 않아야 호출하는 쪽도 정확히 반응할 수 있습니다.

`has_scanned_once`의 주석은 첫 전체 스캔에서는 수정 시각 추적을 건너뛴다고 설명합니다. 증분 작업의 비용을 줄이기 위한 정보도 처음부터 언제나 필요하지는 않은 셈입니다. 초기 실행과 반복 실행이 다른 조건을 갖는다는 사실이 상태로 표현되어 있습니다. 이 코드만으로 성능 수치를 단정할 수는 없지만, 어떤 비용을 어느 시점에 지불하려는지는 읽을 수 있습니다.

## 두 입력 형태가 같은 추출기로 갑니다

변경된 내용은 파일 경로일 수도 있고 이미 메모리에 있는 문자열일 수도 있습니다. `ChangedContent`의 두 경우가 그 차이를 표현합니다.

```rs
// =======================
// 예제 3.3: 파일과 메모리 내용을 구분하는 입력 (crates/oxide/src/scanner/mod.rs 35~39행)
// =======================

#[derive(Debug, Clone)]
pub enum ChangedContent {
    File(PathBuf, String),
    Content(String, String),
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/crates/oxide/src/scanner/mod.rs#L35-L39)

둘 다 문자열 필드를 갖는다고 같은 자료로 취급하지 않습니다. 파일 경로는 존재하는지, 허용된 경로인지 확인한 뒤 읽어야 하지만, 내용 자체가 들어왔다면 이미 읽을 바이트를 갖고 있습니다. `scan_content`는 이 둘을 나누어 파일 검증이 필요한 경로와 바로 추출할 경로를 구별합니다. 외부 입력의 차이가 타입에서 먼저 드러납니다.

`scan`은 소스를 발견하고 추출한 다음 전체 후보 집합을 정렬해서 돌려줍니다. 반면 내부 `extract_candidates`는 이번에 새로 발견한 후보를 만들고 이전에 보았던 이름을 제거합니다. 반환 배열만 보면 비슷하지만 어느 수명의 결과인지가 다릅니다. 이 함수를 호출하는 통합은 전체 목록인지 추가분인지를 알고 있어야 합니다.

```rs
// =======================
// 예제 3.4: 읽은 내용에서 새 후보만 남기고 누적 (crates/oxide/src/scanner/mod.rs 221~248행)
// =======================
    fn extract_candidates(&mut self, blobs: Vec<Vec<u8>>, css_files: Vec<PathBuf>) -> Vec<String> {
        // Extract all candidates from the pre-read blobs
        let mut new_candidates = parse_all_blobs(blobs);

        // Extract all CSS variables from the CSS files
        if !css_files.is_empty() {
            let css_variables = extract_css_variables(read_all_files(
                css_files
                    .into_iter()
                    .map(|file| ChangedContent::File(file, "css".into()))
                    .collect(),
            ));

            new_candidates.extend(css_variables);
        }

        // Only keep candidates we haven't seen before
        for existing in self.candidates.iter() {
            new_candidates.remove(existing);
        }

        // Track new candidates for subsequent calls
        self.candidates.extend(new_candidates.iter().cloned());

        let mut result: Vec<String> = new_candidates.into_iter().collect();
        result.par_sort_unstable();

        result
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/crates/oxide/src/scanner/mod.rs#L221-L248)

이미 알고 있는 후보를 `new_candidates`에서 지운 뒤, 새 후보를 누적 집합에 넣습니다. '새 후보만 반환한다'와 '이전 후보를 잊는다'는 다른 말입니다. 원본은 이번 결과를 작게 만들면서도 스캐너 전체의 기억은 유지합니다. 파일에서 클래스를 지웠다는 이유로 이 집합의 항목이 여기서 자동 삭제되는 코드는 없습니다.

이 성질은 1장에서 본 코어 빌더의 추가 계약과 연결됩니다. 스캐너는 새 후보를 찾아 전달하고, 빌더는 그 후보를 누적할 수 있습니다. 두 층이 서로 다른 일을 하면서도 같은 방향으로 상태를 확장합니다. 제거를 포함한 완전한 재구성이 필요한 시점은 이 추가 경로 바깥의 수명 관리에서 판단해야 합니다.

또한 CSS 파일은 일반 소스와 다른 경로로 들어갑니다. 이 분기에서는 CSS 변수 사용을 추출해 후보 집합에 합칩니다. 스타일시트 안에 이미 쓰인 변수 때문에 테마 변수가 남아야 할 수 있기 때문입니다. 따라서 스캐너가 코어에 건네는 모든 문자열을 곧바로 '클래스 이름'이라고 부르면 정확하지 않습니다. 일부 문자열은 사용된 변수에 대한 정보입니다.

## valid가 아니라 valid looking입니다

추출기의 반환 타입은 이 장의 핵심을 주석으로 말해 줍니다.

```rs
// =======================
// 예제 3.5: 후보와 CSS 변수는 원본 바이트 구간을 빌립니다 (crates/oxide/src/extractor/mod.rs 24~37행)
// =======================
#[derive(Debug)]
pub enum Extracted<'a> {
    /// Extracted a valid looking candidate
    ///
    /// E.g.: `flex`
    ///
    Candidate(&'a [u8]),

    /// Extracted a valid looking CSS variable
    ///
    /// E.g.: `--my-variable`
    ///
    CssVariable(&'a [u8]),
}
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/crates/oxide/src/extractor/mod.rs#L24-L37)

`Candidate`의 설명은 유효한 후보가 아니라 유효해 보이는 후보입니다. 이 단계는 테마도, 등록된 사용자 정의 유틸리티도 받지 않습니다. `bg-brand`가 어떤 색을 뜻하는지 판단할 수 없으며, 그 판단을 하려고 들면 모든 스캔이 컴파일 환경에 묶여 버립니다. 대신 클래스일 가능성이 있는 구간을 보존합니다.

반환값이 `&[u8]`라는 점도 중요합니다. 추출할 때마다 새 문자열을 만들어 복사하는 대신 원본 입력의 바이트 구간을 빌립니다. Rust의 수명 표시는 결과가 원래 입력보다 오래 살아 있을 수 없다는 관계를 타입에 담습니다. 이 추출 단계에서 모든 결과를 소유 문자열로 바꾸지 않고, 집합을 모아 최종 결과를 만들 때 필요한 소유권을 마련할 수 있습니다.

구간을 나타내는 `Span`은 시작과 끝을 모두 포함하는 범위입니다.

```rs
// =======================
// 예제 3.6: 포함 범위로 바이트를 자르는 Span (crates/oxide/src/extractor/machine.rs 3~21행)
// =======================
#[derive(Debug, Clone, Copy)]
pub struct Span {
    /// Inclusive start position of the span
    pub start: usize,

    /// Inclusive end position of the span
    pub end: usize,
}

impl Span {
    pub fn new(start: usize, end: usize) -> Self {
        Self { start, end }
    }

    #[inline(always)]
    pub fn slice<'a>(&self, input: &'a [u8]) -> &'a [u8] {
        &input[self.start..=self.end]
    }
}
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/crates/oxide/src/extractor/machine.rs#L3-L21)

TypeScript의 `slice(start, end)`에 익숙한 독자는 끝 인덱스의 의미를 한 번 더 확인해야 합니다. 여기서는 `..=`로 끝을 포함합니다. 서로 다른 언어의 구현을 손으로 따라갈 때 같은 숫자를 그대로 옮기면 마지막 바이트를 빠뜨리기 쉽습니다. 타입 이름보다 실제로 구간을 자르는 연산을 읽어야 합니다.

스캐너가 뜻을 확정하지 않는다고 아무 문자나 무조건 결과로 만드는 것은 아닙니다. 후보의 시작과 끝, 괄호 균형, 문자열의 닫힘 같은 어휘적 조건은 확인합니다. 다만 '이 구간을 후보로 넘길 만한가'와 '이 후보로 실제 CSS를 만들 수 있는가'의 기준을 분리합니다. 느슨함은 검증의 부재가 아니라 검증 범위를 정한 결과입니다.

## 상태 기계 둘이 같은 위치를 읽습니다

**상태 기계(state machine)**는 읽은 문자에 따라 현재 상태와 다음 행동을 바꾸는 장치입니다. `CandidateMachine`은 이름 전체를 찾지만, 변형 부분과 유틸리티 부분의 자세한 문법은 각각의 하위 기계에 맡깁니다. 같은 위치에서 두 해석을 시작할 수 있도록 커서를 복제합니다.

```rs
// =======================
// 예제 3.7: 같은 위치에서 변형과 유틸리티를 각각 시도 (crates/oxide/src/extractor/candidate_machine.rs 73~102행)
// =======================
            let mut variant_cursor = cursor.clone();
            let variant_machine_state = self.variant_machine.next(&mut variant_cursor);

            let mut utility_cursor = cursor.clone();
            let utility_machine_state = self.utility_machine.next(&mut utility_cursor);

            match (variant_machine_state, utility_machine_state) {
                // No variant, but the utility machine completed
                (MachineState::Idle, MachineState::Done(utility_span)) => {
                    cursor.move_to(utility_cursor.pos + 1);

                    let span = match self.last_variant_end_pos {
                        Some(end_pos) => {
                            // Verify that the utility is touching the last variant
                            if end_pos + 1 != utility_span.start {
                                return self.restart();
                            }

                            Span::new(self.start_pos, utility_span.end)
                        }
                        None => utility_span,
                    };

                    // Ensure the span has valid boundary characters before and after
                    if !has_valid_boundaries(&span, cursor.input) {
                        return self.restart();
                    }

                    return self.done_span(span);
                }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/crates/oxide/src/extractor/candidate_machine.rs#L73-L102)

`hover`라는 글자를 읽는 동안 그것이 `hover:flex`의 변형인지 일반 단어인지 아직 확정되지 않을 수 있습니다. 한쪽 해석을 먼저 선택하고 다른 가능성을 버리면 뒤의 콜론을 만난 뒤 복구해야 합니다. 원본은 변형 기계와 유틸리티 기계를 같은 출발점에서 실행하고 두 결과의 조합을 봅니다.

복제하는 것은 입력 전체가 아니라 원본 바이트를 가리키는 커서와 위치입니다. `Cursor`는 입력 참조와 `pos`를 가진 작은 값입니다. 여러 해석을 시도하는 구조가 반드시 큰 입력 복사를 뜻하지는 않습니다. 탐색 상태와 실제 데이터를 분리하면 같은 자료를 여러 관점에서 읽을 수 있습니다.

변형이 없고 유틸리티만 완성되면 후보의 끝을 얻습니다. 이전 변형이 있었다면 그 끝 다음에 유틸리티가 바로 붙어 있는지 확인합니다. `hover: flex`처럼 사이에 공백이 있는 두 구간을 임의로 합쳐 `hover:flex`로 만들지 않습니다. 스캐너는 존재하는 문자열 구간을 찾는 장치이지, 분리된 조각을 조합해 새로운 이름을 만드는 실행기가 아닙니다.

그 뒤에는 후보 앞뒤 경계도 검사합니다. 긴 식별자 안에서 우연히 유틸리티처럼 보이는 부분을 발견했다고 모두 내보내면 불필요한 후보가 크게 늘어날 수 있습니다. 시작과 끝의 이웃 문자를 보고 독립된 구간으로 볼 수 있는지 확인합니다. 내부 문법이 맞는 것과 바깥 경계가 맞는 것을 따로 검사하는 구조입니다.

## 객체 키가 클래스일 수도 있습니다

변형 기계와 유틸리티 기계가 모두 성공한 경우에는 좀 더 미묘한 결정이 필요합니다. `hover:flex`라면 앞부분은 변형으로 이어져야 하지만, `{ underline: true }`라면 `underline`을 후보로 보존할 이유가 있습니다. 조건부 클래스 객체에 사용되는 모양과 만날 수 있기 때문입니다.

```rs
// =======================
// 예제 3.8: 콜론 뒤 공백이 있는 객체 키를 후보로 남기기 (crates/oxide/src/extractor/candidate_machine.rs 117~136행)
// =======================
                    } else {
                        // We know that there is no variant before this one.
                        //
                        // Edge case: JavaScript keys should be considered utilities if they are
                        // not preceded by another variant, and followed by any kind of whitespace
                        // or the end of the line.
                        //
                        // E.g.: `{ underline: true }`
                        //          ^^^^^^^^^^        Variant
                        //          ^^^^^^^^^         Utility (followed by `: `)
                        let after = cursor.input.get(utility_span.end + 2).unwrap_or(&b'\0');
                        if after.is_ascii_whitespace() || *after == b'\0' {
                            cursor.move_to(utility_cursor.pos + 2);
                            return self.done_span(utility_span);
                        }

                        self.start_pos = variant_span.start;
                    }

                    self.last_variant_end_pos = Some(variant_cursor.pos);
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/crates/oxide/src/extractor/candidate_machine.rs#L117-L136)

앞에 다른 변형이 없고 콜론 뒤가 공백 또는 입력 끝이면, 원본은 유틸리티 구간을 완성합니다. 주석이 제시한 객체 예제를 그대로 따라가 보면 같은 콜론이 왜 다른 결정을 만드는지 알 수 있습니다. 이미 붙은 변형이 있는지와 다음 문자가 무엇인지가 함께 필요합니다.

이것은 JavaScript 객체를 완전히 파싱한다는 뜻이 아닙니다. `true`의 값을 계산하거나 조건식의 실행 결과를 확인하지 않습니다. 객체처럼 보이는 텍스트 안에서도 클래스 이름이 될 만한 구간을 잃지 않으려는 어휘적 규칙입니다. 프레임워크마다 전체 문법 파서를 붙이는 대신, 후보 추출에 필요한 국소적인 경계를 처리합니다.

같은 파일의 `test_candidate_extraction`에는 이 입력의 기대값으로 `underline`과 `true`가 함께 적혀 있습니다. 따라서 일반 단어가 섞이는 것은 이 소스가 기록한 계약 안에 있습니다. 여기에서 Rust 테스트를 실행한 결과라고 말하는 것은 아니며, 읽은 테스트의 기대값이 어떤 정책을 드러내는지 설명하는 것입니다.

`true`를 제거하는 일을 이 기계에 넣으면 더 정확해 보일 수 있습니다. 하지만 앞으로 사용자가 `true`라는 정적 유틸리티를 등록할 수 있는지까지 스캐너가 알아야 한다면 환경 의존성이 생깁니다. 현재 구현은 텍스트 단계에서 남길 수 있는 이름을 보존하고, 실제 등록 여부는 컴파일러가 판단하도록 둡니다. 앞 단계의 확신을 과장하지 않는 설계입니다.

## 대괄호 안에서도 아무 문자나 허용하지 않습니다

임의 값은 스캐너가 특히 조심해야 하는 구간입니다. `w-[calc(100%-2rem)]`에는 괄호가 있고, `[content:'a_b']`에는 문자열이 있습니다. 가장 가까운 `]`에서 멈추기만 하면 안쪽 대괄호나 문자열을 잘못 자를 수 있습니다. `ArbitraryValueMachine`은 별도의 괄호 스택과 문자열 기계를 갖습니다.

```rs
// =======================
// 예제 3.9: 임의 값 내부의 여닫는 괄호 확인 (crates/oxide/src/extractor/arbitrary_value_machine.rs 63~87행)
// =======================
                Class::OpenParen | Class::OpenBracket | Class::OpenCurly => {
                    if !self.bracket_stack.push(cursor.curr()) {
                        return self.restart();
                    }
                    cursor.advance();
                }

                Class::CloseParen | Class::CloseBracket | Class::CloseCurly
                    if !self.bracket_stack.is_empty() =>
                {
                    if !self.bracket_stack.pop(cursor.curr()) {
                        return self.restart();
                    }
                    cursor.advance();
                }

                // End of an arbitrary value
                //
                // 1. All brackets must be balanced
                // 2. There must be at least a single character inside the brackets
                Class::CloseBracket
                    if start_pos + 1 != cursor.pos && self.bracket_stack.is_empty() =>
                {
                    return self.done(start_pos, cursor);
                }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/crates/oxide/src/extractor/arbitrary_value_machine.rs#L63-L87)

여는 괄호를 만나면 종류를 기억하고, 닫는 괄호는 마지막으로 연 종류와 맞아야 합니다. 바깥 대괄호의 끝은 내부 스택이 비었고 내용이 최소 한 글자 있을 때만 완성됩니다. 따라서 단순히 괄호 개수가 같다는 것만으로는 충분하지 않습니다. 순서와 바깥 경계를 함께 확인해야 합니다.

이 스택은 크기가 32인 고정 배열을 사용합니다. `push`는 배열이 가득 찼을 때 거짓을 반환하고, 호출한 상태 기계는 그 경우 후보 해석을 다시 시작합니다. 작은 버퍼를 사용한다는 결정과 넘쳤을 때의 행동이 연결되어 있습니다. 제한을 둔 자료구조라면 그 제한을 넘는 입력을 어떻게 처리하는지까지 읽어야 실제 계약이 보입니다.

값 안에서 따옴표를 만나면 문자열 기계에 넘깁니다. 문자열 안의 괄호는 바깥 균형에 포함되지 않아야 하기 때문입니다. 앞 장의 CSS 파서와 비슷한 원리이지만, 여기서는 클래스 후보를 위한 더 좁은 문자 조건을 함께 적용합니다. 모든 CSS 값 텍스트를 공백 포함 그대로 클래스 이름에 넣을 수 있다는 뜻은 아닙니다.

```rs
// =======================
// 예제 3.10: 문자열, 공백, 보간처럼 보이는 입력의 처리 (crates/oxide/src/extractor/arbitrary_value_machine.rs 89~109행)
// =======================
                // Start of a string
                Class::Quote => match self.string_machine.next(cursor) {
                    MachineState::Idle => return self.restart(),
                    MachineState::Done(_) => cursor.advance(),
                },

                // Any kind of whitespace is not allowed
                Class::Whitespace => return self.restart(),

                // String interpolation-like syntax is not allowed. E.g.: `[${x}]`
                Class::Dollar if matches!(cursor.next().into(), Class::OpenCurly) => {
                    return self.restart()
                }

                // Everything else is valid
                _ => cursor.advance(),
            };
        }

        self.restart()
    }
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/crates/oxide/src/extractor/arbitrary_value_machine.rs#L89-L109)

일반 공백이 나오면 후보를 재시작하고, 달러 기호 뒤에 여는 중괄호가 이어지는 보간 모양도 거절합니다. 이 코드는 프로그램의 변수를 평가하려는 시도를 하지 않습니다. 값이 완성된 텍스트로 존재하지 않으면 나중에 실행해서 얻을 이름을 스스로 합성하지 않습니다. 동적 클래스를 설명할 때 기억해야 할 경계가 바로 이것입니다.

예를 들어 색 이름을 변수로 받아 `bg-`와 `-500` 사이에 끼우는 템플릿은 런타임에 완성될 수 있지만, 스캐너가 그 실행 결과를 모두 알아낼 수는 없습니다. 반대로 조건에 따라 이미 완성된 `bg-red-500`과 `bg-blue-500` 중 하나를 고르는 문자열들이 소스에 있다면 각각을 발견할 기회가 있습니다. 차이는 조건식의 복잡도가 아니라 완성된 이름이 텍스트로 존재하는지입니다.

## 바깥 시도가 실패해도 안쪽 후보는 남깁니다

추출기에는 `in_flight_spans`라는 임시 구간 목록이 있습니다. 바깥 후보를 읽는 시도가 실패했다고 그동안 지나온 안쪽 구간을 모두 버리지는 않습니다. `[ClassPrefix('gap-y-4')]` 같은 입력은 전체가 하나의 유틸리티가 아니어도 내부에 유효해 보이는 이름이 있을 수 있습니다.

`extract_sub_candidates`는 지정된 범위에서 여는 대괄호를 찾아 그 다음 위치로 새 커서를 옮기고, 새 후보 기계로 안쪽을 다시 읽습니다. 여기서 재시도는 같은 실패를 무조건 반복하는 일반적인 재시도와 다릅니다. 바깥 문법으로 읽던 범위를 안쪽 후보라는 다른 관점에서 해석합니다. 처음 해석이 포괄하지 못한 국소 구간을 복구하는 것입니다.

그렇다면 바깥 후보도 성공하고 안쪽 후보도 발견되면 둘 다 내보내야 할까요? 원본은 겹치는 구간을 정리합니다.

```rs
// =======================
// 예제 3.11: 더 큰 후보에 포함된 내부 구간을 제거 (crates/oxide/src/extractor/mod.rs 213~231행)
// =======================
fn drop_covered_spans(mut spans: Vec<Span>) -> Vec<Span> {
    if spans.len() <= 1 {
        return spans;
    }

    spans.sort_by(|a, b| a.start.cmp(&b.start).then(b.end.cmp(&a.end)));

    let mut result = Vec::with_capacity(spans.len());
    let mut max_end = None;

    for span in spans {
        if max_end.is_none_or(|end| span.end > end) {
            result.push(span);
            max_end = Some(span.end);
        }
    }

    result
}
```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/crates/oxide/src/extractor/mod.rs#L213-L231)

시작 위치는 오름차순으로, 시작이 같을 때 끝 위치는 내림차순으로 정렬합니다. 같은 자리에서 시작하는 긴 구간이 먼저 오도록 만든 뒤, 지금까지의 가장 큰 끝보다 더 나아가는 구간만 남깁니다. 이미 남긴 후보 안에 완전히 포함되는 구간은 따로 보낼 필요가 없습니다.

여기에서 정렬은 CSS 출력 순서를 정하는 작업이 아닙니다. 원문에서 겹치는 구간을 정리하기 위한 정렬입니다. 뒤의 컴파일러도 정렬을 하지만 기준과 목적이 전혀 다릅니다. 이름이 같은 연산을 여러 단계에서 만났을 때는 무엇을 비교하고 어떤 정보를 버리는지부터 확인해야 합니다. 원본의 후보 위치 순서는 최종 CSS 우선순위의 근거가 되지 않습니다.

이 구조는 스캐너의 넓은 발견 정책을 조금 더 정확하게 보여 줍니다. 모든 부분 문자열을 무작정 내보내는 것이 아니라, 큰 후보가 성립하면 그 경계를 우선하고, 큰 후보가 성립하지 않을 때 안쪽의 가능성을 살립니다. 가능한 이름을 잃지 않으면서 중복과 조각을 줄이는 절충입니다. 어느 방향의 오류를 뒤 단계에서 복구할 수 있는지 고려한 선택으로 읽을 수 있습니다.

## CSS 변수는 정의보다 사용을 찾습니다

추출 결과에 CSS 변수가 따로 있다는 사실을 이제 다시 보겠습니다. 일반 소스에서 찾은 `--brand`는 외부에서 사용된 테마 변수라는 신호가 될 수 있습니다. CSS 파일을 처리하는 전용 경로는 조금 더 좁습니다. 변수 모양을 찾은 뒤 그 앞에 `var(`가 있는지 확인합니다.

`extract_variables_from_css`의 주석은 정의가 아니라 사용된 변수에 관심이 있다고 설명합니다. `--brand: red`라는 선언이 존재한다는 이유만으로 그 변수를 사용 중이라고 표시하면, 사용하지 않는 테마 변수를 정리하기 어려워집니다. 반면 `color: var(--brand)`는 실제 참조를 나타내므로 그 변수가 남아야 할 근거가 됩니다.

이 처리는 CSS 전체의 변수 의미를 평가하는 것은 아닙니다. 브라우저의 모든 상속 관계나 최종 계산값을 알아내는 단계가 아니라, 명시적인 변수 참조를 발견하는 단계입니다. 그래도 단순히 `--`로 시작하는 모든 텍스트를 같은 것으로 취급하는 것보다 목적에 맞는 정보를 전달합니다. 사용 추적에서 정의와 참조를 나누는 원리는 다른 언어의 의존성 분석에서도 반복해서 등장합니다.

1장의 빌더에서 `--`로 시작하는 입력을 `markUsedVariable`로 넘기던 분기가 여기와 이어집니다. 스캐너가 변수 사용을 알려주고, 테마는 그 표시를 기억하며, 최적화는 사용된 변수를 남깁니다. 여러 파일에 흩어진 코드가 같은 정보의 흐름을 완성합니다. 한 함수만 읽어서 변수 출력 정책을 설명하기 어려운 이유입니다.

## 확장자를 안다고 언어 전체를 실행하지는 않습니다

`pre_process_input`에는 확장자에 따른 전처리 목록이 있습니다. Markdown, Vue, Svelte, Rust 등 몇 가지 형식은 전처리기를 거치고, 목록에 없는 형식은 원래 내용을 그대로 사용합니다. '모든 파일을 완전히 똑같은 텍스트로 읽는다'고 단정하면 이 실제 분기를 놓칩니다.

```rs
// =======================
// 예제 3.12: 필요한 형식만 전처리한 뒤 공통 추출기로 전달 (crates/oxide/src/scanner/mod.rs 483~504행)
// =======================
pub fn pre_process_input(content: Vec<u8>, extension: &str) -> Vec<u8> {
    use crate::extractor::pre_processors::*;

    match extension {
        "clj" | "cljs" | "cljc" => Clojure.process(&content),
        "heex" | "eex" | "ex" | "exs" => Elixir.process(&content),
        "cshtml" | "razor" => Razor.process(&content),
        "haml" => Haml.process(&content),
        "json" | "jsonl" | "ndjson" => Json.process(&content),
        "md" | "mdx" => Markdown.process(&content),
        "pug" => Pug.process(&content),
        "rb" | "erb" => Ruby.process(&content),
        "slim" | "slang" => Slim.process(&content),
        "svelte" => Svelte.process(&content),
        "rs" => Rust.process(&content),
        "tt" | "tt2" | "tx" => TemplateToolkit.process(&content),
        "twig" => Twig.process(&content),
        "vue" => Vue.process(&content),
        _ => content,
    }
}

```

[원본 보기](https://github.com/tailwindlabs/tailwindcss/blob/c2b24dd15fed1c59dd521bd86082f520c9f5ad0d/crates/oxide/src/scanner/mod.rs#L483-L504)

그러나 전처리가 있다는 사실과 해당 언어의 프로그램을 실행한다는 사실도 다릅니다. 이 함수는 바이트 내용을 후보 추출에 맞게 준비해서 돌려줍니다. 런타임의 변수나 조건을 평가한 값이 반환 타입에 나타나지 않습니다. 언어별 표기 차이를 보정하는 책임과 프로그램 의미를 해석하는 책임을 구별해야 합니다.

그 뒤 공통 추출은 파일 내용들을 병렬 반복하고, 줄 경계로 나눈 조각에 추출기를 적용합니다. 결과는 집합으로 합쳐 중복을 제거합니다. 후보가 반복해서 등장하는 것이 일반적이므로, 최종 결과를 만드는 과정에서도 같은 이름을 계속 복사해 출력하지 않을 수 있습니다. 중복 제거가 한 곳에만 존재하는 것이 아니라 서로 다른 수명의 자료를 모으는 경계마다 나타납니다.

병렬 실행 때문에 파일 발견 순서가 최종 CSS에 그대로 영향을 주어서는 안 됩니다. 스캐너는 이름을 정렬해서 전달할 수 있고, 컴파일러는 다시 의미에 따른 정렬을 수행합니다. 각 단계가 자기 계약을 보장하므로 우연히 어떤 파일을 먼저 읽었는지가 스타일 우선순위의 규칙이 되지 않습니다. 8장에서 이 연결을 다시 확인하겠습니다.

## 느슨하게 찾고 엄격하게 생성합니다

스캐너가 내보낸 이름에 일반 단어가 섞여도 코어의 `compileCandidates`는 등록된 유틸리티와 변형, 값 해석 결과를 확인합니다. `class`, `true`, `flex`를 함께 주었다고 세 규칙이 모두 생겨야 하는 것은 아닙니다. 기본 환경에서 `flex`만 의미 있는 선언을 만들 수 있습니다. 발견 단계가 확정하지 않았던 결정을 여기에서 내립니다.

이 부의 `03-scanning-candidates/reading-boundary.test.ts`는 실제 `tailwindcss`에 그런 후보 목록을 직접 넣어, 넓은 목록을 받아도 유효한 규칙만 생성하는 경계를 확인합니다. 소스에 완성되지 않은 동적 이름을 전달했을 때 완성된 색상 클래스가 저절로 생기지 않는 것도 확인합니다. 이 검증은 Rust 스캐너의 실행 검증이 아니라, 스캐너 뒤에 있는 컴파일러 계약의 실행 검증입니다.

Rust의 실제 추출 동작은 이 장에서 읽은 상태 기계와 원본 테스트를 근거로 설명했습니다. 저장소의 검증 명령은 TypeScript 실습을 실행하며 Rust 도구 모음을 빌드하지 않습니다. 따라서 이 장의 증거를 읽을 때 소스에서 확인한 정책, 원본 테스트에 기록된 기대값, 여기에서 실행한 패키지 결과를 구별하면 좋습니다. 같은 결론을 말하는 것처럼 보여도 확인한 경계는 다릅니다.

미니 컴파일러의 추출 테스트는 완성된 이름과 동적 보간을 손으로 따라가는 데 사용할 수 있습니다. 소스 문자열을 입력하고 발견한 후보를 빌더에 넣어 보는 짧은 경로입니다. 그 경로를 확인한 다음에는 다시 원본으로 돌아와, 왜 별도의 상태 기계와 구간 정리, 변수 추적이 필요한지 읽는 편이 좋습니다. 작은 예는 질문을 선명하게 만들고, 답은 실제 코드에서 찾습니다.

## 정리하면

- 파일 탐색과 바이트에서 후보를 찾는 추출은 서로 다른 상태와 계약을 가집니다.
- 추출기는 유효해 보이는 구간을 찾으며, 테마나 등록된 유틸리티의 의미까지 확정하지 않습니다.
- 변형과 유틸리티 상태 기계는 같은 위치에서 별도로 시도하고 결과를 조합합니다.
- 문자열, 괄호, 앞뒤 경계와 부분 후보 복구가 발견의 정확도를 높입니다.
- CSS 변수 사용은 별도로 전달되며, 후보 목록의 누적과 최종 CSS 정렬은 구별됩니다.

제가 이 코드에서 중요하게 보는 것은 앞 단계가 모든 것을 알아야 좋은 파이프라인이 되는 것은 아니라는 점입니다. 알 수 없는 의미를 억지로 판정하지 않고, 뒤 단계가 판단할 수 있는 정보를 보존하는 편이 더 정확할 수 있습니다. 다만 그 느슨함은 책임을 미루는 말로 끝나지 않습니다. 뒤에서 실제로 엄격하게 판단하는 코드가 있어야 완성됩니다.

다음 장에서는 그 판단의 첫 단계인 `candidate.ts`를 읽습니다. 스캐너가 하나의 문자열로 넘긴 `hover:md:bg-red-500/50`을 변형, 루트, 값, 수정자로 나누되 값 안의 구분자를 건드리지 않는 방법을 살펴보겠습니다.
