import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from 'prosemirror-state'
import { useAIStore } from '@/store/aiChatStore'
import { Decoration, DecorationSet } from 'prosemirror-view'

export const Autocomplete = Extension.create({
  name: 'autocomplete',

  addProseMirrorPlugins() {
    const aiStore = useAIStore()
    
    return [
      new Plugin({
        key: new PluginKey('autocomplete'),
        
        state: {
          init() {
            return {
              decorations: DecorationSet.empty,
              completion: null,
              isLoading: false
            }
          },
          apply(tr, state) {
            const meta = tr.getMeta('autocomplete')
            if (meta) {
              return {
                ...state,
                ...meta
              }
            }
            return state
          }
        },

        props: {
          handleKeyDown(view, event) {
            const pluginState = this.getState(view.state)

            // 添加：如果有装饰器且用户按下了字符键，清除装饰器
            if (pluginState.decorations.find().length && 
                // 排除 Tab 键，ctrl键,shift键
                event.key !== 'Tab' && event.ctrlKey === false && event.shiftKey === false) {
              view.dispatch(
                view.state.tr.setMeta('autocomplete', { 
                  decorations: DecorationSet.empty,
                  completion: null,
                  isLoading: false
                })
              )
            }

            if (event.key === 'Tab') {
              event.preventDefault()
              const pluginState = this.getState(view.state)
              
              // 如果已经有补全建议，插入它
              if (pluginState.decorations.find().length) {
                const decoration = pluginState.decorations.find()[0]
                const completionText = decoration.spec.completion
                
                const { tr } = view.state
                tr.insertText(completionText, view.state.selection.from)
                view.dispatch(tr)
                
                // 清除装饰器
                view.dispatch(
                  view.state.tr.setMeta('autocomplete', { 
                    decorations: DecorationSet.empty,
                    completion: null,
                    isLoading: false
                  })
                )
                return true
              }
              
              // 如果正在加载，不做任何操作
              if (pluginState.isLoading) {
                return true
              }

              // 获取上下文
              const { state } = view
              const { selection } = state
              const { $from } = selection
              
              const prefix = state.doc.textBetween(
                Math.max(0, $from.pos - 50),
                $from.pos
              ).trim()
              
              const suffix = state.doc.textBetween(
                $from.pos,
                Math.min(state.doc.content.size, $from.pos + 20)
              ).trim()

              if (prefix.length < 1) {
                // 修改：触发自定义事件而不是使用 console.log
                window.dispatchEvent(new CustomEvent('autocomplete-status', {
                  detail: { message: '请继续输入以获取补全建议' }
                }))
                return true
              }

              // 设置加载状态
              view.dispatch(
                view.state.tr.setMeta('autocomplete', {
                  ...pluginState,
                  isLoading: true
                })
              )
              window.dispatchEvent(new CustomEvent('autocomplete-status', {
                detail: { 
                  message: '正在生成补全建议...',
                  loading: true
                }
              }))

              // 调用 AI 补全
              aiStore.getFIMCompletion(
                prefix,
                suffix,
                {
                  max_tokens: 20,
                  temperature: 0.2,
                  top_p: 0.9,
                  frequency_penalty: 0,
                  presence_penalty: 0,
                  stop: ["。", "."]
                }
              ).then(completion => {
                if (completion?.choices?.[0]?.text) {
                  const completionText = completion.choices[0].text
                  const pos = view.state.selection.from
                  
                  const decoration = Decoration.widget(pos, (view) => {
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
                    ignoreSelection: true
                  })
                  
                  const decorationSet = DecorationSet.create(view.state.doc, [decoration])
                  
                  view.dispatch(
                    view.state.tr.setMeta('autocomplete', {
                      decorations: decorationSet,
                      completion: completionText,
                      isLoading: false
                    })
                  )
                  window.dispatchEvent(new CustomEvent('autocomplete-status', {
                    detail: { 
                      message: '按Tab键接受补全建议',
                      loading: false
                    }
                  }))
                } else {
                  // 如果没有得到补全建议
                  window.dispatchEvent(new CustomEvent('autocomplete-status', {
                    detail: { 
                      message: '没有获取到补全建议',
                      loading: false
                    }
                  }))
                  view.dispatch(
                    view.state.tr.setMeta('autocomplete', {
                      ...pluginState,
                      isLoading: false
                    })
                  )
                }
              }).catch(error => {
                window.dispatchEvent(new CustomEvent('autocomplete-status', {
                  detail: { 
                    message: '获取补全建议失败',
                    loading: false
                  }
                }))
                console.error('Autocomplete error:', error)
                view.dispatch(
                  view.state.tr.setMeta('autocomplete', {
                    ...pluginState,
                    isLoading: false
                  })
                )
              })
              
              return true
            }
            return false
          },

          decorations(state) {
            return this.getState(state).decorations
          }
        }
      })
    ]
  }
})
