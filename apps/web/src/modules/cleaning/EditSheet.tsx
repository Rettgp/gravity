import { useState } from 'react';
import type { CleaningPatch, CleaningTask } from '@gravity/shared';
import { Sheet } from '../../components/Sheet';
import { CategoryPicker, canonical } from './CategoryPicker';

const PRESETS = [[7, 'Weekly'], [14, '2 weeks'], [30, 'Monthly'], [90, '3 months']] as const;

export function EditSheet({ task, categories, onSave, onClose }: { task: CleaningTask; categories: string[]; onSave: (patch: CleaningPatch) => void; onClose: () => void }) {
  const [title, setTitle] = useState(task.title);
  const [category, setCategory] = useState(task.category);
  const [every, setEvery] = useState(String(task.everyDays));
  const [expires, setExpires] = useState(task.expires);
  const n = Number(every);
  const ok = title.trim() && category.trim() && Number.isInteger(n) && n >= 1 && n <= 3650 && expires;

  return (
    <Sheet
      title="Edit task"
      subtitle={task.title}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          <span className="spacer" />
          <button className="btn" type="submit" form="cl-edit" disabled={!ok}>
            Save
          </button>
        </>
      }
    >
      <form
        id="cl-edit"
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (ok) onSave({ title: title.trim(), category: canonical(category, categories), everyDays: n, expires });
        }}
      >
        <label className="field">
          Title
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} />
        </label>
        <div className="cl-pick" role="group" aria-label="Category or location">
          <span className="muted">Category or location</span>
          <CategoryPicker value={category} categories={categories} onChange={setCategory} />
        </div>
        <label className="field">
          Expiry date (marked as old from this day)
          <input className="input" type="date" max="9999-12-31" value={expires} onChange={(e) => setExpires(e.target.value)} />
        </label>
        <label className="field">
          After it is completed, goes old again in (days)
          <input className="input" type="number" inputMode="numeric" min={1} max={3650} value={every} onChange={(e) => setEvery(e.target.value)} />
        </label>
        <div className="cl-presets">
          {PRESETS.map(([d, label]) => (
            <button key={d} type="button" className="chip" aria-pressed={n === d} onClick={() => setEvery(String(d))}>
              {label}
            </button>
          ))}
        </div>
      </form>
    </Sheet>
  );
}
