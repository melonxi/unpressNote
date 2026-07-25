<template>
  <teleport to="body">
    <transition name="fade">
      <div v-if="show" class="custom-prompt-overlay">
        <transition name="slide-fade">
          <div class="custom-prompt-modal">
            <div class="custom-prompt-modal__header">
              <h3>{{ isNewCommand ? '添加新AI指令' : '编辑AI指令' }}</h3>
              <el-button class="close-button" text @click="handleClose">
                <close theme="outline" size="18" />
              </el-button>
            </div>
            <el-form :model="form" label-position="top" class="notion-form">
              <el-form-item label="标签">
                <el-input 
                  v-model="form.label" 
                  placeholder="输入标签名称"
                  @keydown.enter.prevent
                ></el-input>
              </el-form-item>
              <el-form-item label="提示词">
                <el-input 
                  type="textarea" 
                  v-model="form.prompt" 
                  :rows="3"
                  placeholder="输入提示词内容"
                  resize="none"
                  @keydown.enter="(e: KeyboardEvent) => {
                    if (!e.shiftKey) {
                      e.preventDefault()
                    }
                  }"
                ></el-input>
              </el-form-item>
            </el-form>
            <div class="button-group">
              <el-button @click="handleClose">取消</el-button>
              <el-button @click="handleConfirm">确认</el-button>
            </div>
          </div>
        </transition>
      </div>
    </transition>
  </teleport>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { Close } from '@icon-park/vue-next'

interface PromptCommand {
  label?: string
  prompt?: string
}

const props = withDefaults(defineProps<{
  command?: PromptCommand
  show?: boolean
}>(), {
  command: () => ({}),
  show: false,
})

const emit = defineEmits<{
  close: []
  update: [command: PromptCommand]
}>()

const form = ref({ ...props.command })
const isNewCommand = computed(() => Object.keys(props.command).length === 0)

watch(() => props.command, (newCommand) => {
  form.value = { ...newCommand }
})

const handleClose = (): void => {
  emit('close')
}

const handleConfirm = (): void => {
  if (form.value.label && form.value.prompt) {
    emit('update', form.value)
  } else {
    // 可以添加一些错误提示
    alert('请填写所有字段')
  }
}
</script>

<style scoped>
.custom-prompt-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: var(--overlay);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 3000;
}

.custom-prompt-modal {
  background-color: var(--background);
  border-radius: 12px;
  box-shadow: 0 4px 12px color-mix(in oklch, var(--foreground) 8%, transparent);
  padding: 20px;
  width: 460px;
  max-width: 90vw;
}

.custom-prompt-modal__header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 16px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--foreground-5);
}

.custom-prompt-modal__header h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 500;
  color: var(--foreground);
}

.close-button {
  height: 28px;
  width: 28px;
  padding: 0;
  border: none;
}

:deep(.notion-form) {
  .el-form-item {
    margin-bottom: 16px;
  }
  
  .el-form-item__label {
    padding: 0;
    line-height: 1.5;
    font-size: 14px;
    color: var(--foreground-60);
    margin-bottom: 4px;
  }

  .el-input__wrapper,
  .el-textarea__wrapper {
    box-shadow: none !important;
    border: 1px solid var(--foreground-10);
    border-radius: 4px;
    
    &:hover, &:focus {
      border-color: var(--foreground-30);
    }
  }

  .el-input__inner,
  .el-textarea__inner {
    font-size: 14px;
    
    &::placeholder {
      color: var(--foreground-40);
    }
  }
}

.button-group {
  display: flex;
  justify-content: flex-end;
  margin-top: 24px;
  gap: 8px;
}

/* 优化按钮样式 */
:deep(.el-button) {
  font-size: 14px;
  height: 32px;
  padding: 0 16px;
}

/* 添加与 AIContentBox 相同的过渡效果 */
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
