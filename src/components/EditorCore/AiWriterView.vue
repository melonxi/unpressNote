<template>
  <node-view-wrapper class="ai-writer-wrapper">
    <el-card class="ai-writer-card" shadow="hover">
      <template #header>
        <div class="card-header">
          <span>AI 写作助手</span>
          <el-button link @click="remove" :disabled="isGenerating">
            <el-icon><Close /></el-icon>
          </el-button>
        </div>
      </template>
      <el-form @submit.prevent="generateText">
        <el-form-item>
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
          <el-button 
            type="primary" 
            @click="generateText" 
            :loading="isGenerating"
            :disabled="!prompt.trim() || isGenerating"
          >
            {{ isGenerating ? '生成中...' : (isInterrupted ? '继续生成' : '生成文本') }}
          </el-button>
          <el-button 
            v-if="isGenerating" 
            type="warning" 
            @click="stopGeneration"
          >
            停止生成
          </el-button>
          <el-button 
            type="success" 
            @click="insertText" 
            :disabled="isGenerating || !generatedText || !isGenerationComplete"
          >
            插入文本
          </el-button>
        </el-form-item>
      </el-form>
      <div v-if="generatedText" class="generated-text" ref="textContainer">
        <h4>生成的文本：</h4>
        <Text :text="generatedText" />
      </div>
    </el-card>
  </node-view-wrapper>
</template>

<script setup>
import { ref, onMounted, nextTick } from 'vue'
import { NodeViewWrapper } from '@tiptap/vue-3'
import { ElCard, ElButton, ElForm, ElFormItem, ElInput } from 'element-plus'
import { Close } from '@element-plus/icons-vue'
import { useAIStore } from '@/store'
import Text from '@/components/AiZoneSubcomponents/Text.vue'
import { ElMessage } from 'element-plus'

const props = defineProps(['editor', 'node'])

const aiStore = useAIStore()

const prompt = ref('')
const generatedText = ref('')
const isGenerating = ref(false)
const isGenerationComplete = ref(false)
const isInterrupted = ref(false)
const textContainer = ref(null)

onMounted(() => {
  if (props.node.attrs.prompt) {
    prompt.value = props.node.attrs.prompt
    generateText()
  }
})

const handleEnter = (event) => {
  event.preventDefault();
  generateText();
}

const handleShiftEnter = (event) => {
  // 不需要手动添加换行符，因为默认行为已经会添加一个
  // 阻止默认行为，以防止可能的双重换行
  event.preventDefault();
  // 在光标位置插入一个换行符
  const cursorPosition = event.target.selectionStart;
  prompt.value = prompt.value.slice(0, cursorPosition) + '\n' + prompt.value.slice(cursorPosition);
  // 将光标移动到新行
  nextTick(() => {
    event.target.selectionStart = event.target.selectionEnd = cursorPosition + 1;
  });
}

const generateText = async (event) => {
  if (!prompt.value.trim()) return
  
  // 如果是从键盘事件触发的，且是shift+enter，不执行生成
  if (event && event.shiftKey) return

  isGenerating.value = true
  isGenerationComplete.value = false
  isInterrupted.value = false
  generatedText.value = ''
  
  try {
    const result = await aiStore.singleTurnConversation(
      prompt.value,
      async (chunk) => {
        generatedText.value += chunk
        await nextTick()
        if (textContainer.value) {
          textContainer.value.scrollTop = textContainer.value.scrollHeight
        }
      }
    )
    
    isGenerationComplete.value = result.isComplete
    if (result.error) {
      console.error('生成文本时发生错误:', result.error)
      ElMessage.error(`生成文本失败: ${result.error}`)
    }
  } catch (error) {
    console.error('生成文本失败:', error)
    ElMessage.error('生成文本失败')
  } finally {
    isGenerating.value = false
  }
}

const stopGeneration = () => {
  aiStore.stopGeneration()
  isGenerating.value = false
  isInterrupted.value = true
  // 不要设置 isGenerationComplete 为 true，因为生成并未完成
}

const insertText = () => {
  if (props.editor) {
    const { from, to } = props.editor.state.selection
    console.log("from",from,"to",to)
    props.editor
      .chain()
      .focus()
      //.deleteRange({ from, to })
      .insertContent(generatedText.value)
      .run()
    
    console.info('AI 写作助手内容已插入')
  } else {
    console.warn('编辑器实例不可用')
  }
}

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