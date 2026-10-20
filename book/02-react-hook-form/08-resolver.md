# 8장. Zod가 만든 값을 누가 제출할까요

입력창에는 공백이 붙은 이름이 남아 있는데 제출 콜백에는 공백이 제거된 이름이 들어옵니다. 숫자처럼 생긴 문자열을 입력했지만 제출 결과는 숫자일 수도 있습니다. 그렇다면 폼의 값은 어느 쪽일까요? 저는 resolver를 단순히 오류를 만드는 함수로 이해했을 때 이 차이를 놓쳤습니다. 실제 계약에는 오류뿐 아니라 성공했을 때 사용할 값도 들어 있습니다.

이 장에서는 React Hook Form의 resolver 타입과 호출 지점을 먼저 읽습니다. 그다음 설치된 `@hookform/resolvers` 6.0.0의 `zod/src/zod.ts`를 따라 Zod 4.6.7의 결과가 어떻게 번역되는지 확인합니다. 별도의 작은 resolver를 만들지 않고 실제 `zodResolver`를 실행해 입력과 출력, 실패 경로의 차이를 확인하겠습니다.

## 폼이 원하는 것은 ZodError가 아닙니다

폼 코어는 스키마가 어떤 라이브러리로 만들어졌는지 몰라도 동작해야 합니다. 필요한 정보는 성공했을 때 제출할 값과 실패했을 때 어떤 필드에 오류가 있는지입니다. Zod의 issue 배열이나 오류 클래스가 코어 전체로 퍼지면 다른 검증 라이브러리를 연결할 때마다 코어를 바꾸어야 합니다. **어댑터(adapter)**가 그 번역을 맡는 이유입니다.

```ts
// =======================
// 예제 8.1: 성공과 실패를 나누는 resolver 결과 (src/types/resolvers.ts 10~23행)
// =======================
export type ResolverSuccess<TTransformedValues> = {
  values: TTransformedValues;
  errors: Record<string, never>;
};

export type ResolverError<TFieldValues extends FieldValues = FieldValues> = {
  values: Record<string, never>;
  errors: FieldErrors<TFieldValues>;
};

export type ResolverResult<
  TFieldValues extends FieldValues = FieldValues,
  TTransformedValues = TFieldValues,
> = ResolverSuccess<TTransformedValues> | ResolverError<TFieldValues>;
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/types/resolvers.ts#L10-L23)

성공 결과는 변환된 값과 빈 오류 객체를 갖습니다. 실패 결과는 빈 값 객체와 필드 오류를 갖습니다. 불리언 하나만 반환했다면 스키마가 정규화한 출력값을 전달할 자리가 없었을 것입니다. 입력 타입 `TFieldValues`와 출력 타입 `TTransformedValues`를 나누는 것도 이 계약에서 출발합니다.

이 타입은 성공 여부를 `success`라는 별도 태그로 전달하지 않습니다. 코어는 오류 객체가 비어 있는지 검사해 성공 경로를 선택합니다. 따라서 resolver를 직접 작성한다면 성공인데 오류를 남기거나 실패인데 오류를 빈 객체로 반환하지 않아야 합니다. 구조가 단순할수록 각 필드의 의미가 중요해집니다.

실패의 `values: {}`는 검증되지 않은 입력을 성공 출력처럼 사용하지 않게 하는 경계입니다. 코어의 현재 입력값 자체를 지운다는 뜻은 아닙니다. 사용자는 실패한 입력을 화면에서 고쳐야 하므로 입력 저장소는 별도로 남아 있습니다. resolver 결과와 폼의 현재값을 같은 객체로 생각하면 이 부분을 오해하기 쉽습니다.

## 이름과 값의 범위는 일치하지 않을 수 있습니다

```ts
// =======================
// 예제 8.2: resolver 호출의 세 인자 (src/types/resolvers.ts 25~42행)
// =======================
export interface ResolverOptions<TFieldValues extends FieldValues> {
  criteriaMode?: CriteriaMode;
  fields: Record<InternalFieldName, Field['_f']>;
  names?: FieldName<TFieldValues>[];
  shouldUseNativeValidation: boolean | undefined;
}

