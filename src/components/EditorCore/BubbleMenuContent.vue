<template>
  <div class="bubble-menu-content" ref="bubbleMenuRef">
    <div class="button-group">
      <!-- Text formatting buttons -->
      <button
        v-for="button in textFormattingButtons"
        :key="button.command"
        type="button"
        class="bubble-menu__button"
        :class="{ 'is-active': editor.isActive(button.command) }"
        :title="button.tooltip"
        :aria-label="button.tooltip"
        :aria-pressed="editor.isActive(button.command)"
        @click="button.action"
      >
        <component :is="button.icon" />
      </button>

      <div class="separator"></div>

      <!-- Font and color buttons -->
      <el-dropdown @command="handleFontCommand" trigger="click">
          <button type="button" class="bubble-menu__button" title="字体" aria-label="字体">
            <FileText />
          </button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="unset">
                <RemoveFormatting /> 使用默认字体
              </el-dropdown-item>
              <el-dropdown-item v-for="font in fontFamilies" :key="font" :command="font" :style="{ fontFamily: font }">
                {{ font }}
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
      </el-dropdown>

      <el-dropdown @command="handleColorCommand" trigger="click">
          <button type="button" class="bubble-menu__button" title="文字颜色" aria-label="文字颜色">
            <Baseline />
          </button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="unset">
                <div class="color-item unset-color">
                  <X />
                </div>
              </el-dropdown-item>
              <el-dropdown-item v-for="color in predefinedColors" :key="color" :command="color">
                <div class="color-item" :style="{ backgroundColor: color }"></div>
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
      </el-dropdown>

      <div class="separator"></div>

      <!-- Link buttons -->
      <button
        type="button"
        class="bubble-menu__button"
        :class="{ 'is-active': editor.isActive('link') }"
        title="添加链接"
        aria-label="添加链接"
        :aria-pressed="editor.isActive('link')"
        @click="toggleLink"
      >
        <Link />
      </button>

      <button
        type="button"
        class="bubble-menu__button"
        :class="{ 'is-active': editor.isActive('noteLink') }"
        title="链接到笔记"
        aria-label="链接到笔记"
        :aria-pressed="editor.isActive('noteLink')"
        @click="toggleNoteLink"
      >
        <Link/>
      </button>

      <div class="separator"></div>

      <!-- Utility buttons -->
      <button
        type="button"
        class="bubble-menu__button"
        title="复制无格式文本"
        aria-label="复制无格式文本"
        @click="copyUnformattedText"
      >
        <Clipboard />
      </button>

      <button
        type="button"
        class="bubble-menu__button"
        title="清除格式"
        aria-label="清除格式"
        @click="clearFormatting"
      >
        <RemoveFormatting />
      </button>

      <div class="separator"></div>

      <!-- AI operation button -->
      <el-dropdown @command="handleAICommand" trigger="click" @visible-change="handleDropdownVisibleChange" v-model="aiDropdownVisible">
          <button type="button" class="bubble-menu__button bubble-menu__button--ai" title="AI 操作" aria-label="AI 操作">
            <Bot />
          </button>
          <template #dropdown>
            <el-dropdown-menu class="ai-dropdown-menu" :class="{ 'edit-mode': isEditMode }">
              <!-- 就地改写（diff 预览，里程碑 0）：与下方追加式指令不同，直接在选区上改并可 Accept/Reject -->
              <el-dropdown-item
                command="__ai_rewrite_inline__"
                class="command-item ai-rewrite-entry"
                divided
              >
                <div class="ai-command-item">
                  <span class="command-label">✨ 改写选中（预览改动）</span>
                </div>
              </el-dropdown-item>

              <!-- AI commands list -->
              <el-dropdown-item
                v-for="(item, index) in aiCommands"
                :key="promptStore.getCommandIdentifier(item.label)"
                :command="promptStore.getCommandIdentifier(item.label)"
                class="command-item"
              >
                <div class="ai-command-item">
                  <span class="command-label">{{ item.label }}</span>
                  <div v-if="isEditMode" class="ai-command-actions">
                    <button type="button" class="action-button" title="编辑指令" @click.stop="openCustomPromptModal(index)">
                      <Pencil />
                    </button>
                    <button type="button" class="action-button" title="删除指令" @click.stop="removeCommand(index)">
                      <Trash2 />
                    </button>
                    <button type="button" class="action-button" title="上移指令" @click.stop="moveCommand(index, index - 1)" :disabled="index === 0">
                      <ChevronUp />
                    </button>
                    <button type="button" class="action-button" title="下移指令" @click.stop="moveCommand(index, index + 1)" :disabled="index === aiCommands.length - 1">
                      <ChevronDown />
                    </button>
                  </div>
                </div>
              </el-dropdown-item>

              <!-- Footer -->
              <el-dropdown-item class="menu-footer">
                <template v-if="isEditMode">
                  <button type="button" class="add-command-button" @click.stop="openCustomPromptModal(-1)">
                    <Plus /> 添加新指令
                  </button>
                </template>
                <el-switch
                  v-model="isEditMode"
                  size="small"
                  class="edit-mode-switch"
                  @click.stop
                />
              </el-dropdown-item>
            </el-dropdown-menu>
          </template>
      </el-dropdown>

      <button
        type="button"
        class="bubble-menu__button"
        title="发送到文档会话"
        aria-label="发送到文档会话"
        @click="copyToDocChat"
      >
        <Share2/>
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

    <!-- URL 链接输入框 -->
    <Teleport to=".editor-core">
      <LinkInputBox
        v-if="showLinkInput"
        :position="linkInputPosition"
        :selected-text="selectedLinkText"
        @set-link="setLink"
        @cancel="cancelLink"
      />
    </Teleport>

    <!-- 笔记链接输入框 -->
    <Teleport to=".editor-core">
      <note-link-modal
        v-if="isNoteLinkModalOpen"
        :position="noteLinkPosition"
        :selected-text="selectedNoteLinkText"
        @close="closeNoteLinkModal"
        @confirm="addNoteLink"
      />
    </Teleport>

    <!-- 自定义指令输入框 -->
    <CustomPromptModal
      v-if="showCustomPromptModal"
      :show="showCustomPromptModal"
      :command="editingCommandIndex === -1 ? {} : aiCommands[editingCommandIndex]"
      @close="closeCustomPromptModal"
      @update="updateAICommand"
    />
  </div>
