<template>
  <div class="mcp-settings">
    <h2>本地 MCP</h2>
    <p class="subtitle">把本地笔记检索和提案能力提供给 Claude Code 等 MCP 客户端。</p>

    <el-card shadow="never">
      <div class="setting-row">
        <div>
          <strong>启用 MCP Server</strong>
          <p>默认关闭，只监听 127.0.0.1。</p>
        </div>
        <el-switch v-model="enabled" :loading="busy" @change="toggleServer" />
      </div>

      <div class="setting-row">
        <div>
          <strong>端口</strong>
          <p>端口冲突会明确报错，不会静默切换。</p>
        </div>
        <el-input-number v-model="port" :min="1024" :max="65535" :disabled="status.running || busy" />
      </div>

      <div class="status-line">
        <el-tag :type="status.running ? 'success' : 'info'">
          {{ status.running ? '运行中' : '已停止' }}
        </el-tag>
        <code v-if="status.endpoint">{{ status.endpoint }}</code>
      </div>
      <el-alert v-if="status.lastError" :title="status.lastError" type="error" :closable="false" show-icon />

      <div class="actions">
        <el-button :disabled="!status.running" @click="copyClaudeConfig">复制 Claude Code 配置</el-button>
        <el-button :disabled="!status.hasToken || busy" @click="rotateToken">吊销并重发 Token</el-button>
      </div>
    </el-card>

    <el-alert
      class="boundary"
      title="能力边界"
      type="warning"
      :closable="false"
      description="search_notes 和 read_note 只读本地索引；propose_create_note 只投递待确认草稿。MCP 不能读取模型 API Key，也不能绕过界面直接写入 NotesDB。"
      show-icon
    />
  </div>
</template>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { McpStatus, Unsubscribe } from '@/types/ipc'

function getErrorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback
}

const status = ref<McpStatus>({ enabled: false, running: false, hasToken: false, port: 19421, endpoint: null, lastError: null })
const enabled = ref(false)
const port = ref(19421)
const busy = ref(false)
let unsubscribe: Unsubscribe | null = null

const applyStatus = (next: McpStatus): void => {
  status.value = next
  enabled.value = status.value.enabled
  port.value = status.value.port || port.value
}

const refresh = async (): Promise<void> => applyStatus(await window.electronAPI.mcp.getStatus())

const toggleServer = async (value: boolean): Promise<void> => {
  busy.value = true
  try {
    applyStatus(value
      ? await window.electronAPI.mcp.enable({ port: port.value })
      : await window.electronAPI.mcp.disable())
  } catch (error) {
    await refresh()
    ElMessage.error(getErrorMessage(error, 'MCP 状态更新失败'))
  } finally {
    busy.value = false
  }
}

const copyClaudeConfig = async (): Promise<void> => {
  try {
    const config = await window.electronAPI.mcp.getClaudeCodeConfig()
    await navigator.clipboard.writeText(JSON.stringify(config, null, 2))
    ElMessage.success('Claude Code MCP 配置已复制；其中包含本机访问 Token，请勿分享。')
  } catch (error) {
    ElMessage.error(getErrorMessage(error, '复制配置失败'))
  }
}

const rotateToken = async (): Promise<void> => {
  try {
    await ElMessageBox.confirm('旧 Token 和现有连接会立即失效，是否继续？', '吊销 MCP Token', {
      confirmButtonText: '继续',
      cancelButtonText: '取消',
      type: 'warning',
    })
    busy.value = true
    applyStatus(await window.electronAPI.mcp.rotateToken())
    ElMessage.success('Token 已重发，请重新复制客户端配置。')
  } catch (error) {
    if (error !== 'cancel' && error !== 'close') ElMessage.error(getErrorMessage(error, 'Token 重发失败'))
  } finally {
    busy.value = false
  }
}

onMounted(async () => {
  unsubscribe = window.electronAPI.mcp.onStatus(applyStatus)
  try { await refresh() } catch (error) { ElMessage.error(getErrorMessage(error, '读取 MCP 状态失败')) }
})

onBeforeUnmount(() => unsubscribe?.())
</script>

<style scoped>
.mcp-settings {
  max-width: 820px;
  padding: 8px 4px;
}

h2 {
  margin: 0 0 6px;
}

.subtitle, .setting-row p {
  color: var(--foreground-muted);
}

.setting-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
  padding: 12px 0;
  border-bottom: 1px solid var(--foreground-5);
}

.setting-row p {
  margin: 4px 0 0;
  font-size: var(--app-text-sm);
}

.status-line, .actions {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 16px;
}

.status-line code {
  color: var(--foreground-80);
}

.actions {
  flex-wrap: wrap;
}

.boundary {
  margin-top: 18px;
}
</style>
