# 5장. 기본값은 첫 화면이 아니라 비교 기준이다

이 장의 질문은 “입력을 원래 값으로 되돌렸을 때 왜 수정 상태도 사라져야 하는가”다. 기본값(default values)을 input의 초기 표시값으로만 이해하면 dirty와 reset의 관계를 설명할 수 없다. 이 장에서는 기본값을 비교 기준선으로 다루고, 복제와 깊은 비교, 전체 초기화와 필드 초기화가 어떤 상태를 바꾸는지 추적한다.

## dirty는 변경 이벤트의 횟수가 아니다

초기 이름이 `Ada`인 폼에서 사용자가 `Grace`를 입력했다가 다시 `Ada`를 입력했다고 하자. 변경 이벤트는 두 번 발생했지만 최종 값은 기본값과 같다. 이때 “한 번이라도 바뀌었다”라는 플래그는 true지만, 기본값과 비교한 `isDirty`는 false가 될 수 있어야 한다.

이 차이는 저장 버튼을 설계할 때 중요하다. 사용자가 만진 적이 있는지 알고 싶으면 touched가 필요하고, 현재 저장할 변경이 있는지 알고 싶으면 dirty가 필요하다. 두 상태를 같은 boolean으로 표현하면 되돌리기와 오류 표시 시점에서 모순이 생긴다.

원본 [`src/logic/createFormControl.ts` L949-L953](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L949-L953)의 `_getDirty`는 현재값과 기본값의 깊은 비교에 기초한다. 반면 [`updateTouchAndDirty` L562-L677](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L562-L677)는 어떤 이벤트와 추적 요청에서 그 계산을 수행하고 어떤 필드 표시를 정리할지 결정한다.

따라서 `isDirty`를 수학적으로 “두 객체가 다르면 언제나 자동으로 true”라고만 설명하면 부족하다. 프로그램의 `setValue`는 `shouldDirty`를 요청하지 않으면 값만 바꾸고 dirty 추적을 갱신하지 않을 수 있다. 상태는 계산식뿐 아니라 계산을 실행하는 정책까지 포함한다.

## 기준값과 현재값이 같은 객체면 안 된다

가장 먼저 막아야 할 오류는 기본값과 현재값의 참조 공유다. 루트만 펼친 `{ ...defaults }`는 중첩 객체를 복제하지 않는다. `values.user.name`을 수정하면 `defaults.user.name`도 바뀌어 비교 기준이 함께 움직일 수 있다. 이런 버그에서는 사용자가 수정했는데도 항상 깨끗하다고 판정한다.

미니 코어는 생성 시 기본값을 복제하고, 그 복제본을 다시 현재값으로 복제한다. reset으로 새로운 기준값을 받을 때도 같은 원칙을 유지한다. 다만 모든 JavaScript 객체를 일반 데이터처럼 재귀 복사할 수는 없다. Date, File, Map, 사용자 클래스 인스턴스마다 보관해야 하는 의미가 다르다.

