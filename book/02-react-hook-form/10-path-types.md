# 10장. 중첩 필드 3: 이름을 문자열보다 좁게 봅니다

`profile.name`을 `profile.nmae`로 잘못 적어도 자바스크립트 문자열로는 아무 문제가 없습니다. 앞에서 읽은 `set`은 없는 경로를 만들 수 있으므로, 오타가 예외 대신 새로운 데이터가 될 수도 있습니다. 저는 이 점 때문에 경로 타입을 자동완성 기능 정도로만 보지 않게 됐습니다. 실행 전에 주소와 값의 관계를 좁히는 별도의 계약이 필요합니다.

React Hook Form은 `FieldPath`와 `FieldPathValue`로 그 계약을 표현합니다. 이번 장에서는 실제 `types/path/eager.ts`와 `common.ts`를 읽습니다. 타입을 비슷하게 다시 만드는 대신 설치된 패키지의 타입을 가져와 컴파일러로 결과를 확인하겠습니다. 런타임에서 어떤 문자열을 처리할 수 있는지와 타입이 어떤 문자열을 만들어 주는지는 구분해서 봅니다.

## 경로는 가능한 문자열의 집합입니다

`{ profile: { name: string }, age: number }`라는 타입이 있다면 최상위 경로는 profile과 age입니다. profile 안으로 내려가면 profile.name도 가능합니다. 따라서 경로 타입은 하나의 문자열이 아니라 이 이름들의 유니온입니다. 중간 객체 경로도 포함하므로 profile 전체를 읽거나 바꾸는 API도 표현할 수 있습니다.

이 집합을 만들기 위해 **매핑 타입(mapped type)**으로 키를 순회하고, **템플릿 리터럴 타입(template literal type)**으로 부모 이름과 자식 경로를 연결합니다. 실행 시 문자열을 합치는 코드와 모양은 비슷하지만 컴파일 시 타입 계산입니다. 생성된 유니온이 런타임 배열로 존재하는 것은 아닙니다.

이 차이는 성능을 말할 때도 중요합니다. 타입이 복잡해지면 에디터와 컴파일러의 계산 비용은 늘 수 있지만, 그 타입 선언 자체가 브라우저에서 매 입력마다 실행되는 것은 아닙니다. 런타임 경로 유틸리티의 비용과 타입 경로 생성의 비용은 서로 다른 곳에서 발생합니다.

타입이 경로를 열거한다고 모든 경로의 값이 실행 중 존재한다고 보장하지도 않습니다. 선택적 부모가 없을 수 있고 배열에 그 인덱스가 없을 수도 있습니다. 타입은 모델의 가능 범위를 표현하며, 현재 인스턴스의 상태는 런타임 값이 정합니다. 이 둘을 혼동하면 타입이 통과한 이름에 대해 존재 확인을 생략하게 됩니다.

## PathImpl은 현재 이름을 먼저 남깁니다

