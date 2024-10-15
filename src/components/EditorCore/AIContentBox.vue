<template>
  <teleport to="body">
    <transition name="fade">
      <div v-if="show" class="ai-content-box">
        <transition name="slide-fade">
          <div v-if="show" class="ai-content-box__inner">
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
                type="primary" 
                @click="generateText" 
                :loading="isGenerating"
                :disabled="!prompt.trim() || isGenerating"
              >
                {{ buttonText }}
              </el-button>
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
                @click="$emit('insert')" 
                :disabled="isGenerating || !content"
              >
                插入内容
              </el-button>
            </div>
            <div v-if="content" class="ai-content-box__content" ref="contentContainer">
              <Text :text="content" />
            </div>
          </div>
        </transition>
      </div>
    </transition>
  </teleport>
</template>

<script setup>
import { ref, computed, watch, nextTick } from 'vue';
import { ElButton, ElInput } from 'element-plus';
import { Close, Robot } from '@icon-park/vue-next';
import Text from '@/components/Text.vue';
import { useAIStore } from '@/store/aiChatStore';
import { ElMessage } from 'element-plus';

const props = defineProps({
  show: Boolean,
  title: String,
  initialPrompt: String,
  initialContent: String,  // 添加这行
});

const emit = defineEmits(['close', 'insert', 'stop', 'contentUpdate', 'reset']);

const aiStore = useAIStore();

const prompt = ref(props.initialPrompt || '');
const content = ref(props.initialContent || '');  // 修改这行
const contentContainer = ref(null);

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

const handleEnter = (event) => {
  event.preventDefault();
  generateText();
};

const handleShiftEnter = (event) => {
  event.preventDefault();
  const cursorPosition = event.target.selectionStart;
  prompt.value = prompt.value.slice(0, cursorPosition) + '\n' + prompt.value.slice(cursorPosition);
  nextTick(() => {
    event.target.selectionStart = event.target.selectionEnd = cursorPosition + 1;
  });
};

const resetState = () => {
  prompt.value = '';
  content.value = '';
  isGenerating.value = false;
  isInterrupted.value = false;
  isGenerationComplete.value = false;
  emit('reset');
};

const closeAIContentBox = () => {
  resetState();
  emit('close');
};

const handleStopGeneration = () => {
  aiStore.stopGeneration();
  isGenerating.value = false;
  isInterrupted.value = true;
  isGenerationComplete.value = false;
  ElMessage.info('生成已停止');
  emit('stop');
};

const generateText = async () => {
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
  background-color: white;
  padding: 20px;
  border-radius: 8px;
  width: 80%;
  max-width: 600px;
  max-height: 80vh;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
}

.ai-content-box__header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.ai-content-box__header h3 {
  margin: 0;
}

.close-button {
  padding: 6px;
}

.ai-content-box__loading {
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  font-size: 16px;
  color: #409EFF;
}

.robot-icon {
  font-size: 24px;
  margin-right: 10px;
}

.robot-icon.bounce {
  animation: bounce 0.5s infinite alternate;
}

@keyframes bounce {
  from { transform: translateY(0); }
  to { transform: translateY(-5px); }
}

.ai-content-box__content {
  flex-grow: 1;
  overflow-y: auto;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  padding: 12px;
  background-color: #f5f7fa;
  font-size: 14px;
  margin-bottom: 12px;
}

.ai-content-box__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

@media (max-width: 768px) {
  .ai-content-box__inner {
    width: 95%;
    padding: 15px;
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
