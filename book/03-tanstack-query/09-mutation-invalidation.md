# 9장. 저장이 끝났다는 말에는 순서가 들어 있습니다

저는 Mutation의 성공 콜백을 읽으면서 서버 응답이 오면 곧바로 성공 상태가 될 것이라고 예상했습니다. 그런데 원본은 여러 콜백을 await한 뒤에야 `success` 액션을 보냅니다. 서버의 쓰기가 끝났다는 사실과 화면에서 이 작업을 완료했다고 보아도 된다는 사실을 같은 순간으로 잡지 않은 것입니다. 목록을 다시 확인하는 일까지 완료 경계에 포함할 수 있는 이유가 여기 있었습니다.

이번 장에서는 **변이(mutation)**를 서버에 변경을 요청하는 명령이라는 뜻으로 사용합니다. 자바스크립트 객체를 제자리에서 수정한다는 뜻과는 구분합니다. 조회는 같은 실행을 공유할 수 있지만 변경 명령 두 번은 두 번의 의도일 수 있습니다. 먼저 이 차이가 Cache의 구조에 어떻게 나타나는지 보고, 그다음 콜백과 무효화, 낙관적 갱신의 순서를 읽겠습니다.

## 같은 mutationKey가 같은 실행을 뜻하지 않습니다

상품을 조회하는 두 호출은 결과를 함께 기다려도 자연스럽습니다. 반면 상품을 두 번 추가하는 호출을 키가 같다는 이유로 하나로 합치면 한 번의 명령이 사라집니다. MutationCache는 QueryCache처럼 해시 하나에 객체 하나를 대응시키지 않고, 각각의 Mutation 인스턴스를 Set에 보관합니다. mutationKey는 기본 옵션이나 검색에 사용할 수 있지만 실행 중복 제거의 열쇠는 아닙니다.

MutationObserver의 `mutate`를 보면 이 차이가 분명합니다. 매 호출마다 이전 Mutation에서 떨어진 뒤 Cache에 새 Mutation을 만들고 실행합니다.

