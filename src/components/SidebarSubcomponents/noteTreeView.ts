import type { TreeNote } from '@/store/noteStore'

export function filterNoteTree(notes: TreeNote[], query: string): TreeNote[] {
  const normalizedQuery = query.trim().toLocaleLowerCase()
  if (!normalizedQuery) return notes

  return notes.flatMap((note) => {
    const children = filterNoteTree(note.children ?? [], normalizedQuery)
    if (note.title.toLocaleLowerCase().includes(normalizedQuery) || children.length) {
      return [{ ...note, children }]
    }
    return []
  })
}

export function getAllNoteIds(notes: TreeNote[]): string[] {
  return notes.flatMap(note => [note.id, ...getAllNoteIds(note.children ?? [])])
}

export function resolveDropParentId(
  targetNote: Pick<TreeNote, 'id' | 'parent_id'>,
  dropType: 'before' | 'after' | 'inner',
): string {
  return String(dropType === 'inner' ? targetNote.id : targetNote.parent_id)
}
