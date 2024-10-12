import { Extension } from '@tiptap/core'
import Suggestion from '@tiptap/suggestion'
import tippy from 'tippy.js'
import { VueRenderer } from '@tiptap/vue-3'
import SlashCommandsList from '../SlashCommandsList.vue'
import { GROUPS } from './groups'
import { useDocChatStore } from '../../../store/docChatStore'
import { useNoteStore } from '../../../store/noteStore'

export const SlashCommands = Extension.create({
  name: 'slashCommands',

  addOptions() {
    return {
      suggestion: {
        char: "/",
        command: ({ editor, range, props }) => {
          props.command({ editor, range })
        },
        allowSpaces: true,
        startOfLine: false,
      },
    }
  },

  addProseMirrorPlugins() {
    return [
      Suggestion({
        editor: this.editor,
        ...this.options.suggestion,
        items: ({ query }) => {
          const docChatCommand = {
            title: 'Start Document Chat',
            command: ({ editor, range }) => {
              const { createNewDocChat } = useDocChatStore()
              const { currentNoteId } = useNoteStore()
              
              if (currentNoteId) {
                createNewDocChat(currentNoteId)
                // You might want to add some visual feedback here
                // For example, inserting a placeholder or opening a chat panel
                editor
                  .chain()
                  .focus()
                  .deleteRange(range)
                  .insertContent('Starting document chat...')
                  .run()
              } else {
                console.warn('No current note selected')
                // You might want to show an error message to the user here
              }
            },
            name: 'docChat',
          }

          const allCommands = [...GROUPS.flatMap(group => group.commands), docChatCommand]
          
          return allCommands
            .filter(item => item.title.toLowerCase().startsWith(query.toLowerCase()))
            .slice(0, 10)
        },
        render: () => {
          let component
          let popup

          return {
            onStart: props => {
              component = new VueRenderer(SlashCommandsList, {
                props,
                editor: props.editor,
              })

              popup = tippy('body', {
                getReferenceClientRect: props.clientRect,
                appendTo: () => document.body,
                content: component.element,
                showOnCreate: true,
                interactive: true,
                trigger: 'manual',
                placement: 'bottom-start',
              })
            },
            onUpdate(props) {
              component.updateProps(props)

              popup[0].setProps({
                getReferenceClientRect: props.clientRect,
              })
            },
            onKeyDown(props) {
              if (props.event.key === 'Escape') {
                popup[0].hide()
                return true
              }

              return component.ref?.onKeyDown(props)
            },
            onExit() {
              popup[0].destroy()
              component.destroy()
            },
          }
        },
      }),
    ]
  },
})
