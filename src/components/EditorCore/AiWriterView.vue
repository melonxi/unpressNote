<template>
  <node-view-wrapper class="ai-writer-wrapper">
    <div class="ai-writer-container">
      <!-- 图标和关闭按钮 -->
      <div class="ai-writer-header">
        <robot theme="outline" class="robot-icon" :class="{ 'bounce': isGenerating }" />
        <el-button class="close-button" circle @click="remove" :disabled="isGenerating">
          <close theme="outline" />
        </el-button>
      </div>

      <!-- 输入区域 -->
      <el-input
        v-model="prompt"
        type="textarea"
        :rows="2"
        placeholder="输入你的写作提示..."
        :disabled="isGenerating"
        @keydown.enter.exact.prevent="handleEnter"
        @keydown.enter.shift.exact="handleShiftEnter"
        ref="promptInput"
      />

      <!-- 修改按钮组 -->
      <div class="button-group">
        <el-tooltip
          :content="prompt.trim() ? '' : '输入框是空的哦，写点想法，让AI帮你生成'"
          placement="top"
          :disabled="!!prompt.trim()"
        >
          <el-button 
            type="primary" 
            @click="generateText"
            :loading="isGenerating"
            :disabled="isGenerating"
          >
            {{ buttonText }}
          </el-button>
        </el-tooltip>
        <el-dropdown @command="handleCommand" trigger="hover">
          <el-button type="info">
            更多点子 <el-icon class="el-icon--right"><arrow-down /></el-icon>
          </el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="title">根据标题思考</el-dropdown-item>
              <el-dropdown-item command="content">根据内容续写</el-dropdown-item>
              <el-dropdown-item command="subdocument">创建相关子文档</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <el-button 
          v-if="isGenerating || isInterrupted"
          type="warning" 
          @click="handleStopGeneration"
          :disabled="!isGenerating"
        >
          {{ isGenerating ? '停止' : '已停止' }}
        </el-button>
        <el-button 
          type="success" 
          @click="insertText" 
          :disabled="isGenerating || !generatedText"
        >
          插入到原文
        </el-button>
      </div>

      <!-- 生成的文本显示区域 -->
      <div v-if="generatedText" class="generated-text" ref="textContainer">
        <Text :text="generatedText" />
      </div>
    </div>
  </node-view-wrapper>
</template>

<script setup>
import { ref, computed, onMounted, nextTick, watch } from 'vue'
import { NodeViewWrapper } from '@tiptap/vue-3'
import { ElButton, ElInput, ElDropdown, ElDropdownMenu, ElDropdownItem, ElTooltip } from 'element-plus'
import { Robot, Close, ArrowDown } from '@icon-park/vue-next'
import Text from '@/components/Text.vue'
import { ElMessage } from 'element-plus'
import Paragraph from '@tiptap/extension-paragraph'
import { generateJSON } from '@tiptap/html'

import { useAIStore } from '@/store/aiChatStore'
import { useNoteStore } from '@/store/noteStore'


// 定义组件的props
const props = defineProps({
  editor: Object,
  node: Object,
  updateAttributes: Function,
  getPos: Function,
})

// 使用AI store 和 note store
const aiStore = useAIStore()
const noteStore = useNoteStore()

const currentNoteId = computed(() => noteStore.currentNoteId)
const currentNote = computed(() => noteStore.noteTreeMap[currentNoteId.value])

const currentNoteTitle = computed(() => currentNote.value.title)

// 确保这些是 ref 对象
const isGenerating = ref(false)
const isInterrupted = ref(false)
const isGenerationComplete = ref(false)

// 其他 ref 对象
const prompt = ref(props.node.attrs.prompt || '') // 用户输入的提示
const generatedText = ref(props.node.attrs.generatedText || '') // 生成的文本
const textContainer = ref(null) // 生成文本的容器引用
const promptInput = ref(null);

// 计算属性：根据当前状态决定按钮文本
const buttonText = computed(() => {
  if (isGenerating.value) {
    return '生成中...'
  } else if (isInterrupted.value && generatedText.value) {
    return '继续生成'
  } else {
    return '生成文本'
  }
})

// 组件挂载时的操作
onMounted(() => {
  if (props.node.attrs.prompt) {
    prompt.value = props.node.attrs.prompt
    if (!props.node.attrs.generatedText) {
      generateText()
    }
  }
  
  // Focus on the input field after component is mounted
  nextTick(() => {
    promptInput.value.focus();
  });
})

