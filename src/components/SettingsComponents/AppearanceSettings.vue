<template>
  <div class="appearance-settings">
    <section class="settings-section">
      <h3>外观</h3>

      <div class="setting-row">
        <div class="setting-label">
          <span class="setting-title">主题</span>
          <span class="setting-desc">
            跟随系统时会随操作系统的浅色/深色偏好自动切换。
          </span>
        </div>
        <el-radio-group :model-value="preference" @update:model-value="onSelect">
          <el-radio-button value="light">浅色</el-radio-button>
          <el-radio-button value="dark">深色</el-radio-button>
          <el-radio-button value="system">跟随系统</el-radio-button>
        </el-radio-group>
      </div>

      <p class="current-state">
        当前生效：{{ isDark ? '深色' : '浅色' }}
        <template v-if="preference === 'system'">（系统偏好{{ systemPrefersDark ? '深色' : '浅色' }}）</template>
      </p>
    </section>
  </div>
</template>

<script setup lang="ts">
import { useTheme, type ThemePreference } from '@/composables/useTheme'

const { preference, isDark, systemPrefersDark, setPreference } = useTheme()

function onSelect(value: unknown): void {
  if (value === 'light' || value === 'dark' || value === 'system') {
    setPreference(value as ThemePreference)
  }
}
</script>

<style scoped>
.appearance-settings {
  padding: 0 12px;
  color: var(--foreground);
}

.settings-section {
  padding: 12px 0;
}

h3 {
  margin-bottom: 24px;
}

.setting-row {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 24px;
}

.setting-label {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.setting-title {
  font-size: var(--font-size-xsmall);
}

.setting-desc,
.current-state {
  color: var(--foreground-muted);
  font-size: var(--font-size-xxsmall);
}

.current-state {
  margin-top: 16px;
}
</style>
