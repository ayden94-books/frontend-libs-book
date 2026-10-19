# 1장. 전역 상태란 무엇인가

## 이 장의 질문

서로 멀리 떨어진 두 컴포넌트가 같은 값을 사용하려면 그 값을 반드시 전역으로 만들어야 할까. 이 장의 목표는 전역 상태(global state)를 특정 라이브러리의 API가 아니라 공유 범위, 갱신 경로, 수명이라는 세 가지 기준으로 설명하는 것이다. 그 기준이 있으면 props 전달이 길어졌다는 이유만으로 스토어를 추가하거나, Context를 사용했다는 이유만으로 모든 상태 관리 문제가 해결되었다고 판단하지 않을 수 있다.

쇼핑 화면을 생각해 보자. 상품 목록의 버튼에서 수량을 바꾸면 머리글의 장바구니 개수도 바뀌어야 한다. 버튼이 자신의 `useState`만 수정하면 머리글은 그 변화를 알 수 없다. 양쪽이 같은 상태를 읽어야 한다. 여기까지는 명확하지만 그 상태를 어디에 둘지는 아직 정해지지 않았다. 두 컴포넌트의 공통 부모에 둘 수도 있고, 화면 전체의 Provider 안에 둘 수도 있고, React 트리 밖의 객체에 둘 수도 있다. 이 세 가지는 모두 공유를 제공하지만 공유의 비용과 종료 시점이 다르다.

상태는 시간에 따라 바뀌며 이후의 동작에 영향을 주는 값이다. 컴포넌트가 지금 표시하는 수량, 선택한 탭, 작성 중인 문서가 그 예다. 모든 곳에서 사용하는 상수는 전역에 있어도 상태 관리의 대상은 아닐 수 있다. 변하지 않는 설정 파일을 import하는 문제와 사용자가 바꾼 설정에 맞춰 화면을 갱신하는 문제를 구분해야 한다. 같은 JavaScript 모듈 문법을 사용해도 두 문제의 요구 사항은 다르다.

이 장은 세 개의 작은 실험을 순서대로 수행한다. 첫 번째는 props로 값을 아래에 전달하는 성공 사례다. 두 번째는 Context의 값 중 일부만 바뀌어도 같은 Context의 소비자들이 다시 렌더되는 사례다. 세 번째는 모듈 변수의 값은 바뀌었는데 DOM은 그대로인 사례다. 실패를 보기 위해 복잡한 애플리케이션을 만들지 않는다. 서로 다른 원인을 한 화면에 섞으면 결과를 잘못 해석하기 쉽기 때문이다.

## 값의 소유자와 전달 경로

가장 먼저 할 일은 상태를 사용하는 모든 컴포넌트를 나열하는 것이다. 그다음 이들을 포함하는 가장 좁은 공통 범위를 찾는다. 한 입력창의 포커스 여부를 페이지 전체가 소유할 이유는 거의 없다. 반대로 화면 안의 여러 패널이 같은 문서를 수정한다면 각 패널에 문서 복사본을 둘 경우 동기화 작업이 생긴다. 상태를 어디에 두는가는 편리하게 import할 수 있는가보다 누가 그 값의 정합성을 책임지는가에 가까운 문제다.

React의 기본 방식에서는 부모가 상태를 갖고 자식에게 값과 변경 함수를 전달한다. 값은 현재의 읽기 결과이며 변경 함수는 소유자에게 보낼 요청이다. 자식이 부모의 상태 변수를 직접 바꾸는 것은 아니다. 이 구분 덕분에 전달 경로를 따라가면 상태의 주인을 찾을 수 있다. 코드가 길어질 수 있지만 의존 관계가 드러난다는 장점이 있다.

다음은 장바구니를 숫자 하나로 축소한 실습이다. 중간 `CounterPanel`은 값을 직접 사용하지 않고 아래로 전달한다. 여기서는 단계가 하나뿐이지만 같은 전달이 여러 계층에서 반복되면 props 드릴링(props drilling)이라고 부르는 상황이 된다.

