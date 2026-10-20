# 12장. 같은 값을 보는데 다른 곳이 다시 그려집니다

이름을 읽는 코드를 `watch('name')`에서 `useWatch({ name: 'name' })`로 옮겼을 뿐인데, 폼 부모의 렌더 횟수가 달라집니다. 처음에는 두 함수가 서로 다른 저장소를 사용하는 것은 아닌지 의심할 만합니다. 실제로 값은 같은 코어에 있습니다. 다른 것은 값을 읽은 뒤 누가 리액트 상태를 갱신하는지입니다.

이번 장에서는 단발 읽기, 루트 watch, 지역 useWatch를 구분합니다. 이름이 하나인지 여러 개인지, 전체 값인지에 따라 결과를 만드는 `generateWatchOutput`도 읽습니다. 특히 기준 버전의 exact는 단순한 문자열 동등성보다 넓은 조건을 갖습니다. 부모 객체 교체가 자식 구독에 어떤 의미인지 소스와 테스트로 확인하겠습니다.

## 한 번 읽는 것과 계속 보는 것은 다릅니다

`getValues`는 호출 시점의 값을 읽습니다. 이 호출만으로 이름을 watch 집합에 추가하거나 리액트 상태를 만들지는 않습니다. 이벤트에서 제출 전 값을 확인하거나 다른 계산의 입력을 얻는 데 쓸 수 있지만, JSX에 반환값을 적었다고 자동으로 계속 갱신되는 것은 아닙니다.

`watch`는 읽기와 관찰 등록을 함께 할 수 있습니다. 문자열이나 이름 배열을 전달하면 코어의 전역 watch 관심에 이름을 남깁니다. 이후 관련 값이 바뀌면 `useForm` 루트에 필요한 알림이 이어질 수 있습니다. 호출 문법은 평범한 읽기처럼 보여도 지속되는 관심을 기록합니다.

`useWatch`는 훅 자신이 리액트 상태와 구독을 가집니다. 작은 자식 컴포넌트가 control을 받아 필요한 값만 관찰할 수 있습니다. 값의 저장 위치를 옮기지 않고, 값 변화에 반응하는 화면 상태의 위치를 옮깁니다. 이전 장의 `useFormState`와 같은 분리 원리를 값 구독에 적용합니다.

따라서 세 API를 성능 순위처럼 외우는 것은 도움이 되지 않습니다. 한 번만 읽을 것인지, 루트의 조건부 화면을 바꿀 것인지, 작은 표시 영역만 바꿀 것인지에 따라 적절한 구독 소유자가 달라집니다. 같은 데이터도 누가 언제 필요로 하는지 먼저 정해야 합니다.

## generateWatchOutput은 읽기와 이름 기록을 나눕니다

