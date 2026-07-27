<script setup lang="ts">
import { computed } from 'vue'
import MarkdownIt from 'markdown-it'
import MdKatex from '@vscode/markdown-it-katex'
import mila from 'markdown-it-link-attributes'
import hljs from 'highlight.js'
import 'highlight.js/styles/atom-one-dark.css'
import { useGlobalStore } from '@/store'

interface Props {
  text: string
}

const props = defineProps<Props>()

const globalStore = useGlobalStore()

const md = new MarkdownIt({
  linkify: true,
  highlight(code, language) {
    const validLang = !!(language && hljs.getLanguage(language))
    if (validLang) {
      const lang = language ?? ''
      return highlightBlock(hljs.highlight(code, { language: lang }).value, lang)
    }
    return highlightBlock(hljs.highlightAuto(code).value, '')
  },
})

md.use(mila, {
  attrs: {
    onclick: '(function(e) { e.preventDefault(); window.handleMarkdownLink(e.target.href); })(event)',
    class: 'markdown-link'
  }
})

md.use(MdKatex)

const renderedContent = computed(() => {
  const escapedText = escapeBrackets(escapeDollarNumber(props.text))
  return md.render(escapedText)
})

function highlightBlock(str: string, lang?: string) {
  return `<pre class="code-block-wrapper relative text-base"><div class="code-block-header flex items-center justify-between px-4 py-2 font-sans text-xs text-white bg-[#1e1e1e]"><span>${lang}</span></div><code class="hljs code-block px-4 py-2 ${lang}">${str}</code></pre>`
}

function escapeDollarNumber(text: string) {
  let escapedText = ''
  for (let i = 0; i < text.length; i += 1) {
    let char = text[i]
    const nextChar = text[i + 1] || ' '
    if (char === '$' && nextChar >= '0' && nextChar <= '9')
      char = '\\$'
    escapedText += char
  }
  return escapedText
}

function escapeBrackets(text: string) {
  const pattern = /(```[\s\S]*?```|`.*?`)|\\\[([\s\S]*?[^\\])\\\]|\\\((.*?)\\\)/g
  return text.replace(pattern, (match, codeBlock, squareBracket, roundBracket) => {
    if (codeBlock)
      return codeBlock
    else if (squareBracket)
      return `$$${squareBracket}$$`
    else if (roundBracket)
      return `$${roundBracket}$`
    return match
  })
}

// 在 window 上添加处理函数
window.handleMarkdownLink = (url) => {
  globalStore.setBrowserUrl(url)
}
</script>

<template>
  <div class="markdown-body" v-html="renderedContent"></div>
</template>

<style>
.markdown-body {
  background-color: transparent;
  font-size: var(--font-size-xsmall);
}

.markdown-body pre {
  background-color: var(--code-bg);
  border-radius: var(--radius-component);
  margin-bottom: 16px;
}

.markdown-body code {
  background-color: var(--code-inline-bg);
  color: var(--code-fg);
  padding: 0.2em 0.4em;
  border-radius: var(--radius-component);
  font-family: 'Consolas', 'Courier New', monospace; /* VS Code 默认字体 */
}

.markdown-body pre code {
  background-color: transparent;
  color: var(--code-fg);
  padding: 0;
  font-size: var(--app-text-sm);
  line-height: 1.5;
}

/* 添加一些语法高亮样式 */
.hljs-keyword { color: var(--code-keyword); }
.hljs-string { color: var(--code-string); }
.hljs-comment { color: var(--code-comment); }
.hljs-function { color: var(--code-function); }
.hljs-number { color: var(--code-number); }
.hljs-class { color: var(--code-class); }

/* 调整代码块头部样式 */
.code-block-header {
  background-color: var(--code-header-bg);
  border-bottom: 1px solid var(--code-border);
  border-top-left-radius: var(--radius-component);
  border-top-right-radius: var(--radius-component);
}

.code-block-wrapper {
  box-shadow: var(--shadow-minimal);
}
</style>
