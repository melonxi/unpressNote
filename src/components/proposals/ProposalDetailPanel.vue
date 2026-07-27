<template>
  <div class="proposal-detail">
    <div v-if="!proposal" class="proposal-detail__empty">
      <span class="proposal-detail__empty-mark" aria-hidden="true"></span>
      <p class="proposal-detail__empty-title">没有需要你处理的提案</p>
      <p class="proposal-detail__empty-hint">
        Agent 只能提交草稿；任何写入都会先在这里等待你的确认。
      </p>
    </div>

    <article v-else class="proposal-detail__card">
      <header class="proposal-detail__meta">
        <span class="proposal-detail__source">MCP</span>
        <time>{{ formatTime(proposal.proposedAt) }}</time>
      </header>

      <h2 class="proposal-detail__title">{{ proposal.title }}</h2>
      <p v-if="proposal.reason" class="proposal-detail__reason">{{ proposal.reason }}</p>

      <pre class="proposal-detail__content">{{ proposal.content }}</pre>

      <footer class="proposal-detail__actions">
        <el-button :loading="busyId === proposal.proposalId" @click="reject(proposal.proposalId)">
          拒绝
        </el-button>
        <el-button
          type="primary"
          :loading="busyId === proposal.proposalId"
          @click="accept(proposal.proposalId)"
        >
          确认创建
        </el-button>
      </footer>
    </article>
  </div>
</template>

<script setup lang="ts">
/**
 * 提案模式的第三栏 —— 选中提案的内容与审阅动作。
 *
 * 与旧的 AgentProposalInbox 的区别：那个组件把「有没有提案」和「提案长什么样」
 * 揉在一个 v-if="pendingCount > 0" 里，没有提案时整块消失，也就没有空态可言；
 * 而它当时挂在受 v-if="currentNote" 约束的上下文栏里，没打开笔记就完全够不到。
 */
import { computed, ref } from 'vue'
import { toast } from '@/services/feedback'
import { useAgentProposalStore } from '@/store/agentProposalStore'

const store = useAgentProposalStore()
const busyId = ref<string | null>(null)

const proposal = computed(() => store.selectedProposal)

const formatTime = (value: string | null | undefined): string =>
  value ? new Date(value).toLocaleString() : ''

const accept = async (proposalId: string): Promise<void> => {
  busyId.value = proposalId
  try {
    await store.accept(proposalId)
    toast.success('已创建笔记')
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '创建失败')
  } finally {
    busyId.value = null
  }
}

const reject = async (proposalId: string): Promise<void> => {
  busyId.value = proposalId
  try {
    await store.reject(proposalId)
    toast.info('已拒绝该提案')
  } catch (error) {
    toast.error(error instanceof Error ? error.message : '操作失败')
  } finally {
    busyId.value = null
  }
}
</script>

<style scoped>
.proposal-detail {
  height: 100%;
  overflow-y: auto;
}

.proposal-detail__empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 100%;
  padding: 24px;
  text-align: center;
}

.proposal-detail__empty-title {
  margin: 0;
  color: var(--foreground);
  font-size: var(--app-text-md);
  font-weight: 650;
}

.proposal-detail__empty-hint {
  margin: 0;
  max-width: 32ch;
  color: var(--foreground-subtle);
  font-size: var(--app-text-sm);
  line-height: 1.6;
}

.proposal-detail__empty-mark {
  position: relative;
  display: block;
  width: 3rem;
  height: 3rem;
  margin-bottom: 0.35rem;
  border-radius: 1rem;
  background: var(--foreground);
  box-shadow: var(--shadow-medium);
}

.proposal-detail__empty-mark::before,
.proposal-detail__empty-mark::after {
  position: absolute;
  background: var(--background);
  content: '';
}

.proposal-detail__empty-mark::before {
  top: 1.45rem;
  left: 0.85rem;
  width: 1.3rem;
  height: 1px;
}

.proposal-detail__empty-mark::after {
  top: 0.85rem;
  left: 1.45rem;
  width: 1px;
  height: 1.3rem;
}

.proposal-detail__card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 18px 20px;
}

.proposal-detail__meta {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
}

.proposal-detail__source {
  padding: 1px 6px;
  border-radius: var(--radius-component-sm);
  background-color: var(--muted);
  color: var(--foreground-muted);
}

.proposal-detail__title {
  margin: 0;
  font-size: var(--app-text-md);
  font-weight: 600;
}

.proposal-detail__reason {
  margin: 0;
  color: var(--foreground-muted);
  font-size: var(--app-text-sm);
  line-height: 1.6;
}

.proposal-detail__content {
  margin: 0;
  padding: 12px 14px;
  border-radius: var(--radius-component);
  background-color: var(--foreground-3);
  color: var(--foreground);
  font-family: var(--font-mono);
  font-size: var(--app-text-xs);
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}

.proposal-detail__actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
