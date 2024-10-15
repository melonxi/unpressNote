<template>
  <div class="bubble-menu-content">
    <div class="button-group">
      <!-- 文本编辑按钮 -->
      <el-button
        v-for="(button, index) in editButtons"
        :key="index"
        class="bubble-menu__button"
        :class="{ 'is-active': editor.isActive(button.command) }"
        @click="button.action"
      >
        <component :is="button.icon" theme="outline" />
      </el-button>

      <!-- AI 操作按钮 -->
      <el-dropdown @command="handleAICommand" trigger="click">
        <el-button class="bubble-menu__button">
          <robot theme="outline" />
        </el-button>
        <template #dropdown>
          <el-dropdown-menu class="ai-dropdown-menu">
            <el-dropdown-item v-for="item in aiCommands" :key="item.command" :command="item.command">
              {{ item.label }}
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>

    <!-- AI 内容 Box -->
    <AIContentBox
      :show="showAIContentBox"
      :title="aiContentBoxTitle"
      :initialContent="aiContentBoxContent"
      :initialPrompt="aiContentBoxPrompt"
      @close="closeAIContentBox"
      @insert="insertAIContent"
      @stop="stopGeneration"
      @contentUpdate="handleContentUpdate"
      @reset="resetAIContentBox"
    />
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { TextBold, TextItalic, Strikethrough, TextUnderline, HighLight, LinkOne, Robot, Code as CodeIcon } from '@icon-park/vue-next'
import { ElButton, ElButtonGroup, ElDropdown, ElDropdownMenu, ElDropdownItem } from 'element-plus'
import { useAIStore } from '@/store/aiChatStore'
import AIContentBox from './AIContentBox.vue'  // 确保这行存在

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

const editButtons = [
  { icon: TextBold, command: 'bold', action: () => props.editor.chain().focus().toggleBold().run() },
  { icon: TextItalic, command: 'italic', action: () => props.editor.chain().focus().toggleItalic().run() },
  { icon: Strikethrough, command: 'strike', action: () => props.editor.chain().focus().toggleStrike().run() },
  { icon: TextUnderline, command: 'underline', action: () => props.editor.chain().focus().toggleUnderline().run() },
  { icon: HighLight, command: 'highlight', action: () => props.editor.chain().focus().toggleHighlight().run() },
  { icon: CodeIcon, command: 'code', action: () => props.editor.chain().focus().toggleCode().run() },
  { icon: LinkOne, command: 'link', action: addLink },
]

const aiCommands = [
  { label: '翻译', command: 'translate' },
  { label: '解释', command: 'explain' },
  { label: '扩写', command: 'expand' },
  { label: '改写', command: 'rewrite' },
  { label: '总结', command: 'summarize' },
  { label: '优化', command: 'improve' },
  { label: '校对', command: 'correct' },
]

const aiStore = useAIStore()

const showAIContentBox = ref(false)
const aiContentBoxTitle = ref('')
const aiContentBoxContent = ref('')
const aiContentBoxPrompt = ref('')
const selectedTo = ref(0)

const closeAIContentBox = () => {
  showAIContentBox.value = false;
  resetAIContentBox();
};

const resetAIContentBox = () => {
  aiContentBoxContent.value = '';
  aiContentBoxPrompt.value = '';
  aiContentBoxTitle.value = '';
};

const handleAICommand = async (command) => {
  const { from, to } = props.editor.state.selection
  const selectedText = props.editor.state.doc.textBetween(from, to)
  selectedTo.value = to
  
  if (!selectedText) {
    alert('请先选择文本')
    return
  }

  // Reset AI content box state
  resetAIContentBox();

  let prompt = '';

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

  // Set new prompt and title
  aiContentBoxPrompt.value = prompt;
  aiContentBoxTitle.value = aiCommands.find(cmd => cmd.command === command).label;
  
  // Show AI content box
  showAIContentBox.value = true;
};

const insertAIContent = () => {
  console.log("selectedTo", selectedTo.value)
  console.log("aiContentBoxContent", aiContentBoxContent.value)
  props.editor.chain().focus()
    .insertContentAt(selectedTo.value, "\n" + aiContentBoxContent.value)
    .run()
  closeAIContentBox()
};

const stopGeneration = () => {
  aiStore.stopGeneration();
};

const handleContentUpdate = (newContent) => {
  aiContentBoxContent.value = newContent;
};
</script>

<style lang="scss" scoped>
.bubble-menu-content {
  display: flex;
  align-items: center;
  background-color: #f5f7fa;
  border-radius: 8px;
  box-shadow: 1px 1px 2px rgba(0, 0, 0, 0.3);
  padding: 4px;
}

.button-group {
  display: flex;
  align-items: center;
}

.bubble-menu__button {
  padding: 6px;
  margin: 0 2px;
  border: none;
  background-color: transparent;
  color: #606266;
  font-size: 16px;
  cursor: pointer;
  transition: all 0.3s;

  &:hover {
    background-color: #e6e8eb;
  }

  &.is-active {
    color: #409EFF;
    background-color: #ecf5ff;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.el-dropdown {
  .bubble-menu__button {
    margin: 0 2px;
  }
}

.ai-dropdown-menu {
  background-color: #f5f7fa;
  border: none;
  border-radius: 8px;
  padding: 4px;

  .el-dropdown-menu__item {
    padding: 8px 12px;
    margin: 2px 4px;
    color: #606266;
    transition: all 0.3s;
    border-radius: 6px;
    box-shadow: none; 
    border: none;

    &:hover {
      background-color: #e6e8eb;
    }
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
