<template>
  <div class="bubble-menu-content" ref="bubbleMenuRef">
    <div class="button-group">
      <!-- AI operation buttons (moved to the left) -->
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

      <!-- Text editing buttons -->
      <el-button
        v-for="(button, index) in editButtons"
        :key="index"
        class="bubble-menu__button"
        :class="{ 'is-active': editor.isActive(button.command) }"
        @click="button.action"
      >
        <component :is="button.icon" theme="outline" />
      </el-button>

      <!-- Font Family Dropdown -->
      <el-dropdown @command="handleFontCommand" trigger="click">
        <el-button class="bubble-menu__button">
          <file-text theme="outline" />
        </el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="unset">
              <clear-format theme="outline" /> Reset Font
            </el-dropdown-item>
            <el-dropdown-item v-for="font in fontFamilies" :key="font" :command="font" :style="{ fontFamily: font }">
              {{ font }}
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>

      <!-- Updated color picker dropdown -->
      <el-dropdown @command="handleColorCommand" trigger="click">
        <el-button class="bubble-menu__button">
          <fill theme="outline" />
        </el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="unset">
              <div class="color-item unset-color">
                <close-small theme="outline" />
              </div>
            </el-dropdown-item>
            <el-dropdown-item v-for="color in predefinedColors" :key="color" :command="color">
              <div class="color-item" :style="{ backgroundColor: color }"></div>
            </el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>

      <!-- Add this new component -->
      <button
        class="bubble-menu__button"
        @click="openNoteLinkModal"
        :class="{ 'is-active': editor.isActive('noteLink') }"
        title="Add Note Link"
      >
        <link-four theme="outline" size="18" fill="#333" :strokeWidth="3" />
      </button>
    </div>

    <!-- AI Content Box -->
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

    <!-- Add this new component -->
    <LinkInputBox
      v-if="showLinkInput"
      :position="linkInputPosition"
      @set-link="setLink"
      @cancel="cancelLink"
    />

    <note-link-modal
      :is-open="isNoteLinkModalOpen"
      @close="closeNoteLinkModal"
      @confirm="addNoteLink"
    />
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { TextBold, TextItalic, Strikethrough, TextUnderline, HighLight, LinkOne, Robot, Code as CodeIcon, FileText, Fill, CloseSmall, DoubleUp, DoubleDown, ClearFormat } from '@icon-park/vue-next'
import { ElButton, ElButtonGroup, ElDropdown, ElDropdownMenu, ElDropdownItem } from 'element-plus'
import { LinkFour } from '@icon-park/vue-next';
import { useAIStore } from '@/store/aiChatStore'
import AIContentBox from './AIContentBox.vue'
import LinkInputBox from './linkInputBox.vue'
import NoteLinkModal from './NoteLinkModal.vue'

const props = defineProps({
  editor: {
    type: Object,
    required: true,
  },
})

const showLinkInput = ref(false)
const linkInputPosition = ref({ top: 0, left: 0 })

const bubbleMenuRef = ref(null)

const toggleLink = () => {
  if (props.editor.isActive('link')) {
    props.editor.chain().focus().unsetLink().run()
  } else {
    showLinkInput.value = true
    // Get the bubble menu position
    const bubbleMenu = bubbleMenuRef.value.$el
    if (bubbleMenu) {
      const rect = bubbleMenu.getBoundingClientRect()
      linkInputPosition.value = {
        top: rect.bottom + window.scrollY,
        left: rect.left + window.scrollX
      }
    }
  }
}

const setLink = (url) => {
  props.editor.chain().focus().setLink({ href: url }).run()
  showLinkInput.value = false
}

const cancelLink = () => {
  showLinkInput.value = false
}

const editButtons = [
  { icon: TextBold, command: 'bold', action: () => props.editor.chain().focus().toggleBold().run() },
  { icon: TextItalic, command: 'italic', action: () => props.editor.chain().focus().toggleItalic().run() },
  { icon: Strikethrough, command: 'strike', action: () => props.editor.chain().focus().toggleStrike().run() },
  { icon: TextUnderline, command: 'underline', action: () => props.editor.chain().focus().toggleUnderline().run() },
  { icon: HighLight, command: 'highlight', action: () => props.editor.chain().focus().toggleHighlight().run() },
  { icon: CodeIcon, command: 'code', action: () => props.editor.chain().focus().toggleCode().run() },
  { icon: LinkOne, command: 'link', action: toggleLink },
  { icon: DoubleUp, command: 'superscript', action: () => props.editor.chain().focus().toggleSuperscript().run() },
  { icon: DoubleDown, command: 'subscript', action: () => props.editor.chain().focus().toggleSubscript().run() },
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

const fontFamilies = [
  'Arial',
  'Helvetica',
  'Times New Roman',
  'Courier',
  'Verdana',
  'Georgia',
  'Palatino',
  'Garamond',
  'Bookman',
  'Comic Sans MS',
  'Trebuchet MS',
  'Arial Black',
  'Impact'
]

const handleFontCommand = (command) => {
  if (command === 'unset') {
    unsetFontFamily()
  } else {
    setFontFamily(command)
  }
}

const setFontFamily = (font) => {
  props.editor.chain().focus().setFontFamily(font).run()
  console.log(`Font family set to: ${font}`)
  console.log('Editor HTML:', props.editor.getHTML())
}

const unsetFontFamily = () => {
  props.editor.chain().focus().unsetFontFamily().run()
  console.log('Font family reset')
  console.log('Editor HTML:', props.editor.getHTML())
}

const predefinedColors = [
  '#000000', '#434343', '#666666', '#999999', '#b7b7b7', '#cccccc', '#d9d9d9', '#efefef', '#f3f3f3', '#ffffff',
  '#980000', '#ff0000', '#ff9900', '#ffff00', '#00ff00', '#00ffff', '#4a86e8', '#0000ff', '#9900ff', '#ff00ff'
]

const handleColorCommand = (command) => {
  if (command === 'unset') {
    unsetColor()
  } else {
    setColor(command)
  }
}

const setColor = (color) => {
  props.editor.chain().focus().setColor(color).run()
}

const unsetColor = () => {
  props.editor.chain().focus().unsetColor().run()
}

const isNoteLinkModalOpen = ref(false);

const openNoteLinkModal = () => {
  isNoteLinkModalOpen.value = true;
};

const closeNoteLinkModal = () => {
  isNoteLinkModalOpen.value = false;
};

const addNoteLink = (noteId) => {
  if (noteId) {
    props.editor
      .chain()
      .focus()
      .toggleMark('noteLink', { noteId })
      .run();

    // 移动光标到选区末尾并取消 mark 状态
    const { to } = props.editor.state.selection;
    props.editor
      .chain()
      .focus()
      .setTextSelection(to)
      .unsetMark('noteLink')
      .run();
  }
  closeNoteLinkModal();
};
</script>

<style lang="scss" scoped>
.bubble-menu-content {
  display: inline-flex;
  align-items: center;
  background-color: #f5f7fa;
  border-radius: 8px;
  box-shadow: 1px 1px 2px rgba(0, 0, 0, 0.3);
  padding: 4px;
  white-space: nowrap;
  overflow-x: visible;
}

.button-group {
  display: flex;
  align-items: center;
  justify-content: flex-start;
}

.bubble-menu__button {
  flex-shrink: 0;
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

.el-dropdown-menu {
  .el-dropdown-item {
    font-size: 14px;
    padding: 8px 16px;
  }
}

.color-item {
  width: 20px;
  height: 20px;
  border-radius: 2px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.unset-color {
  border: 1px solid #ccc;
}
</style>