`labs/01-zustand/01-global-state/GlobalStateExamples.tsx`

```tsx
type CounterProps = { count: number; increment: () => void }

function CounterLeaf({ count, increment }: CounterProps) {
  return <button onClick={increment}>count:{count}</button>
}

function CounterPanel(props: CounterProps) {
  return <section><CounterLeaf {...props} /></section>
}

export function PropsCounter() {
  const [count, setCount] = useState(0)
  return <CounterPanel count={count} increment={() => setCount((n) => n + 1)} />
}
```

버튼을 누르면 `increment`가 실행된다. 이 함수는 `PropsCounter`의 상태를 갱신한다. 다음 렌더에서 새 `count`가 `CounterPanel`을 지나 `CounterLeaf`에 도착한다. `CounterPanel`을 통과한다는 사실은 실행 오류가 아니다. 데이터가 지나갈 경로를 코드가 명시적으로 표현한 것이다. 실습의 첫 번째 테스트는 버튼 클릭 뒤 텍스트가 `count:1`이 되는지 확인한다.

props 드릴링의 비용은 중간 컴포넌트가 자신에게 의미 없는 인터페이스를 유지해야 한다는 데 있다. 장바구니 상태에 새 기능을 추가하면 실제로 사용하는 두 끝점 사이의 타입도 고쳐야 할 수 있다. 중간 레이아웃을 다른 화면에서 재사용하려고 할 때 업무용 props가 따라다닐 수도 있다. 다만 컴포넌트 합성으로 자식을 전달하거나 공통 부모를 더 가깝게 옮기는 편이 나을 때도 있다. 전달 단계의 수만으로 전역 상태의 필요성을 판정하면 수명이 다른 값을 하나의 저장소에 모으기 쉽다.

읽기와 변경을 함께 전달한다는 점도 살펴보자. `CounterLeaf`가 숫자만 표시한다면 변경 함수는 필요 없다. 값을 읽는 컴포넌트와 수정할 수 있는 컴포넌트를 구분하는 일은 규모가 커져도 유효하다. 모든 파일에서 스토어를 import할 수 있게 만들면 이런 구분이 자연스럽게 강제되지는 않는다. 편리한 접근은 책임의 구분을 대신해 주지 않는다.

## Context가 생략하는 것

Context는 중간 컴포넌트를 통과하는 props를 생략하고 상위 Provider의 값을 하위 소비자에게 연결한다. 따라서 값의 위치를 감추는 기능보다는 트리 안에서 의존성을 전달하는 기능으로 보면 이해하기 쉽다. 소비자는 자신보다 위에 있는 해당 Context의 Provider를 찾는다. 서로 다른 두 Provider 아래의 소비자는 서로 다른 값을 받을 수 있다. 이 구조는 뒤의 5장에서 스토어 인스턴스를 전달할 때 다시 사용한다.

여기서는 상태 객체 자체를 Context에 넣는다. `count`는 바뀌지만 `theme`은 항상 `light`다. 두 소비자는 각각 한 필드만 화면에 표시한다. 자연스럽게 테마 소비자는 다시 실행될 필요가 없다고 기대할 수 있다. 그러나 소비자가 등록한 의존성은 `theme`이라는 필드가 아니라 `SharedContext` 값 전체다.

`labs/01-zustand/01-global-state/GlobalStateExamples.tsx`

```tsx
type SharedState = { count: number; theme: string }
const SharedContext = createContext<SharedState>({ count: 0, theme: 'light' })

export function ContextExample({ record }: { record: (part: string) => void }) {
  const [count, setCount] = useState(0)
  return (
    <SharedContext.Provider value={{ count, theme: 'light' }}>
      <button onClick={() => setCount((n) => n + 1)}>increment</button>
      <ContextCount record={record} />
      <ContextTheme record={record} />
    </SharedContext.Provider>
  )
}
```