```ts
// =======================
// 예제 12.1: 이름 한 개·목록·전체 값의 출력 (src/logic/generateWatchOutput.ts 5~29행)
// =======================
export default <T>(
  names: string | string[] | undefined,
  _names: Names,
  formValues?: FieldValues,
  isGlobal?: boolean,
  defaultValue?: DeepPartial<T> | unknown,
) => {
  if (isString(names)) {
    isGlobal && _names.watch.add(names);
    return get(formValues, names, defaultValue);
  }

  if (Array.isArray(names)) {
    return names.map(
      (fieldName) => (
        isGlobal && _names.watch.add(fieldName),
        get(formValues, fieldName, get(defaultValue, fieldName))
      ),
    );
  }

  isGlobal && (_names.watchAll = true);

  return formValues;
};
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/generateWatchOutput.ts#L5-L29)

문자열이면 해당 경로의 값 하나를 반환합니다. 이름 배열이면 각 이름의 값을 같은 순서로 모읍니다. 이름이 없으면 전체 값을 반환합니다. 앞 장에서 읽은 `FieldPathValues`의 튜플 타입은 이 이름 목록과 출력 순서의 관계를 타입으로 표현한 것입니다.

전역 호출일 때만 `_names.watch`에 이름을 추가합니다. 이름이 없는 전역 호출은 `watchAll`을 켭니다. 같은 함수가 값을 만드는 역할을 재사용하면서도, 루트 watch와 지역 useWatch의 관심 등록을 구분합니다. useWatch는 자기 구독을 따로 설치하므로 여기서 루트의 watch 집합을 넓힐 필요가 없습니다.

기본값 처리도 이름 형태에 따라 다릅니다. 단일 이름은 전달받은 defaultValue를 바로 fallback으로 사용합니다. 여러 이름에서는 기본값 객체의 각 경로를 읽습니다. 이름 배열에 값 배열을 같은 위치로 대응시키는 계약이 아니라, 이름 경로로 기본값을 찾는 계약입니다. API의 출력이 배열이라고 기본 입력도 반드시 같은 배열일 것이라 추측하면 안 됩니다.

전체 값 요청에서는 이 함수가 별도의 복제를 하지 않습니다. 어떤 값 객체를 전달할지는 호출한 쪽이 정합니다. 코어의 `_getWatch`는 전체 요청에서 최상위 객체를 펼치는 경로가 있고, useWatch는 알림 payload의 값을 사용할 수 있습니다. 출력 생성과 스냅샷 준비의 책임이 나뉘어 있습니다.

## 초기 렌더에는 아직 등록되지 않은 값도 있습니다

코어의 `_getWatch`는 마운트 여부에 따라 기본값과 현재값을 고릅니다. 첫 렌더에서는 입력 ref가 아직 연결되지 않았을 수 있으므로 기본값이 중요합니다. 기본값도 없고 필드가 아직 값을 공급하지 않았다면 관찰 결과가 undefined일 수 있습니다. 화면을 그리는 순간과 입력 등록이 완료되는 순간을 구분해야 합니다.

명시적인 defaultValue는 이 초기 읽기와 fallback에서 역할을 합니다. 그러나 이것을 매 렌더마다 코어의 현재값을 덮어쓰는 제어 prop으로 보면 안 됩니다. 실제 값 변경은 이벤트나 setValue 같은 경로에서 일어나고, 기본값은 값을 찾지 못한 상황의 기준을 제공합니다.

useWatch는 defaultValue를 ref에 보관합니다. compute는 매 렌더 ref의 current를 갱신하지만 defaultValue에는 같은 대입이 없습니다. 이 소스를 보면 기본값을 바꾸는 prop 갱신이 값 동기화 API와 같은 역할을 하리라고 기대할 수 없습니다. 동적으로 값을 바꾸려면 목적에 맞는 코어 메서드를 사용해야 합니다.

실습에서는 처음부터 기본값을 제공해 구독 결과의 출발점을 명확하게 합니다. 기본값 없는 필드의 초기 undefined를 확인하는 사례는 따로 둘 수 있지만, 렌더 격리 테스트와 한꺼번에 섞으면 초기화 차이가 입력 변화의 효과처럼 보일 수 있습니다. 한 테스트가 검증하는 축을 좁히는 편이 좋습니다.

## 루트 watch의 관심은 isWatched가 읽습니다

```ts
// =======================
// 예제 12.2: 루트 관찰 이름에 포함되는지 판정 (src/logic/isWatched.ts 3~15행)
// =======================
export default (
  name: InternalFieldName,
  _names: Names,
  isBlurEvent?: boolean,
) => {
  if (isBlurEvent) return false;
  if (_names.watchAll || _names.watch.has(name)) return true;
  for (const watchName of _names.watch) {
    if (name.startsWith(watchName) && name.charAt(watchName.length) === '.')
      return true;
  }
  return false;
};
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/isWatched.ts#L3-L15)

blur는 먼저 false를 반환합니다. 값 표시가 바뀌는 사건과 입력을 떠나는 사건을 구분하기 때문입니다. 그다음 전체 watch인지, 정확한 이름을 읽었는지 확인합니다. 마지막으로 관찰한 부모 이름 뒤에 점이 이어지는 자식 경로인지 봅니다.

예를 들어 profile을 watch했다면 profile.name의 변화도 관련이 있습니다. 그러나 profile을 접두 문자열로 포함하는 profileName까지 같은 부모라고 볼 수는 없습니다. 이 함수는 접두 다음 문자가 점인지 확인합니다. 단순한 문자열 접두와 구조적 부모 경로를 구분하는 조건입니다.

