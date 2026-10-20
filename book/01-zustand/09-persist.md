# 9장. 저장된 문자열이 다시 상태가 되기까지

새로고침 뒤에도 숫자가 남게 하는 코드는 간단해 보입니다. 바뀔 때 localStorage에 넣고 시작할 때 다시 읽으면 됩니다. 그런데 상태에 액션 함수와 일시적인 값이 섞여 있고, 저장된 데이터가 예전 버전의 모양이며, 저장소가 Promise를 반환한다면 어떨까요? 저는 persist를 읽으며 저장 자체보다 ‘돌아온 값을 지금 상태로 해석하는 규칙’에 더 많은 코드가 필요하다는 사실을 보았습니다.

이번 장은 `src/middleware/persist.ts`를 따라 저장과 복원의 경계를 읽습니다. 먼저 문자열 저장소와 상태 저장소를 나누고, JSON 어댑터를 지나, 어떤 값을 언제 저장하는지 확인합니다. 이어서 버전과 마이그레이션, 병합, 동기와 비동기를 함께 다루는 toThenable을 읽습니다. 완료 이벤트와 서버 화면의 시간표는 다음 장에서 따로 펼치겠습니다.

중요한 구분은 메모리의 전체 상태와 저장할 표현이 같지 않을 수 있다는 점입니다. 액션 함수는 현재 코드가 만들고, 로딩 여부는 이번 실행에만 필요하며, 사용자가 고른 숫자만 오래 남겨야 할 수 있습니다. persist는 이 경계를 넘는 통로를 제공하지만, 어떤 데이터가 오래 살아야 하는지는 애플리케이션이 정합니다.

실습은 `labs/01-zustand/09-persist/syncPersist.test.ts`에서 실제 `persist`와 `createJSONStorage`를 실행합니다. 저장소의 문자열, 복원된 값, 오류 콜백을 함께 관찰하며 별도의 persist 복제품은 사용하지 않습니다.

## 문자열을 다루는 곳과 상태를 다루는 곳

파일 맨 앞에는 두 저장소 인터페이스가 있습니다. 먼저 문자열 저장소와 저장값의 봉투를 봅니다.

```ts
// =======================
// 예제 9.1: 문자열 저장소와 버전이 붙은 상태 (src/middleware/persist.ts 7~24행)
// =======================
export interface StateStorage<R = unknown> {
  getItem: (name: string) => string | null | Promise<string | null>
  setItem: (name: string, value: string) => R
  removeItem: (name: string) => R
}

export type StorageValue<S> = {
  state: S
  version?: number
}

export interface PersistStorage<S, R = unknown> {
  getItem: (
    name: string,
  ) => StorageValue<S> | null | Promise<StorageValue<S> | null>
  setItem: (name: string, value: StorageValue<S>) => R
  removeItem: (name: string) => R
}
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L7-L24)

`StateStorage`는 이름으로 문자열을 읽고 쓰고 지웁니다. getItem은 문자열이나 null, 또는 그 결과의 Promise를 반환할 수 있습니다. 쓰기와 제거의 반환 타입 R도 고정된 void가 아닙니다. 저장소 구현에 따라 결과나 비동기 완료를 반환할 수 있는 자리입니다.

`StorageValue<S>`는 상태와 선택적인 버전을 묶습니다. 숫자 하나만 JSON으로 넣는 대신 `{ state, version }`라는 형태를 사용하는 이유입니다. 데이터의 내용과 그 내용을 해석할 버전 정보가 한 저장 항목 안에 함께 들어갑니다. 브라우저에 이미 남아 있는 이전 표현을 새 코드가 읽을 때 버전이 판단의 기준이 됩니다.

`PersistStorage`는 문자열이 아니라 이 봉투를 읽고 씁니다. persist 본체는 JSON 문법을 알 필요 없이 state와 version을 다룰 수 있습니다. 문자열을 사용하는 환경에는 어댑터를 끼우고, 이미 구조화된 값을 저장하는 구현에는 해당 계약을 직접 제공할 수 있습니다. 저장 매체와 상태 복원 정책을 분리한 것입니다.

이 인터페이스만으로 디스크에 쓰기가 반드시 성공한다거나 여러 창이 자동으로 동기화된다고 생각하면 안 됩니다. getItem, setItem, removeItem이라는 호출 경계만 정해져 있습니다. 원본 persist에는 다른 탭의 storage 이벤트를 구독해 실시간으로 상태를 맞추는 코드가 이 경로에 없습니다. 지속성과 동기화는 서로 다른 요구입니다.

## createJSONStorage는 변환 경계입니다

두 인터페이스를 연결하는 함수는 다음과 같습니다.

```ts
// =======================
// 예제 9.2: 저장소를 얻고 JSON을 변환하는 어댑터 (src/middleware/persist.ts 31~61행)
// =======================
export function createJSONStorage<S, R = unknown>(
  getStorage: () => StateStorage<R>,
  options?: JsonStorageOptions,
): PersistStorage<S, unknown> | undefined {
  let storage: StateStorage<R> | undefined
  try {
    storage = getStorage()
  } catch {
    // prevent error if the storage is not defined (e.g. when server side rendering a page)
    return
  }
  const persistStorage: PersistStorage<S, R> = {
    getItem: (name) => {
      const parse = (str: string | null) => {
        if (str === null) {
          return null
        }
        return JSON.parse(str, options?.reviver) as StorageValue<S>
      }
      const str = storage.getItem(name) ?? null
      if (str instanceof Promise) {
        return str.then(parse)
      }
      return parse(str)
    },
    setItem: (name, newValue) =>
      storage.setItem(name, JSON.stringify(newValue, options?.replacer)),
    removeItem: (name) => storage.removeItem(name),
  }
  return persistStorage
}
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L31-L61)

