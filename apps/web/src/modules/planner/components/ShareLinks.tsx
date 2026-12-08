import { ChevronRight, Copy, Link2, RefreshCw, Share2, ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { usePlannerApi } from '../data/api'
import { usePlanner } from '../data/PlannerContext'
import { Sheet } from './Sheet'
import { useConfirm } from './useConfirm'

type Scope = { kind: 'all' } | { kind: 'buyer'; buyer: string } | { kind: 'recipients'; recipients: string[] }
type Show = { photos: boolean; links: boolean; costs: boolean; priority: boolean }
export type Share = {
  id: string
  token: string
  collection: string
  label: string
  scope: Scope
  show: Show
  expiresAt: number | null
  enabled: boolean
  active: boolean
  visits: number
  lastVisitAt: number | null
  recentVisits: number[]
}

export const shareUrl = (s: Share) => `${location.origin}/s/${s.token}`
const nowSecs = () => Math.floor(Date.now() / 1000)

function ago(t: number | null) {
  if (!t) return 'Not opened yet'
  const m = Math.round((nowSecs() - t) / 60)
  if (m < 1) return 'Opened just now'
  if (m < 60) return `Opened ${m} min ago`
  if (m < 60 * 24) return `Opened ${Math.round(m / 60)}h ago`
  if (m < 60 * 48) return 'Opened yesterday'
  return 'Opened ' + new Date(t * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}
const endsText = (s: Share) =>
  !s.enabled ? 'Turned off' : s.expiresAt === null ? 'No end date' : (s.active ? 'Ends ' : 'Ended ') + new Date((s.expiresAt - 1) * 1000).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const scopeText = (s: Share, count?: number) =>
  (s.scope.kind === 'all' ? 'All gifts' : s.scope.kind === 'buyer' ? `Gifts ${s.scope.buyer} buys` : `For ${s.scope.recipients.join(', ')}`) + (count === undefined ? '' : ` · ${count} gift${count === 1 ? '' : 's'}`)

/** Opens the share sheet where there is one (phones), else copies the link. Returns what happened, for a status line. */
async function sendLink(s: Share): Promise<string> {
  const url = shareUrl(s)
  if (navigator.share) {
    try {
      await navigator.share({ title: `${s.label}'s gift list`, url })
      return ''
    } catch (e) {
      if ((e as Error).name === 'AbortError') return ''
    }
  }
  await navigator.clipboard.writeText(url)
  return 'Link copied'
}

/** The family's list of gift share links for this occasion, plus the sheets to create and manage them. */
export function ShareLinks({ collection, buyers, recipients, creating, setCreating }: { collection: string; buyers: string[]; recipients: string[]; creating: boolean; setCreating: (v: boolean) => void }) {
  const api = usePlannerApi()
  const { year } = usePlanner()
  const [shares, setShares] = useState<Share[]>([])
  const [openId, setOpenId] = useState<string | null>(null)
  const [showEnded, setShowEnded] = useState(false)

  const load = useCallback(async () => {
    if (!year) return
    const r = await api.get<{ shares: Share[] }>(`/years/${year}/shares`)
    setShares(r.shares.filter((s) => s.collection === collection))
  }, [api, year, collection])
  useEffect(() => {
    load().catch(() => {})
  }, [load])
  const upsert = (s: Share) => setShares((all) => [s, ...all.filter((x) => x.id !== s.id)])

  const active = shares.filter((s) => s.active)
  const ended = shares.filter((s) => !s.active)
  const open = shares.find((s) => s.id === openId) ?? null

  return (
    <>
      {shares.length > 0 && (
        <section className="card share-card no-print" aria-labelledby="share-h">
          <div className="share-head">
            <h2 id="share-h" className="section-title">Shared links</h2>
            <span className="badge">{active.length} active</span>
          </div>
          {[...active, ...(showEnded ? ended : [])].map((s) => (
            <button key={s.id} type="button" className={'share-row' + (s.active ? '' : ' ended')} onClick={() => setOpenId(s.id)}>
              <span className="share-icon" aria-hidden="true">
                <Link2 size={18} />
              </span>
              <span className="share-main">
                <span className="share-title">{s.label}</span>
                <span className="muted small">{scopeText(s)}</span>
                <span className="share-badges">
                  <span className={'badge ' + (s.lastVisitAt ? 'green' : '')}>{ago(s.lastVisitAt)}</span>
                  <span className="badge">{endsText(s)}</span>
                </span>
              </span>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          ))}
          {ended.length > 0 && (
            <button type="button" className="subtle-link" onClick={() => setShowEnded((v) => !v)}>
              {showEnded ? 'Hide ended links' : `${ended.length} ended or turned off`}
            </button>
          )}
        </section>
      )}
      <CreateSheet
        open={creating}
        onClose={() => setCreating(false)}
        collection={collection}
        buyers={buyers}
        recipients={recipients}
        onCreated={(s) => {
          upsert(s)
          setCreating(false)
          setOpenId(s.id)
        }}
      />
      {open && <DetailSheet share={open} onClose={() => setOpenId(null)} onChange={upsert} onDelete={() => (setShares((all) => all.filter((x) => x.id !== open.id)), setOpenId(null))} />}
    </>
  )
}

function christmasEnd(year: number | null) {
  if (!year) return null
  const t = Math.floor(new Date(year, 11, 27).getTime() / 1000) // the end of Dec 26, local time
  return t > nowSecs() ? t : null
}

function CreateSheet({ open, onClose, collection, buyers, recipients, onCreated }: { open: boolean; onClose: () => void; collection: string; buyers: string[]; recipients: string[]; onCreated: (s: Share) => void }) {
  const api = usePlannerApi()
  const { year } = usePlanner()
  const [kind, setKind] = useState<Scope['kind']>(buyers.length ? 'buyer' : 'all')
  const [buyer, setBuyer] = useState(buyers[0] ?? '')
  const [picked, setPicked] = useState<string[]>([])
  const [label, setLabel] = useState('')
  const [show, setShow] = useState<Show>({ photos: true, links: true, costs: true, priority: false })
  const xmas = collection === 'gifts' ? christmasEnd(year) : null
  const [ends, setEnds] = useState<'xmas' | '30' | 'never'>(xmas ? 'xmas' : '30')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setKind(buyers.length ? 'buyer' : 'all')
    setBuyer(buyers[0] ?? '')
    setPicked([])
    setLabel(buyers[0] ?? '')
    setEnds(xmas ? 'xmas' : '30')
    setError('')
  }, [open]) // eslint-disable-line react-hooks/exhaustive-deps

  const scope: Scope = kind === 'buyer' ? { kind, buyer } : kind === 'recipients' ? { kind, recipients: picked } : { kind }
  const ready = label.trim() && (kind !== 'buyer' || buyer) && (kind !== 'recipients' || picked.length)
  const pickBuyer = (b: string) => {
    if (!label.trim() || label === buyer) setLabel(b)
    setBuyer(b)
  }

  const create = async () => {
    if (!ready || !year) return
    setBusy(true)
    setError('')
    try {
      const expiresAt = ends === 'never' ? null : ends === 'xmas' ? xmas : nowSecs() + 30 * 86400
      const { share } = await api.post<{ share: Share }>(`/years/${year}/shares`, { collection, label: label.trim(), scope, show, expiresAt })
      onCreated(share)
      await sendLink(share).catch(() => {})
    } catch (e) {
      setError((e as Error).message || "Couldn't create the link")
    } finally {
      setBusy(false)
    }
  }

  const toggle = (k: keyof Show) => setShow((s) => ({ ...s, [k]: !s[k] }))
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Share gifts"
      subtitle="A read-only page of these gifts that opens without signing in."
      footer={
        <>
          <div className="spacer" />
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Cancel
          </button>
          <button type="button" className="btn btn-sm" disabled={!ready || busy} onClick={create}>
            <Share2 size={16} /> {busy ? 'Creating…' : 'Create link and share'}
          </button>
        </>
      }
    >
      <div className="share-form">
        <div>
          <span className="eyebrow">What to share</span>
          <div className="tag-filter-chips">
            {buyers.length > 0 && (
              <button type="button" className="chip" aria-pressed={kind === 'buyer'} onClick={() => setKind('buyer')}>
                One buyer's list
              </button>
            )}
            <button type="button" className="chip" aria-pressed={kind === 'recipients'} onClick={() => setKind('recipients')}>
              Pick recipients
            </button>
            <button type="button" className="chip" aria-pressed={kind === 'all'} onClick={() => setKind('all')}>
              All gifts
            </button>
          </div>
          {kind === 'buyer' && (
            <div className="tag-filter-chips" role="group" aria-label="Buyer">
              {buyers.map((b) => (
                <button key={b} type="button" className="chip" aria-pressed={buyer === b} onClick={() => pickBuyer(b)}>
                  {b}
                </button>
              ))}
            </div>
          )}
          {kind === 'recipients' && (
            <div className="tag-filter-chips" role="group" aria-label="Recipients">
              {recipients.map((r) => (
                <button key={r} type="button" className="chip" aria-pressed={picked.includes(r)} onClick={() => setPicked((p) => (p.includes(r) ? p.filter((x) => x !== r) : [...p, r]))}>
                  {r}
                </button>
              ))}
            </div>
          )}
        </div>

        <label className="field">
          <span>Who it's for</span>
          <input className="input" value={label} maxLength={80} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Grandma" />
          <small className="muted">A name for your list. Gifts for this person are left out, so the surprise stays safe.</small>
        </label>

        <div>
          <span className="eyebrow">Show on the page</span>
          <div className="share-checks">
            {(
              [
                ['photos', 'Photos'],
                ['links', 'Store links'],
                ['costs', 'Costs and totals'],
                ['priority', 'Priority'],
              ] as const
            ).map(([k, l]) => (
              <label key={k} className="check">
                <input type="checkbox" checked={show[k]} onChange={() => toggle(k)} /> {l}
              </label>
            ))}
          </div>
          <p className="muted small">Notes, tracking, buyers and surprise gifts are never shared.</p>
        </div>

        <div>
          <span className="eyebrow">Link stops working</span>
          <div className="tag-filter-chips">
            {xmas && (
              <button type="button" className="chip" aria-pressed={ends === 'xmas'} onClick={() => setEnds('xmas')}>
                After Christmas
              </button>
            )}
            <button type="button" className="chip" aria-pressed={ends === '30'} onClick={() => setEnds('30')}>
              In 30 days
            </button>
            <button type="button" className="chip" aria-pressed={ends === 'never'} onClick={() => setEnds('never')}>
              Never
            </button>
          </div>
        </div>

        <p className="share-note small">
          <ShieldCheck size={18} aria-hidden="true" />
          Anyone with this link can view this one page, read only. It opens nothing else in Gravity, and you can turn it off at any time.
        </p>
        {error && (
          <p className="share-error small" role="alert">
            {error}
          </p>
        )}
      </div>
    </Sheet>
  )
}

