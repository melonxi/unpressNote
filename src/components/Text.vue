<script setup lang="ts">
import { computed, ref, inject } from 'vue'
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

const wrapperClasses = computed(() => ['markdown-body', props.text ? 'leading-relaxed' : ''])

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
@import url(https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.15.6/katex.min.css);
@import url(https://cdnjs.cloudflare.com/ajax/libs/github-markdown-css/5.1.0/github-markdown.min.css);

.markdown-body {
  background-color: transparent;
  font-size: 14px;
}

.markdown-body pre {
  background-color: #1e1e1e; /* VS Code 深色主题背景色 */
  border-radius: 6px;
  margin-bottom: 16px;
}

.markdown-body code {
  background-color: #2c2c2c; /* 稍微亮一点的背景色用于内联代码 */
  color: #d4d4d4; /* VS Code 默认文本颜色 */
  padding: 0.2em 0.4em;
  border-radius: 3px;
  font-family: 'Consolas', 'Courier New', monospace; /* VS Code 默认字体 */
}

.markdown-body pre code {
  background-color: transparent;
  color: #d4d4d4; /* 保持与 VS Code 一致的文本颜色 */
  padding: 0;
  font-size: 14px;
  line-height: 1.5;
}

/* 添加一些语法高亮样式 */
.hljs-keyword { color: #569cd6; }
.hljs-string { color: #ce9178; }
.hljs-comment { color: #6a9955; }
.hljs-function { color: #dcdcaa; }
.hljs-number { color: #b5cea8; }
.hljs-class { color: #4ec9b0; }

/* 调整代码块头部样式 */
.code-block-header {
  background-color: #252526; /* 稍微亮一点的背景色 */
  border-bottom: 1px solid #3c3c3c;
  border-top-left-radius: 6px;
  border-top-right-radius: 6px;
}

.code-block-wrapper {
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
}
</style>
