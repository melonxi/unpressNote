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
          :header-cell-style="{ background: 'var(--background)', color: 'var(--foreground)', fontWeight: 'bold' }"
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
                  :model-value="currentChatProfileId"
                  :label="row.id"
                  :disabled="row.status !== 'enabled'"
                  @change="() => setCurrentChatProfileWrapper(row.id)"
                >
                  {{ currentChatProfileId === row.id ? '使用中' : '选择' }}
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
                  :disabled="currentChatProfileId === row.id"
                  class="action-button toggle-button"
                >
                  {{ row.status === 'enabled' ? '禁用' : '启用' }}
                </el-button>
                <el-button
                  plain
                  size="small"
                  @click="deleteProfile(row.id)"
                  :disabled="currentChatProfileId === row.id"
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
          :header-cell-style="{ background: 'var(--background)', color: 'var(--foreground)', fontWeight: 'bold' }"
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
                  :model-value="currentAutocompleteProfileId"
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
          :header-cell-style="{ background: 'var(--background)', color: 'var(--foreground)', fontWeight: 'bold' }"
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
                  :model-value="currentEmbeddingProfileId"
                  :label="row.id"
                  :disabled="row.status !== 'enabled' || row.legacyUnsupported"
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
      :title="getDialogTitle()"
      width="60%"
    >
      <el-form :model="currentProfile" label-width="120px" :rules="formRules" ref="profileForm">
        <el-form-item label="接口类型" prop="interfaceType">
          <el-radio-group v-model="currentProfile.interfaceType">
            <template v-if="currentProfile.type === 'embedding'">
              <el-radio :value="'transformers'">本地推理 (transformers.js)</el-radio>
            </template>
            <template v-else>
              <el-radio :value="'openaiCompatible'">OpenAI Compatible</el-radio>
              <el-radio :value="'anthropic'">Anthropic</el-radio>
            </template>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="提供商">
          <el-input
            v-model="currentProfile.provider"
            placeholder="选填，默认使用模型名称"
          />
        </el-form-item>

        <div class="required-section" v-if="currentProfile.interfaceType">
          <div class="section-title">必填配置</div>

          <template v-if="currentProfile.type !== 'embedding' && currentProfile.interfaceType === 'openaiCompatible'">
            <el-form-item label="模型" prop="openaiCompatible.model" required>
              <el-input
                v-model="currentProfile.openaiCompatible.model"
                placeholder="例如: gpt-4.1, deepseek-chat, qwen-plus"
              />
            </el-form-item>
            <el-form-item label="基础URL" prop="openaiCompatible.baseURL" required>
              <el-input
                v-model="currentProfile.openaiCompatible.baseURL"
                placeholder="例如: https://api.openai.com/v1"
              />
            </el-form-item>
            <el-form-item label="API密钥" prop="openaiCompatible.apiKey" required>
              <el-input
                v-model="currentProfile.openaiCompatible.apiKey"
                type="password"
                show-password
                placeholder="请输入API密钥"
              />
            </el-form-item>
          </template>

          <template v-if="currentProfile.type !== 'embedding' && currentProfile.interfaceType === 'anthropic'">
            <el-form-item label="模型" prop="anthropic.model" required>
              <el-input
                v-model="currentProfile.anthropic.model"
                placeholder="例如: claude-sonnet-4-5"
              />
            </el-form-item>
            <el-form-item label="API密钥" prop="anthropic.apiKey" required>
              <el-input
                v-model="currentProfile.anthropic.apiKey"
                type="password"
                show-password
                placeholder="请输入Anthropic API密钥"
              />
            </el-form-item>
            <el-form-item label="基础URL" prop="anthropic.baseURL">
              <el-input
                v-model="currentProfile.anthropic.baseURL"
                placeholder="选填，用于代理或兼容网关"
              />
            </el-form-item>
          </template>

          <template v-if="currentProfile.type === 'embedding' && currentProfile.interfaceType === 'transformers'">
            <el-form-item label="模型">
              <span>{{ currentProfile.transformers?.model || 'bge-m3' }} ({{ currentProfile.transformers?.dtype || 'q8' }})</span>
              <div class="form-item-tip">本地 ONNX 推理，模型首次启用时自动下载到用户数据目录</div>
            </el-form-item>
          </template>
        </div>

        <div class="optional-section" v-if="currentProfile.interfaceType && currentProfile.type !== 'embedding'">
          <div class="section-title" @click="toggleOptionalSection">
            可选配置
            <el-icon class="toggle-icon" :class="{ 'is-expanded': showOptionalSection }">
              <ChevronDown />
            </el-icon>
          </div>
          <div class="optional-content" v-show="showOptionalSection">
            <el-row :gutter="24">
              <el-col :span="12">
                <el-form-item label="温度">
                  <div class="slider-with-value">
                    <div class="slider-container">
                      <el-slider v-model="currentProfile.modelOptions.temperature" :min="0" :max="2" :step="0.1" />
                    </div>
                    <div class="value-display">
                      {{ currentProfile.modelOptions.temperature }}
                    </div>
                  </div>
                  <div class="form-item-tip">控制输出的随机性，值越小生成的文本越稳定</div>
                </el-form-item>

                <el-form-item label="Top P">
                  <div class="slider-with-value">
                    <div class="slider-container">
                      <el-slider v-model="currentProfile.modelOptions.top_p" :min="0" :max="1" :step="0.1" />
                    </div>
                    <div class="value-display">
                      {{ currentProfile.modelOptions.top_p }}
                    </div>
                  </div>
                  <div class="form-item-tip">控制输出的多样性，值越小生成的文本越保守</div>
                </el-form-item>

                <el-form-item label="存在惩罚">
                  <div class="slider-with-value">
                    <div class="slider-container">
                      <el-slider v-model="currentProfile.modelOptions.presence_penalty" :min="-2" :max="2" :step="0.1" />
                    </div>
                    <div class="value-display">
                      {{ currentProfile.modelOptions.presence_penalty }}
                    </div>
                  </div>
                  <div class="form-item-tip">正值会根据新主题出现的频率增加模型谈论新主题的可能性</div>
                </el-form-item>

                <el-form-item label="频率惩罚">
                  <div class="slider-with-value">
                    <div class="slider-container">
                      <el-slider v-model="currentProfile.modelOptions.frequency_penalty" :min="-2" :max="2" :step="0.1" />
                    </div>
                    <div class="value-display">
                      {{ currentProfile.modelOptions.frequency_penalty }}
                    </div>
                  </div>
                  <div class="form-item-tip">正值会根据文本中的频率来减少同样词语的重复</div>
                </el-form-item>
              </el-col>

              <el-col :span="12">
                <el-form-item label="最大令牌数">
                  <div class="slider-with-value">
                    <div class="slider-container">
                      <el-slider v-model="currentProfile.modelOptions.max_tokens" :min="1" :max="8192" :step="1" />
                    </div>
                    <div class="value-display">
                      {{ currentProfile.modelOptions.max_tokens }}
                    </div>
                  </div>
                  <div class="form-item-tip">限制模型在单次对话中生成的最大字符数</div>
                </el-form-item>

                <el-form-item label="JSON输出">
                  <el-switch
                    v-model="currentProfile.modelOptions.response_format.type"
                    :active-value="'json_object'"
                    :inactive-value="'text'"
                  />
                  <div class="form-item-tip">启用后AI将返回JSON格式响应，便于程序处理</div>
                </el-form-item>

                <el-form-item label="流式输出">
                  <el-switch v-model="currentProfile.modelOptions.stream" />
                  <div class="form-item-tip">启用后将实时显示AI的输出，而不是等待完整响应</div>
                </el-form-item>

                <el-form-item label="停止词">
                  <el-tag
                    v-for="tag in currentProfile.modelOptions.stop"
                    :key="tag"
                    closable
                    :disable-transitions="false"
                    @close="handleStopWordRemove(tag)"
                    class="stop-word-tag"
                  >
                    {{ tag }}
                  </el-tag>
                  <el-input
                    v-if="stopWordInputVisible"
                    ref="stopWordInputRef"
                    v-model="stopWordInputValue"
                    class="stop-word-input"
                    size="small"
                    @keyup.enter="handleStopWordInputConfirm"
                    @blur="handleStopWordInputConfirm"
                  />
                  <el-button
                    v-else
                    class="button-new-tag"
                    size="small"
                    @click="showStopWordInput"
                  >
                    + 添加停止词
                  </el-button>
                  <div class="form-item-tip">设置特定的词语，当AI生成这些词语时会停止继续生成</div>
                </el-form-item>
              </el-col>
            </el-row>
          </div>
        </div>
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