```ts
// =======================
// 예제 9.1: mutate마다 새 실행을 관찰합니다 (packages/query-core/src/mutationObserver.ts 217~232행)
// =======================
  mutate(
    variables: TVariables,
    options?: MutateOptions<TData, TError, TVariables, TOnMutateResult>,
  ): Promise<TData> {
    this.#mutateOptions = options

    this.#currentMutation?.removeObserver(this)

    this.#currentMutation = this.#client
      .getMutationCache()
      .build(this.#client, this.options)

    this.#currentMutation.addObserver(this)

    return this.#currentMutation.execute(variables)
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/mutationObserver.ts#L217-L232)

이 Observer가 현재 보여 주는 실행은 하나입니다. 같은 Observer에서 mutate를 연속으로 호출하면 이전 명령이 취소되는 것이 아니라 관찰 대상이 새 명령으로 이동합니다. 이전 Mutation은 자신의 실행과 옵션 콜백을 계속 진행할 수 있습니다. 화면의 최신 결과와 캐시에 남은 모든 실행 기록이 같은 범위를 갖지 않는 것입니다.

Cache의 `build`는 새로운 mutationId를 부여하고 기본 옵션을 적용한 Mutation을 추가합니다. QueryCache의 build가 먼저 기존 해시를 찾았던 것과 대조됩니다. 두 클래스에 같은 메서드 이름이 있다고 같은 재사용 규칙을 기대해서는 안 됩니다. 조회의 정체성과 명령의 정체성이 다르기 때문에 보관 구조도 다릅니다.

이 설계는 서버의 멱등성을 대신하지 않습니다. 같은 요청을 두 번 보내도 한 번만 처리되어야 하는 도메인이라면 서버가 이해하는 idempotency key 같은 계약이 별도로 필요할 수 있습니다. TanStack Query의 mutationKey가 그 서버 계약을 자동으로 구현하지는 않습니다. 라이브러리가 실행을 나누어 보관하는 것과 서버가 중복 명령을 판정하는 것은 다른 층의 일입니다.

## Mutation도 Retryer를 쓰지만 기본 재시도는 다릅니다

Mutation의 `execute`는 Query와 같은 `createRetryer`를 사용합니다. 다만 실행 함수는 mutationFn이고 기본 retry는 0입니다. 명령이 실패한 것처럼 보였어도 서버에서 이미 처리되었을 수 있으므로, 조회와 같은 기본 재시도를 무조건 적용하지 않습니다. 사용자가 재시도를 켜는 경우에는 그 명령의 반복 실행 의미를 알아야 합니다.

실행 문맥에는 Client, meta, mutationKey가 들어갑니다. mutationFn은 variables와 이 문맥을 받습니다. 여기서 문맥과 `onMutate`의 반환값은 다른 값입니다. 원본 타입 이름도 MutationFunctionContext와 TOnMutateResult로 구분합니다. 둘 다 예전 설명에서 context라고 불렸을 수 있지만 실제 인자 위치를 읽을 때는 무엇을 뜻하는지 분리해야 합니다.

Retryer의 `canRun`은 MutationCache에 위임합니다. 온라인인지와 별개로 같은 scope의 앞선 명령을 기다려야 할 수 있기 때문입니다. Query는 항상 실행 가능하다고 답했지만 Mutation은 실행 순서 제약을 추가합니다. 재시도 엔진을 재사용하면서 실행할 수 있는 조건만 주입한 사례입니다.

## onMutate는 요청 전에 끝나야 합니다

새 명령이면 먼저 pending 액션으로 변수와 시작 시각을 기록합니다. 그다음 Cache의 onMutate, 옵션의 onMutate를 순서대로 기다립니다.

```ts
// =======================
// 예제 9.2: 복원과 새 실행, onMutate의 순서 (packages/query-core/src/mutation.ts 333~363행)
// =======================
    const restored = this.state.status === 'pending'
    const isPaused = !retryer.canStart()

    try {
      if (restored) {
        // Dispatch continue action to unpause restored mutation
        onContinue()
      } else {
        this.#dispatch({ type: 'pending', variables, isPaused })
        // Notify cache callback
        if (this.#mutationCache.config.onMutate) {
          await this.#mutationCache.config.onMutate(
            variables,
            this as Mutation<unknown, unknown, unknown, unknown>,
            mutationFnContext,
          )
        }
        const context = await this.options.onMutate?.(
          variables,
          mutationFnContext,
        )
        if (context !== this.state.context) {
          this.#dispatch({
            type: 'pending',
            context,
            variables,
            isPaused,
          })
        }
      }
      const data = await retryer.start()
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/mutation.ts#L333-L363)

Cache의 콜백은 앱 전체에 적용하는 관찰 지점이고, 옵션의 콜백은 이 Mutation에 붙은 정책입니다. 기본 옵션의 콜백은 개별 옵션으로 덮어쓸 수 있지만 Cache 콜백은 별도로 호출됩니다. 전역 로깅 같은 처리를 기본 옵션에만 넣었을 때 개별 Mutation이 그것을 덮어쓸 수 있다는 차이를 알고 있어야 합니다.

옵션의 onMutate 반환값은 Mutation state의 context에 저장됩니다. 실패 때 복원할 이전 데이터나 성공 뒤 필요한 실행별 정보를 여기에 담을 수 있습니다. Cache의 onMutate 반환값을 같은 방식으로 저장하지는 않습니다. 콜백 이름이 같아도 맡은 역할과 반환값 계약은 다릅니다. 실행마다 다른 롤백 자료를 전역 변수에 넣는 대신 해당 Mutation에 연결할 수 있습니다.

원본은 Cache의 onMutate가 없으면 그 await 자체를 건너뜁니다. 그래서 옵션 onMutate의 동기적인 앞부분이 불필요하게 뒤로 밀리지 않습니다. 그 반환값은 여전히 await하므로 비동기 준비 작업이 끝난 다음 mutationFn이 시작됩니다. 호출 직후 무엇이 이미 실행되었는지까지 중요할 때는 선택적 호출에 붙은 await와 조건문 안의 await가 같은 순서를 만들지 않는다는 점을 볼 수 있습니다.