function DetailSheet({ share: s, onClose, onChange, onDelete }: { share: Share; onClose: () => void; onChange: (s: Share) => void; onDelete: () => void }) {
  const api = usePlannerApi()
  const { ask, dialog } = useConfirm()
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  const act = async (fn: () => Promise<void>) => {
    setBusy(true)
    setStatus('')
    try {
      await fn()
    } catch (e) {
      setStatus((e as Error).message || 'Something went wrong')
    } finally {
      setBusy(false)
    }
  }
  const update = (patch: Partial<Share>) => act(async () => onChange((await api.put<{ share: Share }>(`/shares/${s.id}`, patch)).share))
  const shown = Object.entries({ Photos: s.show.photos, 'Store links': s.show.links, Costs: s.show.costs, Priority: s.show.priority })

  return (
    <Sheet
      open
      onClose={onClose}
      title={s.label}
      subtitle={scopeText(s)}
      footer={
        <>
          <button type="button" className="btn btn-danger btn-sm" disabled={busy} onClick={() => ask({ title: 'Delete this link?', message: 'It stops working right away and leaves your Shared links list.', confirmLabel: 'Delete', danger: true, onConfirm: () => act(async () => (await api.del(`/shares/${s.id}`), onDelete())) })}>
            Delete
          </button>
          <div className="spacer" />
          <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={() => update({ enabled: !s.enabled })}>
            {s.enabled ? 'Turn off' : 'Turn on'}
          </button>
        </>
      }
    >
      <div className="share-form">
        <div className="share-badges">
          <span className={'badge ' + (s.active ? 'green' : 'red')}>{s.active ? 'Active' : s.enabled ? 'Ended' : 'Turned off'}</span>
          <span className="badge">{endsText(s)}</span>
        </div>
        <input className="input" readOnly value={shareUrl(s)} aria-label="Link" onFocus={(e) => e.currentTarget.select()} />
        <div className="share-actions">
          <button type="button" className="btn btn-sm" disabled={!s.active} onClick={() => sendLink(s).then(setStatus)}>
            <Share2 size={16} /> Send
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigator.clipboard.writeText(shareUrl(s)).then(() => setStatus('Link copied'))}>
            <Copy size={16} /> Copy link
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={busy}
            onClick={() => ask({ title: 'Make a new link?', message: 'The old link stops working right away. Send the new one to whoever should still see the list.', confirmLabel: 'New link', onConfirm: () => act(async () => onChange((await api.post<{ share: Share }>(`/shares/${s.id}/rotate`)).share)) })}
          >
            <RefreshCw size={16} /> New link
          </button>
        </div>
        {status && (
          <p className="muted small" role="status">
            {status}
          </p>
        )}

        <div className="share-stats">
          <div>
            <strong>{s.visits}</strong>
            <span className="muted small">visit{s.visits === 1 ? '' : 's'}</span>
          </div>
          <div>
            <strong className="share-last">{ago(s.lastVisitAt).replace('Opened ', '')}</strong>
            <span className="muted small">last visit</span>
          </div>
        </div>

        <div>
          <span className="eyebrow">What they see</span>
          <p className="small">{shown.map(([k, v]) => `${k}: ${v ? 'shown' : 'hidden'}`).join(' · ')}</p>
          <a className="subtle-link" href={shareUrl(s)} target="_blank" rel="noreferrer">
            Preview the page
          </a>
        </div>

        {s.recentVisits.length > 0 && (
          <div>
            <span className="eyebrow">Recent visits</span>
            <ul className="share-visits small">
              {s.recentVisits.slice(0, 8).map((t, i) => (
                <li key={i}>{new Date(t * 1000).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</li>
              ))}
            </ul>
          </div>
        )}
        <p className="muted small">New link gives this list a fresh address, for when the old one was forwarded. The old one stops working at once.</p>
      </div>
      {dialog}
    </Sheet>
  )
}