<script setup lang="ts">
import { ChevronDown, Plus } from 'lucide-vue-next'
import { ref, computed, reactive, onMounted, onUnmounted, toRaw, watch, nextTick } from 'vue'
import {
  useSettingsStore,
  type AiProfile,
  type AiProfileInput,
} from '@/store/settingsStore'
import { type FormInstance, type InputInstance } from 'element-plus'
import { toast } from '@/services/feedback'
import { storeToRefs } from 'pinia'
const settingsStore = useSettingsStore()
const {
  currentChatProfileId,
  currentAutocompleteProfileId,
  currentEmbeddingProfileId,
  enabledProfiles,
  aiProfiles
} = storeToRefs(settingsStore)

const {
  setCurrentChatProfile,
  setCurrentAutocompleteProfile,
  setCurrentEmbeddingProfile,
  updateProfile,
  deleteProfile,
  addProfile
} = settingsStore

const searchQuery = ref('')
const dialogVisible = ref(false)
const isEditing = ref(false)
const existingSecret = ref(false)
type SettingsProfileType = 'chat' | 'autocomplete' | 'embedding'
type ProfileForm = Omit<AiProfile, 'id' | 'createdAt' | 'updatedAt'> & {
  id?: string
  createdAt?: string
  updatedAt?: string
}

