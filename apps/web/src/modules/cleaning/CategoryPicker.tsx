import { useState } from 'react';

const NEW = '__new';
/** "kitchen " typed as a new category is the existing "Kitchen". */
export const canonical = (name: string, categories: string[]) => categories.find((c) => c.toLowerCase() === name.trim().toLowerCase()) ?? name.trim();

/** Dropdown of the categories in use, plus a text box to make a new one (the only choice when there are none yet). */
export function CategoryPicker({ value, categories, onChange }: { value: string; categories: string[]; onChange: (v: string) => void }) {
  const [fresh, setFresh] = useState(value !== '' && !categories.includes(value));
  const picked = fresh ? NEW : value;
  return (
    <>
      {categories.length > 0 && (
        <select
          className="input"
          aria-label="Category or location"
          required
          value={picked}
          onChange={(e) => {
            setFresh(e.target.value === NEW);
            onChange(e.target.value === NEW ? '' : e.target.value);
          }}
        >
          <option value="" disabled>
            Category
          </option>
          {categories.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
          <option value={NEW}>+ New category…</option>
        </select>
      )}
      {(fresh || categories.length === 0) && (
        <input className="input" aria-label="New category or location" placeholder="New category, like Kitchen" required maxLength={40} autoFocus={fresh && value === ''} value={value} onChange={(e) => onChange(e.target.value)} />
      )}
    </>
  );
}
