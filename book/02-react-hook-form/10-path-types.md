# 10장. 중첩 필드 3: 경로를 타입으로 표현하기

이 장의 질문은 “`user.name`은 허용하고 `user.nmae`는 실행 전에 거부할 수 있는가”다. 3장은 문자열을 런타임에 해석했고, 9장은 그 문자열로 상태를 찾았다. 이제 값의 타입으로부터 가능한 경로 문자열의 집합을 만든다. 그 경로가 가리키는 값의 타입도 계산하여 이름과 값의 관계를 표현한다.

## string만 받는 API의 빈틈

지금 미니 코어의 name 인수는 string이다. 따라서 존재하지 않는 필드 이름도 컴파일된다. `setValue`가 중간 객체를 생성하므로 오타가 예외를 일으키지 않고 새로운 값을 만들 수도 있다. 오류 메시지를 읽는 쪽은 올바른 이름을 사용하고 쓰는 쪽은 오타를 사용하면 화면에 값이 나타나지 않는다.

모든 이름을 상수로 나열할 수도 있지만 중첩 객체와 배열이 늘면 수동 목록을 유지하기 어렵다. 값의 타입이 이미 이름 구조를 알고 있으므로 그 타입에서 경로를 계산하는 편이 중복을 줄인다. TypeScript의 템플릿 리터럴 타입(template literal type), 매핑 타입(mapped type), 조건부 타입(conditional type)을 조합하면 가능하다.

이 장의 타입은 미니 코어의 런타임 구현을 바꾸지 않는다. 별도 `pathTypes.ts`에서 경로 계산을 만들고 tsc로 검증한다. 모든 코어 메서드의 제네릭 API를 원본 수준으로 확장하면 학습 범위가 크게 늘어나므로, 여기서는 타입 알고리즘과 실제 값 읽기의 관계를 먼저 이해한다.

## 첫 단계: 최상위 키를 문자열 집합으로 본다

객체의 `keyof T`는 최상위 속성 이름의 유니온이다. 폼이 user와 age를 가지면 최상위 경로 후보는 그 두 이름이다. 하지만 user 안에 name이 있다면 user.name도 필요하다. 따라서 각 키에 대해 “현재 키 자체”와 “현재 키 뒤에 자식 경로를 붙인 문자열”을 함께 만들어야 한다.

재귀적으로 내려가기 전에 멈출 값을 정한다. 문자열의 내부 메서드나 Date의 메서드까지 필드 경로로 생성하면 유용하지 않다. 숫자와 boolean 같은 원시값, Date와 File처럼 폼에서 하나의 값으로 취급하는 브라우저 객체를 말단(leaf)로 둔다.

