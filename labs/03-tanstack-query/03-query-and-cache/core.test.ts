import { QueryClient, hashKey, partialMatchKey, matchQuery, QueryObserver } from '@tanstack/query-core'
import { afterEach, beforeEach, expect, it } from 'vitest'

let client: QueryClient
beforeEach(() => { client = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } }) })
afterEach(() => { client.clear() })

it('객체 속성 순서는 해시에 영향을 주지 않지만 배열 순서는 유지된다', () => {
  expect(hashKey(['todos', { page: 1, sort: 'name' }])).toBe(hashKey(['todos', { sort: 'name', page: 1 }]))
  expect(hashKey(['todos', 1])).not.toBe(hashKey([1, 'todos']))
  expect(hashKey(['todos', { page: undefined }])).toBe(hashKey(['todos', {}]))
})

it('부분 일치는 저장된 키가 조건을 포함하는 방향으로만 성립한다', () => {
  const key = ['todos', { page: 1, filter: { done: true, owner: 2 } }]
  const filter = ['todos', { filter: { done: true } }]

  expect(partialMatchKey(key, filter)).toBe(true)
  expect(partialMatchKey(filter, key)).toBe(false)
  expect(partialMatchKey([1, 2, 3], [2])).toBe(false)
})

it('같은 해시의 build는 기존 Query와 데이터를 재사용한다', () => {
  const cache = client.getQueryCache()
  const first = cache.build(client, { queryKey: ['todos', { a: 1, b: 2 }], initialData: 'first' })

  const second = cache.build(client, { queryKey: ['todos', { b: 2, a: 1 }], initialData: 'second' })

  expect(second).toBe(first)
  expect(second.state.data).toBe('first')
})

it('find는 기본적으로 정확한 키를 찾고 findAll은 부분 일치한다', () => {
  client.setQueryData(['todos', 1], 'one')
  client.setQueryData(['todos', 2], 'two')
  const cache = client.getQueryCache()

  expect(cache.find({ queryKey: ['todos'] })).toBeUndefined()
  expect(cache.findAll({ queryKey: ['todos'] })).toHaveLength(2)
})

it('matchQuery는 키와 활동 여부 조건을 모두 만족해야 한다', () => {
  const observer = new QueryObserver(client, { queryKey: ['todos', 1], initialData: 1, staleTime: Infinity })
  const unsubscribe = observer.subscribe(() => {})
  const query = observer.getCurrentQuery()

  expect(matchQuery({ queryKey: ['todos'], type: 'active', stale: false }, query)).toBe(true)
  expect(matchQuery({ queryKey: ['other'], type: 'active' }, query)).toBe(false)
  unsubscribe()
})

it('구조적 공유는 같은 전체 데이터와 바뀌지 않은 자식의 참조를 보존한다', () => {
  const first = client.setQueryData<Array<{ id: number }>>(['rows'], [{ id: 1 }, { id: 2 }])!

  const equal = client.setQueryData<Array<{ id: number }>>(['rows'], [{ id: 1 }, { id: 2 }])!
  const changed = client.setQueryData<Array<{ id: number }>>(['rows'], [{ id: 1 }, { id: 3 }])!

  expect(equal).toBe(first)
  expect(changed).not.toBe(first)
  expect(changed[0]).toBe(first[0])
})

it('오래된 Query를 제거해도 같은 키의 새 Query는 남는다', () => {
  const cache = client.getQueryCache()
  const old = cache.build(client, { queryKey: ['same'] })
  cache.remove(old)
  const current = cache.build(client, { queryKey: ['same'] })
  const events: string[] = []
  const unsubscribe = cache.subscribe((event) => events.push(event.type))

  cache.remove(old)

  expect(cache.find({ queryKey: ['same'] })).toBe(current)
  expect(events).toEqual([])
  unsubscribe()
})
