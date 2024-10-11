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
const retryCount = ref(0)

const handleAICommand = async (command, isRetry = false) => {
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
      prompt = isRetry 
        ? `请重新尝试用不同的风格将以下文本翻译成中文，如果原文是中文，请翻译成英文，生成的内容只包含翻译内容：${selectedText}`
        : `将以下文本翻译成中文，如果原文是中文，请翻译成英文，生成的内容只包含翻译内容：${selectedText}`
      break
    case 'explain':
      prompt = isRetry
        ? `请用不同的方式重新解释以下内容，包括所有细节，生成的内容只包含解释内容：${selectedText}`
        : `请解释以下内容，包括所有细节，生成的内容只包含解释内容：${selectedText}`
      break
    case 'expand':
      prompt = isRetry
        ? `请用不同的方式重新扩写以下内容，提供更多细节，生成的内容只包含扩写内容：${selectedText}`
        : `请扩写以下内容，使其更加详细，生成的内容只包含扩写内容：${selectedText}`
      break
    case 'rewrite':
      prompt = isRetry
        ? `请用另一种方式重写以下内容，使用不同的表达，生成的内容只包含扩写内容：${selectedText}`
        : `请用不同的风格改写以下内容，生成的内容只包含扩写内容：${selectedText}`
      break
    case 'summarize':
      prompt = isRetry
        ? `请重新尝试总结以下内容，使用不同的角度或重点，生成的内容只包含总结内容：${selectedText}`
        : `请总结以下内容，生成的内容只包含总结内容：${selectedText}`
      break
    case 'improve':
      prompt = isRetry
        ? `请重新尝试优化以下内容，使用不同的表达方式提高流畅度，生成的内容只包含优化后的完整内容：${selectedText}`
        : `请优化以下内容，使其更加流畅，生成的内容只包含优化后的完整内容：${selectedText}`
      break
    case 'correct':
      prompt = isRetry
        ? `请重新校对以下内容，指出其中的错别字，语法错误，逻辑错误等问题，注意之前可能遗漏的错误：${selectedText}`
        : `请校对以下内容，指出其中的错别字，语法错误，逻辑错误等问题：${selectedText}`
      break
  }
  
  // 添加重试次数到提示中
  if (isRetry) {
    prompt += `\n这是第 ${retryCount.value} 次重试，请尝试提供不同于之前的回答，这句话只是希望你在不同的尝试次数中使用不同的表达，请在回答中不要带入关于尝试次数的任何信息。`
  }

  // 添加统一的句子
  prompt += `\n输出内容的格式务必符合标准Markdown的语法规则。`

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

  try {
    const { response, isComplete } = await aiStore.singleTurnConversation(prompt, (chunk) => {
      console.log('Received chunk:', chunk);
      props.editor
        .chain()
        .focus()
        .setTextSelection(insertPosition)
        .insertContent(chunk)
        .run();
      insertPosition += chunk.length;
    });

    generatedContent.value = response;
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

  // 修改：添加重试次数计数
  retryCount.value++

  // 重新执行 AI 命令，但使用修改后的提示
  await handleAICommand(lastCommand.value, true)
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