처음 try/catch는 저장소를 얻는 함수만 감쌉니다. 서버에서 window가 없거나 접근 자체가 실패하면 undefined를 반환합니다. 주석도 서버 사이드 렌더링에서 저장소가 정의되지 않은 경우를 예로 듭니다. 이 처리가 있으므로 저장소를 사용할 수 없는 환경에서 어댑터 생성 자체가 반드시 예외로 끝나지는 않습니다.

하지만 이것이 모든 저장 오류를 무시한다는 뜻은 아닙니다. getItem의 호출, JSON.parse, JSON.stringify, setItem은 뒤에서 실행됩니다. 처음의 catch 범위 안에 있지 않습니다. 읽기 중 오류는 persist의 복원 체인에서 처리될 수 있고, 일반 갱신 중 쓰기 오류는 그 호출 경로를 따라 전달됩니다. 오류가 어디에서 잡히는지는 단계별로 봐야 합니다.

getItem의 결과가 null이면 저장값이 없다는 뜻으로 그대로 반환합니다. 문자열이면 JSON.parse를 실행하고, Promise이면 그 뒤에 parse를 연결합니다. 동기 저장소를 일부러 Promise로 바꾸지 않으므로 동기 읽기는 동기 결과로 유지됩니다. 이 선택은 뒤의 초기화 순서와 직접 이어집니다.

쓰기는 봉투를 JSON.stringify로 바꾼 뒤 실제 저장소에 넘깁니다. replacer와 reviver 옵션도 이 경계에 전달됩니다. 따라서 기본 JSON 표현으로 유지되지 않는 값이 있다면 애플리케이션이 그 표현을 설계할 수 있습니다. 다만 변환 함수를 제공했다고 모든 타입의 복원이 자동으로 해결되는 것은 아닙니다. 저장한 모양과 읽을 때 되돌리는 규칙이 서로 맞아야 합니다.

`JSON.parse(...) as StorageValue<S>`의 as도 주의해서 읽어야 합니다. 타입 단언은 JSON 내용의 검증이 아닙니다. 유효한 JSON 문자열에 count가 문자열로 들어 있어도 파싱은 성공합니다. 제네릭 S가 숫자라고 적혀 있다는 이유로 런타임 데이터가 숫자가 되지는 않습니다.

