# 9장. 중첩 필드 2: 중첩된 상태와 에러

이 장의 질문은 “값이 중첩되어 있을 때 상태도 같은 모양을 가져야 하는가”다. 3장에서는 문자열 주소를 처리했다. 이제 그 주소가 현재값뿐 아니라 dirtyFields, touchedFields, errors를 연결하는 공통 언어임을 확인한다. 특히 오류가 자식 필드가 아니라 부모 객체나 배열 전체에 생겼을 때 어떤 경로로 읽을지 구현한다.

## 값의 트리와 상태의 트리

폼 값이 `user.name`과 `users.0.email`을 가진다면 오류도 그 위치에 대응시키는 편이 읽기 쉽다. UI는 같은 이름을 사용해 현재값과 오류를 찾을 수 있다. 별도의 평면 오류 맵을 유지하면서 매번 경로를 변환하는 코드를 여러 컴포넌트에 복사하지 않아도 된다.

하지만 상태가 값과 완전히 같은 객체라는 뜻은 아니다. 값의 말단에는 문자열이나 숫자가 있고, dirty와 touched의 말단에는 boolean 표시가 있으며, errors의 말단에는 type과 message를 가진 오류가 있다. 존재하지 않는 상태는 해당 가지를 생략할 수도 있다. 모양은 대응하지만 밀도와 말단의 의미가 다르다.

dirty는 기본값과 다른 위치를 나타내고 touched는 상호작용한 위치를 나타낸다. 이름을 고쳤다가 기본값으로 되돌리면 dirty 가지는 사라질 수 있지만 touched는 남는다. 오류는 검증을 다시 실행했을 때 바뀐다. 같은 주소를 공유한다고 같은 시점에 세 트리를 함께 지우면 안 된다.

미니 코어에서 blur는 touched 트리에 `set(..., name, true)`를 수행한다. 변경은 dirtyTree를 계산한다. 검증은 오류가 있으면 set하고 없으면 unset한다. 이 세 경로가 모두 3장의 유틸리티를 사용한다는 점이 중요하다. 경로 파서가 틀리면 값과 상태가 동시에 틀릴 수도 있고, 일부만 다른 파서를 쓰면 값과 오류의 주소가 어긋날 수도 있다.

## dirty 트리를 다시 만드는 최소 알고리즘

기본값과 현재값을 깊게 비교해서 같으면 그 가지 전체는 필요 없다. 다르면 두 값의 키를 합쳐 각 자식을 비교한다. 어느 한쪽에만 있는 키도 검사해야 추가와 삭제를 모두 감지할 수 있다. 한쪽 키만 순회하면 다른 쪽에서 새로 생긴 필드를 놓친다.

`labs/02-react-hook-form/mini/trees.ts`

```ts
export function dirtyTree(defaults: unknown, values: unknown): unknown {
  if (deepEqual(defaults, values)) { return undefined }
  if (!traversable(defaults) && !traversable(values)) { return true }
  const before = traversable(defaults) ? defaults : {}
  const after = traversable(values) ? values : {}
  const result: Record<string, unknown> | unknown[] = Array.isArray(defaults) || Array.isArray(values) ? [] : {}
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    const dirty = dirtyTree(before[key], after[key])
    if (dirty !== undefined) { Reflect.set(result, key, dirty) }
  }
  return Object.keys(result).length ? result : undefined
}
```

undefined는 “이 가지에 남길 수정 표시가 없다”는 내부 신호다. 루트 호출자는 이를 빈 객체로 바꾼다. true는 더 내려가지 않는 말단의 차이다. 배열이 관련되어 있으면 결과도 배열로 만들고, 같아진 인덱스는 건너뛰어 위치를 유지한다.

예를 들어 두 사용자의 이름 중 두 번째만 바뀌면 dirty 배열의 0번은 비어 있고 1번에 `{ name: true }`가 생긴다. 이를 `filter(Boolean)`으로 압축하면 두 번째 사용자의 오류나 dirty 표시가 첫 번째 위치로 이동한다. 상태 배열은 값 배열과 인덱스를 맞추기 위해 비어 있는 자리를 유지해야 한다.

