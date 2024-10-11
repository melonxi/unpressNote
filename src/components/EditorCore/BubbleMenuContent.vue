<template>
  <div class="bubble-menu-content">
    <!-- 文本编辑按钮 -->
    <button 
      class="bubble-menu__button"
      :class="{ 'is-active': editor.isActive('bold') }"
      @click="editor.chain().focus().toggleBold().run()"
    >
      <text-bold theme="outline" />
    </button>
    <button 
      class="bubble-menu__button"
      :class="{ 'is-active': editor.isActive('italic') }"
      @click="editor.chain().focus().toggleItalic().run()"
    >
      <text-italic theme="outline" />
    </button>
    <button 
      class="bubble-menu__button"
      :class="{ 'is-active': editor.isActive('strike') }"
      @click="editor.chain().focus().toggleStrike().run()"
    >
      <strikethrough theme="outline" />
    </button>
    <button 
      class="bubble-menu__button"
      :class="{ 'is-active': editor.isActive('highlight') }"
      @click="editor.chain().focus().toggleHighlight().run()"
    >
      <high-light theme="outline" />
    </button>
    <button 
      class="bubble-menu__button"
      @click="addLink"
    >
      <link-one theme="outline" />
    </button>
  
    <!-- AI 操作按钮 -->
    <el-dropdown @command="handleAICommand" trigger="click">
      <button class="bubble-menu__button">
        <robot theme="outline" />
      </button>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item command="translate">翻译</el-dropdown-item>
          <el-dropdown-item command="explain">解释</el-dropdown-item>
          <el-dropdown-item command="expand">扩写</el-dropdown-item>
          <el-dropdown-item command="rewrite">改写</el-dropdown-item>
          <el-dropdown-item command="summarize">总结</el-dropdown-item>
          <el-dropdown-item command="improve">优化</el-dropdown-item>
          <el-dropdown-item command="correct">校对</el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { TextBold, TextItalic, Strikethrough, HighLight, LinkOne, Robot, Refresh, Close, Check } from '@icon-park/vue-next'
import { ElDropdown, ElDropdownMenu, ElDropdownItem } from 'element-plus'
import { useAIStore } from '@/store'

const props = defineProps({
  editor: {
    type: Object,
    required: true,
  },
})

const addLink = () => {
  const url = window.prompt('URL')
  if (url) {
    props.editor.chain().focus().setLink({ href: url }).run()
  } else {
    props.editor.chain().focus().unsetLink().run()
  }
}

const aiStore = useAIStore()

const isGenerating = ref(false)
const isCompleted = ref(false)
const isAi = ref(false)
const selectedFrom = ref(null)
const selectedTo = ref(null)
const generatedContent = ref('')
const lastCommand = ref('')
const retryCount = ref(0)

const handleAICommand = (command) => {
  const { from, to } = props.editor.state.selection
  const selectedText = props.editor.state.doc.textBetween(from, to)
  
  if (!selectedText) {
    alert('请先选择文本')
    return
  }

  let prompt = ''

  switch (command) {
    case 'translate':
      prompt = `将以下文本翻译成中文，如果原文是中文，请翻译成英文：${selectedText}`
      break
    case 'explain':
      prompt = `请解释以下内容，包括所有细节：${selectedText}`
      break
    case 'expand':
      prompt = `请扩写以下内容，使其更加详细：${selectedText}`
      break
    case 'rewrite':
      prompt = `请用不同的风格改写以下内容：${selectedText}`
      break
    case 'summarize':
      prompt = `请总结以下内容：${selectedText}`
      break
    case 'improve':
      prompt = `请优化以下内容，使其更加流畅：${selectedText}`
      break
    case 'correct':
      prompt = `请校对以下内容，指出其中的错别字，语法错误，逻辑错误等问题：${selectedText}`
      break
  }

  // Insert AiWriter node and highlight the selected text
  console.log("From",from,"To",to)
  props.editor.chain()
  .focus()
  .setMark('highlight', { color: 'blue' })
  .setTextSelection(to)
  .insertContent({
    type: 'aiWriter',
    attrs: { prompt, command, selectedText }
  })
  .run()
}

defineExpose({
  isGenerating,
  isCompleted,
  isAi
})
</script>

<style lang="scss" scoped>
.bubble-menu-content {
  display: flex;
  align-items: center;
}


.bubble-menu__button {
  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.rotate {
  animation: spin 2s linear infinite;
}

@keyframes spin {
  0% { transform: rotate(0deg); }
  100% { transform: rotate(360deg); }
}
</style>