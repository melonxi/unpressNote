<template>
  <div v-if="banner.visible" class="inference-banner" :class="`type-${banner.type}`">
    <span class="banner-icon">{{ banner.icon }}</span>
    <div class="banner-body">
      <div class="banner-title">{{ banner.title }}</div>
      <div class="banner-desc">{{ banner.description }}</div>
      <div v-if="downloadPercent !== null" class="banner-progress">
        <div class="bar"><div class="fill" :style="{ width: downloadPercent + '%' }"></div></div>
        <span class="pct">{{ downloadPercent }}%</span>
      </div>
    </div>
    <el-button
      v-if="banner.action"
      size="small"
      type="primary"
      :loading="busy"
      @click="banner.action.fn"
    >{{ banner.action.label }}</el-button>
    <el-button
      size="small"
      text
      @click="refresh"
    >刷新状态</el-button>
  </div>
</template>

<script setup lang="ts">
import { ref, onMounted, onBeforeUnmount, computed, provide } from 'vue'
import type { InferenceStatus, Unsubscribe } from '@/types/ipc'

interface InferenceBanner {
  visible: boolean
  type?: 'warning'
  icon?: string
  title?: string
  description?: string
  action?: { label: string; fn: () => Promise<void> }
}

const status = ref<InferenceStatus>({ embed: 'missing', rerank: 'missing' })
const needsRebuild = ref(false)
const busy = ref(false)
const downloadPercent = ref<number | null>(null)

let unsubscribeProgress: Unsubscribe | null = null
let unsubscribeRebuildProgress: Unsubscribe | null = null

async function refresh(): Promise<void> {
  try {
    status.value = await window.electronAPI.inference.status()
    needsRebuild.value = await window.electronAPI.rag.needsRebuild()
  } catch (error) {
    console.warn('inference status refresh failed:', error instanceof Error ? error.message : error)
  }
}

const ragReady = computed(() =>
  status.value.embed === 'ready'
  && status.value.rerank === 'ready'
  && !needsRebuild.value,
)
provide('ragReady', ragReady)

const banner = computed<InferenceBanner>(() => {
  if (status.value.embed !== 'ready' || status.value.rerank !== 'ready') {
    return {
      visible: true,
      type: 'warning',
      icon: '⚠️',
      title: '本地推理模型未就绪',
      description: '首次启用本地向量需要下载模型（约 880MB）。',
      action: { label: '开始下载', fn: onDownload },
    }
  }
  if (needsRebuild.value) {
    return {
      visible: true,
      type: 'warning',
      icon: '🔄',
      title: '索引需要重建',
      description: '已升级到内置向量引擎。重建期间 RAG 检索不可用。',
      action: { label: '立即重建', fn: onRebuild },
    }
  }
  return { visible: false }
})

async function onDownload(): Promise<void> {
  busy.value = true
  downloadPercent.value = 0
  try {
    await window.electronAPI.inference.ensureReady()
  } finally {
    busy.value = false
    downloadPercent.value = null
    await refresh()
  }
}

async function onRebuild(): Promise<void> {
  busy.value = true
  try {
    await window.electronAPI.rag.rebuild()
  } finally {
    busy.value = false
    await refresh()
  }
}

onMounted(() => {
  refresh()
  unsubscribeProgress = window.electronAPI.inference.onProgress((e) => {
    if (e.totalBytes) {
      downloadPercent.value = Math.min(100, Math.floor((e.downloadedBytes / e.totalBytes) * 100))
    }
  })
  unsubscribeRebuildProgress = window.electronAPI.rag.onRebuildProgress((e) => {
    if (e.total) {
      downloadPercent.value = Math.min(100, Math.floor((e.processed / e.total) * 100))
    }
  })
})

onBeforeUnmount(() => {
  if (typeof unsubscribeProgress === 'function') unsubscribeProgress()
  if (typeof unsubscribeRebuildProgress === 'function') unsubscribeRebuildProgress()
})

defineExpose({ refresh, status, needsRebuild, ragReady })
</script>

<style scoped>
/**
 * 语义色一律走 token：info（琥珀）承担提示/警告，destructive 承担错误。
 * 底色用 color-mix 向 background 混合而非写死浅黄，这样暗色下会自动变成深琥珀，
 * 而不是在深色界面上留一块刺眼的浅色横幅。
 */
.inference-banner {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 12px;
  padding: 10px 16px;
  background: color-mix(in oklab, var(--info) 14%, var(--background));
  border-bottom: 1px solid color-mix(in oklab, var(--info) 40%, var(--background));
  color: var(--info-text);
  font-size: var(--font-size-xxsmall);
}

.inference-banner.type-error {
  background: color-mix(in oklab, var(--destructive) 12%, var(--background));
  border-bottom-color: color-mix(in oklab, var(--destructive) 35%, var(--background));
  color: var(--destructive-text);
}

.banner-icon { font-size: var(--app-text-base); }
.banner-body { flex: 1; }
.banner-title { font-weight: 600; }
.banner-desc { opacity: 0.85; margin-top: 2px; }
.banner-progress { display: flex; align-items: center; gap: 8px; margin-top: 6px; }

.banner-progress .bar {
  flex: 1;
  height: 6px;
  background: color-mix(in oklch, var(--foreground) 12%, transparent);
  border-radius: 3px;
  overflow: hidden;
}

.banner-progress .fill {
  height: 100%;
  background: var(--info);
  transition: width var(--duration-base) var(--ease-standard);
}

.banner-progress .pct { font-variant-numeric: tabular-nums; min-width: 36px; text-align: right; }
</style>
