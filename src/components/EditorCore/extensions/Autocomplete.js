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
            // Tab 键处理补全
            if (event.key === 'Tab') {
              console.log('Tab 键按下')
              const { decorations } = this.getState(view.state)
              const found = decorations.find()
              
              if (found.length) {
                event.preventDefault()
                const decoration = found[0]
                const completionText = decoration.spec.completion
                
                // 修正: 使用 view.dispatch 和 tr.insertText 来插入内容
                const { tr } = view.state
                tr.insertText(completionText, view.state.selection.from)
                view.dispatch(tr)
                
                // 清除装饰器
                view.dispatch(
                  view.state.tr.setMeta('autocomplete', { 
                    decorations: DecorationSet.empty 
                  })
                )
                return true
              }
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
                Math.max(0, $from.pos - 100),
                $from.pos
              ).trim()
              
              const suffix = state.doc.textBetween(
                $from.pos,
                Math.min(state.doc.content.size, $from.pos + 100)
              ).trim()

              if (prefix.length < 10) return

              try {
                const completion = await aiStore.getFIMCompletion(
                  prefix,
                  suffix,
                  {
                    max_tokens: 50,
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
                    return span
                  }, {
                    completion: completionText,
                    // 确保装饰器显示在正确的位置
                    side: 1,
                    // 添加唯一标识
                    key: `completion-${Date.now()}`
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
            }, 500)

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