미니의 traversable은 배열과 일반 객체만 대상으로 한다. Date나 File은 말단 값으로 비교한다. 함수가 들어 있는 객체나 등록된 배열 필드를 원본처럼 모두 구분하지는 않는다. 단순한 데이터 트리를 학습 계약으로 삼는다.

## 이 기준 버전의 getDirtyFields는 false 잎을 남기지 않는다

원본 [`src/logic/getDirtyFields.ts` L17-L29](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getDirtyFields.ts#L17-L29)의 `clearDirtyField`를 먼저 읽는다. 객체에서는 키를 삭제하고, 배열에서는 undefined를 대입한다. 같은 값이 된 필드에 false를 계속 저장하는 모델이 아니다.

[`L58-L109`](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getDirtyFields.ts#L58-L109)의 본체는 현재값에서 dirty 후보를 표시한 뒤 기본값과 비교하여 같은 부분을 지우고, 빈 컨테이너도 정리한다. “깊은 비교 결과를 각 키에 boolean으로 넣는다”라는 설명만으로는 가지 정리 정책이 빠진다.

원본 테스트 [`src/__tests__/logic/getDirtyFields.test.ts` L5-L117](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/__tests__/logic/getDirtyFields.test.ts#L5-L117)는 같아진 객체 가지가 없어지고, 배열에는 undefined 자리가 남는 결과를 확인한다. 기준 버전의 실제 테스트를 읽으면 예전 동작을 기억으로 섞는 일을 피할 수 있다.

미니 테스트도 같은 입력을 원본 getDirtyFields와 dirtyTree에 넣는다. 둘 다 일반 객체와 객체 배열의 같아진 잎을 제거하는지 확인한다. 희소 배열과 명시적 undefined의 세부 속성 존재 차이까지 완전히 같은 구현을 목표로 하지는 않는다. UI가 관찰하는 위치별 상태 의미를 비교한다.

## 등록된 배열은 하나의 말단일 수 있다

배열이라고 해서 항상 인덱스별로 내려가야 하는 것은 아니다. 체크박스 그룹이 문자열 배열 하나를 필드값으로 가지는 경우를 생각해 보자. 그 배열 전체가 하나의 등록된 필드라면 “이 필드가 바뀌었다”라는 true 하나가 더 적합할 수 있다.

원본 [`getDirtyFields.ts` L9-L15](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getDirtyFields.ts#L9-L15)와 [`L40-L51`](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/getDirtyFields.ts#L40-L51)는 `_f`가 있는 등록된 말단인지 확인한다. 단순한 값 구조만 보고 순회하지 않고 등록 정보도 참고한다.

이 지점은 “상태가 값의 모양을 따른다”는 문장의 한계다. 값의 모양뿐 아니라 무엇을 하나의 필드로 등록했는지도 상태의 말단 경계를 결정할 수 있다. 미니 dirtyTree는 등록 정보를 받지 않으므로 모든 배열을 요소 단위로 내려간다. 이 차이를 숨기지 않고 명시해야 체크박스 그룹과 필드 배열을 혼동하지 않는다.

필드 배열은 여러 행과 여러 입력의 모음이고, 배열값 필드는 하나의 입력 계약이 배열을 반환하는 경우다. 둘 다 JavaScript 배열이지만 등록과 UI의 단위는 다르다. 마지막 장의 useFieldArray를 이해하기 전에 이 구분을 잡아 둔다.

## 정확한 경로에 오류가 없을 때

리졸버는 입력 하나가 아니라 부모 객체 전체의 관계를 검사할 수 있다. `address.street`와 `address.city`를 함께 검사한 오류가 `address`에 붙을 수 있다. UI는 street 필드를 수정했는데 정확한 `address.street` 위치에는 오류가 없다는 이유로 관련 오류를 놓칠 수 있다.

원본 [`src/logic/schemaErrorLookup.ts` L4-L52](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/schemaErrorLookup.ts#L4-L52)는 정확한 이름에서 먼저 찾고, 필요하면 경로를 한 조각씩 줄이며 부모를 확인한다. 결과에는 오류뿐 아니라 오류를 찾은 이름도 포함한다. 이름이 바뀔 수 있다는 것이 핵심이다.

오류 객체만 반환하면 나중에 무엇을 지워야 할지 알 수 없다. 사용자가 값을 수정해서 부모 오류가 해소되었을 때 원래 자식 이름만 unset하면 부모 오류가 그대로 남는다. 그래서 이전 오류의 실제 경로와 새 오류의 실제 경로를 함께 추적해야 한다.

미니 코어의 resolver 분기는 이전 errors에서 lookupError를 호출하고, 새 결과에서도 호출한다. 이전 경로를 지운 뒤 새 오류가 있으면 새 경로에 넣는다. `resolver.test.ts`는 `user.name`을 검증했는데 오류는 `user`에 생긴 상황을 만든다. 이름을 고친 뒤 다시 검증하면 부모 오류까지 사라져야 한다.

## 작은 부모 경로 탐색기

`labs/02-react-hook-form/mini/trees.ts`

```ts
export function lookupError(errors: Record<string, unknown>, name: string): { name: string; error?: unknown } {
  const parts = name.split('.')
  while (parts.length) {
    const currentName = parts.join('.')
    const error = get(errors, currentName)
    if (error && typeof error === 'object') {
      if ('type' in error || (currentName === name && 'message' in error)) {
        return { name: currentName, error }
      }
      if ('root' in error && error.root && typeof error.root === 'object' && 'type' in error.root) {
        return { name: `${currentName}.root`, error: error.root }
      }
    }
    parts.pop()
  }
  return { name }
}
```

이 구현은 정확한 필드의 오류부터 부모의 type 오류, 배열 root 오류를 찾는 흐름을 보여 준다. 오류를 못 찾으면 요청받은 name만 돌려준다. 임의의 기본 오류 객체를 만들어 실패처럼 보이게 하지 않는다.

원본에는 더 중요한 중단 조건이 있다. 탐색 중 등록된 비배열 필드 경계를 만나면 원래 이름을 반환하고 부모로 계속 올라가지 않는 분기다. 모든 자식이 가장 가까운 아무 부모 오류를 무조건 공유하면 서로 다른 등록 단위의 오류가 섞일 수 있기 때문이다.

미니는 등록 트리를 받지 않으므로 이 경계를 구현하지 않는다. `lookupError`의 비교 테스트도 `_fields`가 빈 객체인 원본과 비교한다. 테스트가 증명하지 않은 등록 경계까지 동일하다고 주장하지 않는다. 같은 이름의 함수라도 입력 계약이 다르면 동등성 범위도 달라진다.

원본은 정확한 경로의 결과가 배열이면 그 배열 자체를 반환하는 분기도 갖는다. 미니는 type이나 root가 있는 오류 객체 중심으로 탐색한다. UI가 배열 오류 전체를 직접 읽는 경우에는 이 차이를 고려해야 한다.

## 배열의 root는 0번 요소가 아니다

사용자 목록에 최소 두 명이 있어야 한다는 오류는 특정 사용자의 이름 오류와 다르다. 첫 번째 사용자 오류로 억지로 넣으면 첫 행을 삭제했을 때 오류 의미가 바뀌고, 오류가 있는 행을 찾는 로직도 잘못 동작할 수 있다. 배열 전체 오류에는 별도 root 위치가 필요하다.

원본 schemaErrorLookup은 부모 경로의 `root.type`을 확인하면 `${fieldName}.root`를 반환한다. 따라서 `users.0.name`에서 올라가 `users.root`를 찾을 수 있다. 8장의 공식 resolver 비교 테스트에서는 원소 오류와 root 오류가 동시에 존재하는 상황을 확인했다.

여기서 root는 JavaScript 배열의 일반 원소 인덱스가 아니라 별도 속성일 수 있다. 배열의 length나 truthy 원소만 검사하면 root가 있는 배열을 비었다고 판단하기 쉽다. 상태 정리 함수가 값 배열을 정리하는 일반 함수와 다른 이유다.

원본 [`src/logic/unsetEmptyArray.ts` L5-L11](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/unsetEmptyArray.ts#L5-L11)는 compact된 원소가 없는 것에 더해 root도 없는지 확인한 뒤 unset한다. `!compact(array).length` 하나만으로 지우지 않는다.

실습 `paths.test.ts`는 원소는 없는 배열에 root 오류를 붙이고 원본 unsetEmptyArray를 호출한다. root가 살아 있어야 한다. 이것은 미니의 자체 구현을 비교하는 테스트가 아니라, 본문에서 설명한 원본의 중요한 정리 계약을 직접 실행해 보는 소스 읽기 테스트다.

## 오류 트리의 빈 가지가 왜 중요한가

전체 제출 검증에서 errors의 루트 키 수로 성공 여부를 판단하는 구현을 생각해 보자. 오류를 해소한 뒤 `{ user: {} }`가 남아 있으면 아직 오류가 있다고 판단할 수 있다. 반대로 root 오류가 있는 배열을 지워 버리면 실제 실패를 성공으로 판단할 수 있다.

따라서 빈 가지 정리는 단순한 메모리 절약이나 출력 미관 문제가 아니다. 오류의 존재 판단에 영향을 주는 의미 있는 동작이다. 3장의 unset이 빈 부모를 지우는 이유와 이 장의 unsetEmptyArray가 root를 보존하는 이유를 함께 이해해야 한다.

dirty 트리도 비슷하다. true 잎이 하나도 없는데 빈 객체만 남으면 “어떤 필드가 바뀌었다”는 화면의 조건이 잘못 켜질 수 있다. 하지만 dirty와 errors를 같은 함수로 무조건 정리하면 오류 객체의 type/message/root 구조를 놓친다. 공유할 것은 경로 이동과 컨테이너 정리의 기본 도구이며, 각 상태의 말단 의미는 별도로 유지해야 한다.

## 상태를 보존하면서 배열을 이동한다

마지막 장의 배열 연산을 미리 생각해 보자. 사용자의 두 번째 행이 touched이고 세 번째 행에 오류가 있는 상태에서 첫 행을 삭제하면, 값뿐 아니라 touched와 errors의 위치도 함께 옮겨야 한다. 일반 unset이 구멍을 남기는 정책과 실제 행 삭제가 인덱스를 당기는 정책은 다르다.

미니 `replaceArray`는 행의 이전 인덱스를 origins로 받아 값과 ID, errors, touched를 같은 순서로 재배치한다. dirty는 기본값과 비교하여 다시 계산한다. 현재 행의 상호작용 이력과 기준값에 대한 차이를 같은 방식으로 이동시키지 않는다는 점이 중요하다.

이 장에서 상태 트리를 값과 같은 주소 체계로 만든 덕분에 이런 재배치가 가능해진다. 각 상태가 제멋대로 다른 이름 규칙을 사용했다면 배열 이동마다 여러 변환 코드를 추가해야 했을 것이다. 주소 체계의 통일은 뒤 기능의 복잡도를 줄인다.

## 같은 사용자 행동을 세 상태 트리에 그린다

기본값이 `{ user: { name: 'Ada' } }`인 폼을 놓고 사용자가 이름을 비우고 blur한 뒤 다시 Ada를 입력한다고 하자. 이름을 비운 직후 dirty에는 user.name이 true로 표시된다. touched는 아직 비어 있을 수 있고, 검증 시점에 따라 errors도 아직 비어 있을 수 있다.

blur가 발생하면 touched.user.name이 true가 된다. onBlur나 onTouched 정책이면 검증이 실행되어 required 오류가 같은 경로에 들어간다. 이제 세 트리 모두 user.name 경로를 가지지만 각 말단은 서로 다른 의미를 가진다.

다시 Ada를 입력하면 dirty 가지는 사라진다. touched는 상호작용 이력이므로 유지된다. 오류가 사라지는지는 그 change에서 검증을 실행했는지에 달려 있다. onBlur 정책이라면 다음 blur 전까지 이전 오류 표시가 남을 수 있다. 값이 정상으로 돌아왔다는 사실과 오류 상태가 재계산되었다는 사실을 구분해야 한다.

이 사례는 왜 상태 트리를 하나의 `{ changed: true }` 객체로 합치면 안 되는지 보여 준다. 같은 주소를 공유하되 서로 다른 전이 규칙을 가진다. 경로 처리의 공통화는 상태 의미의 통합이 아니라, 주소 해석의 중복 제거다.

## 부모 오류를 지울 때의 순서

이전 오류가 user에 있고 요청 이름은 user.name이라고 하자. 새 스키마 결과에 오류가 없다면 정확한 요청 이름만 unset해서는 user 오류가 지워지지 않는다. 이전 lookup 결과의 name을 사용해야 한다.

새 결과에 user.name 오류가 생겼다면 상황이 더 복잡하다. 이전 부모 오류를 먼저 지우고 새 자식 오류를 넣어야 부모 오류 객체와 자식 컨테이너가 어색하게 섞이지 않는다. 미니는 이 순서로 처리한다. 실제 스키마가 부모와 자식 오류를 동시에 반환하는 경우의 완전한 병합은 공식 리졸버의 별도 책임으로 남긴다.

오류를 지운 뒤 새 오류를 넣는 중간 순간에 알림을 보내면 화면이 잠깐 성공 상태를 볼 수 있다. 미니는 임시 errors 복사본에서 두 작업을 끝낸 뒤 한 번 publish한다. 값 변경과 오류 계산을 분리했더라도 하나의 오류 반영 작업 안에서는 일관된 결과를 알리는 편이 이해하기 쉽다.

이 방식은 코어의 원본 state.errors를 직접 단계별로 수정하지 않는 이유이기도 하다. 구독자가 읽는 상태는 마지막 publish까지 이전 버전이고, publish 이후에는 완성된 새 버전이다. 임시 계산 객체와 공개 상태 객체를 나누면 중간 상태 노출을 줄일 수 있다.

## 값 구조를 그대로 복사하지 않는 이유

값 전체를 복제한 뒤 모든 말단을 false로 바꾸면 초기 dirty 트리를 만들 수 있다. 그러나 이 모델에서는 값이 많은 큰 폼에 아직 변경되지 않은 표시까지 모두 저장한다. 또한 UI가 키 존재만 보고 변경 여부를 판단하면 false 가지를 잘못 해석할 수 있다.

희소한 상태 트리는 “표시가 있는 곳만 의미가 있다”는 계약을 만든다. 하지만 배열에서는 위치 보존 때문에 빈 자리를 유지해야 한다. 객체 키 삭제와 배열 인덱스 보존이 함께 등장하는 이유다. 일반 객체와 배열을 모두 filter로 정리하면 이 계약이 깨진다.

errors에는 false가 아니라 오류 객체가 들어가며 root 같은 추가 속성도 있다. touched에는 기본값과의 비교가 필요 없다. 그러므로 상태마다 같은 트리 도구를 사용하더라도 생성과 정리 기준은 달라진다. 유틸리티를 공유한다는 이유로 하나의 범용 “모든 상태 정리 함수”를 만드는 것은 오히려 의미를 가릴 수 있다.

중첩 UI를 디버깅할 때는 전체 JSON만 보지 말고 문제가 난 이름을 세 트리에 각각 get해 본다. 값이 무엇인지, dirty가 있는지, touched가 있는지, 오류 lookup이 어떤 실제 이름을 반환하는지 순서대로 보면 주소 오류와 정책 오류를 분리할 수 있다.

## dirty 트리가 표현하지 않는 정보를 찾는다

dirty 트리는 현재값과 기준값의 차이를 표시하지만 그 차이가 어떤 사용자 행동에서 생겼는지는 기록하지 않는다. 값이 추가되었는지, 입력을 지웠는지, 부모 객체가 교체되었는지 같은 사건은 같은 최종 트리로 나타날 수 있다. 따라서 변경 이력이나 되돌리기 로그가 필요하면 별도의 사건 기록이 필요하다.

또한 빈 객체 같은 구조적 차이를 어떻게 표시할지 정책이 필요하다. 미니 dirtyTree는 남길 잎이 없는 컨테이너를 정리하므로 전체 deepEqual 결과와 트리의 표시가 모든 임의 객체에서 완벽한 역관계가 되는 것은 아니다. 폼 전체의 isDirty를 dirtyFields 키 개수만으로 대체하지 않는 이유다.

원본 역시 등록 정보와 값의 종류에 따라 순회 경계를 정한다. 배열값 필드와 필드 배열이 다른 말단을 만들 수 있다는 점을 기억하면 dirtyFields를 데이터 전체의 범용 diff 형식으로 사용하지 않게 된다. 서버 패치나 감사 로그는 폼 상태와 다른 계약을 요구할 수 있다.

실습에서는 일반적인 객체 필드와 객체 배열의 잎 차이를 다룬다. 지원 범위 밖의 데이터 모델을 추가하려면 먼저 원하는 dirty 모양을 예제로 정하고 원본 동작과 비교한다. 결과가 다르면 구현을 무조건 원본처럼 만들지, 의도적 축소로 남길지 명시적으로 선택해야 한다.

## 오류 탐색의 반환 이름을 화면에서도 사용한다

lookupError가 user.name 대신 user를 반환했다면 UI는 그 오류가 필드 하나가 아니라 부모 관계에 속한다는 정보를 얻을 수 있다. 모든 자식 옆에 같은 메시지를 반복할지, 부모 그룹 아래 한 번만 표시할지 결정할 수 있다. 오류 객체만 받는 API보다 반환 이름이 있는 API가 이런 선택에 유용하다.

다만 자동으로 부모 오류를 찾는다고 모든 필드에 동일한 메시지를 표시하는 것이 정답은 아니다. 등록 경계와 화면 구조에 따라 어떤 입력이 그 오류를 대표할지 다를 수 있다. 미니의 탐색기는 위치를 찾을 뿐 표시 정책까지 결정하지 않는다.

테스트에서는 부모 오류를 찾는 사례와 배열 root를 찾는 사례를 분리한다. 전자는 관계 오류의 경로 축약을 확인하고 후자는 배열 컨테이너의 별도 오류 속성을 확인한다. 두 결과 모두 부모 쪽에서 나왔다고 하나의 모호한 “중첩 오류가 된다” 단언으로 합치지 않는다.

이 정보는 오류 해소에도 사용된다. 화면이 표시하는 경로와 코어가 지우는 경로가 다르면 메시지가 남거나 잘못 사라질 수 있다. 조회 결과의 name을 보존하는 작은 설계가 조회, 표시, 삭제를 같은 오류 단위로 연결한다.

## 원본과의 차이

- dirtyTree는 등록된 배열 말단과 함수가 포함된 객체에 대한 원본의 세부 순회 정책을 생략한다.
- lookupError는 부모와 root를 찾지만 등록 필드 경계에서 멈추는 원본 조건은 구현하지 않는다.
- 정확한 경로의 배열 오류 전체를 반환하는 원본 분기를 그대로 제공하지 않는다.
- 미니 리졸버는 부모·자식 오류가 겹칠 때 공식 리졸버의 모든 병합 정책을 재현하지 않는다.
- unsetEmptyArray는 고정 소스 비교 대상으로 테스트하며, 미니 상태 정리는 지원하는 트리 형태에 맞춰 수행한다.

## 정리와 연습

중첩 상태는 값과 같은 주소를 공유하지만 다른 의미를 가진다. dirty는 같아진 가지를 지우고, touched는 상호작용 이력을 남기며, errors는 부모와 배열 root까지 고려한다. 오류를 찾은 실제 이름을 함께 돌려주는 설계는 이후 오류를 정확히 지우기 위해 필요하다.

1. 두 번째 배열 원소만 dirty인 결과를 JSON으로 출력해 보고 실제 배열의 own key와 비교하라. 해답 방향은 희소 배열과 직렬화 표현이 같지 않을 수 있다는 점이다.
2. 부모 오류가 자식 검증으로 해소되는 테스트에서 이전 오류 이름을 쓰지 않도록 코드를 바꾸어 실패를 관찰하라. 해답 방향은 요청 경로와 오류 경로의 차이다.
3. lookupError에 등록 경계 정보를 전달하는 확장을 설계하라. 해답 방향은 원본의 `_fields`와 미니의 평면 Map 차이를 먼저 해결하는 것이다.
4. 배열 root 오류만 남아 있는 상태를 비었다고 처리하는 버그를 재현하라. 해답 방향은 원소 수와 오류 존재를 분리하는 것이다.