원본 [`src/utils/cloneObject.ts` L3-L36](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/cloneObject.ts#L3-L36)는 Date를 새 Date로 만들고, 브라우저의 Blob과 FileList를 그대로 반환하며, 일반 객체가 아닌 인스턴스도 그대로 두는 분기를 갖는다. 배열과 일반 객체는 own 속성을 재귀 복사하고 프로토타입을 고려한다.

`labs/02-react-hook-form/mini/trees.ts`

```ts
export function clone<T>(value: T): T {
  if (value === null || typeof value !== 'object') { return value }
  if (value instanceof Date) { return new Date(value) as T }
  const prototype = Object.getPrototypeOf(value)
  if (!Array.isArray(value) && prototype && value.constructor !== Object) { return value }
  const copy = Array.isArray(value) ? new Array(value.length) : Object.create(prototype)
  for (const key of Object.keys(value)) {
    copy[key] = clone((value as Record<string, unknown>)[key])
  }
  return copy
}
```

미니 구현은 브라우저 객체를 별도 이름으로 열거하지 않고 일반 객체가 아닌 인스턴스를 보존한다. 그래서 File을 복제하면 같은 참조를 얻는다. Date는 값 비교를 하기 쉽도록 새 인스턴스를 만든다. 이것은 모든 객체를 독립적인 복제본으로 만든다는 계약이 아니다. 공유되는 인스턴스는 여전히 공유된다.

JSON 문자열로 바꾸었다가 다시 읽는 방식은 이 목적에 맞지 않는다. undefined, NaN, Date, 파일 같은 값의 의미를 바꿀 수 있기 때문이다. 폼 값이 항상 단순한 문자열이라는 전제에서 시작했다가 숫자 변환과 파일 입력을 추가하면 그 전제가 금방 깨진다.

## 깊은 동등성의 경계

두 객체를 깊게 비교하는 함수는 범용적인 절대 진리가 아니라 정책이다. 어느 종류의 객체를 구조로 비교하고 어느 종류를 참조로 비교할지 정해야 한다. 원본 [`src/utils/deepEqual.ts` L9-L82](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/utils/deepEqual.ts#L9-L82)를 읽으면 단순한 재귀 비교 외에도 여러 정책을 확인할 수 있다.

원시값에는 `Object.is`가 쓰인다. NaN을 NaN과 같다고 볼 수 있고, Date는 timestamp를 비교한다. 빈 배열과 빈 객체를 같은 값으로 보지 않는다. own enumerable key가 없는 사용자 인스턴스는 단순히 “키가 둘 다 없으니 같다”라고 처리하지 않는다. 서로 다른 File이나 Map을 빈 일반 객체처럼 같다고 보면 수정 여부를 잘못 판단할 수 있다.

순환 참조를 비교할 때는 방문한 객체 하나만 기록하면 부족하다. 같은 왼쪽 객체가 오른쪽의 서로 다른 객체와 비교될 수 있기 때문이다. 원본은 객체 쌍을 `WeakMap<object, WeakSet<object>>`로 기록한다. 미니 구현도 이 구조를 사용한다. 이미 비교한 쌍이면 재귀를 멈추되, 다른 상대와의 비교까지 건너뛰지는 않는다.

다만 비교가 순환을 처리한다고 복제도 순환을 처리하는 것은 아니다. 우리의 `clone`은 순환 객체에 대한 방문표가 없다. 따라서 폼 기본값으로 순환 객체를 넣는 것은 미니 구현의 계약 밖이다. 한 유틸리티의 지원 범위를 같은 파일의 다른 유틸리티로 확대해 해석하지 않는다.

이 기준 버전에서 `ref`라는 키를 항상 무시하는 것도 아니다. 원본은 오류 객체를 비교하는 옵션이 켜졌을 때만 ref 비교를 생략한다. 실제 폼 값에 `{ ref: 'A-100' }` 같은 데이터가 있으면 그 값은 dirty 비교에 참여해야 한다. [`src/__tests__/utils/deepEqual.test.ts` L236-L259](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/__tests__/utils/deepEqual.test.ts#L236-L259)는 데이터 ref와 오류 ref의 차이를 검사한다.

## 전체 dirty와 필드 dirty

`isDirty`는 폼 전체가 기준값과 다른지를 알려 준다. `dirtyFields`는 어떤 경로가 다른지 보여 주는 트리다. 둘은 관련되지만 하나로 다른 하나를 단순히 대신하지 않는다. 전체 비교가 필요한 경우와 필드 이벤트에서 특정 경로를 갱신하는 경우가 다르기 때문이다.

미니 구현은 설명을 단순하게 하기 위해 dirty 추적을 요청받을 때마다 전체 값을 비교한다. `dirtyTree`는 같은 말단을 제거하고 다른 말단만 true로 남긴다. 중첩 상태의 자세한 모양과 원본의 등록된 배열 말단 처리는 9장에서 다룬다.

`labs/02-react-hook-form/mini/createMiniControl.ts`

```ts
  function dirtyState() {
    return {
      isDirty: !deepEqual(defaultValues, values),
      dirtyFields: (dirtyTree(defaultValues, values) ?? {}) as Values,
    }
  }
```

이 구현은 단순하지만 모든 입력에서 전체 트리를 비교하는 비용이 있다. 원본은 어떤 상태가 추적되는지 확인하고 필드 단위 갱신과 전체 재동기화를 섞는다. 따라서 미니의 계산 방식으로 원본의 모든 성능 특성을 설명하지 않는다. 우리가 확인하려는 것은 기준값의 의미와 상태 결과다.

프로그램 변경에는 명시적인 옵션이 있다. `setValue(name, value)`는 값을 저장하고 DOM과 값 구독자를 갱신하지만, `shouldDirty`가 없으면 dirty 상태를 새로 계산하지 않는다. `shouldTouch`와 `shouldValidate`도 별도 요청이다. 한 번의 메서드 호출이 세 상태를 항상 함께 바꾸지 않는다는 점이 폼 API의 중요한 계약이다.

## reset은 무엇을 원래대로 돌리는가

`reset()`은 현재 기준값으로 값을 되돌리는 동작으로 이해할 수 있다. `reset(newValues)`는 새 값으로 화면을 바꾸는 동시에 그 값을 새로운 기준으로 삼는 동작이다. 이 둘을 구분하지 않으면 서버에서 저장 성공 결과를 받은 뒤 폼이 계속 dirty로 남는 문제를 설명하기 어렵다.

새 기준을 받아들이고 나면 `isDirty`는 보통 false가 된다. 이후 사용자가 값을 바꾸었다가 새 기준으로 되돌리면 다시 false가 된다. reset은 첫 렌더 시점으로 시간을 되돌리는 것이 아니라, 폼이 무엇을 “수정되지 않은 값”으로 볼지 새로 정하는 동작이기도 하다.

`keepDefaultValues`를 쓰면 기준은 유지하고 현재값만 바꿀 수 있다. 예전 기준이 `Ada`이고 현재값을 `Grace`로 reset하되 기준을 유지하면, 새 화면은 처음부터 dirty가 된다. 이것은 모순이 아니다. 기준과 현재값을 의도적으로 다르게 둔 결과다.

`keepValues`는 반대로 화면의 현재값을 유지하면서 기준과 상태 정책을 바꾸는 선택이다. 이 옵션 조합을 무조건 “reset인데 왜 값이 안 바뀌는가”로 보면 이해가 어렵다. 값, 기준, 오류, touched, 제출 이력을 각각 독립적인 축으로 놓아야 한다.

미니 구현은 이 중 `keepDefaultValues`와 `keepValues`만 제공한다. 원본 [`src/logic/createFormControl.ts` L2082-L2256](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L2082-L2256)는 keepDirtyValues, keepErrors, keepTouched, 제출 관련 keep 옵션과 refs 유지, 배열 subject 알림까지 처리한다. 옵션이 많다는 사실보다 각 옵션이 어느 저장 공간을 보존하는지 표로 정리하는 것이 도움이 된다.

## resetField는 작은 reset 이상의 조건을 가진다

필드 하나를 되돌릴 때도 값만 쓰면 충분하지 않다. 해당 필드의 touched와 error를 지울지, 기본값을 새로 설정할지, 폼 전체 dirty를 다시 계산할지 결정해야 한다. 같은 폼의 다른 필드는 그대로 유지해야 한다.

원본 [`src/logic/createFormControl.ts` L2043-L2079](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/createFormControl.ts#L2043-L2079)는 등록된 필드인지 먼저 확인한다. `defaultValue` 옵션이 있으면 그 값을 현재값과 기본값 양쪽에 반영하고, keep 옵션에 따라 touched, dirty, error를 정리한다.

미니 구현도 등록된 필드에만 적용한다. 값은 `get(defaultValues, name)`으로 되돌리고 `syncRefs(name)`으로 DOM을 맞춘다. errors와 touched를 지울 때는 3장의 `unset`을 사용하므로 빈 부모까지 정리된다. 전체 dirty는 다시 계산한다.

이 과정은 상태와 화면이 함께 바뀌어야 한다. 저장소만 초기화하면 비제어 input에는 이전 문자열이 남고, DOM만 바꾸면 제출할 값은 이전 상태로 남는다. `core.test.tsx`의 resetField 테스트는 input.value, 기본값, dirty, touched, errors를 함께 검사한다. 여러 단언이지만 하나의 계약인 “필드 초기화의 일관성”을 확인한다.

## 비동기 검증과 reset의 경계

사용자가 값을 수정해 검증이 시작된 뒤 reset을 누를 수 있다. 이전 값의 검증 결과가 늦게 도착해 새 폼에 오류를 붙이면 안 된다. 원본에는 `_resetCallId`가 있고 검증 전후에 이 번호를 비교하는 경로가 있다. reset은 값만 바꾸는 동작이 아니라 이전 비동기 작업의 의미를 무효화하는 경계가 된다.

미니 구현은 `revision`과 `validationRun`을 증가시켜 이전 결과를 버린다. 테스트에서는 검증 프로미스를 먼저 만들고, reset을 실행한 뒤 그 프로미스를 오류로 완료한다. 최종 errors가 비어 있고 validating도 false인지 확인한다. 임의의 지연 시간을 넣지 않아도 순서를 정확하게 재현할 수 있다.

이 단순한 실행 번호는 폼 전체를 단위로 한다. 원본의 여러 필드 검증을 독립적으로 관리하는 모든 조합을 대신하지 않는다. 뒤의 리졸버 장에서 다시 보겠지만, 비동기 결과를 저장할 권한은 “완료했다”는 사실만으로 주어지지 않는다. 그 결과가 여전히 현재 입력에 해당하는지 확인해야 한다.

## 테스트로 기준선을 읽는다

`core.test.tsx`의 원본 비교 테스트는 `Ada → Grace → Ada` 순으로 `setValue(..., { shouldDirty: true })`를 실행한다. 공개 `useForm`과 미니 코어의 현재값과 `isDirty`가 일치하는지 확인한다. 이어 새 값으로 reset하여 새 기준을 받아들이는 동작을 비교한다.

원본의 [`src/__tests__/useForm/reset.test.tsx` L198-L218](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/__tests__/useForm/reset.test.tsx#L198-L218)는 keepValues 이후 dirtyFields와 isDirty의 동기화를 검사한다. reset의 옵션 조합에서는 값이 남는지뿐 아니라 비교 상태가 그 값과 일관되는지도 확인해야 한다.

깊은 비교 테스트는 Date가 새 객체로 복제되지만 같게 비교되는지, NaN이 같은 값으로 취급되는지, 다른 File 인스턴스는 같지 않은지 검사한다. 평범한 문자열 하나만 테스트하면 복제 정책의 중요한 선택을 놓친다.

## 편집 화면의 기준선 변경을 표로 추적한다

서버에서 받은 이름이 Ada이고 사용자가 Grace로 바꾼 편집 화면을 생각해 보자. 저장 성공 전에는 defaultValues가 Ada, values가 Grace이므로 수정 상태다. 저장 성공 응답이 Grace를 확정하면 그 응답을 새로운 기준으로 삼을 수 있다. 이때 reset을 사용하면 값과 기준이 Grace로 맞춰진다.

그 뒤 사용자가 Ada를 입력하면 과거의 최초값으로 돌아간 것이지만 새로운 기준 Grace와는 다르다. 따라서 dirty는 true다. “원래 값”이라는 표현이 최초 마운트 값을 뜻하는지, 마지막 저장 성공 값을 뜻하는지 제품에서 정해야 한다. 폼 코어는 현재 보관하는 defaultValues를 기준으로 판단한다.

서버 데이터가 다시 도착했는데 사용자가 이미 수정한 경우는 더 어렵다. 무조건 reset하면 사용자의 수정이 사라질 수 있다. 반대로 현재값만 유지하면 새 서버 기준과 현재값의 차이를 어떻게 보여 줄지 결정해야 한다. 원본의 다양한 keep 옵션은 이런 축을 조합하기 위한 도구지만, 옵션을 선택하기 전에 원하는 결과 표를 먼저 적는 편이 좋다.

| 상황 | 현재값 | 기준값 | 해석 |
| --- | --- | --- | --- |
| 처음 로드 | Ada | Ada | 수정 없음 |
| 사용자 편집 | Grace | Ada | 미저장 변경 |
| 저장 성공 후 새 기준 | Grace | Grace | 저장 완료 상태 |
| 최초 이름을 다시 입력 | Ada | Grace | 새 기준에 대한 변경 |

이 표에서 touched를 별도 열로 추가해 보면 dirty와 다른 의미가 드러난다. 저장 성공 이후 touched를 지울지 유지할지는 또 다른 정책이다. 값의 기준선을 바꾼다고 사용자의 상호작용 이력을 반드시 같은 방식으로 처리해야 하는 것은 아니다.

## isDirty와 dirtyFields가 다른 질문인 사례

값 전체의 동등성은 모든 등록 필드의 이벤트 표시를 합한 것과 같지 않을 수 있다. 프로그램이 등록되지 않은 경로에 값을 쓰거나, 부모 객체를 한 번에 교체하거나, 기준값에만 있던 속성이 사라지는 경우를 생각해 보자. 전체 값 구조는 달라졌지만 단일 input의 change 이벤트만으로는 모든 차이를 설명하기 어렵다.

미니는 전체 dirtyTree를 다시 만들어 이런 관계를 단순하게 유지한다. 원본은 필드 단위 갱신과 전체 재계산을 조합하므로 코드에서 stale 상태와 재동기화 분기가 나타난다. 이를 불필요한 복잡함으로 보기보다 두 질문의 결과를 일관되게 유지하기 위한 작업으로 읽는다.

배열 순서 변경도 좋은 예다. 각 행의 내용은 같아도 배열 순서가 기준과 다르면 전체 폼은 수정된 상태다. 행 자체의 상호작용 이력은 이동을 따라갈 수 있지만 기준 배열과 비교한 dirty는 새 위치의 값을 비교해야 한다. 마지막 장에서 touched는 이동시키고 dirty는 다시 계산하는 미니 정책이 이 차이에서 나온다.

사용자가 isDirty를 저장 버튼의 활성 조건으로 사용할지, dirtyFields로 부분 업데이트 payload를 만들지는 별도의 결정이다. dirtyFields 트리만으로 서버의 수정 API가 요구하는 삭제·배열 교체 의미까지 자동으로 알 수 있는 것은 아니다. 폼 상태와 서버 패치 형식을 같은 데이터라고 가정하지 않는다.

## 복제 정책을 결정할 때 묻는 질문

어떤 값을 복제할지 판단할 때 먼저 그 값의 소유자가 누구인지 묻는다. 일반 객체의 중첩 문자열은 코어가 독립적으로 보관해야 한다. 반면 File 객체를 새로운 일반 객체로 복사하면 실제 파일의 기능과 정체성이 사라진다. “깊게 복제한다”는 한 문장보다 종류별 소유권이 중요하다.

다음으로 동등성 비교가 어떤 의미를 가질지 묻는다. Date는 서로 다른 인스턴스여도 같은 시점을 나타낼 수 있다. File은 이름과 크기만 같다고 같은 파일 내용이라고 결론 내릴 수 없다. 사용자 클래스는 내부 비열거 상태를 가질 수 있다. 키를 재귀적으로 비교하는 알고리즘이 모든 객체의 의미를 이해하지는 못한다.

마지막으로 폼이 그 종류를 정말 지원해야 하는지 묻는다. 복잡한 클래스 전체를 폼 값으로 넣는 대신 편집에 필요한 식별자와 원시값만 모델링할 수 있다. 지원하지 않는 입력을 처리하기 위한 범용 복제기를 계속 키우기보다, 폼 데이터의 경계를 작게 정하면 검증과 제출도 쉬워진다.

## 특별한 값의 비교가 reset에 미치는 영향

NaN은 숫자 변환에서 실제로 생길 수 있는 폼 값이다. 일반적인 `NaN === NaN`은 false이지만 깊은 비교가 Object.is를 사용하면 같은 NaN 상태를 동등하게 다룰 수 있다. 이 선택이 없으면 빈 숫자 입력을 반복해서 비교할 때 계속 다른 값처럼 보일 수 있다.

Date도 참조 비교만으로는 부족하다. 같은 시점을 가진 새 Date 객체를 reset으로 받았다고 항상 dirty가 되어서는 곤란할 수 있다. 반대로 서로 다른 File은 enumerable key가 없다는 이유만으로 같다고 판정해서는 안 된다. 값의 종류에 따른 비교 정책이 폼의 수정 상태에 직접 영향을 준다.

원본의 깊은 비교는 비어 있지 않은 희소 배열과 숫자 문자열 키를 가진 객체를 구조적으로 같게 보는 테스트도 가진다. 따라서 “배열과 객체는 언제나 다른 타입이므로 무조건 다르다”라는 범용 설명으로 원본을 대체할 수 없다. 빈 배열과 빈 객체를 구분하는 분기와, 실제 키를 비교하는 분기를 나누어 읽어야 한다.

미니의 지원 범위에서는 일반 객체와 배열, 날짜, 파일을 중심으로 비교 정책을 검증한다. 사용자 클래스의 의미까지 자동으로 이해하는 동등성 함수를 목표로 하지 않는다. 그런 객체를 값으로 사용하려면 무엇을 편집하고 어떤 상태를 동일하다고 볼지 데이터 모델에서 먼저 정해야 한다.

reset 테스트를 작성할 때는 문자열 결과만 확인하지 말고 기준값의 참조와 특별한 값의 의미도 확인한다. 기본값 객체를 호출자가 나중에 수정했을 때 코어 기준이 바뀌지 않는지, Date가 의미를 유지하는지, 파일 참조를 억지로 일반 객체로 바꾸지 않는지 같은 관찰이 필요한 이유다.

## 원본과의 차이

- 전체 dirty 트리를 매번 다시 계산하며 원본의 추적 기반 지연 계산과 필드별 갱신 최적화를 생략한다.
- reset 옵션은 두 가지, resetField 옵션은 defaultValue·keepTouched·keepError로 제한한다.
- 비동기 기본값 함수, 외부 values prop의 자동 reset, native form reset 호출은 구현하지 않는다.
- 순환 객체의 깊은 비교는 가능하지만 순환 기본값 복제는 지원하지 않는다.
- 일반 데이터의 ref 키는 비교한다. 오류 객체 ref를 생략하는 원본의 별도 비교 모드는 제공하지 않는다.

## 정리와 연습

기본값은 현재값을 판단하는 기준선이다. dirty는 과거 이벤트 기록이 아니라 기준선과의 차이이며, 언제 다시 계산할지는 별도 정책이다. reset은 값과 기준선을 재설정하고, resetField는 그 책임을 한 경로로 좁힌다.

1. `reset(newValues, { keepDefaultValues: true })` 이후 원래 기준값을 입력하여 dirty가 사라지는지 검사하라. 해답 방향은 기준선이 바뀌지 않았다는 점이다.
2. `setValue`에 shouldDirty를 주지 않은 경우와 준 경우를 비교하라. 해답 방향은 저장값과 추적 상태의 계산 시점을 구분하는 것이다.
3. `{ ref: 'A' }`를 `{ ref: 'B' }`로 바꾸는 테스트를 유지한 채 오류 ref 생략 옵션을 별도로 설계하라. 해답 방향은 데이터와 오류 객체의 비교 정책을 섞지 않는 것이다.
4. resetField에서 keepError를 켜고 값은 정상값으로 되돌려 보라. 해답 방향은 오류 보존 옵션이 자동 재검증과 같은 뜻이 아니라는 점이다.
