# 8장. 함수가 바꾼 API를 타입에 남기는 법

7장에서 redux는 API에 dispatch를 붙였고, immer는 setState가 draft 함수를 받게 했습니다. 실행 코드는 그저 속성에 함수를 대입했습니다. 그런데 사용자는 에디터에서 그 메서드를 발견하고, 액션 이름을 잘못 적었을 때 타입 오류도 받고 싶습니다. 자바스크립트의 대입 한 줄이 타입스크립트의 최종 스토어 타입까지 어떻게 전달될까요?

저는 처음 `Mutate`를 읽을 때 조건부 타입의 문법부터 따라가다가 길을 잃었습니다. 그다음에는 먼저 실제 변화 하나를 골랐습니다. 기본 API에 dispatch가 추가된다는 사실입니다. 이 변화를 이름으로 등록하고 목록으로 전달한 뒤 차례대로 적용한다고 읽으니, 복잡해 보이던 타입이 런타임 코드의 기록으로 보이기 시작했습니다.

이번 장은 그 방식으로 `StoreMutators`, `Mutate`, `StateCreator`를 읽습니다. 별도의 학습용 타입 시스템을 만드는 대신 원본 미들웨어의 선언을 함께 봅니다. 테스트도 실제 `createStore`와 미들웨어를 사용하며, 타입 단언과 실행 결과를 나란히 확인합니다. 한쪽만 맞아서는 라이브러리의 약속이 완성되지 않기 때문입니다.

타입과 실행을 함께 확인하는 파일은 `labs/01-zustand/08-types/types.test.ts`입니다. `expectTypeOf`로 계산된 계약을 확인하고 같은 스토어의 액션과 구독을 실제로 실행합니다.

## 상태의 모양과 API의 모양은 다릅니다

먼저 두 대상을 분리해 보겠습니다. `T`가 `{ count: number }`라면 그것은 getState가 반환할 상태의 모양입니다. `StoreApi<T>`는 그 상태를 다루는 네 메서드의 모양입니다. redux가 API에 dispatch를 붙이는 것은 후자를 바꾸는 일입니다. 상태에도 dispatch를 넣는다면 그것은 또 다른 변화입니다.

원본은 이 두 변화를 타입에서도 나눕니다. redux의 선언 앞부분을 보면 API에 들어갈 속성과 상태에 들어갈 속성이 따로 있습니다.

```ts
// =======================
// 예제 8.1: API 확장과 상태 확장을 나눕니다 (src/middleware/redux.ts 4~17행)
// =======================
type Write<T, U> = Omit<T, keyof U> & U

type Action = { type: string }

type StoreRedux<A> = {
  dispatch: (a: A) => A
  dispatchFromDevtools: true
}

type ReduxState<A> = {
  dispatch: StoreRedux<A>['dispatch']
}

type WithRedux<S, A> = Write<S, StoreRedux<A>>
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/redux.ts#L4-L17)

`StoreRedux<A>`에는 dispatch와 dispatchFromDevtools가 있습니다. `ReduxState<A>`에는 dispatch만 있습니다. 상태를 읽는 소비자에게 필요한 함수와 도구가 API에서 확인하는 표식을 구분한 것입니다. 타입을 읽을 때도 `getState()`의 반환값을 바꾸는지, 스토어 객체 자체를 바꾸는지 먼저 확인해야 합니다.

`WithRedux<S, A>`는 기본 스토어 타입 S에 StoreRedux를 덧붙입니다. `Write`는 같은 키를 기존 타입에서 지운 뒤 새 타입을 넣는 방식입니다. 6장의 combine에서도 보았듯이, 런타임에 속성을 덮는 결과를 단순 교차 타입보다 정확하게 표현하려는 선택입니다. 기존 속성과 새 속성의 타입을 동시에 만족시키는 것이 아니라 새 속성의 계약으로 교체합니다.

모든 가능한 미들웨어 속성을 StoreApi에 선택적으로 미리 넣는 방법도 생각할 수 있습니다. 하지만 그러면 redux를 사용하지 않은 스토어에도 dispatch가 있을지 모른다는 타입이 생기고, 사용할 때마다 확인해야 합니다. 원본은 사용한 조합에 해당하는 변화만 계산해 최종 API에 반영하는 쪽을 택했습니다. 그 계산의 출발점이 이름표입니다.

## 비어 있는 인터페이스가 등록표가 됩니다

`vanilla.ts`에는 이상할 만큼 비어 있는 선언이 하나 있습니다.

```ts
// =======================
// 예제 8.2: 미들웨어가 채울 변환 등록표 (src/vanilla.ts 39~41행)
// =======================
// eslint-disable-next-line @typescript-eslint/no-unused-vars, @typescript-eslint/no-empty-object-type
export interface StoreMutators<S, A> {}
export type StoreMutatorIdentifier = keyof StoreMutators<unknown, unknown>
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L39-L41)