복원된 pending Mutation은 이 준비 단계를 다시 실행하지 않고 continue 액션을 보냅니다. 이미 실행 전에 해 둔 낙관적 갱신을 복원 뒤 또 적용하면 같은 변경을 두 번 더할 수 있기 때문입니다. 복원은 새 명령 생성과 다릅니다. 12장에서 멈춘 Mutation의 상태를 전달할 때 이 분기가 왜 필요한지 다시 연결됩니다.

## 성공 콜백은 종류별로 Cache와 옵션을 오갑니다

여기가 이 장에서 순서를 정확히 읽어야 할 부분입니다. Cache의 모든 콜백을 먼저 실행한 뒤 옵션의 모든 콜백을 실행하는 것이 아닙니다. 성공 콜백의 종류마다 Cache와 옵션이 번갈아 나옵니다.

```ts
// =======================
// 예제 9.3: 실행 결과와 두 onSuccess (packages/query-core/src/mutation.ts 363~379행)
// =======================
      const data = await retryer.start()

      // Notify cache callback
      await this.#mutationCache.config.onSuccess?.(
        data,
        variables,
        this.state.context,
        this as Mutation<unknown, unknown, unknown, unknown>,
        mutationFnContext,
      )

      await this.options.onSuccess?.(
        data,
        variables,
        this.state.context!,
        mutationFnContext,
      )
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/mutation.ts#L363-L379)

```ts
// =======================
// 예제 9.4: 두 onSettled 뒤의 성공 상태 확정 (packages/query-core/src/mutation.ts 381~400행)
// =======================
      // Notify cache callback
      await this.#mutationCache.config.onSettled?.(
        data,
        null,
        this.state.variables,
        this.state.context,
        this as Mutation<unknown, unknown, unknown, unknown>,
        mutationFnContext,
      )

      await this.options.onSettled?.(
        data,
        null,
        variables,
        this.state.context,
        mutationFnContext,
      )

      this.#dispatch({ type: 'success', data })
      return data
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/mutation.ts#L381-L400)

전체 성공 순서는 Cache onMutate, 옵션 onMutate, mutationFn, Cache onSuccess, 옵션 onSuccess, Cache onSettled, 옵션 onSettled, 성공 액션입니다. 각 단계의 프로미스를 기다립니다. 따라서 옵션 onSuccess가 목록 무효화의 프로미스를 반환하면 해당 재요청이 끝날 때까지 Mutation은 pending으로 남을 수 있습니다. 응답 이후의 정합성 작업을 완료 경계에 넣는 방법입니다.

여기서 콜백 안에서 `invalidateQueries`를 호출만 하고 반환하지 않으면 순서의 의미가 달라집니다. 함수가 즉시 undefined를 반환하면 Mutation은 그 다음 콜백으로 진행합니다. await할 수 있는 반환값을 연결해야 목록 갱신이 Mutation의 완료에 포함됩니다. 비동기 함수를 호출했다는 사실과 그 작업을 상위 흐름이 기다린다는 사실은 다릅니다.

원본 `mutationCache.test.tsx`의 성공 콜백 테스트는 각 콜백에서 숫자를 기록하고 최종 배열을 비교합니다. 그 배열은 Cache 성공, 옵션 성공, Cache settled, 옵션 settled 순서를 보여 줍니다. 주석이나 함수 이름만으로 순서를 요약하기보다 실제 await가 놓인 순서를 따라가야 합니다. 이 장의 실습에서는 여기에 per-call 콜백과 리스너 통지까지 더해 확인합니다.

성공 액션을 보낸 뒤 반환하는 데이터는 mutationFn이 성공시킨 값입니다. onSuccess가 다른 값을 반환해도 Mutation의 data를 그것으로 바꾸지는 않습니다. 콜백의 반환값은 주로 완료를 기다리기 위한 것이고 결과를 변환하는 select가 아닙니다. 결과를 바꾸려면 명령 함수나 명시적인 캐시 갱신의 책임으로 다루어야 합니다.

## per-call 콜백은 화면의 구독 수명에 가깝습니다

`mutate(variables, { onSuccess })`로 넘기는 콜백은 앞에서 읽은 옵션 onSuccess와 저장 위치가 다릅니다. MutationObserver의 `#mutateOptions`에 저장되고, Mutation이 성공 액션을 보낼 때 Observer의 notify 안에서 실행됩니다.

