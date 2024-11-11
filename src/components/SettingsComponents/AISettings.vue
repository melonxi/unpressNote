<template>
  <div class="ai-settings notion-style">
    <el-tabs v-model="activeTab">
      <el-tab-pane label="聊天模型" name="chat">
        <div class="search-and-add">
          <el-button
            type="primary"
            circle
            @click="showAddDialog(activeTab)"
            class="add-icon-button"
          >
            <el-icon><Plus /></el-icon>
          </el-button>
          <el-input
            v-model="searchQuery"
            placeholder="搜索AI配置"
            prefix-icon="el-icon-search"
            clearable
            class="search-input"
          />
        </div>
        
        <el-empty
          v-if="filteredChatProfiles.length === 0"
          description="暂无聊天AI配置"
        >
          <el-button type="primary" @click="showAddDialog('chat')">添加新的AI配置</el-button>
        </el-empty>

        <el-table 
          v-else
          :data="paginatedChatProfiles" 
          style="width: 100%"
          :max-height="tableMaxHeight"
          :header-cell-style="{ background: '#ffffff', color: '#37352f', fontWeight: 'bold' }"
        >
          <el-table-column prop="interfaceType" label="接口类型" />
          <el-table-column prop="provider" label="提供商" />
          <el-table-column label="模型">
            <template #default="{ row }">
              {{ getModelName(row) }}
            </template>
          </el-table-column>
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
              <div class="radio-wrapper">
                <el-radio
                  v-model="currentProfileId"
                  :label="row.id"
                  :disabled="row.status !== 'enabled'"
                  @change="() => setCurrentProfileWrapper(row.id)"
                >
                  {{ currentProfileId === row.id ? '使用中' : '选择' }}
                </el-radio>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="240">
            <template #default="{ row }">
              <div class="action-buttons">
                <el-button 
                  plain
                  size="small" 
                  @click="editProfile(row)"
                  class="action-button edit-button"
                >
                  编辑
                </el-button>
                <el-button 
                  plain
                  size="small" 
                  @click="toggleProfileStatus(row)"
                  :disabled="currentProfileId === row.id"
                  class="action-button toggle-button"
                >
                  {{ row.status === 'enabled' ? '禁用' : '启用' }}
                </el-button>
                <el-button 
                  plain
                  size="small" 
                  @click="deleteProfile(row.id)"
                  :disabled="currentProfileId === row.id"
                  class="action-button delete-button"
                >
                  删除
                </el-button>
              </div>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <el-tab-pane label="Embedding模型" name="embedding">
        <div class="search-and-add">
          <el-button
            type="primary"
            circle
            @click="showAddDialog(activeTab)"
            class="add-icon-button"
          >
            <el-icon><Plus /></el-icon>
          </el-button>
          <el-input
            v-model="searchQuery"
            placeholder="搜索AI配置"
            prefix-icon="el-icon-search"
            clearable
            class="search-input"
          />
        </div>
        
        <el-empty
          v-if="filteredEmbeddingProfiles.length === 0"
          description="暂无Embedding AI配置"
        >
          <el-button type="primary" @click="showAddDialog('embedding')">添加新的AI配置</el-button>
        </el-empty>

        <el-table 
          v-else
          :data="paginatedEmbeddingProfiles" 
          style="width: 100%"
          :max-height="tableMaxHeight"
          :header-cell-style="{ background: '#ffffff', color: '#37352f', fontWeight: 'bold' }"
        >
          <el-table-column prop="interfaceType" label="接口类型" />
          <el-table-column prop="provider" label="提供商" />
          <el-table-column label="模型">
            <template #default="{ row }">
              {{ getModelName(row) }}
            </template>
          </el-table-column>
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
              <div class="radio-wrapper">
                <el-radio
                  v-model="currentEmbeddingProfileId"
                  :label="row.id"
                  :disabled="row.status !== 'enabled'"
                  @change="() => setCurrentEmbeddingProfileWrapper(row.id)"
                >
                  {{ currentEmbeddingProfileId === row.id ? '使用中' : '选择' }}
                </el-radio>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="240">
            <template #default="{ row }">
              <div class="action-buttons">
                <el-button 
                  plain
                  size="small" 
                  @click="editProfile(row)"
                  class="action-button edit-button"
                >
                  编辑
                </el-button>
                <el-button 
                  plain
                  size="small" 
                  @click="toggleProfileStatus(row)"
                  :disabled="currentEmbeddingProfileId === row.id"
                  class="action-button toggle-button"
                >
                  {{ row.status === 'enabled' ? '禁用' : '启用' }}
                </el-button>
                <el-button 
                  plain
                  size="small" 
                  @click="deleteProfile(row.id)"
                  :disabled="currentEmbeddingProfileId === row.id"
                  class="action-button delete-button"
                >
                  删除
                </el-button>
              </div>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <el-tab-pane label="Ranker模型" name="ranker">
        <div class="search-and-add">
          <el-button
            type="primary"
            circle
            @click="showAddDialog(activeTab)"
            class="add-icon-button"
          >
            <el-icon><Plus /></el-icon>
          </el-button>
          <el-input
            v-model="searchQuery"
            placeholder="搜索AI配置"
            prefix-icon="el-icon-search"
            clearable
            class="search-input"
          />
        </div>
        
        <el-empty
          v-if="filteredRankerProfiles.length === 0"
          description="暂无Ranker AI配置"
        >
          <el-button type="primary" @click="showAddDialog('ranker')">添加新的AI配置</el-button>
        </el-empty>

        <el-table 
          v-else
          :data="paginatedRankerProfiles" 
          style="width: 100%"
          :max-height="tableMaxHeight"
          :header-cell-style="{ background: '#ffffff', color: '#37352f', fontWeight: 'bold' }"
        >
          <el-table-column prop="interfaceType" label="接口类型" />
          <el-table-column prop="provider" label="提供商" />
          <el-table-column label="模型">
            <template #default="{ row }">
              {{ getModelName(row) }}
            </template>
          </el-table-column>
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
              <div class="radio-wrapper">
                <el-radio
                  v-model="currentRankerProfileId"
                  :label="row.id"
                  :disabled="row.status !== 'enabled'"
                  @change="() => setCurrentRankerProfileWrapper(row.id)"
                >
                  {{ currentRankerProfileId === row.id ? '使用中' : '选择' }}
                </el-radio>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="240">
            <template #default="{ row }">
              <div class="action-buttons">
                <el-button 
                  plain
                  size="small" 
                  @click="editProfile(row)"
                  class="action-button edit-button"
                >
                  编辑
                </el-button>
                <el-button 
                  plain
                  size="small" 
                  @click="toggleProfileStatus(row)"
                  :disabled="currentRankerProfileId === row.id"
                  class="action-button toggle-button"
                >
                  {{ row.status === 'enabled' ? '禁用' : '启用' }}
                </el-button>
                <el-button 
                  plain
                  size="small" 
                  @click="deleteProfile(row.id)"
                  :disabled="currentRankerProfileId === row.id"
                  class="action-button delete-button"
                >
                  删除
                </el-button>
              </div>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>

      <el-tab-pane label="Autocomplete模型" name="autocomplete">
        <div class="search-and-add">
          <el-button
            type="primary"
            circle
            @click="showAddDialog(activeTab)"
            class="add-icon-button"
          >
            <el-icon><Plus /></el-icon>
          </el-button>
          <el-input
            v-model="searchQuery"
            placeholder="搜索AI配置"
            prefix-icon="el-icon-search"
            clearable
            class="search-input"
          />
        </div>
        
        <el-empty
          v-if="filteredAutocompleteProfiles.length === 0"
          description="暂无Autocomplete AI配置"
        >
          <el-button type="primary" @click="showAddDialog('autocomplete')">添加新的AI配置</el-button>
        </el-empty>

        <el-table 
          v-else
          :data="paginatedAutocompleteProfiles" 
          style="width: 100%"
          :max-height="tableMaxHeight"
          :header-cell-style="{ background: '#ffffff', color: '#37352f', fontWeight: 'bold' }"
        >
          <el-table-column prop="interfaceType" label="接口类型" />
          <el-table-column prop="provider" label="提供商" />
          <el-table-column label="模型">
            <template #default="{ row }">
              {{ getModelName(row) }}
            </template>
          </el-table-column>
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
              <div class="radio-wrapper">
                <el-radio
                  v-model="currentAutocompleteProfileId"
                  :label="row.id"
                  :disabled="row.status !== 'enabled'"
                  @change="() => setCurrentAutocompleteProfileWrapper(row.id)"
                >
                  {{ currentAutocompleteProfileId === row.id ? '使用中' : '选择' }}
                </el-radio>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="240">
            <template #default="{ row }">
              <div class="action-buttons">
                <el-button 
                  plain
                  size="small" 
                  @click="editProfile(row)"
                  class="action-button edit-button"
                >
                  编辑
                </el-button>
                <el-button 
                  plain
                  size="small" 
                  @click="toggleProfileStatus(row)"
                  :disabled="currentAutocompleteProfileId === row.id"
                  class="action-button toggle-button"
                >
                  {{ row.status === 'enabled' ? '禁用' : '启用' }}
                </el-button>
                <el-button 
                  plain
                  size="small" 
                  @click="deleteProfile(row.id)"
                  :disabled="currentAutocompleteProfileId === row.id"
                  class="action-button delete-button"
                >
                  删除
                </el-button>
              </div>
            </template>
          </el-table-column>
        </el-table>
      </el-tab-pane>
    </el-tabs>

    <div class="pagination-container">
      <el-pagination
        v-model:current-page="currentPage"
        v-model:page-size="pageSize"
        :page-sizes="[10, 20, 50, 100]"
        layout="total, sizes, prev, pager, next, jumper"
        :total="totalProfiles"
        @size-change="handleSizeChange"
        @current-change="handleCurrentChange"
        background
      />
    </div>

    <el-dialog
      v-model="dialogVisible"
      :title="isEditing ? '编辑AI配置' : '添加新的AI配置'"
      width="60%"
    >
      <el-form :model="currentProfile" label-width="120px" :rules="formRules" ref="profileForm">
        <el-form-item label="接口类型">
          <el-select v-model="currentProfile.interfaceType">
            <el-option label="OpenAI兼容" value="openai" />
            <el-option label="Ollama" value="ollama" />
            <el-option label="HuggingFace" value="huggingface" />
          </el-select>
        </el-form-item>
        <el-form-item label="提供商">
          <el-input v-model="currentProfile.provider" />
        </el-form-item>
        
        <!-- Ollama specific settings -->
        <template v-if="currentProfile.interfaceType === 'ollama'">
          <el-form-item label="Ollama模型">
            <el-input v-model="currentProfile.ollama.model" />
          </el-form-item>
          <el-form-item label="Ollama基础URL">
            <el-input v-model="currentProfile.ollama.baseUrl" />
          </el-form-item>
        </template>
        
        <!-- OpenAI and other providers specific settings -->
        <template v-else-if="currentProfile.interfaceType === 'huggingface'">
          <el-form-item label="模型">
            <el-input v-model="currentProfile.huggingface.model" />
          </el-form-item>
          <el-form-item label="本地模型路径">
            <el-input 
              v-model="currentProfile.huggingface.localModelPath"
              placeholder="可选，留空则使用在线模型"
            />
          </el-form-item>
          <el-form-item label="缓存目录">
            <el-input 
              v-model="currentProfile.huggingface.cacheDir"
              placeholder="可选，留空则使用默认缓存目录"
            />
          </el-form-item>
        </template>
        
        <template v-else>
          <el-form-item label="模型" prop="model">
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
        </template>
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
import { ref, computed, reactive, onMounted, onUnmounted,toRaw } from 'vue'
import { useSettingsStore } from '@/store/settingsStore'
import { ElMessage } from 'element-plus'
import { storeToRefs } from 'pinia'
import { Plus } from '@element-plus/icons-vue'


