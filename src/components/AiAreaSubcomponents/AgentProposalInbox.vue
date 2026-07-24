<template>
  <div class="proposal-inbox">
    <el-badge :value="store.pendingCount" :hidden="store.pendingCount === 0">
      <el-button class="inbox-trigger" type="primary" @click="open = !open">
        Agent 提案
      </el-button>
    </el-badge>

    <section v-if="open" class="inbox-panel">
      <header>
        <div>
          <strong>待确认提案</strong>
          <p>外部 Agent 只能提交草稿，确认后才会写入笔记。</p>
        </div>
        <el-button text @click="open = false">关闭</el-button>
      </header>

      <el-empty v-if="store.pendingCount === 0" description="暂无待确认提案" />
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
  </div>
</template>

<script setup lang="ts">
import { ref } from 'vue'
import { ElMessage } from 'element-plus'

import { useAgentProposalStore } from '@/store/agentProposalStore'

const store = useAgentProposalStore()
const open = ref(false)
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
.proposal-inbox {
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 9000;
}

.inbox-trigger {
  box-shadow: 0 8px 24px rgba(64, 158, 255, 0.28);
}

.inbox-panel {
  position: absolute;
  right: 0;
  bottom: 48px;
  width: min(440px, calc(100vw - 32px));
  max-height: min(640px, calc(100vh - 100px));
  overflow: auto;
  padding: 16px;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  background: #fff;
  box-shadow: 0 18px 50px rgba(15, 23, 42, 0.2);
}

header, .proposal-meta, .proposal-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

header p, .reason {
  margin: 4px 0 0;
  color: #6b7280;
  font-size: 13px;
}

.proposal-card {
  margin-top: 14px;
  padding: 14px;
  border: 1px solid #e5e7eb;
  border-radius: 10px;
}

.proposal-card h3 {
  margin: 10px 0 6px;
}

.proposal-meta {
  color: #6b7280;
  font-size: 12px;
}

pre {
  max-height: 240px;
  overflow: auto;
  padding: 10px;
  border-radius: 8px;
  background: #f8fafc;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-family: inherit;
  font-size: 13px;
}

.proposal-actions {
  justify-content: flex-end;
  gap: 8px;
}
</style>