```ts
// =======================
// 예제 10.1: 말단과 재귀 경로를 구분하는 타입 (src/types/path/eager.ts 30~42행)
// =======================
type PathImpl<
  K extends string | number,
  V,
  TraversedTypes,
  D extends number = 9,
> = V extends Primitive | BrowserNativeObject | OpaqueType
  ? `${K}`
  : // Check so that we don't recurse into the same type
    // by ensuring that the types are mutually assignable
    // mutually required to avoid false positives of subtypes
    true extends AnyIsEqual<TraversedTypes, V>
    ? `${K}`
    : `${K}` | `${K}.${PathInternal<V, TraversedTypes | V, Prev[D]>}`;
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/types/path/eager.ts#L30-L42)

`K`는 현재 키이고 `V`는 그 위치의 값 타입입니다. 원시값, 브라우저 네이티브 객체, opaque 타입이면 현재 키 문자열만 반환합니다. 그 안으로 더 내려가지 않습니다. 날짜의 메서드나 파일의 내부 속성을 폼 필드 이름으로 자동 열거하지 않으려는 경계입니다.

그 밖의 객체는 현재 키와 더 깊은 경로를 합친 유니온을 만듭니다. 앞쪽의 현재 키가 빠지면 말단 경로만 남아 부모 객체 전체를 다루는 API를 표현하기 어려워집니다. 원본은 중간 경로와 말단 경로를 모두 열거합니다. 이것은 일반적인 “리프 키만 구하기” 타입과 다른 계약입니다.

`BrowserNativeObject`에는 날짜, 파일 목록, 파일이 포함됩니다. 런타임에서는 객체이지만 폼에서 하나의 값으로 다루는 종류입니다. 모든 객체 속성을 무조건 재귀로 걷는 타입은 이런 값의 메서드까지 경로 후보로 만들어 에디터를 복잡하게 할 수 있습니다. 멈출 값 종류를 명시하는 것이 타입 설계의 중요한 부분입니다.

`OpaqueType`도 같은 자리에 있습니다. 기준 버전은 선언 병합으로 등록한 풍부한 외부 값 타입을 말단으로 취급할 수 있는 레지스트리를 갖습니다. 이 책의 실습에서는 전역 선언을 추가해 다른 장의 타입 계산을 바꾸지 않습니다. 다만 재귀 타입이 외부 객체를 무한히 해석하지 않도록 확장 경계를 제공한다는 점을 읽습니다.

## 재귀 타입도 같은 장소를 다시 만날 수 있습니다

`type Node = { child: Node }`처럼 자기 자신을 가리키는 타입을 생각해 봅시다. 단순히 모든 객체 키를 재귀로 이어 붙이면 child.child.child를 끝없이 만들려 합니다. 원본의 `TraversedTypes`는 이미 지나온 타입들을 기억하고, 같은 타입을 다시 만나면 현재 키에서 멈춥니다.

```ts
// =======================
// 예제 10.2: 지나온 타입 중 정확한 일치를 찾기 (src/types/path/eager.ts 17~21행)
// =======================
type AnyIsEqual<T1, T2> = T1 extends T2
  ? IsEqual<T1, T2> extends true
    ? true
    : never
  : never;
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/types/path/eager.ts#L17-L21)

`AnyIsEqual`은 단순히 한쪽이 다른 쪽에 할당 가능한지만 보지 않고 `IsEqual`까지 사용합니다. 주석은 하위 타입을 이미 방문한 타입으로 잘못 판단하지 않도록 상호 할당 가능성을 확인한다고 설명합니다. 너무 넓은 비교로 순회를 끊으면 실제로 가능한 하위 경로가 사라질 수 있습니다.

여기서 방문 기록은 런타임 객체 참조의 집합이 아닙니다. 타입스크립트의 구조적 타입 관계를 이용한 누적 타입입니다. 값이 같은 객체인지 비교하는 WeakSet과는 다른 세계입니다. 5장의 깊은 비교에서 순환을 막던 방문 쌍과 목적은 닮았지만 구현과 보장 범위는 다릅니다.

원본 타입 테스트는 자기 참조 타입에서 경로가 한 단계에서 멈추는지 확인합니다. 동시에 유니온과 선택적 하위 타입이 섞여도 잘못 멈추지 않는 사례를 둡니다. 재귀 종료만 확인하면 안전해 보여도 필요한 경로를 너무 많이 버릴 수 있습니다. 종료와 표현력을 함께 검사해야 합니다.

타입 경로가 재귀 모델의 모든 깊이를 허용하지 않는다는 점도 사용자가 알아야 합니다. 무한 구조를 유한한 자동완성 목록으로 완벽하게 펼칠 수는 없습니다. 원본은 순환을 발견하면 멈추는 계약을 고릅니다. 임의 깊이의 재귀 편집 UI라면 정적으로 열거한 경로 타입의 범위를 별도로 고려해야 합니다.

