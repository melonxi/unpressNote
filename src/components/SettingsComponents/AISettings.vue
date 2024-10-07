<template>
  <div class="ai-settings">
    <h2>AI 配置</h2>
    <div class="search-and-add">
      <el-input
        v-model="searchQuery"
        placeholder="搜索AI配置"
        prefix-icon="el-icon-search"
        clearable
      />
      <el-button type="primary" @click="showAddDialog">添加新的AI配置</el-button>
    </div>
    <el-table :data="filteredProfiles" style="width: 100%">
      <el-table-column prop="provider" label="供应商" />
      <el-table-column prop="model" label="模型" />
      <el-table-column prop="status" label="状态">
        <template #default="{ row }">
          <el-tag :type="row.status === 'enabled' ? 'success' : 'info'">
            {{ row.status === 'enabled' ? '已启用' : '已禁用' }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="createdAt" label="创建时间" />
      <el-table-column prop="updatedAt" label="更新时间" />
      <el-table-column label="当前使用">
        <template #default="{ row }">
          <el-radio
            v-model="currentProfileId"
            :label="row.id"
            :disabled="row.status !== 'enabled'"
            @change="setCurrentProfile(row.id)"
          >
            {{ currentProfileId === row.id ? '使用中' : '选择' }}
          </el-radio>
        </template>
      </el-table-column>
      <el-table-column label="操作" width="220">
        <template #default="{ row }">
          <el-button-group>
            <el-button type="primary" size="small" @click="editProfile(row)">编辑</el-button>
            <el-button 
              :type="row.status === 'enabled' ? 'warning' : 'success'" 
              size="small" 
              @click="toggleProfileStatus(row)"
              :disabled="currentProfileId === row.id"
            >
              {{ row.status === 'enabled' ? '禁用' : '启用' }}
            </el-button>
            <el-button 
              type="danger" 
              size="small" 
              @click="deleteProfile(row.id)"
              :disabled="currentProfileId === row.id"
            >删除</el-button>
          </el-button-group>
        </template>
      </el-table-column>
    </el-table>

    <el-dialog
      v-model="dialogVisible"
      :title="isEditing ? '编辑AI配置' : '添加新的AI配置'"
      width="60%"
    >
      <el-form :model="currentProfile" label-width="120px" :rules="formRules" ref="profileForm">
        <el-form-item label="供应商">
          <el-input v-model="currentProfile.provider" />
        </el-form-item>
        <el-form-item label="模型">
          <el-input v-model="currentProfile.model" />
        </el-form-item>
        <el-form-item label="基础URL">
          <el-input v-model="currentProfile.baseURL" />
        </el-form-item>
        <el-form-item label="API密钥">
          <el-input v-model="currentProfile.apiKey" type="password" show-password />
        </el-form-item>
        <el-form-item label="最大令牌数">
          <el-input-number v-model="currentProfile.max_tokens" :min="1" />
        </el-form-item>
        <el-form-item label="温度">
          <el-slider v-model="currentProfile.temperature" :min="0" :max="1" :step="0.1" />
        </el-form-item>
        <el-form-item label="Top P">
          <el-slider v-model="currentProfile.top_p" :min="0" :max="1" :step="0.1" />
        </el-form-item>
        <el-form-item label="N">
          <el-input-number v-model="currentProfile.n" :min="1" />
        </el-form-item>
        <el-form-item label="存在惩罚">
          <el-slider v-model="currentProfile.presence_penalty" :min="-2" :max="2" :step="0.1" />
        </el-form-item>
        <el-form-item label="频率惩罚">
          <el-slider v-model="currentProfile.frequency_penalty" :min="-2" :max="2" :step="0.1" />
        </el-form-item>
        <el-form-item label="响应格式">
          <el-select v-model="currentProfile.response_format.type">
            <el-option label="文本" value="text" />
            <el-option label="JSON" value="json_object" />
          </el-select>
        </el-form-item>
        <el-form-item label="停止词">
          <el-select
            v-model="currentProfile.stop"
            multiple
            filterable
            allow-create
            default-first-option
            placeholder="输入停止词，按Enter添加"
          >
            <el-option
              v-for="item in currentProfile.stop"
              :key="item"
              :label="item"
              :value="item"
            />
          </el-select>
        </el-form-item>
        <el-form-item label="流式输出">
          <el-switch v-model="currentProfile.stream" />
        </el-form-item>
        <el-form-item label="状态">
          <el-select v-model="currentProfile.status">
            <el-option label="启用" value="enabled" />
            <el-option label="禁用" value="disabled" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <span class="dialog-footer">
          <el-button @click="dialogVisible = false">取消</el-button>
          <el-button type="primary" @click="saveProfile">确定</el-button>
        </span>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, reactive } from 'vue'
