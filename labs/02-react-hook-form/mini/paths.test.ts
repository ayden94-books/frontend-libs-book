import { describe, expect, it } from 'vitest'
import sourceGet from '../../../sources/react-hook-form/src/utils/get'
import sourceSet from '../../../sources/react-hook-form/src/utils/set'
import sourceUnset from '../../../sources/react-hook-form/src/utils/unset'
import sourceDirty from '../../../sources/react-hook-form/src/logic/getDirtyFields'
import schemaErrorLookup from '../../../sources/react-hook-form/src/logic/schemaErrorLookup'
import unsetEmptyArray from '../../../sources/react-hook-form/src/logic/unsetEmptyArray'
import { get, set, stringToPath, unset } from './paths'
import { clone, deepEqual, dirtyTree, lookupError } from './trees'

describe('paths and trees', () => {
  it.each(['user.name', 'items[0].name', 'items["1"].title', "a['b'][2].c", 'a.01.name'])(
    'set/get: %s -> same nested result as pinned source', (path) => {
      const mini = {}
      const real = {}

      set(mini, path, 'value')
      sourceSet(real, path, 'value')

      expect(mini).toEqual(real)
      expect(get(mini, path)).toBe(sourceGet(real, path))
    },
  )

  it('stringToPath: quoted dotted name -> tokens not an escaped literal', () => {
    expect(stringToPath('user["first.name"]')).toEqual(['user', 'first', 'name'])
  })

  it('get: dotted literal fallback and missing/null -> source parity', () => {
    const target = { 'a.b': 1, user: { name: null }, list: [3] }

    for (const name of ['a.b', 'user.name', 'unknown', 'list.0']) {
      expect(get(target, name, 'fallback')).toBe(sourceGet(target, name, 'fallback'))
    }
  })

  it.each(['a.b', 'items.0.name', 'items.1.name', 'a.b.c'])(
    'unset: %s -> empty ancestors pruned without shifting array indexes', (path) => {
      const mini = { a: { b: { c: 1 } }, items: [{ name: 'A' }, { name: 'B' }] }
      const real = clone(mini)

      unset(mini, path)
      sourceUnset(real, path)

      expect(mini).toEqual(real)
    },
  )

  it('unset: literal own key -> deletes literal before traversing', () => {
    const target = { 'a.b': 1, a: { b: 2 } }

    unset(target, 'a.b')

    expect(target).toEqual({ a: { b: 2 } })
  })

  it.each(['__proto__.polluted', 'constructor.prototype.polluted', 'safe.__proto__.polluted'])(
    'prototype guard: %s -> source parity without shared prototype mutation', (path) => {
      const mini = {}
      const real = {}

      set(mini, path, 'bad')
      sourceSet(real, path, 'bad')

      expect(mini).toEqual(real)
      expect(Object.hasOwn(Object.prototype, 'polluted')).toBe(false)
      expect(get(mini, path)).toBeUndefined()
    },
  )

  it('dirtyTree: equal leaves -> sparse tree with no false leaves', () => {
    const before = { users: [{ name: 'A' }, { name: 'B' }] }
    const after = { users: [{ name: 'A' }, { name: 'C' }] }

    expect(dirtyTree(before, after)).toEqual(sourceDirty(before, after))
    expect(dirtyTree(before, before) ?? {}).toEqual(sourceDirty(before, before))
  })

  it('clone/deepEqual: dates NaN files and ref data -> explicit identity policy', () => {
    const file = new File(['a'], 'a.txt')
    const original = { date: new Date('2000-01-01'), score: NaN, file }
    const copy = clone(original)

    expect(copy.date).not.toBe(original.date)
    expect(copy.file).toBe(file)
    expect(deepEqual(copy, original)).toBe(true)
    expect(deepEqual({ ref: 'A' }, { ref: 'B' })).toBe(false)
    expect(deepEqual(file, new File(['a'], 'a.txt'))).toBe(false)
  })

  it('schemaErrorLookup: child path -> ancestor or array root error', () => {
    expect(schemaErrorLookup({ users: { root: { type: 'minLength', message: 'two' } } }, {}, 'users.0.name'))
      .toEqual({ name: 'users.root', error: { type: 'minLength', message: 'two' } })
    expect(schemaErrorLookup({ user: { type: 'custom', message: 'profile' } }, {}, 'user.name'))
      .toEqual({ name: 'user', error: { type: 'custom', message: 'profile' } })
  })

  it('lookupError: child path -> matches ancestor lookup without registration boundaries', () => {
    const errors = { users: { root: { type: 'minLength', message: 'two' } } }

    expect(lookupError(errors, 'users.0.name')).toEqual(schemaErrorLookup(errors, {}, 'users.0.name'))
  })

  it('unsetEmptyArray: empty entries with root error -> root survives cleanup', () => {
    const errors = { users: Object.assign([], { root: { type: 'required' } }) }

    unsetEmptyArray(errors, 'users')

    expect(errors.users.root.type).toBe('required')
  })
})
