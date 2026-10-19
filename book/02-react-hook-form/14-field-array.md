# 14장. 필드 배열에서 위치와 정체성을 분리한다

이 장의 질문은 “두 번째 행을 첫 번째로 옮겼을 때 값, 오류, DOM은 무엇을 따라가야 하는가”다. 중첩 경로는 배열 위치를 표현할 수 있지만 동적인 행의 정체성까지 표현하지는 않는다. 마지막 장에서는 배열 연산을 같은 코어에 붙이고, React key용 ID와 값 경로의 인덱스를 분리한다.

## 배열에 값만 추가하면 생기는 문제

사용자 목록을 `users.0.name`, `users.1.name`으로 등록했다고 하자. 배열의 첫 행을 삭제하면 두 번째 값이 0번 위치로 이동한다. 값만 splice하고 등록 정보나 오류를 그대로 두면, 남은 사용자는 이전 첫 번째 사용자의 오류와 touched 상태를 받게 된다.

화면에서도 인덱스를 key로 사용하면 이전 0번 DOM을 새 0번 행에 재사용할 수 있다. 비제어 input의 DOM 내부값과 실제 행의 값이 어긋날 위험이 생긴다. 사용자가 보던 포커스나 컴포넌트 내부 상태도 의도한 행을 따라가지 않을 수 있다.

따라서 배열에는 두 종류의 식별자가 필요하다. 인덱스는 현재 데이터에서의 위치이며 필드 경로에 사용한다. ID는 행 컴포넌트의 정체성이며 React key에 사용한다. 이동하면 인덱스는 바뀌지만 ID는 유지되어야 한다.

## 원본은 fields와 ids를 따로 관리한다

