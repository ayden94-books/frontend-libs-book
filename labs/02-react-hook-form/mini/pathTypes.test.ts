import { expectTypeOf, it } from 'vitest'
import type { Path as RealPath, PathValue as RealPathValue } from 'react-hook-form'
import type { Path, PathValue } from './pathTypes'

type Profile = { user?: { name: string }; items: { price: number }[]; pair: readonly [string, boolean] }
type Node = { label: string; child?: Node }
type Deep = { a: { b: { c: { d: { e: { f: { g: { h: { i: { j: { k: string } } } } } } } } } } }

it('Path: objects tuples arrays and recursive types -> compile-time parity', () => {
  expectTypeOf<Path<Profile>>().toEqualTypeOf<RealPath<Profile>>()
  expectTypeOf<PathValue<Profile, 'user.name'>>().toEqualTypeOf<string | undefined>()
  expectTypeOf<PathValue<Profile, 'items.42.price'>>().toEqualTypeOf<number>()
  expectTypeOf<PathValue<Profile, 'pair.1'>>().toEqualTypeOf<boolean>()
  expectTypeOf<Path<Node>>().toEqualTypeOf<RealPath<Node>>()
  expectTypeOf<PathValue<Profile, 'user.name'>>().toEqualTypeOf<RealPathValue<Profile, 'user.name'>>()
  expectTypeOf<Path<Deep>>().toEqualTypeOf<RealPath<Deep>>()
  expectTypeOf<Extract<Path<Deep>, 'a.b.c.d.e.f.g.h.i.j.k'>>().toEqualTypeOf<never>()
})

function acceptPath(path: Path<Profile>) { return path }
acceptPath('items.10.price')
// @ts-expect-error A tuple has no third element.
acceptPath('pair.2')
// @ts-expect-error Names must be actual field paths.
acceptPath('user.missing')
