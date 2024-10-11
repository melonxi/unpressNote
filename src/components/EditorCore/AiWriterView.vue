<template>
  <!-- AI写作助手的主要包装器 -->
  <node-view-wrapper class="ai-writer-wrapper">
    <el-card class="ai-writer-card" shadow="hover">
      <!-- 卡片头部 -->
      <template #header>
        <div class="card-header">
          <span>AI 写作助手</span>
          <!-- 关闭按钮，点击时调用remove方法，在生成过程中禁用 -->
          <el-button link @click="remove" :disabled="isGenerating">
            <el-icon><Close /></el-icon>
          </el-button>
        </div>
      </template>
      <!-- 表单部分，提交时调用generateText方法 -->
      <el-form @submit.prevent="generateText">
        <el-form-item>
          <!-- 文本输入区域，用于输入提示 -->
          <el-input
            v-model="prompt"
            type="textarea"
            :rows="3"
            placeholder="输入你的写作提示..."
            :disabled="isGenerating"
            @keydown.enter.exact.prevent="handleEnter"
            @keydown.enter.shift.exact="handleShiftEnter"
          />
        </el-form-item>
        <el-form-item>
          <!-- 生成文本按钮 -->
          <el-button 
            type="primary" 
            @click="generateText" 
            :loading="isGenerating"
            :disabled="!prompt.trim() || isGenerating"
          >
            {{ buttonText }}
          </el-button>
          <!-- 停止生成按钮，仅在生成过程中显示 -->
          <el-button 
            v-if="isGenerating || isInterrupted"
            type="warning" 
            @click="handleStopGeneration"
            :disabled="!isGenerating"
          >
            {{ isGenerating ? '停止生成' : '已停止' }}
          </el-button>
          <!-- 插入文本按钮 -->
          <el-button 
            type="success" 
            @click="insertText" 
            :disabled="isGenerating || !generatedText"
          >
            插入文本
          </el-button>
        </el-form-item>
      </el-form>
      <!-- 生成的文本显示区域 -->
      <div v-if="generatedText" class="generated-text" ref="textContainer">
        <h4>生成的文本：</h4>
        <Text :text="generatedText" />
      </div>
    </el-card>
  </node-view-wrapper>
</template>

<script setup>
import { ref, computed, onMounted, nextTick, watch } from 'vue'
import { NodeViewWrapper } from '@tiptap/vue-3'
import { ElCard, ElButton, ElForm, ElFormItem, ElInput } from 'element-plus'
import { Close } from '@element-plus/icons-vue'
import { useAIStore } from '@/store/aiChatStore'
import Text from '@/components/AiZoneSubcomponents/Text.vue'
import { ElMessage } from 'element-plus'

// 定义组件的props
const props = defineProps(['editor', 'node'])

// 使用AI store
const aiStore = useAIStore()

// 确保这些是 ref 对象
const isGenerating = ref(false)
const isInterrupted = ref(false)
const isGenerationComplete = ref(false)

// 其他 ref 对象
const prompt = ref('') // 用户输入的提示
const generatedText = ref('') // 生成的文本
const textContainer = ref(null) // 生成文本的容器引用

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
  // 如果节点属性中有prompt，则设置prompt并生成文本
  // 启动文档后里面的内容会被保留并自动生成
  if (props.node.attrs.prompt) {
    prompt.value = props.node.attrs.prompt
    generateText()
  }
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
const generateText = async (event) => {
  if (!prompt.value.trim()) return
  
  if (event && event.shiftKey) return

  logState('Before generation');
  isGenerating.value = true
  isGenerationComplete.value = false
  
  // 只有在非中断状态下才清空文本
  if (!isInterrupted.value) {
    generatedText.value = ''
  } else {
    // 如果是继续生成，重置中断状态
    isInterrupted.value = false
  }
  
  logState('Generation started');
  
  try {
    // 调用AI store的方法生成文本
    const result = await aiStore.singleTurnConversation(
      prompt.value,
      async (chunk) => {
        // 处理每个生成的文本块
        generatedText.value += chunk
        await nextTick()
        if (textContainer.value) {
          textContainer.value.scrollTop = textContainer.value.scrollHeight
        }
      },
      isInterrupted.value ? generatedText.value : '' // 如果是继续生成，传入之前的内容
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
</script>

<style scoped>
.ai-writer-wrapper {
  margin: 1em 0;
}

.ai-writer-card {
  width: 100%;
  border-radius: 8px;
  overflow: hidden;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  background-color: #f0f2f5;
  padding: 12px 20px;
}

.el-form {
  padding: 20px;
}

.generated-text {
  margin-top: 1em;
  border-top: 1px solid #eee;
  padding: 1em;
  max-height: 300px;
  overflow-y: auto;
}

.el-button {
  margin-right: 10px;
}
</style>