## 깊이 제한은 숫자를 하나씩 줄입니다

```ts
// =======================
// 예제 10.3: 경로 깊이를 줄이는 표 (src/types/path/common.ts 3~8행)
// =======================
/**
 * Decrement table for path depth limiting.
 * Prev[N] = N − 1 for N ≥ 1; Prev[0] = never (signals recursion stop).
 * Path traversal types default to D = 9, yielding a max of 10 path segments.
 */
export type Prev = [never, 0, 1, 2, 3, 4, 5, 6, 7, 8, ...0[]];
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/types/path/common.ts#L3-L8)

기준 버전은 순환 탐지 외에 깊이 제한도 둡니다. `Prev`는 숫자 인덱스로 이전 깊이를 얻는 튜플입니다. 기본 깊이는 9이고, 현재 키를 포함해 최대 열 구간의 경로를 만듭니다. 0의 다음은 never여서 재귀를 멈춥니다. 주석이 이 숫자의 의미를 직접 설명합니다.

순환이 없는 타입도 아주 깊거나 넓을 수 있습니다. 매 단계에서 여러 키를 펼치면 가능한 경로 조합이 늘어나고 컴파일러 부담도 커집니다. 같은 타입을 다시 만나는지 확인하는 것만으로는 이런 구조를 제한할 수 없습니다. 순환과 깊이는 다른 종료 조건이므로 둘을 함께 둡니다.

이 제한은 런타임 get과 set이 열 단계까지만 작동한다는 뜻이 아닙니다. 문자열을 순회하는 런타임 코드에는 같은 깊이 인자가 없습니다. 타입이 자동으로 생성하는 경로의 범위와 실행 중 순회 가능한 경로의 범위가 달라질 수 있습니다. 보장을 설명할 때 어느 층의 제한인지 명시해야 합니다.

실습에서는 열 구간 경로가 포함되고 열한 구간 경로는 포함되지 않는지 컴파일 시간에 확인합니다. 실제 타입에 `Extract`를 적용해 잘못된 경로와의 교집합이 never인지 검사하면 오류 억제 주석 없이도 부정 사례를 표현할 수 있습니다. 원본의 eager 타입 테스트도 이 깊이 경계를 별도로 검증합니다.

## 객체와 배열을 같은 keyof로 처리하지 않습니다

```ts
// =======================
// 예제 10.4: 튜플·일반 배열·객체의 경로 생성 (src/types/path/eager.ts 50~62행)
// =======================
type PathInternal<T, TraversedTypes = T, D extends number = 9> = [D] extends [
  never,
]
  ? never
  : T extends ReadonlyArray<infer V>
    ? IsTuple<T> extends true
      ? {
          [K in TupleKeys<T>]-?: PathImpl<K & string, T[K], TraversedTypes, D>;
        }[TupleKeys<T>]
      : PathImpl<ArrayKey, V, TraversedTypes, D>
    : {
        [K in keyof T]-?: PathImpl<K & string, T[K], TraversedTypes, D>;
      }[keyof T];
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/types/path/eager.ts#L50-L62)

`PathInternal`은 먼저 깊이가 never인지 확인합니다. 그다음 readonly 배열 계열인지 보고, 배열이면 튜플인지 다시 나눕니다. 일반 객체는 `keyof T`를 순회합니다. 배열을 객체와 똑같이 순회하면 length와 메서드 같은 키가 섞일 수 있으므로 별도 경로가 필요합니다.

객체 분기의 `-?`는 매핑 과정에서 선택적 속성 표시를 제거합니다. 경로 후보가 선택적 속성 때문에 undefined를 포함하는 형태로 흐트러지지 않도록, 이름을 모으는 계산과 값이 없을 가능성을 나눕니다. 선택적 값의 부재는 뒤에서 읽을 `PathValue`가 표현합니다. 이름의 존재 가능성과 해당 값의 존재 보장은 다른 문제입니다.

