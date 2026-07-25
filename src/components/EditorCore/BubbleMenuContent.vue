<template>
  <div class="bubble-menu-content" ref="bubbleMenuRef">
    <div class="button-group">
      <!-- Text formatting buttons -->
      <el-tooltip
        v-for="button in textFormattingButtons"
        :key="button.command"
        :content="button.tooltip"
        effect="dark"
        placement="top"
      >
        <el-button
          class="bubble-menu__button"
          :class="{ 'is-active': editor.isActive(button.command) }"
          @click="button.action"
        >
          <component :is="button.icon" theme="outline" />
        </el-button>
      </el-tooltip>

      <div class="separator"></div>

      <!-- Font and color buttons -->
      <el-tooltip content="字体" effect="dark" placement="top">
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
      </el-tooltip>

      <el-tooltip content="文字颜色" effect="dark" placement="top">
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
      </el-tooltip>

      <div class="separator"></div>

      <!-- Link buttons -->
      <el-tooltip content="添加链接" effect="dark" placement="top">
        <el-button
          class="bubble-menu__button"
          :class="{ 'is-active': editor.isActive('link') }"
          @click="toggleLink"
        >
          <LinkOne theme="outline" />
        </el-button>
      </el-tooltip>  

      <el-tooltip content="添加笔记链接" effect="dark" placement="top">
        <el-button
          class="bubble-menu__button"
          @click="toggleNoteLink"
          :class="{ 'is-active': editor.isActive('noteLink') }"
        >
          <link-four theme="outline"/>
        </el-button>
      </el-tooltip>

      <div class="separator"></div>

      <!-- Utility buttons -->
      <el-tooltip content="复制无格式文本" effect="dark" placement="top">
        <el-button
          class="bubble-menu__button"
          @click="copyUnformattedText"
        >
          <clipboard theme="outline" />
        </el-button>
      </el-tooltip>

      <el-tooltip content="清除格式" effect="dark" placement="top">
        <el-button
          class="bubble-menu__button"
          @click="clearFormatting"
        >
          <ClearFormat theme="outline" />
        </el-button>
      </el-tooltip>

      <div class="separator"></div>

      <!-- AI operation button -->
      <el-tooltip content="AI 操作" effect="dark" placement="top">
        <el-dropdown @command="handleAICommand" trigger="click" @visible-change="handleDropdownVisibleChange" v-model="aiDropdownVisible">
          <el-button class="bubble-menu__button">
            <Robot theme="outline" />
          </el-button>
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
                    <el-button class="action-button" @click.stop="openCustomPromptModal(index)">
                      <Edit theme="outline" size="12" />
                    </el-button>
                    <el-button class="action-button" @click.stop="removeCommand(index)">
                      <Delete theme="outline" size="12" />
                    </el-button>
                    <el-button class="action-button" @click.stop="moveCommand(index, index - 1)" :disabled="index === 0">
                      <ArrowUp theme="outline" size="12" />
                    </el-button>
                    <el-button class="action-button" @click.stop="moveCommand(index, index + 1)" :disabled="index === aiCommands.length - 1">
                      <ArrowDown theme="outline" size="12" />
                    </el-button>
                  </div>
                </div>
              </el-dropdown-item>

              <!-- Footer -->
              <el-dropdown-item class="menu-footer">
                <template v-if="isEditMode">
                  <el-button class="add-command-button" @click.stop="openCustomPromptModal(-1)">
                    <Plus theme="outline" size="12" /> 添加新指令
                  </el-button>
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
      </el-tooltip>

      <el-tooltip content="复制到文档聊天" placement="top">
        <button 
          class="bubble-menu__button"
          @click="copyToDocChat"
        >
          <afferent-two theme="outline"/>
        </button>
      </el-tooltip>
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
import { ref, computed, watch, onMounted } from 'vue'
import type { Editor } from '@tiptap/core'
import { TextBold, TextItalic, Strikethrough, TextUnderline, HighLight, LinkOne, Robot, Code as CodeIcon, FileText, Fill, CloseSmall, DoubleUp, DoubleDown, ClearFormat, Edit, Delete, ArrowUp, ArrowDown, Plus, Clipboard, AfferentTwo } from '@icon-park/vue-next'
import { ElButton, ElButtonGroup, ElDropdown, ElDropdownMenu, ElDropdownItem } from 'element-plus'
import { LinkFour } from '@icon-park/vue-next';
import { useAIStore } from '@/store/aiChatStore'
import AIContentBox from './AIContentBox.vue'
import LinkInputBox from './linkInputBox.vue'
import NoteLinkModal from './NoteLinkModal.vue'
import CustomPromptModal from './CustomPromptModal.vue'
import { usePromptStore, type AiCommand } from '@/store/promptStore'
import { ElMessage } from 'element-plus'
import { ElTooltip } from 'element-plus'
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
  { icon: TextBold, command: 'bold', action: () => props.editor.chain().focus().toggleBold().run(), tooltip: '粗体' },
  { icon: TextItalic, command: 'italic', action: () => props.editor.chain().focus().toggleItalic().run(), tooltip: '斜体' },
  { icon: Strikethrough, command: 'strike', action: () => props.editor.chain().focus().toggleStrike().run(), tooltip: '删除线' },
  { icon: TextUnderline, command: 'underline', action: () => props.editor.chain().focus().toggleUnderline().run(), tooltip: '下划线' },
  { icon: HighLight, command: 'highlight', action: () => props.editor.chain().focus().toggleHighlight().run(), tooltip: '高亮' },
  { icon: CodeIcon, command: 'code', action: () => props.editor.chain().focus().toggleCode().run(), tooltip: '代码' },
  { icon: DoubleUp, command: 'superscript', action: () => props.editor.chain().focus().toggleSuperscript().run(), tooltip: '上标' },
  { icon: DoubleDown, command: 'subscript', action: () => props.editor.chain().focus().toggleSubscript().run(), tooltip: '下标' },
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
    ElMessage.warning('请填写完整的指令名称和提示词')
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
        ElMessage.info('AI 返回的内容与原文相同，无需修改')
      }
    } catch (error) {
      ElMessage.error(error instanceof Error ? error.message : 'AI 改写失败')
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
      ElMessage.warning('没有可插入的内容');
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
    ElMessage.error('插入内容失败');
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
      ElMessage({
        message: '无格式文本已复制到剪贴板',
        type: 'success',
        duration: 2000
      })
    }).catch(err => {
      console.error('Failed to copy text: ', err)
      ElMessage({
        message: '复制失败',
        type: 'error',
        duration: 2000
      })
    })
  } else {
    ElMessage({
      message: '请先选择要复制的文本',
      type: 'warning',
      duration: 2000
    })
  }
}

