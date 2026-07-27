<template>
  <div class="proposal-list">
    <header class="proposal-list__header">
      <div class="proposal-list__heading">
        <span>AGENT INBOX</span>
        <strong>待审提案</strong>
      </div>
      <el-badge v-if="pendingCount > 0" :value="pendingCount" />
    </header>

    <div v-if="pendingCount === 0" class="proposal-list__empty">
      <span class="proposal-list__empty-mark" aria-hidden="true"></span>
      <strong>收件箱已清空</strong>
      <span>Agent 提交的笔记草稿和修改建议会出现在这里。</span>
    </div>

    <ul v-else class="proposal-list__items">
      <li v-for="proposal in pendingProposals" :key="proposal.proposalId">
        <button
          type="button"
          class="proposal-list__item"
          :class="{ 'is-active': selectedProposal?.proposalId === proposal.proposalId }"
          @click="store.select(proposal.proposalId)"
        >
          <span class="proposal-list__title">{{ proposal.title }}</span>
          <time class="proposal-list__time">{{ formatTime(proposal.proposedAt) }}</time>
        </button>
      </li>
    </ul>
  </div>
</template>

<script setup lang="ts">
/**
 * 提案模式的第二栏。
 *
 * 提案在 v0.1 里挂在上下文栏顶部，但 NoteInfArea 受 v-if="currentNote" 约束，
 * 而提案并不依附任何一篇笔记 —— 尤其 MCP 外部 Agent 投递的草稿。提升为独立
 * 模式后才有稳定的审阅入口（docs/next/frontend-layout-redesign.md §1.4-2）。
 */
import { storeToRefs } from 'pinia'
import { useAgentProposalStore } from '@/store/agentProposalStore'

const store = useAgentProposalStore()
// 用 selectedProposal 而非 selectedProposalId 判断激活态：前者在选中项被接受或
// 拒绝后会自动落到第一条，后者此时还指向一个已不在列表里的 id。
const { pendingProposals, pendingCount, selectedProposal } = storeToRefs(store)

const formatTime = (value: string | null | undefined): string =>
  value ? new Date(value).toLocaleString() : ''
</script>

<style scoped>
.proposal-list {
  display: flex;
  flex-direction: column;
  height: 100%;
  overflow: hidden;
}

.proposal-list__header {
  display: flex;
  align-items: center;
  gap: var(--panel-gap);
  justify-content: space-between;
  padding: 0 0.8rem;
  min-height: 3.35rem;
  border-bottom: 1px solid var(--foreground-5);
  flex-shrink: 0;
}

.proposal-list__heading {
  display: flex;
  flex-direction: column;
  line-height: 1.05;
}

.proposal-list__heading span {
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-weight: 700;
  letter-spacing: 0.1em;
}

.proposal-list__heading strong {
  color: var(--foreground);
  font-size: var(--app-text-sm);
  font-weight: 680;
}

.proposal-list__empty {
  display: flex;
  height: 100%;
  padding: 1.5rem;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
  line-height: 1.55;
  text-align: center;
}

.proposal-list__empty strong {
  margin: 0.75rem 0 0.25rem;
  color: var(--foreground);
  font-size: var(--app-text-sm);
}

.proposal-list__empty-mark {
  position: relative;
  display: block;
  width: 2.5rem;
  height: 2.5rem;
  border-radius: 0.8rem;
  background: var(--foreground-5);
}

.proposal-list__empty-mark::before {
  position: absolute;
  top: 0.75rem;
  left: 0.7rem;
  width: 1rem;
  height: 0.7rem;
  border-right: 1px solid var(--foreground);
  border-bottom: 1px solid var(--foreground);
  border-left: 1px solid var(--foreground);
  border-radius: 0 0 var(--radius-component-sm) var(--radius-component-sm);
  content: '';
}

.proposal-list__items {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  margin: 0;
  padding: 0 8px 8px;
  list-style: none;
}

.proposal-list__item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 8px 10px;
  border: none;
  border-radius: var(--radius-component);
  background-color: transparent;
  color: var(--foreground);
  text-align: left;
  cursor: pointer;
  transition: background-color var(--duration-fast) var(--ease-standard);
}

.proposal-list__item:hover {
  background-color: oklch(from var(--foreground) l c h / 0.03);
}

.proposal-list__item.is-active {
  background-color: var(--muted);
}

.proposal-list__item:focus-visible {
  outline: none;
  box-shadow: 0 0 0 1px var(--ring);
}

.proposal-list__title {
  font-size: var(--app-text-sm);
  font-weight: 500;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.proposal-list__time {
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
}
</style>