`StoreMutators<S, A>`는 이름에서 변환 결과를 찾는 인터페이스입니다. S는 변환 전 스토어 타입이고 A는 그 변화에 필요한 추가 타입 정보입니다. redux라면 액션 타입이 A에 들어가고, persist라면 저장할 상태 타입이 들어갑니다. 추가 정보가 필요 없는 미들웨어는 never 같은 값을 사용합니다.

인터페이스가 비어 있다는 것은 모든 변환을 바닐라 파일에서 직접 알지 않겠다는 뜻입니다. 각 미들웨어가 **모듈 보강(module augmentation)**으로 자기 항목을 추가합니다. 이 방식은 타입 선언을 확장하는 것이지 런타임에 플러그인을 자동 등록하는 것이 아닙니다. 자바스크립트로 출력된 뒤 이 인터페이스를 순회하는 코드는 없습니다.

redux 파일은 자기 변환을 이렇게 등록합니다.

```ts
// =======================
// 예제 8.3: redux가 자기 API 변환을 등록합니다 (src/middleware/redux.ts 28~32행)
// =======================
declare module '../vanilla' {
  interface StoreMutators<S, A> {
    'zustand/redux': WithRedux<S, A>
  }
}
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/redux.ts#L28-L32)

`'zustand/redux'`라는 키를 찾으면 `WithRedux<S, A>`를 얻습니다. 앞 절에서 읽은 API 확장과 연결되었습니다. 같은 이름을 다른 곳에서 임의로 선언하는 것이 아니라, 원본 StoreMutators가 속한 모듈을 보강해야 Mutate가 같은 표를 볼 수 있습니다.

`StoreMutatorIdentifier`는 이 등록표의 키를 모은 타입입니다. 새로운 보강이 프로그램에 포함되면 유효한 식별자에도 그 키가 들어갑니다. 그렇다고 모든 스토어에 그 API 확장이 붙는 것은 아닙니다. 사용할 수 있는 변환 이름을 아는 것과 어떤 스토어에 실제로 그 변환을 적용했는지는 다른 정보입니다. 후자는 목록에 기록됩니다.

이 분리는 바닐라 본체가 모든 미들웨어 구현을 import하지 않아도 타입 확장을 표현할 수 있게 합니다. 새 미들웨어가 추가될 때마다 StoreApi의 중심 선언을 수정하는 대신 자기 파일에서 변환을 등록합니다. 확장 가능한 타입 설계가 런타임의 작은 본체 구조와 같은 방향을 향하고 있습니다.

## 튜플 하나가 변화 하나를 설명합니다

변화는 `[식별자, 추가 정보]` 형태의 튜플로 기록됩니다. redux라면 `['zustand/redux', Action]`입니다. 첫 원소로 등록표의 항목을 고르고, 둘째 원소로 그 항목의 A를 채웁니다. 스토어 API S에 이 변환을 적용하면 dispatch가 Action을 받고 같은 Action을 반환하는 타입이 됩니다.

여러 변화는 튜플의 목록으로 이어집니다. 이 목록은 실제 미들웨어 함수를 담은 배열이 아닙니다. 타입 단계에서 어떤 순서로 API를 변환할지 나타내는 자료입니다. 실행되는 함수 중첩과 이 목록이 같은 결과를 설명해야 하지만, 실행 시점에 이 목록을 읽어 함수를 호출하지는 않습니다.

추가 정보 A가 왜 필요한지도 여기서 분명해집니다. dispatch라는 메서드가 있다는 사실만 알면 모든 액션을 받을 수 있는 느슨한 API가 됩니다. 실제 reducer가 받는 액션 타입을 전달해야 사용자가 올바른 액션만 보낼 수 있습니다. persist의 저장 상태나 다른 미들웨어의 메타데이터도 같은 통로를 사용할 수 있습니다.

실습은 Mutate에 redux 튜플 하나를 넣은 타입의 dispatch를 `(action: Action) => Action`과 비교합니다. 동시에 실제 redux 스토어의 dispatch 타입도 같은지 확인하고, 실행 결과가 입력 액션과 같은 참조인지 검증합니다. 타입이 그럴듯하게 계산된다는 사실과 런타임 계약이 일치한다는 사실을 각각 확인하는 것입니다.

## Mutate는 목록의 앞에서부터 적용합니다

이제 그 목록을 소비하는 재귀 타입을 읽을 차례입니다.

```ts
// =======================
// 예제 8.4: 변환 목록을 차례로 적용하는 Mutate (src/vanilla.ts 20~26행)
// =======================
export type Mutate<S, Ms> = number extends Ms['length' & keyof Ms]
  ? S
  : Ms extends []
    ? S
    : Ms extends [[infer Mi, infer Ma], ...infer Mrs]
      ? Mutate<StoreMutators<S, Ma>[Mi & StoreMutatorIdentifier], Mrs>
      : never
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L20-L26)