실습은 `{ state: { count: 'wrong' }, version: 0 }`을 저장한 뒤 실제 persist로 읽습니다. getState의 타입은 숫자를 설명해도 실행값은 문자열입니다. 이것을 원본의 검증 기능으로 고치지 않고 경계로 기록합니다. 도메인 검증이 필요하면 저장 어댑터나 migrate, merge처럼 외부 데이터를 해석하는 곳에 애플리케이션의 검증을 넣어야 합니다.

## 기본값은 현재 상태 위에 저장값을 얹습니다

persistImpl이 시작되면 옵션을 구성합니다.

```ts
// =======================
// 예제 9.3: 기본 저장소, 저장 표현, 버전과 병합 (src/middleware/persist.ts 187~206행)
// =======================
const persistImpl: PersistImpl = (config, baseOptions) => (set, get, api) => {
  type S = ReturnType<typeof config>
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

  let hasHydrated = false
  // Counter to track hydration versions and prevent race conditions
  // when multiple rehydrate() calls happen concurrently
  let hydrationVersion = 0
  const hydrationListeners = new Set<PersistListener<S>>()
  const finishHydrationListeners = new Set<PersistListener<S>>()
  let storage = options.storage
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L187-L206)

기본 저장소는 localStorage의 JSON 어댑터입니다. 기본 partialize는 상태를 그대로 반환하고, 기본 version은 0입니다. 기본 merge는 현재 상태를 먼저 펼치고 그 위에 저장된 상태를 펼칩니다. 같은 키가 있으면 저장값이 우선합니다. 마지막에 baseOptions를 펼치므로 사용자가 지정한 정책이 기본값을 덮습니다.

이 순서를 보면 복원은 저장된 객체를 무조건 최종 상태로 사용하는 일이 아니라는 것을 알 수 있습니다. 지금 코드가 만든 초기 상태에는 액션 함수와 새 필드의 기본값이 있습니다. 저장값에는 오래 남길 데이터 일부만 있을 수 있습니다. 현재 상태를 바탕에 두고 저장된 필드를 얹으면 저장하지 않은 액션과 일시 필드가 남을 수 있습니다.

다만 이 merge는 **얕은 병합(shallow merge)**입니다. 저장된 profile 객체에 name만 있고 현재 profile에 name과 role이 있어도, 최상위 profile 키가 덮이므로 role이 사라집니다. 실습은 이 사례를 실제 localStorage 왕복으로 확인합니다. 기본 병합이 모든 중첩 기본값을 보존한다고 기대하면 저장 형식을 바꿀 때 문제가 생깁니다.

사용자 merge는 이런 정책을 바꿀 수 있는 자리입니다. 저장값의 구조를 확인하고 중첩 필드의 기본값을 유지하거나, 현재 실행의 특정 필드를 우선하도록 할 수 있습니다. 중요한 것은 깊게 병합하는 것이 항상 정답은 아니라는 점입니다. 삭제된 필드를 다시 살리면 안 되는 경우도 있으므로 도메인의 복원 규칙을 명시해야 합니다.

옵션 아래에는 hasHydrated, hydrationVersion, 두 리스너 집합이 있습니다. 이번 장에서는 저장과 복원 데이터의 경로를 중심으로 읽고, 이 값들이 복원 시작과 완료를 어떻게 제어하는지는 다음 장에서 확인합니다. 저장 매체에 쓰는 version과 진행 중 복원을 구분하는 hydrationVersion이 서로 다른 값이라는 점만 미리 구분해 두겠습니다.

## 저장소가 없을 때 남는 기능

옵션에서 얻은 storage가 없으면 원본은 원래 초기화 함수를 다른 set과 함께 실행하고 반환합니다.

```ts
// =======================
// 예제 9.4: 저장소가 없어도 메모리 갱신은 남습니다 (src/middleware/persist.ts 208~219행)
// =======================
  if (!storage) {
    return config(
      (...args) => {
        console.warn(
          `[zustand persist middleware] Unable to update item '${options.name}', the given storage is currently unavailable.`,
        )
        set(...(args as Parameters<typeof set>))
      },
      get,
      api,
    )
  }
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L208-L219)

