<template>
  <div class="toolbar ai-zone-toolbar">
    <div class="toolbar-content">
      <UiButton
        variant="ghost"
        icon-only
        :aria-label="showList ? '收起会话列表' : '展开会话列表'"
        :title="showList ? '收起会话列表' : '展开会话列表'"
        @click="toggleList"
      >
        <template #icon>
          <PanelLeftClose v-if="showList" />
          <PanelLeftOpen v-else />
        </template>
      </UiButton>

      <!--
        会话切换器。原来是个被剥掉边框和背景的 el-select：看起来就是一行标题，
        而它的箭头被撑到了整条工具栏的中间，和标题之间隔着一大片空白，没人会
        把两者当成同一个控件。这里改成标题即按钮，箭头紧跟文字，宽度随内容。
        会话列表面板收起时，这是唯一的切换入口，所以不能只做成静态标题。
      -->
      <el-dropdown trigger="click" class="session-switcher" @command="handleSelectChat">
        <button class="session-trigger" type="button" :title="currentTitle">
          <span class="session-title">{{ currentTitle }}</span>
          <ChevronDown class="session-chevron" aria-hidden="true" />
        </button>
        <template #dropdown>
          <el-dropdown-menu class="session-menu">
            <el-dropdown-item
              v-for="chat in docChats"
              :key="chat.id"
              :command="chat.id"
              :class="{ 'is-current': chat.id === docChatStore.currentDocChatId }"
            >{{ chat.title }}</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>
  </div>
</template>

<script setup lang="ts">
import { ChevronDown, PanelLeftClose, PanelLeftOpen } from 'lucide-vue-next'
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import UiButton from '@/components/ui/UiButton.vue'
import { useDocChatStore } from '@/store/docChatStore'
import { useLayoutStore } from '@/store'

/*
 * 会话列表就是第二栏，由 showList / toggleList 控制（笔记模式的列表开关也是
 * 同一个）。原来这里接的是 showAiHistory —— 那是旧布局遗留的开关，改名成
 * showList 之后没人再渲染它，按钮点了只会翻转一个没人读的布尔值。
 */
const layoutStore = useLayoutStore()
const { showList } = storeToRefs(layoutStore)
const toggleList = layoutStore.toggleList

const docChatStore = useDocChatStore()
const { docChats, currentDocChat } = storeToRefs(docChatStore)

const currentTitle = computed(() => currentDocChat.value?.title || '新会话')

const handleSelectChat = (chatId: string): void => {
  docChatStore.setCurrentDocChat(chatId)
}
</script>

<style scoped>
.ai-zone-toolbar {
  display: flex;
  width: 100%;
  height: 100%;
  align-items: center;
  padding: 0 0.75rem;
}

.toolbar-content {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: center;
  gap: 0.25rem;
}

.session-switcher {
  min-width: 0;
}

.session-trigger {
  display: flex;
  max-width: 30rem;
  min-width: 0;
  height: var(--component-height-sm);
  align-items: center;
  padding: 0 0.4rem;
  border: 0;
  border-radius: var(--radius-component);
  background: transparent;
  color: var(--foreground);
  cursor: pointer;
  font: inherit;
  font-size: var(--app-text-sm);
  font-weight: 650;
  gap: 0.3rem;
  transition: background-color var(--duration-fast) var(--ease-standard);
}

.session-trigger:hover {
  background: var(--foreground-5);
}

.session-trigger:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}

.session-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-chevron {
  width: var(--app-text-xs);
  height: var(--app-text-xs);
  flex-shrink: 0;
  color: var(--foreground-subtle);
}

.session-menu {
  max-height: 60vh;
  overflow-y: auto;
}

.session-menu :deep(.is-current) {
  color: var(--accent);
  font-weight: 600;
}

@media (prefers-reduced-motion: reduce) {
  .session-trigger {
    transition: none;
  }
}
</style>
