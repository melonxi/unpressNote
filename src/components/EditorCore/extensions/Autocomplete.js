import { Extension } from '@tiptap/core'
import { Plugin, PluginKey } from 'prosemirror-state'
import { useAIStore } from '@/store/aiChatStore'
import { Decoration, DecorationSet } from 'prosemirror-view'

export const Autocomplete = Extension.create({
  name: 'autocomplete',

  addProseMirrorPlugins() {
    const aiStore = useAIStore()
    let timeout = null
    
    return [
      new Plugin({
        key: new PluginKey('autocomplete'),
        
        state: {
          init() {
            return {
              decorations: DecorationSet.empty,
              completion: null
            }
          },
          apply(tr, state) {
            const meta = tr.getMeta('autocomplete')
            if (meta) {
              return {
                decorations: meta.decorations,
                completion: meta.completion
              }
            }
            return state
          }
        },

        props: {
          handleKeyDown(view, event) {
            // Tab 键处理
            if (event.key === 'Tab') {
              event.preventDefault()
              const { decorations } = this.getState(view.state)
              const found = decorations.find()
              
              if (found.length) {
                // 如果有补全建议，插入补全内容
                const decoration = found[0]
                const completionText = decoration.spec.completion
                
                const { tr } = view.state
                tr.insertText(completionText, view.state.selection.from)
                view.dispatch(tr)
                
                // 清除装饰器
                view.dispatch(
                  view.state.tr.setMeta('autocomplete', { 
                    decorations: DecorationSet.empty 
                  })
                )
              } else {
                // 如果没有补全建议，触发 FIM 补全
                const { state } = view
                const { selection } = state
                const { $from } = selection
                
                const prefix = state.doc.textBetween(
                  Math.max(0, $from.pos - 20),
                  $from.pos
                ).trim()
                
                const suffix = state.doc.textBetween(
                  $from.pos,
                  Math.min(state.doc.content.size, $from.pos + 20)
                ).trim()

                if (prefix.length < 1) return true

                // 调用 FIM 补全
                //this.triggerFIMCompletion(view, prefix, suffix)
              }
              return true
            }

            // Escape 键清除补全
            if (event.key === 'Escape') {
              const state = this.getState(view.state)
              if (state.decorations.find().length) {
                event.preventDefault()
                view.dispatch(
                  view.state.tr.setMeta('autocomplete', { 
                    decorations: DecorationSet.empty 
                  })
                )
                return true
              }
            }

            // 处理自动补全触发
            if (timeout) clearTimeout(timeout)
            
            timeout = setTimeout(async () => {
              const { state } = view
              const { selection } = state
              const { $from } = selection
              
              const prefix = state.doc.textBetween(
                Math.max(0, $from.pos - 20),
                $from.pos
              ).trim()
              
              const suffix = state.doc.textBetween(
                $from.pos,
                Math.min(state.doc.content.size, $from.pos + 20)
              ).trim()

              if (prefix.length < 1) return

              try {
                console.log('开始获取 FIM 补全')
                console.log('前缀:', prefix)
                console.log('后缀:', suffix)
                const completion = await aiStore.getFIMCompletion(
                  prefix,
                  suffix,
                  {
                    max_tokens: 20,
                    temperature: 0.7,
                    stop: ['\n\n', '。', '.']
                  }
                )

                if (completion?.choices?.[0]?.text) {
                  const completionText = completion.choices[0].text
                  const pos = $from.pos
                  console.log('创建装饰器, 开始位置:', pos, '结束位置:', pos, '补全文本:', completionText)
                  
                  // 修改装饰器创建方式
                  const decoration = Decoration.widget(pos, (view) => {
                    const span = document.createElement('span')
                    span.className = 'tiptap-completion-placeholder'
                    span.setAttribute('data-placeholder', completionText)
                    span.textContent = completionText
                    span.style.opacity = '0.5'
                    span.style.userSelect = 'none'
                    span.style.position = 'absolute'
                    span.style.pointerEvents = 'none'
                    return span
                  }, {
                    completion: completionText,
                    side: 1,
                    key: `completion-${Date.now()}`,
                    ignoreSelection: true
                  })
                  
                  const decorationSet = DecorationSet.create(state.doc, [decoration])
                  
                  // 确保更新状态
                  const tr = view.state.tr.setMeta('autocomplete', {
                    decorations: decorationSet,
                    completion: completionText
                  })
                  
                  view.dispatch(tr)
                }
              } catch (error) {
                console.error('Autocomplete error:', error)
              }
            }, 100)

            return false
          },

          decorations(state) {
            const decorations = this.getState(state).decorations
            return decorations
          }
        }
      })
    ]
  }
})