```ts
// =======================
// 예제 9.5: 현재 호출의 콜백을 스냅샷으로 잡습니다 (packages/query-core/src/mutationObserver.ts 250~266행)
// =======================
  #notify(action?: Action<TData, TError, TVariables, TOnMutateResult>): void {
    notifyManager.batch(() => {
      // First trigger the mutate callbacks
      // Snapshot mutateOptions before dispatching — a callback (e.g. onSuccess)
      // may call mutate() again, which overwrites this.#mutateOptions in place.
      // Without the snapshot, onSettled would fire with the *next* mutation's
      // options but the *current* mutation's data/variables.
      const mutateOptions = this.#mutateOptions
      if (mutateOptions && this.hasListeners()) {
        const variables = this.#currentResult.variables!
        const onMutateResult = this.#currentResult.context

        const context = {
          client: this.#client,
          meta: this.options.meta,
          mutationKey: this.options.mutationKey,
        } satisfies MutationFunctionContext
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/mutationObserver.ts#L250-L266)

`this.hasListeners()` 조건이 눈에 띕니다. per-call 콜백은 Observer에 듣는 사람이 있을 때 실행됩니다. 컴포넌트가 떠나 구독이 사라진 뒤에는 실행되지 않을 수 있습니다. 반면 Mutation 자체의 옵션 콜백은 명령 실행 흐름에 속하므로 화면 구독과 같은 조건으로 묶이지 않습니다. 반드시 수행해야 하는 캐시 조정을 어디에 둘지 결정할 때 이 차이가 중요합니다.

또 mutateOptions를 지역 변수에 먼저 잡습니다. onSuccess 안에서 다시 mutate를 호출하면 인스턴스 필드가 다음 명령의 옵션으로 바뀔 수 있기 때문입니다. 현재 명령의 onSettled가 다음 명령의 콜백으로 바뀌어 현재 데이터와 다음 옵션이 섞이면 안 됩니다. 원본 주석은 바로 그 중첩 호출을 설명하며, 원본 MutationObserver 테스트에도 같은 경우가 있습니다.

성공일 때 per-call onSuccess 다음 onSettled를 호출하고, 그 뒤 일반 리스너에게 현재 결과를 알립니다. 이 두 per-call 콜백에는 await가 없습니다. 따라서 비동기 작업을 반환해도 Mutation의 완료를 늘리는 옵션 콜백과 같은 계약이 아닙니다. 콜백의 이름만 보고 모두 같은 수명이라고 판단해서는 안 됩니다.

연속 mutate에서도 이 차이가 드러납니다. Observer가 두 번째 Mutation으로 옮겨 갔으면 첫 Mutation의 완료를 더 이상 그 Observer가 받지 않을 수 있습니다. 첫 Mutation 자체의 콜백은 계속 실행되지만 첫 호출의 per-call 콜백은 화면의 현재 관심에서 벗어난 셈입니다. 여러 명령 모두에 필요한 작업을 최신 Observer 결과에만 의존해 처리하면 누락될 수 있습니다.

## 실패 콜백의 오류가 원래 실패를 덮어쓰지 않게 합니다

mutationFn이나 앞선 성공 경로가 오류를 던지면 catch로 들어갑니다. 실패 순서도 Cache onError, 옵션 onError, Cache onSettled, 옵션 onSettled입니다. 다만 각 콜백을 개별 try/catch로 감쌉니다.

```ts
// =======================
// 예제 9.6: 오류 콜백을 각각 실행하는 경계 (packages/query-core/src/mutation.ts 401~424행)
// =======================
    } catch (error) {
      try {
        // Notify cache callback
        await this.#mutationCache.config.onError?.(
          error as any,
          variables,
          this.state.context,
          this as Mutation<unknown, unknown, unknown, unknown>,
          mutationFnContext,
        )
      } catch (e) {
        void Promise.reject(e)
      }

      try {
        await this.options.onError?.(
          error as TError,
          variables,
          this.state.context,
          mutationFnContext,
        )
      } catch (e) {
        void Promise.reject(e)
      }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/mutation.ts#L401-L424)