</template>

<script setup lang="ts">
import { Baseline, Bold, Bot, ChevronDown, ChevronUp, Clipboard, Code, FileText, Highlighter, Italic, Link, Pencil, Plus, RemoveFormatting, Share2, Strikethrough, Subscript, Superscript, Trash2, Underline, X } from 'lucide-vue-next'
import { ref, computed, watch, onMounted } from 'vue'
import type { Editor } from '@tiptap/core'
import { ElDropdown, ElDropdownMenu, ElDropdownItem } from 'element-plus'
import { toast } from '@/services/feedback'
;
import { useAIStore } from '@/store/aiChatStore'
import AIContentBox from './AIContentBox.vue'
import LinkInputBox from './linkInputBox.vue'
import NoteLinkModal from './NoteLinkModal.vue'
import CustomPromptModal from './CustomPromptModal.vue'
import { usePromptStore, type AiCommand } from '@/store/promptStore'
import emitter from '@/utils/eventBus'
import { useAiRewrite } from './extensions/AiRewrite/useAiRewrite'
import { Teleport } from 'vue'

const props = defineProps<{
  editor: Editor
}>()
const aiStore = useAIStore()
const { runRewrite } = useAiRewrite()
const showLinkInput = ref(false)
const linkInputPosition = ref({ top: 0, left: 0 })

const bubbleMenuRef = ref<HTMLElement | null>(null)

const toggleLink = () => {
  if (props.editor.isActive('link')) {
    props.editor.chain().focus().unsetLink().run();
  } else {
    showLinkInput.value = true;
    // 获取选中文本的位置和内容
    const { from, to } = props.editor.state.selection;
    const selectedText = props.editor.state.doc.textBetween(from, to);
    const start = props.editor.view.coordsAtPos(from);
    const end = props.editor.view.coordsAtPos(to);
    
    // 计算选中文本的中心位置
    const centerX = (start.left + end.left) / 2;
    const bottomY = Math.max(start.bottom, end.bottom);
    
    // 获取编辑器容器的位置
    const editorContainer = document.querySelector<HTMLElement>('.editor-core');
    if (!editorContainer) return
    const editorRect = editorContainer.getBoundingClientRect();
    
    // 设置链接框位置（相对于编辑器容器）
    linkInputPosition.value = {
      top: bottomY - editorRect.top,
      left: centerX - editorRect.left
    };
    
    // 保存选中的文本
    selectedLinkText.value = selectedText;
  }
};

