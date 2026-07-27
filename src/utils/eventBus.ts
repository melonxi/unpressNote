import mitt from 'mitt'
import type { NoteSearchNavigationTarget } from '@/services/search/searchNavigation'

type AppEvents = {
  'copy-to-doc-chat': string
  'navigate-to-note-match': NoteSearchNavigationTarget
  'open-global-search': { query?: string }
}

const emitter = mitt<AppEvents>()

export default emitter