```ts
// =======================
// 예제 9.7: settled 처리 뒤 원래 오류를 다시 던집니다 (packages/query-core/src/mutation.ts 426~453행)
// =======================
      try {
        // Notify cache callback
        await this.#mutationCache.config.onSettled?.(
          undefined,
          error as any,
          this.state.variables,
          this.state.context,
          this as Mutation<unknown, unknown, unknown, unknown>,
          mutationFnContext,
        )
      } catch (e) {
        void Promise.reject(e)
      }

      try {
        await this.options.onSettled?.(
          undefined,
          error as TError,
          variables,
          this.state.context,
          mutationFnContext,
        )
      } catch (e) {
        void Promise.reject(e)
      }

      this.#dispatch({ type: 'error', error: error as TError })
      throw error
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/mutation.ts#L426-L453)

실패 처리 콜백 하나가 다시 오류를 던져도 나머지 콜백과 최종 오류 상태 확정을 진행하려는 구조입니다. 원래 오류는 마지막에 다시 던집니다. 하지만 콜백 오류를 조용히 무시하는 것은 아닙니다. `void Promise.reject(e)`로 별도의 거부를 만들어 보고되도록 합니다. 오류 격리와 오류 은폐는 다르다는 점을 이 코드에서 볼 수 있습니다.

성공 경로의 콜백은 같은 방식으로 개별 격리하지 않습니다. onSuccess나 성공 쪽 onSettled가 실패하면 전체 catch로 들어갈 수 있습니다. 따라서 서버 쓰기는 성공했는데 Mutation 결과는 오류가 될 수 있습니다. 이때 서버의 명령을 다시 실행할지 결정하려면 오류가 어느 단계에서 생겼는지 알아야 합니다. Mutation의 error를 곧바로 서버가 아무 일도 하지 않았다는 증거로 삼아서는 안 됩니다.

특히 성공 쪽 onSettled가 오류를 던지면 실패 쪽 onSettled도 실행될 수 있습니다. 이름에 settled가 있으니 모든 경우에 무조건 한 번이라는 보장은 이 구조에 없습니다. 원본 테스트는 성공 콜백과 settled 콜백 자체의 오류 경로를 따로 다룹니다. 애플리케이션 콜백은 가능하면 자신의 실패를 의도적으로 처리하고, 실행 횟수에 관한 가정도 실제 경로에 맞추어야 합니다.

## invalidate는 삭제가 아니라 다시 확인하라는 표시입니다

서버를 바꾼 뒤 어떤 Query를 갱신할지 Mutation은 자동으로 알지 못합니다. 상품 추가 응답이 어느 목록과 어떤 필터에 영향을 주는지는 앱의 도메인 지식입니다. QueryClient는 그 지식을 키 필터로 표현할 수 있는 `invalidateQueries`를 제공합니다.

```ts
// =======================
// 예제 9.8: 무효화 표시와 재요청의 분리 (packages/query-core/src/queryClient.ts 494~514행)
// =======================
  invalidateQueries<TTaggedQueryKey extends QueryKey = QueryKey>(
    filters?: InvalidateQueryFilters<TTaggedQueryKey>,
    options: InvalidateOptions = {},
  ): Promise<void> {
    return notifyManager.batch(() => {
      this.#queryCache.findAll(filters).forEach((query) => {
        query.invalidate()
      })

      if (filters?.refetchType === 'none') {
        return Promise.resolve()
      }
      return this.refetchQueries(
        {
          ...filters,
          type: filters?.refetchType ?? filters?.type ?? 'active',
        },
        options,
      )
    })
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryClient.ts#L494-L514)

먼저 일치하는 모든 Query에 invalidate를 호출합니다. 그 다음 refetchType이 none이면 끝내고, 그렇지 않으면 별도의 refetchQueries를 호출합니다. 기본 재요청 대상은 active입니다. 따라서 비활성 캐시도 무효화 표시를 받을 수 있지만 그 자리에서 모두 네트워크 요청을 시작하는 것은 아닙니다. 나중에 다시 관찰될 때 갱신할 대상으로 남습니다.