미니의 Leaf는 string, number, boolean, bigint, symbol, null, undefined, Date, File, FileList다. 원본 [`src/types/path/eager.ts` L30-L42](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/types/path/eager.ts#L30-L42)는 Primitive, BrowserNativeObject뿐 아니라 OpaqueType도 경계로 사용한다. 미니는 원본의 모든 불투명 타입 표식을 재현하지 않는다.

말단에서 `${K}`만 반환하고, 객체라면 `${K}`와 `${K}.${자식 경로}`를 합친다. 이 한 규칙이 대부분의 구조를 만든다. `user` 자체를 허용하는 이유는 전체 객체를 한 번에 읽거나 교체하는 API도 있기 때문이다. 가장 깊은 말단 이름만 생성하는 타입과는 다르다.

## 두 번째 단계: 키별 계산을 유니온으로 모은다

각 속성 K에 대한 경로를 계산한 객체형 매핑 타입을 만든 뒤 `[keyof T]`로 값 타입을 꺼내면, 모든 속성에서 나온 문자열을 하나의 유니온으로 모을 수 있다. 매핑 중 `-?`는 원래 속성이 optional이더라도 경로 목록 자체에 불필요한 optional 표시가 섞이지 않도록 한다.

객체 속성 이름에는 symbol도 있을 수 있지만 템플릿 문자열 경로는 문자열 이름을 사용한다. 그래서 K와 string의 교집합을 취한다. 어떤 속성을 폼 이름으로 표현할 수 있을지의 정책을 타입 수준에서도 정하는 것이다.

미니 구현의 객체 분기는 `Paths`의 마지막 줄이다. 한 줄이 짧다고 곧바로 외우기보다는 “키를 순회한다 → 각 키에서 Branch를 계산한다 → 계산 결과의 값들을 합친다”로 읽는다. 이 순서로 읽으면 재귀와 유니온이 한꺼번에 나타나도 역할이 나뉜다.

## 배열과 튜플은 같은 keyof로 처리하지 않는다

배열의 `keyof`에는 숫자 인덱스뿐 아니라 length와 메서드가 있다. 이것을 그대로 객체와 같은 방식으로 순회하면 `items.push` 같은 경로까지 생길 수 있다. 배열은 별도 분기로 들어가 원소 타입을 추론해야 한다.

일반 배열의 길이는 number다. 반면 튜플(tuple)의 length는 2 같은 숫자 리터럴이나 제한된 유니온이다. 따라서 `number extends T['length']`인지 검사하면 일반 배열과 고정 구조 튜플을 구분할 수 있다.

원본 [`src/types/path/common.ts` L1-L34](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/types/path/common.ts#L1-L34)의 IsTuple과 ArrayKey를 확인한다. 일반 배열에는 `${number}`가 들어가는 경로를 만들고, 튜플에는 실제 원소 인덱스 키만 사용한다.

미니 `TupleKeys`는 배열 공통 키를 제외해 `'0' | '1'` 같은 위치 키를 얻는다. 그러면 `[string, boolean]`에 대해 0번은 문자열, 1번은 boolean이라는 관계를 보존한다. 일반 배열처럼 모든 숫자 위치를 허용하면 2번 위치의 오타를 잡을 수 없다.

일반 배열의 `${number}`는 런타임의 유효한 범위 검사와 다르다. `items.42.price`가 타입상 맞더라도 실제 배열 길이가 2일 수 있다. 타입은 원소가 존재한다면 그 구조가 무엇인지 설명할 뿐, 현재 데이터의 길이를 증명하지 않는다. 3장의 get이 없는 값을 처리해야 하는 이유는 여전히 남는다.

## 세 번째 단계: 순환 구조에서 멈춘다

트리 노드 타입이 자기 자신을 자식으로 가질 수 있다. 모든 경로를 무한히 생성하려 하면 TypeScript의 재귀 한계에 부딪힌다. 단순히 “객체이면 계속 내려간다”는 알고리즘에는 중단 장치가 필요하다.

원본은 이미 지나온 타입을 TraversedTypes로 모으고, 새로 내려갈 타입이 그중 하나와 같은지 확인한다. 단순히 한 방향의 extends만 검사하면 더 좁거나 더 넓은 구조를 같은 타입으로 오해할 수 있으므로 상호 할당 가능성을 고려하는 equality 검사를 사용한다.

`labs/02-react-hook-form/mini/pathTypes.ts`

```ts
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false
type SeenBefore<Seen, Value> = Seen extends Value ? Equal<Seen, Value> extends true ? true : never : never
type Prev = [never, 0, 1, 2, 3, 4, 5, 6, 7, 8]
type TupleKeys<T extends readonly unknown[]> = Exclude<keyof T, keyof readonly unknown[]>
type Branch<K extends string | number, V, Seen, Depth extends number> =
  V extends Leaf ? `${K}`
    : true extends SeenBefore<Seen, V> ? `${K}`
      : `${K}` | `${K}.${Paths<V, Seen | V, Prev[Depth]>}`
```

SeenBefore는 이미 본 타입 유니온을 분배하여 새 Value와 정확히 같은 구성원이 있는지 찾는다. 반복 구조를 만나면 현재 키는 허용하지만 더 깊은 경로 생성은 멈춘다. 따라서 재귀 노드의 child 자체는 경로가 될 수 있지만 무한한 child.child.child를 생성하지 않는다.

이 정책은 런타임에서 깊은 트리를 처리할 수 없다는 뜻이 아니다. 문자열 경로 유틸리티와 정적 경로 유니온은 다른 계층이다. 타입이 무한한 경로를 모두 열거하지 않는 선택을 한 것이다. 동적 트리를 편집하는 API라면 별도의 이름 계약을 설계할 수 있다.

## 순환이 없어도 깊이 제한이 있다

이 기준 버전의 원본은 방문 타입 검사와 별개로 깊이 제한도 가진다. `D = 9`에서 시작하고 `Prev[D]`로 줄인다. 0 다음이 never이므로 최대 열 개의 경로 조각을 생성하는 구조다. 원본 common.ts의 Prev 설명과 eager 타입 테스트가 이 제한을 명시한다.

깊이 제한은 순환만 막기 위한 것이 아니다. 서로 다른 타입으로 아주 깊게 내려가는 객체나 큰 유니온에서 경로 조합이 폭발적으로 늘어나는 것을 제한할 수 있다. 타입 알고리즘에도 계산 비용이 있으며, 자동 완성의 편리함과 컴파일 부담 사이에서 경계를 정해야 한다.

미니도 같은 시작 깊이를 사용한다. 열한 번째 조각이 Path에 포함되지 않는지 타입 테스트로 확인한다. “재귀를 막는다”는 설명만으로 끝내지 않고 실제 허용 깊이를 검사하는 이유다.

`labs/02-react-hook-form/mini/pathTypes.ts`

```ts
type Paths<T, Seen = T, Depth extends number = 9> =
  [Depth] extends [never] ? never
    : T extends readonly (infer Item)[]
      ? number extends T['length']
        ? Branch<number, Item, Seen, Depth>
        : { [K in TupleKeys<T>]-?: Branch<K & string, T[K], Seen, Depth> }[TupleKeys<T>]
      : { [K in keyof T]-?: Branch<K & string, T[K], Seen, Depth> }[keyof T]

export type Path<T> = T extends unknown ? Paths<T> : never
```

`[Depth] extends [never]`는 조건부 타입의 분배를 막고 never 자체를 검사하기 위한 형태다. 마지막 Path의 `T extends unknown`은 반대로 입력 유니온의 각 구성원에 대해 경로 계산을 분배하려는 형태다. 대괄호를 붙이느냐에 따라 같은 extends 문법의 목적이 달라진다.

원본 [`eager.ts` L50-L74](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/types/path/eager.ts#L50-L74)도 내부 매개변수를 숨긴 공개 Path 타입을 제공하고 유니온을 분배한다. 사용자에게 방문 타입과 깊이 매개변수를 모두 노출하지 않아 API를 단순하게 유지한다.

## PathValue는 생성의 반대 방향이다

Path가 타입에서 문자열들을 생성한다면 PathValue는 타입과 문자열 하나를 받아 그 위치의 값 타입을 찾는다. 경로를 `${infer Key}.${infer Rest}`로 나누고, Key로 T를 인덱싱한 다음 Rest를 재귀적으로 처리한다.

마지막 조각이면 해당 속성의 타입을 반환한다. 키가 `${number}`이고 대상이 배열이면 원소 타입을 사용한다. 튜플에서는 문자열 인덱스가 실제 키에 포함되므로 정확한 원소 타입을 얻는다.

optional 속성이 있으면 undefined가 결과에 남아야 한다. `user?: { name: string }`의 `user.name`은 항상 string이라고 말할 수 없다. user 자체가 없을 수 있기 때문이다. 원본 [`eager.ts` L164-L192](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/types/path/eager.ts#L164-L192)는 이 optional 전파를 별도로 처리한다.

`labs/02-react-hook-form/mini/pathTypes.ts`

```ts
type ValueAt<T, P extends string> = T extends unknown
  ? P extends `${infer Key}.${infer Rest}`
    ? Key extends keyof T
      ? ValueAt<T[Key], Rest> | (undefined extends T[Key] ? undefined : never)
      : Key extends `${number}` ? T extends readonly (infer Item)[] ? ValueAt<Item, Rest> : never : never
    : P extends keyof T ? T[P]
      : P extends `${number}` ? T extends readonly (infer Item)[] ? Item : T extends undefined ? undefined : never : never
  : never

export type PathValue<T, P extends Path<T>> = ValueAt<T, P>
```

이 타입은 런타임 getter의 모든 결과를 완벽히 모델링하지 않는다. 일반 배열 인덱스가 실제 범위 안에 있는지 모르므로 배열 원소 타입에 항상 undefined를 더하는 식의 존재 보장을 하지는 않는다. 타입상 구조와 실제 데이터 존재를 구분해서 사용해야 한다.

## tsc가 실제로 검사하게 만든다

타입 설명을 문서에만 적으면 예제가 실제 컴파일러에서 성립하는지 알 수 없다. `pathTypes.test.ts`는 미니 Path와 설치된 원본 Path를 `expectTypeOf`로 비교한다. 객체, 배열, readonly 튜플, optional 속성, 자기 참조, 열 단계 제한을 확인한다.

같은 파일에는 올바른 경로를 받는 함수와 두 개의 예상 오류 호출이 있다. `pair.2`와 `user.missing`에 `@ts-expect-error`를 붙인다. 이것은 오류를 숨기기 위한 주석이 아니라 잘못된 이름이 반드시 거부되어야 한다는 타입 테스트다. 해당 호출이 더 이상 오류가 아니게 되면 tsc가 사용되지 않은 기대 오류 주석을 보고 실패한다.

Vitest 실행만으로 이 테스트를 완료했다고 말할 수 없다. 런타임 테스트 러너는 TypeScript를 변환하여 실행하므로 타입의 모든 의미를 검증하는 과정이 아니다. 루트의 `npx tsc --noEmit -p tsconfig.json`을 함께 실행해야 한다.

원본 [`src/__typetest__/path/eager.test-d.ts` L5-L69](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/__typetest__/path/eager.test-d.ts#L5-L69)도 튜플, 배열, 자기 참조, 깊이 제한을 검사한다. 소스 타입이 복잡할수록 테스트의 기대 타입을 먼저 읽고 구현을 따라가는 방법이 효과적이다.

## 작은 타입을 머릿속에서 전개한다

Profile에 user와 pair가 있다고 하자. user는 name 문자열을 가진 객체이고 pair는 문자열과 boolean의 튜플이다. 가장 바깥 Paths는 두 키를 순회한다. user의 Branch는 user 자체를 남기고 객체 내부로 내려간다. 내부 name은 Leaf이므로 name 뒤로 더 내려가지 않는다. 결과적으로 user와 user.name이 생긴다.

pair의 Branch도 pair 자체를 남긴다. 내부 Paths는 배열 분기에 들어가고 length가 고정되어 있으므로 튜플로 판단한다. TupleKeys는 0과 1을 남긴다. 두 원소는 모두 Leaf이므로 pair.0과 pair.1이 생긴다. pair.length나 pair.map은 나오지 않는다.

이제 pair를 boolean 배열로 바꾸면 튜플 분기가 아니라 일반 배열 분기로 간다. 원소 키는 특정 0이나 1이 아니라 number가 되고 템플릿 문자열은 pair 뒤에 숫자 문자열을 붙이는 형태가 된다. 이 차이가 `pair.2`의 허용 여부를 바꾼다.

각 단계에서 현재 키 자체를 남기는 규칙을 빼면 user나 pair 전체를 대상으로 하는 API가 제한된다. 반대로 Leaf에서도 계속 내려가면 문자열의 메서드까지 후보에 섞일 수 있다. 타입 구현의 각 조건은 단순히 컴파일러 오류를 피하기 위한 장식이 아니라 공개 API의 경로 집합을 결정한다.

## optional과 유니온의 분배를 구분한다

optional 속성은 그 위치의 값에 undefined가 포함된다는 의미를 가진다. 경로 이름 자체는 존재할 수 있으므로 user.name이라는 문자열 후보는 유지할 수 있다. 하지만 PathValue는 user가 없는 경우를 결과에 반영해야 한다. 경로의 허용과 읽기 결과의 가능성은 다른 계산이다.

유니온은 서로 다른 객체 모양 중 하나라는 의미다. 예를 들어 kind에 따라 email이 있거나 phone이 있는 폼이라면 각각의 구성원에서 가능한 경로를 계산해야 한다. 공개 Path의 분배 조건은 각 구성원의 경로를 모으는 데 사용된다.

모든 구성원에서 공통으로 존재하는 키만 허용하는 API를 원한다면 다른 계산이 필요하다. 원본 common.ts에는 공통 키나 경로 조각을 다루는 여러 도구가 있지만, eager Path의 공개 계약은 그 도구 전체와 같은 것이 아니다. 파일 이름이 path라고 해서 모든 타입이 같은 목적을 가진다고 생각하지 않는다.

TypeScript가 유니온을 분배하는 위치를 바꾸면 결과뿐 아니라 계산 비용도 달라질 수 있다. 따라서 `[T]`로 감싸거나 벗기는 변경을 단순한 스타일 수정처럼 하지 않는다. 입력 유니온과 never, optional 배열의 타입 테스트를 함께 확인해야 한다.

## 재귀 차단이 지나치게 빠르면 생기는 문제

SeenBefore를 단순히 `Value extends Seen`으로 바꾸었다고 상상해 보자. 더 좁은 객체가 이전의 넓은 객체에 할당 가능하다는 이유만으로 같은 타입처럼 판단될 수 있다. 그러면 실제로 더 내려갈 수 있는 필드 경로가 중간에서 사라진다.

반대로 구조가 같은 재귀 타입을 이름이 다르다는 이유로 다른 타입처럼 취급하면 끝나지 않을 수 있다. TypeScript의 구조적 타입 시스템에서는 이름보다 구조 관계가 중요하다. 원본이 상호 할당 가능성에 주의하는 이유다.

깊이 제한은 이 문제를 완전히 대체하지 않는다. 모든 재귀를 무조건 열 단계까지 생성하면 자기 참조 타입에도 긴 경로가 생겨 원본의 기대 타입과 다를 수 있다. 방문 타입 차단과 깊이 제한은 목적이 다르므로 둘을 함께 검사한다.

타입 테스트에서 자기 참조 Node와 깊지만 순환하지 않는 Deep을 따로 둔 이유도 이것이다. Node는 반복 구조의 중단을 확인하고 Deep은 최대 경로 길이를 확인한다. 둘을 하나의 사례로 합치면 어느 조건이 실제로 작동했는지 알기 어렵다.

## 런타임 API에 붙일 때의 다음 결정

Path와 PathValue를 얻으면 typed setValue를 만들고 싶어진다. 그러나 이름과 값 타입을 연결하는 것 외에도 전체 getValues, 이름 배열 조회, optional 기본값, 변환 출력 타입을 어떻게 노출할지 결정해야 한다. 원본의 많은 제네릭은 이런 API 표면을 연결한다.

실습에서는 타입 계산만 독립적으로 검증하여 메서드 계약 전체를 한꺼번에 복제하지 않았다. 확장한다면 먼저 setValue 하나에 P와 PathValue를 연결하고, 잘못된 값이 거부되는 타입 테스트를 추가하는 편이 좋다. 런타임 set 함수는 그대로 재사용할 수 있다.

외부 JSON은 typed setValue를 통과한다고 자동으로 검증되지 않는다. 호출자가 assertion으로 타입을 속이거나 런타임 데이터가 선언과 다를 수 있다. 경로 타입은 개발 중의 이름·값 관계를 돕고, 실제 입력 검증은 Zod나 내장 규칙의 책임으로 남는다.

## 타입 테스트 실패를 읽는 순서

Path<Profile>과 원본 Path<Profile>이 같지 않다는 오류를 받으면 곧바로 assertion을 추가하지 않는다. 먼저 객체 키, 배열 인덱스, 튜플 인덱스, optional, 재귀 차단 중 어느 종류의 경로가 추가되거나 사라졌는지 작은 타입으로 줄여 본다. 거대한 Profile 전체를 한 번에 보면 차이를 찾기 어렵다.

튜플 오류라면 TupleKeys가 배열 메서드를 제외하는지와 number가 허용되지 않는지 확인한다. optional 오류라면 Path 생성에서 이름이 사라졌는지, PathValue에서 undefined가 사라졌는지를 구분한다. 재귀 오류라면 SeenBefore의 동등성 검사와 Depth 감소를 따로 검사한다.

expectTypeOf는 이런 관계를 컴파일러에 묻는 도구다. 런타임에서 경로 문자열을 출력해 보는 것과 역할이 다르다. 타입이 지워진 뒤의 JavaScript는 Path 유니온을 순회할 수 없으므로 “실행해서 가능한 경로를 모두 확인한다”는 접근은 이 타입 알고리즘에 맞지 않는다.

예상 오류 주석은 잘못된 호출 바로 위에 짧은 이유를 적는다. 파일 전체의 타입 검사를 끄면 유효 경로가 잘못 거부되는 오류와 무효 경로가 통과하는 오류를 모두 숨기게 된다. 실습은 거부되어야 하는 두 호출만 표시하고 나머지 코드는 정상 타입 검사에 맡긴다.

## 타입의 문자열과 데이터의 문자열을 구분한다

PathValue가 string을 반환한다는 것은 해당 필드에 아무 문자열이나 저장해도 도메인에서 유효하다는 뜻이 아니다. 이메일 필드는 타입상 string이어도 형식 검증이 필요하고, 사용자 이름은 길이나 금지어 규칙을 가질 수 있다. 타입은 구조 관계를 표현하고 검증은 허용 값을 제한한다.

반대로 스키마가 성공했다고 모든 문자열 필드 이름이 올바르게 작성되었다는 뜻도 아니다. 오타 경로에 값이 저장되면 스키마가 예상 필드 누락으로 실패할 수 있다. 타입 경로와 런타임 검증은 서로 대체하지 않고 다른 종류의 실수를 막는다.

배열 인덱스는 이 구분을 특히 잘 보여 준다. `items.42.price`는 원소 구조상 유효하지만 현재 데이터에 42번이 없을 수 있다. UI에서 현재 fields를 순회하며 얻은 index를 사용하는 것과 외부 문자열에서 임의의 index를 받는 것은 다른 신뢰 경계다.

깊이 제한도 데이터 제한과 같지 않다. Path가 열한 번째 조각을 생성하지 않는다고 JSON 데이터가 그 깊이를 가질 수 없는 것은 아니다. 해당 API의 자동 경로 타입이 어디까지 지원하는지를 정한 것이다. 더 깊은 동적 데이터가 필요하면 제한을 무작정 제거하기 전에 컴파일 비용과 API 사용성을 함께 검토해야 한다.

이렇게 역할을 나누면 타입 코드의 복잡함을 줄 수 있다. 모든 런타임 사실을 타입에서 증명하려 하기보다, 정적 구조에서 얻을 수 있는 관계를 정확하게 표현하고 나머지는 실제 값과 테스트로 확인한다.

## 원본과의 차이

- Path와 PathValue만 구현한다. ArrayPath, FieldPathByValue 등 파생 API 전체를 복제하지 않는다.
- 원본의 OpaqueType과 any 관련 모든 특수 처리를 포함하지 않는다.
- 미니 코어의 모든 메서드를 이 타입으로 제네릭화하지 않았다. 타입 알고리즘은 별도 모듈과 타입 테스트에서 실행한다.
- 점 경로를 생성한다. 런타임 파서가 허용하는 모든 대괄호 별칭을 열거하지 않는다.
- 타입은 현재 배열 길이나 외부 데이터의 유효성을 증명하지 않는다.

## 정리와 연습

경로 타입은 키를 문자열로 바꾸고 자식 경로를 붙이는 재귀 계산이다. 배열과 튜플을 나누고, 말단 타입과 방문 타입, 최대 깊이를 정해야 계산이 끝난다. PathValue는 경로를 반대로 분해하여 값 타입을 찾으며 optional 정보를 보존한다.

1. 튜플을 일반 배열로 바꿨을 때 허용되는 이름과 값 타입이 어떻게 달라지는지 타입 테스트를 작성하라. 해답 방향은 고정 인덱스와 `${number}`의 차이다.
2. 열 단계와 열한 단계 타입을 직접 만들고 제한을 확인하라. 해답 방향은 시작 깊이와 never 종료가 만드는 조각 수다.
3. 미니 `setValue`의 타입 래퍼를 설계하라. 해답 방향은 P를 Path로 제한하고 value를 PathValue로 연결하되 런타임 구현을 중복하지 않는 것이다.
4. optional 배열의 원소 경로를 읽을 때 undefined가 어떻게 전파되는지 검사하라. 해답 방향은 배열 존재와 원소 존재를 구분하는 것이다.