이름 하나를 읽는 watch를 호출할 때마다 Set에 같은 이름이 중복해서 쌓이지는 않습니다. 하지만 관찰한 이름을 매 렌더 다시 지우고 정확히 재계산하는 구조도 아닙니다. 루트 watch 집합의 수명은 코어의 초기화와 관심 관리에 연결됩니다. 조건부로 읽는 이름을 바꿀 때 완전한 자동 의존성 해제까지 기대하지 않아야 합니다.

코어는 isWatched 결과를 사용해 루트에 상태 알림을 보낼지 정합니다. 11장에서 본 name만 있는 payload가 통과하는 조건과 이어집니다. 값 구독은 별도의 리액트 저장소를 만들지 않아도 기존 루트 상태 갱신 경로를 깨울 수 있습니다. 이것이 watch 호출이 루트 렌더와 연결되는 이유입니다.

## 콜백 watch는 화면 읽기와 다른 분기입니다

`watch`에 함수를 넘기면 코어는 Subject에 직접 구독을 추가합니다. payload에 values가 있는 경우 콜백을 호출하고, 해제 메서드를 가진 객체를 반환합니다. 이 경로는 문자열 이름을 읽는 전역 watch 경로와 다릅니다. 같은 함수 이름에 여러 호출 형태가 있기 때문에 무엇을 넘겼는지부터 구분해야 합니다.

콜백 구독은 리액트 상태를 자동으로 만드는 API가 아닙니다. 외부 로직이 값 변화를 관찰할 수 있지만, 화면에 반영하려면 별도의 연결이 필요합니다. 반대로 렌더 안에서 값 하나를 얻기 위해 콜백 형태를 쓰는 것은 목적이 다릅니다. 구독 객체의 해제 수명도 호출자가 책임져야 합니다.

이 책의 실습은 명시적인 공개 `subscribe`와 훅 구독을 중심으로 확인합니다. 내부 값 알림이 어떻게 여러 공개 형태와 연결되는지 읽되, 관찰 목적으로 어떤 API를 선택할지와 실제 화면 상태의 소유자를 분명히 합니다. 모든 watch 호출을 “폼을 다시 렌더합니다”라는 한 문장으로 묶지 않습니다.

## 이름 필터의 exact는 조상 변경을 허용합니다

```ts
// =======================
// 예제 12.3: 이름 관계를 비교하는 실제 조건 (src/logic/shouldSubscribeByName.ts 1~8행)
// =======================
const isNameMatch = (
  currentName: string,
  signalName: string,
  exact?: boolean,
) =>
  exact
    ? currentName === signalName || currentName.startsWith(signalName + '.')
    : currentName.startsWith(signalName) || signalName.startsWith(currentName);
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/logic/shouldSubscribeByName.ts#L1-L8)

exact가 켜진 경우에도 두 조건이 있습니다. 이름이 완전히 같거나, 구독 이름이 알림 이름 뒤의 점 경로로 시작하면 맞습니다. 예를 들어 profile.name을 정확하게 구독하더라도 profile 전체가 교체되면 알림을 받아야 합니다. 부모를 null로 바꾸면 자식 값도 없어지기 때문입니다.

반대 방향은 다릅니다. profile을 exact로 구독한 경우 profile.name의 개별 변화는 이 조건에 들어가지 않습니다. 구독 이름이 알림 이름의 자식일 때는 부모 교체를 받고, 구독 이름이 부모일 때 자식 변경을 모두 받는 것은 아닙니다. exact는 이 버전에서 문자열 동등성만 의미하지 않고 조상 교체의 영향까지 포함합니다.

원본 테스트는 이 관계를 명시합니다. data.type 구독은 data 변경을 받고, database는 data 변경과 exact로 맞지 않으며, data.other는 data.type과 형제가 되므로 맞지 않습니다. 이름을 비슷하게 만들어 경계를 확인하는 테스트가 중요한 이유입니다. 흔한 정상 이름만 사용하면 접두 문자열 오류를 놓칠 수 있습니다.

exact가 꺼진 경우는 더 넓습니다. 양방향 `startsWith`를 사용하며 점 경계를 요구하지 않습니다. 따라서 test와 test1처럼 단순 접두 관계인 이름도 관련 알림으로 볼 수 있습니다. 앞의 isWatched와 같은 함수라고 생각하면 안 됩니다. 하나는 루트 watch 관심을 확인하고, 다른 하나는 구독 이름 필터를 수행합니다.

이름이 없거나 알림 이름이 없으면 전체 범위로 통과합니다. reset처럼 특정 이름에 한정되지 않은 변화는 지역 구독자도 새 값을 알아야 합니다. 정확한 이름을 구독했다고 전체 폼 초기화까지 무시하는 것은 아닙니다. 구독 범위는 이름 일치뿐 아니라 사건의 전체성도 고려합니다.

## useWatch는 작은 상태를 자기 위치에 둡니다

```ts
// =======================
// 예제 12.4: 초기 출력과 compute 결과 보관 (src/useWatch.ts 133~151행)
// =======================
  const _defaultValue = React.useRef(defaultValue);
  const _compute = React.useRef(compute);

  const _prevControl = React.useRef(control);
  const _prevName = React.useRef(name);

  _compute.current = compute;

  const getInitialOutput = () => {
    const defaultValue = control._getWatch(
      name as InternalFieldName,
      _defaultValue.current as DeepPartialSkipArrayKey<TFieldValues>,
    );

    return _compute.current ? _compute.current(defaultValue) : defaultValue;
  };

  const [value, updateValue] = React.useState(getInitialOutput);
  const _computeFormValues = React.useRef<unknown>(value);
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useWatch.ts#L133-L151)

