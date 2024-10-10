<template>
  <div class="bubble-menu-content">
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
    
    <!-- AI 操作下拉菜单 -->
    <el-dropdown @command="handleAICommand" trigger="click" v-if="!isCompleted">
      <button class="bubble-menu__button">
        <robot theme="outline" :class="{ 'rotate': isGenerating }" />
      </button>
      <template #dropdown>
        <el-dropdown-menu v-if="!isGenerating">
          <el-dropdown-item command="translate">翻译</el-dropdown-item>
          <el-dropdown-item command="explain">解释</el-dropdown-item>
          <el-dropdown-item command="expand">扩写</el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>

    <!-- 生成过程中的按钮 -->
    <template v-if="isGenerating">
      <button class="bubble-menu__button" @click="stopGeneration">
        中断
      </button>
      <button class="bubble-menu__button" @click="continueGeneration">
        继续
      </button>
    </template>

    <!-- 生成完成后的按钮 -->
    <template v-if="isCompleted">
      <button class="bubble-menu__button" @click="discardGeneration">
        <Close theme="outline" />
      </button>
      <button class="bubble-menu__button" @click="acceptGeneration">
        <Check theme="outline" />
      </button>
      <button class="bubble-menu__button" @click="retryGeneration">
        <Refresh theme="outline" />
      </button>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { TextBold, TextItalic, Strikethrough, HighLight, LinkOne, Robot, Refresh, Close, Check } from '@icon-park/vue-next'
import { ElDropdown, ElDropdownMenu, ElDropdownItem } from 'element-plus'
import { useAIStore } from '@/store'
import { Node } from '@tiptap/core'

const props = defineProps({
  editor: {
    type: Object,
    required: true,
  },
})

const aiStore = useAIStore()
const isGenerating = ref(false)
const isCompleted = ref(false)
let fixedPosition = null
const generatedContent = ref('')
const selectedFrom = ref(null)
const selectedTo = computed(() => {
  if (props.editor && props.editor.state) {
    return props.editor.state.selection.to
  }
  return null
})

const localSelectedTo = ref(null)

watch(selectedTo, (newValue) => {
  localSelectedTo.value = newValue
})

const addLink = () => {
  const url = window.prompt('URL')
  if (url) {
    props.editor.chain().focus().setLink({ href: url }).run()
  } else {
    props.editor.chain().focus().unsetLink().run()
  }
}

const handleAICommand = async (command) => {
  const { from, to } = props.editor.state.selection
  console.log('selected from:', from, 'selected to:', to)
  selectedFrom.value = from
  localSelectedTo.value = to
  const selectedText = props.editor.state.doc.textBetween(from, to)
  
  if (!selectedText) {
    alert('请先选择文本')
    return
  }

  isGenerating.value = true
  isCompleted.value = false
  let prompt = ''

  switch (command) {
    case 'translate':
      prompt = `将以下文本翻译成中文：${selectedText}`
      break
    case 'explain':
      prompt = `请解释以下内容：${selectedText}`
      break
    case 'expand':
      prompt = `请扩写以下内容，使其更加详细：${selectedText}`
      break
  }
  
  fixedPosition = props.editor.view.dom.getBoundingClientRect()

  // 给选中的文本添加删除线
  props.editor.chain().focus().setTextSelection({ from, to }).setStrike().run()

  // 在选中文本后插入一个新的段落节点
  const newParagraph = {
    type: 'paragraph',
    content: [{
      type: 'text',
      text: 'Ai:'
    }]
  }
  props.editor.chain().focus().setTextSelection(to).insertContent(newParagraph).run()
  let insertPosition = to + 5

  try {
    const { response, isComplete } = await aiStore.singleTurnConversation(prompt, (chunk) => {
      generatedContent.value += chunk
      props.editor
        .chain()
        .focus()
        .setTextSelection(insertPosition)
        .insertContent(chunk)
        .run()
      insertPosition += chunk.length
    })
    isCompleted.value = isComplete
    lastCommand.value = command
  } catch (error) {
    console.error('AI 操作失败:', error)
    alert('AI 操作失败，请稍后重试')
  } finally {
    isGenerating.value = false
    fixedPosition = null
  }
}

// 新增函数：用于获取生成内容的长度
const getGeneratedContentLength = () => {
  return generatedContent.value.length
}

// 修改 discardGeneration 函数
const discardGeneration = () => {
  console.log('discard from:', selectedFrom.value, 'discard to:', selectedTo.value)
  const generatedLength = getGeneratedContentLength()
  props.editor
    .chain()
    .focus()
    .setTextSelection({ from: selectedFrom.value, to: selectedTo.value}).unsetStrike()
    .setTextSelection({from: selectedTo.value, to: selectedTo.value + 5 + generatedLength})
    .deleteSelection()
    .run()

  generatedContent.value = ''
  isCompleted.value = false
}

// 修改 acceptGeneration 函数
const acceptGeneration = () => {
  console.log('accept from:', selectedFrom.value, 'accept to:', selectedTo.value)
  const generatedLength = getGeneratedContentLength()
  
  props.editor
    .chain()
    .focus()
    .setTextSelection({from: selectedFrom.value, to: selectedTo.value})
    .unsetStrike()
    .setTextSelection({ from: selectedFrom.value, to: selectedTo.value + 5 + generatedLength })
    .deleteSelection()
    .insertContent(generatedContent.value)
    .run()
  
  isCompleted.value = false
  generatedContent.value = ''
}

const retryGeneration = async () => {
  discardGeneration()
  await handleAICommand(lastCommand.value)
}

const lastCommand = ref('')

// 暴露这些状态给父组件
defineExpose({
  isGenerating,
  isCompleted,
  selectedTo
})
</script>

<style lang="scss" scoped>
.bubble-menu-content {
  display: flex;
  align-items: center;
}

// 按钮样式已经在 EditorCore.vue 中定义

.bubble-menu__button {
  // ... 保留原有的样式 ...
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