가장 이해하기 쉬운 분기는 빈 목록입니다. Ms가 빈 튜플이면 변환할 일이 없으므로 S를 그대로 반환합니다. 미들웨어를 쓰지 않는 기본 스토어가 StoreApi로 남는 경우입니다. 실습에서도 빈 목록의 결과가 기본 API와 같은 타입인지 확인합니다.

그다음은 목록의 첫 원소와 나머지를 분리하는 분기입니다. Mi는 첫 변환 식별자, Ma는 그 변환의 추가 정보, Mrs는 나머지 목록입니다. `StoreMutators<S, Ma>[Mi & StoreMutatorIdentifier]`로 첫 변환을 적용하고, 그 결과를 새 S로 삼아 나머지 목록을 다시 계산합니다. 함수형 프로그래밍의 목록 접기와 닮았지만 여기서는 컴파일러가 타입을 계산합니다.

두 변환을 적용한다면 기본 API에서 첫 변환 결과를 얻고, 그 결과 위에 둘째 변환을 적용합니다. 둘이 서로 다른 메서드를 바꾸면 두 변화가 함께 남을 수 있습니다. 같은 메서드의 호출 형태를 바꾸면 뒤 변환이 앞 변환의 확장 인자와 반환값을 얼마나 보존하는지가 중요합니다. 그래서 immer와 devtools의 타입은 단순히 새 setState 하나를 적는 데서 끝나지 않습니다.

`Mi & StoreMutatorIdentifier`는 추론된 식별자가 등록표의 키라는 조건을 인덱싱에 연결합니다. `infer Mi`로 꺼냈다는 사실만으로 컴파일러가 그것을 유효한 키라고 취급할 수 있는 것은 아닙니다. 등록된 식별자와의 교차를 사용해 표를 읽을 수 있는 모양으로 제한합니다.

마지막 never는 앞의 형태에 맞지 않는 목록을 처리합니다. 정해진 변환 튜플로 읽을 수 없는 자료를 적당히 기본 API로 돌려서 숨기지 않습니다. 다만 맨 앞에는 별도의 탈출 조건이 하나 있습니다. 길이가 고정되지 않은 배열을 만났을 때입니다.

## 배열의 길이가 number라는 단서

첫 조건은 `number extends Ms['length' & keyof Ms]`입니다. 낯선 문법처럼 보이지만 핵심은 길이가 구체적인 숫자 리터럴인지 일반 number인지 구분하는 것입니다. 길이가 2인 튜플과 길이를 알 수 없는 배열은 타입 계산에서 다른 자료입니다.