여기서 Provider가 받는 객체는 렌더마다 새로 만들어진다. 버튼을 누른 뒤에는 `count` 값도 달라지므로, 단순히 객체 생성을 `useMemo`로 감싼다고 이 업데이트가 사라지지 않는다. `count`가 의존성에 포함된다면 메모이제이션된 객체도 바뀌어야 한다. `useMemo`는 불필요한 동일 내용의 재생성을 줄이는 데 쓸 수 있지만 필드별 구독을 자동으로 만들어 주지 않는다.

소비자는 다음과 같이 `memo`로 감싼다. 실험에서 일반적인 부모 렌더에 따른 재실행과 Context에 따른 재실행을 구분하려는 장치다. 기록 함수 `record`는 테스트에서 한 번 만들어 안정된 props로 넘긴다. 같은 props를 받은 메모이제이션 컴포넌트도 자신이 읽는 Context 값의 변경은 받는지 확인한다.

`labs/01-zustand/01-global-state/GlobalStateExamples.tsx`

```tsx
const ContextCount = memo(function ContextCount({ record }: { record: (part: string) => void }) {
  const { count } = useContext(SharedContext)
  record('count')
  return <output>count:{count}</output>
})

const ContextTheme = memo(function ContextTheme({ record }: { record: (part: string) => void }) {
  const { theme } = useContext(SharedContext)
  record('theme')
  return <output>theme:{theme}</output>
})
```

두 함수가 구조 분해로 원하는 필드만 꺼낸다는 것은 렌더 함수 내부의 계산이다. 구독 단위를 좁히는 선언이 아니다. 이 차이를 놓치면 `const { theme } = useContext(...)`가 `theme`만 구독할 것이라고 생각하게 된다. 어떤 값을 읽었다는 사실과 어떤 변경에 다시 실행될지가 같은 것은 아니다. 스토어 선택자는 바로 이 사이에 별도의 비교 경로를 만든다.

다음 테스트는 최초 렌더에서 두 소비자가 각각 한 번 호출되었다는 사실을 확인한다. 이후 기록만 비우고 버튼을 누른다. 업데이트 후 기록에는 다시 `count`와 `theme`이 들어 있다. 테마의 출력 문자열이 바뀌지 않았다는 확인도 함께 둔다. 같은 DOM 텍스트를 만들더라도 컴포넌트 함수가 실행되었을 수 있다는 점을 보여 준다.

`labs/01-zustand/01-global-state/GlobalStateExamples.test.tsx`

```tsx
it('Context: count changes -> both memoized consumers render again', () => {
  const record = vi.fn()
  render(<ContextExample record={record} />)
  expect(record.mock.calls).toEqual([['count'], ['theme']])
  record.mockClear()

  fireEvent.click(screen.getByRole('button'))

  expect(record.mock.calls).toEqual([['count'], ['theme']])
  expect(screen.getByText('theme:light')).toBeDefined()
})
```

이 결과를 “Context를 쓰면 모든 컴포넌트가 렌더된다”로 바꾸어 말하면 부정확하다. 여기서 확인한 대상은 변경된 같은 Context를 읽는 소비자다. 읽지 않는 자손의 재렌더 여부에는 부모의 렌더와 props, 메모이제이션 등 다른 요인이 작용한다. Context의 값 변경을 통한 전파와 트리의 일반적인 렌더 전파를 구별해야 한다. 실험에서 `memo`를 둔 이유도 그 구별에 있다.

또한 렌더 함수의 호출 수와 브라우저의 화면 그리기 횟수는 같지 않다. React가 이전 결과와 새 결과를 비교한 뒤 실제 DOM 변경이 없을 수도 있다. 그러므로 이 테스트가 곧 테마 표시의 성능 문제를 증명하는 것은 아니다. 아직 측정한 것은 좁은 조건에서 발생한 컴포넌트 실행이다. 성능 최적화의 필요성은 소비자의 작업량과 업데이트 빈도까지 고려해서 판단해야 한다.