초기 출력은 코어의 `_getWatch`로 얻습니다. compute가 있으면 그 결과를 사용하고, 없으면 읽은 값을 그대로 상태로 둡니다. `_computeFormValues`는 마지막 계산 결과를 기억합니다. 한쪽은 리액트에 보여 줄 상태이고 다른 한쪽은 다음 결과와 비교할 기준입니다.

compute를 ref에 보관하고 매 렌더 갱신하는 것은 구독 콜백이 최신 함수를 사용하게 하기 위한 구조입니다. compute 함수 참조가 새로 만들어졌다고 구독을 매번 해제하고 다시 붙이는 비용을 피할 수 있습니다. 다만 함수 변경 자체가 모든 경우 즉시 새 출력 계산을 일으킨다는 의미는 아닙니다. 실제 refresh와 반환 경로를 함께 읽어야 합니다.

useWatch도 control을 직접 받거나 context에서 얻을 수 있습니다. context는 코어를 찾는 통로이고, 값 변화 구독은 이 훅이 별도로 설치합니다. context를 사용했다는 이유만으로 모든 폼 값 변화가 context 값 교체를 통해 전달된다고 생각하면 구조를 잘못 읽게 됩니다.

이런 분리는 큰 폼에서 특히 유용합니다. 부모는 입력 등록과 제출을 담당하고, 작은 미리보기 영역은 필요한 이름만 useWatch로 읽을 수 있습니다. 저장소를 여러 개로 나누지 않고도 업데이트의 화면 경계를 정할 수 있습니다.

## compute는 결과가 같으면 렌더를 건너뜁니다