// 处理回车键按下事件
const handleEnter = (event) => {
  event.preventDefault();
  generateText();
}

// 处理Shift+Enter键按下事件
const handleShiftEnter = (event) => {
  event.preventDefault();
  // 在光标位置插入一个换行符
  const cursorPosition = event.target.selectionStart;
  prompt.value = prompt.value.slice(0, cursorPosition) + '\n' + prompt.value.slice(cursorPosition);
  // 将光标移动到新行
  nextTick(() => {
    event.target.selectionStart = event.target.selectionEnd = cursorPosition + 1;
  });
}

// 添加一个用于记录状态的函数
const logState = (action) => {
  console.log(`[${action}] isGenerating: ${isGenerating.value}, isInterrupted: ${isInterrupted.value}, isGenerationComplete: ${isGenerationComplete.value}`);
}

// 修改 stopGeneration 函数
const handleStopGeneration = () => {
  logState('Before stopping');
  aiStore.stopGeneration()
  isGenerating.value = false
  isInterrupted.value = true
  isGenerationComplete.value = false
  ElMessage.info('生成已停止')
  logState('After stopping');
}

// 修改 generateText 函数
const generateText = async () => {
  if (!prompt.value.trim()) {
    ElMessage.warning('请先输入一些想法，让AI帮你生成')
    return
  }
  
  if (isGenerating.value) return

  logState('Before generation');
  isGenerating.value = true
  isGenerationComplete.value = false
  
  // Only clear the text if not in interrupted state
  if (!isInterrupted.value) {
    generatedText.value = ''
  } else {
    // Reset interrupted state if continuing generation
    isInterrupted.value = false
  }
  
  logState('Generation started');
  
  try {
    const result = await aiStore.singleTurnConversation(
      prompt.value,
      async (chunk) => {
        generatedText.value += chunk
        // Update the node attributes
        props.updateAttributes({ 
          prompt: prompt.value,
          generatedText: generatedText.value 
        })
        await nextTick()
        if (textContainer.value) {
          textContainer.value.scrollTop = textContainer.value.scrollHeight
        }
      },
      isInterrupted.value ? generatedText.value : ''
    )
    
    isGenerationComplete.value = result.isComplete
    logState('Generation completed');
    if (result.error) {
      console.error('生成文本时发生错误:', result.error)
      ElMessage.error(`生成文本失败: ${result.error}`)
    }
  } catch (error) {
    console.error('生成文本失败:', error)
    ElMessage.error('生成文本失败')
    logState('Generation failed');
  } finally {
    isGenerating.value = false
    logState('Generation process ended');
  }
}

// 处下拉菜单的选择
const handleCommand = (command) => {
  switch (command) {
    case 'title':
      generateFromTitle();
      break;
    case 'content':
      generateFromContent();
      break;
    case 'subdocument':
      createSubdocumentAndInsert();
      break;
  }
}

// 根据标题生成内容
const generateFromTitle = async () => {
  try {
    const title = currentNoteTitle.value;
    const titlePrompt = `你是tiptap编辑器的续写助手，请根据标题"${title}"，为我生成一篇合适的文档，遵循tiptap的html格式，但不要带任何的html标志。`;
    prompt.value = titlePrompt;
    await generateText();
  } catch (error) {
    console.error('根据标题生成内容失败:', error);
    ElMessage.error('根据标题生成内容失败');
  }
}

// 根据内容续写
const generateFromContent = async () => {
  try {
    const content = props.editor.getHTML();
    const contentPrompt = `你是tiptap编辑器的续写助手，请在以下内容基础上, 继续写下去，遵循tiptap的html格式，但不要带任何的html标志。: ${content}`;
    prompt.value = contentPrompt;
    await generateText();
  } catch (error) {
    console.error('根据内容续写失败:', error);
    ElMessage.error('根据内容续写失败');
  }
}

// 修改 insertText 函数
const insertText = () => {
  if (props.editor && generatedText.value) {
    const { from, to } = props.editor.state.selection
    console.log("from", from, "to", to)
    props.editor
      .chain()
      .focus()
      .insertContent(generatedText.value)
      .run()
    
    console.info('AI 写作助手内容已插入')
    ElMessage.success('文本已插入')
  } else {
    console.warn('编辑器实例不可用或没有生成的文本')
    ElMessage.warning('没有可插入的文本')
  }
}