// Add this with other refs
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

// Add this near other store initializations

// 添加新的 ref
const selectedLinkText = ref('');
const selectedNoteLinkText = ref('');

</script>

<style lang="scss" scoped>
.bubble-menu-content {
  display: inline-flex;
  align-items: center;
  background-color: var(--foreground-3);
  border-radius: 8px;
  box-shadow: 1px 1px 2px color-mix(in oklch, var(--foreground) 30%, transparent);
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
  color: var(--foreground-60);
  font-size: 16px;
  cursor: pointer;
  transition: all 0.3s;

  &:hover {
    background-color: var(--foreground-5);
  }

  &.is-active {
    color: var(--accent);
    background-color: color-mix(in oklch, var(--accent) 10%, var(--background));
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
  background-color: var(--foreground-3);
  border: none;
  border-radius: 8px;
  padding: 4px;
  min-width: 60px; // 默认宽度
  transition: min-width 0.3s ease;
  
  &.edit-mode {
    min-width: 200px; // 编辑模式下的宽度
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
  padding: 2px;
  background: transparent;
  border: none;
  cursor: pointer;
  opacity: 0.7;
  transition: opacity 0.2s;

  &:hover {
    opacity: 1;
    background-color: color-mix(in oklch, var(--foreground) 5%, transparent);
    border-radius: 4px;
  }

  &:disabled {
    opacity: 0.3;
    cursor: not-allowed;
  }
}

// Optional: Add transition for smooth show/hide of action buttons
.ai-command-actions {
  .action-button {
    transition: all 0.3s ease;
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
  height: 20px;
  background-color: var(--foreground-10);
  margin: 0 4px;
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
    color: var(--accent);
    padding: 4px 8px;
    border-radius: 4px;
    
    &:hover {
      background-color: color-mix(in oklch, var(--accent) 10%, var(--background));
    }
  }
  
  .edit-mode-switch {
    flex-shrink: 0;
  }
}

// 添加过渡动画
.el-dropdown-menu__item {
  transition: all 0.3s ease;
  
  &:hover {
    background-color: var(--foreground-3);
  }
}
</style>