정해진 튜플은 첫 원소를 꺼내 나머지를 줄여 갈 수 있습니다. 반면 일반 배열에는 반드시 첫 원소가 있다고 할 수 없고 길이도 알려져 있지 않습니다. 원본은 이런 배열이면 S를 그대로 반환합니다. 정보를 잃은 목록을 끝없이 분해하려고 하기보다 계산을 멈추는 조건입니다.

실습은 `[StoreMutatorIdentifier, unknown][]`처럼 길이가 정해지지 않은 배열을 Mutate에 넣으면 기본 API 타입이 유지되는지 확인합니다. 이것이 임의의 미들웨어 배열을 런타임에 조합해도 정확한 API가 추론된다는 뜻은 아닙니다. 오히려 구체적인 튜플 정보가 사라지면 변환 정보를 계산할 수 없다는 경계를 보여 줍니다.

그래서 미들웨어를 묶는 유틸리티를 만들 때 반환 타입을 너무 넓게 적으면 에디터에서 확장 메서드가 사라질 수 있습니다. 실제 함수는 메서드를 추가해도 타입 목록이 일반 배열로 넓어지면 계산에 필요한 순서와 항목이 남지 않습니다. 이 문제를 any로 덮기보다 어느 경계에서 튜플 정보가 사라졌는지 찾아야 합니다.

## StateCreator는 입력과 출력을 함께 기록합니다

미들웨어의 실행 형태는 set, get, api를 받아 상태를 반환하는 함수였습니다. 원본의 타입은 여기에 두 목록을 더합니다.

```ts
// =======================
// 예제 8.5: 들어오는 API와 나가는 변화를 구분하는 StateCreator (src/vanilla.ts 28~37행)
// =======================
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

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L28-L37)

T는 스토어의 상태 타입입니다. Mis는 이 초기화 함수에 들어오는 API가 이미 어떤 변환을 갖는지 나타내고, Mos는 이 초기화 함수를 거친 결과가 바깥에 어떤 변화를 제공하는지 나타냅니다. 이름의 s만 보고 상태 목록으로 오해하기 쉽지만 두 목록은 상태 값이 아니라 API 변환을 기록합니다.

함수 인자 세 개에 Mis가 사용되는 것을 볼 수 있습니다. 먼저 `Mutate<StoreApi<T>, Mis>`로 입력 API를 계산하고, 그 API의 setState와 getState를 각각 함수 인자 타입으로 꺼냅니다. 세 번째 인자는 계산된 API 전체입니다. 따라서 입력 변환에 devtools가 있으면 초기화 함수의 set도 액션 이름 인자를 받을 수 있습니다.

`Get<T, K, F>`는 키가 존재할 때 해당 속성을, 아니면 fallback을 고르는 보조 타입입니다. 여기서는 fallback으로 never를 사용합니다. API를 변환한 뒤에도 필요한 메서드를 꺼낼 수 있는지 타입으로 표현하는 것입니다. SetStateInternal을 무조건 재사용하면 앞 미들웨어가 확장한 호출 형태를 잃기 때문에 변환된 API에서 다시 읽습니다.

네 번째 타입 인자 U는 초기화 함수의 실제 반환 타입입니다. 기본값은 T지만 combine처럼 일부 추가 상태를 만드는 함수에는 다른 반환 타입을 표현할 수 있습니다. 전체 스토어를 읽는 입력 타입과 이 함수가 새로 만들어 반환하는 조각의 타입을 분리하는 장치입니다. 모든 StateCreator가 항상 전체 상태 T를 직접 반환한다고 고정하면 상태 조립 패턴을 표현하기 어려워집니다.

함수 타입 뒤에 붙은 `$$storeMutators?: Mos`는 출력 목록을 타입에 전달하는 선택적 속성입니다. 원본 실행 코드가 이 이름의 배열을 생성해서 저장하지는 않습니다. 실제 초기화 함수에 이 속성이 없더라도 타입 관계를 통해 목록을 추론할 수 있습니다. 실습은 devtools 입력 타입을 가진 함수에 런타임으로 이 속성이 없다는 점도 확인합니다.

## devtools는 안쪽에 필요한 계약을 공급합니다

두 목록의 방향은 실제 미들웨어 선언에 넣어 보면 이해하기 쉽습니다.

```ts
// =======================
// 예제 8.6: devtools 입력 요구와 출력 기록 (src/middleware/devtools.ts 91~104행)
// =======================
type Devtools = <
  T,
  Mps extends [StoreMutatorIdentifier, unknown][] = [],
  Mcs extends [StoreMutatorIdentifier, unknown][] = [],
  U = T,