`K & string`은 문자열로 이어 붙일 수 있는 키 범위에 맞춥니다. 런타임 객체는 심벌 키도 가질 수 있지만 폼 경로는 문자열 주소입니다. 모든 자바스크립트 키를 동일하게 경로 문자열로 바꿀 수는 없습니다. 공개 API가 사용하는 주소의 표현 범위를 타입에도 반영합니다.

결과의 마지막에 `[keyof T]`로 인덱싱하면 매핑 객체의 각 속성에 계산한 경로 타입들이 하나의 유니온으로 모입니다. 키마다 결과를 만든 뒤 값들을 합치는 방식입니다. 이 패턴을 이해하면 뒤의 값별 경로 필터도 같은 구조로 읽을 수 있습니다.

## 튜플의 0과 배열의 number는 다른 정보입니다

```ts
// =======================
// 예제 10.5: 길이 타입으로 튜플을 구분 (src/types/path/common.ts 31~33행)
// =======================
export type IsTuple<T extends ReadonlyArray<any>> = number extends T['length']
  ? false
  : true;
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/types/path/common.ts#L31-L33)

일반 배열의 length는 number입니다. 반면 고정 튜플의 length는 구체적인 숫자 리터럴입니다. number가 그 길이 타입에 들어갈 수 있는지 확인하면 둘을 구분할 수 있습니다. 길이를 실제로 재는 함수가 아니라 타입에 담긴 정보의 구체성을 검사합니다.

튜플에서는 `TupleKeys`로 배열 공통 키를 제외한 자체 인덱스를 얻습니다. 두 원소 튜플이면 0과 1 경로를 만들 수 있고, 없는 2를 자동으로 허용하지 않습니다. 각 위치의 값 타입도 다를 수 있으므로 `T[K]`로 위치별로 계산합니다. 문자열과 숫자가 나란히 있는 튜플에서 이 차이가 중요합니다.

일반 배열에서는 길이를 알 수 없으므로 `ArrayKey`, 즉 number를 사용합니다. 결과는 특정 인덱스 목록이 아니라 숫자 문자열 패턴을 포함하는 경로입니다. 이것은 현재 배열에 42번 원소가 있다는 보장이 아니라 그 위치의 원소 타입이 무엇인지 표현하는 방식입니다.

타입이 숫자 문자열을 허용한다고 모든 문자열이 브라우저 배열의 유효한 인덱스라는 뜻도 아닙니다. 타입스크립트의 숫자 템플릿 범위와 런타임 배열 인덱스 규칙은 완전히 같은 검증기가 아닙니다. 실제 UI에서는 `fields.map`에서 얻은 인덱스처럼 현재 배열의 위치를 사용하는 것이 자연스럽습니다.

원본 타입 테스트는 일반 배열의 42번 경로도 값 타입을 계산할 수 있는지 확인합니다. 이 테스트는 배열 길이의 런타임 존재성을 검증하는 것이 아닙니다. 무엇을 증명하는 테스트인지 구분하면 타입 테스트의 숫자가 오해를 낳지 않습니다.

## 유니온은 한 번에 합치지 않고 갈라서 계산합니다

```ts
// =======================
// 예제 10.6: 유니온의 각 구성원을 따로 펼치는 공개 Path (src/types/path/eager.ts 72~79행)
// =======================
// We want to explode the union type and process each individually
// so assignable types don't leak onto the stack from the base.
export type Path<T> = T extends any ? PathInternal<T> : never;

/**
 * See {@link Path}
 */
export type FieldPath<TFieldValues extends FieldValues> = Path<TFieldValues>;
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/types/path/eager.ts#L72-L79)

`T extends any`는 모든 타입을 느슨하게 허용하기 위한 단언이 아닙니다. 조건부 타입의 분배를 사용해 유니온의 각 구성원을 따로 처리하려는 표현입니다. 주석도 할당 가능한 타입들이 방문 스택에 섞이지 않도록 유니온을 개별적으로 처리한다고 설명합니다.