import { useSettingsStore } from '@/store/settingsStore'
import { ElMessage } from 'element-plus'
import { storeToRefs } from 'pinia'

const settingsStore = useSettingsStore()
const { currentProfileId, enabledProfiles } = storeToRefs(settingsStore)
const searchQuery = ref('')
const dialogVisible = ref(false)
const isEditing = ref(false)
const currentProfile = ref({})
const profileForm = ref(null)

const filteredProfiles = computed(() => {
  return settingsStore.aiProfiles.filter(profile =>
    Object.values(profile).some(value =>
      String(value).toLowerCase().includes(searchQuery.value.toLowerCase())
    )
  )
})

const formRules = reactive({
  provider: [{ required: true, message: '请输入供应商', trigger: 'blur' }],
  model: [{ required: true, message: '请输入模型', trigger: 'blur' }],
  apiKey: [{ required: true, message: '请输入API密钥', trigger: 'blur' }],
  // Add more validation rules as needed
})

function showAddDialog() {
  isEditing.value = false
  currentProfile.value = { ...settingsStore.profileTemplate }
  dialogVisible.value = true
}

function editProfile(profile) {
  isEditing.value = true
  currentProfile.value = { ...profile }
  dialogVisible.value = true
}

function saveProfile() {
  profileForm.value.validate((valid) => {
    if (valid) {
      if (isEditing.value) {
        settingsStore.updateProfile(currentProfile.value.id, currentProfile.value)
        ElMessage.success('AI配置已更新')
      } else {
        const id = settingsStore.addProfile(currentProfile.value)
        ElMessage.success('新的AI配置已添加')
      }
      dialogVisible.value = false
    } else {
      ElMessage.error('请填写所有必填字段')
      return false
    }
  })
}

function deleteProfile(id) {
  if (id === currentProfileId.value) {
    ElMessage.warning('无法删除当前使用的配置文件')
    return
  }
  settingsStore.deleteProfile(id)
  ElMessage.success('AI配置已删除')
}

function toggleProfileStatus(profile) {
  if (profile.id === currentProfileId.value) {
    ElMessage.warning('无法禁用当前使用的配置文件')
    return
  }
  const newStatus = profile.status === 'enabled' ? 'disabled' : 'enabled'
  settingsStore.updateProfile(profile.id, { status: newStatus })
  ElMessage.success(`AI配置已${newStatus === 'enabled' ? '启用' : '禁用'}`)
}

function setCurrentProfile(id) {
  const profile = settingsStore.aiProfiles.find(p => p.id === id)
  if (profile && profile.status === 'enabled') {
    settingsStore.setCurrentProfile(id)
    ElMessage.success('当前使用的AI配置已更新')
  } else {
    ElMessage.warning('无法选择禁用的配置文件')
  }
}

function getLabel(key) {
  const labels = {
    provider: '供应商',
    model: '模型',
    baseURL: '基础URL',
    apiKey: 'API密钥',
    max_tokens: '最大令牌数',
    temperature: '温度',
    top_p: 'Top P',
    n: 'N',
    presence_penalty: '存在惩罚',
    frequency_penalty: '频率惩罚',
    response_format: '响应格式',
    stop: '停止词',
    stream: '流式输出',
    status: '状态',
  }
  return labels[key] || key
}
</script>

<style scoped>
.ai-settings {
  max-width: 1200px;
  margin: 0 auto;
  padding: 20px;
}
.search-and-add {
  display: flex;
  justify-content: space-between;
  margin-bottom: 20px;
}
.search-and-add .el-input {
  width: 300px;
}
.el-table {
  margin-bottom: 20px;
}
.el-dialog__body {
  max-height: 70vh;
  overflow-y: auto;
}
</style>