export type Resolver<
  TFieldValues extends FieldValues = FieldValues,
  TContext = any,
  TTransformedValues = TFieldValues,
> = (
  values: TFieldValues,
  context: TContext | undefined,
  options: ResolverOptions<TFieldValues>,
) =>
  | Promise<ResolverResult<TFieldValues, TTransformedValues>>
  | ResolverResult<TFieldValues, TTransformedValues>;
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/types/resolvers.ts#L25-L42)

resolver는 전체 값, context, options를 받습니다. options에는 criteriaMode, 필드 메타데이터, 이름 목록, 네이티브 검증 여부가 있습니다. 이름 목록이 있으니 그 필드의 값만 전달될 것 같지만, 첫 인자는 여전히 전체 폼 값입니다. 다른 필드와 관계를 가진 스키마를 검사하려면 전체 값이 필요할 수 있습니다.

context는 코어가 제공하는 확장 입력입니다. 현재 locale이나 외부 조건 등을 사용하는 사용자 resolver가 필요로 할 수 있습니다. 하지만 설치된 `zodResolver`의 반환 함수는 두 번째 인자를 `_`로 받으며 스키마 parse 호출에 자동으로 넘기지 않습니다. RHF의 context 계약과 Zod parse 옵션을 같은 기능으로 생각해서는 안 됩니다.

`schemaOptions`는 `zodResolver(schema, schemaOptions, resolverOptions)`를 만들 때 전달하는 별도 인자입니다. 코어가 매 호출에서 건네는 context와 위치도 수명도 다릅니다. “context를 넘겼는데 Zod에서 보이지 않습니다”라는 문제는 두 경계를 구분하면 원인을 좁힐 수 있습니다.

또한 resolver는 동기 결과나 프로미스 결과를 모두 반환할 수 있습니다. 코어는 `await`로 두 경우를 같은 흐름에서 처리합니다. 설치된 zodResolver의 반환 함수는 async 함수이므로 sync 옵션을 사용해도 resolver 호출 결과를 기다리는 계약은 남습니다. sync는 내부에서 어느 parse 메서드를 선택할지에 관한 옵션입니다.

## getResolverOptions가 등록 정보를 추립니다

```ts
// =======================
// 예제 8.3: 이번 검증에 필요한 필드 메타데이터 구성 (src/logic/getResolverOptions.ts 12~32행)
// =======================
export default <TFieldValues extends FieldValues>(
  fieldsNames: Set<InternalFieldName> | InternalFieldName[],
  _fields: FieldRefs,
  criteriaMode?: CriteriaMode,
  shouldUseNativeValidation?: boolean | undefined,
) => {
  const fields: Record<InternalFieldName, Field['_f']> = {};

  for (const name of fieldsNames) {
    const field: Field = get(_fields, name);

    field && set(fields, name, field._f);
  }

  return {
    criteriaMode,
    names: [...fieldsNames] as FieldName<TFieldValues>[],
    fields,
    shouldUseNativeValidation,
  };
};
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getResolverOptions.ts#L12-L32)

이 함수는 대상 이름을 순회하고 `_fields`에서 등록 정보를 읽어 `_f`를 새 트리에 넣습니다. 이름 목록 자체도 배열로 복사해 반환합니다. 폼의 모든 내부 구조를 외부 어댑터에 그대로 넘기지 않고, 오류와 실제 입력을 연결하는 데 필요한 메타데이터를 추립니다.

왜 값만 넘기면 안 될까요? 스키마는 어느 경로가 실패했는지 알 수 있지만, 그 경로의 DOM ref를 알지는 못합니다. 오류 포커스와 네이티브 유효성 표시에는 등록된 입력이 필요합니다. `fields`는 스키마의 데이터 세계와 화면의 입력 세계를 연결하는 보조 정보입니다.

대상 이름이 중첩되어 있으면 `set`으로 같은 구조의 트리를 만듭니다. 원본 `getResolverOptions.test.ts`는 `test.sub`와 평면 이름을 함께 넣어 이 결과를 확인합니다. 이름은 문자열 목록이지만 메타데이터 조회에는 다시 경로 규칙이 사용됩니다. 3장의 작은 유틸리티가 외부 검증 경계에서도 공통 언어가 됩니다.

등록되지 않은 이름이면 해당 메타데이터는 없을 수 있습니다. 스키마 오류가 반드시 포커스 가능한 입력과 일대일 대응하는 것은 아닙니다. 객체 전체에 대한 오류나 숨겨진 필드의 오류도 있을 수 있습니다. 어댑터는 오류를 만들 수 있지만 없는 DOM까지 만들어 주지는 않습니다.

## 코어는 전체 값을 resolver에 건넵니다

```ts
// =======================
// 예제 8.4: 검증 중 표시와 실제 resolver 실행 (src/logic/createFormControl.ts 711~723행)
// =======================
  const _runSchema = async (name?: InternalFieldName[]) => {
    _updateIsValidating(name, true);
    return await _options.resolver!(
      _formValues as TFieldValues,
      _options.context,
      getResolverOptions(
        name || _names.mount,
        _fields,
        _options.criteriaMode,
        _options.shouldUseNativeValidation,
      ),
    );
  };
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L711-L723)

