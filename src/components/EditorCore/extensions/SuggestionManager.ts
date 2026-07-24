import { VueRenderer } from '@tiptap/vue-3'
import type { Editor, Range } from '@tiptap/core'
import type { SuggestionKeyDownProps, SuggestionProps } from '@tiptap/suggestion'
import tippy from 'tippy.js'
import type { Instance } from 'tippy.js'
import CommandsList from '../SlashCommandsList.vue'

export type SuggestionItems<TItem> = (props: { query: string }) => TItem[] | Promise<TItem[]>

export type SuggestionCommand<TSelected> = (props: {
  editor: Editor
  range: Range
  props: TSelected
}) => void

function clientRect(props: SuggestionProps): () => DOMRect {
  return () => props.clientRect?.() ?? new DOMRect()
}

export const createSuggestion = <TItem, TSelected = TItem>(
  items: SuggestionItems<TItem>,
  command: SuggestionCommand<TSelected>,
  char: string,
) => {
  return {
    char,
    items: ({ query }: { query: string }) => {
      return items({ query })
    },
    command: ({ editor, range, props }: { editor: Editor; range: Range; props: TSelected }) => {
      command({ editor, range, props })
    },
    render: () => {
      let component: VueRenderer | null = null
      let popup: Instance[] | null = null

      return {
        onStart: (props: SuggestionProps<TItem, TSelected>) => {
          component = new VueRenderer(CommandsList, {
            props,
            editor: props.editor,
          })

          popup = tippy('body', {
            getReferenceClientRect: clientRect(props),
            appendTo: () => document.body,
            content: component.element ?? '',
            showOnCreate: true,
            interactive: true,
            trigger: 'manual',
            placement: 'bottom-start',
          })
        },
        onUpdate(props: SuggestionProps<TItem, TSelected>) {
          component?.updateProps(props)

          popup?.[0]?.setProps({
            getReferenceClientRect: clientRect(props),
          })
        },
        onKeyDown(props: SuggestionKeyDownProps) {
          if (props.event.key === 'Escape') {
            popup?.[0]?.hide()
            return true
          }

          return Boolean(component?.ref?.onSuggestionKeyDown(props))
        },
        onExit() {
          popup?.[0]?.destroy()
          component?.destroy()
        },
      }
    },
  }
}
