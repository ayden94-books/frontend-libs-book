# 8장. 미들웨어의 타입 설계

## 이 장의 질문

미들웨어가 런타임에 `dispatch`를 추가하거나 `setState`의 인자를 바꾸면 TypeScript는 그 사실을 어떻게 알까. 이 장에서는 `StoreMutators`, `StoreMutatorIdentifier`, `Mutate`, `StateCreator`의 입력과 출력 mutator 목록을 읽는다. 어려운 조건부 타입을 문법별로 외우기보다 “어떤 API가 들어오고 어떤 API가 나가는가”라는 데이터 흐름으로 해석한다.

6장의 로거는 2장의 학습용 `Creator<T>`만 사용했다. 그 타입은 상태가 `T`라는 사실은 표현하지만 devtools의 액션 이름 인자나 선택 구독의 추가 호출 형태를 표현하지 못한다. 7장의 실습처럼 실제 미들웨어를 합성하려면 상태 타입 외에 API의 변화도 전달해야 한다. 같은 숫자 상태라도 dispatch가 있는 스토어와 없는 스토어는 같은 API가 아니다.

이번 장의 산출물은 두 가지다. 하나는 API 모양을 바꾸지 않고 기존 미들웨어 정보를 보존하는 typed logger다. 다른 하나는 `label` 속성을 추가하는 작은 미들웨어다. 첫 번째는 타입 정보를 유지하는 경우를, 두 번째는 새로운 타입 정보를 등록하는 경우를 보여 준다. 둘을 나누면 logger에 불필요한 API 확장을 넣지 않아도 각 메커니즘을 설명할 수 있다.

## 상태 타입과 스토어 타입을 분리하기

`T`가 `{ count: number }`라면 `StoreApi<T>`에는 `getState`, `setState`, `getInitialState`, `subscribe`가 있다. 이 네 메서드의 객체와 그 객체가 보관한 상태는 서로 다르다. `store.dispatch`를 추가해도 `getState()`의 데이터 필드가 자동으로 바뀌는 것은 아니다. 반대로 redux 미들웨어는 의도적으로 API와 상태 양쪽에 dispatch를 제공한다. 어떤 층을 확장했는지 원본을 읽어야 한다.

기본 [`StoreApi` 9~14행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L9-L14)은 아직 미들웨어를 모른다. 모든 가능한 메서드를 선택적 속성으로 미리 넣는 방식도 생각할 수 있지만, 그러면 미들웨어를 쓰지 않는 스토어에서도 `persist?`, `dispatch?`, `devtools?` 등을 매번 검사해야 한다. 사용한 조합에 따라 정확한 API 타입을 계산하는 편이 더 유용하다.

이 계산을 위해 미들웨어의 변화에 이름을 붙인다. `'zustand/redux'`, `'zustand/immer'` 같은 식별자와 그 변화에 필요한 타입 인자를 튜플로 기록한다. 목록은 런타임의 플러그인 배열이 아니다. 타입 수준에서 API를 어떤 순서로 변환할지 나타내는 자료다. 실제 런타임의 함수 감싸기와 이 타입 목록이 서로 일치해야 한다.

## `StoreMutators`: 이름에서 변환 결과를 찾는 표

원본은 비어 있는 인터페이스를 선언한다.

`sources/zustand/src/vanilla.ts` [39~41행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L39-L41)

```ts
// eslint-disable-next-line @typescript-eslint/no-unused-vars, @typescript-eslint/no-empty-object-type
export interface StoreMutators<S, A> {}
export type StoreMutatorIdentifier = keyof StoreMutators<unknown, unknown>
```

`S`는 변환 전 스토어 API 타입이고 `A`는 해당 변환이 필요로 하는 추가 정보다. 예를 들어 redux는 액션 타입이 필요하고 persist는 저장할 상태 타입이 필요하다. 모든 미들웨어가 추가 정보를 사용하는 것은 아니므로 `never` 같은 값을 넣는 경우도 있다. 비어 있는 표는 각 미들웨어 파일의 모듈 보강(module augmentation)으로 채워진다.