예를 들어 두 종류의 폼 모델이 유니온이면 각각의 경로 후보를 계산한 뒤 합칩니다. 처음부터 공통 키만 대상으로 삼으면 한쪽 모델에만 있는 이름을 잃을 수 있습니다. 경로 집합을 만드는 목적에 맞춰 유니온을 분배합니다. 반면 어떤 값에 안전하게 공통 접근할 수 있는지를 묻는 타입은 다른 결론을 선택할 수 있습니다.

이 차이는 common.ts의 다른 도우미와 비교할 때도 보입니다. 일부 키 도우미는 유니온의 겹치는 키를 구하는 역할을 합니다. 같은 파일 묶음에 있다고 모든 타입이 같은 유니온 정책을 사용하는 것은 아닙니다. 타입 이름과 사용 목적을 함께 읽어야 합니다.

공개 `FieldPath`는 이 `Path`의 별칭입니다. 사용자에게는 폼 필드라는 문맥을 드러내고, 내부에서는 경로 계산을 재사용합니다. 실행 코드가 추가되는 래퍼가 아니라 타입 의미를 붙이는 이름입니다. 재사용성과 사용자 API의 어휘를 분리한 작은 선택입니다.

## FieldArrayPath는 모든 배열 경로가 아닙니다

```ts
// =======================
// 예제 10.7: 객체 행 배열 경로를 고르는 분기 (src/types/path/eager.ts 88~110행)
// =======================
type ArrayPathImpl<
  K extends string | number,
  V,
  TraversedTypes,
  D extends number = 9,
> = V extends Primitive | BrowserNativeObject | OpaqueType
  ? IsAny<V> extends true
    ? string
    : never
  : V extends ReadonlyArray<infer U>
    ? U extends Primitive | BrowserNativeObject | OpaqueType
      ? IsAny<V> extends true
        ? string
        : never
      : // Check so that we don't recurse into the same type
        // by ensuring that the types are mutually assignable
        // mutually required to avoid false positives of subtypes
        true extends AnyIsEqual<TraversedTypes, V>
        ? never
        : `${K}` | `${K}.${ArrayPathInternal<V, TraversedTypes | V, Prev[D]>}`
    : true extends AnyIsEqual<TraversedTypes, V>
      ? never
      : `${K}.${ArrayPathInternal<V, TraversedTypes | V, Prev[D]>}`;
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/types/path/eager.ts#L88-L110)

이름만 보면 배열에 도달하는 모든 경로를 만들 것 같지만, 구현은 원시값 배열을 일반적인 필드 배열 대상으로 고르지 않습니다. 원소가 원시값이나 브라우저 네이티브 객체이면 never로 빠지는 조건이 있습니다. `useFieldArray`가 다루는 객체 행의 경로와 단일 배열값 필드의 경로가 구분됩니다.

앞 장에서 본 fruits 문자열 배열과 users 객체 배열의 차이를 타입에서도 만날 수 있습니다. fruits는 일반 `FieldPath`로는 사용할 수 있지만 `FieldArrayPath`의 대상에서 빠질 수 있습니다. users는 행 객체를 추가하고 이동하는 훅의 대상으로 표현됩니다. 같은 배열 자료형을 가진 값도 API의 목적에 따라 경로 집합이 달라집니다.

원본 타입 테스트는 이 동작을 명시합니다. 객체 배열 안에 문자열 배열 속성이 있어도 모든 문자열 배열 경로를 자동으로 필드 배열 경로에 포함시키지는 않습니다. 소스 주석의 짧은 예시만 읽기보다 실제 조건식과 타입 테스트의 기대값을 함께 확인해야 합니다. 타입 주석은 방향을 설명하고 컴파일된 조건은 세부 계약을 정합니다.

any를 만났을 때는 string으로 넓히는 분기도 있습니다. 구체적인 모델 정보가 없으면 정밀한 경로 계산을 유지할 수 없기 때문입니다. any가 편리한 대신 자동완성과 오타 검출의 범위를 줄인다는 사실이 타입 구현에 직접 드러납니다. 폼 모델을 구체적으로 선언할수록 경로 타입이 제공할 수 있는 정보도 늘어납니다.

## PathValue는 주소를 반대 방향으로 읽습니다

경로를 생성했다면 이제 그 경로의 값 타입을 구해야 합니다. `setValue`가 이름만 제한하고 값은 무엇이든 받는다면 안전성은 절반뿐입니다. 이름이 age면 숫자, profile.name이면 문자열을 요구하도록 이름과 값을 연결해야 합니다.

```ts
// =======================
// 예제 10.8: 점 경로를 따라 값 타입 계산 (src/types/path/eager.ts 171~191행)
// =======================
type PathValueImpl<T, P extends string> = T extends any
  ? P extends `${infer K}.${infer R}`
    ? K extends keyof T
      ? undefined extends T[K]
        ? PathValueImpl<T[K], R> | undefined
        : PathValueImpl<T[K], R>
      : K extends `${ArrayKey}`
        ? T extends ReadonlyArray<infer V>
          ? PathValueImpl<V, R>
          : never
        : never
    : P extends keyof T
      ? T[P]
      : P extends `${ArrayKey}`
        ? T extends ReadonlyArray<infer V>
          ? V
          : T extends undefined
            ? undefined
            : never
        : never
  : never;
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/types/path/eager.ts#L171-L191)

