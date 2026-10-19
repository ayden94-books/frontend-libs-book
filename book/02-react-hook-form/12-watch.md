# 12장. watch와 useWatch는 어디를 다시 실행하는가

이 장의 질문은 “같은 값을 읽는데 왜 watch는 폼 루트를, useWatch는 작은 자식만 갱신할 수 있는가”다. 앞 장은 상태 키 구독이었다. 이번 장은 값 경로 구독이다. 현재값을 한 번 읽는 getValues, 루트에서 값을 관찰하는 watch, 훅을 호출한 위치에 구독을 두는 useWatch를 구분한다.

## 값을 읽는 것과 계속 관찰하는 것

getValues는 호출 시점의 값을 읽는다. 그 반환값을 JSX에 적었다고 자동 구독이 생기는 것은 아니다. 코어 값이 나중에 바뀌어도 React에 렌더를 요청할 경로가 없으면 화면은 이전 값을 보여 준다.

watch는 값 읽기와 관찰 등록을 함께 수행한다. useForm을 호출한 컴포넌트가 값을 읽고 그 변화로 다시 실행되는 흐름을 만들 수 있다. 간단한 조건부 UI에서는 편리하지만, 폼 루트에서 많은 값을 관찰하면 작은 입력 변화도 넓은 컴포넌트 트리를 다시 실행하게 할 수 있다.

useWatch는 구독과 React 상태를 훅을 호출한 컴포넌트에 둔다. 부모는 control만 내려주고 작은 자식이 이름 하나를 관찰할 수 있다. 값의 저장 위치는 여전히 같은 코어지만, 렌더 상태의 소유 위치가 달라지는 것이다.

## 루트 watch의 최소 구현

미니 `useMiniForm`은 watched Set에 읽은 이름을 저장한다. name이 없으면 전체 값을 관찰한다는 표시로 undefined를 넣는다. 코어 알림에 values가 있고 관찰한 이름과 관련되면 루트의 렌더 카운터를 증가시킨다.

`labs/02-react-hook-form/mini/useMiniForm.tsx`

```tsx
  return {
    ...control, control, formState,
    watch(name?: string) { watched.current.add(name); return control.getValues(name) },
  }
```

이 함수가 값을 반환하는 것만 보면 getValues와 비슷하지만, 먼저 watched에 이름을 넣는다는 차이가 있다. 한 번 등록한 이름은 Set에 남는다. 미니는 렌더 분기에 따라 더 이상 사용하지 않는 watch 이름을 자동으로 제거하지 않는다.