`StoreMutatorIdentifier`는 그 표의 키 목록이다. 새로운 키를 등록하면 해당 이름이 식별자 유니언에 포함된다. 기본 파일이 모든 미들웨어를 직접 import할 필요는 없다. 각 모듈이 자신의 변환을 등록하며, 타입 계산은 공통 표를 통해 결과를 찾는다. 런타임 import 순서로 메서드를 자동 생성하는 기능과는 다르다. 여기서 등록하는 것은 타입 관계다.

원본 [`redux.ts` 29~33행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/redux.ts#L29-L33)은 `'zustand/redux'` 키가 현재 API에 dispatch 관련 속성을 더한 타입을 가리키도록 한다. [`immer.ts` 14~19행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/immer.ts#L14-L19)은 `'zustand/immer'` 키를 setState 형태가 달라진 타입에 연결한다. 같은 표를 사용하지만 변환 내용은 각 미들웨어가 정의한다.

## 작은 API 확장을 등록하기

학습용 `withLabel`은 스토어 API에 `label`을 추가한다. 상태에는 넣지 않는다. 반환된 API의 label 타입이 전달한 인자 `A`와 같아야 한다. 먼저 모듈 보강으로 이름을 등록한다.

`labs/01-zustand/08-types/withLabel.ts`

```ts
declare module 'zustand/vanilla' {
  interface StoreMutators<S, A> {
    'book/label': Omit<S, 'label'> & { label: A }
  }
}
```

`Omit<S, 'label'>`은 기존 API에 같은 이름이 있으면 제거하고 새 label 타입을 넣기 위한 표현이다. 단순히 `S & { label: A }`로 합치면 기존 label과 새로운 label 타입이 교차되어 의도하지 않은 좁은 타입이 될 수 있다. 원본의 여러 파일에 등장하는 `Write<T, U> = Omit<T, keyof U> & U`도 같은 문제를 일반화한 형태다.

모듈 경로를 `zustand/vanilla`로 적은 이유는 그 모듈에 선언된 `StoreMutators`를 보강하기 위해서다. 이름이 같은 새 인터페이스를 현재 파일에 별도로 만들면 원본 `Mutate`가 참조하는 표는 바뀌지 않는다. 타입이 어디에서 선언되었는지와 어떤 모듈을 보강하는지를 맞춰야 한다. import한 타입의 별칭만 바꾸는 것으로 같은 효과를 낼 수는 없다.

실행부는 실제 속성도 추가해야 한다.

`labs/01-zustand/08-types/withLabel.ts`

```ts
export function withLabel<T, A>(
  initialize: StateCreator<T, [], []>,
  label: A,
): StateCreator<T, [], [['book/label', A]]> {
  return (set, get, api) => {
    Object.assign(api, { label })
    return initialize(set, get, api)
  }
}
```

반환 타입의 세 번째 인자에 출력 mutator 목록을 적었다. “이 초기화 함수를 사용해 만든 스토어에는 book/label 변환이 있다”는 정보다. 런타임은 `Object.assign`으로 그 약속을 실제로 수행한다. 타입 선언만 적고 대입을 빼면 TypeScript는 label이 있다고 믿어도 실행값은 없다. 그래서 이 실습은 타입 단언과 런타임 단언을 둘 다 포함한다.

이 작은 withLabel은 입력과 내부 출력에 다른 mutator가 없는 제한된 버전이다. 모든 합성 형태를 지원하는 일반 미들웨어라고 선언하지 않는다. 처음부터 네 종류의 타입 매개변수와 단언을 모두 넣기보다 API 확장 등록과 실행 대입의 대응을 보여 주려는 것이다. 원본의 더 일반적인 입력-출력 목록 이동은 뒤에서 따로 읽는다.

## `Mutate`: 변환 목록을 차례대로 적용하기

등록한 표가 있으면 목록을 순서대로 적용해야 한다. 원본 `Mutate`는 조건부 타입과 튜플 분해로 이를 수행한다.

`sources/zustand/src/vanilla.ts` [20~26행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L20-L26)

```ts
export type Mutate<S, Ms> = number extends Ms['length' & keyof Ms]
  ? S
  : Ms extends []
    ? S
    : Ms extends [[infer Mi, infer Ma], ...infer Mrs]
      ? Mutate<StoreMutators<S, Ma>[Mi & StoreMutatorIdentifier], Mrs>
      : never
```

빈 목록이면 현재 API 타입 `S`가 결과다. 첫 항목과 나머지가 있으면 첫 항목의 식별자 `Mi`와 인자 `Ma`를 꺼낸다. `StoreMutators<S, Ma>[Mi]`에 해당하는 결과 타입을 찾고 그것을 새로운 `S`로 삼아 나머지 `Mrs`를 재귀적으로 처리한다. 타입 수준의 왼쪽부터 접기(fold)로 읽으면 된다.

첫 번째 분기인 `number extends Ms['length' & keyof Ms]`는 고정 길이 튜플이 아닌 일반 배열 타입을 다룬다. 튜플 길이는 0, 1, 2 같은 리터럴이지만 일반 배열 길이는 `number`다. 구체적인 항목을 차례대로 분해할 수 없는 목록에서는 원래 `S`로 돌아간다. 이 분기를 무시하고 “모든 배열을 무한히 재귀 처리한다”고 이해하면 조건부 타입의 종료 조건을 놓친다.

우리의 타입 테스트는 `Mutate<StoreApi<{ count: number }>, [['book/label', number]]>['label']`이 `number`인지 확인한다. 런타임 스토어를 만들지 않아도 타입 변환의 결과를 직접 검사할 수 있다. 별도의 테스트에서는 `createStore(withLabel(..., 'counter'))`의 `store.label`이 문자열이고 실행값도 `'counter'`인지 확인한다. 타입 계산과 구현 대입이 같은 계약을 표현하는지 두 방향에서 본다.

변환 순서는 의미가 있다. 두 변환이 서로 다른 새 속성만 추가한다면 순서가 관찰 결과를 바꾸지 않을 수도 있다. 하지만 둘 다 `setState`를 바꾸면 앞 변환의 결과를 뒤 변환이 어떻게 보존하느냐가 중요하다. 7장에서 devtools와 Immer 순서를 확인한 이유는 런타임 경로뿐 아니라 이 타입 변환의 정보 보존에도 있다.

## `StateCreator`의 네 매개변수

원본 `StateCreator`는 상태 `T`, 입력 mutator 목록 `Mis`, 출력 mutator 목록 `Mos`, 실제 반환 조각 `U`를 가진다.

`sources/zustand/src/vanilla.ts` [28~37행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L28-L37)

```ts
export type StateCreator<
  T,
  Mis extends [StoreMutatorIdentifier, unknown][] = [],
  Mos extends [StoreMutatorIdentifier, unknown][] = [],
  U = T,
> = ((
  setState: Get<Mutate<StoreApi<T>, Mis>, 'setState', never>,
  getState: Get<Mutate<StoreApi<T>, Mis>, 'getState', never>,
  store: Mutate<StoreApi<T>, Mis>,
) => U) & { $$storeMutators?: Mos }
```

`Mis`는 이 초기화 함수가 받는 API에 이미 어떤 변화가 적용되어 있다고 보는지 나타낸다. `set`, `get`, `store` 모두 `Mutate<StoreApi<T>, Mis>`에서 가져온다. Immer 안쪽의 초기화 함수는 draft 업데이트를 받을 수 있는 set을 알아야 하고, devtools 안쪽은 액션 이름을 세 번째 인자로 받을 수 있어야 한다. 입력 목록이 그 정보의 통로다.

`Mos`는 이 초기화 함수 조합이 최종 API에 어떤 변화를 제공하는지 알린다. 함수 타입에 교차한 선택적 `$$storeMutators` 속성으로 기록한다. 이 속성은 타입 추론을 위한 표식이며 모든 미들웨어가 런타임 함수 객체에 해당 배열을 실제로 넣는 구조는 아니다. 원본의 짧은 런타임 함수들에서 그 배열이 만들어지는 곳을 찾으려 하면 길을 잃는다.

`U`는 반환하는 상태 조각이다. 기본값은 전체 상태 `T`지만 combine이나 slices 패턴에서는 더 작은 조각을 반환할 수 있다. 함수가 읽고 갱신하는 전체 상태와 지금 조립해 반환하는 조각의 타입이 다를 수 있다는 뜻이다. 이 매개변수를 상태 API 변환인 `Mos`와 혼동하지 않는다. 하나는 데이터 반환 형태이고 다른 하나는 스토어 API 변화다.

`Get<T, K, F>`는 주어진 타입에 키가 있으면 그 속성 타입을, 없으면 fallback을 선택한다. 원본 [`18행`](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L18-L18)에 정의되어 있다. 여기서는 변환된 API에서 메서드 타입을 안전하게 추출하기 위해 사용한다. 미들웨어가 setState의 오버로드를 바꾸면 초기화 함수의 첫 인자에도 그 변경이 반영된다.

## 미들웨어의 입력과 출력 목록이 이동하는 이유

원본 subscribeWithSelector 타입을 예로 들면, 안쪽 초기화 함수는 입력 목록 끝에 선택 구독 변환이 포함된 API를 받는다. 바깥으로 반환하는 초기화 함수는 그 요구를 자신의 입력에서 제거하고 출력 목록 앞에 변환을 추가한다. “내가 이 기능을 설치하므로 안쪽은 사용할 수 있고, 최종 스토어에도 이 기능이 생긴다”는 관계를 표현한다.

원본 [`subscribeWithSelector.ts` 3~13행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/subscribeWithSelector.ts#L3-L13)의 타입 선언을 런타임과 함께 읽으면 이해하기 쉽다. 런타임은 `api.subscribe`를 교체한 뒤 안쪽 함수를 실행한다. 타입은 안쪽 함수가 교체된 subscribe를 받는다고 표현한다. 생성이 끝난 반환 API에도 그 subscribe가 남으므로 출력 목록에 등록한다.

이를 입력 목록은 “이전에 실행된 미들웨어”, 출력 목록은 “나중에 실행될 미들웨어”라고 단순한 시간 순서로 번역하면 복잡한 합성에서 혼동할 수 있다. 목록은 타입이 요구하고 제공하는 API의 관계다. 실제 초기화와 업데이트의 실행 순서는 6장에서 구분한 대로 따로 추적해야 한다.

최상위 [`createStore` 타입 43~50행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L43-L50)은 입력 mutator 목록이 빈 초기화 함수를 받고 출력 `Mos`를 `StoreApi<T>`에 적용해 반환한다. 기본 생성 함수가 제공하는 것은 기본 API이므로 아직 요구된 확장이 남아 있어서는 안 된다. 각 미들웨어가 자기 확장을 설치하면서 그 요구를 충족하고 최종 출력 목록을 남기는 구조다.

## API를 바꾸지 않는 로거의 타입

로거는 관찰을 추가하지만 스토어에 새 메서드를 넣지 않는다. 따라서 입력과 출력 mutator 목록을 그대로 보존하면 된다. 상태 타입만 유지하고 목록을 빈 배열로 덮어쓰면 선택 구독이나 devtools 정보가 사라진다.

`labs/01-zustand/08-types/typedLogger.ts`

```ts
export type Logger = <
  T,
  Mis extends [StoreMutatorIdentifier, unknown][] = [],
  Mos extends [StoreMutatorIdentifier, unknown][] = [],
>(
  initialize: StateCreator<T, Mis, Mos>,
  write: (state: T) => void,
) => StateCreator<T, Mis, Mos>
```

이 서명은 “어떤 목록을 받든 그대로 돌려준다”는 약속이다. logger 자체의 식별자를 `StoreMutators`에 등록하지 않는 이유도 API 모양을 바꾸지 않기 때문이다. 로그를 출력한다는 런타임 부수 효과가 존재한다는 사실만으로 mutator 항목이 필요한 것은 아니다. 타입 수준에서 스토어 계약이 바뀌는지가 기준이다.

실행 구현은 기본 API에 대해 작성하고, 공개 타입에서 목록 보존 관계를 표현한다. 원본 가이드의 logger 예제도 구현 타입과 공개 타입을 나누는 방식을 사용한다. 여기서는 출력 함수를 인자로 받아 테스트가 실제 상태 기록을 관찰하게 한다.

`labs/01-zustand/08-types/typedLogger.ts`

```ts
function loggerImpl<T>(
  initialize: StateCreator<T, [], []>,
  write: (state: T) => void,
): StateCreator<T, [], []> {
  return (set, get, api) => {
    const loggedSet: typeof set = (...args) => {
      const result = set(...(args as Parameters<typeof set>))
      write(get())
      return result
    }
    const originalSetState = api.setState
    api.setState = (...args) => {
      const result = originalSetState(...(args as Parameters<typeof originalSetState>))
      write(api.getState())
      return result
    }
    return initialize(loggedSet, get, api)
  }
}

export const typedLogger = loggerImpl as Logger
```

이 구현은 인자 목록을 모두 전달하고 반환값도 그대로 돌려준다. 6장의 로거가 기본 두 인자를 명시적으로 분기했던 것과 차이가 있다. 미들웨어가 세 번째 액션 이름이나 저장 결과 반환값을 추가해도 런타임 forwarding 경로에서 버리지 않으려는 것이다. TypeScript의 `Parameters` 단언은 오버로드된 함수의 인자 전달을 표현하는 좁은 위치에 있다.

단언이 들어 있다는 사실을 숨기지 않는다. TypeScript가 모든 가능한 mutator 변환에 대해 구현의 일반성을 직접 증명하는 것은 아니다. 공개 `Logger`와 기본 구현을 연결하는 경계에서 작성자가 정보 보존을 약속한다. 그러므로 실제로 인자 하나를 빼거나 반환값을 잃어버리면 타입 선언만 그럴듯해도 계약은 깨진다. 단언을 작성할 때는 무엇을 보존하는지 실행 테스트와 함께 설명해야 한다.

또한 `Parameters`는 오버로드 전체의 의미를 완벽하게 하나의 튜플로 합성하는 도구가 아니다. 이 구현에서는 이미 타입이 맞는 공개 호출의 실제 인자들을 변경하지 않고 그대로 전달한다는 점이 핵심이다. 외부에서 받은 임의 배열을 이 타입으로 단언해 유효한 호출처럼 만드는 용도로 확장하면 안전성 근거가 사라진다.

## 타입과 런타임을 같이 검증하기

첫 테스트는 숫자와 증가 액션을 가진 스토어에 typedLogger를 붙인다. 내부 액션과 외부 setState가 각각 기록되고 `getState()`의 타입이 `Counter`인지 확인한다. 두 번째는 logger 바깥 타입이 `subscribeWithSelector`의 출력 목록을 보존하는지 검사한다. 생성된 스토어에서 선택자와 리스너 두 인자를 가진 subscribe가 타입 검사되고 실제로 선택 값 1을 통지해야 한다.

세 번째는 devtools가 바깥에서 제공한 입력 set 타입을 logger 안쪽까지 전달하는지 확인한다. 초기화 함수 안에서 세 번째 인자로 `'counter/increment'`를 넘기고 외부 API에서도 이름을 넘긴다. devtools 연결은 이 테스트에서 비활성화했으므로 확장 프로그램의 전송을 검증하는 것이 아니라 타입 합성과 로그 실행을 검증한다. 실제 액션 이름 전송은 7장의 가짜 연결 테스트가 맡는다.

네 번째는 `withLabel`의 타입 계산과 실제 속성을 함께 확인한다. label이 타입에는 있는데 실행값이 없거나, 실행값은 있는데 공개 타입에 없다면 둘 중 하나가 실패한다. 이는 “tsc가 통과했으므로 런타임 확장도 맞다”와 “런타임 테스트가 통과했으므로 타입도 맞다”라는 두 가지 잘못된 결론을 피하기 위한 구성이다.

원본 [`tests/middlewareTypes.test.tsx` 1~41행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/tests/middlewareTypes.test.tsx#L1-L41)도 사용자 정의 mutator 등록을 테스트용 타입으로 선언한다. 이후 각 미들웨어와 조합의 API를 검사한다. 우리 실습은 모든 조합을 복제하지 않고 logger가 보존해야 하는 입력과 출력 목록, 새 label 변환이라는 세 경계에 집중한다.

## 커리 호출과 다시 연결하기

3장에서 `create<T>()(...)`는 상태 타입을 먼저 정하고 나머지 추론을 다음 호출에 남기는 형태라고 설명했다. 이제 그 “나머지”가 구체적으로 보인다. 초기화 함수 조합이 가진 출력 `Mos`를 바탕으로 반환 API를 계산해야 한다. 사람이 상태 `T`만 명시하면서 미들웨어 목록을 직접 적지 않아도 되게 호출 경계를 나눈 것이다.

모든 mutator 목록을 사람이 직접 적을 수도 있지만 실제 조합과 목록이 어긋날 위험이 있다. 구현에서 미들웨어를 추가하거나 순서를 바꿨는데 타입 목록을 같이 수정하지 않으면 타입과 런타임이 갈라진다. 가능한 곳에서는 초기화 함수의 타입에서 추론하게 하고, 사용자 정의 미들웨어를 작성하는 경계에서만 변환 관계를 정확히 표현하는 편이 관리하기 쉽다.

타입 오류가 길게 나올 때도 목록을 중심으로 읽으면 원인을 좁힐 수 있다. 상태 데이터 자체가 틀렸는지, 입력 set에 필요한 기능이 없는지, 출력 API 확장을 잃었는지 나눈다. 오류를 없애려고 전체 결과를 `StoreApi<T>`로 단언하면 확장 정보를 지워 버릴 수 있다. `any`로 덮는 대신 어느 목록이 어느 경계에서 달라졌는지 확인한다.

## 원본과의 차이

- typedLogger는 API 형태를 유지하는 미들웨어다. 로그 기능 자체를 새로운 mutator로 등록하지 않는다.
- withLabel은 기본 초기화 함수에 새 속성을 추가하는 제한된 예제다. 원본 미들웨어처럼 임의의 앞뒤 mutator 목록을 모두 받는 범용 형태로 확장하지 않았다.
- 구현과 공개 타입을 연결하는 단언은 남아 있다. 이를 타입 시스템의 완전한 증명으로 포장하지 않고 인자와 반환값 보존 테스트로 보완했다.
- 실습은 대표적인 입력 mutator, 출력 mutator, 사용자 모듈 보강을 검사한다. 가능한 모든 미들웨어 순열의 타입 호환성을 증명하지 않는다.

## 정리와 연습 문제

`StoreMutators`는 변환 이름의 표이고 `Mutate`는 그 표를 순서대로 적용한다. `StateCreator`의 입력 목록은 초기화 함수가 사용할 API를, 출력 목록은 최종 스토어에 제공할 API 변화를 표현한다. 미들웨어의 타입은 런타임 감싸기의 설명서다. 둘이 같은 계약을 말하는지 타입 검사와 실행 테스트를 함께 사용해야 한다.

1. withLabel에 숫자와 객체 label을 각각 전달하고 반환 API 타입이 어떻게 달라지는지 확인하라. 해답 방향은 상태 데이터 타입과 label 인자 타입을 독립적으로 추론하는 것이다.
2. typedLogger의 공개 타입에서 `Mos`를 빈 배열로 바꾸면 선택 구독 테스트의 어떤 부분이 깨지는지 설명하라. 해답 방향은 출력 API 확장이 사라지는 지점을 찾는 것이다.
3. logger가 반환값을 전달하지 않는다면 저장 결과를 반환하는 미들웨어와 합성할 때 어떤 계약이 깨지는지 설명하라. 해답 방향은 상태값 기록과 함수 반환값 보존이 별개의 책임이라는 점을 확인하는 것이다.
4. withLabel을 다른 출력 mutator와 합성할 수 있도록 확장해 보라. 해답 방향은 기존 목록을 지우지 않고 새 변환을 추가하며, 실제 API 대입과 입력 함수의 타입이 일치하게 만드는 것이다.