>(
  initializer: StateCreator<T, [...Mps, ['zustand/devtools', never]], Mcs, U>,
  devtoolsOptions?: DevtoolsOptions,
) => StateCreator<T, Mps, [['zustand/devtools', never], ...Mcs], U>

type DevtoolsImpl = <T>(
  storeInitializer: StateCreator<T, [], []>,
  devtoolsOptions?: DevtoolsOptions,
) => StateCreator<T, [], []>
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/devtools.ts#L91-L104)

initializer의 입력 목록에는 `[...Mps, ['zustand/devtools', never]]`가 들어갑니다. 안쪽 초기화 함수는 devtools가 확장한 set을 받으며 작성될 수 있다는 뜻입니다. 실제 런타임에서도 devtools는 api.setState를 감싼 뒤 그 함수를 fn에 전달했습니다. 타입과 실행 경로가 대응합니다.

반환한 StateCreator의 입력 목록은 Mps입니다. devtools 래퍼 자신은 그 확장을 바깥에서 미리 받을 필요가 없습니다. 자신이 만들어 안쪽에 공급하기 때문입니다. 대신 출력 목록에는 자기 변환을 앞에 넣어 `[['zustand/devtools', never], ...Mcs]`로 기록합니다. 최종 생성기가 이 함수를 사용한 스토어의 공개 API에도 확장된 setState가 남는다는 설명입니다.

이를 ‘입력에서 하나를 빼 출력에 하나를 더한다’고 외울 수도 있지만, 왜 그런지 알아야 순서를 읽을 수 있습니다. 바깥에서 받은 기본 API를 래퍼가 바꾸어 안쪽에 제공하고, 그 변경 사실을 바깥 결과 타입에 알립니다. 안쪽 함수의 요구와 바깥에서 보이는 결과를 동시에 맞추기 때문에 목록이 두 개입니다.

실습은 초기화 함수의 타입을 `StateCreator<Counter, [['zustand/devtools', never]], []>`로 명시합니다. 그 함수 안의 set은 세 번째 액션 이름을 받습니다. 이를 실제 devtools로 감싼 뒤 createStore에 넣으면 초기화 함수의 요구가 충족됩니다. 확장 프로그램은 비활성화해 타입 계약과 기본 상태 갱신을 확인하고, 실제 메시지 전송은 7장의 연결 테스트가 맡습니다.

## 선언 보강은 메서드별 변환으로 이어집니다

subscribeWithSelector의 보강은 같은 표에서 다른 변환을 고릅니다.