`_runSchema`는 검증 중 상태를 먼저 갱신한 뒤 resolver를 호출합니다. 이름 인자가 있으면 그 이름들을 options에 넣고, 없으면 마운트된 이름 집합을 사용합니다. 그러나 값 인자는 항상 `_formValues`입니다. 부분 검증 요청과 전체 데이터 전달이 동시에 성립하는 구조입니다.

이것은 부분 검증이면 스키마 계산 비용도 항상 그 필드 하나로 줄어든다는 보장이 없다는 뜻입니다. 설치된 zodResolver는 options.names에 따라 스키마를 잘라 실행하지 않고 전체 schema의 parse 메서드를 호출합니다. 코어가 적용할 오류 범위를 좁히는 것과 어댑터가 계산할 규칙 범위를 좁히는 것은 다른 일입니다.

이 차이는 필드 사이의 관계를 검증할 때 도움이 됩니다. 비밀번호와 확인값, 시작일과 종료일처럼 두 값이 함께 필요할 수 있습니다. 반대로 큰 스키마에 비싼 비동기 검사가 많다면 이름 하나의 change에서도 어떤 작업이 실행되는지 실제 어댑터를 확인해야 합니다. API의 이름 범위만으로 비용을 추측하면 안 됩니다.

검증 중 상태도 관심이 있을 때 추적하는 조건을 거칩니다. resolver가 프로미스를 반환한다는 사실과 화면에 `isValidating`이 표시된다는 사실 사이에는 구독이 있습니다. 실습에서 비동기 순서를 확인할 때는 필요한 상태를 먼저 구독하고, 검증 함수가 반환하는 프로미스를 직접 제어해야 합니다.

## 설치된 zodResolver는 Zod 4를 먼저 알아봅니다

설치된 파일의 첫 부분에는 Zod 3과 Zod 4를 구분하는 함수가 있습니다. Zod 4 스키마의 `_zod` 표시를 먼저 확인합니다. 주석은 Zod 4에도 객체 형태의 `_def`가 있으므로 Zod 3 판별을 먼저 하면 잘못 분류될 수 있다고 설명합니다. 비슷한 내부 모양이 겹칠 때 판별 순서가 중요해지는 사례입니다.

이 장은 Zod 4.6.7을 실행하므로 Zod 4 분기를 따라갑니다. Zod 3 호환 타입과 다른 버전용 분기를 모두 우리 실습 모델로 일반화하지 않습니다. 같은 zodResolver 이름이라도 설치 버전에 따라 내부 오류 처리와 parse 호출 방식이 달라질 수 있으므로, 패키지에 들어 있는 소스를 기준으로 읽습니다.

Zod 타입 import는 type-only입니다. 주석은 오래된 Zod 설치에서 존재하지 않는 하위 경로를 런타임 import하면 해석 자체가 실패할 수 있다는 이유를 설명합니다. 타입 정보가 필요하다는 사실과 실행 시 그 모듈을 로드해야 한다는 사실은 다릅니다. 어댑터 패키지는 여러 소비 환경을 지원하므로 이 구분이 실행 호환성에 영향을 줍니다.