이 set은 경고를 남긴 뒤 받은 set을 호출합니다. 저장할 수 없어도 메모리 스토어의 기본 기능까지 멈추지는 않는 선택입니다. 그러나 이 빠른 반환 아래에서 구성하는 persist API는 만들어지지 않습니다. 타입에서 persist 메서드가 보인다고 저장소를 얻지 못한 환경의 런타임에도 반드시 존재한다고 가정할 수는 없습니다.

이 분기는 getStorage가 실패한 경우와 나중의 JSON 파싱 오류가 다른 경로라는 점도 보여 줍니다. 전자는 저장 어댑터 자체가 없어서 조기 반환하고, 후자는 어댑터가 존재한 채 복원 체인 안에서 실패합니다. 둘을 모두 ‘복원 실패’라는 한 상태로 묶으면 관찰할 수 있는 API와 콜백이 달라지는 이유를 놓칩니다.

실습은 getStorage가 오류를 던지면 createJSONStorage가 undefined를 돌려주는 부분을 직접 확인합니다. 저장 매체가 없는 환경에서 어떤 UX를 제공할지는 이 장의 숫자 실험을 넘어서는 애플리케이션 정책입니다. 원본이 제공하는 fallback의 범위를 먼저 정확히 알아야 그 위에 필요한 처리를 놓을 수 있습니다.

## partialize는 쓰기를 건너뛰는 비교가 아닙니다

저장소가 있으면 setItem이라는 내부 함수를 만듭니다.

```ts
// =======================
// 예제 9.5: 저장할 표현을 골라 봉투에 넣습니다 (src/middleware/persist.ts 221~227행)
// =======================
  const setItem = () => {
    const state = options.partialize({ ...get() })
    return (storage as PersistStorage<S, unknown>).setItem(options.name, {
      state,
      version: options.version,
    })
  }
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L221-L227)

현재 상태를 얕게 복사한 뒤 partialize에 전달합니다. 그 결과를 state로, 현재 옵션의 version을 버전으로 저장합니다. **부분 선택(partialize)**은 전체 메모리 상태에서 저장할 표현을 고르는 단계입니다. 이전 저장값과 비교해 변경이 없으면 쓰지 않는 단계는 이 코드에 없습니다.

실습의 상태에는 count, transient, increment가 있습니다. count만 저장하고 나머지는 현재 코드의 기본값으로 남깁니다. 액션 함수가 JSON에서 우연히 빠지는 동작에 기대지 않고, 저장할 필드를 명시적으로 고릅니다. 이후 상태에 필드가 추가되어도 저장 형식이 자동으로 넓어지지 않게 하는 선택입니다.

이때 transient만 바꾸어도 set 경로를 통과하면 setItem이 실행됩니다. partialize 결과가 똑같은 count라고 해서 쓰기를 생략하지 않습니다. 심지어 현재 상태 참조를 그대로 setState에 넘겨 바닐라 알림이 생략되는 경우에도 persist 래퍼는 뒤에서 저장을 시도할 수 있습니다. 실습은 두 호출 모두 같은 JSON을 쓰는지 기록해 확인합니다.

따라서 partialize를 쓰면 저장 빈도도 줄어든다고 설명하면 틀립니다. 줄이는 것은 표현의 범위입니다. 저장 비용을 줄이려면 별도의 중복 제거 정책이나 적절한 갱신 설계를 검토해야 합니다. 원본에 없는 debounce나 비교 캐시가 partialize에 숨어 있다고 가정하지 않습니다.

얕은 복사를 만드는 이유도 범위를 과장하면 안 됩니다. 최상위 객체는 새로 만들지만 중첩 참조까지 모두 복제하지 않습니다. partialize가 중첩 객체를 직접 변경해도 원본 상태가 절대 영향을 받지 않는다는 방어 장치는 아닙니다. 선택 함수는 저장할 값을 계산하는 함수로 두고 입력을 변형하지 않는 편이 계약과 맞습니다.

## 내부 액션과 외부 갱신을 모두 저장합니다

저장 함수가 준비되면 두 갱신 통로를 감쌉니다.

```ts
// =======================
// 예제 9.6: API와 초기화 함수에 각각 저장을 연결합니다 (src/middleware/persist.ts 229~245행)
// =======================
  const savedSetState = api.setState

  api.setState = (state, replace) => {
    savedSetState(state, replace as any)
    return setItem()
  }

  const configResult = config(
    (...args) => {
      set(...(args as Parameters<typeof set>))
      return setItem()
    },
    get,
    api,
  )

  api.getInitialState = () => configResult
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L229-L245)

