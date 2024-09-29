<script setup lang="ts">
import { computed, ref } from 'vue'
import MarkdownIt from 'markdown-it'
import MdKatex from '@vscode/markdown-it-katex'
import mila from 'markdown-it-link-attributes'
import hljs from 'highlight.js'
import 'highlight.js/styles/atom-one-dark.css'

interface Props {
  text: string
}

const props = defineProps<Props>()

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
  background-color: #282c34;
}

.markdown-body code {
  background-color: rgba(175, 184, 193, 0.2);
  color: #476582;
  padding: 0.2em 0.4em;
  border-radius: 6px;
}

.markdown-body pre code {
  background-color: transparent;
  color: inherit;
  padding: 0;
}
</style>
