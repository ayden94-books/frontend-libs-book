type Leaf = string | number | boolean | bigint | symbol | null | undefined | Date | File | FileList
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false
type SeenBefore<Seen, Value> = Seen extends Value ? Equal<Seen, Value> extends true ? true : never : never
type Prev = [never, 0, 1, 2, 3, 4, 5, 6, 7, 8]
type TupleKeys<T extends readonly unknown[]> = Exclude<keyof T, keyof readonly unknown[]>
type Branch<K extends string | number, V, Seen, Depth extends number> =
  V extends Leaf ? `${K}`
    : true extends SeenBefore<Seen, V> ? `${K}`
      : `${K}` | `${K}.${Paths<V, Seen | V, Prev[Depth]>}`
type Paths<T, Seen = T, Depth extends number = 9> =
  [Depth] extends [never] ? never
    : T extends readonly (infer Item)[]
      ? number extends T['length']
        ? Branch<number, Item, Seen, Depth>
        : { [K in TupleKeys<T>]-?: Branch<K & string, T[K], Seen, Depth> }[TupleKeys<T>]
      : { [K in keyof T]-?: Branch<K & string, T[K], Seen, Depth> }[keyof T]

export type Path<T> = T extends unknown ? Paths<T> : never

type ValueAt<T, P extends string> = T extends unknown
  ? P extends `${infer Key}.${infer Rest}`
    ? Key extends keyof T
      ? ValueAt<T[Key], Rest> | (undefined extends T[Key] ? undefined : never)
      : Key extends `${number}` ? T extends readonly (infer Item)[] ? ValueAt<Item, Rest> : never : never
    : P extends keyof T ? T[P]
      : P extends `${number}` ? T extends readonly (infer Item)[] ? Item : T extends undefined ? undefined : never : never
  : never

export type PathValue<T, P extends Path<T>> = ValueAt<T, P>