이 API는 데이터를 지우지 않습니다. 오래된 결과를 보여 주면서 다시 확인할 수 있도록 값은 남깁니다. 사용자가 저장 버튼을 누른 뒤 목록을 잠깐 비우고 싶지 않다면 이 성질이 중요합니다. 다만 값이 남았다는 이유로 변경된 서버 결과가 이미 반영되었다고 보장하지는 않습니다. 무효화는 확인할 필요를 표시하고 필요한 실행을 연결하는 일입니다.

refetchQueries는 disabled 또는 static인 Query를 제외합니다. 이 버전의 Query.isStatic은 관찰자 중 static을 사용하는 것이 있는지 보므로, 모든 Observer가 static이어야만 제외되는 것으로 단순화해서는 안 됩니다. 여러 화면이 같은 Query를 보는 경우 공통 재요청 API의 판단과 각 Observer의 개별 refetch 판단이 다를 수 있습니다. 코드의 호출 경로를 구분해야 하는 또 하나의 이유입니다.

재요청이 paused이면 refetchQueries가 돌려주는 전체 프로미스는 그 작업의 실제 네트워크 완료까지 기다리지 않을 수 있습니다. 또 기본적으로 개별 요청 오류는 소비하고, throwOnError를 주면 실패를 전달합니다. 따라서 invalidateQueries가 완료되었다는 사실만으로 모든 서버가 최신 응답을 성공적으로 돌려주었다고 선언해서는 안 됩니다. 반환 프로미스의 계약은 활성·실행 가능 여부와 오류 옵션까지 포함해 읽어야 합니다.

## setQueryData는 지금 아는 값을 직접 기록합니다

서버의 변경 응답에 새 상세 데이터가 이미 들어 있다면 같은 값을 다시 요청하지 않고 캐시에 쓸 수도 있습니다. QueryClient의 `setQueryData`는 이전 데이터를 읽고 updater를 적용합니다.

```ts
// =======================
// 예제 9.9: undefined이면 기록하지 않는 갱신 (packages/query-core/src/queryClient.ts 305~313행)
// =======================
    const query = this.#queryCache.get<
      InferDataFromTag<NoInfer<TQueryFnData>, TTaggedQueryKey>
    >(defaultedOptions.queryHash)
    const prevData = query?.state.data
    const data = functionalUpdate(updater, prevData)

    if (data === undefined) {
      return undefined
    }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryClient.ts#L305-L313)

```ts
// =======================
// 예제 9.10: 수동 성공으로 데이터를 기록합니다 (packages/query-core/src/queryClient.ts 315~318행)
// =======================
    return this.#queryCache
      .build(this, defaultedOptions)
      .setData(data, { ...options, manual: true })
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/queryClient.ts#L315-L318)

updater 결과가 undefined이면 새 Query를 만들거나 값을 쓰지 않습니다. 기존 값을 지우라는 뜻이 아니라 갱신하지 않겠다는 뜻입니다. 존재하지 않는 항목을 조건부로 수정할 때 유용한 경계입니다. undefined가 Query data의 정상 성공 값으로 사용되지 않는다는 1장의 규칙과도 연결됩니다.

실제 기록은 `setData(..., { manual: true })`입니다. 구조적 공유를 적용하고 성공 데이터로 기록하지만 진행 중인 fetch를 끝냈다고 표시하지 않습니다. 네트워크 요청이 계속되는 동안 수동 값을 넣었다면 나중 응답이 그 값을 덮을 수 있습니다. 그래서 낙관적 갱신에서는 먼저 관련 조회를 취소하는 순서가 자주 필요합니다.

여러 목록을 수정할 때 단일 상세 캐시를 바꿨다고 모든 목록의 중첩 항목이 자동으로 정규화되어 바뀌지는 않습니다. Query는 키별로 보관되는 결과입니다. 어떤 목록에 새 항목을 넣고 어떤 정렬을 적용할지 알 수 없다면 무효화를 통해 서버에 다시 확인하는 것이 더 명확할 수 있습니다. 직접 쓰기와 다시 가져오기는 아는 정보의 범위가 다른 선택입니다.

