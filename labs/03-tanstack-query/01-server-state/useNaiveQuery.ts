import { useEffect, useState } from 'react'

export function useNaiveQuery<T>(
  key: string,
  fetcher: (key: string) => Promise<T>,
) {
  const [data, setData] = useState<T>()
  useEffect(() => {
    void fetcher(key).then(setData)
  }, [key, fetcher])
  return data
}

export function useGuardedQuery<T>(
  key: string,
  fetcher: (key: string) => Promise<T>,
) {
  const [data, setData] = useState<T>()
  useEffect(() => {
    let active = true
    void fetcher(key).then((value) => {
      if (active) {
        setData(value)
      }
    })
    return () => {
      active = false
    }
  }, [key, fetcher])
  return data
}