```ts
// =======================
// 예제 12.5: 읽은 값에서 계산한 결과를 깊게 비교 (src/useWatch.ts 168~192행)
// =======================
  const refreshValue = React.useCallback(
    (values?: TFieldValues) => {
      if (!disabled) {
        const formValues = generateWatchOutput(
          name as InternalFieldName | InternalFieldName[],
          control._names,
          values || control._formValues,
          false,
          _defaultValue.current,
        );

        if (_compute.current) {
          const computedFormValues = _compute.current(formValues);

          if (!deepEqual(computedFormValues, _computeFormValues.current)) {
            updateValue(computedFormValues);
            _computeFormValues.current = computedFormValues;
          }
        } else {
          updateValue(formValues);
        }
      }
    },
    [control._formValues, control._names, disabled, name],
  );
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useWatch.ts#L168-L192)

compute가 있으면 읽은 값을 계산 함수에 넣고, 이전 계산 결과와 `deepEqual`로 비교합니다. 다를 때만 리액트 상태를 갱신합니다. 이름을 세 글자 이상 입력했는지만 보여 주는 화면이라면 세 글자에서 네 글자로 바뀌어도 결과는 true로 같을 수 있습니다. 원본 값은 변했지만 화면에 필요한 의미는 같다는 판단입니다.

compute가 없을 때는 같은 깊은 비교 분기를 거치지 않고 `updateValue(formValues)`를 호출합니다. 이후 리액트의 상태 비교가 적용될 수 있지만, compute 경로와 똑같은 구조적 비교를 약속하는 것은 아닙니다. 두 경우를 모두 “항상 깊은 비교합니다”로 설명하면 실제 비용과 동작이 달라집니다.

계산 결과가 객체인 경우에도 deepEqual이 적용됩니다. 매번 새 객체를 만들더라도 내용이 같으면 갱신을 줄일 수 있습니다. 반면 계산 자체의 비용은 알림을 받은 뒤 이미 지불했습니다. 렌더를 생략하는 장치가 비싼 compute 함수 실행까지 전부 없애는 것은 아닙니다. 선택 구독과 결과 비교는 서로 다른 비용을 줄입니다.

compute는 파생값을 만드는 함수이지 코어 값을 수정하는 장소가 아닙니다. 알림 처리 중 다시 값을 바꾸면 중첩 알림과 계산 순서가 복잡해집니다. 원본의 호출 방식은 입력을 받아 출력값을 비교하는 흐름이므로, 부수 효과 없이 계산하는 편이 그 계약과 잘 맞습니다.

실습은 숫자의 양수 여부나 문자열 길이 조건을 compute로 읽고, 원본 값이 바뀌어도 결과가 같으면 해당 컴포넌트의 렌더 증가분이 0인지 확인합니다. 그다음 조건이 바뀌는 입력을 넣어 화면이 갱신되는지 봅니다. 생략과 반영을 함께 확인해야 오래된 상태를 그대로 두는 잘못된 구현을 잡을 수 있습니다.

## 구독은 values라는 상태 키를 요청합니다

```ts
// =======================
// 예제 12.6: 값 알림 구독과 해제 (src/useWatch.ts 222~237행)
// =======================
    const unsubscribe = control._subscribe({
      name,
      formState: {
        values: true,
      },
      exact,
      callback: (formState) => {
        _refreshValue.current(formState.values);
      },
    });

    return () => {
      unsubscribe();
      snapshot(!disabled, () => _getCurrentOutput.current());
    };
  }, [control, exact, name, disabled, resyncIfNeeded, snapshot]);
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useWatch.ts#L222-L237)

구독 요청의 formState에는 values가 true입니다. 이전 장의 errors나 dirtyFields 관심과 같은 구독 통로를 사용하되, 이번에는 값 payload를 요청합니다. 코어는 값 구독자가 있는지 알아야 필요한 시점에 값을 복제해 알림에 실을 수 있습니다. 구독이 계산과 전달 비용을 결정하는 또 하나의 사례입니다.

콜백은 ref에 저장된 최신 refresh 함수를 호출합니다. 이펙트의 의존성을 줄이면서도 콜백이 오래된 name이나 disabled 상태를 사용하지 않도록 갱신된 함수 참조를 유지합니다. 구독 함수의 정체성과 그 함수가 실행할 최신 동작을 나누어 관리합니다.

정리에서는 구독을 해제하고 스냅샷을 남깁니다. name이나 control이 바뀌면 이전 연결을 계속 듣지 않아야 합니다. 예를 들어 같은 행 컴포넌트가 배열 이동 뒤 다른 인덱스 이름을 받으면, 구독도 새 주소를 따라가야 합니다. 마지막 장에서 위치와 ID를 구분하는 이유가 이 수명과 연결됩니다.

disabled는 refresh 안에서 갱신을 막습니다. 이것이 현재값 자체의 변경을 막는 것은 아닙니다. 코어는 다른 입력과 구독자를 위해 계속 움직일 수 있습니다. 구독자가 잠시 반응하지 않는 상태와 저장소가 비활성화된 상태를 구분해야 합니다.

