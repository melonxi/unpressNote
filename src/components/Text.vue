<script setup lang="ts">
import { computed } from 'vue'
import MarkdownIt from 'markdown-it'
import MdKatex from '@vscode/markdown-it-katex'
import cjkFriendly from 'markdown-it-cjk-friendly'
import mila from 'markdown-it-link-attributes'
import hljs from 'highlight.js'
import 'highlight.js/styles/atom-one-dark.css'
import { useGlobalStore } from '@/store'
import { normalizeCitationId } from '@/rag/citation/presentation'

interface Props {
  text: string
  citations?: ReadonlyArray<{
    citationId?: unknown
  }>
}

const props = defineProps<Props>()
const emit = defineEmits<{
  citationClick: [citationId: number]
}>()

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

/*
 * 中文里「**重点（含括号）**后面」这种写法，按 CommonMark 原样解析是不加粗的：
 * 收尾的 ** 夹在标点和汉字之间，规则判定它不能闭合。模型写中文时几乎必然踩到，
 * 结果就是正文里裸露一串星号。这个插件是 CommonMark 的 CJK 扩展，只放宽与中日韩
 * 字符相邻的判定，纯英文段落的行为一个字都不变。
 */
md.use(cjkFriendly)

interface CitationRenderEnv {
  renderCitations?: boolean
  validCitationIds?: Set<number>
}

const defaultTextRenderer = md.renderer.rules.text
md.renderer.rules.text = (tokens, idx, options, env, self) => {
  const rendered = defaultTextRenderer
    ? defaultTextRenderer(tokens, idx, options, env, self)
    : md.utils.escapeHtml(tokens[idx]?.content || '')
  const citationEnv = env as CitationRenderEnv
  if (!citationEnv.renderCitations) return rendered

  return rendered.replace(/\[(\d+)\]/g, (_marker, rawId: string) => {
    const citationId = Number(rawId)
    const valid = citationEnv.validCitationIds?.has(citationId) === true
    const stateClass = valid ? 'is-valid' : 'is-invalid'
    return `<button type="button" class="citation-marker ${stateClass}" data-citation-id="${citationId}" data-citation-valid="${valid}" aria-label="查看证据 ${citationId}"${valid ? '' : ' aria-invalid="true"'}>[${citationId}]</button>`
  })
}

const validCitationIds = computed(() => new Set(
  (props.citations || [])
    .map((citation) => normalizeCitationId(citation.citationId))
    .filter((citationId): citationId is number => citationId != null),
))

const renderedContent = computed(() => {
  const escapedText = escapeBrackets(escapeDollarNumber(props.text))
  return md.render(escapedText, {
    renderCitations: props.citations !== undefined,
    validCitationIds: validCitationIds.value,
  } satisfies CitationRenderEnv)
})

function handleRenderedContentClick(event: MouseEvent) {
  if (!(event.target instanceof Element)) return
  const marker = event.target.closest<HTMLButtonElement>('[data-citation-id]')
  if (!marker) return
  const citationId = Number(marker.dataset.citationId)
  if (!Number.isInteger(citationId)) return
  emit('citationClick', citationId)
}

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
  <div class="markdown-body" @click="handleRenderedContentClick" v-html="renderedContent"></div>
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

.markdown-body .citation-marker {
  display: inline-flex;
  min-width: 1.45em;
  min-height: 1.45em;
  align-items: center;
  justify-content: center;
  margin: 0 0.08em;
  padding: 0.05em 0.3em;
  border: 1px solid var(--foreground-10);
  border-radius: var(--radius-component-sm);
  background: color-mix(in oklab, var(--accent) 8%, var(--background));
  color: var(--accent);
  cursor: pointer;
  font: inherit;
  font-size: 0.78em;
  font-weight: 700;
  line-height: 1;
  vertical-align: 0.16em;
  transition:
    background-color var(--duration-fast) var(--ease-standard),
    border-color var(--duration-fast) var(--ease-standard),
    color var(--duration-fast) var(--ease-standard);
}

.markdown-body .citation-marker.is-valid:hover,
.markdown-body .citation-marker.is-valid:focus-visible {
  border-color: var(--accent);
  background: color-mix(in oklab, var(--accent) 14%, var(--background));
  outline: none;
}

.markdown-body .citation-marker.is-invalid {
  border-color: var(--danger-text);
  background: color-mix(in oklab, var(--danger-text) 8%, var(--background));
  color: var(--danger-text);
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
