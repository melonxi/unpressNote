<template>
  <header class="app-titlebar">
    <!-- 左列是空的：它的宽度全部来自 --titlebar-mac-inset 的让位，
         内容留白本身就是交通灯的位置。 -->
    <div class="app-titlebar__lead" />

    <button
      type="button"
      class="app-titlebar__search"
      @click="openSearch"
    >
      <Search />
      <span class="app-titlebar__search-label">搜索笔记与会话</span>
      <kbd class="app-titlebar__kbd">{{ searchShortcut }}</kbd>
    </button>

    <div class="app-titlebar__trail">
      <!-- 两个开关都只作用于笔记模式的第三栏，别的模式下没有对应面板。 -->
      <template v-if="activeMode === 'notes'">
        <el-tooltip content="网页剪藏" placement="bottom" :show-after="300">
          <button
            type="button"
            class="app-titlebar__button"
            :class="{ 'is-active': showBrowser }"
            :aria-pressed="showBrowser"
            aria-label="网页剪藏"
            @click="globalStore.toggleBrowser"
          >
            <Globe />
          </button>
        </el-tooltip>

        <el-tooltip :content="contextLabel" placement="bottom" :show-after="300">
          <button
            type="button"
            class="app-titlebar__button"
            :class="{ 'is-active': showContext }"
            :aria-pressed="showContext"
            :aria-label="contextLabel"
            @click="layoutStore.toggleContext"
          >
            <PanelRight />
            <!-- 提案徽标随入口一起从 MainAreaTabBar 迁来：抽屉收起时，
                 外部 Agent 提交的待确认提案否则无从发现。
                 数量已写进 aria-label，故对读屏隐藏。 -->
            <span v-if="pendingCount" class="app-titlebar__badge" aria-hidden="true">
              {{ pendingCount > 99 ? '99+' : pendingCount }}
            </span>
          </button>
        </el-tooltip>
      </template>
    </div>
  </header>
</template>

<script setup lang="ts">
import { Globe, PanelRight, Search } from 'lucide-vue-next'
/**
 * 窗口头 —— 系统标题栏去掉之后，由渲染层接管的那 44px。
 *
 * 刻意不做成一条有边框的 chrome：底色取画布色 --foreground-3，无描边无阴影，
 * 视觉上是画布的上留白而非独立构件（设计取向见 docs/next/frontend-layout-redesign.md）。
 * 也刻意不显示窗口标题 —— 当前笔记名已经在 MainAreaTabBar 的标签里，
 * 再写一遍是 v0.1 式的信息冗余。
 *
 * 它承担三件事：
 * 1. 给系统控件让位（macOS 左侧交通灯 / Windows 右侧 overlay，两侧 inset 由
 *    tokens.css 按 data-platform 给出，全屏时归零）；
 * 2. 提供窗口拖拽区 —— 整条 drag，内部每个可点元素必须显式 no-drag；
 * 3. 承载不属于任何面板的全局操作。
 */
import { computed } from 'vue'
import { storeToRefs } from 'pinia'
import { useAgentProposalStore, useGlobalStore, useLayoutStore } from '@/store'

const layoutStore = useLayoutStore()
const { activeMode, showContext } = storeToRefs(layoutStore)

const globalStore = useGlobalStore()
const { showBrowser } = storeToRefs(globalStore)

const agentProposalStore = useAgentProposalStore()
const { pendingCount } = storeToRefs(agentProposalStore)

/** 待确认提案数进标签，让读屏用户不依赖徽标也能听到。 */
const contextLabel = computed(() => (
  pendingCount.value > 0 ? `上下文抽屉（${pendingCount.value} 条待确认提案）` : '上下文抽屉'
))

/** 与 NoteView 的全局快捷键保持一致。 */
const searchShortcut = computed(() => (
  window.electronAPI?.platform === 'darwin' ? '⌘⇧F' : 'Ctrl+Shift+F'
))

// 用赋值而非 toggleSearch()：这是「打开搜索」的入口，
// 对话框已开时再点一次不该把它关掉。
function openSearch(): void {
  layoutStore.showSearchDialog = true
}
</script>

<style scoped>
/**
 * 三列 grid 而非 flex + margin:auto —— 胶囊要相对**窗口**居中，
 * 而不是相对「让位之后的剩余空间」居中，否则 macOS 上会被交通灯推右 39px。
 * 两侧 1fr 等分，胶囊自然落在窗口中轴上。
 */
.app-titlebar {
  display: grid;
  grid-template-columns: 1fr minmax(0, 420px) 1fr;
  align-items: center;
  gap: var(--panel-gap);
  height: var(--titlebar-height);
  /* 高度固定：flex 父容器里不参与压缩，否则窗口变矮时交通灯会错位。 */
  flex-shrink: 0;
  /* 无系统控件让位时的兜底边距取 12px（= edge-inset + rail 按钮的居中留白），
     好让右侧按钮与 rail 按钮到各自窗口边的距离一致 —— 直接用 6px 的
     edge-inset 会让右侧比左侧紧 6px，两组同规格按钮并列时看得出来。 */
  padding-left: max(var(--titlebar-mac-inset), calc(var(--panel-edge-inset) * 2));
  padding-right: max(var(--titlebar-overlay-inset), calc(var(--panel-edge-inset) * 2));
  background-color: var(--foreground-3);
  -webkit-app-region: drag;
}

.app-titlebar__trail {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
}

/* ===== 搜索胶囊 ===== */
.app-titlebar__search {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  width: 100%;
  height: 28px;
  padding: 0 10px;
  border: none;
  border-radius: var(--radius-component);
  background-color: transparent;
  color: var(--foreground-60);
  font-size: var(--app-text-xs);
  cursor: pointer;
  -webkit-app-region: no-drag;
  transition: background-color var(--duration-fast) var(--ease-standard),
              color var(--duration-fast) var(--ease-standard);
}

/* 状态台阶沿用 rail：hover /3、激活 /5（设计系统 §7）。
   此处底色已是 --foreground-3，故再叠一层 3% 才能看出层级。 */
.app-titlebar__search:hover {
  background-color: oklch(from var(--foreground) l c h / 0.03);
  color: var(--foreground);
}

.app-titlebar__search:focus-visible {
  outline: none;
  box-shadow: 0 0 0 1px var(--ring);
}

.app-titlebar__search-label {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.app-titlebar__kbd {
  padding: 1px 5px;
  border-radius: var(--radius-component-sm);
  background-color: var(--foreground-5);
  color: var(--foreground-60);
  font-family: inherit;
  font-size: var(--app-text-2xs);
  line-height: 1.5;
  /* 快捷键是提示而非可读内容，窄窗口下先于标签让位 */
  flex-shrink: 0;
}

/* ===== 右侧开关 =====
   与 AppRail 的按钮同规格（36px / 同状态台阶），
   让窗口头和导航条读起来是同一套控件。 */
.app-titlebar__button {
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
  -webkit-app-region: no-drag;
  transition: background-color var(--duration-fast) var(--ease-standard),
              color var(--duration-fast) var(--ease-standard);
}

.app-titlebar__button:hover {
  background-color: oklch(from var(--foreground) l c h / 0.03);
  color: var(--foreground);
}

.app-titlebar__button.is-active {
  background-color: var(--muted);
  color: var(--foreground);
}

.app-titlebar__button:focus-visible {
  outline: none;
  box-shadow: 0 0 0 1px var(--ring);
}

/* 与 AppRail 的徽标同规格：两处都是「图标角上的待办计数」，
   不该因为落在不同容器里就长得不一样。 */
.app-titlebar__badge {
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
  font-variant-numeric: tabular-nums;
}
</style>