## 낙관적 갱신의 핵심은 이전 값을 어디에 두는가입니다

**낙관적 갱신(optimistic update)**은 서버 응답 전에 예상 결과를 캐시에 반영하는 방법입니다. 단순히 먼저 setQueryData를 호출하는 것으로 끝나지 않습니다. 진행 중인 조회가 예상 값을 덮지 않게 하고, 실패했을 때 무엇을 복원할지 보관하고, 마지막에는 서버의 사실과 다시 맞추는 순서가 필요합니다.

한 명령만 다루는 실습에서는 onMutate에서 관련 Query를 취소한 뒤 이전 데이터를 읽고 예상 값을 씁니다. 그 이전 값을 반환하면 Mutation이 실행별 context로 보관합니다. 실패 콜백은 그 context를 받아 이전 값을 다시 씁니다. 마지막 settled에서는 필요한 무효화를 반환하여 서버 확인까지 기다릴 수 있습니다. 전역 변수 하나에 이전 값을 저장하면 동시에 실행된 명령들이 서로의 복원 자료를 덮어쓸 수 있습니다.

그렇다고 실행별 스냅샷만 있으면 모든 동시 낙관적 갱신이 안전해지는 것은 아닙니다. A와 B가 같은 캐시를 바꾸고 A가 실패해서 오래된 전체 스냅샷을 복원하면 B의 성공한 변경까지 지울 수 있습니다. 이 장의 실습은 한 명령의 경계를 확인합니다. 여러 명령이 겹치는 앱에서는 서버 버전이나 변경 단위의 되돌리기, 순서 제어처럼 도메인에 맞는 추가 정책이 필요합니다.

QueryClient가 범용 rollback 함수를 자동으로 제공하지 않는 이유도 이 상황에서 이해할 수 있습니다. 배열에서 항목 하나를 추가한 것을 되돌리는 일과 집계 값을 다시 계산하는 일은 의미가 다릅니다. 라이브러리는 취소, 현재 값 읽기, 수동 쓰기, 무효화라는 도구를 제공하고 정확한 복원 의미는 앱이 결정합니다. 도구의 순서를 알면 추상적인 낙관적이라는 말보다 실패 경로를 구체적으로 설계할 수 있습니다.

## scope는 병합이 아니라 직렬 실행입니다

같은 scope id를 지정한 Mutation들은 순서대로 실행될 수 있습니다. Cache의 canRun은 해당 scope에서 첫 pending Mutation이 누구인지 찾습니다.

```ts
// =======================
// 예제 9.11: 같은 scope의 실행 차례 (packages/query-core/src/mutationCache.ts 216~231행)
// =======================
  canRun(mutation: Mutation<any, any, any, any>): boolean {
    const scope = scopeFor(mutation)
    if (typeof scope === 'string') {
      const mutationsWithSameScope = this.#scopes.get(scope)
      const firstPendingMutation = mutationsWithSameScope?.find(
        (m) => m.state.status === 'pending',
      )
      // we can run if there is no current pending mutation (start use-case)
      // or if WE are the first pending mutation (continue use-case)
      return !firstPendingMutation || firstPendingMutation === mutation
    } else {
      // For unscoped mutations there are never any pending mutations in front of the
      // current mutation
      return true
    }
  }
```

