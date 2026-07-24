import { VueRenderer } from '@tiptap/vue-3'
import type { Instance } from 'tippy.js'
import tippy from 'tippy.js'
import type { SuggestionKeyDownProps, SuggestionOptions, SuggestionProps } from '@tiptap/suggestion'

import CommandsList from './CommandsList.vue'
import type { SlashCommand } from './commands'

type SlashSuggestionProps = SuggestionProps<SlashCommand, SlashCommand>
type SlashSuggestionOptions = Omit<SuggestionOptions<SlashCommand, SlashCommand>, 'editor'>
type CommandInvocation = Parameters<SlashCommand['command']>[0]

interface CommandsListRef {
  onKeyDown(props: SuggestionKeyDownProps): boolean
}

function hasOnKeyDown(value: unknown): value is CommandsListRef {
  if (!value || typeof value !== 'object' || !('onKeyDown' in value)) return false
  return typeof (value as { onKeyDown?: unknown }).onKeyDown === 'function'
}

const suggestion: SlashSuggestionOptions = {
  items: ({ query }: { query: string }): SlashCommand[] => {
    return [
      {
        title: 'Heading 1',
        command: ({ editor, range }: CommandInvocation) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .setNode('heading', { level: 1 })
            .run()
        },
      },
      {
        title: 'Heading 2',
        command: ({ editor, range }: CommandInvocation) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .setNode('heading', { level: 2 })
            .run()
        },
      },
      {
        title: 'Bold',
        command: ({ editor, range }: CommandInvocation) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .setMark('bold')
            .run()
        },
      },
      {
        title: 'Italic',
        command: ({ editor, range }: CommandInvocation) => {
          editor
            .chain()
            .focus()
            .deleteRange(range)
            .setMark('italic')
            .run()
        },
      },
    ].filter(item => item.title.toLowerCase().startsWith(query.toLowerCase())).slice(0, 10)
  },

  render: () => {
    let component: VueRenderer | null = null
    let popup: Instance | null = null

    return {
      onStart: (props: SlashSuggestionProps) => {
        component = new VueRenderer(CommandsList, {
          // using vue 2:
          // parent: this,
          // propsData: props,
          props,
          editor: props.editor,
        })

        if (!props.clientRect) {
          return
        }
        const componentElement = component.element
        if (!componentElement) return

        const clientRect = props.clientRect
        popup = tippy(document.body, {
          getReferenceClientRect: () => clientRect() ?? new DOMRect(),
          appendTo: () => document.body,
          content: componentElement,
          showOnCreate: true,
          interactive: true,
          trigger: 'manual',
          placement: 'bottom-start',
        })
      },

      onUpdate(props: SlashSuggestionProps) {
        component?.updateProps(props)

        if (!props.clientRect) {
          return
        }

        const clientRect = props.clientRect
        popup?.setProps({
          getReferenceClientRect: () => clientRect() ?? new DOMRect(),
        })
      },

      onKeyDown(props: SuggestionKeyDownProps) {
        if (props.event.key === 'Escape') {
          popup?.hide()

          return true
        }

        return hasOnKeyDown(component?.ref) ? component.ref.onKeyDown(props) : false
      },

      onExit() {
        popup?.destroy()
        component?.destroy()
      },
    }
  },
}

export default suggestion