function createProfileForm(type: SettingsProfileType): ProfileForm {
  const isEmbedding = type === 'embedding'

  return {
    type,
    interfaceType: isEmbedding ? 'transformers' : '',
    provider: isEmbedding ? 'bge-m3' : '',
    status: 'enabled',
    modelOptions: {
      max_tokens: 2000,
      temperature: 0.7,
      top_p: 1,
      n: 1,
      frequency_penalty: 0,
      presence_penalty: 0,
      response_format: { type: 'text' },
      stop: [],
      stream: true,
    },
    openai: { model: '', baseURL: '', apiKey: '' },
    openaiCompatible: { model: '', baseURL: '', apiKey: '' },
    anthropic: { model: '', apiKey: '', baseURL: '' },
    azureOpenai: {
      endpoint: '',
      apiKey: '',
      apiVersion: '2024-05-01-preview',
      deployment: '',
    },
    transformers: { model: 'bge-m3', dtype: 'q8' },
  }
}

const currentProfile = ref<ProfileForm>(createProfileForm('chat'))
const profileForm = ref<FormInstance | null>(null)
const activeTab = ref<SettingsProfileType>('chat')

const filteredChatProfiles = computed(() => {
  return settingsStore.aiProfiles.filter(profile =>
    profile.type === 'chat' &&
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

const filteredEmbeddingProfiles = computed(() => {
  return settingsStore.aiProfiles.filter(profile =>
    profile.type === 'embedding' &&
    Object.values(profile).some(value =>
      String(value).toLowerCase().includes(searchQuery.value.toLowerCase())
    )
  )
})

const formRules = reactive({
  interfaceType: [{ required: true, message: '请选择接口类型', trigger: 'change' }],
  'openaiCompatible.model': [{ required: true, message: '请输入模型', trigger: 'blur' }],
  'openaiCompatible.baseURL': [{ required: true, message: '请输入基础URL', trigger: 'blur' }],
  'openaiCompatible.apiKey': [{ validator: (_rule: unknown, value: string, callback: (error?: Error) => void) => {
    callback(value || (isEditing.value && existingSecret.value) ? undefined : new Error('请输入API密钥'))
  }, trigger: 'blur' }],
  'anthropic.model': [{ required: true, message: '请输入Anthropic模型', trigger: 'blur' }],
  'anthropic.apiKey': [{ validator: (_rule: unknown, value: string, callback: (error?: Error) => void) => {
    callback(value || (isEditing.value && existingSecret.value) ? undefined : new Error('请输入Anthropic API密钥'))
  }, trigger: 'blur' }],
})

const currentPage = ref(1)
const pageSize = ref(10)
const tableMaxHeight = ref('calc(100vh - 180px)')

const paginatedChatProfiles = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  const end = start + pageSize.value
  return filteredChatProfiles.value.slice(start, end)
})

const paginatedAutocompleteProfiles = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  const end = start + pageSize.value
  return filteredAutocompleteProfiles.value.slice(start, end)
})

