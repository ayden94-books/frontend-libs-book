# 9장. 하이드레이션 1: persist 만들기

## 이 장의 질문

새로고침 뒤에도 상태를 유지하려면 `localStorage.setItem`을 호출하는 것으로 충분할까. 이 장에서는 저장과 복원을 별개의 방향으로 나누고, 동기 저장소를 사용하는 작은 persist 미들웨어를 만든다. 저장할 필드 선택, 버전, 마이그레이션(migration), 병합 규칙을 실제 원본과 비교한다. 다음 장에서는 같은 작업이 비동기일 때 복원 시점이 화면과 어떻게 연결되는지 다룬다.

메모리 스토어는 생성된 실행 영역 안에 존재한다. 페이지를 새로 시작하면 새 스토어가 생긴다. 이전 값을 되살리려면 외부 저장소에 표현을 남겨야 한다. 그러나 상태에는 액션 함수, 일시적인 로딩 여부, 서버에서 다시 얻어야 하는 값도 들어 있을 수 있다. 상태 객체 전체를 무조건 JSON으로 바꾸는 것은 저장 정책을 정한 것이 아니라 직렬화 가능한 부분만 우연히 남기는 것에 가깝다.

또한 저장된 데이터의 모양은 코드 업데이트와 함께 자동으로 바뀌지 않는다. 이전 코드가 남긴 필드 이름을 새 코드가 읽을 수 있어야 하며, 새 필드의 기본값을 어디에서 가져올지도 정해야 한다. persist는 스토어와 저장소 사이의 쓰기 통로만이 아니라 저장된 표현을 현재 상태로 해석하는 경계다.

## 두 개의 인터페이스: 문자열 저장소와 상태 저장소

원본은 `StateStorage`와 `PersistStorage`를 구분한다. 첫 번째는 문자열을 읽고 쓰는 저장소다. 두 번째는 `{ state, version }` 형태의 값을 읽고 쓴다. 이 둘 사이에서 JSON 변환을 담당하는 함수가 `createJSONStorage`다.

`sources/zustand/src/middleware/persist.ts` [7~16행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L7-L16)

```ts
export interface StateStorage<R = unknown> {
  getItem: (name: string) => string | null | Promise<string | null>
  setItem: (name: string, value: string) => R
  removeItem: (name: string) => R
}

export type StorageValue<S> = {
  state: S
  version?: number
}
```

`getItem`이 문자열 또는 Promise를 반환할 수 있다는 점이 보인다. 쓰기와 제거의 반환 타입 `R`도 고정된 `void`만은 아니다. 저장소가 동기인지 비동기인지에 따라 다른 결과를 돌려줄 수 있다. 원본의 persist API 타입은 이런 반환 경로를 표현한다. 상태가 메모리에서 바뀌었다는 사실과 외부 쓰기가 완료되었다는 사실을 같은 것으로 취급하지 않기 위한 단서다.

[`PersistStorage` 18~24행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L18-L24)은 문자열 대신 `StorageValue<S>`를 사용한다. persist 본체가 JSON 문자열의 세부를 직접 다루지 않고 상태와 버전을 읽게 하는 계층이다. 이 분리 덕분에 JSON을 쓰지 않는 저장 어댑터도 같은 상태 저장소 계약을 구현할 수 있다.

## `createJSONStorage`가 하는 일과 하지 않는 일

원본 [`createJSONStorage` 31~61행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L31-L61)은 저장소를 가져오는 함수를 호출한다. 이 접근 자체가 예외를 던지면 `undefined`를 반환한다. 서버에서 `window.localStorage`가 없거나 환경이 접근을 허용하지 않는 경우를 처리하기 위한 경계다. 실습에서는 저장소 getter가 예외를 던질 때 어댑터가 없다는 결과를 반환하는지 확인한다.

저장소를 얻은 뒤에는 읽은 문자열이 `null`이면 그대로 `null`, 문자열이면 JSON으로 파싱한다. 읽기 결과가 Promise이면 그 뒤에 parse를 연결하고, 아니면 즉시 parse한다. 쓰기는 `{ state, version }` 값을 문자열로 바꾸어 원래 저장소에 전달한다. 옵션의 replacer와 reviver도 이 JSON 경계에서 사용된다.