이 내용을 읽고 애플리케이션에서 Zod의 내부 표시를 직접 검사하는 코드를 늘릴 필요는 없습니다. 그 책임은 어댑터에 모여 있습니다. 우리는 공개 `zodResolver`를 사용하고, 이 내부 분기가 왜 있는지 이해하면 됩니다. 내부 지식을 얻는 목적은 내부 API 의존을 늘리는 것이 아니라 경계를 더 정확히 사용하는 것입니다.

## parse는 스키마 자신의 메서드로 호출합니다

Zod 4 분기에서는 전달받은 스키마의 `parse` 또는 `parseAsync`를 호출합니다. 기본은 비동기 메서드이고 `mode: 'sync'`면 동기 메서드를 선택합니다. 스키마 객체 자신에게 붙은 메서드를 사용한다는 점이 설치 버전의 주석에서 강조됩니다.

주석의 이유는 모듈 인스턴스입니다. 번들러가 `zod`와 `zod/v4/core`를 서로 다른 인스턴스로 해석하면, 독립적으로 import한 parse 함수가 애플리케이션에서 설정한 locale이나 전역 구성을 보지 못할 수 있습니다. 스키마 자신의 메서드를 호출하면 그 스키마를 만든 인스턴스의 설정과 연결됩니다. 같은 라이브러리 이름이어도 실제 객체의 출처가 중요합니다.

우리는 이 주석을 보고 번들러를 바꾸거나 우회 코드를 추가하지 않습니다. 어댑터가 이미 선택한 호출 방식을 이해합니다. 일반적으로도 외부 객체와 작업 함수를 따로 공급받는 설계보다 객체 자신이 가진 작업 경계를 이용할 때 인스턴스 불일치를 줄일 수 있다는 원리를 읽을 수 있습니다.

sync 옵션은 비동기 refinement를 동기로 바꾸어 주는 기능이 아닙니다. 스키마가 비동기 작업을 요구한다면 동기 parse 경로에서 실행 실패가 날 수 있습니다. 이 오류가 모든 경우에 필드 오류로 변환되는 것도 아닙니다. 다음 catch 분기의 역할을 함께 읽어야 합니다.

## 성공 출력은 입력값과 다를 수 있습니다

parse가 성공하면 resolver는 `errors: {}`와 parse 결과를 반환합니다. trim, transform, 기본값 적용처럼 스키마가 수행한 작업의 결과가 여기에 들어갑니다. 입력이 문자열이고 출력이 숫자라면 타입도 달라질 수 있습니다. 폼 훅의 세 번째 제네릭 인자가 출력 타입을 표현하는 이유입니다.

하지만 resolver가 출력값을 반환했다고 코어의 현재 입력값을 자동으로 그 출력으로 덮어쓰지는 않습니다. 검증 중 사용자가 편집하는 값과 제출할 결과는 다른 저장 경로를 갖습니다. 이름을 trim한 결과를 제출하면서도 입력창에서는 사용자가 작성한 원문을 유지할 수 있는 것입니다. 화면의 값과 서버로 보낼 값이 반드시 같아야 한다는 가정을 내려놓아야 합니다.