const paginatedEmbeddingProfiles = computed(() => {
  const start = (currentPage.value - 1) * pageSize.value
  const end = start + pageSize.value
  return filteredEmbeddingProfiles.value.slice(start, end)
})

const totalProfiles = computed(() => {
  switch (activeTab.value) {
    case 'chat':
      return filteredChatProfiles.value.length
    case 'autocomplete':
      return filteredAutocompleteProfiles.value.length
    case 'embedding':
      return filteredEmbeddingProfiles.value.length
    default:
      return 0
  }
})

function showAddDialog(type: SettingsProfileType) {
  isEditing.value = false
  existingSecret.value = false
  dialogVisible.value = true
  currentProfile.value = createProfileForm(type)
}

async function editProfile(profile: AiProfile) {
  isEditing.value = true
  currentProfile.value = JSON.parse(JSON.stringify(profile))
  existingSecret.value = Boolean(await window.electronAPI?.aiSecrets.status(profile.id).then(result => result.hasApiKey).catch(() => false))
  dialogVisible.value = true
}

async function saveProfile() {
  const form = profileForm.value
  if (!form) return

  const valid = await form.validate().catch(() => false)
  if (valid) {
      const profileToSave = JSON.parse(JSON.stringify(toRaw(currentProfile.value))) as AiProfileInput
      const profileId = profileToSave.id || `${profileToSave.provider || 'profile'}_${Date.now()}`
      const apiKey = profileToSave.interfaceType === 'anthropic'
        ? profileToSave.anthropic?.apiKey || ''
        : profileToSave.openaiCompatible?.apiKey || ''

      if (!profileToSave.provider) {
        switch (profileToSave.interfaceType) {
          case 'transformers':
            profileToSave.provider = profileToSave.transformers?.model || 'bge-m3'
            break
          case 'openaiCompatible':
            profileToSave.provider = profileToSave.openaiCompatible?.model || ''
            break
          case 'anthropic':
            profileToSave.provider = profileToSave.anthropic?.model || ''
            break
        }
      }

      try {
        if (apiKey) {
          if (!window.electronAPI?.aiSecrets) throw new Error('当前环境不支持安全保存 API 密钥')
          await window.electronAPI.aiSecrets.set(profileId, apiKey)
        }
        profileToSave.id = profileId
        if (profileToSave.openai) profileToSave.openai.apiKey = ''
        if (profileToSave.openaiCompatible) profileToSave.openaiCompatible.apiKey = ''
        if (profileToSave.anthropic) profileToSave.anthropic.apiKey = ''
        if (profileToSave.azureOpenai) profileToSave.azureOpenai.apiKey = ''
        profileToSave.apiKey = ''
        if (isEditing.value && profileToSave.id) {
          updateProfile(profileToSave.id, profileToSave)
          toast.success('AI配置已更新')
        } else {
          addProfile(profileToSave)
          toast.success('新的AI配置已添加')
        }
        existingSecret.value = Boolean(apiKey || existingSecret.value)
        dialogVisible.value = false
      } catch (error) {
        console.error('保存配置失败:', error)
        toast.error('保存配置失败，请重试')
      }
  } else {
    toast.error('请填写所有必填字段')
  }
}