const settingsStore = useSettingsStore()
const { 
  currentProfileId, 
  currentEmbeddingProfileId, 
  currentRankerProfileId,
  currentAutocompleteProfileId,
  enabledProfiles,
  aiProfiles
} = storeToRefs(settingsStore)

const { 
  setCurrentProfile, 
  setCurrentEmbeddingProfile, 
  setCurrentRankerProfile,
  setCurrentAutocompleteProfile,
  updateProfile,
  deleteProfile,
  addProfile
} = settingsStore

const searchQuery = ref('')
const dialogVisible = ref(false)
const isEditing = ref(false)
const currentProfile = ref({})
const profileForm = ref(null)
const activeTab = ref('chat')

const filteredChatProfiles = computed(() => {
  return settingsStore.aiProfiles.filter(profile =>
    profile.type === 'chat' &&
    Object.values(profile).some(value =>
      String(value).toLowerCase().includes(searchQuery.value.toLowerCase())
    )
  )
})

const filteredEmbeddingProfiles = computed(() => {
  return settingsStore.aiProfiles.filter(profile =>
    profile.type === 'embedding' &&
    Object.values(profile).some(value =>
      String(value).toLowerCase().includes(searchQuery.value.toLowerCase())
    )
  )
})

const filteredRankerProfiles = computed(() => {
  return settingsStore.aiProfiles.filter(profile =>
    profile.type === 'ranker' &&
    Object.values(profile).some(value =>
      String(value).toLowerCase().includes(searchQuery.value.toLowerCase())
    )
  )
})