원본 [`src/useFieldArray.ts` L79-L100](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useFieldArray.ts#L79-L100)는 배열 이름, keyName과 옵션을 읽고 fields 상태와 ids ref를 만든다. 기본 keyName은 id다. 실제 폼 값 배열과 React key에 쓸 식별자 배열을 분리한다.

반환할 때 [`L561-L569`](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useFieldArray.ts#L561-L569)에서 각 행에 `[keyName]`을 합친다. 원본의 keyName은 반환된 필드 객체에서 ID를 담을 속성 이름을 선택하는 옵션이다. 이 장은 기준 버전의 이 동작만 다루며 다른 주요 버전의 옵션 변경을 섞지 않는다.

미니는 keyName을 고정된 id로 사용한다. ID 배열은 코어의 이름별 Map에 저장한다. 여러 훅이 같은 코어의 배열을 읽을 때 같은 ID를 얻도록 한 선택이다. 원본은 훅 내부 ids ref를 사용하는 구조이므로 저장 위치까지 같지는 않다.

도메인 데이터에도 id라는 속성이 있을 수 있다. 미니 fields에서 추가한 id는 React key를 위한 표시 메타데이터이며, getValues의 원래 행 데이터와 구분해야 한다. 서버에 보낼 ID를 fields의 합성 id에서 읽는 대신 폼 값에서 읽는 편이 이 차이를 분명히 한다.

## ID의 형식보다 유지 규칙이 중요하다

원본 [`src/logic/generateId.ts` L1-L7](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/generateId.ts#L1-L7)는 crypto.randomUUID를 사용할 수 있으면 사용하고, 그렇지 않으면 난수를 이용한 문자열을 만든다. 이 ID는 배열 위치 문자열이 아니다.

미니는 한 코어의 증가 카운터로 `mini-1`, `mini-2` 같은 값을 만든다. 폼 인스턴스 내부의 React 행 key를 구분하기 위한 계약이므로 서버의 영구 식별자나 분산 시스템의 고유 키로 사용하지 않는다. 테스트에서는 문자열의 특정 숫자보다 이동 전후 같은 ID인지, 교체 후 다른 ID인지 비교한다.

매 렌더마다 모든 ID를 새로 만들면 값이 그대로여도 모든 행이 새 컴포넌트처럼 보인다. 반대로 update로 교체한 행의 ID를 그대로 유지하면 원본과 다른 재마운트 정책이 된다. ID 생성 함수만 만드는 것으로 끝내지 말고 어느 연산에서 재사용하는지까지 설계해야 한다.

## 연산을 값과 이전 위치의 쌍으로 표현한다

미니 훅은 현재 행마다 row와 origin을 붙인다. origin은 이번 연산 전의 인덱스다. append나 insert는 origin이 없는 새 행을 만들고, move나 swap은 기존 origin을 유지한 채 위치만 바꾼다. update는 같은 위치에 새 origin 없는 행을 넣어 교체를 나타낸다.

`labs/02-react-hook-form/mini/useMiniForm.tsx`

```tsx
  function edit(mutator: (entries: { row: Values; origin?: number }[]) => void) {
    const latest = control.getValues(name)
    const entries = (Array.isArray(latest) ? latest : []).map((row: Values, origin: number) => ({ row, origin } as { row: Values; origin?: number }))
    mutator(entries)
    control.replaceArray(name, entries.map(({ row }) => row), entries.map(({ origin }) => origin))
  }
```

렌더 때 캡처한 rows 대신 동작 시점의 getValues를 읽는 이유가 있다. 한 이벤트에서 여러 연산을 순서대로 호출할 때 아직 다음 렌더가 오지 않았을 수 있다. 캡처한 이전 배열만 계속 사용하면 앞 연산의 결과를 뒤 연산이 덮어쓸 수 있다. 코어의 현재값을 매 연산의 입력으로 사용하면 이 문제를 줄인다.

origin 목록은 값뿐 아니라 ID와 상태를 같은 방식으로 옮기는 근거가 된다. “새 위치의 행은 이전 몇 번째 행에서 왔는가”를 한 번 정해 놓으면 오류와 touched도 그 매핑을 사용할 수 있다. 원본은 각 배열 유틸리티를 상태 배열에도 적용하는 구조이고, 미니는 이전 인덱스 매핑으로 공통화했다.

## append와 insert

append는 끝에 새 객체 행을 추가한다. insert는 지정 위치에 새 행을 끼운다. 새 행에는 origin이 없으므로 새 ID가 만들어지고, 기존 행의 ID는 유지된다. 값은 복제해 저장하므로 호출자가 나중에 전달 객체를 수정해 코어를 몰래 바꾸지 않게 한다.

원본 [`src/utils/append.ts` L3-L6](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/append.ts#L3-L6)는 값을 배열 payload로 바꾸어 덧붙이고, [`src/utils/insert.ts` L9-L19](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/insert.ts#L9-L19)는 앞부분과 새 값, 뒷부분을 합친다. 배열 유틸리티 자체는 React를 모른다.

원본 useFieldArray의 [`append` L182-L209](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useFieldArray.ts#L182-L209)는 값 복제, ID 생성, 새 행 포커스 이름, 코어 갱신을 묶는다. 단순 append 유틸리티와 공개 append 메서드를 같은 수준으로 보면 부수효과를 놓친다.

미니는 한 번에 객체 행 하나를 추가한다. 배열 payload, prepend, 추가 행 자동 포커스는 제공하지 않는다. 행의 모든 기본 필드를 객체에 명시해 넣는 편이 새로운 비제어 input의 초기값을 이해하기 쉽다.

## remove는 unset과 다르다

3장의 unset은 특정 경로를 지우되 배열 위치를 당기지 않았다. 필드 배열 remove는 행 자체를 없애므로 뒤 행의 인덱스가 앞으로 이동해야 한다. 따라서 값, ID, 오류와 touched가 함께 당겨진다.

원본 [`src/utils/remove.ts` L5-L25](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/remove.ts#L5-L25)는 여러 인덱스를 받을 수 있고 중복을 제거한 뒤 정렬하여 삭제한다. 인덱스가 없으면 전체를 비운다. 미니는 유효한 단일 인덱스만 받는 계약이다.

삭제의 의미를 분리하면 오류 정리의 혼동도 줄어든다. 오류 하나만 해소할 때는 unset으로 위치를 남기고, 사용자가 행 삭제 버튼을 누르면 remove로 구조 전체를 바꾼다. 두 메서드가 모두 “지운다”는 말로 설명되지만 불변식은 다르다.

## move와 swap은 ID를 보존한다

move는 한 행을 빼서 다른 위치에 넣고, swap은 두 위치를 맞바꾼다. 두 경우 모두 행 자체가 새로 만들어진 것은 아니므로 ID는 기존 행을 따라간다. origin도 함께 움직이므로 해당 행의 touched와 오류도 함께 움직일 수 있다.

원본 [`src/useFieldArray.ts` L279-L321](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useFieldArray.ts#L279-L321)는 값 배열과 ids 배열에 같은 swap 또는 move 유틸리티를 적용한다. 어느 쪽 하나만 이동하면 값과 key의 관계가 깨진다.

작은 유틸리티에서도 계약을 확인할 수 있다. [`src/utils/move.ts` L3-L18](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/move.ts#L3-L18)는 배열을 변이하고 반환한다. [`src/utils/swap.ts` L1-L3](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/swap.ts#L1-L3)는 두 값을 교환한다. 모든 배열 유틸리티가 새 배열을 반환한다고 가정하면 호출부의 복제 정책을 잘못 이해한다.

미니는 entries라는 새 배열을 만들고 그 배열에 splice나 교환을 적용한 뒤 코어에 새 row 배열을 전달한다. 코어의 기존 배열을 직접 바꾸는 함수와 새 작업 배열을 바꾸는 함수의 차이를 읽어야 한다.

## update는 왜 새 ID를 만드는가

원본 [`src/useFieldArray.ts` L323-L348](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useFieldArray.ts#L323-L348)는 update한 위치의 ID를 새로 만든다. 값의 한 속성을 setValue로 바꾸는 것과 행 전체를 교체하는 update는 같은 의미가 아니다.

미니도 update에서 origin을 제거하여 새 ID를 만든다. 그러면 React key가 바뀌므로 해당 행 컴포넌트가 새 정체성으로 렌더링될 수 있다. 나머지 행의 ID는 그대로 유지한다.

여기에는 미묘한 테스트가 필요하다. 같은 내용의 객체로 update해도 교체 정책에 따라 ID는 바뀐다. 값의 깊은 비교만으로 배열 훅의 렌더를 막으면 ID 변화가 화면에 반영되지 않을 수 있다. 그래서 미니 필드 배열은 값의 동등성만으로 구독 갱신을 생략하지 않고 관련 값 알림에 반응한다.

`react.test.tsx`의 동일 내용 update 테스트는 값이 그대로 `{ name: 'A' }`이면서 fields의 ID는 달라지는지 검사한다. 이것은 값 변화와 행 정체성 변화가 별개의 관찰이라는 핵심 계약이다.

## 값과 상태를 함께 재배치한다

원본 [`src/logic/createFormControl.ts` L316-L389](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L316-L389)의 `_setFieldArray`는 등록 fields, errors, touchedFields, dirtyFields를 다룬다. 배열 root 오류를 따로 보존하고 빈 오류 배열을 정리하는 코드도 있다.

미니 replaceArray는 origins를 이용해 errors와 touchedFields를 이동한다. root 오류가 있으면 원소 매핑 뒤 다시 붙인다. dirty는 이전 표시를 단순히 옮기는 대신 현재값과 기본값을 비교하여 다시 계산한다. 배열 순서가 기본값과 달라졌는지도 dirty에 영향을 주기 때문이다.

등록 정보는 더 단순한 정책을 쓴다. 해당 배열 아래의 평면 등록 항목을 지우고 다음 렌더의 ref 연결에서 다시 등록한다. 원본처럼 모든 등록 메타데이터를 정교하게 이동시키지 않는다. 따라서 조건부 마운트와 복잡한 중첩 이동에서 원본과 같은 수명 보장을 제공하는 구현은 아니다.

`core.test.tsx`는 두 번째 행의 오류와 touched를 첫 번째로 옮긴 뒤 상태도 함께 이동하고 root 오류는 유지되는지 확인한다. 값만 비교하는 테스트로는 이 실패를 잡을 수 없다. 배열 기능은 최소한 값, ID, 상태를 각각 관찰해야 한다.

## 중첩 배열도 같은 경로 체계를 사용한다

그룹 안의 사용자 목록은 `groups.0.users`라는 배열 경로를 가진다. 그 안의 이름 input은 `groups.0.users.1.name`으로 등록한다. 배열의 주소와 필드의 주소가 모두 같은 get/set 유틸리티로 해석되므로 별도 중첩 배열 저장소를 만들 필요는 없다.

`labs/02-react-hook-form/mini/react.test.tsx`

```tsx
  function Users() {
    const array = useMiniFieldArray(control, 'groups.0.users')
    return <><button onClick={() => array.append({ name: 'B' })}>add</button>
      <button onClick={() => array.remove(0)}>remove</button>
      {array.fields.map((field, index) => <input key={field.id} aria-label={`user-${index}`} {...control.register(`groups.0.users.${index}.name`)} />)}
    </>
  }
```

key에는 field.id가 들어가고 name에는 현재 index가 들어간다. 두 표현을 나란히 보면 위치와 정체성의 구분이 코드로 드러난다. id를 name에 넣으면 데이터가 인덱스 배열이 아닌 다른 구조가 될 수 있고, index를 key에 넣으면 행 정체성 보존이 약해진다.

테스트는 새 행을 추가하고 두 번째 이름을 Grace로 바꾼 뒤 첫 행을 삭제한다. 남은 0번 input의 화면값과 코어 값이 모두 Grace여야 한다. DOM이 이전 A를 보여 주고 코어만 Grace라면 테스트가 실패한다.

부모 배열을 이동하면 하위 배열의 이름도 달라질 수 있다. 미니는 부모 배열 연산 후 하위 배열 ID 맵을 지우고 다시 만든다. 따라서 중첩 하위 컴포넌트의 정체성까지 원본 수준으로 보존하지 않는다. 이 정책을 숨기지 않고 한계로 남긴다.

## fields는 제출값의 유일한 원천이 아니다

원본 fields는 배열 구조를 렌더링하고 key를 제공하는 데 쓰이는 상태다. 사용자 입력의 모든 최신값을 fields 객체만 읽어서 얻을 수 있다고 가정하면 안 된다. 현재값은 getValues나 useWatch로 읽는 책임과 구분하는 편이 안전하다.

미니는 관련 값 알림에서 배열 훅을 갱신하고 현재값을 다시 읽으므로 fields에 더 자주 최신 값이 나타난다. 이 편의가 원본과 같은 계약이라는 뜻은 아니다. 본문의 예제는 fields를 행 개수와 key에 쓰고 실제 input 값 관리는 register에 맡긴다.

원본 [`src/__tests__/useFieldArray.test.tsx` L45-L75](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/__tests__/useFieldArray.test.tsx#L45-L75)는 초기 fields와 ID를 검사한다. 실습의 공개 원본 비교 테스트는 move 후 ID 유지와 update 후 ID 교체를 확인한다. 난수 문자열 자체를 고정하지 않고 정체성 규칙을 비교한다.

## 세 행 이동을 origins로 전개한다

초기 행이 A, B, C이고 ID가 a, b, c라고 하자. 0번을 2번으로 move하면 새 값 순서는 B, C, A다. origins는 1, 2, 0이 된다. 새 위치 0번은 이전 1번에서 왔으므로 ID b와 이전 B의 touched, 오류를 가져온다.

여기서 이름은 새 인덱스에 맞춰 users.0.name, users.1.name, users.2.name이 된다. React key는 b, c, a다. 따라서 React는 B 컴포넌트가 새로 생긴 것이 아니라 위치만 바뀌었다고 연결할 수 있고, 그 컴포넌트는 새 데이터 경로를 사용한다.

이후 1번에 D를 insert하면 값은 B, D, C, A이고 origins는 0, undefined, 1, 2가 된다. 이 origins는 최초 배열 기준이 아니라 바로 직전 배열 기준이다. 매 연산마다 현재값을 읽는 이유가 여기에 있다. D에는 새 ID가 생기고 이전 C와 A는 기존 ID를 유지한다.

update로 D를 다른 객체로 바꾸면 해당 origin을 없앤다. 같은 위치라도 새 ID를 생성하므로 교체 의미가 드러난다. append는 마지막에 origin 없는 항목을 추가하고 remove는 origin 항목 하나를 없애는 연산으로 읽을 수 있다. 여섯 공개 메서드가 서로 다른 코드를 갖더라도 공통 불변식은 같은 방식으로 설명된다.

## 상태마다 이동 후 처리 방식이 다른 이유

touched는 사용자와 행의 상호작용 이력이다. 행이 이동하면 그 이력은 행을 따라가는 것이 자연스럽다. 오류도 현재 행의 입력에서 나온 결과라면 행과 함께 이동해야 다른 사람에게 메시지가 붙지 않는다.

dirty는 기준값과 현재 위치의 비교다. A와 B가 순서를 바꾸었을 때 두 행 자체는 이전에 수정하지 않았더라도 기준 배열과 현재 배열은 다르다. 이전 dirty 표시를 그대로 이동시키는 것만으로 이 차이를 완전히 표현할 수 없다. 미니는 이동 후 현재값 전체로 dirty를 다시 계산한다.

배열 root 오류는 특정 행을 따라가지 않는다. “최소 두 행 필요”는 목록 전체의 조건이므로 원소 이동과 별개로 보존해야 한다. 행을 삭제한 뒤에는 다시 검증할 정책이 필요할 수도 있지만, 단순 이동 과정에서 root 정보를 잃으면 안 된다.

등록 정보는 또 다른 수명을 가진다. 원본은 배열 상태와 등록 트리를 함께 조정한다. 미니는 해당 경로 아래 등록 항목을 지우고 렌더에서 다시 연결한다. 이 단순화 때문에 아직 렌더되지 않은 동적 행이나 복잡한 조건부 필드의 메타데이터 보존은 별도 확장 과제로 남는다.

## 동일한 값의 교체가 왜 회귀 테스트인가

값 비교만으로 렌더를 줄이려는 구현에서는 “바뀐 데이터가 없으니 알리지 않아도 된다”는 판단이 자연스럽다. 하지만 필드 배열의 관찰 대상은 값뿐 아니라 ID다. update는 값 내용이 같아도 교체 정책에 따라 새 ID를 만들 수 있다.

실습의 처음 구현에서 useMiniWatch의 깊은 비교를 그대로 배열 갱신 신호로 사용하면 이런 차이를 놓칠 수 있다. 값은 같아서 상태 갱신을 생략하지만 코어 ID는 바뀌어 화면의 fields와 어긋난다. 최종 구현은 관련 값 알림에 배열 훅이 반응하도록 하여 정체성 변화를 반영한다.

이 테스트는 불필요한 렌더를 무조건 늘리자는 제안이 아니다. 최적화의 동등성 기준에 무엇이 포함되어야 하는지 보여 준다. 값과 ID를 합친 구조 스냅샷을 비교하는 더 세밀한 구현도 가능하다. 다만 값만 비교하는 기준이 충분하지 않다는 점은 테스트가 고정한다.

배열 테스트에서 key 문자열의 정확한 값을 고정하지 않는 이유도 같다. 중요한 것은 새 값이 mini-4인지 mini-5인지가 아니라 이동 후 같은 행의 ID가 유지되고 교체 후 달라지는지다. ID 생성 형식과 정체성 정책을 분리하면 테스트가 불필요한 구현 세부사항에 묶이지 않는다.

## 중첩 배열 확장을 위한 경계

부모 그룹을 이동하면 하위 users 배열의 주소 앞부분이 바뀐다. 하위 배열 ID를 보존하려면 이전 부모 인덱스와 새 부모 인덱스의 매핑을 사용해 이름별 ID 저장소도 이동시켜야 한다. 값 배열만 옮기는 것으로는 충분하지 않다.

미니는 이 복잡함을 숨긴 부분 구현 대신 하위 ID를 명시적으로 폐기한다. 값과 기본 기능은 유지하지만 하위 행의 React 정체성까지 유지한다는 보장은 하지 않는다. 독자는 이 제한을 알고 테스트를 확장할 수 있다.

원본 수준의 기능을 만들려면 값, 필드 등록, 상태, 이름 집합, ID, 구독 이름, 포커스 대상이 모두 어떤 새 경로로 바뀌는지 설계해야 한다. 이 목록은 2부에서 각 장이 분리해 다룬 책임들이 마지막 기능에서 다시 만나는 모습이다.

## 행 교체는 부분 병합이 아니다

미니 update는 전달받은 row로 해당 행 전체를 바꾼다. 기존 행에 name과 email이 있는데 name만 전달하면 email을 자동으로 보존하는 병합 API가 아니다. 원본의 update 유틸리티도 해당 위치에 새 값을 대입한다. 부분 수정이 목적이면 구체적인 필드 경로에 setValue를 사용하는 선택과 구분해야 한다.

이 구분은 ID 정책과도 연결된다. 필드 하나의 값을 고치는 것은 같은 행의 편집이고, update는 행의 교체로 다룬다. 개발자가 메서드 이름만 보고 두 동작을 같은 것으로 생각하면 예상하지 못한 재마운트나 값 손실을 경험할 수 있다.

배열 연산의 입력 계약도 명확히 둔다. 미니는 유효한 인덱스를 전달하는 호출자를 전제로 한다. 범위를 벗어난 move나 음수 인덱스를 위한 원본의 모든 세부 동작을 재현하지 않는다. UI가 현재 fields에서 얻은 인덱스로 버튼을 구성하는 실습 흐름을 대상으로 한다.

실제 제품에서 외부 명령으로 임의 인덱스를 받는다면 그 경계에서 유효성을 검사해야 한다. 내부 배열 유틸리티마다 서로 다른 보정 규칙을 넣으면 잘못된 호출을 조용히 다른 행의 변경으로 바꿀 수 있다. 지원하는 계약을 좁게 정하고 그 안에서 값·ID·상태의 정렬을 정확하게 보장하는 편이 학습에도 유리하다.

## 원본과의 차이

- 객체 행과 유효한 인덱스만 지원하며 prepend, replace, 여러 인덱스 remove와 배열 payload 추가는 없다.
- keyName은 id로 고정이고 ID는 폼 내부 증가 카운터다.
- 추가 행 자동 포커스, 배열 규칙의 전체 재검증 정책, disabled와 unregister 조합은 생략한다.
- 등록 정보는 하위 항목을 지운 뒤 다시 연결한다. 원본의 전체 메타데이터 이동을 재현하지 않는다.
- 부모 재배열 시 하위 배열 ID는 다시 만들어진다.
- fields의 갱신 시점은 원본과 완전히 같지 않다. 제출값은 코어에서 읽는다.

## 정리와 연습

필드 배열은 값 배열 편집보다 넓은 문제다. 현재 위치는 이름에 쓰고 행의 정체성은 key에 쓴다. 이동에는 값과 ID, 오류와 touched가 함께 움직여야 하며, update는 값 수정과 다른 교체 정책을 가질 수 있다. 이 구분으로 2부의 경로·상태·구독·등록 설계가 하나의 기능 안에서 연결된다.

1. 동일 내용 update 테스트에서 ID를 유지하도록 코드를 바꾸고 원본 정책과 비교하라. 해답 방향은 데이터 동등성과 컴포넌트 정체성의 분리다.
2. 배열 root 오류를 보존하지 않는 변형을 만들어 이동 후 오류가 사라지는지 확인하라. 해답 방향은 root가 일반 배열 원소가 아니라는 점이다.
3. 중첩 그룹 자체를 이동하고 하위 배열 ID 보존을 확장하려면 어떤 주소 매핑이 필요한지 설계하라. 해답 방향은 부모 origin으로 하위 경로를 재배치하는 것이다.
4. 마지막 장의 테스트에서 key를 index로 바꾸고 DOM 노드 참조까지 비교하라. 해답 방향은 화면 문자열뿐 아니라 어떤 행이 같은 노드를 유지하는지 관찰하는 것이다.