function toggleProfileStatus(profile: AiProfile) {
  try {
    // 检查是否为当前使用的配置
    if (profile.id === currentChatProfileId.value ||
        profile.id === currentAutocompleteProfileId.value ||
        profile.id === currentEmbeddingProfileId.value) {
      toast.warning('无法禁用当前正在使用的配置')
      return
    }

    const newStatus = profile.status === 'enabled' ? 'disabled' : 'enabled'

    // 更新配置状态
    updateProfile(profile.id, {
      ...profile,
      status: newStatus
    })

    // 提供用户反馈
    toast.success(`配置已${newStatus === 'enabled' ? '启用' : '禁用'}`)

    // 如果禁用了配置，需要检查是否需要切换当前使用的配置
    if (newStatus === 'disabled') {
      // 根据配置类型查找第一个可用的配置
      const availableProfile = aiProfiles.value.find(p =>
        p.type === profile.type &&
        p.status === 'enabled' &&
        p.id !== profile.id &&
        !p.legacyUnsupported
      )

      // 如果找到可用配置，则自动切换
      if (availableProfile) {
        if (profile.type === 'chat') {
          setCurrentChatProfile(availableProfile.id)
        } else if (profile.type === 'autocomplete') {
          setCurrentAutocompleteProfile(availableProfile.id)
        } else if (profile.type === 'embedding') {
          setCurrentEmbeddingProfile(availableProfile.id)
        }
        toast.info('已自动切换到其他可用配置')
      }
    }
  } catch (error) {
    console.error('更新配置状态失败:', error)
    toast.error('操作失败，请重试')
  }
}

const setCurrentChatProfileWrapper = (id: string) => {
  const profile = aiProfiles.value.find(p => p.id === id && p.type === 'chat')
  if (!profile || profile.status !== 'enabled' || profile.legacyUnsupported) {
    toast.warning('无法选择禁用的Chat配置文件')
    return
  }

  setCurrentChatProfile(id)
  toast.success('当前使用的ChatAI配置已更新')
}

function getLabel(key: string) {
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
    response_format: 'JSON输出',
    stop: '停止词',
    stream: '流式输出',
    status: '状态',
  }
  return labels[key as keyof typeof labels] || key
}

function handleSizeChange(val: number) {
  pageSize.value = val
  currentPage.value = 1
}

function handleCurrentChange(val: number) {
  currentPage.value = val
}

function updateTableHeight() {
  tableMaxHeight.value = 'calc(100vh - 180px)'
}

onMounted(() => {
  updateTableHeight()
  window.addEventListener('resize', updateTableHeight)
})

onUnmounted(() => {
  window.removeEventListener('resize', updateTableHeight)
})

const setCurrentAutocompleteProfileWrapper = (id: string) => {
  const profile = aiProfiles.value.find(p => p.id === id && p.type === 'autocomplete')
  if (!profile || profile.status !== 'enabled' || profile.legacyUnsupported) {
    toast.warning('无法选择禁用的Autocomplete配置文件')
    return
  }

  setCurrentAutocompleteProfile(id)
  toast.success('当前使用的Autocomplete AI配置已更新')
}

const setCurrentEmbeddingProfileWrapper = (id: string) => {
  const profile = aiProfiles.value.find(p => p.id === id && p.type === 'embedding')
  if (!profile || profile.status !== 'enabled' || profile.legacyUnsupported) {
    toast.warning('无法选择禁用的Embedding配置文件')
    return
  }

  setCurrentEmbeddingProfile(id)
  toast.success('当前使用的Embedding AI配置已更新')
}

function getModelName(profile: AiProfile | null | undefined) {
  if (!profile) return '未设置'

  switch (profile.interfaceType) {
    case 'openaiCompatible':
      return profile.openaiCompatible?.model || '未设置'
    case 'anthropic':
      return profile.anthropic?.model || '未设置'
    case 'transformers':
      return profile.transformers?.model || 'bge-m3'
    default:
      return '未设置'
  }
}

watch(() => dialogVisible.value, (newVal) => {
  if (!newVal) {
    profileForm.value?.resetFields()
  }
})

function getDialogTitle() {
  const action = isEditing.value ? '编辑' : '添加'
  const type = currentProfile.value.type || ''

  let typeText = ''
  switch (type) {
    case 'chat':
      typeText = '聊天'
      break
    case 'embedding':
      typeText = 'Embedding'
      break
    case 'autocomplete':
      typeText = 'Autocomplete'
      break
    default:
      typeText = ''
  }

  return `${action}${typeText}接口配置`
}