```ts
// =======================
// 예제 8.7: 선택 구독의 확장 계약 (src/middleware/subscribeWithSelector.ts 17~40행)
// =======================
type WithSelectorSubscribe<S> = S extends { getState: () => infer T }
  ? Write<S, StoreSubscribeWithSelector<T>>
  : never

declare module '../vanilla' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface StoreMutators<S, A> {
    ['zustand/subscribeWithSelector']: WithSelectorSubscribe<S>
  }
}

type StoreSubscribeWithSelector<T> = {
  subscribe: {
    (listener: (selectedState: T, previousSelectedState: T) => void): () => void
    <U>(
      selector: (state: T) => U,
      listener: (selectedState: U, previousSelectedState: U) => void,
      options?: {
        equalityFn?: (a: U, b: U) => boolean
        fireImmediately?: boolean
      },
    ): () => void
  }
}
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/subscribeWithSelector.ts#L17-L40)

먼저 S의 getState에서 T를 추론합니다. 그리고 기존 API에서 subscribe를 새 StoreSubscribeWithSelector로 바꿉니다. 새 subscribe에는 전체 상태 리스너만 받는 오버로드와 셀렉터, 리스너, 옵션을 받는 오버로드가 함께 있습니다. 런타임에서 두 번째 리스너의 존재를 보고 분기하던 코드가 타입에서는 두 호출 모양으로 표현됩니다.

이 변환은 상태 자체를 바꾸지 않습니다. getState의 반환값에 새로운 필드를 더하지 않고, 구독의 호출 계약만 늘립니다. 같은 count 상태라도 이 미들웨어를 쓴 API는 선택 구독이 가능하고 기본 API는 그렇지 않습니다. 상태 타입만으로 스토어의 모든 능력을 표현할 수 없다는 첫 절의 질문으로 돌아옵니다.

실습은 subscribeWithSelector가 반환한 초기화 함수의 Mos에 해당 변환이 남는지 확인합니다. 그리고 createStore가 만든 API로 숫자 선택 구독을 등록해 실제 알림을 받습니다. 타입 테스트만 있으면 선언과 실행의 어긋남을 놓칠 수 있고, 실행 테스트만 있으면 타입 추론이 깨진 것을 놓칠 수 있습니다. 둘이 같은 사용 예를 통과해야 합니다.

redux의 A가 액션 타입이었던 것과 달리 이 변환은 추가 타입 인자 A를 쓰지 않습니다. 선택 결과 U는 subscribe를 호출할 때마다 셀렉터에서 추론되기 때문입니다. 각 변환이 같은 등록표 규약을 따르면서도 필요한 정보의 위치는 다릅니다. never라는 자리를 실제 값이 없다는 런타임 표식으로 해석하지 않아야 합니다.

## setState의 오버로드를 잃지 않는 것이 어렵습니다

기본 setState에는 부분 갱신과 전체 교체의 두 호출 모양이 있습니다. 미들웨어가 새로운 문법을 추가할 때도 이 둘의 구분을 유지해야 합니다. devtools는 기존의 두 오버로드를 각각 추론합니다.

```ts
// =======================
// 예제 8.8: 기존 호출 형태에 액션 인자를 더합니다 (src/middleware/devtools.ts 68~82행)
// =======================
type StoreDevtools<S> = S extends {
  setState: {
    // capture both overloads of setState
    (...args: infer Sa1): infer Sr1
    (...args: infer Sa2): infer Sr2
  }
}
  ? {
      setState(...args: [...args: TakeTwo<Sa1>, action?: Action]): Sr1
      setState(...args: [...args: TakeTwo<Sa2>, action?: Action]): Sr2
      devtools: {
        cleanup: () => void
      }
    }
  : never
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/devtools.ts#L68-L82)

Sa1과 Sa2는 각 오버로드의 인자 목록이고 Sr1과 Sr2는 반환 타입입니다. TakeTwo는 앞의 두 인자를 남기고, 그 뒤에 선택적인 액션 인자를 붙입니다. 반환 타입도 그대로 전달합니다. 미들웨어가 상태 갱신 앞뒤에서 다른 일을 하더라도 사용자에게 약속한 반환 경로를 함부로 void로 바꾸지 않으려는 설계입니다.

immer는 반대 방향의 변환이 필요합니다. 앞의 업데이트 인자를 draft 함수까지 받도록 바꾸되, 뒤의 추가 인자들은 보존해야 합니다. 이를 위해 SkipTwo로 뒤쪽 인자 목록을 얻습니다. 전체 교체 여부에 따른 두 오버로드도 유지합니다.