## 이름을 바꾸면 같은 렌더에서 새 값을 돌려줍니다

훅 상태는 이전 이름의 값을 보관하고 있을 수 있습니다. name prop이 바뀐 직후 이펙트에서만 값을 갱신한다면, 그 렌더에서는 새 이름과 옛 값이 함께 보일 수 있습니다. 제어 입력을 연결하는 `useController`에서는 이런 한 렌더의 불일치도 문제가 됩니다.

```ts
// =======================
// 예제 12.7: 이름·control 교체 시 즉시 반환 여부 (src/useWatch.ts 241~262행)
// =======================
  // If name or control changed for this render, synchronously reflect the
  // latest value so callers (like useController) see the correct value
  // immediately on the same render.

  // Optimize: Check control reference first before expensive deepEqual
  const controlChanged = _prevControl.current !== control;
  const prevName = _prevName.current;

  // `null`/`undefined` are valid watched values, so a boolean flag (rather
  // than a sentinel return value) decides whether to return the freshly
  // computed output instead of the possibly-stale state value.
  const shouldReturnImmediate = React.useMemo(() => {
    if (disabled) {
      return false;
    }

    const nameChanged = !controlChanged && !deepEqual(prevName, name);
    return controlChanged || nameChanged;
  }, [disabled, controlChanged, name, prevName]);

  return shouldReturnImmediate ? getCurrentOutput() : value;
}
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/useWatch.ts#L241-L262)

원본은 이전 control과 name을 비교하고, 달라졌다면 현재 출력으로 바로 반환합니다. 이펙트에서 상태를 맞추는 일과 현재 렌더의 반환값을 맞추는 일을 함께 수행합니다. 구독을 새로 붙일 때까지 기다리지 않고 값의 주소를 즉시 일치시키는 것입니다.

주석은 null과 undefined가 유효한 watched 값이라고 강조합니다. 새 값이 없다는 표식을 null로 사용하면 실제 null을 관찰하는 경우와 구분할 수 없습니다. 그래서 즉시 반환할지를 별도 boolean으로 계산합니다. 값 자체를 제어 흐름의 sentinel로 사용할 때 생기는 모호함을 피한 선택입니다.

control 참조를 먼저 비교해 바뀐 경우에는 이름의 깊은 비교를 불필요하게 반복하지 않으려는 순서도 있습니다. 이 비교는 매 렌더 경로에 있으므로 흔한 경우의 비용을 의식한 구조입니다. 복잡한 타입과 구독 아래에서도 작은 조건 순서가 성능에 영향을 줍니다.

실습에서는 이름을 첫 번째 필드에서 두 번째 필드로 바꾸고, 두 번째 값이 null인 경우까지 확인할 수 있습니다. 단순히 truthy 문자열 두 개만 비교하면 sentinel 문제를 놓칩니다. 새 값이 false나 0이어도 유효한 결과라는 경계는 같은 원리입니다.

## Watch 컴포넌트는 새 구독 엔진을 만들지 않습니다

```ts
// =======================
// 예제 12.8: useWatch 결과를 render에 전달하는 래퍼 (src/watch.tsx 42~49행)
// =======================
) =>
  props.render(
    useWatch({ name: props.names, ...(props as any) }) as WatchRenderValue<
      TFieldName,
      TFieldValues,
      TComputeValue
    >,
  );