const showOptionalSection = ref(true)

const toggleOptionalSection = () => {
  showOptionalSection.value = !showOptionalSection.value
}

// 添加新的响应式变量
const stopWordInputVisible = ref(false)
const stopWordInputValue = ref('')
const stopWordInputRef = ref<InputInstance | null>(null)

// 添加新的方法
const handleStopWordRemove = (tag: string) => {
  currentProfile.value.modelOptions.stop = currentProfile.value.modelOptions.stop.filter(t => t !== tag)
}

const showStopWordInput = () => {
  stopWordInputVisible.value = true
  nextTick(() => {
    stopWordInputRef.value?.focus()
  })
}

const handleStopWordInputConfirm = () => {
  if (stopWordInputValue.value) {
    if (!currentProfile.value.modelOptions.stop) {
      currentProfile.value.modelOptions.stop = []
    }
    if (!currentProfile.value.modelOptions.stop.includes(stopWordInputValue.value)) {
      currentProfile.value.modelOptions.stop.push(stopWordInputValue.value)
    }
  }
  stopWordInputVisible.value = false
  stopWordInputValue.value = ''
}
</script>

<style scoped>
.ai-settings {
  padding-left: 12px;
  padding-right: 12px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif;
  color: var(--foreground);
}

.search-and-add {
  display: flex;
  justify-content: flex-start;
  align-items: center;
  margin: 8px 0;
  gap: 8px;
}

.search-input {
  flex-grow: 1;
}

.add-icon-button {
  flex-shrink: 0;
}

:deep(.el-table) {
  font-size: var(--app-text-sm);
}

:deep(.el-table td) {
  padding: 4px 0;
}

:deep(.el-table th) {
  padding: 6px 0;
}

.action-button {
  margin: 0 2px;
  padding: 2px 6px;
  font-size: var(--app-text-xs);
}

:deep(.el-pagination) {
  font-size: var(--app-text-sm);
}

:deep(.el-tag) {
  height: 22px;
  line-height: 20px;
  font-size: var(--app-text-xs);
}

:deep(.el-radio) {
  margin-right: 0;
  font-size: var(--app-text-sm);
}

:deep(.el-radio__label) {
  padding-left: 6px;
}

:deep(.el-form-item) {
  margin-bottom: 14px;
}

:deep(.el-form-item__label) {
  font-size: var(--app-text-sm);
  padding-right: 8px;
}

.el-table {
  margin-bottom: 20px;
  border: 1px solid var(--foreground-10);
  border-radius: 3px;
}

.pagination-container {
  display: flex;
  justify-content: center;
}

:deep(.el-table__header) {
  font-weight: 600;
}

:deep(.el-table__row) {
  cursor: pointer;
  transition: background-color 0.3s;
}

:deep(.el-table__row:hover) {
  background-color: var(--foreground-3);
}

.action-buttons {
  display: flex;
  justify-content: flex-start;
  align-items: center;
}

.action-button {
  margin: 0 4px;
  padding: 4px 8px;
  font-size: var(--app-text-xs);
  border-radius: 3px;
  transition: all 0.2s ease;
  background-color: var(--background);
  border: 1px solid var(--foreground-10);
  color: var(--foreground);
}

.action-button:hover {
  background-color: var(--foreground-3);
}

:deep(.el-button.is-disabled) {
  opacity: 0.5;
  cursor: not-allowed;
  background-color: var(--foreground-3);
  border-color: var(--foreground-10);
  color: var(--foreground-muted);
}

:deep(.el-button.is-disabled:hover) {
  background-color: var(--foreground-3);
  border-color: var(--foreground-10);
  color: var(--foreground-muted);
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
  background-color: var(--background);
  font-weight: bold;
  color: var(--foreground);
}

:deep(.el-table td) {
  color: var(--foreground);
}

:deep(.el-table--striped .el-table__body tr.el-table__row--striped td) {
  background-color: var(--foreground-2);
}