const setLink = (url: string) => {
  props.editor.chain().focus().setLink({ href: url }).run()
  showLinkInput.value = false
}

const cancelLink = () => {
  showLinkInput.value = false
}

const clearFormatting = () => {
  props.editor.chain().focus().clearNodes().unsetAllMarks().run()
}

const textFormattingButtons = [
  { icon: Bold, command: 'bold', action: () => props.editor.chain().focus().toggleBold().run(), tooltip: '粗体' },
  { icon: Italic, command: 'italic', action: () => props.editor.chain().focus().toggleItalic().run(), tooltip: '斜体' },
  { icon: Strikethrough, command: 'strike', action: () => props.editor.chain().focus().toggleStrike().run(), tooltip: '删除线' },
  { icon: Underline, command: 'underline', action: () => props.editor.chain().focus().toggleUnderline().run(), tooltip: '下划线' },
  { icon: Highlighter, command: 'highlight', action: () => props.editor.chain().focus().toggleHighlight().run(), tooltip: '高亮' },
  { icon: Code, command: 'code', action: () => props.editor.chain().focus().toggleCode().run(), tooltip: '代码' },
  { icon: Superscript, command: 'superscript', action: () => props.editor.chain().focus().toggleSuperscript().run(), tooltip: '上标' },
  { icon: Subscript, command: 'subscript', action: () => props.editor.chain().focus().toggleSubscript().run(), tooltip: '下标' },
]

const promptStore = usePromptStore()

// 替换之前的 aiCommands ref
const aiCommands = computed(() => promptStore.aiCommands)

const showAIContentBox = ref(false)
const aiContentBoxTitle = ref('')
const aiContentBoxContent = ref('')
const aiContentBoxPrompt = ref('')
const selectedTo = ref(0)

const showCustomPromptModal = ref(false)
const editingCommandIndex = ref(-1)

const openCustomPromptModal = (index: number) => {
  editingCommandIndex.value = index
  showCustomPromptModal.value = true
  aiDropdownVisible.value = false  // 关闭 AI 下拉菜单
}

const closeCustomPromptModal = () => {
  showCustomPromptModal.value = false
  editingCommandIndex.value = -1
}

const updateAICommand = (updatedCommand: Partial<AiCommand>) => {
  if (!updatedCommand.label || !updatedCommand.prompt) {
    toast.warning('请填写完整的指令名称和提示词')
    return
  }

  const command: AiCommand = {
    label: updatedCommand.label,
    prompt: updatedCommand.prompt,
  }
  if (editingCommandIndex.value === -1) {
    promptStore.addCommand(command)
  } else {
    promptStore.updateCommand(editingCommandIndex.value, command)
  }
  closeCustomPromptModal()
}

const removeCommand = (index: number) => {
  promptStore.removeCommand(index)
}

const moveCommand = (fromIndex: number, toIndex: number) => {
  promptStore.moveCommand(fromIndex, toIndex)
}

onMounted(() => {
  promptStore.initializeStore()
})

const closeAIContentBox = () => {
  showAIContentBox.value = false;
  resetAIContentBox();
};

const resetAIContentBox = () => {
  aiContentBoxContent.value = '';
  aiContentBoxPrompt.value = '';
  aiContentBoxTitle.value = '';
};

const handleAICommand = async (command: string) => {
  // 就地改写（里程碑 0）：走 AiRewrite 扩展的 diff 预览流程，而非追加式插入
  if (command === '__ai_rewrite_inline__') {
    try {
      const session = await runRewrite(props.editor, 'rewrite')
      if (session?.noChange) {
        toast.info('AI 返回的内容与原文相同，无需修改')
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'AI 改写失败')
    }
    return
  }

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

  const selectedCommand = aiCommands.value.find(cmd => promptStore.getCommandIdentifier(cmd.label) === command)
  if (selectedCommand) {
    prompt = `${selectedCommand.prompt}${selectedText}`
  }

  // Set new prompt and title
  aiContentBoxPrompt.value = prompt;
  aiContentBoxTitle.value = selectedCommand?.label || 'AI 操作'
  
  // Show AI content box
  showAIContentBox.value = true;
};