중요하게도 `JSON.parse` 뒤의 타입 단언은 데이터 검증이 아니다. JSON 문법이 올바르다고 `count`가 숫자라는 보장은 없다. 원본은 저장된 상태의 도메인 스키마를 스스로 알 수 없다. 애플리케이션이 저장소 경계를 검증해야 한다면 사용자 어댑터나 마이그레이션, 병합 정책에서 그 책임을 정해야 한다. TypeScript의 제네릭 인자는 브라우저 저장소에 남은 문자열을 런타임에 검사하지 않는다.

저장소 getter의 예외를 잡는 것과 모든 getItem, JSON 파싱, setItem 오류를 삼키는 것도 다르다. `createJSONStorage`의 첫 try/catch는 저장소 획득 단계에 있다. 이후 복원 과정의 오류는 persist의 복원 체인에서 처리되고, 일반 쓰기 오류의 경로는 쓰기 호출에 달려 있다. “createJSONStorage를 쓰면 저장소 오류가 모두 무시된다”는 식으로 요약하면 경계가 사라진다.

## 저장할 상태를 먼저 정하기

실습 상태에는 `count`, `transient`, `increment`가 있다. 숫자는 저장하지만 일시적인 문자열과 액션 함수는 저장하지 않는다. `partialize`가 전체 상태에서 저장할 표현을 고른다. 복원할 때는 현재 초기 상태에 저장된 숫자를 합쳐 액션과 일시 상태의 기본값을 유지한다.

`labs/01-zustand/09-persist/syncPersist.test.ts`

```ts
type Counter = { count: number; transient: string; increment: () => void }
const initialize: StateCreator<Counter> = (set) => ({
  count: 0,
  transient: 'fresh',
  increment: () => set((state) => ({ count: state.count + 1 })),
})
```

함수가 JSON에서 빠지는 동작만 믿고 `partialize`를 생략하지 않는다. 의도적으로 저장할 필드를 고르면 나중에 상태에 민감한 값이나 일시적인 값이 추가되어도 자동으로 저장되지 않는다. 이는 저장 형식을 상태 객체의 우연한 구조에서 분리하는 일이다. 모든 상태 변화가 같은 저장 표현으로 이어질 수 있으므로 저장 빈도 최적화와도 구분해야 한다.

원본 [`setItem` 221~227행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L221-L227)은 현재 상태의 얕은 복사에 partialize를 적용한 뒤 state와 version을 저장한다. `partialize`는 저장할 필드를 고를 뿐, 그 결과가 이전 저장값과 같은지 비교해서 쓰기를 생략하는 기능은 아니다. 저장하지 않는 필드만 바뀌어도 set 경로를 통과하면 저장 함수가 실행될 수 있다.

## 최소 구현의 범위를 명시하기

우리 `syncPersist`는 객체 상태, 동기 문자열 저장소, 생성 시 한 번의 복원만 지원한다. 원본의 완료 이벤트, 수동 rehydrate, 비동기 저장소, 옵션 변경은 아직 넣지 않는다. 대신 저장 데이터의 `decode` 함수를 필수로 받아 도메인 입력을 검증하는 책임을 호출자에게 드러낸다. 이는 원본 API와 의도적으로 다른 학습용 선택이다.

`labs/01-zustand/09-persist/syncPersist.ts`

```ts
export type SyncPersistOptions<T, P> = {
  name: string
  storage: SyncStorage
  partialize: (state: T) => P
  decode: (value: unknown) => P
  version?: number
  migrate?: (value: unknown, oldVersion: number) => P
  merge?: (saved: P, current: T) => T
}
```

`T`는 메모리의 전체 상태이고 `P`는 저장되는 상태다. 액션과 일시 상태를 제외했으므로 둘은 같지 않을 수 있다. `decode`는 알 수 없는 저장값을 `P`로 해석한다. 버전이 다를 때는 migrate가 이전 표현을 새 `P`로 바꾼다. `merge`는 저장된 `P`를 현재 `T`와 합쳐 최종 상태 `T`를 만든다. 세 함수가 서로 다른 책임을 갖는다는 점을 타입에서 읽을 수 있다.