먼저 공개 api.setState를 보관하고 새 함수로 바꿉니다. 실제 갱신을 먼저 수행한 뒤 setItem을 호출합니다. 이어서 config에 전달하는 set도 같은 순서로 감쌉니다. 6장의 비교용 로거가 내부 set만 감싸 외부 호출을 놓쳤던 것과 달리, persist는 두 통로 모두 저장하도록 연결합니다.

setItem은 입력 partial이 아니라 get으로 읽은 현재 상태를 저장합니다. 함수형 갱신이나 얕은 병합이 끝난 결과를 저장하려면 이 순서가 필요합니다. 입력으로 `{ count: 5 }`만 받았더라도 저장 정책이 선택한 다른 필드의 현재값이 함께 들어갈 수 있습니다. 저장할 표현은 최종 상태를 기준으로 계산합니다.

실습은 증가 액션을 한 번 호출한 직후 count 1의 저장 봉투를 확인하고, 이어서 외부 setState로 count 5와 transient를 바꾼 뒤 count 5만 저장되었는지 확인합니다. 나중에 같은 키로 새 스토어를 만들면 5를 읽습니다. 내부 경로와 외부 경로, 다시 읽기까지 하나의 실제 패키지 흐름으로 연결한 테스트입니다.

여기서 메모리 갱신과 저장 성공은 원자적인 하나의 작업이 아닙니다. set이 먼저 끝난 뒤 저장소의 setItem이 오류를 던지면 현재 상태는 이미 바뀌어 있습니다. 원본에는 이전 상태로 되돌리는 롤백 코드가 없습니다. 실습은 쓰기 실패를 던지는 저장소로 실제 setState를 호출해 오류와 메모리의 새 값이 함께 남는지 확인합니다.

쓰기 반환값도 저장소의 결과를 돌려주는 경로로 이어집니다. 비동기 저장소에서는 메모리 반영이 끝난 사실과 외부 쓰기가 완료된 사실을 구분해야 합니다. 모든 액션이 그 반환값을 호출자에게 돌려주도록 작성된 것도 아니므로, 실제 사용 코드에서 await 가능한 경로를 확인해야 합니다. persist를 붙였다는 이유만으로 사용자의 모든 액션이 저장 완료까지 기다리는 것은 아닙니다.

마지막 줄에서 api.getInitialState를 configResult를 읽는 함수로 바꿉니다. configResult는 저장값을 병합하기 전, 현재 코드의 초기화 함수가 만든 상태입니다. 현재 상태에는 복원값이 들어가더라도 서버 스냅샷의 기준은 이 초기 상태로 남길 수 있습니다. 이 의도는 다음 장의 실제 hydration 실험에서 분명해집니다.

## 버전이 다르면 해석 규칙이 필요합니다

복원 함수는 저장소에서 봉투를 읽은 뒤 버전을 비교합니다. 핵심 분기는 다음과 같습니다.

