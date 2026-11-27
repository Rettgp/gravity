import { AnimatePresence } from 'motion/react'
import { NotebookPen } from 'lucide-react'
import { ItemForm, type Field } from '../components/ItemForm'
import { AddButton, Empty, Fab, ListCard, PageHeader } from '../components/ui'
import { useEditor } from '../components/useEditor'
import { useCollection } from '../data/PlannerContext'
import { useOccasion } from '../data/family'

const FIELDS: Field[] = [
  { key: 'title', label: 'Title', placeholder: 'Optional' },
  { key: 'text', label: 'Note', type: 'textarea', rows: 6, required: true, placeholder: 'Anything you want to remember…' },
]

/** Private scratch notes: the server keeps each note visible only to whoever wrote it. */
export default function Notes() {
  const { col } = useOccasion()
  const { items, save, remove } = useCollection(col('notes'))
  const ed = useEditor()
  const add = () => ed.add()
  const sorted = [...items].sort((a, b) => Number(b.updatedAt ?? 0) - Number(a.updatedAt ?? 0))

  return (
    <div>
      <PageHeader title="Notes" subtitle="Private: only you can see these." action={<AddButton label="Add Note" onClick={add} />} />
      {sorted.length === 0 ? (
        <Empty icon={<NotebookPen size={28} />} title="No notes yet" text="Jot down ideas, sizes or anything you want to remember." action={<AddButton label="Add Note" onClick={add} />} />
      ) : (
        <div className="list">
          <AnimatePresence initial={false}>
            {sorted.map((n) => (
              <ListCard key={n.id} onClick={() => ed.edit(n)}>
                <div className="lc-main">
                  {n.title && <div className="lc-title">{n.title}</div>}
                  <div className={n.title ? 'small muted' : 'lc-title'} style={{ whiteSpace: 'pre-wrap' }}>{n.text}</div>
                </div>
              </ListCard>
            ))}
          </AnimatePresence>
        </div>
      )}
      <Fab label="Add note" onClick={add} />
      <ItemForm open={ed.open} onClose={ed.close} item={ed.item} title={ed.item ? 'Edit note' : 'New note'} fields={FIELDS} onSave={save} onDelete={(i) => remove(i.id)} />
    </div>
  )
}