## 쓰기 경로를 감싸기

먼저 공개 `api.setState`를 보관하고 새 함수로 바꾼다. 실제 상태 갱신 후 `get()`으로 최신 상태를 읽어 저장한다. 초기화 함수에 넘기는 set도 따로 감싼다. 6장의 로거와 마찬가지로 외부 API와 내부 액션을 모두 다뤄야 한다.

`labs/01-zustand/09-persist/syncPersist.ts`

```ts
const version = options.version ?? 0
const write = (state: T) => options.storage.setItem(options.name, JSON.stringify({
  state: options.partialize(state), version,
}))
const savedSet = api.setState
api.setState = (...args) => {
  savedSet(...(args as Parameters<typeof savedSet>))
  write(get())
}
const savedInitial = initialize((...args) => {
  set(...(args as Parameters<typeof set>))
  write(get())
}, get, api)
api.getInitialState = () => savedInitial
```

쓰는 대상은 업데이트 입력 객체가 아니라 갱신 후 전체 상태를 partialize한 결과다. 입력이 함수이거나 일부 필드만 포함해도 저장 표현은 현재 상태를 기준으로 일관되게 만들어진다. 저장을 먼저 하고 메모리 상태를 나중에 바꾸면 업데이트 함수의 결과와 실제 저장값을 맞추기 더 어려워진다.

`getInitialState`를 초기화 함수의 원래 반환값으로 바꾼 점도 중요하다. 아래에서 저장된 숫자를 복원해 최종 생성 결과로 반환하더라도 서버 스냅샷용 초기값은 복원 전 값을 가리킨다. 원본 [`245행`](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L245-L245)도 `configResult`를 반환하도록 재정의한다. 이 차이가 10장의 SSR 실험에서 핵심이 된다.

## 복원을 반환값에 반영하기

동기 저장소에서는 초기화 도중 저장값을 바로 읽을 수 있다. 읽은 문자열이 없으면 원래 초기 상태를 반환한다. 문자열이 있으면 envelope를 해석하고 버전과 상태를 처리한다. 여기서 아직 바닐라 스토어의 초기화 함수 호출이 끝나지 않았다는 점을 기억해야 한다. 단순히 set으로 복원한 뒤 원래 초기 상태를 반환하면 바닐라 생성 함수가 그 반환값으로 상태를 다시 덮어쓸 수 있다.

`labs/01-zustand/09-persist/syncPersist.ts`

```ts
const text = options.storage.getItem(options.name)
if (text === null) {
  return savedInitial
}
const envelope: unknown = JSON.parse(text)
if (typeof envelope !== 'object' || envelope === null || !('state' in envelope)) {
  throw new Error('Invalid persisted envelope')
}
const oldVersion = 'version' in envelope && typeof envelope.version === 'number'
  ? envelope.version
  : version
const migrated = oldVersion !== version
if (migrated && !options.migrate) {
  return savedInitial
}
const saved = migrated && options.migrate
  ? options.migrate(envelope.state, oldVersion)
  : options.decode(envelope.state)
const restored = options.merge
  ? options.merge(saved, savedInitial)
  : Object.assign({}, savedInitial, saved)
if (migrated) {
  write(restored)
}
return restored
```

우리 구현은 복원 결과를 반환값으로 사용하므로 생성이 완료된 직후 `getState()`가 복원값을 읽는다. 원본도 [`stateFromStorage` 주석 247~250행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L247-L250)에서 이 덮어쓰기 문제를 설명한다. 원본은 동기와 비동기 복원을 같은 흐름으로 처리하므로 중간에 set을 호출하고 마지막 반환에서도 `stateFromStorage`를 고려한다. 우리는 동기 전용으로 범위를 좁혀 반환 흐름을 단순화했다.

숫자 필드를 읽는 decoder는 다음과 같다.

`labs/01-zustand/09-persist/syncPersist.ts`

```ts
export function decodeCount(value: unknown): { count: number } {
  if (typeof value !== 'object' || value === null || !('count' in value)
    || typeof value.count !== 'number') {
    throw new Error('Persisted count must be a number')
  }
  return { count: value.count }
}
```