Context를 분리하는 대안도 있다. 수량 Context와 테마 Context를 따로 두면 수량 값의 변경이 테마 Context 변경으로 전달되지 않는다. 읽기용 Context와 액션용 Context를 나누는 방법도 가능하다. 하지만 상태의 필드마다 Provider를 만드는 방식이 언제나 더 단순한 것은 아니다. 많은 관련 값이 함께 변하고 선택 조합도 다양하다면 외부 스토어와 선택자가 더 일관된 표현을 제공할 수 있다. 중요한 것은 Context의 결함을 증명하려는 것이 아니라 각각의 구독 단위를 알아두는 일이다.

## 모듈 변수는 왜 화면을 바꾸지 않는가

이제 트리 밖으로 나가 보자. JavaScript 모듈의 최상위 변수는 그 모듈 인스턴스를 공유하는 코드가 함께 접근할 수 있다. props를 전달할 필요도 Provider를 배치할 필요도 없어 보인다. 그러나 React는 일반 변수에 일어나는 대입을 자동으로 추적하지 않는다. 화면을 만들 때 값을 읽는 경로는 있어도 변경을 알리는 경로가 없기 때문이다.

`labs/01-zustand/01-global-state/GlobalStateExamples.tsx`

```tsx
let moduleCount = 0

export function resetModuleCount() {
  moduleCount = 0
}

export function getModuleCount() {
  return moduleCount
}

export function ModuleCounter({ record }: { record: () => void }) {
  record()
  return (
    <button onClick={() => { moduleCount += 1 }}>
      module:{moduleCount}
    </button>
  )
}
```

버튼의 이벤트 핸들러는 실제로 숫자를 증가시킨다. 실패하는 부분은 대입이 아니다. React 상태 업데이트나 외부 구독의 알림이 일어나지 않으므로 React가 다시 렌더할 이유를 전달받지 못한다. 이때 개발자가 값이 바뀌지 않았다고 판단하면 잘못된 계층을 수정하게 된다. 저장된 값과 렌더된 값이 서로 다르다는 사실을 먼저 확인해야 한다.

`labs/01-zustand/01-global-state/GlobalStateExamples.test.tsx`

```tsx
it('module counter: mutation without notification -> DOM and render count stay unchanged', () => {
  const record = vi.fn()
  render(<ModuleCounter record={record} />)

  fireEvent.click(screen.getByRole('button'))

  expect(getModuleCount()).toBe(1)
  expect(screen.getByRole('button').textContent).toBe('module:0')
  expect(record).toHaveBeenCalledTimes(1)
})
```

이 테스트에서는 내부 값이 1인데 DOM에는 0이 남는다. 컴포넌트 함수도 처음에만 실행되었다. 다른 상태 변경 때문에 부모가 나중에 다시 렌더하면 그제야 새 모듈 값을 읽어 1을 표시할 수 있다. 그런 우연한 재렌더에 기대면 개발 중에는 맞는 것처럼 보이다가 화면 구조를 바꾼 뒤 버그가 드러난다. 이벤트가 발생했을 때 필요한 소비자에게 확실히 알려야 한다.

모듈 변수 옆에 콜백 배열을 두고 변경할 때마다 호출하면 이 부족한 경로를 만들 수 있다. 이것이 0부 4장에서 다룬 구독(subscribe)의 핵심이다. 읽는 쪽이 알림을 받겠다고 등록하고, 쓰는 쪽이 변경 후 알리며, 더 이상 읽지 않는 쪽은 구독을 해제한다. 하지만 React 컴포넌트마다 이를 제각각 구현하면 해제 누락, 오래된 값 읽기, 렌더와 구독 사이의 변경 등 새로운 문제가 생긴다. 2장에서 먼저 프레임워크 없는 스토어를 만들고, 3장에서 React의 외부 스토어 연결 지점을 사용해 그 경계를 맡긴다.

## 세 실험을 하나의 표로 읽기

