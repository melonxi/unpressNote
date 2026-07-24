<template>
  <teleport to="body">
    <Transition name="fade">
      <div v-if="show" class="ai-content-box">
        <Transition name="slide-fade">
          <div class="ai-content-box__inner">
            <div class="ai-content-box__header">
              <h3>{{ title }}</h3>
              <el-button class="close-button" circle @click="closeAIContentBox" :disabled="isGenerating">
                <close theme="outline" />
              </el-button>
            </div>
            <el-input
              v-model="prompt"
              type="textarea"
              :rows="2"
              placeholder="输入你的提示..."
              :disabled="isGenerating"
              @keydown.enter.exact.prevent="handleEnter"
              @keydown.enter.shift.exact="handleShiftEnter"
            />
            <div class="button-group">
              <el-button 
                @click="generateText" 
                :loading="isGenerating"
                :disabled="!prompt.trim() || isGenerating"
              >
                {{ buttonText }}
              </el-button>
              <el-button 
                v-if="isGenerating || isInterrupted"
                @click="handleStopGeneration"
                :disabled="!isGenerating"
              >
                {{ isGenerating ? '停止' : '已停止' }}
              </el-button>
              <el-button 
                @click="handleInsert"
                :disabled="isGenerating || !content"
              >
                插入内容
              </el-button>
              <el-button 
                @click="copyToDocChat" 
                :disabled="isGenerating || !prompt.trim()"
              >
                详细了解
              </el-button>
            </div>
            <div v-if="content" class="ai-content-box__content" ref="contentContainer">
              <Text :text="content" />
            </div>
          </div>
        </Transition>
      </div>
    </Transition>
  </teleport>
</template>

<script setup lang="ts">
import { ref, computed, watch, nextTick, inject } from 'vue';
import { ElButton, ElInput } from 'element-plus';
import { Close, Robot } from '@icon-park/vue-next';
import Text from '@/components/Text.vue';
import { useAIStore } from '@/store/aiChatStore';
import { ElMessage } from 'element-plus';
import emitter from '@/utils/eventBus'
import { useNoteStore } from '@/store/noteStore'
import { useDocChatStore } from '@/store/docChatStore'

const props = defineProps<{
  show?: boolean
  title?: string
  initialPrompt?: string
  initialContent?: string
}>()

const emit = defineEmits<{
  close: []
  insert: []
  stop: []
  contentUpdate: [content: string]
  reset: []
}>()

const aiStore = useAIStore();

const prompt = ref(props.initialPrompt || '');
const content = ref(props.initialContent || '');  // 修改这行
const contentContainer = ref<HTMLElement | null>(null);

const isGenerating = ref(false);
const isInterrupted = ref(false);
const isGenerationComplete = ref(false);

const buttonText = computed(() => {
  if (isGenerating.value) {
    return '生成中...';
  } else if (isInterrupted.value && content.value) {
    return '继续生成';
  } else {
    return '生成文本';
  }
});

watch(() => content.value, (newContent) => {
  emit('contentUpdate', newContent);
  if (contentContainer.value) {
    contentContainer.value.scrollTop = contentContainer.value.scrollHeight;
  }
});

const handleEnter = (event: Event | KeyboardEvent): void => {
  event.preventDefault();
  generateText();
};

const handleShiftEnter = (event: Event | KeyboardEvent): void => {
  event.preventDefault();
  const target = event.target as HTMLTextAreaElement
  const cursorPosition = target.selectionStart;
  prompt.value = prompt.value.slice(0, cursorPosition) + '\n' + prompt.value.slice(cursorPosition);
  nextTick(() => {
    target.selectionStart = target.selectionEnd = cursorPosition + 1;
  });
};

const resetState = (): void => {
  prompt.value = '';
  content.value = '';
  isGenerating.value = false;
  isInterrupted.value = false;
  isGenerationComplete.value = false;
  emit('reset');
};

const closeAIContentBox = (): void => {
  resetState();
  emit('close');
};

const handleStopGeneration = (): void => {
  aiStore.stopGeneration();
  isGenerating.value = false;
  isInterrupted.value = true;
  isGenerationComplete.value = false;
  ElMessage.info('生成已停止');
  emit('stop');
};

