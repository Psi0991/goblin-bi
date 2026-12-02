import type { ReactNode } from 'react'
import { materialName } from '../data/catalog'
import { economyItemLocation, updateLocation } from '../features/navigation'

export function EconomyItemLink({ id, name = materialName(id), className = '', children }: {
  id: number; name?: string; className?: string; children?: ReactNode
}) {
  return <a className={'economy-item-link ' + className} href={'?item=' + id}
    title={'View ' + name + ' in Economy'}
    onClick={event => {
      if (event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
      event.preventDefault()
      updateLocation(economyItemLocation(id))
    }}>{children ?? name}</a>
}

export function ProductMarketLink({ outputId, name }: { outputId: number; name?: string }) {
  return <EconomyItemLink id={outputId} name={name} className="product-market-link">View product market</EconomyItemLink>
}
