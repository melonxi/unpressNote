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
    
    <!-- 添加 AI 操作下拉菜单 -->
    <el-dropdown @command="handleAICommand" trigger="click">
      <button class="bubble-menu__button">
        <robot theme="outline" />
      </button>
      <template #dropdown>
        <el-dropdown-menu>
          <el-dropdown-item command="translate">翻译</el-dropdown-item>
          <el-dropdown-item command="explain">解释</el-dropdown-item>
          <el-dropdown-item command="expand">扩写</el-dropdown-item>
        </el-dropdown-menu>
      </template>
    </el-dropdown>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { TextBold, TextItalic, Strikethrough, HighLight, LinkOne, Robot } from '@icon-park/vue-next'
import { ElDropdown, ElDropdownMenu, ElDropdownItem } from 'element-plus'
import { useAIStore } from '@/store'

const props = defineProps({
  editor: {
    type: Object,
    required: true,
  },
})

const aiStore = useAIStore()
const isLoading = ref(false)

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
  const selectedText = props.editor.state.doc.textBetween(from, to)
  
  if (!selectedText) {
    alert('请先选择文本')
    return
  }

  isLoading.value = true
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

  try {
    const response = await aiStore.sendMessage(prompt)
    props.editor
      .chain()
      .focus()
      .deleteSelection()
      .insertContent(response.content)
      .run()
  } catch (error) {
    console.error('AI 操作失败:', error)
    alert('AI 操作失败，请稍后重试')
  } finally {
    isLoading.value = false
  }
}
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
</style>
