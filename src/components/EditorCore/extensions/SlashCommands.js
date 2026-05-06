import { Extension } from '@tiptap/core'
import Suggestion from '@tiptap/suggestion'
import tippy from 'tippy.js'
import { VueRenderer } from '@tiptap/vue-3'
import Fuse from 'fuse.js'
import SlashCommandsList from '../SlashCommandsList.vue'
import { GROUPS } from './groups'

export const SlashCommands = Extension.create({
  name: 'slashCommands',

  addOptions() {
    return {
      suggestion: {
        char: '/',
        command: ({ editor, range, props }) => {
          props.command({ editor, range })
        },
        allowSpaces: false,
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
          const allCommands = GROUPS.flatMap(group => group.commands)
          
          // 如果查询为空，返回所有命令
          if (!query) return allCommands

          const searchQuery = query.toLowerCase()

          // 1. 精确匹配检查函数
          const isExactMatch = (item) => {
            // 检查标题
            if (item.title.toLowerCase().startsWith(searchQuery)) return true
            // 检查拼音
            if (item.pinyinStr.startsWith(searchQuery)) return true
            if (item.pinyinFirstLetters.startsWith(searchQuery)) return true
            // 检查别名及其拼音
            if (item.aliases.some(alias => alias.toLowerCase().startsWith(searchQuery))) return true
            if (item.aliasesPinyin.some(ap => 
              ap.pinyin.startsWith(searchQuery) || 
              ap.firstLetters.startsWith(searchQuery)
            )) return true
            return false
          }

          // 2. 获取精确匹配结果
          const exactMatches = allCommands.filter(isExactMatch)

          // 如果有精确匹配，直接返回
          if (exactMatches.length > 0) return exactMatches

          // 3. 否则使用 Fuse.js 进行模糊搜索
          const fuse = new Fuse(allCommands, {
            keys: [
              { name: 'title', weight: 1 },
              { name: 'aliases', weight: 0.8 },
              { name: 'pinyinStr', weight: 0.6 },
              { name: 'pinyinFirstLetters', weight: 0.4 },
              { 
                name: 'aliasesPinyin',
                weight: 0.3,
                getFn: (obj) => obj.aliasesPinyin.map(ap => 
                  `${ap.text} ${ap.pinyin} ${ap.firstLetters}`
                ).join(' ')
              }
            ],
            includeScore: true,
            threshold: 0.4,
            location: 0,
            distance: 100,
            minMatchCharLength: 1,
          })

          const results = fuse.search(searchQuery)
          return results
            .sort((a, b) => a.score - b.score)
            .map(result => result.item)
            .slice(0, 10) // 限制结果数量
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
              if (popup && popup[0]) {
                popup[0].destroy()
              }
              if (component) {
                component.destroy()
              }
            },
          }
        },
      }),
    ]
  },
})