```ts
// =======================
// 예제 9.7: 저장 버전과 migrate의 결과를 구분합니다 (src/middleware/persist.ts 269~295행)
// =======================
    // bind is used to avoid `TypeError: Illegal invocation` error
    return toThenable(storage.getItem.bind(storage))(options.name)
      .then((deserializedStorageValue) => {
        if (deserializedStorageValue) {
          if (
            typeof deserializedStorageValue.version === 'number' &&
            deserializedStorageValue.version !== options.version
          ) {
            if (options.migrate) {
              const migration = options.migrate(
                deserializedStorageValue.state,
                deserializedStorageValue.version,
              )
              if (migration instanceof Promise) {
                return migration.then((result) => [true, result] as const)
              }
              return [true, migration] as const
            }
            console.error(
              `State loaded from storage couldn't be migrated since no migrate function was provided`,
            )
          } else {
            return [false, deserializedStorageValue.state] as const
          }
        }
        return [false, undefined] as const
      })
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L269-L295)

숫자 version이 있고 현재 옵션의 version과 다르면 migrate를 찾습니다. migrate는 저장된 state와 이전 version을 받습니다. 반환값은 현재 저장 형식의 상태이며 Promise일 수도 있습니다. 성공 결과 앞에 true를 붙여 나중 단계에 변환이 일어났음을 전달합니다.

migrate가 없으면 오류를 기록하고 저장 상태를 사용하지 않는 경로로 내려갑니다. 버전이 다른 데이터를 현재 상태에 그대로 합쳐 우연히 작동하기를 기대하지 않습니다. 실습은 초기값이 유지되고 오류가 한 번 기록되는지 확인합니다. 여기서 ‘무시한다’는 말은 저장소 파일을 삭제한다는 뜻이 아니라 이번 복원의 병합 입력으로 사용하지 않는다는 뜻입니다.

반대로 저장 봉투에 숫자 버전이 없으면 이 불일치 조건에 들어가지 않습니다. state를 그대로 반환해 병합합니다. 현재 옵션이 2라고 해서 버전 없는 과거 데이터가 자동으로 migrate에 전달되는 것은 아닙니다. 실습은 version 없는 봉투가 그대로 적용되고 migrate는 호출되지 않는 경계를 확인합니다.

**마이그레이션(migration)**은 오래된 표현을 현재 표현으로 바꾸는 작업입니다. 실습에서는 이전 oldCount를 count로 옮기고 새 버전으로 저장합니다. migrate의 입력 타입이 unknown이므로 실제 객체인지, 필요한 필드가 숫자인지 확인한 뒤 변환합니다. 원본의 제네릭만으로 외부 데이터가 검증되지 않는다는 앞 절의 문제를 애플리케이션 경계에서 처리한 예입니다.

버전이 같을 때는 migrate가 호출되지 않습니다. 따라서 migrate에만 검증을 넣으면 같은 버전의 손상되거나 잘못된 데이터는 별도 경로로 들어올 수 있습니다. 버전 변환과 모든 읽기의 검증이 같은 요구인지 구분해야 합니다. 앱의 저장소 경계에서 항상 검증해야 한다면 어댑터나 merge를 포함한 전체 읽기 정책을 설계해야 합니다.

실습에는 Promise를 반환하는 migrate도 있습니다. 자동 복원을 생략하고 rehydrate를 호출한 뒤 완료 전의 hasHydrated와 완료 후의 상태를 확인합니다. 고정 시간을 기다리지 않고 실제 반환된 복원 작업을 기다립니다. 이 테스트는 입력 저장소가 동기여도 중간 변환이 비동기라면 복원이 나중에 끝날 수 있다는 점을 보여 줍니다.

## merge가 끝난 결과는 전체 교체합니다

읽기와 버전 변환을 지나면 저장값을 현재 상태에 합칩니다.