| 방법 | 값을 보관하는 곳 | 변경을 알리는 경로 | 이 실습에서 확인한 비용 |
| --- | --- | --- | --- |
| props 전달 | 공통 부모의 React 상태 | 부모의 상태 업데이트와 새 props | 중간 컴포넌트가 전달 인터페이스를 유지한다 |
| Context에 상태 객체 전달 | Provider를 렌더하는 컴포넌트 | Context 값의 변경 | 같은 Context의 소비자에게 필드 구분 없이 전달된다 |
| 모듈 변수 | 모듈 인스턴스 | 별도로 구현하지 않음 | 값과 화면이 서로 달라질 수 있다 |
| 외부 스토어 | 생성 함수가 만든 객체와 클로저 | 구독과 스냅샷 읽기 | 수명, 비교 기준, 구독 해제를 설계해야 한다 |

표의 마지막 행은 앞으로 만들 구현이다. 외부 스토어가 다른 방법의 모든 비용을 없애는 것은 아니다. props의 눈에 보이던 전달 경로를 구독 관계로 옮기며, React 상태가 관리하던 수명 일부를 애플리케이션이 결정하도록 바꾼다. 그 대신 같은 스토어를 React 밖의 이벤트나 서비스 코드에서도 사용할 수 있고, 소비자가 필요한 값을 선택하는 공통 통로를 얻는다.

여기서 전역이라는 말을 엄밀하게 사용할 필요가 있다. 어떤 값이 파일 하나의 최상위에 있다고 해서 모든 실행 환경에서 같은 하나의 값이 되는 것은 아니다. 모듈 인스턴스, JavaScript 실행 영역, 서버 프로세스, 브라우저 탭은 각각의 경계를 가진다. 이 부에서 모듈 싱글턴이라고 할 때는 같은 모듈 인스턴스를 import하는 코드가 스토어 하나를 공유하는 상황을 뜻한다. 여러 서버 프로세스 사이의 상태 동기화나 여러 탭 사이의 통신까지 제공한다는 뜻이 아니다.

반대로 Context 안에서 생성한 스토어도 그 Provider 아래에서는 공유 상태다. “전역 상태 관리 라이브러리를 썼으므로 전역 싱글턴이어야 한다”는 결론은 성립하지 않는다. 스토어 생성 함수가 호출된 횟수와 그 반환값을 전달한 범위가 실제 공유 범위를 결정한다. Zustand가 그 생성 함수를 제공한다는 사실과 애플리케이션이 모듈 최상위에서 한 번 호출한다는 선택을 나누어 생각해야 한다.

## 원본 읽기: 전역이라는 키워드는 없다

Zustand의 공개 스토어 API에는 `global`이라는 메서드가 없다. 읽기, 쓰기, 초기값 읽기, 구독이라는 네 가지 동작이 있을 뿐이다. 이 작은 인터페이스는 저장소를 전역에 둘지, 화면마다 만들지, 테스트마다 만들지를 정하지 않는다.

`sources/zustand/src/vanilla.ts` [9~14행](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L9-L14)

```ts
export interface StoreApi<T> {
  setState: SetStateInternal<T>
  getState: () => T
  getInitialState: () => T
  subscribe: (listener: (state: T, prevState: T) => void) => () => void
}
```

