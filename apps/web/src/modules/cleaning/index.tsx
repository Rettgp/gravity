import { useCallback, useEffect, useState } from 'react';
import { CircleCheck, Sparkles, TriangleAlert } from 'lucide-react';
import { addDays, cleaningStatus, completed, type CleaningTask } from '@gravity/shared';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { Icon } from '../../components/Icon';
import { localToday } from '../../lib/dates';
import '../../styles/cleaning.css';
import { useCleaning } from './api';
import { CategoryPicker, canonical } from './CategoryPicker';
import { EditSheet } from './EditSheet';
import { TaskRow, type Side } from './TaskRow';

/** A new task only needs a title: it starts weekly, and Edit changes that. */
const DEFAULT_DAYS = 7;
const VIEW_KEY = 'gravity:cleaning-view';
type View = 'status' | 'category';

const STATUSES = [
  { key: 'old', label: 'Expired', icon: TriangleAlert },
  { key: 'soon', label: 'Near expired', icon: Sparkles },
  { key: 'done', label: 'Done', icon: CircleCheck },
] as const;
type Status = (typeof STATUSES)[number]['key'];
const toggle = <T,>(list: T[], x: T) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

export default function CleaningModule() {
  const c = useCleaning();
  const today = localToday();
  const [text, setText] = useState('');
  const [category, setCategory] = useState('');
  const [view, setView] = useState<View>(() => (localStorage.getItem(VIEW_KEY) === 'category' ? 'category' : 'status'));
  const [picked, setPicked] = useState<string[]>([]);
  const [statuses, setStatuses] = useState<Status[]>([]);
  const [open, setOpen] = useState<{ id: string; side: Side } | null>(null);
  const [editing, setEditing] = useState<CleaningTask | null>(null);
  const [deleting, setDeleting] = useState<CleaningTask | null>(null);
  const closeDelete = useCallback(() => setDeleting(null), []); // stable: ConfirmDialog re-focuses when it changes
  const closeEdit = useCallback(() => setEditing(null), []);

  // One card open at a time: touching anywhere else slides it shut, as on iOS.
  useEffect(() => {
    if (!open) return;
    const shut = (e: PointerEvent) => !(e.target as Element).closest(`[data-task="${open.id}"]`) && setOpen(null);
    document.addEventListener('pointerdown', shut);
    return () => document.removeEventListener('pointerdown', shut);
  }, [open]);

  const all = [...(c.data ?? [])].sort((a, b) => a.expires.localeCompare(b.expires) || a.title.localeCompare(b.title));
  const tone = (t: CleaningTask) => cleaningStatus(t, today).tone;
  const categories = [...new Set(all.map((t) => t.category))].sort((a, b) => a.localeCompare(b));
  const cats = picked.filter((p) => categories.includes(p)); // a category whose last task is gone must not keep filtering
  // Done = cleaned and still fresh, so every task matches at most one status; a new task nobody has cleaned matches none.
  const statusOf = (t: CleaningTask): Status | null => {
    const k = tone(t);
    return k !== 'fresh' ? k : t.lastDone ? 'done' : null;
  };
  const clear = () => {
    setPicked([]);
    setStatuses([]);
  };
  const tasks = all.filter((t) => (!cats.length || cats.includes(t.category)) && (!statuses.length || statuses.includes(statusOf(t)!)));
  const old = tasks.filter((t) => tone(t) === 'old');
  const rest = tasks.filter((t) => tone(t) !== 'old');
  // Tasks are sorted by expiry, so the category that needs cleaning soonest comes first.
  const groups = [...new Set(tasks.map((t) => t.category))];
  const failed = [c.add, c.patch].find((m) => m.isError); // a failed delete shows in its own dialog

  const list = (items: CleaningTask[]) => (
    <ul className="cl-list">
      {items.map((t) => (
        <TaskRow
          key={t.id}
          task={t}
          today={today}
          showCategory={view === 'status'}
          open={open?.id === t.id ? open.side : null}
          onOpen={(side) => setOpen(side && { id: t.id, side })}
          onDone={() => {
            setOpen(null);
            c.patch.mutate({ id: t.id, ...completed(t, localToday()) });
          }}
          onEdit={() => {
            setOpen(null);
            setEditing(t);
          }}
          onDelete={() => {
            setOpen(null);
            setDeleting(t);
          }}
        />
      ))}
    </ul>
  );

  return (
    <div className="page">
      <header className="page-head">
        <p className="muted">What is due for a clean?</p>
        <h1>Cleaning</h1>
      </header>

      {all.length > 0 && (
        <div className="cl-stats" role="group" aria-label="Filter by status">
          {STATUSES.map((s) => (
            <button key={s.key} type="button" className={'card ' + s.key} aria-pressed={statuses.includes(s.key)} onClick={() => setStatuses(toggle(statuses, s.key))}>
              <s.icon size={20} aria-hidden="true" />
              <b>{all.filter((t) => statusOf(t) === s.key).length}</b>
              <span>{s.label}</span>
            </button>
          ))}
        </div>
      )}

      <form
        className="card cl-add"
        onSubmit={(e) => {
          e.preventDefault();
          const cat = canonical(category, categories);
          if (!text.trim() || !cat) return;
          setCategory(cat);
          c.add.mutate({ title: text.trim(), category: cat, everyDays: DEFAULT_DAYS, expires: addDays(localToday(), DEFAULT_DAYS) }, { onSuccess: () => setText('') });
        }}
      >
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a cleaning task" aria-label="Task title" maxLength={80} />
        {/* Keyed: once a new category exists, the picker goes back to the dropdown with it selected. */}
        <CategoryPicker key={categories.join('|')} value={category} categories={categories} onChange={setCategory} />
        <button className="btn" type="submit" disabled={!text.trim() || !category.trim() || c.add.isPending}>
          <Icon name="plus" size={18} /> Add
        </button>
      </form>
      {c.isError && <p className="jr-error" role="alert">Could not load the cleaning tasks.</p>}
      {failed && <p className="jr-error" role="alert">{failed.error?.message}</p>}
      {c.isSuccess && all.length === 0 && <p className="card muted">No tasks yet. Add one above, like “Clean the bathroom”. It repeats weekly until you edit it.</p>}

      {all.length > 0 && (
        <div className="cl-bar">
          {categories.length > 1 && (
            <div className="cl-cats" data-carousel role="group" aria-label="Filter by category">
              <button type="button" className="chip" aria-pressed={cats.length === 0} onClick={() => setPicked([])}>
                All
              </button>
              {categories.map((n) => (
                <button key={n} type="button" className="chip" aria-pressed={cats.includes(n)} onClick={() => setPicked(toggle(cats, n))}>
                  {n}
                </button>
              ))}
            </div>
          )}
          <div className="segmented" role="group" aria-label="Group tasks">
            {([['status', 'By status'], ['category', 'By category']] as const).map(([v, label]) => (
              <button
                key={v}
                type="button"
                className={view === v ? 'on' : ''}
                aria-pressed={view === v}
                onClick={() => {
                  setView(v);
                  localStorage.setItem(VIEW_KEY, v);
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
      )}
      {all.length > 0 && tasks.length === 0 && (
        <div className="card cl-none">
          <p className="muted">No tasks match these filters.</p>
          <button type="button" className="btn btn-ghost btn-sm" onClick={clear}>
            Clear filters
          </button>
        </div>
      )}

      {view === 'category' &&
        groups.map((g) => {
          const items = tasks.filter((t) => t.category === g);
          const due = items.filter((t) => tone(t) === 'old').length;
          return (
            <section key={g} aria-label={g}>
              <h2 className="section-title cl-group">
                {g} {due > 0 ? <span className="cl-due">{due} old</span> : <span className="cl-n">{items.length}</span>}
              </h2>
              {list(items)}
            </section>
          );
        })}
      {view === 'status' && old.length > 0 && (
        <section aria-label="Needs cleaning">
          <h2 className="section-title cl-group cl-old-title">
            Needs cleaning <span className="cl-due">{old.length}</span>
          </h2>
          {list(old)}
        </section>
      )}
      {view === 'status' && rest.length > 0 && (
        <section aria-label="Up to date">
          <h2 className="section-title cl-group">
            Up to date <span className="cl-n">{rest.length}</span>
          </h2>
          {list(rest)}
        </section>
      )}
      {tasks.length > 0 && <p className="muted cl-hint">Swipe a task right to complete it, left to edit or delete.</p>}

      {editing && (
        <EditSheet
          task={editing}
          categories={categories}
          onClose={closeEdit}
          onSave={(p) => {
            c.patch.mutate({ id: editing.id, ...p });
            closeEdit();
          }}
        />
      )}
      {deleting && (
        <ConfirmDialog
          title="Delete this task?"
          message={`“${deleting.title}” will be removed for the whole family.`}
          confirmLabel="Delete"
          danger
          onConfirm={async () => {
            await c.remove.mutateAsync(deleting.id);
            setDeleting(null);
          }}
          onCancel={closeDelete}
        />
      )}
    </div>
  );
}
