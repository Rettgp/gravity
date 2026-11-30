import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CleaningInput, CleaningPatch, CleaningTask } from '@gravity/shared';
import { useFetcher } from '../../lib/api';

const KEY = ['cleaning'];
const path = (id: string) => '/api/cleaning/tasks/' + encodeURIComponent(id);

export function useCleaning() {
  const f = useFetcher();
  const qc = useQueryClient();
  const query = useQuery({ queryKey: KEY, queryFn: () => f<CleaningTask[]>('/api/cleaning/tasks') });
  const write = (fn: (tasks: CleaningTask[]) => CleaningTask[]) => qc.setQueryData<CleaningTask[]>(KEY, (old) => fn(old ?? []));
  // Only reload once the last in-flight change has landed, so a slow reply cannot undo a newer one.
  const settle = () => (qc.isMutating({ mutationKey: KEY }) <= 1 ? qc.invalidateQueries({ queryKey: KEY }) : undefined);

  const add = useMutation({
    mutationKey: KEY,
    mutationFn: (input: CleaningInput) => f<CleaningTask>('/api/cleaning/tasks', { method: 'POST', body: input }),
    onSettled: settle,
  });
  const patch = useMutation({
    mutationKey: KEY,
    mutationFn: ({ id, ...body }: CleaningPatch & { id: string }) => f<CleaningTask>(path(id), { method: 'PATCH', body }),
    onMutate: async (p) => {
      await qc.cancelQueries({ queryKey: KEY });
      write((tasks) => tasks.map((t) => (t.id === p.id ? { ...t, ...p } : t)));
    },
    onSettled: settle,
  });
  const remove = useMutation({
    mutationKey: KEY,
    mutationFn: (id: string) => f<void>(path(id), { method: 'DELETE' }),
    onSuccess: (_r, id) => write((tasks) => tasks.filter((t) => t.id !== id)),
    onSettled: settle,
  });
  return { ...query, add, patch, remove };
}