이 검사는 이 실습의 저장 형식에 맞춘 것이다. 모든 숫자의 도메인 유효성까지 보장하지 않는다. 수량이 음수가 될 수 없는 앱이라면 범위 검사도 필요하다. 라이브러리의 제네릭 미들웨어가 그런 업무 규칙을 임의로 넣는 대신 호출자가 저장 형식을 정의하도록 한다.

## 같은 입력으로 실제 persist와 비교하기

실습은 `createLearning`과 `createOriginal`을 준비한다. 둘 다 같은 카운터 초기화 함수를 사용하고 같은 `localStorage` 형식에 숫자만 저장한다. 테스트는 이름 키를 나누어 같은 명령열이 서로의 데이터를 덮어쓰지 않도록 한다.

`labs/01-zustand/09-persist/syncPersist.test.ts`

```ts
function createLearning(name: string) {
  return createStore(syncPersist(initialize, {
    name, storage: localStorage, partialize: (state) => ({ count: state.count }), decode: decodeCount,
  }))
}

function createOriginal(name: string) {
  return createStore(persist(initialize, {
    name, storage: createJSONStorage(() => localStorage),
    partialize: (state) => ({ count: state.count }),
  }))
}
```

빈 저장소로 만들었을 때 기본 상태를 즉시 저장하지 않는지 먼저 확인한다. 이 책의 기준 버전에서는 생성만으로 초기 상태를 저장하지 않는다. 원본 [v5 마이그레이션 문서의 persist 절](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/docs/reference/migrations/migrating-to-v5.md#L193-L233)도 이 변화를 설명한다. 오래된 예제의 동작을 기억해서 생성 시 쓰기를 추가하면 원본과 달라진다.

저장소에 숫자 4를 미리 넣으면 생성 직후 상태 숫자는 4다. 저장하지 않은 transient는 `'fresh'`이고 액션은 함수로 남는다. `getInitialState().count`는 0이다. 내부 액션으로 한 번 증가시키고 외부 setState로 5를 넣으면 JSON에는 count와 version만 남아야 한다. 같은 키로 새 스토어를 만들면 5를 읽어야 한다.

이 비교는 jsdom의 실제 localStorage 인터페이스를 사용한다. setItem을 아무것도 하지 않는 mock으로 바꾸고 “호출되었다”만 확인하면 두 번째 생성의 복원이 검증되지 않는다. 저장한 표현이 다음 인스턴스의 입력이 되는 왕복을 확인해야 한다. 각 테스트 뒤 저장소를 지워 순서에 의존하지 않게 한다.

## version과 migrate

버전은 현재 코드가 기대하는 저장 형식의 식별자다. 상태의 모든 변경 때 증가하는 카운터가 아니다. 같은 형식에서 숫자 값만 바뀌면 version은 그대로다. 저장 형식이 바뀌었을 때 이전 데이터를 어떻게 해석할지 결정하기 위해 사용한다.

원본 [`persist.ts` 272~295행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L272-L295)은 저장된 version이 숫자이고 설정 version과 다르면 migrate를 찾는다. 있으면 저장된 상태와 이전 버전을 넘긴다. 없으면 오류를 기록하고 그 저장 상태를 그대로 적용하지 않는다. version이 없는 이전 표현을 다루는 조건도 이 분기에서 확인해야 한다.

우리 테스트는 버전 1의 숫자 2를 준비하고 버전 2로 읽을 때 10을 더해 12로 변환한다. 학습 구현과 원본 모두 최종 상태가 12이며 저장소에는 version 2가 기록되는지 확인한다. 단순히 메모리에서 변환되었는지만 확인하면 다음 실행에서도 같은 마이그레이션을 반복할 수 있다. 변환된 저장 표현까지 확인해야 한다.

원본 [`307~310행`](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L307-L310)은 복원 상태를 적용한 뒤 migrated인 경우 다시 저장한다. 동기 학습 구현은 아직 바닐라 초기화가 끝나지 않았으므로 `get()` 대신 계산한 `restored`를 write에 직접 넘긴다. 같은 목표를 초기화 시점에 맞게 다르게 표현한 것이다.

마이그레이션 함수는 어떤 버전에서 왔는지 구분해야 한다. 한 번에 여러 버전을 건너뛸 수 있는 제품에서는 “바로 이전 버전만 들어온다”는 가정이 성립하지 않을 수 있다. 이 장은 버전 하나의 변환을 검증하지만 연습에서 단계별 변환을 확장할 수 있다. 변환 함수가 저장된 원본을 직접 수정하기보다 새 표현을 반환하도록 하면 실패 분석과 테스트가 쉬워진다.

## 기본 merge는 얕다

기본 병합은 현재 상태를 먼저 펼치고 저장된 상태를 뒤에 펼친다. 저장값이 있는 키는 저장값이 우선하며, 없는 키는 현재 초기 상태가 유지된다. 액션 함수를 저장하지 않아도 남는 이유는 그 키가 현재 상태에는 있고 저장 표현에는 없기 때문이다.

`sources/zustand/src/middleware/persist.ts` [189~198행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L189-L198)

```ts
let options = {
  storage: createJSONStorage<S, void>(() => window.localStorage),
  partialize: (state: S) => state,
  version: 0,
  merge: (persistedState: unknown, currentState: S) => ({
    ...currentState,
    ...(persistedState as object),
  }),
  ...baseOptions,
}
```

중첩 객체는 다르다. 현재 profile에 name과 role이 있고 저장 profile에는 name만 있으면 profile 전체가 저장 객체로 교체되어 role이 사라질 수 있다. 실습의 실제 persist 테스트가 이를 확인한다. TypeScript는 현재 초기화 함수에서 profile.role이 있다고 추론할 수 있지만 저장된 런타임 객체가 그 필드를 보존하는지는 별개다. 저장 경계 검증과 병합 정책이 필요한 이유다.

이때 무조건 깊은 병합 라이브러리를 넣는 것이 정답은 아니다. 배열을 합칠지 교체할지, 삭제된 필드를 되살릴지, `null`이 명시적 삭제인지 기본값 부재인지 같은 도메인 규칙이 있다. 필요한 중첩 필드만 직접 합치는 사용자 merge가 더 명확할 수 있다. 저장 형식이 바뀐 문제는 migrate가, 현재 상태와 복원값의 우선순위 문제는 merge가 맡도록 역할을 구분하면 코드가 읽기 쉬워진다.

## 동기와 비동기를 같은 체인에서 다루는 `toThenable`

원본 persist는 localStorage만 지원하지 않는다. 저장소 읽기나 migrate가 Promise를 반환할 수 있다. 그렇다고 모든 결과를 `Promise.resolve`로 감싸면 원래 동기적으로 끝날 복원도 마이크로태스크 뒤로 밀린다. 동기 저장소의 생성 직후 상태를 유지하려면 동기 결과는 동기적으로 이어져야 한다.

원본 [`toThenable` 157~185행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L157-L185)은 실제 Promise면 그대로 사용하고, 일반 결과이면 then과 catch를 가진 작은 객체로 감싼다. 그 then은 콜백을 즉시 실행한 결과를 다시 같은 방식으로 연결한다. 예외가 발생하면 성공 then을 건너뛰고 catch로 넘길 수 있는 객체를 반환한다.

여기서 `.then(...)` 문법만 보고 항상 비동기라고 판단하면 초기화 순서를 잘못 읽는다. 이 원본의 작은 thenable은 동기 값을 동기적으로 흘려보내기 위해 존재한다. 반면 실제 Promise를 만나면 이후 단계는 Promise의 실행 순서를 따른다. 같은 소스 체인이 저장소의 반환 형태에 따라 다른 시점에 끝날 수 있다는 뜻이다.

원본의 `instanceof Promise` 분기를 모든 가능한 promise-like 객체나 다른 실행 영역의 Promise까지 완전하게 정규화하는 범용 구현으로 설명하지 않는다. 이 장은 기준 소스가 실제로 검사하는 조건을 따른다. 사용자 저장소를 만들 때는 선언된 반환 계약과 실제 반환 객체를 맞추는 편이 명확하다.

우리의 `syncPersist`는 이 체인을 구현하지 않는다. 동기 Storage 계약만 받아 읽기와 복원이 생성 호출 안에서 완료된다. 비동기 지원을 추가하려면 단순히 `async`를 붙이는 것보다 초기 상태 반환, 늦게 도착한 저장값의 병합, 완료 신호, 중복 복원 호출을 함께 다뤄야 한다. 다음 장은 복제품을 무리하게 늘리기보다 원본의 이 경계를 실행 가능한 비동기 저장소로 검사한다.

## 오류 정책의 차이

학습 구현은 잘못된 envelope나 잘못된 count를 만나면 생성 중 예외를 던진다. 이는 실습에서 입력 오류를 분명히 드러내려는 정책이다. 원본 persist는 복원 체인의 catch에서 `onRehydrateStorage`가 반환한 후속 콜백에 오류를 전달한다. 두 구현이 잘못된 저장값까지 같은 오류 정책을 가진다고 주장하지 않는다.

버전 불일치인데 migrate가 없는 경우에는 학습 구현이 초기 상태를 유지하며 원본처럼 진단 로그를 출력하지 않는다. 저장소를 사용할 수 없는 환경의 우회 경로도 학습 구현에는 없다. 실제 앱에서 localStorage 접근이 가능한지, 저장 실패를 사용자에게 어떻게 알릴지는 원본의 정책을 읽고 애플리케이션 요구에 맞춰 정해야 한다.

정상 입력 비교 테스트와 오류 정책의 차이를 함께 적는 이유는 작은 구현의 경계를 정직하게 유지하기 위해서다. 핵심 정상 경로가 같다는 사실은 제품 코드의 모든 복원 정책을 대체한다는 뜻이 아니다. 무엇을 생략했는지 알아야 독자가 실습을 실제 앱에 그대로 복사했을 때 어떤 판단을 추가해야 하는지 알 수 있다.

## 원본과의 차이

- 학습용 미들웨어는 동기 Storage와 객체 상태만 지원하며 생성 시 한 번 복원한다. 수동 rehydrate, 완료 구독, 비동기 migrate, 옵션 변경은 원본으로 다음 장에서 다룬다.
- `decode`를 필수로 받아 저장 상태의 도메인 검증을 명시한다. 원본 createJSONStorage의 제네릭 타입 단언은 같은 검증을 자동 수행하지 않는다.
- 동기 복원 결과를 초기화 함수의 반환값으로 직접 사용한다. 원본은 동기와 비동기를 함께 처리하면서 중간 set과 반환 결과를 모두 관리한다.
- 오류 전달, 저장소 부재, 진단 로그의 정책은 원본과 다르다. 정상 저장·복원·마이그레이션의 동일 입력 비교만 동등한 범위로 검증한다.

## 정리와 연습 문제

persist는 현재 상태를 저장 표현으로 바꾸는 partialize와, 저장 표현을 현재 상태로 되돌리는 decode·migrate·merge 경계로 나누어 읽을 수 있다. 원본은 문자열 저장소와 JSON 어댑터를 분리하고 동기 복원의 즉시성을 유지하는 thenable을 사용한다. 다음 장에서는 복원이 늦게 끝날 때 화면이 어떤 상태를 보여야 하는지 결정한다.

1. 중첩 profile의 기본 role을 유지하는 사용자 merge를 작성하라. 해답 방향은 전체 깊은 병합이 아니라 필요한 중첩 필드의 우선순위를 명시하는 것이다.
2. 저장 버전 1, 2, 3에서 현재 버전으로 오는 변환을 테스트하라. 해답 방향은 각 버전의 입력 표현을 따로 정의하고 최종 저장 형식이 하나로 수렴하는지 확인하는 것이다.
3. 저장하지 않는 transient만 바꿨을 때 실제 persist의 setItem 호출이 일어나는지 확인하라. 해답 방향은 partialize가 필터이지 쓰기 중복 제거 기능은 아니라는 점을 검증하는 것이다.
4. 잘못된 JSON 문법과 올바른 JSON이지만 잘못된 count 타입을 구분하라. 해답 방향은 파싱과 도메인 해석을 별도의 오류 경계로 다루는 것이다.