```ts
// =======================
// 예제 9.8: 병합한 상태를 적용하고 변환된 표현을 다시 씁니다 (src/middleware/persist.ts 296~311행)
// =======================
      .then((migrationResult) => {
        // Abort if a newer hydration has started
        if (currentVersion !== hydrationVersion) {
          return
        }
        const [migrated, migratedState] = migrationResult
        stateFromStorage = options.merge(
          migratedState as S,
          get() ?? configResult,
        )

        set(stateFromStorage as S, true)
        if (migrated) {
          return setItem()
        }
      })
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L296-L311)

먼저 이 복원이 여전히 유효한지 확인합니다. hydrationVersion은 다음 장의 경쟁 조건에서 자세히 읽겠습니다. 여기서는 유효한 작업이라면 migrate 결과와 현재 상태를 options.merge에 넘긴다는 점에 집중합니다. 현재 상태가 아직 없으면 configResult를 사용합니다.

merge가 반환한 것은 이미 최종 상태입니다. 그래서 set의 두 번째 인자에 true를 넣어 전체 교체합니다. 바닐라 set에서 한 번 더 기본 병합을 해 버리면 사용자 merge가 의도적으로 뺀 키가 살아날 수 있습니다. 병합 정책은 options.merge가 책임지고, set은 그 결과를 그대로 적용하는 역할입니다.

변환이 있었다면 setItem을 호출해 새 버전의 표현을 다시 저장합니다. 다음 생성에서도 같은 과거 데이터에 대해 계속 migrate를 반복하지 않도록 하는 경로입니다. 반면 저장 데이터가 없거나 같은 버전을 그대로 읽었다고 무조건 초기 상태를 쓰지는 않습니다. 실습의 첫 테스트는 빈 저장소로 생성한 뒤에도 항목이 없음을 확인합니다.

이 차이는 버전 5를 읽을 때 특히 유의할 부분입니다. 저장소를 연결했다는 것과 생성 순간에 초기값을 저장한다는 것은 다른 동작입니다. 원본의 마이그레이션 가이드도 생성 시 초기 상태를 자동 저장하지 않는 변화를 설명합니다. 이 장에서는 추측 대신 실제 빈 저장소의 값을 확인합니다.

## toThenable은 동기를 동기로 남깁니다

저장소 읽기와 migrate가 때로는 동기이고 때로는 Promise라면, 복원 과정을 하나의 흐름으로 작성하기 어렵습니다. 모두 Promise.resolve로 바꾸면 편하지만 동기 저장소까지 나중 시점으로 미뤄집니다. 원본은 별도의 thenable 어댑터로 이 차이를 보존합니다.

```ts
// =======================
// 예제 9.9: 동기 결과와 예외를 같은 체인에 연결합니다 (src/middleware/persist.ts 157~185행)
// =======================
const toThenable =
  <Result, Input>(
    fn: (input: Input) => Result | Promise<Result> | Thenable<Result>,
  ) =>
  (input: Input): Thenable<Result> => {
    try {
      const result = fn(input)
      if (result instanceof Promise) {
        return result as Thenable<Result>
      }
      return {
        then(onFulfilled) {
          return toThenable(onFulfilled)(result as Result)
        },
        catch(_onRejected) {
          return this as Thenable<any>
        },
      }
    } catch (e: any) {
      return {
        then(_onFulfilled) {
          return this as Thenable<any>
        },
        catch(onRejected) {
          return toThenable(onRejected)(e)
        },
      }
    }
  }
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L157-L185)

함수 실행 결과가 Promise이면 그대로 반환합니다. 그렇지 않으면 then 메서드를 가진 객체를 만들고, then이 호출될 때 onFulfilled를 즉시 실행합니다. 그 결과도 다시 toThenable로 감싸므로 동기 단계는 계속 동기적으로 이어지고, 어느 단계가 Promise를 반환하면 그 뒤는 비동기 체인으로 넘어갈 수 있습니다.

함수 실행에서 예외가 나면 성공 콜백을 건너뛰고 catch에서 onRejected를 실행하는 객체를 반환합니다. 이 때문에 동기 JSON 파싱 오류도 복원 체인의 오류 콜백 경로로 모을 수 있습니다. 임의의 모든 Promise 구현을 다시 만드는 일반 유틸리티라기보다 이 파일에서 동기와 Promise 결과를 함께 이어 쓰기 위한 도구입니다.

실습은 잘못된 JSON을 localStorage에 넣고 스토어를 생성합니다. 후속 onRehydrateStorage 콜백에 SyntaxError가 전달되고, 현재 상태는 기본값이며 hasHydrated는 거짓입니다. 생성자가 무조건 예외를 밖으로 던진다거나 파싱 오류를 조용히 정상 복원으로 처리한다는 설명과 모두 다릅니다. 오류가 관찰되는 자리가 복원 후속 콜백입니다.