`P`가 점을 포함하면 첫 키 K와 나머지 경로 R로 나눕니다. K가 현재 타입의 키라면 해당 값으로 내려가고, 숫자 경로이며 배열이면 원소 타입으로 내려갑니다. 점이 더 없으면 그 위치의 값 타입을 반환합니다. 런타임 get의 순회와 닮았지만 결과는 실제 값이 아니라 타입입니다.

선택적 부모에서는 undefined를 결과에 더하는 조건이 있습니다. `profile?: { name: string }`이면 name 자체가 필수여도 profile이 없을 수 있습니다. 깊은 경로를 읽는 값은 문자열만으로 표현할 수 없습니다. 경로가 유효하다는 사실과 읽은 값이 항상 존재한다는 사실을 나누는 구현입니다.

선택적 배열도 마찬가지입니다. 배열 자체가 없을 수 있다면 원소 경로의 값 타입에 undefined가 포함될 수 있습니다. 원본 테스트는 객체, 튜플, 배열을 여러 층 거쳐 선택적 배열에 도달하는 사례를 따로 둡니다. 한 단계의 optional 처리만 맞아도 깊은 경로에서 가능성을 잃을 수 있기 때문입니다.

반대로 일반 배열의 모든 인덱스 읽기에 길이 부족의 undefined를 자동으로 붙이는 모델은 아닙니다. 이 타입은 배열 원소 타입과 선택적 부모의 정보를 계산합니다. 현재 길이의 존재성은 런타임 문제로 남습니다. 타입의 정밀도를 설명할 때 포함하는 불확실성과 포함하지 않는 불확실성을 함께 말해야 합니다.

## 여러 경로는 같은 순서의 결과 튜플이 됩니다

`FieldPathValues`는 경로 목록의 각 위치를 순회해 `FieldPathValue`를 적용합니다. 이름 목록이 name, age 순서라면 결과 타입도 문자열, 숫자 순서가 됩니다. 모두를 문자열 또는 숫자의 배열로 합치지 않고 위치 관계를 유지합니다. `useWatch`나 여러 이름 읽기에서 이 정보가 유용합니다.

이 계약을 유지하려면 호출자가 경로 목록의 구체성을 잃지 않아야 합니다. 일반 string 배열로 넓어진 값은 각 위치가 어떤 경로인지 알 수 없습니다. readonly 튜플이나 문맥상 추론을 통해 경로 목록을 보존하면 결과도 더 정확해질 수 있습니다. 타입 계산이 정교해도 입력 타입 정보가 사라지면 복원할 수 없습니다.

