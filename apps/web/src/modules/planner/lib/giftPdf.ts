import type { Item } from '../data/PlannerContext'
import { giftCost, hasCost } from '../data/derived'
import { prioRank } from '../data/giftTags'
import { money } from './format'

/** The gifts a buyer's export lists, grouped by recipient in print order. Shared by the print page and the PDF. */
export function giftGroups(gifts: Item[], buyer: string | null) {
  const key = (v: unknown) => String(v ?? '').trim().toLowerCase()
  const list = gifts.filter((g) => buyer == null || key(g.buyer) === key(buyer)).sort((a, b) => String(a.recipient).localeCompare(b.recipient) || prioRank(a) - prioRank(b) || String(a.idea).localeCompare(b.idea))
  const byRecipient = new Map<string, Item[]>()
  for (const g of list) {
    const r = String(g.recipient ?? '').trim() || 'No recipient'
    byRecipient.set(r, [...(byRecipient.get(r) ?? []), g])
  }
  return { list, byRecipient }
}

export const httpLink = (link: unknown) => {
  try {
    const url = new URL(String(link ?? '').trim())
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : ''
  } catch {
    return ''
  }
}

/** A store photo as a JPEG data URL, or null when the store does not allow cross-origin reads (most block it). */
async function photo(src: string | undefined): Promise<string | null> {
  if (!src) return null
  try {
    const res = await fetch(src, { mode: 'cors', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(6000) })
    if (!res.ok) return null
    const bmp = await createImageBitmap(await res.blob())
    const s = Math.min(1, 240 / Math.max(bmp.width, bmp.height))
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * s)
    c.height = Math.round(bmp.height * s)
    const ctx = c.getContext('2d')!
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, c.width, c.height)
    ctx.drawImage(bmp, 0, 0, c.width, c.height)
    return c.toDataURL('image/jpeg', 0.85)
  } catch {
    return null
  }
}

/** The gift export as a real PDF file (vector text, tappable links), for saving on phones where printing is not offered. */
export async function giftPdf(gifts: Item[], buyer: string | null, title: string, currency: string): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const { list, byRecipient } = giftGroups(gifts, buyer)
  const photos = new Map(await Promise.all(list.map(async (g) => [g.id, await photo(g.image)] as const)))
  const m = (v: unknown) => money(v, currency)

  const pdf = new jsPDF({ unit: 'pt', format: 'letter' })
  const W = pdf.internal.pageSize.getWidth()
  const H = pdf.internal.pageSize.getHeight()
  const M = 40
  let y = M
  const room = (h: number) => {
    if (y + h > H - M) {
      pdf.addPage()
      y = M
    }
  }
  const font = (size: number, style: 'normal' | 'bold' = 'normal', gray = 30) => {
    pdf.setFont('helvetica', style).setFontSize(size).setTextColor(gray)
  }

  font(11, 'normal', 120)
  pdf.text(title, M, y + 11)
  font(20, 'bold')
  pdf.text(buyer ? `Gifts for ${buyer} to buy` : 'All gifts', M, y + 36)
  font(10, 'normal', 120)
  pdf.text(`Saved ${new Date().toLocaleDateString()} · ${list.length} gift${list.length === 1 ? '' : 's'} · ${byRecipient.size} recipient${byRecipient.size === 1 ? '' : 's'}`, M, y + 54)
  y += 72
  if (list.length === 0) {
    font(11, 'normal', 120)
    pdf.text(`No gifts assigned to ${buyer} yet.`, M, y + 12)
  }

  const heading = (left: string, right: string) => {
    room(60)
    font(14, 'bold')
    pdf.text(left, M, y + 14)
    pdf.text(right, W - M, y + 14, { align: 'right' })
    pdf.setDrawColor(200).line(M, y + 20, W - M, y + 20)
    y += 30
  }

  const THUMB = 54
  const X = M + THUMB + 12
  const LABEL = 56
  const valueW = W - M - X - LABEL
  for (const [recipient, gs] of byRecipient) {
    heading(recipient, m(gs.reduce((sum, g) => sum + giftCost(g), 0)))
    for (const g of gs) {
      font(10)
      const link = httpLink(g.link)
      const rows = (
        [
          ['Cost', hasCost(g) ? m(giftCost(g)) : ''],
          ['Priority', String(g.priority ?? '')],
          ['Notes', String(g.notes ?? '')],
          ['Link', link || String(g.link ?? '').trim()],
        ] as const
      )
        .filter(([, v]) => v)
        .map(([k, v]) => [k, pdf.splitTextToSize(v, valueW) as string[]] as const)
      font(12, 'bold')
      const idea = pdf.splitTextToSize(String(g.idea ?? ''), W - M - X) as string[]
      const h = Math.max(THUMB, idea.length * 15 + rows.reduce((n, [, ls]) => n + ls.length * 13, 0)) + 14
      room(Math.min(h, H - 2 * M))

      const img = photos.get(g.id)
      pdf.setDrawColor(220).roundedRect(M, y, THUMB, THUMB, 4, 4)
      if (img) {
        const p = pdf.getImageProperties(img)
        const s = Math.min((THUMB - 4) / p.width, (THUMB - 4) / p.height)
        pdf.addImage(img, 'JPEG', M + (THUMB - p.width * s) / 2, y + (THUMB - p.height * s) / 2, p.width * s, p.height * s)
      }

      let ty = y + 11
      pdf.text(idea, X, ty)
      ty += idea.length * 15
      for (const [k, ls] of rows) {
        font(10, 'normal', 120)
        pdf.text(k, X, ty)
        font(10, 'normal', k === 'Link' && link ? 20 : 30)
        for (const l of ls) {
          if (ty > H - M) {
            pdf.addPage()
            ty = M + 10
            y = -1e9 // the gift now ends on this page, below ty
          }
          if (k === 'Link' && link) pdf.setTextColor(30, 80, 160).textWithLink(l, X + LABEL, ty, { url: link })
          else pdf.text(l, X + LABEL, ty)
          ty += 13
        }
      }
      y = Math.max(y + THUMB, ty - 4) + 10
      pdf.setDrawColor(230).line(M, y - 4, W - M, y - 4)
      y += 4
    }
  }
  if (list.length > 0) heading('Grand total', m(list.reduce((sum, g) => sum + giftCost(g), 0)))
  return pdf.output('blob')
}
