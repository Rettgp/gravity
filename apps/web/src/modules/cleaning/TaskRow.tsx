import { useEffect, type FocusEvent } from 'react';
import { animate, motion, useMotionValue, type PanInfo } from 'motion/react';
import { Check, CircleCheck, Pencil, Sparkles, Trash2, TriangleAlert } from 'lucide-react';
import { cleaningStatus, type CleaningTask } from '@gravity/shared';

/** Tray widths; must match .cl-lead and .cl-trail in cleaning.css. */
const LEAD = 148;
const TRAIL = 168;
/** Mouse users get the actions as buttons in the row instead (same query as cleaning.css). */
const MOUSE = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

export type Side = 'lead' | 'trail' | null;
interface Props {
  task: CleaningTask;
  today: string;
  /** Off when the card already sits under its category's heading. */
  showCategory: boolean;
  open: Side;
  onOpen: (side: Side) => void;
  onDone: () => void;
  onEdit: () => void;
  onDelete: () => void;
}

const short = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const days = (n: number) => n + (n === 1 ? ' day' : ' days');

/** Swipe right for "Mark as completed", left for Edit and Delete, like an iOS list. */
export function TaskRow({ task, today, showCategory, open, onOpen, onDone, onEdit, onDelete }: Props) {
  const { daysLeft, tone } = cleaningStatus(task, today);
  const Icon = tone === 'old' ? TriangleAlert : tone === 'soon' ? Sparkles : CircleCheck;
  const x = useMotionValue(0);
  const settle = (side: Side) => {
    if (MOUSE) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    animate(x, side === 'lead' ? LEAD : side === 'trail' ? -TRAIL : 0, still ? { duration: 0 } : { type: 'spring', stiffness: 520, damping: 44 });
  };
  useEffect(() => settle(open), [open]);

  const onDragEnd = (_e: unknown, info: PanInfo) => {
    const at = x.get() + info.velocity.x * 0.15; // a quick flick counts even when it is short
    const side: Side = open !== 'trail' && at > LEAD / 2 ? 'lead' : open !== 'lead' && at < -TRAIL / 2 ? 'trail' : null;
    onOpen(side);
    settle(side); // `open` may not have changed, so the effect alone would leave the card mid-way
  };

  // Keyboard and screen reader users reach the trays by focus; focus handed back by a closing dialog must not reopen them.
  const reveal = (e: FocusEvent, side: Side) => !MOUSE && e.target.matches(':focus-visible') && onOpen(side);

  return (
    <li className={'cl-row ' + tone} data-open={open ?? undefined} data-task={task.id}>
      <motion.div
        className="cl-track"
        style={{ x }}
        drag={MOUSE ? false : 'x'}
        dragDirectionLock
        dragMomentum={false}
        dragElastic={0.12}
        dragConstraints={{ left: open === 'lead' ? 0 : -TRAIL, right: open === 'trail' ? 0 : LEAD }}
        onDragEnd={onDragEnd}
      >
        <div className="cl-lead" onFocus={(e) => reveal(e, 'lead')}>
          <button className="cl-act done" onClick={onDone} aria-label={'Mark as completed: ' + task.title}>
            <Check size={20} aria-hidden="true" />
            <span>Mark as completed</span>
          </button>
        </div>
        <div className="cl-face">
          <span className="cl-icon" aria-hidden="true">
            <Icon size={20} />
          </span>
          <div className="cl-text">
            {showCategory && <span className="cl-cat">{task.category}</span>}
            <h3>{task.title}</h3>
            <p className="muted">
              <span>{task.lastDone ? 'Cleaned ' + short(task.lastDone) : 'Not cleaned yet'}</span> <span>Every {days(task.everyDays)}</span>
            </p>
          </div>
          <span className="cl-pill">{daysLeft > 0 ? days(daysLeft) + ' left' : daysLeft === 0 ? 'Due today' : days(-daysLeft) + ' overdue'}</span>
        </div>
        <div className="cl-trail" onFocus={(e) => reveal(e, 'trail')}>
          <button className="cl-act edit" onClick={onEdit} aria-label={'Edit: ' + task.title}>
            <Pencil size={20} aria-hidden="true" />
            <span>Edit</span>
          </button>
          <button className="cl-act del" onClick={onDelete} aria-label={'Delete: ' + task.title}>
            <Trash2 size={20} aria-hidden="true" />
            <span>Delete</span>
          </button>
        </div>
      </motion.div>
    </li>
  );
}
