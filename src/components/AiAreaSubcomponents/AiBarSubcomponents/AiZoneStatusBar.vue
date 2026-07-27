<template>
  <div class="status-bar ai-zone-status-bar">
    <span class="status-item run-state">
      <span
        class="status-dot"
        :class="{ 'is-running': docChatStore.isGenerating, 'is-ready': hasChatProfiles }"
        aria-hidden="true"
      ></span>
      {{ docChatStore.isGenerating ? 'Agent 执行中' : hasChatProfiles ? 'Agent 已就绪' : '需要配置模型' }}
    </span>
    <span class="status-spacer"></span>
    <span v-if="currentDocChat" class="status-item updated-time">
      <Save />
      {{ lastUpdatedTime }}
    </span>
  </div>
</template>

<script setup lang="ts">
import { Save } from 'lucide-vue-next'
import { computed } from 'vue'
import { useDocChatStore } from '@/store/docChatStore'
import { useSettingsStore } from '@/store/settingsStore'
import { storeToRefs } from 'pinia'
const docChatStore = useDocChatStore()
const { currentDocChat } = storeToRefs(docChatStore)

const settingsStore = useSettingsStore()
const { aiProfiles } = storeToRefs(settingsStore)

const lastUpdatedTime = computed(() => {
  if (!currentDocChat.value || !currentDocChat.value.updated_at) return 'N/A'
  const date = new Date(currentDocChat.value.updated_at)
  return date.toLocaleString('default', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  }).replace(/\//g, '.')
})

// 模型选择已搬进输入框（DocChatContent 的 .model-select）：换模型是发消息前的
// 决定，该和输入框在一起。这里只留「有没有可用模型」这个运行状态。
const hasChatProfiles = computed(() =>
  aiProfiles.value.some(profile => profile.status === 'enabled' && profile.type === 'chat'),
)
</script>

<style scoped>
.status-bar {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 0.65rem;
}

.status-item {
  display: inline-flex;
  align-items: center;
  gap: 0.35rem;
  color: var(--foreground-muted);
  font-size: var(--app-text-2xs);
}

.run-state {
  color: var(--foreground);
  font-weight: 600;
}

.status-dot {
  width: 0.45rem;
  height: 0.45rem;
  border-radius: 999px;
  background: var(--foreground-30);
}

.status-dot.is-ready {
  background: var(--success);
}

.status-dot.is-running {
  background: var(--accent);
  animation: status-pulse 1.6s ease-in-out infinite;
}

.status-spacer {
  flex: 1;
}

.updated-time {
  color: var(--foreground-subtle);
}

@keyframes status-pulse {
  50% {
    opacity: 0.35;
  }
}

@media (prefers-reduced-motion: reduce) {
  .status-dot.is-running {
    animation: none;
  }
}
</style>