원본 [`src/logic/generateWatchOutput.ts` L12-L28](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/generateWatchOutput.ts#L12-L28)는 문자열 이름이면 그 값을, 이름 배열이면 각 값의 배열을, 이름이 없으면 전체 값을 반환한다. isGlobal이 켜진 경우 이름을 watch 집합에 추가하거나 watchAll을 설정한다. 값 추출과 전역 관찰 등록이 같은 함수의 옵션으로 연결되어 있다.

원본 [`createFormControl.ts` L1652-L1687](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L1652-L1687)의 watch에는 콜백을 받는 다른 분기도 있다. 이 분기는 subject를 구독하고 unsubscribe를 돌려준다. 이름을 받아 렌더 중 값을 읽는 사용법과 콜백 구독 사용법의 수명을 구분해야 한다. 미니는 이름을 읽는 watch만 구현한다.

## 지역 useWatch의 최소 구현

지역 훅은 현재 control과 name, 값 스냅샷을 React 상태에 둔다. 코어 값 알림을 받으면 이름이 맞는지 검사하고 최신 값을 다시 읽는다. 같은 값이면 불필요한 상태 갱신을 생략한다.

`labs/02-react-hook-form/mini/useMiniForm.tsx`

```tsx
    const update = () => {
      const next = control.getValues(name)
      const previous = latest.current
      if (previous.control !== control || previous.name !== name || !deepEqual(previous.value, next)) {
        latest.current = { control, name, value: next }
        setSnapshot(latest.current)
      }
    }
```

latest ref를 쓰는 이유는 다음 알림이 오기 전에 React 렌더가 아직 수행되지 않았을 수 있기 때문이다. 상태 setter를 호출한 직후에도 비교 기준을 새 스냅샷으로 바꾸어 같은 알림이 다시 와도 중복 dispatch를 줄인다.

효과를 설치할 때는 먼저 subscribe하고 곧바로 update를 한 번 호출한다. 렌더에서 읽은 값과 구독 설치 사이에 발생한 변화가 있을 수 있기 때문이다. 미니는 현재값을 다시 읽어 그 간격을 좁힌다. 이것만으로 모든 동시 렌더링 상황을 해결했다고 주장하지는 않는다.

name이나 control이 바뀌면 이전 스냅샷을 그대로 반환하지 않고 새 이름의 현재값을 읽는다. 이후 effect가 새 구독을 설치한다. 같은 컴포넌트가 배열의 다른 이름을 바라보게 되는 상황에서 이전 이름의 값을 잠시 보여 주지 않기 위한 처리다.

## 부모 경로가 자식 변경을 받아야 한다

`user` 객체를 관찰하는 컴포넌트는 `user.name`이 바뀌면 새 user 객체를 받아야 한다. 이름을 완전 일치로만 비교하면 자식 변경을 놓친다. 반대로 `user.name`을 관찰하는 컴포넌트도 user 객체 전체가 교체되면 값을 다시 읽어야 한다.

원본 [`src/logic/shouldSubscribeByName.ts` L1-L30](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/shouldSubscribeByName.ts#L1-L30)는 이 관계를 처리한다. 이름이나 알림 이름이 없으면 넓게 허용하고, exact 여부에 따라 매칭 규칙을 바꾼다.

미니의 대응 함수는 다음과 같다.

`labs/02-react-hook-form/mini/useMiniForm.tsx`

```ts
export function matchesName(name?: string, changed?: string, exact = false) {
  if (!name || !changed || name === changed) { return true }
  return exact
    ? name.startsWith(changed + '.')
    : name.startsWith(changed) || changed.startsWith(name)
}
```

기본 모드의 startsWith는 점 경계까지 강제하지 않는다. 그래서 `test`와 `test1`처럼 문자열 접두사만 공유하는 이름도 후보가 될 수 있다. 이를 더 엄격한 경로 매칭으로 바꾸면 좋아 보일 수 있지만 원본의 실제 기본 predicate와는 다른 동작이 된다.

후보 알림을 받는 것과 실제 값이 달라 렌더링되는 것은 별도다. 미니 useMiniWatch는 값을 깊게 비교하므로 접두사만 겹친 다른 필드가 바뀌어도 관찰 값이 같으면 상태 갱신을 생략한다. 다만 원본의 일반 useWatch와 모든 비교 정책이 같은 것은 아니다. 원본은 compute 결과에 대한 깊은 비교 분기와 일반 값 갱신 분기를 구분한다.

## exact가 뜻하는 정확함

이 기준 버전에서 exact는 “오직 완전 일치 이벤트만 받는다”가 아니다. 관찰 이름이 `user.name`이고 알림 이름이 `user`이면, 부모 교체가 자식값을 바꾸므로 exact에서도 알림을 받아야 한다. 원본은 `currentName.startsWith(signalName + '.')`로 이 경우를 허용한다.

반대 방향은 다르다. exact로 `user`를 관찰할 때 `user.name` 변경은 해당 부모 구독에 직접 매칭되지 않는다. 부모 전체를 교체하는 알림은 받지만 자식의 개별 변경을 모두 받지는 않는 계약이다. 따라서 exact를 켜기 전에 어떤 갱신을 놓치지 않아야 하는지 생각해야 한다.

원본 [`src/__tests__/logic/shouldSubscribeByName.test.ts` L18-L30](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/__tests__/logic/shouldSubscribeByName.test.ts#L18-L30)는 exact 자식 구독이 부모 교체를 받는 사례를 검사한다. `database`와 `data` 같은 단순 접두사 관계는 exact에서 제외한다.

미니 테스트도 이 방향성을 확인한다. exact 부모 user와 exact 자식 user.name을 동시에 관찰한 뒤 자식 값을 바꾸면 자식만 갱신된다. 이어 부모 객체를 교체하면 자식은 새 값을 받아야 한다. 한 방향의 사례만 검사하면 exact를 단순 equality로 잘못 구현해도 통과할 수 있다.

## isWatched와 shouldSubscribeByName은 같지 않다

원본 [`src/logic/isWatched.ts` L3-L15](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/isWatched.ts#L3-L15)는 루트 watch 집합을 확인하는 함수다. blur에서는 false를 반환하고, watchAll이나 정확한 이름을 확인한 뒤 자식 변경이 관찰한 부모 이름 뒤의 점 경계를 갖는지 검사한다.

이 함수의 접두사 정책은 shouldSubscribeByName의 기본 모드와 같지 않다. 하나는 watch로 등록한 전역 관찰 여부를 판정하고, 다른 하나는 이름이 지정된 구독에 알림이 해당하는지 판정한다. 비슷한 이름의 함수라고 한 설명으로 합치면 실제 분기가 사라진다.

미니 루트 watch도 정확한 이름이나 점 경계를 가진 자식 변경을 처리한다. 지역 useMiniWatch는 matchesName을 사용한다. 같은 파일에 두 방식이 존재하는 이유를 원본의 서로 다른 책임과 연결해 읽는다.

부모 객체 전체 교체와 깊은 자식 watch를 모두 지원하려면 호출부가 어떤 이름으로 어떤 알림을 보내는지도 봐야 한다. 이름 predicate만 읽고 전체 사용자 API의 모든 업데이트를 단정하지 않는다. 이 부의 비교 테스트는 부모 구독의 자식 변경 수신과 exact 자식의 부모 교체 수신을 명시적으로 다룬다.

## 렌더가 일어나는 위치를 측정한다

`react.test.tsx`의 watch 비교 테스트는 부모와 자식의 카운터를 분리한다. 부모는 control을 만들고 memo로 감싼 자식에게 전달한다. 자식에서만 useMiniWatch를 호출하면 값 변경 후 부모 증가분은 0, 자식 증가분은 1이다.

자식을 memo로 감싼 이유는 부모가 다른 이유로 렌더링할 때의 전파와 훅 자체의 구독 갱신을 구분하기 위해서다. useWatch가 자식의 자체 상태 갱신을 예약하면 memo는 그것을 막지 않는다. memo는 부모 props에 의한 불필요한 재실행을 줄이는 도구이지 내부 상태 갱신을 차단하는 장치가 아니다.

이어 루트에서 `form.watch('name')`을 읽는 컴포넌트를 렌더링하고 같은 변경을 수행하면 루트 증가분이 1이 된다. 입력이 비제어라는 사실은 유지된다. 달라진 것은 값 관찰자가 어느 컴포넌트에 있는지다.

부모 경로 테스트에서는 설치된 원본 useWatch와 미니 useMiniWatch에 같은 `user.name` 변경을 적용하고 user 결과를 비교한다. 이름 관계 설명을 소스 predicate만으로 끝내지 않고 공개 훅 사용에서 확인하는 이유다.

## Watch 컴포넌트는 다른 저장소가 아니다

원본 [`src/watch.tsx` L23-L49](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/watch.tsx#L23-L49)의 Watch는 useWatch 결과를 render 콜백에 전달하는 래퍼다. names를 name으로 연결하고 타입에 맞는 값을 반환한다. 별도의 watch 엔진을 만들지 않는다.

컴포넌트 형태 API를 사용하면 훅 호출 위치를 별도 컴포넌트 경계로 옮기기 편할 수 있다. 하지만 렌더 범위와 이름 필터의 기본 원리는 같은 useWatch에 있다. 공개 API의 모양과 내부 상태 관리 메커니즘을 구분해서 읽는 연습이 된다.

미니는 별도의 Watch 컴포넌트를 제공하지 않는다. useMiniWatch를 사용하는 작은 표시 컴포넌트를 테스트에 직접 작성한다. 원리를 이해한 뒤 render prop 래퍼를 추가하는 것은 짧은 확장이지만, 학습 코드에 동일한 로직을 다시 복제하지 않는 것이 중요하다.

## 알림 선택과 출력 선택을 따로 추적한다

useWatch의 동작을 디버깅할 때는 두 필터를 구분해야 한다. 첫 필터는 “이 알림이 내 이름과 관련되는가”다. 두 번째 판단은 “관련 알림에서 다시 읽은 출력이 이전과 다른가”다. 이름이 맞는다고 반드시 값이 바뀐 것은 아니며, 값이 바뀌어도 이름 필터가 잘못되어 알림을 받지 못하면 화면은 갱신되지 않는다.

부모 객체 user를 관찰하고 user.name이 바뀌는 경우 첫 필터는 통과해야 한다. 출력은 user 객체이므로 그 내부 문자열의 차이를 반영해야 한다. 미니 getValues는 복사본을 반환하기 때문에 매번 참조는 달라질 수 있지만 깊은 비교로 내용의 차이를 판단한다.

반면 test를 관찰하고 test1이 바뀌는 경우 기본 문자열 접두사 필터는 통과할 수 있다. 그러나 다시 읽은 test 값이 같으면 미니의 출력 비교에서 갱신을 멈춘다. 이런 두 단계 구조를 모르고 알림 후보 수만 세면 실제 렌더 수를 과장할 수 있다.

원본 useWatch의 일반 출력은 미니처럼 모든 결과를 깊게 비교하는 모델이 아니다. compute를 사용하는 경우 계산 결과의 동등성 비교가 별도로 등장한다. 따라서 원본과 비교할 때는 입력 이름뿐 아니라 compute 사용 여부와 출력 타입을 함께 기록해야 한다.

## 같은 문자열도 구독 방향에 따라 의미가 달라진다

`user`와 `user.name`은 부모·자식 관계다. user.name 변경이 user 관찰자에게 영향을 주는 방향과 user 전체 교체가 user.name 관찰자에게 영향을 주는 방향은 모두 필요할 수 있다. 하지만 exact 정책은 이 두 방향을 같게 취급하지 않는다.

이것을 도식 없이 읽기 어렵다면 관찰 이름을 왼쪽, 알림 이름을 오른쪽에 적고 함수의 인수 순서를 고정한다. 왼쪽이 user.name이고 오른쪽이 user이면 exact에서도 true다. 왼쪽이 user이고 오른쪽이 user.name이면 exact에서 false다. startsWith의 주어를 바꾸면 결과가 바뀐다.

이름 배열 구독에서도 각 이름에 같은 판단을 적용한다. 하나라도 관련되면 알림을 받을 수 있다. 미니는 이름 배열을 지원하지 않지만 원본의 shouldSubscribeByName을 읽을 때 이 반복 구조를 확인하면 단일 이름 정책을 그대로 확장한다는 점을 알 수 있다.

name이 없는 알림은 reset 같은 넓은 변화에서 의미가 있다. 이를 문자열이 없으니 무시한다고 처리하면 전체 초기화 후 지역 구독이 오래된 값을 유지할 수 있다. 미니 matchesName도 name이나 changed가 없으면 true를 반환한다. 넓은 알림은 모든 구독을 다시 평가할 수 있게 한다.

## 구독 위치를 바꾸는 실제 리팩터링

폼 루트에서 watch로 이름과 이메일, 상품 합계를 읽고 있다고 하자. 이름을 한 글자 수정할 때 루트의 모든 JSX 계산이 다시 실행된다. 먼저 이름 미리보기 컴포넌트를 만들고 control만 전달한 뒤 그 안에서 useWatch를 호출한다.

이 변경은 값 저장소를 복제하거나 context를 새로 만들 필요가 없다. 구독 상태의 소유 위치만 이동한다. 루트는 더 이상 이름을 읽지 않고 자식이 그 이름의 갱신을 책임진다. 자식의 props가 안정적이라면 부모에서 다른 변화가 생길 때의 재실행도 별도로 최적화할 수 있다.

다만 루트가 여전히 watch()로 전체 값을 읽고 있다면 지역 훅을 추가한 것만으로 루트 구독이 사라지지 않는다. 큰 구독을 남겨 두고 작은 구독을 더한 상태가 된다. 카운터를 부모와 자식에 모두 두면 이런 누락을 발견할 수 있다.

또한 루트가 formState의 넓은 키를 읽어 다시 렌더링하는 경우도 있다. 값 구독을 좁혔는데도 부모가 계속 실행된다면 상태 키 구독을 확인해야 한다. 11장과 12장을 별도로 배운 이유가 여기서 드러난다. 서로 다른 원인의 렌더를 한쪽 API만으로 모두 해결할 수는 없다.

## 동적 name이 바뀌는 렌더를 생각한다

같은 표시 컴포넌트가 처음에는 users.0.name을, 다음 렌더에서는 users.1.name을 관찰한다고 하자. React 상태에 이전 값만 보관하고 effect에서만 새 이름을 읽으면, 그 렌더에서 잠깐 이전 사용자 이름을 반환할 수 있다.

미니는 snapshot에 control과 name도 함께 저장한다. 현재 인수와 다르면 즉시 현재 코어에서 새 이름을 읽어 반환한다. effect는 이후 새 구독을 설치하고 스냅샷을 맞춘다. 값이 undefined일 수 있으므로 undefined를 “새 값이 아직 없다”라는 sentinel로만 사용하지 않는 것도 중요하다.

원본 useWatch도 이름과 control 변경을 감지하고 현재 출력으로 보정하는 경로를 가진다. 이것은 단순한 구독 콜백 구현만으로 설명되지 않는 React 연결 책임이다. 저장소의 값이 맞더라도 훅이 이전 이름의 상태를 반환하면 UI 계약은 깨진다.

필드 배열에서 인덱스 이름이 이동할 때 이 문제가 자주 나타날 수 있다. React key는 같은 행을 보존하지만 그 행이 구독하는 데이터 경로는 바뀐다. key 안정성과 name 갱신을 함께 다뤄야 한다는 마지막 장의 주제가 여기서 연결된다.

## 값 읽기 API를 선택하는 기준

버튼 클릭 순간에 제출 전 요약을 만들려면 getValues가 적합할 수 있다. 화면이 값 변화에 따라 계속 바뀌어야 하면 구독이 필요하다. 아주 작은 폼에서 루트 조건부 렌더를 만드는 정도라면 watch가 단순하고, 큰 화면의 지역 표시라면 useWatch가 경계를 좁히기 쉽다.

어떤 API가 언제나 더 빠르다고 순위를 정하기보다 필요한 갱신 위치를 먼저 정한다. useWatch를 많은 컴포넌트에 나누면 구독 수는 늘 수 있다. 그 대신 각 렌더의 범위가 작아질 수 있다. 비용은 구독 처리와 출력 계산, React 실행 범위를 함께 봐야 한다.

실습의 카운터는 이 판단의 첫 근거를 제공한다. 그 다음에는 실제 컴포넌트가 수행하는 작업을 관찰해야 한다. 값 구독의 목적은 불필요한 화면 일을 줄이면서 필요한 화면 변화를 확실히 전달하는 것이다.

## 초기값과 구독 후 값을 같은 기준으로 읽는다

구독 훅은 첫 렌더에서도 값을 반환해야 한다. 아직 알림이 한 번도 오지 않았다고 무조건 undefined를 반환하면 기본값이 있는 입력의 미리보기가 늦게 나타날 수 있다. 미니 useMiniWatch는 useState 초기화 함수에서 control.getValues(name)을 읽어 시작한다.

이 초기 읽기는 구독 설치와 별개의 단계다. 초기값이 맞아도 이후 알림을 놓치면 오래된 값이 남고, 구독이 맞아도 초기값을 잘못 고르면 첫 화면이 틀린다. 원본 useWatch가 초기 출력, 현재 출력, refresh를 나누어 갖는 구조를 이 책임으로 읽을 수 있다.

미니에서는 기본값이 코어 values에 이미 복제되어 있으므로 같은 getValues 경로를 사용한다. 원본은 mount 상태와 defaultValue, defaultValues, compute를 함께 고려한다. 처음 값 선택의 우선순위를 기억으로 단순화하지 말고 실제 getInitialOutput과 코어의 _getWatch를 따라가야 한다.

reset은 이름이 없는 넓은 값 알림으로 지역 구독자를 깨운다. 어떤 필드만 정확히 관찰하더라도 전체 기준값이 바뀌었다면 현재값을 다시 읽어야 한다. 반대로 blur처럼 값 변화가 없는 사건을 값 구독의 주된 갱신 신호로 쓸 필요는 없다.

## 값 구독 테스트를 확장하는 순서

먼저 단일 문자열 값이 바뀌는 사례를 검사한다. 다음에는 부모 객체를 관찰하면서 자식값을 바꾸는 사례를 추가한다. 그다음 exact 방향성과 이름 변경, reset을 다룬다. 처음부터 복잡한 중첩 배열 하나만 테스트하면 어떤 구독 조건이 잘못되었는지 찾기 어렵다.

렌더 횟수와 최종값도 함께 확인한다. 값은 맞는데 불필요하게 여러 번 렌더링할 수 있고, 렌더가 없어서 빠르지만 값이 오래된 채 남을 수도 있다. 실습은 부모 경로 결과 비교와 부모·자식 카운터 비교를 별도 테스트로 나누어 두 관찰을 모두 제공한다.

구독 해제 뒤 같은 control을 변경하는 사례는 수명 회귀를 확인하는 확장이다. 이미 언마운트된 훅의 콜백이 남아 있으면 불필요한 작업이 계속된다. effect가 반환한 unsubscribe가 실제로 연결되어 있는지 검사할 수 있다.

마지막으로 compute를 추가한다면 원래 필드가 바뀌어도 계산 결과가 같은 경우를 넣는다. 예를 들어 여러 문자열이 같은 boolean 조건을 만족할 수 있다. 그때 렌더를 생략할지의 정책을 명시하고, 이름 매칭 테스트와 출력 동등성 테스트를 분리한다.

## 원본과의 차이

- 미니 watch는 단일 이름 또는 전체 값만 지원하며 이름 배열과 콜백 오버로드는 없다.
- 미니 useWatch는 모든 출력에 깊은 비교를 적용한다. 원본의 compute와 일반 갱신 분기를 그대로 재현하지 않는다.
- compute, disabled, 별도 defaultValue, FormProvider 연결은 구현하지 않는다.
- 구독 설치 시 다시 읽기는 있지만 원본의 Activity 재연결 스냅샷 정책 전체는 없다.
- Watch 컴포넌트는 원본 소스로 읽고 미니에서는 지역 훅 사용만 구현한다.

## 정리와 연습

watch와 useWatch의 중요한 차이는 저장소가 아니라 React 상태의 위치다. 루트에서 읽으면 루트가, 자식 훅에서 읽으면 그 자식이 갱신될 수 있다. 이름 매칭은 완전 일치보다 복잡하며 부모와 자식 방향, exact, 루트 watch의 점 경계를 구분해야 한다.

1. user와 username을 각각 관찰하고 username 변경이 어느 predicate를 통과하는지 검사하라. 해답 방향은 문자열 접두사와 경로 경계의 차이다.
2. exact 자식 구독에서 부모를 null로 바꾸는 테스트를 추가하라. 해답 방향은 부모 교체가 자식 존재를 바꾼다는 점이다.
3. 합계만 필요한 컴포넌트를 위해 compute 옵션을 설계하라. 해답 방향은 원래 값 변화와 계산 결과 변화의 구분이다.
4. 같은 컴포넌트의 name prop을 바꾸어 이전 필드값이 남지 않는지 검사하라. 해답 방향은 구독 재설치와 해당 렌더의 즉시 출력 보정이다.
