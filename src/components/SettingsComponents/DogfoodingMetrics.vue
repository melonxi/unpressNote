<template>
  <div class="metrics-view">
    <div class="header">
      <div>
        <h2>Dogfooding 指标</h2>
        <p>只在本地聚合计数和耗时，不导出正文、标题、query、noteId 或密钥。</p>
      </div>
      <div class="header-actions">
        <el-select v-model="windowDays" style="width: 120px">
          <el-option :value="7" label="近 7 天" />
          <el-option :value="30" label="近 30 天" />
          <el-option :value="90" label="近 90 天" />
        </el-select>
        <el-button @click="copySnapshot">复制匿名 JSON</el-button>
      </div>
    </div>

    <div class="metric-grid">
      <el-card v-for="item in headlineMetrics" :key="item.label" shadow="never">
        <span>{{ item.label }}</span>
        <strong>{{ item.value }}</strong>
      </el-card>
    </div>

    <el-card class="section" shadow="never">
      <template #header>近 {{ windowDays }} 天提案</template>
      <div class="proposal-row">
        <span>总数 {{ windowSummary.n }}</span>
        <span>接受 {{ windowSummary.accepted }}</span>
        <span>拒绝 {{ windowSummary.rejected }}</span>
        <span>待确认 {{ windowSummary.pending }}</span>
      </div>
      <p>{{ acceptanceText }}</p>
      <p>{{ executionText }}</p>
    </el-card>

    <el-card class="section" shadow="never">
      <template #header>全部历史分组</template>
      <el-table :data="groupRows" size="small">
        <el-table-column prop="group" label="分组" />
        <el-table-column prop="n" label="n" width="80" />
        <el-table-column prop="accepted" label="接受" width="80" />
        <el-table-column prop="rejected" label="拒绝" width="80" />
        <el-table-column prop="pending" label="待确认" width="90" />
        <el-table-column prop="rate" label="resolved 接受率" min-width="150" />
      </el-table>
    </el-card>

    <el-alert
      type="info"
      :closable="false"
      show-icon
      title="统计口径"
      description="resolved 接受率 = accepted / (accepted + rejected)；pending 不进分母。执行成功率 = accepted / acceptAttempts。分母少于 20 时只显示原始计数，不显示百分比。没有 proposedAt 的历史提案只进入 all-time。"
    />
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'

import { buildAnonymousDogfoodingSnapshot, type ProposalSummary } from '@/metrics/proposalMetrics'
import { useAgentProposalStore } from '@/store/agentProposalStore'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'

const docChatStore = useDocChatStore()
const proposalStore = useAgentProposalStore()
const noteStore = useNoteStore()
const windowDays = ref(30)

const noteCount = computed(() => Object.values(noteStore.noteTreeMap).filter((note) => !note.is_trash).length)
const snapshot = computed(() => buildAnonymousDogfoodingSnapshot({
  docChats: docChatStore.docChats,
  mcpProposals: proposalStore.proposals,
  noteCount: noteCount.value,
  windowDays: windowDays.value,
}))
const windowSummary = computed(() => snapshot.value.proposals.window.overall)

const rateText = (value: number | null, numerator: number, denominator: number, label: string): string => value == null
  ? `${label}：样本不足（${numerator}/${denominator}）`
  : `${label}：${(value * 100).toFixed(1)}%（${numerator}/${denominator}）`

const acceptanceText = computed(() => rateText(
  windowSummary.value.rates.resolvedAcceptance,
  windowSummary.value.accepted,
  windowSummary.value.resolved,
  'resolved 接受率',
))
const executionText = computed(() => rateText(
  windowSummary.value.rates.executionSuccess,
  windowSummary.value.accepted,
  windowSummary.value.acceptAttempts,
  '执行成功率',
))

const headlineMetrics = computed(() => {
  const activity = snapshot.value.activity
  return [
    { label: '笔记数', value: snapshot.value.inventory.noteCount },
    { label: 'Agent turns', value: activity.agentTurns },
    { label: 'search 调用', value: activity.counts.searchNotes + activity.counts.keywordSearchNotes },
    { label: 'read 调用', value: activity.counts.readNote },
    { label: '检索 p50 / p95', value: `${activity.retrievalLatencyMs.p50 ?? 'n/a'} / ${activity.retrievalLatencyMs.p95 ?? 'n/a'} ms` },
    { label: 'Token', value: activity.usage.totalTokens },
  ]
})

const groupRows = computed(() => {
  const allTime = snapshot.value.proposals.allTime
  const groups: Array<[string, ProposalSummary]> = [
    ...Object.entries<ProposalSummary>(allTime.byAction).map(([group, value]) => [`action:${group}`, value] as [string, ProposalSummary]),
    ...Object.entries<ProposalSummary>(allTime.bySource).map(([group, value]) => [`source:${group}`, value] as [string, ProposalSummary]),
  ]
  return groups.map(([group, value]) => ({
    group,
    n: value.n,
    accepted: value.accepted,
    rejected: value.rejected,
    pending: value.pending,
    rate: value.rates.resolvedAcceptance == null
      ? `样本不足（${value.accepted}/${value.resolved}）`
      : `${(value.rates.resolvedAcceptance * 100).toFixed(1)}%`,
  }))
})

const copySnapshot = async (): Promise<void> => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(snapshot.value, null, 2))
    ElMessage.success('匿名指标 JSON 已复制，请人工审阅后再提交。')
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '复制失败')
  }
}
</script>

<style scoped>
.metrics-view {
  max-width: 960px;
  padding: 8px 4px;
}

.header, .header-actions, .proposal-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

h2 {
  margin: 0 0 6px;
}

.header p, .section p {
  color: var(--foreground-muted);
}

.metric-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
  margin: 18px 0;
}

.metric-grid :deep(.el-card__body) {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.metric-grid span {
  color: var(--foreground-muted);
  font-size: var(--app-text-sm);
}

.metric-grid strong {
  font-size: var(--app-text-lg);
}

.section {
  margin-bottom: 16px;
}

.proposal-row {
  justify-content: flex-start;
  flex-wrap: wrap;
}

@media (max-width: 800px) {
  .metric-grid {
    grid-template-columns: 1fr 1fr;
  }
  .header {
    align-items: flex-start;
    flex-direction: column;
  }
}
</style>