실제 상태와 구독자 집합은 [`createStoreImpl`의 지역 변수](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/vanilla.ts#L60-L64)다. 함수 호출마다 새 클로저가 만들어진다. 모듈 최상위에 스토어를 생성해 export하는 것은 이 함수의 지역 상태를 하나만 만들어 공유하는 사용 방식이다. 원본이 프로세스 전체의 단일 저장소를 강제하는 것은 아니다.

React 연결 역시 Context를 내부 필수 조건으로 삼지 않는다. [`useStore`는 전달받은 API의 `subscribe`와 스냅샷 함수들을 사용한다](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/src/react.ts#L26-L36). 그렇다고 Context를 사용할 수 없다는 의미도 아니다. API 객체를 Context로 전달한 뒤 같은 훅에 넘길 수 있다. 따라서 Context와 Zustand를 같은 자리를 차지하려는 경쟁 도구로만 보면 5장에서 배울 조합을 놓친다.

원본의 [`선택된 상태가 달라질 때만 다시 렌더하는 테스트`](https://github.com/pmndrs/zustand/blob/2115efb9e270e73ad1d3472dfe0e0c7b8c6abcd4/tests/basic.test.tsx#L131-L163)는 숫자를 읽는 컴포넌트와 증가 함수를 읽는 컴포넌트를 나누어 호출 횟수를 확인한다. 숫자가 바뀌어도 액션 함수의 참조는 그대로이므로 두 소비자의 결과가 다르다. 이 장의 Context 실험과 비교할 다음 단계가 바로 그 테스트다. 여기서는 아직 선택자 구현을 건너뛰지 않는다. 먼저 다음 장에서 “변경되었다”는 판단 자체를 만든다.

## 전역으로 옮길 때 생기는 비용

첫 번째 비용은 수명이다. 지역 상태는 그 상태를 가진 컴포넌트의 수명과 자연스럽게 연결된다. 모듈에 둔 스토어는 화면이 사라져도 남을 수 있다. 편집 화면을 닫았다가 다시 열었을 때 이전 초안을 보여 줄지, 초기화할지, 사용자에게 물어볼지 결정해야 한다. 이 선택이 명시되지 않으면 “편리한 전역 상태”는 우연히 남은 값을 읽는 장치가 된다.

두 번째 비용은 의존 관계다. props에서는 컴포넌트의 인자에서 필요한 값을 볼 수 있다. 모듈 스토어를 직접 import하면 그 의존성은 함수 시그니처가 아니라 모듈 본문으로 이동한다. 파일을 따로 렌더하거나 테스트하려면 어떤 스토어를 초기화해야 하는지 알아야 한다. 이것이 항상 나쁘다는 뜻은 아니지만, 전달 코드가 줄었다고 의존성 자체가 사라졌다고 생각해서는 안 된다.

세 번째 비용은 변경 권한이다. 어디에서든 `setState`를 호출할 수 있으면 모든 변경 경로를 찾기 어려워질 수 있다. 화면의 버튼, 네트워크 응답, URL 동기화 코드가 같은 필드를 서로 다른 기준으로 덮어쓸 수도 있다. 도메인 동작을 액션 함수로 표현하는 이유는 단순히 `setState`를 한 번 더 감싸기 위해서가 아니다. 상태 변화에 이름과 규칙을 주기 위해서다. 다만 액션을 상태 안에 넣어도 공개 `setState`가 사라지는 것은 아니므로 팀의 사용 규칙과 모듈 경계가 함께 필요하다.

네 번째 비용은 테스트 격리다. 한 테스트가 모듈 스토어를 바꾸면 다음 테스트가 같은 인스턴스를 읽을 수 있다. 테스트가 개별 실행에서는 통과하고 함께 실행하면 실패하는 전형적인 원인이다. 값을 매번 초기화하거나 테스트마다 새 스토어를 만드는 선택이 필요하다. 이 부에서는 대부분 테스트 함수 안에서 스토어를 만들고, 모듈 공유 자체를 실험하는 파일에서만 의도적으로 싱글턴을 둔다.

다섯 번째 비용은 환경 차이다. 브라우저의 한 사용자에게 편리한 싱글턴이 서버에서는 여러 요청이 공유하는 객체가 될 수 있다. 요청별 사용자 이름을 모듈 스토어에 적으면 다른 요청의 읽기 결과에 영향을 줄 수 있다. 이것은 React의 재렌더 최적화로 해결할 문제가 아니다. 잘못 정한 소유 범위의 문제다. 5장에서 두 요청을 순서대로 교차 실행하는 결정적 테스트로 재현한다.

여섯 번째 비용은 값의 중복이다. 지역 입력 상태, URL 쿼리, 서버에서 가져온 데이터, 전역 스토어에 같은 의미의 값을 각각 저장하면 어느 쪽이 기준인지 결정해야 한다. 합계를 기존 목록에서 계산할 수 있는데 목록과 합계를 모두 상태로 두면 모든 변경 경로가 둘을 함께 갱신해야 한다. 파생할 수 있는 값과 독립적으로 보관해야 하는 값을 먼저 구분하면 스토어가 작아지고 비교할 대상도 줄어든다.

## 언제 공유 범위를 넓힐 것인가

상태를 옮기기 전에 세 문장을 완성해 보자. “이 값의 최종 소유자는 누구다.” “이 값은 어떤 사건까지 살아 있어야 한다.” “이 값을 바꿀 수 있는 경로는 무엇이다.” 이 문장에 답하지 못하면 스토어를 추가해도 설계가 선명해지지 않는다. 오히려 모든 곳에서 접근할 수 있으므로 아직 결정하지 않은 경계를 숨기기 쉽다.

공통 부모가 가까우며 전달 관계가 업무의 구조를 잘 보여 준다면 props를 유지해도 된다. 트리의 일정 범위에 설정이나 서비스 객체를 주입하려면 Context가 자연스럽다. 서로 멀리 있는 소비자가 외부 변경을 선택적으로 읽어야 하고 React 밖에서도 같은 상태 전이를 사용한다면 스토어가 유용하다. 이 판단은 API의 인기나 코드 줄 수가 아니라 변경 경로와 수명에 근거해야 한다.

상태를 하나의 거대한 객체에 모으는 것과 여러 스토어로 나누는 것도 같은 질문으로 판단한다. 두 값이 항상 함께 바뀌어야 한다면 같은 전이 안에서 갱신하는 편이 일관성을 설명하기 쉽다. 서로 다른 화면 수명을 가진 값이라면 한 곳에 묶었을 때 초기화 조건이 복잡해질 수 있다. 선택자가 불필요한 렌더를 줄여 주더라도 서로 다른 수명의 상태를 하나로 묶은 설계상의 비용까지 없애 주지는 않는다.

## 원본과 이 장의 실험이 다른 점

- props와 Context 예제는 대체 라이브러리가 아니라 공유와 통지의 차이를 보여 주는 비교군이다. Zustand의 내부 구현을 모사하지 않는다.
- 모듈 변수 예제에는 구독을 일부러 넣지 않았다. 값의 대입과 React 갱신이 별개의 사건이라는 점을 검증하기 위해서다.
- 렌더 기록 함수는 테스트의 계측 장치다. 실제 앱의 상태 전이나 로깅을 렌더 함수 안에서 처리하라는 뜻이 아니다.
- 테스트는 간단한 트리에서 발생한 실행 횟수를 확인한다. 전체 앱의 성능 측정이나 브라우저 페인트 횟수를 대신하지 않는다.

## 정리와 연습 문제

전역 상태는 import 가능한 변수 하나의 다른 이름이 아니다. 여러 소비자가 같은 의미의 값을 공유하고, 변경을 관찰하며, 그 값의 수명을 함께 따르는 구조다. props는 전달 경로를 드러내고, Context는 트리 안의 전달을 생략하며, 모듈 변수는 React 밖에서 값을 보관한다. 외부 스토어는 그 보관에 통지 계약을 추가한다. 다음 장에서는 그 계약을 직접 만든다.

1. Context 예제를 수량 Context와 테마 Context 두 개로 나누고 렌더 횟수를 비교하라. 해답 방향은 테마 Provider의 값을 안정적으로 유지하고, 소비자가 실제로 어느 Context를 읽는지 확인하는 것이다. 부모 렌더와 Context 전파를 혼동하지 않도록 `memo`와 안정된 계측 props를 유지한다.
2. 모듈 변수 예제의 부모에 별도의 지역 상태 버튼을 추가하라. 모듈 값을 바꾼 직후와 부모를 다시 렌더한 뒤의 DOM을 비교하라. 해답 방향은 대입 자체가 실패한 것이 아니라 갱신을 요청하는 경로가 없었음을 보여 주는 것이다.
3. 작성 중인 문서, 선택한 탭, 사용자 테마를 각각 어디에 둘지 결정하라. 정답을 라이브러리 이름으로 쓰지 말고 공유 범위와 종료 사건으로 적는다. 두 값이 같은 스토어에 있어야 한다고 판단했다면 함께 초기화되어도 괜찮은지 설명한다.