// 移除AI写作助手节点
const remove = () => {
  if (isGenerating.value) return

  console.info('开始删除 AI 写作助手节点')
  console.debug('当前编辑器状态:', props.editor.getJSON())
  
  try {
    const result = props.editor
      .chain()
      .focus()
      .deleteAiWriter()
      .run()
    
    console.info('deleteAiWriter 命令执行结果:', result)
    
    if (result) {
      console.info('AI 写作助手节点删除成功')
    } else {
      console.warn('AI 写作助手节点删除失败')
    }
    
    console.debug('删除后的编辑器状态:', props.editor.getJSON())
  } catch (error) {
    console.error('删除 AI 写作助手节点时发生错误:', error)
  }
}

// 添加监听器来跟踪状态变化
watch([isGenerating, isInterrupted, isGenerationComplete], 
  ([newGenerating, newInterrupted, newComplete], 
   [oldGenerating, oldInterrupted, oldComplete]) => {
  console.log('State changed:',
    `isGenerating: ${oldGenerating} -> ${newGenerating},`,
    `isInterrupted: ${oldInterrupted} -> ${newInterrupted},`,
    `isGenerationComplete: ${oldComplete} -> ${newComplete}`
  );
});

// Add a watch for prompt changes
watch(prompt, (newPrompt) => {
  props.updateAttributes({ prompt: newPrompt })
})

const createSubdocumentAndInsert = async () => {
  try {
    const contentPrompt = `你是tiptap编辑器的AI助手，请根据以下用户的提示生成内容，用户的提示是：${prompt.value}。遵循如下的tiptap的json格式，灵活使用titptap各种内置node和mark：{
      type: 'doc',
      content: [
        {
          type: 'paragraph',
         content: [{ type: 'text', text: "" }]
       }
     ]
    }。使用纯的json字符串，不要带json标志。`

    prompt.value = contentPrompt;
    console.log("prompt.value", prompt.value)
    await generateText();

    if (!generatedText.value) {
      ElMessage.warning('没有生成的内容可插入')
      return
    }

    const aiStore = useAIStore()
    
    const titlePrompt = `请为以下内容生成一个简短的标题（不超过10个字符）：\n${generatedText.value}...`
    const { response: generatedTitle } = await aiStore.singleTurnConversation(titlePrompt, () => {})
    
    const parentNoteId = noteStore.currentNoteId
    const newNoteId = noteStore.createNote(parentNoteId, generatedTitle || '新子文档')
    await noteStore.updateNoteInEditor(newNoteId, 'title', generatedTitle || '新子文档')

    await noteStore.updateNoteInEditor(newNoteId, 'content', JSON.parse(generatedText.value))

    const start = props.editor.state.selection.from
    props.editor
      .chain()
      .focus()
      .insertContent(generatedTitle)
      .setTextSelection({ from: start-1, to: start + generatedTitle.length+1 })
      .setNoteLink({ noteId: newNoteId, title: generatedTitle })
      .setTextSelection(start + generatedTitle)
      .unsetAllMarks()
      .run()

    ElMessage.success('子文档已创建并插入链接')
  } catch (error) {
    console.error('创建子文档并插入链接失败:', error)
    ElMessage.error('创建子文档并插入链接失败')
  }
}

</script>

<style scoped>
.ai-writer-wrapper {
  margin: 0.5em 0;
}

.ai-writer-container {
  background-color: #f5f7fa;
  border-radius: 8px;
  box-shadow: 1px 1px 2px rgba(0, 0, 0, 0.3);
  padding: 12px;
}

.ai-writer-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.robot-icon {
  font-size: 24px;
  color: #409EFF;
  transition: transform 0.3s ease;
}

.close-button {
  padding: 6px;
}

.el-input {
  margin-bottom: 12px;
}

.button-group {
  display: flex;
  gap: 8px;
  margin-top: 8px;
  margin-bottom: 8px;
}

.button-group .el-button {
  flex: 1;
}

.generated-text {
  max-height: calc(100vh - 440px); /* 调整这个值以适应您的布局 */
  overflow-y: auto;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  padding: 12px;
  background-color: #ffffff;
  font-size: 14px;
}

/* 响应式设计 */
@media (max-width: 768px) {
  .ai-writer-container {
    padding: 8px;
  }

  .button-group {
    flex-wrap: wrap;
  }

  .button-group .el-button {
    flex-basis: calc(50% - 4px);
  }
}

.robot-icon.bounce {
  animation: bounce 0.5s infinite alternate;
}

@keyframes bounce {
  from {
    transform: translateY(0);
  }
  to {
    transform: translateY(-5px);
  }
}

.el-dropdown {
  display: inline-block;
}
</style>