[원본 보기](https://github.com/TanStack/query/blob/12199722dc3f7443b7bbb575611dce59cfd08534/packages/query-core/src/mutationCache.ts#L216-L231)

자신이 첫 pending이거나 앞선 pending이 없으면 실행할 수 있습니다. scope가 없으면 이 제약 없이 실행합니다. 이것은 같은 mutationKey를 합쳐 결과 하나를 공유하는 기능이 아닙니다. 각 명령은 별개의 Mutation으로 남고 자기 variables와 결과, 콜백을 갖습니다. 다만 mutationFn을 시작할 순서를 조절합니다.

앞 명령이 끝나면 finally에서 `runNext`를 호출해 같은 scope의 다음 paused Mutation을 이어 갑니다. 실패한 명령도 finally를 지나므로 뒤의 명령이 영원히 대기하지 않게 합니다. Retryer가 시작 조건과 재개 조건을 구분했던 이유도 여기 연결됩니다. scope 차례를 기다리던 작업의 첫 시작을 화면 포커스와 불필요하게 묶지 않으려는 것입니다.

다만 onMutate는 Retryer의 실제 start 전에 수행되므로 scope가 같다고 모든 낙관적 준비 작업까지 하나씩만 실행된다고 가정해서는 안 됩니다. 실행 함수의 직렬화와 캐시 준비 로직의 직렬화는 다를 수 있습니다. scope를 사용하면 모든 동시성 문제가 사라진다는 설명보다 어떤 구간이 canRun을 기다리는지 확인하는 편이 정확합니다.

## 실습은 순서를 배열 하나로 드러냅니다

`labs/03-tanstack-query/09-mutation-invalidation/mutation.test.ts`의 순서 테스트는 실제 MutationCache와 MutationObserver를 구성합니다. 각 전역·옵션·per-call 콜백이 이름을 배열에 추가하고, 성공 리스너도 자신의 순서를 기록합니다. 최종 배열을 비교하면 Cache와 옵션 콜백이 종류별로 교차하고 per-call 콜백이 마지막 결과 알림보다 먼저 오는지 확인할 수 있습니다.

또 옵션 onSuccess가 제어 가능한 프로미스를 반환하게 하여 그 프로미스가 끝나기 전에는 상태가 pending인지 검사합니다. 이 검사는 단지 콜백 호출 순서만 맞추는 구현으로는 통과할 수 없습니다. 상위 Mutation이 실제로 비동기 완료를 기다리는지 확인합니다. 반대로 per-call 콜백을 같은 완료 장벽으로 취급하지 않는다는 차이는 소스의 await 유무와 맞추어 읽습니다.

실패 경로에서는 원래 오류가 반환되고 Cache onError, 옵션 onError, 두 settled, per-call 오류 콜백 순으로 기록되는지 확인합니다. 콜백 자체가 던진 오류를 별도의 거부로 보고하는 경로는 원본 테스트가 다루며, 실습에서는 의도하지 않은 처리되지 않은 거부를 만들어 검사 결과를 오염시키지 않습니다. 우리가 실행해서 확인한 범위와 소스에서 읽은 예외 경로를 구분합니다.

낙관적 갱신 테스트는 서버 응답을 직접 거부하여 저장된 이전 값이 복원되는지 확인합니다. 무효화 테스트는 활성 Query와 비활성 Query를 함께 만들어 표시 대상과 실제 재요청 대상을 나눕니다. 실제 시간을 기다릴 필요 없이 정확한 프로미스와 구독 이벤트를 사용하므로, 같은 테스트를 다시 실행해도 순서가 우연히 달라지지 않습니다.

## 정리하면

- Mutation은 호출마다 새 명령이며 같은 mutationKey로 실행을 합치지 않습니다.
- 성공 경로는 Cache onSuccess, 옵션 onSuccess, Cache onSettled, 옵션 onSettled를 기다린 뒤 성공을 확정합니다.
- per-call 콜백은 Observer 구독에 연결되고 옵션 콜백과 완료 수명이 다릅니다.
- 무효화 표시와 실제 재요청은 분리되며 직접 데이터 쓰기는 수동 성공으로 기록됩니다.
- 낙관적 복원과 scope 직렬화는 서로 다른 동시성 문제를 다룹니다.

제가 이 코드에서 배운 점은 완료라는 말을 함수의 반환 한 번으로 줄이지 않는 방법입니다. 서버 응답, 캐시 정합성 작업, 화면별 후속 동작은 서로 다른 경계에 있습니다. 각 콜백이 어느 경계에 속하는지 알면 왜 어떤 프로미스를 반환해야 하고 어떤 코드를 화면 수명에 두면 안 되는지 설명할 수 있습니다.

다음 장에서는 다시 조회로 돌아가 여러 페이지를 하나의 Query 안에 담습니다. 새 캐시 엔진을 만들지 않고 실행 함수의 행동을 바꾸는 방식으로, 지금까지 읽은 중복 제거와 재시도·수명을 그대로 재사용하는 구조를 살펴보겠습니다.