const filteredAutocompleteProfiles = computed(() => {
  return settingsStore.aiProfiles.filter(profile =>
    profile.type === 'autocomplete' &&
    Object.values(profile).some(value =>
      String(value).toLowerCase().includes(searchQuery.value.toLowerCase())
    )
  )
})

const formRules = reactive({
  interfaceType: [{ required: true, message: '请选择接口类型', trigger: 'change' }],
  provider: [{ required: true, message: '请输提供商', trigger: 'blur' }],
  'ollama.model': [{ required: true, message: '请输入Ollama模型', trigger: 'blur' }],
  model: [{ required: true, message: '请输入模型名称', trigger: 'blur' }],
  // Add more validation rules as needed
})

const currentPage = ref(1)
const pageSize = ref(10)
const tableMaxHeight = ref('calc(100vh - 200px)')

const paginatedChatProfiles = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  const end = start + pageSize.value
  return filteredChatProfiles.value.slice(start, end)
})

const paginatedEmbeddingProfiles = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  const end = start + pageSize.value
  return filteredEmbeddingProfiles.value.slice(start, end)
})

const paginatedRankerProfiles = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  const end = start + pageSize.value
  return filteredRankerProfiles.value.slice(start, end)
})

const paginatedAutocompleteProfiles = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  const end = start + pageSize.value
  return filteredAutocompleteProfiles.value.slice(start, end)
})