const insertAIContent = () => {
  try {
    // 确保内容是字符串类型
    const contentToInsert = String(aiContentBoxContent.value || '');
    
    if (!contentToInsert) {
      toast.warning('没有可插入的内容');
      return;
    }

    // 在插入位置添加换行符
    props.editor
      .chain()
      .focus()
      .insertContentAt(selectedTo.value, '\n' + contentToInsert)
      .run();

    // 成功插入后关闭对话框
    closeAIContentBox();
  } catch (error) {
    console.error('插入内容失败:', error);
    toast.error('插入内容失败');
  }
};

const stopGeneration = () => {
  aiStore.stopGeneration();
};

const handleContentUpdate = (newContent: string) => {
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

const handleFontCommand = (command: string) => {
  if (command === 'unset') {
    unsetFontFamily()
  } else {
    setFontFamily(command)
  }
}

const setFontFamily = (font: string) => {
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

const handleColorCommand = (command: string) => {
  if (command === 'unset') {
    unsetColor()
  } else {
    setColor(command)
  }
}

const setColor = (color: string) => {
  props.editor.chain().focus().setColor(color).run()
}

const unsetColor = () => {
  props.editor.chain().focus().unsetColor().run()
}

const isNoteLinkModalOpen = ref(false);

const noteLinkPosition = ref({ top: 0, left: 0 })

const openNoteLinkModal = () => {
  const { from, to } = props.editor.state.selection;
  const start = props.editor.view.coordsAtPos(from);
  const end = props.editor.view.coordsAtPos(to);
  
  const centerX = (start.left + end.left) / 2;
  const bottomY = Math.max(start.bottom, end.bottom);
  
  // 获取编辑器容器的位置
  const editorContainer = document.querySelector<HTMLElement>('.editor-core');
  if (!editorContainer) return
  const editorRect = editorContainer.getBoundingClientRect();
  
  // 设置笔记链接框位置（相对于编辑器容器）
  noteLinkPosition.value = {
    top: bottomY - editorRect.top,
    left: centerX - editorRect.left
  };
  
  isNoteLinkModalOpen.value = true
};

const closeNoteLinkModal = () => {
  isNoteLinkModalOpen.value = false;
};

const toggleNoteLink = () => {
  if (props.editor.isActive('noteLink')) {
    props.editor.chain().focus().unsetMark('noteLink').run();
  } else {
    // 获取选中的文本
    const { from, to } = props.editor.state.selection;
    const selectedText = props.editor.state.doc.textBetween(from, to);
    selectedNoteLinkText.value = selectedText;
    openNoteLinkModal();
  }
};

const addNoteLink = (noteId: string | null) => {
  if (noteId) {
    // 如果已经有笔记链接，先移除它
    if (props.editor.isActive('noteLink')) {
      props.editor.chain().focus().unsetMark('noteLink').run();
    }
    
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

const copyUnformattedText = () => {
  const { from, to } = props.editor.state.selection
  const selectedText = props.editor.state.doc.textBetween(from, to, ' ', ' ')
  
  if (selectedText) {
    // Copy unformatted text to clipboard
    navigator.clipboard.writeText(selectedText).then(() => {
      toast.success('无格式文本已复制到剪贴板')
    }).catch(err => {
      console.error('Failed to copy text: ', err)
      toast.error('复制失败', { detail: err instanceof Error ? err.message : String(err) })
    })
  } else {
    toast.warning('请先选择要复制的文本')
  }
}

// Plus this with other refs
const isEditMode = ref(false)

const handleDropdownVisibleChange = (visible: boolean) => {
  // 当下拉菜单关闭时重置编辑模式
  if (!visible) {
    isEditMode.value = false;
  }
};

// 添加新的 ref
const aiDropdownVisible = ref(false)

const copyToDocChat = () => {
  const selectedText = props.editor.state.doc.textBetween(
    props.editor.state.selection.from,
    props.editor.state.selection.to,
    ' '
  )
  if (selectedText) {
    emitter.emit('copy-to-doc-chat', selectedText)
  }
}

// Plus this near other store initializations

// 添加新的 ref
const selectedLinkText = ref('');
const selectedNoteLinkText = ref('');

</script>

<style lang="scss" scoped>
.bubble-menu-content {
  display: inline-flex;
  align-items: center;
  padding: 5px;
  border: 1px solid var(--border);
  border-radius: var(--radius-overlay);
  background-color: var(--background);
  box-shadow: var(--shadow-hero);
  white-space: nowrap;
  overflow-x: visible;
}

.button-group {
  display: flex;
  align-items: center;
  justify-content: flex-start;
}

.bubble-menu__button {
  display: inline-grid;
  flex-shrink: 0;
  width: 31px;
  height: 31px;
  margin: 0;
  padding: 0;
  place-items: center;
  border: none;
  border-radius: var(--radius-component-sm);
  background-color: transparent;
  color: var(--foreground-muted);
  font-size: var(--app-text-base);
  cursor: pointer;
  transition:
    background-color var(--duration-fast) var(--ease-standard),
    color var(--duration-fast) var(--ease-standard),
    opacity var(--duration-fast) var(--ease-standard);

  &:hover {
    background-color: var(--foreground-5);
    color: var(--foreground);
  }

  &.is-active {
    color: var(--background);
    background-color: var(--foreground);
  }

  &:focus-visible {
    outline: 2px solid var(--ring);
    outline-offset: 1px;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
}

.bubble-menu__button--ai {
  color: var(--accent);
}

.el-dropdown {
  .bubble-menu__button {
    margin: 0;
  }
}

.ai-dropdown-menu {
  min-width: 180px;
  padding: 5px;
  border: 1px solid var(--border);
  border-radius: var(--radius-overlay);
  background-color: var(--background);
  box-shadow: var(--shadow-medium);
  transition: min-width var(--duration-base) var(--ease-standard);
  
  &.edit-mode {
    min-width: 280px;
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
    font-size: var(--app-text-sm);
    padding: 8px 10px;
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
  border: 1px solid var(--foreground-20);
}

.edit-button {
  margin-left: 8px;
  padding: 2px;
  background: transparent;
  border: none;
  cursor: pointer;
}

.ai-command-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  
  .command-label {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}

.ai-command-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-left: 8px;
}

.action-button {
  display: grid;
  width: 24px;
  height: 24px;
  padding: 0;
  place-items: center;
  background: transparent;
  border: none;
  border-radius: var(--radius-component-sm);
  color: var(--foreground-muted);
  cursor: pointer;
  opacity: 0.7;
  transition:
    opacity var(--duration-fast) var(--ease-standard),
    background-color var(--duration-fast) var(--ease-standard);

  &:hover {
    opacity: 1;
    background-color: var(--foreground-5);
  }

  &:disabled {
    opacity: 0.3;
    cursor: not-allowed;
  }
}

.add-command-button {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
}

.separator {
  width: 1px;
  height: 18px;
  background-color: var(--foreground-10);
  margin: 0 5px;
}

.menu-footer {
  display: flex !important;
  align-items: center !important;
  justify-content: flex-end !important;
  padding: 8px 12px !important;
  border-top: 1px solid var(--foreground-10);
  margin-top: 4px;
  
  .add-command-button {
    flex: 1;
    margin-right: 12px;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    background: transparent;
    border: none;
    color: var(--foreground);
    padding: 4px 8px;
    border-radius: var(--radius-component-sm);
    cursor: pointer;
    
    &:hover {
      background-color: var(--foreground-5);
    }
  }
  
  .edit-mode-switch {
    flex-shrink: 0;
  }
}

// 添加过渡动画
.el-dropdown-menu__item {
  transition: background-color var(--duration-fast) var(--ease-standard);
  
  &:hover {
    background-color: var(--foreground-3);
  }
}

@media (prefers-reduced-motion: reduce) {
  .bubble-menu__button,
  .ai-dropdown-menu,
  .action-button,
  .el-dropdown-menu__item {
    transition: none;
  }
}
</style>





















