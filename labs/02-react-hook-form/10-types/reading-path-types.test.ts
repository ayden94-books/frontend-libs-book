import { createFormControl } from 'react-hook-form'
import type { FieldArrayPath, FieldPath, FieldPathByValue, FieldPathValue, FieldPathValues } from 'react-hook-form'
import { expect, expectTypeOf, it } from 'vitest'

type Profile = {
  user?: { name: string }
  items: { price: number }[]
  pair: readonly [string, boolean]
  tags: string[]
  birthday: Date
}
type Recursive = { label: string; child?: Recursive }
type Deep = { a: { b: { c: { d: { e: { f: { g: { h: { i: { j: { k: string } } } } } } } } } } }

it('실제 경로 타입은 객체와 튜플을 구분하고 오타를 제외합니다', () => {
  expectTypeOf<Extract<FieldPath<Profile>, 'user.name'>>().toEqualTypeOf<'user.name'>()
  expectTypeOf<Extract<FieldPath<Profile>, 'user.nmae'>>().toEqualTypeOf<never>()
  expectTypeOf<Extract<FieldPath<Profile>, 'pair.2'>>().toEqualTypeOf<never>()
  expectTypeOf<Extract<FieldPath<Profile>, 'birthday.getTime'>>().toEqualTypeOf<never>()
  expectTypeOf<FieldPathValue<Profile, 'pair.1'>>().toEqualTypeOf<boolean>()
  expectTypeOf<FieldPathValue<Profile, 'items.42.price'>>().toEqualTypeOf<number>()
  expectTypeOf<FieldPathValue<Profile, 'user.name'>>().toEqualTypeOf<string | undefined>()
})

it('객체 행 배열만 FieldArrayPath에 남고 값별 경로도 계산합니다', () => {
  expectTypeOf<FieldArrayPath<Profile>>().toEqualTypeOf<'items'>()
  expectTypeOf<FieldPathByValue<Profile, Date>>().toEqualTypeOf<'birthday'>()
  expectTypeOf<FieldPathValues<Profile, ['pair.0', 'pair.1']>>().toEqualTypeOf<[string, boolean]>()
})

it('자기 참조와 열 구간 깊이 제한에서 경로 생성을 멈춥니다', () => {
  expectTypeOf<FieldPath<Recursive>>().toEqualTypeOf<'label' | 'child'>()
  expectTypeOf<Extract<FieldPath<Deep>, 'a.b.c.d.e.f.g.h.i.j'>>().toEqualTypeOf<'a.b.c.d.e.f.g.h.i.j'>()
  expectTypeOf<Extract<FieldPath<Deep>, 'a.b.c.d.e.f.g.h.i.j.k'>>().toEqualTypeOf<never>()
})

it('여러 경로의 타입과 실제 반환값은 요청 순서를 유지합니다', () => {
  const form = createFormControl({ defaultValues: { name: 'Ada', age: 37 } })

  const values = form.getValues(['name', 'age'])

  expect(values).toEqual(['Ada', 37])
  expectTypeOf(values).toEqualTypeOf<[string, number]>()
})
