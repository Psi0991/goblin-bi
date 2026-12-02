import { createContext, useContext, useState, type ReactNode } from 'react'
import type { InspectedPrice } from './distributionHistory'

const Reading = createContext<InspectedPrice | null>(null)
const Inspect = createContext<(point: InspectedPrice | null) => void>(() => {})
export const useInspectedPrice = () => useContext(Reading)
export const useInspectPrice = () => useContext(Inspect)

export function PriceInspection({ children }: { children: ReactNode }) {
  const [point, inspect] = useState<InspectedPrice | null>(null)
  return <Inspect.Provider value={inspect}><Reading.Provider value={point}>{children}</Reading.Provider></Inspect.Provider>
}