/* Plus new styles */
.radio-wrapper {
  display: flex;
  align-items: center;
  gap: 8px;
}

.download-progress {
  margin-right: 8px;
}

/* 更新标签页样式 */
:deep(.el-tabs__header) {
  margin-bottom: 16px;
  border-bottom: 1px solid var(--border);
}

:deep(.el-tabs__nav-wrap::after) {
  display: none;
}

:deep(.el-tabs__item) {
  font-size: var(--app-text-sm);
  color: var(--foreground-60);
  padding: 0 16px;
  height: 36px;
  line-height: 36px;
  transition: all 0.2s ease;
}

:deep(.el-tabs__item:hover) {
  color: var(--foreground);
}

:deep(.el-tabs__item.is-active) {
  color: var(--foreground);
  font-weight: 500;
}

:deep(.el-tabs__active-bar) {
  background-color: var(--foreground);
  height: 2px;
}

/* 更新表格式 */
:deep(.el-table) {
  --el-table-border-color: var(--border);
  --el-table-header-bg-color: var(--foreground-3);
  border-radius: 6px;
  overflow: hidden;
}

:deep(.el-table th.el-table__cell) {
  background-color: var(--el-table-header-bg-color);
  border-bottom: 1px solid var(--el-table-border-color);
  font-weight: 500;
  color: var(--foreground);
  padding: 8px 0;
}

:deep(.el-table td.el-table__cell) {
  border-bottom: 1px solid var(--el-table-border-color);
  padding: 8px 0;
}

/* 更新按钮样式 */
.action-button {
  height: 28px;
  padding: 0 12px;
  border-radius: 4px;
  font-size: var(--app-text-sm);
  border: 1px solid var(--foreground-20);
  transition: all 0.2s ease;
}

.action-button:hover {
  background-color: var(--foreground-3);
  border-color: var(--foreground-subtle);
}

.edit-button {
  color: var(--accent);
  border-color: var(--accent);
}

.edit-button:hover {
  background-color: color-mix(in oklab, var(--accent) 6%, var(--background));
  border-color: var(--accent);
}

.delete-button {
  color: var(--destructive);
  border-color: var(--destructive);
}

.delete-button:hover {
  background-color: color-mix(in oklab, var(--destructive) 6%, var(--background));
  border-color: var(--destructive);
}

/* 更新搜索框和添加按钮样式 */
.search-and-add {
  margin-bottom: 16px;
}

:deep(.el-input__wrapper) {
  margin-right: 3px;
  border-radius: 6px;
  box-shadow: 0 0 0 1px var(--foreground-20);
}

:deep(.el-input__wrapper:hover) {
  box-shadow: 0 0 0 1px var(--foreground-30);
}

:deep(.el-input__wrapper.is-focus) {
  box-shadow: 0 0 0 2px var(--foreground-20);
}

.add-icon-button {
  width: 36px;
  height: 36px;
  border-radius: 6px;
}

/* 更新分页器样式 */
:deep(.el-pagination) {
  justify-content: flex-end;
  padding: 16px 0;
}

:deep(.el-pagination .el-pagination__total,
      .el-pagination .el-pagination__sizes,
      .el-pagination .el-pagination__jump) {
  margin-right: 16px;
}

:deep(.el-pagination .el-select .el-input) {
  width: 110px;
}

/* 空状态样式优化 */
:deep(.el-empty) {
  padding: 40px 0;
}

:deep(.el-empty__description) {
  margin-top: 16px;
  color: var(--foreground-60);
}

/* Radio按钮样式优化 */
:deep(.el-radio__inner) {
  border-color: var(--foreground-subtle);
}

:deep(.el-radio__input.is-checked .el-radio__inner) {
  border-color: var(--foreground);
  background: var(--foreground);
}

:deep(.el-radio__label) {
  color: var(--foreground);
}

/* 添加单选按钮组样式 */
:deep(.el-radio-group) {
  display: flex;
  flex-wrap: wrap;  /* 允许按钮换行 */
  gap: 16px;
}

:deep(.el-radio) {
  margin-right: 0;
  margin-bottom: 8px;  /* 添垂直间距 */
}

