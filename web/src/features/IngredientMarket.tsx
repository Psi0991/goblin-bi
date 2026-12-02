import { useEffect, useId, useMemo, useRef, type ReactNode } from 'react'
import { IconTile, Money } from '../components/Display'
import { itemArtwork, materialName, type Item } from '../data/catalog'
import { listingPricePercentiles, type MarketItem } from '../engine/economy'
import { AuctionDepth } from './EconomyCharts'
import { ItemPriceHistory, type PriceHistorySource } from './ItemPriceHistory'
import { useNavField } from './navigation'

const lotsPerPage = 10
const percent = new Intl.NumberFormat(undefined, { style: 'percent', maximumFractionDigits: 1 })

function displayPercentile(share: number) {
  if (share < 0.001) return '<' + percent.format(0.001)
  if (share > 0.999 && share < 1) return '>' + percent.format(0.999)
  return percent.format(share)
}

function IngredientListings({ listing }: { listing: MarketItem }) {
  const [requestedPage, setPage] = useNavField<number | null>('ingredientListingPage', null)
  const panelId = useId()
  const expanded = requestedPage !== null
  const percentiles = useMemo(() => expanded ? listingPricePercentiles(listing) : null, [expanded, listing])
  const lots = listing.lots
  const lastPage = Math.ceil(lots.length / lotsPerPage) - 1
  const page = Math.min(requestedPage ?? 0, lastPage)
  const start = page * lotsPerPage
  const end = Math.min(start + lotsPerPage, lots.length)
  return <>
    <button aria-expanded={expanded} aria-controls={panelId} onClick={() => setPage(expanded ? null : 0)}>
      {expanded ? 'Hide' : 'Browse'} auction listings ({lots.length.toLocaleString()})
    </button>
    <div id={panelId} hidden={!expanded}>
      {percentiles && <>
        <p className="hint" id={panelId + '-percentile'}>Percentile is the share of this item’s listed units at or below each unit price.</p>
        <div className="econ-tier-list ingredient-listings">
          <table aria-label={'Auction listings for ' + listing.name} aria-describedby={panelId + '-percentile'}>
            <thead><tr>
              <th scope="col" aria-sort="ascending">Unit price</th><th scope="col">Percentile</th><th scope="col">Units</th>
              <th scope="col">Full lot price</th><th scope="col">Purchase</th>
            </tr></thead>
            <tbody>{lots.slice(start, end).map(lot => <tr key={(lot.commodity ? 'c' : 'a') + lot.auctionId}>
              <td><Money value={lot.unitPrice}/></td><td>{displayPercentile(percentiles.get(lot.unitPrice)!)}</td>
              <td>{lot.quantity.toLocaleString()}</td>
              <td><Money value={lot.buyout}/></td><td>{lot.commodity ? 'Any quantity' : 'Whole stack'}</td>
            </tr>)}</tbody>
          </table>
        </div>
        {lastPage > 0 && <div className="pagination">
          <span aria-live="polite">{start + 1}–{end} of {lots.length.toLocaleString()}</span>
          <button aria-label="Previous listings page" disabled={page === 0} onClick={() => setPage(page - 1)}>Previous</button>
          <button aria-label="Next listings page" disabled={page === lastPage} onClick={() => setPage(page + 1)}>Next</button>
        </div>}
      </>}
    </div>
  </>
}

export default function IngredientMarket({ id, item, listing, snapshotLoaded, owned, source, children }: {
  id: number; item?: Item; listing?: MarketItem; snapshotLoaded: boolean; owned: number
  source?: PriceHistorySource; children?: ReactNode
}) {
  const name = item?.name ?? materialName(id)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => { heading.current?.focus() }, [id])
  return <div className="econ-grid ingredient-market">
    <section className="panel econ-detail" aria-label="Item market">
      <div className="econ-detail-head">
        <small>Economy / Buy · Item {id}</small>
        <h2 tabIndex={-1} ref={heading}><IconTile item={item ?? { id, name, ...itemArtwork(id, 'amber') }}/> {name}</h2>
      </div>
      <dl className="econ-facts">
        <div><dt>Lowest auction ask</dt><dd>{listing ? <Money value={listing.ask}/> : snapshotLoaded ? 'None listed' : 'Market unavailable'}</dd></div>
        {snapshotLoaded && <div><dt>Units listed</dt><dd>{(listing?.total ?? 0).toLocaleString()}</dd></div>}
        <div><dt>Vendor price per unit</dt><dd>{item?.vendorBuy != null ? <Money value={item.vendorBuy}/> : 'Unknown'}</dd></div>
        {!!item?.vendorPackSize && item.vendorPackSize > 1 && <div><dt>Vendor pack size</dt><dd>{item.vendorPackSize}</dd></div>}
        <div><dt>Available in inventory</dt><dd>{owned.toLocaleString()}</dd></div>
      </dl>
      {listing && <IngredientListings listing={listing}/>}
    </section>
    {children ?? <aside className="panel econ-detail econ-charts" aria-label="Item prices">
      <ItemPriceHistory key={id} id={id} name={name} listing={listing} now={Math.floor(Date.now() / 1000)} source={source}/>
      {listing && <AuctionDepth item={listing} target={listing.ask} quantity={0}/>}
    </aside>}
  </div>
}