```ts
// =======================
// 예제 8.9: immer가 입력 문법과 나머지 인자를 함께 보존합니다 (src/middleware/immer.ts 40~67행)
// =======================
type StoreImmer<S> = S extends {
  setState: infer SetState
}
  ? SetState extends {
      (...args: infer A1): infer Sr1
      (...args: infer A2): infer Sr2
    }
    ? {
        // Ideally, we would want to infer the `nextStateOrUpdater` `T` type from the
        // `A1` type, but this is infeasible since it is an intersection with
        // a partial type.
        setState(
          nextStateOrUpdater:
            | SetStateType<A2>
            | Partial<SetStateType<A2>>
            | ((state: Draft<SetStateType<A2>>) => void),
          shouldReplace?: false,
          ...args: SkipTwo<A1>
        ): Sr1
        setState(
          nextStateOrUpdater:
            SetStateType<A2> | ((state: Draft<SetStateType<A2>>) => void),
          shouldReplace: true,
          ...args: SkipTwo<A2>
        ): Sr2
      }
    : never
  : never
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/immer.ts#L40-L67)

주석은 부분 타입과의 교차 때문에 첫 오버로드에서 상태 T를 추론하기 어렵다고 설명합니다. 그래서 전체 교체 쪽 입력에서 함수형 갱신을 제외한 상태 타입을 얻고 이를 부분 갱신과 draft의 기반으로 사용합니다. 타입 코드가 길어진 이유는 문법을 복잡하게 만들고 싶어서가 아니라 기존 오버로드의 의미를 잃지 않으려는 데 있습니다.

앞의 두 인자를 바꾸면서 뒤의 devtools 액션 이름을 보존하려면 타입 변환도 인자 목록을 다뤄야 합니다. 실행 코드의 `...args`가 그 정보를 통과시키고, 타입의 `SkipTwo`가 같은 사실을 표현합니다. 한쪽만 고치면 실제로는 인자를 전달하지만 타입이 막거나, 타입은 허용하지만 런타임에서 메타데이터가 사라질 수 있습니다.

실습은 `devtools(immer(initializer))`로 합성하고 내부 액션과 외부 API 모두 draft 함수와 액션 이름을 함께 사용합니다. 최종 숫자와 초기 상태 보존도 확인합니다. 이 테스트가 모든 미들웨어 순서를 보증하지는 않습니다. 여기서 읽은 실제 조합의 타입 전달과 실행 경로를 확인하는 것입니다.

## createStore가 마지막 목록을 적용합니다

미들웨어가 출력 목록을 남겼다면 생성기는 그것을 최종 API에 적용해야 합니다.

```ts
// =======================
// 예제 8.10: 생성 결과에 출력 변환을 적용하는 CreateStore (src/vanilla.ts 43~51행)
// =======================
type CreateStore = {
  <T, Mos extends [StoreMutatorIdentifier, unknown][] = []>(
    initializer: StateCreator<T, [], Mos>,
  ): Mutate<StoreApi<T>, Mos>

  <T>(): <Mos extends [StoreMutatorIdentifier, unknown][] = []>(
    initializer: StateCreator<T, [], Mos>,
  ) => Mutate<StoreApi<T>, Mos>
}
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L43-L51)

initializer의 입력 목록은 빈 목록이고 출력 목록은 Mos입니다. 바닐라 생성기가 처음 제공하는 API는 기본 StoreApi이므로, 바깥 초기화 함수는 아직 충족되지 않은 입력 변환을 요구해서는 안 됩니다. 실제 필요한 확장은 내부 미들웨어 래퍼들이 제공해야 합니다. 최종 반환 타입은 `Mutate<StoreApi<T>, Mos>`입니다.

이제 빈 입력 목록과 복잡한 출력 목록이 동시에 있는 이유를 설명할 수 있습니다. 생성기는 기본 API로 시작하지만 초기화 함수를 실행하는 동안 미들웨어가 속성과 호출 형태를 바꾸었을 수 있습니다. 그 결과를 정확히 돌려주려면 출력 목록을 적용해야 합니다. 기본 입력과 확장된 출력이 다른 것은 오류가 아니라 미들웨어의 역할입니다.

아래 오버로드는 상태 타입 T를 먼저 지정하는 커링된 형태입니다. 첫 호출에서 T를 정하고, 다음 호출에서는 Mos를 초기화 함수에서 추론합니다. 사용자가 상태 타입을 적는 순간 미들웨어 목록까지 빈 목록으로 고정해 버리지 않도록 추론 단계를 나눈 것입니다. 실행 시점에는 인자가 없으면 구현 함수를 반환하는 간단한 분기였지만, 타입 수준의 목적은 이 분리입니다.