const generateText = async (): Promise<void> => {
  if (!prompt.value.trim()) return;
  
  isGenerating.value = true;
  isGenerationComplete.value = false;
  
  if (!isInterrupted.value) {
    content.value = '';
  } else {
    isInterrupted.value = false;
  }
  
  try {
    const result = await aiStore.singleTurnConversation(
      prompt.value,
      (chunk) => {
        content.value += chunk;
      },
      isInterrupted.value ? content.value : ''
    );
    
    isGenerationComplete.value = result.isComplete;
    if (result.error) {
      console.error('生成文本时发生错误:', result.error);
      ElMessage.error(`生成文本失败: ${result.error}`);
    }
  } catch (error) {
    console.error('生成文本失败:', error);
    ElMessage.error('生成文本失败');
  } finally {
    isGenerating.value = false;
  }
};

watch(() => props.initialPrompt, (newPrompt) => {
  if (newPrompt) {
    prompt.value = newPrompt;
    generateText();
  }
}, { immediate: true });

const noteStore = useNoteStore()
const docChatStore = useDocChatStore()
const openPluginBar = inject<() => void>('openPluginBar', () => {})

const copyToDocChat = async (): Promise<void> => {
  if (!prompt.value.trim()) {
    ElMessage.warning('请先输入内容')
    return
  }

  try {
    // 1. 检查是否有当前笔记
    const currentNoteId = noteStore.currentNoteId
    if (!currentNoteId) {
      ElMessage.warning('请先选择一个笔记')
      return
    }

    // 2. 创建新聊天
    const newChat = await docChatStore.createNewDocChat()

    // 3. 建立关联
    await docChatStore.associateChatWithNote(newChat.id, currentNoteId)

    // 4. 打开插件栏并切换到 AI 区域
    openPluginBar()
    
    // 5. 将内容复制到新聊天
    emitter.emit('copy-to-doc-chat', prompt.value)

    ElMessage.success('已创建新聊天并复制内容')
  } catch (error) {
    console.error('Failed to create and link new chat:', error)
    ElMessage.error('创建聊天失败')
  }
}

const handleInsert = (): void => {
  emit('insert');
  resetState();
};
</script>

<style scoped>
.ai-content-box {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: rgba(0, 0, 0, 0.5);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 1000;
}

.ai-content-box__inner {
  background-color: #ffffff;
  padding: 24px;
  border-radius: 12px;
  width: 680px;  /* 调整宽度 */
  max-width: 90vw;
  max-height: 85vh;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
  display: flex;
  flex-direction: column;
  gap: 16px;  /* 统一间距 */
}

.ai-content-box__header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 16px;
  border-bottom: 1px solid #f0f0f0;
}

.ai-content-box__header h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 500;
  color: #1a1a1a;
}

.close-button {
  height: 28px;
  width: 28px;
  padding: 0;
  border: none;
}

/* 输入框样式优化 */
:deep(.el-textarea__wrapper) {
  box-shadow: none !important;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  padding: 8px 12px;
  
  &:hover, &:focus {
    border-color: #b3b3b3;
  }
}

:deep(.el-textarea__inner) {
  font-size: 14px;
  
  &::placeholder {
    color: #999;
  }
}

.button-group {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 4px;
}

/* 按钮样式统一 */
:deep(.el-button) {
  font-size: 14px;
  height: 32px;
  padding: 0 16px;
  border-radius: 4px;
}

.ai-content-box__content {
  flex-grow: 1;
  min-height: 200px;
  max-height: calc(85vh - 200px);
  overflow-y: auto;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  padding: 16px;
  background-color: #fafafa;
  font-size: 14px;
  line-height: 1.6;
  color: #333;
  
  /* 添加滚动条样式 */
  &::-webkit-scrollbar {
    width: 6px;
  }
  
  &::-webkit-scrollbar-thumb {
    background-color: #d9d9d9;
    border-radius: 3px;
  }
  
  &::-webkit-scrollbar-track {
    background-color: transparent;
  }
}

/* 添加以下过渡效果样式 */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.3s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.slide-fade-enter-active,
.slide-fade-leave-active {
  transition: all 0.3s ease;
}

.slide-fade-enter-from,
.slide-fade-leave-to {
  transform: translateY(-20px);
  opacity: 0;
}
</style>
