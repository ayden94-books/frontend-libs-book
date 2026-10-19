import { createContext, memo, useContext, useState } from 'react'

type CounterProps = { count: number; increment: () => void }

function CounterLeaf({ count, increment }: CounterProps) {
  return <button onClick={increment}>count:{count}</button>
}

function CounterPanel(props: CounterProps) {
  return <section><CounterLeaf {...props} /></section>
}

export function PropsCounter() {
  const [count, setCount] = useState(0)
  return <CounterPanel count={count} increment={() => setCount((n) => n + 1)} />
}

type SharedState = { count: number; theme: string }
const SharedContext = createContext<SharedState>({ count: 0, theme: 'light' })

export function ContextExample({ record }: { record: (part: string) => void }) {
  const [count, setCount] = useState(0)
  return (
    <SharedContext.Provider value={{ count, theme: 'light' }}>
      <button onClick={() => setCount((n) => n + 1)}>increment</button>
      <ContextCount record={record} />
      <ContextTheme record={record} />
    </SharedContext.Provider>
  )
}

const ContextCount = memo(function ContextCount({ record }: { record: (part: string) => void }) {
  const { count } = useContext(SharedContext)
  record('count')
  return <output>count:{count}</output>
})

const ContextTheme = memo(function ContextTheme({ record }: { record: (part: string) => void }) {
  const { theme } = useContext(SharedContext)
  record('theme')
  return <output>theme:{theme}</output>
})

let moduleCount = 0

export function resetModuleCount() {
  moduleCount = 0
}

export function getModuleCount() {
  return moduleCount
}

export function ModuleCounter({ record }: { record: () => void }) {
  record()
  return (
    <button onClick={() => { moduleCount += 1 }}>
      module:{moduleCount}
    </button>
  )
}
