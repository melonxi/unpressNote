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
        <robot theme="outline" :class="{ 'rotate': isGenerating && !isCompleted }" />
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



const handleAICommand = async (command) => {
  isAi.value = true
  const { from, to } = props.editor.state.selection
  console.log('selected from:', from, 'selected to:', to)
  selectedFrom.value = from
  selectedTo.value = to
  const selectedText = props.editor.state.doc.textBetween(from, to)
  
  if (!selectedText) {
    alert('请先选择文本')
    return
  }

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
    case 'rewrite':
      prompt = `请改写以下内容，使其更加简洁：${selectedText}`
      break
    case 'summarize':
      prompt = `请总结以下内容：${selectedText}`
      break
    case 'improve':
      prompt = `请优化以下内容，使其更加流畅：${selectedText}`
      break
    case 'correct':
      prompt = `请校对以下内容：${selectedText}`
      break
  }
  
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

  isGenerating.value = true
  isCompleted.value = false

  let accumulatedContent = '';

  try {
    const { response, isComplete } = await aiStore.singleTurnConversation(prompt, (chunk) => {
      accumulatedContent += chunk;
      
      try {
        // 尝试插入内容
        props.editor
          .chain()
          .focus()
          .setTextSelection(insertPosition)
          .insertContent(chunk)
          .run();
        insertPosition += chunk.length;
      } catch (error) {
        console.error('插入内容时出错:', error);
        
        // 错误处理：尝试清理和格式化内容
        const cleanedChunk = cleanAndFormatContent(chunk);
        
        // 重试插入清理后的内容
        props.editor
          .chain()
          .focus()
          .setTextSelection(insertPosition)
          .insertContent(cleanedChunk)
          .run();
        insertPosition += cleanedChunk.length;
      }
    });

    generatedContent.value = accumulatedContent;
    isCompleted.value = isComplete;
    lastCommand.value = command;
  } catch (error) {
    console.error('AI 操作失败:', error);
    alert('AI 操作失败，请稍后重试');
  } finally {
    isGenerating.value = false;
  }

  props.editor.chain().focus().setTextSelection({
    from: selectedTo.value, 
    to: selectedTo.value + 5 + generatedContent.value.length
  }).run();
}

// 清理和格式化内容的函数
function cleanAndFormatContent(content) {
  // 移除可能导致问题的HTML标签
  content = content.replace(/<\/?[^>]+(>|$)/g, "");
  
  // 确保列表项格式正确
  content = content.replace(/^[-*]\s/gm, "• ");
  
  // 将连续的换行符替换为单个换行符
  content = content.replace(/\n{2,}/g, "\n");
  
  // 移除行首和行尾的空白字符
  content = content.trim();
  
  return content;
}

// 新增函数：用于获取生成内容的长度
const getGeneratedContentLength = () => {
  return generatedContent.value.length
}

// 修改 discardGeneration 函数
const discardGeneration = () => {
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
  isAi.value = false
  isGenerating.value = false
}

// 修改 acceptGeneration 函数
const acceptGeneration = () => {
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
  
  generatedContent.value = ''
  isCompleted.value = false
  isAi.value = false
  isGenerating.value = false
}

const retryGeneration = async () => {
  const generatedLength = getGeneratedContentLength()
  props.editor
    .chain()
    .focus()
    .setTextSelection({from: selectedFrom.value, to: selectedTo.value})
    .unsetStrike()
    .setTextSelection({ from: selectedTo.value, to: selectedTo.value + 5 + generatedLength })
    .deleteSelection()
    .setTextSelection({ from: selectedFrom.value, to: selectedTo.value })
    .run()

  generatedContent.value = ''
  isCompleted.value = false
  isAi.value = true
  isGenerating.value = false

  // 重新执行 AI 命令
  await handleAICommand(lastCommand.value)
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