```ts
// =======================
// 예제 8.5: 제출에 resolver 출력값을 사용하는 부분 (src/logic/createFormControl.ts 1979~1990행)
// =======================
      if (_options.resolver) {
        const resetCallId = _resetCallId;
        const { errors, values } = await _runSchema();

        if (resetCallId !== _resetCallId) {
          return;
        }

        _updateIsValidating();
        Object.keys(delayErrorCallbacks).forEach(cancelDelayedError);
        _formState.errors = errors;
        fieldValues = cloneObject(values);
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1979-L1990)

`handleSubmit`은 resolver가 돌려준 `values`를 복제해 제출용 `fieldValues`로 사용합니다. `_formValues = values`라는 대입은 없습니다. 이 몇 줄이 입력과 출력의 분리를 가장 분명하게 보여 줍니다. 실습은 성공 콜백에 숫자가 들어왔는지와 `getValues`에서는 원래 문자열이 남는지를 함께 확인합니다.

여기에도 reset 번호 검사가 있습니다. 제출 검증을 기다리는 동안 폼이 초기화됐다면 이전 결과로 성공 콜백을 계속 실행하지 않도록 돌아갑니다. 어댑터의 성공은 데이터 규칙의 성공이고, 그 결과를 지금 제출해도 되는지는 코어의 상태 수명이 결정합니다. 서로 다른 두 성공 조건이 연결되어 있습니다.

## raw는 검증을 끄는 옵션이 아닙니다

`raw: true`이면 성공 시 parse 결과 대신 원래 입력값을 얕게 복사해 반환합니다. 그러나 그 선택은 parse를 실행한 뒤에 있습니다. 즉 스키마 검증은 여전히 수행되고, 실패하면 같은 오류 변환 경로로 갑니다. raw를 검증 우회 기능이라고 생각하면 잘못된 데이터를 제출할 수 있다고 오해하게 됩니다.

이 옵션은 출력 계약을 선택합니다. 스키마로 유효성은 확인하되 폼에서 수집한 원래 값을 성공 콜백에 넘기고 싶은 경우입니다. transform이 있는 스키마에서도 parse 결과를 버리고 입력 형태를 돌려줄 수 있으므로, 타입 역시 입력을 반환하는 오버로드로 달라집니다. 런타임 옵션과 제네릭 출력이 연결되어 있습니다.

얕은 복사라는 점도 정확히 읽어야 합니다. `Object.assign({}, values)`는 최상위 객체를 새로 만들지만 중첩 값까지 모두 새로 만들지는 않습니다. 이것을 깊은 불변 스냅샷이라고 설명하지 않습니다. 제출 경계에서 코어가 다시 복제하는 것과 어댑터 자체의 raw 반환 동작을 구분합니다.

실습은 같은 trim·숫자 변환 스키마를 일반 모드와 raw 모드로 각각 실행합니다. 일반 모드는 정리된 출력, raw 모드는 원래 입력을 반환해야 합니다. 그리고 잘못된 입력을 raw 모드에 넣어도 오류가 생기는지 검사합니다. 출력 선택과 검증 수행이 별개임을 한 쌍의 사례로 확인할 수 있습니다.

## Zod issue의 경로를 필드 주소로 바꿉니다

Zod 4 오류를 잡으면 `parseZod4Issues`가 issue 목록을 읽습니다. 각 issue의 `path` 배열을 점으로 연결해 필드 주소를 만듭니다. 예를 들어 사용자 배열의 두 번째 이름에 문제가 있으면 숫자 인덱스가 포함된 경로가 문자열 주소로 바뀝니다. 그 주소는 RHF의 값과 오류가 공유하는 경로 언어입니다.

중간 오류 맵은 `Object.create(null)`로 만듭니다. 주석은 필드 이름이 상속된 객체 멤버와 겹칠 때 `!errors[path]` 검사가 잘못될 수 있다는 점을 설명합니다. 일반 객체를 사전처럼 사용할 때 상속 키가 데이터 키와 섞이지 않도록 하는 선택입니다. 경로 유틸리티의 금지 토큰 정책과는 다른 층의 문제입니다.

처음 본 경로에는 대표 오류를 넣고, 같은 경로의 추가 issue는 수집 정책에 따라 `types`에 더합니다. 동일 오류 코드가 반복되면 메시지를 배열로 합칠 수 있습니다. 내장 검증에서는 규칙 이름이 비교적 정해져 있지만 외부 스키마는 같은 코드의 여러 실패를 낼 수 있으므로 누적 방식도 그 경우를 다룹니다.

이 단계의 결과는 아직 평면 경로 맵입니다. `users.1.name`이라는 키를 가진 오류와 `errors.users[1].name`으로 읽는 중첩 오류는 모양이 다릅니다. 실제 패키지는 그다음 `toNestErrors`를 호출해 폼이 기대하는 구조로 바꿉니다. 경로를 문자열로 만드는 단계와 트리를 만드는 단계가 나뉘어 있습니다.

## union 오류는 첫 분기만 고르지 않습니다

설치된 Zod 4 처리에는 `invalid_union` 분기가 있습니다. 대표 오류를 선택할 때 모든 후보 중 issue 수가 가장 적은 분기를 찾습니다. 주석은 첫 번째 분기가 사용자가 의도한 형태와 가장 가까운 분기라는 보장이 없다고 설명합니다. union 선언 순서만으로 대표 메시지를 결정하지 않으려는 선택입니다.

그렇다고 나머지 분기의 오류를 전부 버리지는 않습니다. 중첩 issue를 처리 목록에 더하면서 부모 경로와 자식 경로를 이어 줍니다. union이 객체 안이나 배열 안에 중첩되었을 때 경로가 끊기지 않도록 하는 것입니다. 오류 종류를 하나의 문자열로 평탄화하면 이런 위치 정보를 잃기 쉽습니다.

이 코드는 검증의 논리를 다시 구현하는 부분은 아닙니다. 어느 union 분기가 유효한지는 Zod가 판단했고, resolver는 이미 실패한 결과를 사용자에게 어떤 모양으로 전달할지 결정합니다. 검증 엔진과 오류 표현 정책의 책임을 구분하는 사례입니다.

책의 실습은 union의 모든 내부 조합을 복제하지 않습니다. 대신 중첩 객체와 배열의 실제 오류가 올바른 위치에서 읽히는지를 확인합니다. union 처리의 세부 선택은 설치 소스를 읽은 범위로 설명하고, 실행으로 확인한 계약과 구분합니다. 작은 어댑터를 다시 써서 일부 사례만 맞추는 방식으로 전체 호환성을 주장하지 않습니다.

## toNestErrors는 ref와 배열 루트까지 붙입니다

설치 패키지의 배포 소스맵에 있는 `src/toNestErrors.ts`를 보면, 각 경로에 해당하는 등록 메타데이터를 읽고 오류에 ref를 붙입니다. 체크박스와 라디오는 대표 placeholder ref가 아니라 `refs[0]`을 사용합니다. 내장 검증에서 그룹의 첫 실제 입력을 쓰는 결정과 연결됩니다.

그다음 배열 이름인지 확인해 배열 전체 오류를 `root`에 놓을지 일반 필드 경로에 놓을지 고릅니다. 이름 목록에서 해당 경로 아래 숫자 인덱스가 있는지 찾는 방식입니다. 스키마 issue의 path만으로는 그 위치가 배열의 전체 오류인지 개별 필드인지 충분하지 않을 수 있으므로 등록 이름 정보가 도움이 됩니다.

이름을 정규식에 넣기 전에는 대괄호 표기를 정리하고 정규식 특수문자를 이스케이프합니다. 필드 경로를 패턴 문자열에 그대로 넣으면 점이나 괄호가 주소의 문자 대신 정규식 연산자가 됩니다. 서로 다른 언어 사이에 문자열을 전달할 때 번역이 필요하다는 점이 여기서도 나타납니다.

네이티브 검증 옵션이 켜졌다면 DOM 유효성 메시지도 반영합니다. 또한 zodResolver는 그 경우 모든 criteria를 수집하는 플래그를 켜지 않는 조건을 사용합니다. 브라우저가 보여 줄 단일 메시지와 모든 오류 목록을 수집하는 UI의 요구가 다르기 때문입니다. 옵션들이 서로 독립적인 스위치라고만 보면 이런 조합 조건을 놓칩니다.

## 예상한 검증 오류만 필드 오류로 바꿉니다

catch 분기는 Zod 4 오류인지 확인한 경우에만 issue 변환을 수행합니다. 다른 예외는 다시 던집니다. 스키마 함수 안의 프로그래밍 오류나 예상하지 않은 실행 실패까지 사용자의 필드 오류로 숨기지 않습니다. 오류 변환의 경계가 명확해야 개발자가 고칠 문제와 사용자가 고칠 입력을 구분할 수 있습니다.

이 차이는 테스트에서도 중요합니다. 실패하는 입력은 `errors`를 기대하고, 실행 중 던진 일반 예외는 프로미스 거부를 기대해야 합니다. 모든 실패를 빈 값과 오류 메시지 하나로 바꾸는 테스트 대역은 실제 어댑터의 계약을 보존하지 않습니다. 이 책의 실습은 설치된 함수를 그대로 실행해 이 구분을 확인합니다.

비동기 refinement가 있다면 기본 parseAsync 경로로 실행합니다. 테스트에서는 타이머를 기다리는 대신 refinement가 기다릴 프로미스를 직접 완료하고 resolver 호출 결과를 await합니다. 검증 완료 신호를 우리가 소유하면 빠른 머신과 느린 머신에서 같은 순서를 재현할 수 있습니다.

## 타입 테스트도 입력과 출력을 나눕니다

스키마에서 `z.input<typeof schema>`와 `z.output<typeof schema>`를 얻으면 수동 인터페이스를 중복해서 만들 필요가 없습니다. 입력 문자열을 숫자로 transform하는 경우 두 타입이 다릅니다. 이 차이를 `useForm`이나 `createFormControl`의 입력·출력 제네릭에 연결하면 `setValue`와 제출 콜백이 각자의 계약을 갖습니다.

폼 입력 타입을 출력 타입으로만 선언하면 숫자 출력에 맞추기 위해 실제 문자열 입력을 단언으로 속이게 될 수 있습니다. 반대로 제출 콜백도 입력 타입으로만 보면 변환된 숫자를 문자열로 취급하게 됩니다. 타입의 목적은 둘을 억지로 같게 만드는 것이 아니라 경계에서 어떻게 달라지는지 표현하는 것입니다.

Vitest 실행만으로 이 타입 관계가 검증되지는 않습니다. 테스트 파일의 `expectTypeOf`와 실제 API 호출을 `tsc`가 검사해야 합니다. 런타임에서는 숫자 출력과 원문 입력의 보존을 확인하고, 컴파일에서는 잘못된 이름·값 조합이 타입에 포함되지 않는지 확인합니다. 두 검사는 서로 다른 실패를 잡습니다.

설치된 zodResolver와 Zod를 실제 폼 제출에 연결한 테스트입니다. 성공 콜백의 출력과 코어에 남아 있는 입력을 따로 확인합니다.

```ts
// =======================
// 예제 8.6: 변환 출력과 입력 저장소의 분리
// labs/02-react-hook-form/08-resolver/reading-resolver.test.ts
// =======================
it('제출에는 변환된 값을 전달하지만 입력 저장소에는 원문을 남깁니다', async () => {
  const schema = z.object({ amount: z.string().transform(Number), name: z.string().trim() })
  const form = createFormControl<z.input<typeof schema>, unknown, z.output<typeof schema>>({
    defaultValues: { amount: '42', name: ' Ada ' },
    resolver: zodResolver(schema),
  })
  const submitted = vi.fn<(values: z.output<typeof schema>) => void>()

  await form.handleSubmit(submitted)()

  expect(submitted.mock.calls[0][0]).toEqual({ amount: 42, name: 'Ada' })
  expect(form.getValues()).toEqual({ amount: '42', name: ' Ada ' })
  expectTypeOf(form.getValues('amount')).toEqualTypeOf<string>()
  expectTypeOf<z.output<typeof schema>['amount']>().toEqualTypeOf<number>()
})
```

## 정리하면

- resolver는 오류뿐 아니라 성공 시 제출할 출력값도 반환합니다.
- 코어는 전체 값을 전달하고, 대상 이름과 필드 메타데이터는 options로 따로 전달합니다.
- 설치된 zodResolver는 스키마 자신의 parse 메서드를 호출하고 Zod 오류만 변환합니다.
- raw는 검증을 끄지 않고 성공 출력으로 원래 입력을 선택합니다.
- issue의 경로, 누적 오류, DOM ref, 배열 root를 번역해야 폼의 오류 계약이 완성됩니다.

제가 이 경계에서 배운 점은 검증과 변환을 함께 쓰더라도 입력의 수명과 출력의 수명을 분리할 수 있다는 것입니다. 어댑터가 그 차이를 명시하면 코어는 특정 스키마 라이브러리를 몰라도 제출을 조정할 수 있습니다. 다음 장에서는 변환된 오류와 dirty 표시가 중첩 트리 안에서 어떤 의미를 갖는지 살펴보겠습니다.
