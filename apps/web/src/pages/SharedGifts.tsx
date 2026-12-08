import '../styles/planner.css';
import { ExternalLink, Eye, Link2Off } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Wordmark } from '../components/Brand';
import { GiftImage } from '../modules/planner/components/GiftImage';
import { money } from '../modules/planner/lib/format';

type SharedGift = { id: string; recipient: string; idea: string; store?: string; image?: string; link?: string; cost?: number; priority?: string };
type SharedList = { label: string; year: number; occasion: 'christmas' | 'birthday'; family?: string; currency: string; show: { photos: boolean; costs: boolean }; gifts: SharedGift[] };

const PRIORITIES = ['High', 'Medium', 'Low'];
const rank = (g: SharedGift) => (g.priority && PRIORITIES.includes(g.priority) ? PRIORITIES.indexOf(g.priority) : PRIORITIES.length);

/**
 * The public, read-only page a gift share link opens (/s/<token>). No sign-in: the server decides what is in it
 * (see services/planner/src/shares.ts), so this page only lays out what it is given.
 */
export function SharedGifts() {
  const { token = '' } = useParams();
  const [data, setData] = useState<SharedList | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/share/' + encodeURIComponent(token), { credentials: 'omit', referrerPolicy: 'no-referrer' })
      .then((r) => (r.ok ? (r.json() as Promise<SharedList>) : Promise.reject(new Error(String(r.status)))))
      .then((d) => !cancelled && setData(d))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, [token]);

  useEffect(() => {
    document.title = data ? `Gift list for ${data.label}` : 'Gift list';
  }, [data]);

  if (failed) {
    return (
      <main className="planner shared-page">
        <Wordmark />
        <section className="card shared-missing" role="alert">
          <span className="shared-missing-icon" aria-hidden="true">
            <Link2Off size={26} />
          </span>
          <h1>This gift list link isn't working</h1>
          <p className="muted">It may have ended, been turned off, or been copied wrong. Ask the person who sent it for a new link.</p>
        </section>
      </main>
    );
  }
  if (!data) return <div className="splash" aria-busy="true" />;

  const m = (v: number) => money(v, data.currency);
  const groups = new Map<string, SharedGift[]>();
  for (const g of [...data.gifts].sort((a, b) => a.recipient.localeCompare(b.recipient) || rank(a) - rank(b) || a.idea.localeCompare(b.idea))) {
    groups.set(g.recipient, [...(groups.get(g.recipient) ?? []), g]);
  }
  const total = data.gifts.reduce((s, g) => s + (g.cost ?? 0), 0);
  const costs = data.show.costs && data.gifts.some((g) => g.cost !== undefined);
  const occasion = data.occasion === 'christmas' ? `Christmas ${data.year}` : `Birthdays ${data.year}`;

  return (
    <main className="planner shared-page">
      <div className="shared-top">
        <Wordmark />
        <span className="badge">
          <Eye size={14} aria-hidden="true" /> View only
        </span>
      </div>
      <header>
        <p className="eyebrow">
          {occasion}
          {data.family ? ` · from ${data.family}` : ''}
        </p>
        <h1 className="shared-title">Gift list for {data.label}</h1>
        <p className="page-sub">
          {data.gifts.length} gift{data.gifts.length === 1 ? '' : 's'} · {groups.size} {groups.size === 1 ? 'person' : 'people'}
          {costs ? ` · ${m(total)}` : ''}
        </p>
      </header>

      {data.gifts.length === 0 && <p className="card shared-empty muted">There are no gifts on this list yet.</p>}
      {[...groups].map(([recipient, gifts]) => (
        <section key={recipient} className="card shared-group" aria-labelledby={'r-' + recipient}>
          <div className="shared-group-head">
            <h2 id={'r-' + recipient} className="section-title">
              {recipient}
            </h2>
            {costs && <strong>{m(gifts.reduce((s, g) => s + (g.cost ?? 0), 0))}</strong>}
          </div>
          {gifts.map((g) => (
            <article key={g.id} className="shared-gift">
              {data.show.photos && <GiftImage className="shared-thumb" src={g.image} lazy />}
              <div className="shared-gift-main">
                <h3>{g.idea}</h3>
                <p className="muted small">{[g.cost !== undefined ? m(g.cost) : '', g.store ?? '', g.priority ? `${g.priority} priority` : ''].filter(Boolean).join(' · ')}</p>
                {g.link && (
                  <a className="btn btn-ghost btn-sm shared-store" href={g.link} target="_blank" rel="noopener noreferrer">
                    Open store <ExternalLink size={14} aria-hidden="true" />
                  </a>
                )}
              </div>
            </article>
          ))}
        </section>
      ))}
      <p className="muted small shared-foot">This page updates as the list changes. Please keep the link to yourself.</p>
    </main>
  );
}