동기 저장소의 정상 복원에서는 생성 함수가 반환될 때 이미 저장값이 현재 상태에 들어 있고 hasHydrated도 참일 수 있습니다. 별도의 tick을 기다릴 필요가 없습니다. 비동기 읽기나 비동기 migrate가 있으면 기본 상태로 생성이 끝난 뒤 나중에 복원됩니다. 같은 API가 두 시간표를 제공하는 이유가 이 thenable에 있습니다.

## 초기화의 마지막 대입을 이겨야 합니다

동기 복원에는 한 가지 순서 문제가 더 있습니다. 바닐라 생성기는 초기화 함수가 반환한 값을 마지막에 state에 대입합니다. persist가 초기화 도중 set으로 저장값을 넣었어도, 마지막 반환값이 기본 상태라면 그 값이 다시 덮입니다. 원본은 이 문제를 주석으로 직접 설명합니다.

```ts
// =======================
// 예제 9.10: 동기 복원의 반환값을 따로 기억합니다 (src/middleware/persist.ts 247~250행)
// =======================
  // a workaround to solve the issue of not storing rehydrated state in sync storage
  // the set(state) value would be later overridden with initial state by create()
  // to avoid this, we merge the state from localStorage into the initial state.
  let stateFromStorage: S | undefined
```

[원본 보기](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/middleware/persist.ts#L247-L250)

stateFromStorage에 병합 결과를 기억하고, 함수의 마지막에서 그 값이 있으면 반환합니다. 비동기 복원은 아직 값이 없으므로 configResult로 먼저 생성되고 나중에 set이 반영됩니다. 초기화 함수 반환값이 현재 상태를 결정한다는 2장의 두 줄이 이 미들웨어에서는 동기 복원용 별도 변수의 이유가 된 것입니다.

동기 완료 콜백이 다시 상태를 바꿀 수도 있으므로 원본은 콜백 뒤의 get 결과를 stateFromStorage에 다시 넣습니다. 그렇지 않으면 콜백이 만든 최종 상태를 오래된 병합 결과가 마지막 반환에서 덮을 수 있습니다. 이 세부 순서는 다음 장에서 완료 이벤트와 함께 읽겠습니다. 저장소 코드도 결국 스토어 초기화의 시간에 맞추어야 합니다.

## 정리하면

- StateStorage는 문자열을, PersistStorage는 state와 version의 봉투를 다룹니다. createJSONStorage가 두 표현을 연결합니다.
- partialize는 저장 범위를 고르며 쓰기 횟수를 비교하거나 줄이지 않습니다. 내부 액션과 외부 API 모두 저장 경로를 통과합니다.
- 버전이 다르면 migrate가 필요하고, 기본 merge는 현재 상태 위에 저장값을 얕게 얹습니다. 병합 결과는 전체 교체합니다.
- JSON 파싱과 타입 단언은 도메인 검증이 아닙니다. 메모리 갱신 뒤 저장이 실패해도 자동 롤백하지 않습니다.
- toThenable은 동기 복원을 동기로 남기며, stateFromStorage는 초기화 마지막 대입에서도 복원값을 보존합니다.

제가 persist에서 배운 것은 저장 기능을 한 번의 쓰기로 설명할 수 없다는 점입니다. 표현, 버전, 검증, 병합, 시간이라는 서로 다른 결정을 연결해야 다음 실행의 상태가 만들어집니다. 원본은 그중 애플리케이션이 정해야 할 부분을 옵션으로 남기고, 공통적인 전달과 순서를 구현합니다.

다음 장에서는 그 시간표를 더 자세히 읽습니다. 복원이 시작되고 끝났다는 사실을 어떻게 관찰하는지, 오래된 작업이 나중에 도착하면 어떻게 되는지, 그리고 서버 HTML과 복원된 상태가 어떻게 함께 존재할 수 있는지 확인하겠습니다.
