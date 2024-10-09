<template>
  <node-view-wrapper class="ai-writer-wrapper">
    <el-card class="ai-writer-card">
      <template #header>
        <div class="card-header">
          <span>AI 写作助手</span>
          <el-button type="text" @click="remove">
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
          />
        </el-form-item>
        <el-form-item>
          <el-select v-model="tone" placeholder="选择语气">
            <el-option
              v-for="item in tones"
              :key="item.value"
              :label="item.label"
              :value="item.value"
            />
          </el-select>
        </el-form-item>
        <el-form-item>
          <el-button type="primary" @click="generateText" :loading="isLoading">
            {{ isLoading ? '生成中...' : '生成文本' }}
          </el-button>
        </el-form-item>
      </el-form>
      <div v-if="generatedText" class="generated-text">
        <h4>生成的文本：</h4>
        <p>{{ generatedText }}</p>
        <el-button type="success" @click="insertText">插入文本</el-button>
      </div>
    </el-card>
  </node-view-wrapper>
</template>

<script setup>
import { ref } from 'vue'
import { NodeViewWrapper } from '@tiptap/vue-3'
import { ElCard, ElButton, ElForm, ElFormItem, ElInput, ElSelect, ElOption } from 'element-plus'
import { Close } from '@element-plus/icons-vue'
import { useAIStore } from '@/store'

const props = defineProps(['editor', 'node'])

const aiStore = useAIStore()

const prompt = ref('')
const tone = ref('')
const generatedText = ref('')
const isLoading = ref(false)

const tones = [
  { value: 'formal', label: '正式' },
  { value: 'casual', label: '随意' },
  { value: 'humorous', label: '幽默' },
  { value: 'professional', label: '专业' },
]

const generateText = async () => {
  if (!prompt.value) return
  
  isLoading.value = true
  try {
    const response = await aiStore.sendMessage(`以${tone.value}的语气写作：${prompt.value}`)
    generatedText.value = response.content
  } catch (error) {
    console.error('生成文本失败:', error)
  } finally {
    isLoading.value = false
  }
}

const insertText = () => {
  props.editor
    .chain()
    .focus()
    .insertContent(generatedText.value)
    .run()
  
  remove()
}

const remove = () => {
  console.info('开始删除 AI 写作助手节点')
  console.debug('当前编辑器状态:', props.editor.getJSON())
  
  try {
    const result = props.editor
      .chain()
      .focus()
      .deleteNode('aiWriter')
      .run()
    
    console.info('deleteNode 命令执行结果:', result)
    
    if (result) {
      console.info('AI 写作助手节点删除成功')
    } else {
      console.warn('AI 写作助手节点删除失败')
    }
    
    console.debug('删除后的编辑器状态:', props.editor.getJSON())
    
    // 如果节点仍然存在，尝试强制删除
    if (props.editor.getJSON().content.some(node => node.type === 'aiWriter')) {
      console.warn('节点仍然存在，尝试强制删除')
      props.editor.commands.deleteSelection()
      console.debug('强制删除后的编辑器状态:', props.editor.getJSON())
    }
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
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.generated-text {
  margin-top: 1em;
  border-top: 1px solid #eee;
  padding-top: 1em;
}
</style>