리액트의 create도 같은 Mutate 결과를 UseBoundStore로 감쌉니다. 따라서 타입 변화는 바닐라 API에만 남는 것이 아니라 바운드 훅의 속성 메서드에도 전달됩니다. state를 선택하는 호출 타입과 확장된 API 타입을 교차한다는 3장의 선언이 여기서 완성됩니다.

## 타입 계산이 실행을 대신하지는 않습니다

마지막으로 한계를 분명히 두겠습니다. StoreMutators에 메서드가 있다고 선언해도 런타임 객체에 함수가 생기는 것은 아닙니다. 실제 미들웨어가 해당 속성을 대입해야 합니다. 반대로 런타임에 대입만 해 두고 출력 목록을 전달하지 않으면 타입 사용자는 그 능력을 알 수 없습니다. 두 층은 서로 대응해야 하지만 서로를 자동으로 생성하지 않습니다.

원본 파일 끝에 보이는 구현 함수와 공개 타입 사이의 단언도 이 경계에 있습니다. 내부 구현은 기본 StateCreator 형태로 작성하고, 공개 타입에서는 다양한 입력과 출력 목록을 표현합니다. 단언이 있다는 이유로 모든 조합이 저절로 안전하다고 볼 수 없습니다. 원본의 middlewareTypes 테스트가 여러 미들웨어 조합을 반복해서 작성하는 이유입니다.

이 장의 실습은 임의의 사용자 미들웨어를 추가하지 않고 실제 공개 API를 사용합니다. 타입 계산을 설명하려고 런타임에 없는 메서드를 선언하는 예제를 중심에 놓으면, 독자는 선언만으로 동작이 만들어진다고 오해할 수 있습니다. 실제 redux, 선택 구독, immer와 devtools의 변화를 먼저 보고 그 변화를 설명하는 타입을 확인하는 순서가 더 분명합니다.

타입 검사는 테스트 실행과 별도로 `tsc --noEmit`으로 수행합니다. Vitest가 테스트 파일을 실행할 수 있다는 사실만으로 모든 타입 관계가 검증된 것은 아닙니다. 반대로 tsc가 통과해도 dispatch의 반환 참조나 draft의 이전 상태 보존은 실행해야 알 수 있습니다. 두 검증이 서로 다른 약속을 확인한다는 점까지 포함해 타입 설계를 읽어야 합니다.

## 정리하면

- StoreMutators는 식별자에서 API 변환 결과를 찾는 타입 등록표이며 각 미들웨어가 모듈 보강으로 채웁니다.
- Mutate는 구체적인 튜플 목록을 앞에서부터 적용합니다. 빈 목록은 그대로 반환하고 길이가 넓어진 배열에서는 계산을 멈춥니다.
- StateCreator의 Mis는 안쪽 함수가 받는 API, Mos는 바깥으로 전달할 변화를 설명합니다.
- 미들웨어는 자기 확장을 안쪽에 제공하고 출력 목록에 기록합니다. createStore는 그 목록으로 최종 API를 계산합니다.
- 오버로드, 추가 인자, 반환 타입을 보존해야 다른 미들웨어의 계약도 남습니다. 타입 검증과 실행 검증은 둘 다 필요합니다.

제가 이 타입들에서 배운 것은 복잡한 선언도 실제 변화 하나를 기준으로 읽으면 길을 찾을 수 있다는 점입니다. 먼저 어떤 메서드가 어떻게 바뀌는지 보고, 그 기록이 어디에서 들어오고 나가는지 따라가면 됩니다. 타입은 실행 코드 위에 놓인 별도의 수수께끼가 아니라 실행 코드가 약속한 결과를 사용자에게 전달하는 언어입니다.

다음 장에서는 가장 많은 시간의 경계를 가진 persist를 읽습니다. 저장할 상태의 타입과 현재 메모리 상태가 왜 다를 수 있는지, 문자열 저장소에서 돌아온 값이 어떤 규칙으로 다시 상태가 되는지 살펴보겠습니다.