:deep(.el-radio__label) {
  color: var(--foreground);
}

.required-section,
.optional-section {
  margin-bottom: 24px;
  padding: 16px;
  border-radius: 8px;
  background-color: var(--background);
}

.required-section {
  border: 1px solid var(--foreground-20);
}

.optional-section {
  border: 1px dashed var(--foreground-20);
}

.section-title {
  font-size: var(--app-text-sm);
  font-weight: 500;
  color: var(--foreground);
  margin-bottom: 16px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
  cursor: pointer;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.toggle-icon {
  transition: transform 0.3s ease;
}

.toggle-icon.is-expanded {
  transform: rotate(180deg);
}

.optional-content {
  transition: all 0.3s ease;
}

/* 更新表单项样式 */
:deep(.el-form-item.is-required .el-form-item__label::before) {
  color: var(--destructive);
}

:deep(.el-form-item.is-required) {
  margin-bottom: 20px;
}

/* 添加必填项视觉提示 */
.required-section :deep(.el-form-item.is-required) .el-form-item__label::after {
  content: " (必填)";
  color: var(--destructive);
  font-size: var(--app-text-xs);
}

/* 添加新的样式 */
.slider-with-value {
  display: flex;
  align-items: center;
  width: 100%;
}

.slider-container {
  flex: 1;
  margin-right: 12px;
  min-width: 150px; /* 确保滑块有最小宽度 */
}

.value-display {
  min-width: 45px;
  padding: 2px 8px;
  background-color: var(--foreground-3);
  border-radius: 4px;
  font-size: var(--app-text-xs);
  color: var(--foreground-60);
  text-align: center;
  flex-shrink: 0; /* 防止数值显示被压缩 */
}

/* 确保滑块在小屏幕上也能正常显示 */
@media screen and (max-width: 768px) {
  .slider-container {
    min-width: 100px;
  }
}

/* 优两布局的样式 */
:deep(.el-form-item) {
  margin-bottom: 20px;
}

:deep(.el-row) {
  margin-left: 0 !important;
  margin-right: 0 !important;
}

:deep(.el-col) {
  padding-left: 12px !important;
  padding-right: 12px !important;
}

.form-item-tip {
  font-size: var(--app-text-xs);
  color: var(--foreground-60);
  margin-top: 4px;
  line-height: 1.4;
  padding-left: 2px;
}

/* 优化表单项间距 */
:deep(.el-form-item) {
  margin-bottom: 24px;  /* 增加表单项之间的间距 */
}

/* 优化滑块组件的布局 */
.slider-with-value {
  margin-bottom: 2px;  /* 为提示文字留出空间 */
}

/* 可选配置区域的样优化 */
.optional-section {
  background-color: var(--foreground-2);  /* 轻微的背景色区分 */
  padding: 20px;
  border-radius: 8px;
}

/* 响应式布局优化 */
@media screen and (max-width: 768px) {
  .el-row {
    display: block;
  }

  .el-col {
    width: 100% !important;
    margin-bottom: 16px;
  }
}

/* 添加新的样式 */
.stop-word-tag {
  margin-right: 8px;
}

.stop-word-input {
  width: 90px;
  margin-right: 8px;
  vertical-align: bottom;
}

.button-new-tag {
  height: 28px;
  padding: 0 8px;
}

/* 更新 form-item-tip 的样式 */
:deep(.el-form-item) {
  position: relative;  /* 为绝对定位提供参考 */
  padding-bottom: 20px;  /* 为提示文字预留空间 */
  margin-bottom: 24px;
}

:deep(.el-form-item__content) {
  position: relative;  /* 为提示文字提供定位参考 */
}

.form-item-tip {
  position: absolute;
  left: 0;
  bottom: -20px;  /* 向下偏移以显示在内容下方 */
  font-size: var(--app-text-xs);
  color: var(--foreground-60);
  line-height: 1.4;
  padding-left: 2px;
  width: 100%;  /* 确保提示文字占满宽度 */
}

/* 调整滑块组件的布局 */
.slider-with-value {
  margin-bottom: 0;  /* 移除之前的底部间距 */
}
</style>
