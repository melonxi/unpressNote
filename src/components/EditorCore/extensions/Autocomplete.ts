import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { useAIStore } from '@/store/aiChatStore'

interface AutocompleteState {
  decorations: DecorationSet
  completion: string | null
  isLoading: boolean
}

const autocompletePluginKey = new PluginKey<AutocompleteState>('autocomplete')

function emptyAutocompleteState(): AutocompleteState {
  return {
    decorations: DecorationSet.empty,
    completion: null,
    isLoading: false,
  }
}

function isAutocompleteState(value: unknown): value is AutocompleteState {
  if (!value || typeof value !== 'object') return false

  const state = value as Record<string, unknown>
  return state.decorations instanceof DecorationSet
    && (typeof state.completion === 'string' || state.completion === null)
    && typeof state.isLoading === 'boolean'
}

function currentAutocompleteState(state: Parameters<typeof autocompletePluginKey.getState>[0]): AutocompleteState {
  return autocompletePluginKey.getState(state) ?? emptyAutocompleteState()
}

export const Autocomplete = Extension.create({
  name: 'autocomplete',

  addProseMirrorPlugins() {
    const aiStore = useAIStore()

    return [
      new Plugin<AutocompleteState>({
        key: autocompletePluginKey,

        state: {
          init: emptyAutocompleteState,
          apply(transaction, state) {
            const meta = transaction.getMeta(autocompletePluginKey)
            return isAutocompleteState(meta) ? meta : state
          },
        },

        props: {
          handleKeyDown(view, event) {
            const pluginState = currentAutocompleteState(view.state)

            if (
              pluginState.decorations.find().length
              && event.key !== 'Tab'
              && event.ctrlKey === false
              && event.shiftKey === false
            ) {
              view.dispatch(view.state.tr.setMeta(autocompletePluginKey, emptyAutocompleteState()))
            }

            if (event.key !== 'Tab') return false

            event.preventDefault()
            const activeState = currentAutocompleteState(view.state)
            const decoration = activeState.decorations.find()[0]
            const completionText = decoration?.spec.completion

            if (typeof completionText === 'string' && completionText) {
              const { tr } = view.state
              tr.insertText(completionText, view.state.selection.from)
              view.dispatch(tr)
              view.dispatch(view.state.tr.setMeta(autocompletePluginKey, emptyAutocompleteState()))
              return true
            }

            if (activeState.isLoading) return true

            const { state } = view
            const { $from } = state.selection
            const prefix = state.doc.textBetween(Math.max(0, $from.pos - 50), $from.pos).trim()
            const suffix = state.doc.textBetween(
              $from.pos,
              Math.min(state.doc.content.size, $from.pos + 20),
            ).trim()

            if (!prefix) {
              window.dispatchEvent(new CustomEvent('autocomplete-status', {
                detail: { message: '请继续输入以获取补全建议' },
              }))
              return true
            }

            view.dispatch(view.state.tr.setMeta(autocompletePluginKey, {
              ...activeState,
              isLoading: true,
            }))
            window.dispatchEvent(new CustomEvent('autocomplete-status', {
              detail: {
                message: '正在生成补全建议...',
                loading: true,
              },
            }))

            void aiStore.getFIMCompletion(prefix, suffix, {
              max_tokens: 20,
              temperature: 0.2,
              top_p: 0.9,
              frequency_penalty: 0,
              presence_penalty: 0,
              stop: ['。', '.'],
            }).then((completion) => {
              const completionText = completion.choices[0]?.text
              if (completionText) {
                const pos = view.state.selection.from
                const decoration = Decoration.widget(pos, () => {
                  const span = document.createElement('span')
                  span.className = 'tiptap-completion-placeholder'
                  span.setAttribute('data-placeholder', completionText)
                  span.textContent = completionText
                  span.style.display = 'inline-block'
                  span.style.opacity = '0.5'
                  span.style.userSelect = 'none'
                  span.style.pointerEvents = 'none'
                  return span
                }, {
                  completion: completionText,
                  side: 1,
                  key: `completion-${Date.now()}`,
                  ignoreSelection: true,
                })

                const decorations = DecorationSet.create(view.state.doc, [decoration])
                view.dispatch(view.state.tr.setMeta(autocompletePluginKey, {
                  decorations,
                  completion: completionText,
                  isLoading: false,
                }))
                window.dispatchEvent(new CustomEvent('autocomplete-status', {
                  detail: {
                    message: '按Tab键接受补全建议',
                    loading: false,
                  },
                }))
              } else {
                window.dispatchEvent(new CustomEvent('autocomplete-status', {
                  detail: {
                    message: '没有获取到补全建议',
                    loading: false,
                  },
                }))
                view.dispatch(view.state.tr.setMeta(autocompletePluginKey, {
                  ...currentAutocompleteState(view.state),
                  isLoading: false,
                }))
              }
            }).catch((error: unknown) => {
              window.dispatchEvent(new CustomEvent('autocomplete-status', {
                detail: {
                  message: '获取补全建议失败',
                  loading: false,
                },
              }))
              console.error('Autocomplete error:', error)
              view.dispatch(view.state.tr.setMeta(autocompletePluginKey, {
                ...currentAutocompleteState(view.state),
                isLoading: false,
              }))
            })

            return true
          },

          decorations(state) {
            return currentAutocompleteState(state).decorations
          },
        },
      }),
    ]
  },
})