실습은 실제 패키지 타입에 두 경로를 넣고 결과가 정해진 순서의 튜플인지 검사합니다. 런타임에서도 `getValues`로 같은 순서의 값을 읽어 연결을 확인합니다. 타입만 맞고 구현의 반환 순서가 다르면 사용자 코드는 여전히 틀리므로 양쪽 계약을 함께 보는 것입니다.

## 값 타입으로 경로를 다시 걸러낼 수 있습니다

```ts
// =======================
// 예제 10.9: 지정한 값 타입을 가진 경로만 선택 (src/types/path/eager.ts 239~246행)
// =======================
export type FieldPathByValue<TFieldValues extends FieldValues, TValue> = {
  [Key in FieldPath<TFieldValues>]: FieldPathValue<
    TFieldValues,
    Key
  > extends TValue
    ? Key
    : never;
}[FieldPath<TFieldValues>];
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/types/path/eager.ts#L239-L246)

`FieldPathByValue`는 먼저 모든 경로를 만들고, 각 경로의 값 타입이 원하는 타입에 들어가는지 확인합니다. 맞으면 그 경로를 남기고 아니면 never로 바꿉니다. 마지막 인덱싱으로 남은 경로들만 유니온으로 모입니다. 앞서 본 매핑 후 값 수집 패턴이 이번에는 필터 역할을 합니다.

예를 들어 숫자 입력 전용 컴포넌트의 name을 숫자값 경로로 제한할 수 있습니다. 하지만 선택적 숫자는 number 또는 undefined이므로 단순한 number 조건과 결과가 다를 수 있습니다. 원하는 컴포넌트가 빈 값을 허용하는지까지 포함해 TValue를 정해야 합니다. UI의 값 계약이 타입 필터의 기준이 됩니다.

이 도우미가 모든 제네릭 컴포넌트의 추론 문제를 자동으로 해결하는 것은 아닙니다. 아직 구체화되지 않은 T에서는 조건부 타입이 미뤄질 수 있고, 컴포넌트 내부에서 특정 경로의 값을 단정하기 어려울 수 있습니다. 원본 타입을 읽었다고 불필요한 단언으로 그 한계를 감추기보다, 컴포넌트가 실제로 요구하는 모델과 값을 더 명확하게 표현하는 편이 좋습니다.

## 런타임의 대괄호 문법을 타입에 덧붙이지 않습니다

3장의 `stringToPath`는 대괄호와 따옴표를 구분자로 처리했습니다. 그러나 eager 경로 생성은 점으로 연결한 문자열을 만듭니다. 런타임에서 읽을 수 있다는 이유만으로 `users[0].name`이 공개 경로 타입의 자동완성에 반드시 포함되는 것은 아닙니다. 서로 다른 층의 표현 범위를 확인해야 합니다.

타입이 거부하는 경로를 넓은 단언으로 억지로 통과시키면 컴파일러 검사를 잃습니다. 일반적인 폼 코드에서는 타입이 제공하는 점 경로를 사용하는 편이 소스 모델과 맞습니다. 외부 경로 문자열을 받아야 한다면 그 경계에서 어떤 문법을 허용할지 별도로 정해야 합니다.

또한 타입에는 프로토타입 관련 런타임 차단과 같은 검사가 모두 같은 형태로 들어 있지 않습니다. 경로 타입은 모델의 키를 읽고, 런타임 유틸리티는 실제 접근에서 금지 토큰을 확인합니다. 타입을 선언했다고 외부 데이터나 문자열이 자동으로 검증되는 것은 아닙니다. 타입 계약과 실행 경계 검사는 서로 보완합니다.

## tsc를 실행해야 이 장의 실습이 끝납니다

원본 저장소는 `src/__typetest__/path/eager.test-d.ts`와 common 타입 테스트에서 결과 타입의 일치를 검사합니다. `src/__tests__/type.test.tsx`에서는 훅과 등록 API를 실제 컴포넌트 타입 문맥에서 사용합니다. 도우미 타입의 결과와 공개 API의 연결을 서로 다른 층에서 확인합니다.

이 책의 실습도 설치된 `react-hook-form`에서 `FieldPath`, `FieldPathValue`, `FieldArrayPath`를 import합니다. 소스의 타입을 복사한 별도 구현을 검사하지 않습니다. 허용 경로의 집합, 잘못된 경로와의 교집합, 선택적 부모의 undefined, 튜플과 일반 배열의 차이를 실제 배포 타입으로 확인합니다.

Vitest는 파일을 실행할 때 타입 문법을 제거할 수 있습니다. 따라서 테스트 프로세스가 성공했다는 사실만으로 타입 단언이 검증됐다고 말하지 않습니다. 반드시 `npx tsc --noEmit -p tsconfig.json`을 실행합니다. 실행 테스트와 타입 검사의 성공 출력은 별도로 기록해야 합니다.

부정 사례는 타입 오류를 숨기는 주석 대신 집합 관계로 표현할 수 있습니다. 잘못된 오타가 `FieldPath`에 포함되지 않는지, 원시값 배열이 `FieldArrayPath`에 남지 않는지 검사합니다. 이 방식은 파일 전체를 오류 상태로 만들지 않으면서도 제한이 약해지는 회귀를 잡을 수 있습니다.

실습 파일의 Profile 모델에 실제 배포 타입을 적용합니다. 이 단언들은 Vitest 실행과 별도로 tsc가 검사해야 합니다.

```ts
// =======================
// 예제 10.10: 실제 경로 타입의 컴파일 검사
// labs/02-react-hook-form/10-types/reading-path-types.test.ts
// =======================
it('실제 경로 타입은 객체와 튜플을 구분하고 오타를 제외합니다', () => {
  expectTypeOf<Extract<FieldPath<Profile>, 'user.name'>>().toEqualTypeOf<'user.name'>()
  expectTypeOf<Extract<FieldPath<Profile>, 'user.nmae'>>().toEqualTypeOf<never>()
  expectTypeOf<Extract<FieldPath<Profile>, 'pair.2'>>().toEqualTypeOf<never>()
  expectTypeOf<Extract<FieldPath<Profile>, 'birthday.getTime'>>().toEqualTypeOf<never>()
  expectTypeOf<FieldPathValue<Profile, 'pair.1'>>().toEqualTypeOf<boolean>()
  expectTypeOf<FieldPathValue<Profile, 'items.42.price'>>().toEqualTypeOf<number>()
  expectTypeOf<FieldPathValue<Profile, 'user.name'>>().toEqualTypeOf<string | undefined>()
})
```

## 정리하면

- FieldPath는 중간 경로와 말단 경로를 포함하는 문자열 유니온입니다.
- 재귀는 말단 종류, 방문한 타입, 깊이 제한이라는 서로 다른 조건에서 멈춥니다.
- 튜플은 위치별 인덱스를 알고 일반 배열은 숫자 경로 패턴을 사용합니다.
- FieldArrayPath는 단일 배열값 필드와 객체 행 배열을 구분합니다.
- PathValue는 경로에 맞는 값 타입과 선택적 부모의 부재 가능성을 연결합니다.

제가 이 타입들에서 배운 점은 정밀한 API가 이름 하나를 제한하는 데서 끝나지 않는다는 것입니다. 이름과 값, 배열과 튜플, 가능 경로와 실제 존재성을 나누어야 타입이 과장된 약속을 하지 않습니다. 다음 장에서는 다시 실행 코드로 돌아가겠습니다. 화면이 읽은 상태 키가 어떻게 구독의 관심 목록이 되는지 살펴보겠습니다.