```

[원본 보기](https://github.com/react-hook-form/react-hook-form/blob/8ac7cc0bcc1f50f887230d50b1929d977b4d3fb4/src/watch.tsx#L42-L49)

`Watch`는 props의 names를 useWatch의 name으로 연결하고 결과를 render 함수에 전달합니다. 별도 Subject나 저장소가 없습니다. 훅을 직접 호출할 작은 컴포넌트를 매번 작성하지 않고도 같은 지역 구독 경계를 만들 수 있는 표현입니다.

이 래퍼의 타입 선언은 길지만 실행 부분은 짧습니다. 이름 하나, 여러 이름, 전체 값, compute 결과에 맞는 render 인자 타입을 제공하는 데 타입 코드가 필요합니다. 10장에서 읽은 경로와 값의 관계가 이런 사용자 표면에서 효용을 갖습니다.

Watch가 “관찰한 필드가 바뀔 때만 렌더합니다”라는 설명도 폼 구독이 일으키는 갱신의 맥락으로 읽어야 합니다. 부모가 렌더되거나 props가 바뀌는 일반 리액트 경로까지 사라지는 것은 아닙니다. 훅과 래퍼가 어떤 원인의 렌더를 제어하는지 구분하면 과장된 성능 기대를 피할 수 있습니다.

원본 Watch 테스트는 기본값, 이름 목록 순서, exact, disabled, compute를 함께 다룹니다. 래퍼가 짧다고 검증할 계약이 없는 것은 아닙니다. 훅 옵션을 올바르게 전달하고 render 인자 모양을 유지해야 하기 때문입니다.

## 이름과 관심 범위를 실습으로 고정합니다

실습의 첫 사례는 두 형제 구독자입니다. name과 city를 각각 useWatch로 읽고 name만 바꿉니다. name 화면은 새 값을 보여 주되 city 화면과 폼 루트의 렌더 증가분은 없어야 합니다. 같은 저장소를 읽는다는 사실이 같은 렌더 범위를 뜻하지 않는지 확인합니다.

두 번째 사례는 exact 조상 변경입니다. profile.name을 exact로 구독한 뒤 profile 전체를 새 객체나 null로 바꾸면 자식 출력도 갱신되어야 합니다. 반면 비슷한 접두 이름이나 형제 경로 변화는 걸러져야 합니다. 이름 필터의 의미를 “완전 일치”라는 말 대신 실제 관계로 검증합니다.

세 번째 사례는 compute입니다. 원본 값이 바뀌어도 출력 의미가 같을 때 렌더를 생략하고, 의미가 바뀌면 반영합니다. 이 테스트는 파생값 비교를 확인하지만 모든 비싼 계산을 자동 최적화한다는 주장은 하지 않습니다. 무엇이 실행되고 무엇이 생략되는지 소스의 경계에 맞춰 해석합니다.

exact의 조상 변경 규칙을 실제 훅으로 확인합니다. 부모가 null이 되면 그 아래 경로도 더 이상 이전 문자열을 돌려주어서는 안 됩니다.

```tsx
// =======================
// 예제 12.9: exact 구독과 부모 객체 교체
// labs/02-react-hook-form/12-watch/reading-watch.test.tsx
// =======================
it('exact 자식 구독도 부모 객체가 교체되면 새 값을 읽습니다', () => {
  type Values = { profile: { name: string } | null; profileName: string }
  const { result } = renderHook(() => {
    const form = useForm<Values>({ defaultValues: { profile: { name: 'Ada' }, profileName: '' } })
    const value = useWatch({ control: form.control, name: 'profile.name', exact: true })
    return { form, value }
  })

  act(() => result.current.form.setValue('profile', { name: 'Grace' }))
  expect(result.current.value).toBe('Grace')
  act(() => result.current.form.setValue('profile', null))

  expect(result.current.value).toBeUndefined()
})
```

## 정리하면

- getValues는 한 번 읽고, 루트 watch는 전역 관심을 기록하며, useWatch는 지역 상태를 갖습니다.
- 출력 생성은 단일 이름, 이름 목록, 전체 값의 모양을 구분합니다.
- exact 구독도 조상 객체의 교체는 받아야 자식 값이 최신으로 유지됩니다.
- compute는 계산 결과의 깊은 비교로 불필요한 지역 렌더를 줄입니다.
- 이름이나 control이 바뀌면 같은 렌더에서 새 출력으로 연결하는 경로가 있습니다.

이 코드에서 배울 점은 구독의 범위를 좁히는 방법이 하나가 아니라는 것입니다. 이름을 좁히고, 구독 위치를 옮기고, 계산 결과를 비교하는 세 장치가 서로 다른 비용을 줄입니다. 다음 장에서는 이 값 구독을 입력 컴포넌트의 value에 연결하겠습니다. 비제어 입력으로 시작한 코어가 제어 컴포넌트도 같은 방식으로 다룰 수 있는 이유를 읽겠습니다.
