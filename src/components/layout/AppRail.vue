<template>
  <nav class="app-rail" aria-label="主导航">
    <ul class="app-rail__group">
      <li v-for="item in modeItems" :key="item.mode">
        <el-tooltip :content="item.label" placement="right" :show-after="300">
          <button
            type="button"
            class="app-rail__button"
            :class="{ 'is-active': activeMode === item.mode }"
            :aria-label="item.label"
            :aria-current="activeMode === item.mode ? 'page' : undefined"
            @click="layoutStore.setMode(item.mode)"
          >
            <component :is="item.icon" class="icon-lg" />
            <!-- 徽标只在有待办时出现；aria-label 已含数量，故对读屏隐藏 -->
            <span v-if="item.badge" class="app-rail__badge" aria-hidden="true">
              {{ item.badge > 99 ? '99+' : item.badge }}
            </span>
          </button>
        </el-tooltip>
      </li>
    </ul>

    <div class="app-rail__spacer" />

    <el-tooltip content="设置" placement="right" :show-after="300">
      <button
        type="button"
        class="app-rail__button"
        aria-label="设置"
        @click="openSettings?.()"
      >
        <Settings class="icon-lg" />
      </button>
    </el-tooltip>
  </nav>
</template>

<script setup lang="ts">
import { Inbox, MessageCircle, Notebook, Settings } from 'lucide-vue-next'
/**
 * 窄导航条（rail）—— v0.2 布局的模式切换入口。
 *
 * 设计见 docs/next/frontend-layout-redesign.md §1.1/§1.2：
 * 只有图标 + tooltip，不显示文字标签。这一点有意偏离 craft 的 220px 带文字
 * 导航栏，因为本项目只有 3 个顶级项（craft 有 9 个），图标足以区分；且 48px
 * 方案的三栏下界 772px 落在主进程 minWidth: 780 之内，不需要 ⌘B 折叠机制。
 *
 * 设置不是模式：它是临时任务，占据主区会丢失当前工作上下文（正在写的笔记、
 * 正在进行的对话），因此仍由覆盖层承载，见 §1.5。
 */
import { computed, inject, type Component } from 'vue'
import { storeToRefs } from 'pinia'
import { useLayoutStore, type LayoutMode } from '@/store/layoutStore'
import { useAgentProposalStore } from '@/store'

// 图标尺寸走 class="icon-lg"（20px，见 tokens.css 的 --icon-lg），
// 与 --rail-width 的推导一致：36px 按钮内放 20px 图标。

interface ModeItem {
  mode: LayoutMode
  label: string
  icon: Component
  badge?: number
}

const layoutStore = useLayoutStore()
const { activeMode } = storeToRefs(layoutStore)

const agentProposalStore = useAgentProposalStore()
const { pendingCount } = storeToRefs(agentProposalStore)

// App.vue 提供的全局设置入口。用 inject 而非直接持有 dialog 实例，
// 是因为 SettingsDialog 挂在 App 顶层而非布局内部。
const openSettings = inject<(() => void) | undefined>('openGlobalSettings', undefined)

const modeItems = computed<ModeItem[]>(() => [
  { mode: 'chat', label: '会话', icon: MessageCircle },
  { mode: 'notes', label: '笔记', icon: Notebook },
  { mode: 'proposals', label: '提案', icon: Inbox, badge: pendingCount.value },
])
</script>

<style scoped>
.app-rail {
  display: flex;
  flex-direction: column;
  align-items: center;
  width: var(--rail-width);
  height: 100%;
  padding: var(--panel-gap) 0;
  gap: var(--panel-gap);
}

.app-rail__group {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  margin: 0;
  padding: 0;
  list-style: none;
}

/* 显式清零 li 的 margin。
   EditorCore.vue 的 style 块没有 scoped（TipTap 动态节点拿不到 data-v 属性），
   它的 `ul li { margin: .5em 0 }` 曾泄漏成全局规则，把本应 2px 的 gap 撑成 17px
   （实测中心间距 53px 而非 38px）。根因已在那边加 .editor-core-content 作用域修掉，
   这里保留清零作为防线：rail 是 UI 列表，不该继承任何文档流的列表间距。
   display: flex 则是让 li 的高度只由按钮决定。 */
.app-rail__group li {
  display: flex;
  margin: 0;
}

.app-rail__spacer {
  flex: 1;
  min-height: 0;
}

.app-rail__button {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  width: var(--rail-button-size);
  height: var(--rail-button-size);
  padding: 0;
  border: none;
  border-radius: var(--radius-component);
  background-color: transparent;
  color: var(--foreground-70);
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-standard),
              color var(--duration-fast) var(--ease-standard);
}

/* craft 的状态台阶：hover /3、激活 /5（设计系统 §7）。 */
.app-rail__button:hover {
  background-color: oklch(from var(--foreground) l c h / 0.03);
  color: var(--foreground);
}

.app-rail__button.is-active {
  background-color: var(--muted);
  color: var(--foreground);
}

/* 焦点环统一 1px，与设计系统 §7.1 一致。 */
.app-rail__button:focus-visible {
  outline: none;
  box-shadow: 0 0 0 1px var(--ring);
}

.app-rail__badge {
  position: absolute;
  top: 0;
  right: 0;
  min-width: 14px;
  height: 14px;
  padding: 0 3px;
  border-radius: 999px;
  background-color: var(--destructive);
  color: var(--background);
  font-size: var(--app-text-2xs);
  line-height: 14px;
  text-align: center;
  /* 徽标压在图标角上，需要脱离父级的 color 继承 */
  font-variant-numeric: tabular-nums;
}
</style>
