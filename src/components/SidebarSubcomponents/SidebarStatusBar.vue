<template>
  <div class="sidebar-status">
    <el-row :gutter="20">
      <el-col :span="12">
        <el-statistic :value="noteStore.notes.length">
          <template #prefix>
            <el-icon><Document /></el-icon>
          </template>
        </el-statistic>
      </el-col>
      <el-col :span="12">
        <el-statistic :value="noteStore.tags.length">
          <template #prefix>
            <el-icon><Collection /></el-icon>
          </template>
        </el-statistic>
      </el-col>
    </el-row>
  </div>
</template>

<script setup>
import { useNoteStore } from '../../store'
import { Document, Collection } from '@element-plus/icons-vue'

const noteStore = useNoteStore()
</script>

<style scoped>
.sidebar-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 var(--padding);
  height: var(--footer-height);
  line-height: var(--footer-height);
  background-color: var(--background-color);
  color: var(--secondary-text-color);
  font-size: var(--font-size-small);
}

.el-statistic {
  display: flex;
  align-items: center;
}

.el-statistic .el-icon {
  margin-right: 5px;
}
</style>
