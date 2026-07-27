import { ref } from 'vue'

export interface NoteSearchNavigationTarget {
  noteId: string
  query: string
  position: number | null
}

const pendingTarget = ref<NoteSearchNavigationTarget | null>(null)

export function queueNoteSearchNavigation(target: NoteSearchNavigationTarget): void {
  pendingTarget.value = target
}

export function peekNoteSearchNavigation(noteId: string): NoteSearchNavigationTarget | null {
  return pendingTarget.value?.noteId === noteId ? pendingTarget.value : null
}

export function clearNoteSearchNavigation(target: NoteSearchNavigationTarget): void {
  if (pendingTarget.value === target) pendingTarget.value = null
}