const totalProfiles = computed(() => {
  switch (activeTab.value) {
    case 'chat':
      return filteredChatProfiles.value.length
    case 'embedding':
      return filteredEmbeddingProfiles.value.length
    case 'ranker':
      return filteredRankerProfiles.value.length
    case 'autocomplete':
      return filteredAutocompleteProfiles.value.length
  }
})

function showAddDialog(type) {
  isEditing.value = false
  currentProfile.value = {
    type,
    interfaceType: '',
    provider: '',
    status: 'enabled',
    model: '',
    baseURL: '',
    apiKey: '',
    max_tokens: 2000,
    temperature: 0.7,
    top_p: 1,
    n: 1,
    frequency_penalty: 0,
    presence_penalty: 0,
    response_format: { type: 'text' },
    stop: [],
    stream: true,
    ollama: {
      model: '',
      baseUrl: 'http://localhost:11434'
    },
    huggingface: {
      model: '',
      localModelPath: '',
      cacheDir: ''
    }
  }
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
        updateProfile(currentProfile.value.id, currentProfile.value)
        ElMessage.success('AI配置已更新')
      } else {
        const id = addProfile(currentProfile.value)
        ElMessage.success('新的AI配置已添加')
      }
      dialogVisible.value = false
    } else {
      ElMessage.error('请填写所有必填字段')
      return false
    }
  })
}

function deleteProfileWrapper(id) {
  if (id === currentProfileId.value) {
    ElMessage.warning('无法删除当前使用的配置文件')
    return
  }
  deleteProfile(id)
  ElMessage.success('AI配置已删除')
}

function toggleProfileStatus(profile) {
  if (profile.id === currentProfileId.value) {
    ElMessage.warning('无法禁用当前用的配置文件')
    return
  }
  const newStatus = profile.status === 'enabled' ? 'disabled' : 'enabled'
  updateProfile(profile.id, { status: newStatus })
  ElMessage.success(`AI配置已${newStatus === 'enabled' ? '启用' : '禁用'}`)
}

