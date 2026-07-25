<template>
  <section v-if="store.pendingCount > 0" class="proposal-inbox">
    <header class="inbox-header">
      <strong>待确认提案</strong>
      <el-badge :value="store.pendingCount" />
    </header>
    <p class="inbox-hint">外部 Agent 只能提交草稿，确认后才会写入笔记。</p>

    <article v-for="proposal in store.pendingProposals" :key="proposal.proposalId" class="proposal-card">
      <div class="proposal-meta">
        <span>MCP</span>
        <time>{{ formatTime(proposal.proposedAt) }}</time>
      </div>
      <h3>{{ proposal.title }}</h3>
      <p v-if="proposal.reason" class="reason">{{ proposal.reason }}</p>
      <pre>{{ proposal.content }}</pre>
      <div class="proposal-actions">
        <el-button :loading="busyId === proposal.proposalId" @click="reject(proposal.proposalId)">拒绝</el-button>
        <el-button type="primary" :loading="busyId === proposal.proposalId" @click="accept(proposal.proposalId)">
          确认创建
        </el-button>
      </div>
    </article>
  </section>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'

import { useAgentProposalStore } from '@/store/agentProposalStore'

const store = useAgentProposalStore()
const busyId = ref<string | null>(null)

const formatTime = (value: string | null | undefined): string => value ? new Date(value).toLocaleString() : ''

const accept = async (proposalId: string): Promise<void> => {
  busyId.value = proposalId
  try {
    await store.accept(proposalId)
    ElMessage.success('笔记已创建')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '提案执行失败')
  } finally {
    busyId.value = null
  }
}

const reject = async (proposalId: string): Promise<void> => {
  busyId.value = proposalId
  try {
    await store.reject(proposalId)
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '提案拒绝失败')
  } finally {
    busyId.value = null
  }
}
</script>

<style scoped>
/**
 * 内联于上下文栏顶部，不再是右下角 fixed 浮层 —— 那种形态会一直遮挡对话栏底部，
 * 且 z-index 9000 也超出了设计系统的层级标度。
 * 无待确认提案时整块隐藏，不占位。
 */
.proposal-inbox {
  padding: 12px;
  border-bottom: 1px solid var(--border);
  background: var(--foreground-2);
}

.inbox-header {
  display: flex;
  align-items: center;
  gap: 8px;
}

.inbox-hint, .reason {
  margin: 4px 0 0;
  color: var(--foreground-muted);
  font-size: var(--font-size-xxsmall);
}

.proposal-card {
  margin-top: 12px;
  padding: 10px;
  background: var(--background);
  box-shadow: var(--shadow-flat);
}

.proposal-meta, .proposal-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.proposal-meta {
  color: var(--foreground-muted);
  font-size: var(--font-size-xxsmall);
}

.proposal-card h3 {
  margin: 6px 0;
  font-size: var(--font-size-xsmall);
}

.proposal-card pre {
  max-height: 160px;
  overflow: auto;
  padding: 8px;
  background: var(--foreground-3);
  font-size: var(--font-size-xxsmall);
  white-space: pre-wrap;
  word-break: break-word;
}

.proposal-actions {
  margin-top: 10px;
  gap: 8px;
}
</style>