const setCurrentProfileWrapper = async (id) => {
  const profile = aiProfiles.value.find(p => p.id === id)
  if (!profile || profile.status !== 'enabled') {
    ElMessage.warning('无法选择禁用的配置文件')
    return
  }
  
  setCurrentProfile(id)
  ElMessage.success('当前使用的AI配置已更新')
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

function handleSizeChange(val) {
  pageSize.value = val
  currentPage.value = 1
}

function handleCurrentChange(val) {
  currentPage.value = val
}

function updateTableHeight() {
  tableMaxHeight.value = 'calc(100vh - 200px)'
}

onMounted(() => {
  updateTableHeight()
  window.addEventListener('resize', updateTableHeight)
})

onUnmounted(() => {
  window.removeEventListener('resize', updateTableHeight)
})

const setCurrentEmbeddingProfileWrapper = async (id) => {
  const profile = aiProfiles.value.find(p => p.id === id && p.type === 'embedding')
  if (!profile || profile.status !== 'enabled') {
    ElMessage.warning('无法选择禁用的Embedding配置文件')
    return
  }

  setCurrentEmbeddingProfile(id)
  ElMessage.success('当前使用的Embedding AI配置已更新')
}

const setCurrentRankerProfileWrapper = async (id) => {
  const profile = aiProfiles.value.find(p => p.id === id && p.type === 'ranker')
  if (!profile || profile.status !== 'enabled') {
    ElMessage.warning('无法选择禁用的Ranker配置文件')
    return
  }

  setCurrentRankerProfile(id)
  ElMessage.success('当前使用的Ranker AI配置已更新')
}

const setCurrentAutocompleteProfileWrapper = async (id) => {
  const profile = aiProfiles.value.find(p => p.id === id && p.type === 'autocomplete')
  if (!profile || profile.status !== 'enabled') {
    ElMessage.warning('无法选择禁用的Autocomplete配置文件')
    return
  }

  setCurrentAutocompleteProfile(id)
  ElMessage.success('当前使用的Autocomplete AI配置已更新')
}

function getModelName(profile) {
  if (!profile) return '未设置'
  
  switch (profile.interfaceType) {
    case 'ollama':
      return profile.ollama?.model || '未设置'
    case 'huggingface':
      return profile.huggingface?.model || '未设置'
    default:
      return profile.model || '未设置'
  }
}
</script>

<style scoped>
.ai-settings {
  padding: 20px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif;
  color: #37352f;
}

.search-and-add {
  display: flex;
  justify-content: flex-start;
  align-items: center;
  margin: 16px 0;
  gap: 12px;
}

.search-input {
  flex-grow: 1;
}

.add-icon-button {
  flex-shrink: 0;
}

.el-table {
  margin-bottom: 20px;
  border: 1px solid #e0e0e0;
  border-radius: 3px;
}

.pagination-container {
  display: flex;
  justify-content: center;
  margin-top: 20px;
}

:deep(.el-table__header) {
  font-weight: 600;
}

:deep(.el-table__row) {
  cursor: pointer;
  transition: background-color 0.3s;
}

:deep(.el-table__row:hover) {
  background-color: #f5f5f5;
}

.action-buttons {
  display: flex;
  justify-content: flex-start;
  align-items: center;
}

.action-button {
  margin: 0 4px;
  padding: 4px 8px;
  font-size: 12px;
  border-radius: 3px;
  transition: all 0.2s ease;
  background-color: #ffffff;
  border: 1px solid #e0e0e0;
  color: #37352f;
}

.action-button:hover {
  background-color: #f5f5f5;
}

:deep(.el-button.is-disabled) {
  opacity: 0.5;
  cursor: not-allowed;
  background-color: #f5f5f5;
  border-color: #e0e0e0;
  color: #999;
}

:deep(.el-button.is-disabled:hover) {
  background-color: #f5f5f5;
  border-color: #e0e0e0;
  color: #999;
}

/* Notion-style overrides */
:deep(.el-button) {
  border-radius: 3px;
}

:deep(.el-input__inner) {
  border-radius: 3px;
}

:deep(.el-pagination) {
  font-weight: normal;
}

:deep(.el-pagination .el-pagination__total) {
  font-weight: normal;
}

:deep(.el-table th) {
  background-color: #ffffff;
  font-weight: bold;
  color: #37352f;
}

:deep(.el-table td) {
  color: #37352f;
}

:deep(.el-table--striped .el-table__body tr.el-table__row--striped td) {
  background-color: #f9f9f9;
}

/* Add new styles */
.radio-wrapper {
  display: flex;
  align-items: center;
  gap: 8px;
}

.download-progress {
  margin-right: 8px;
}
</style>
