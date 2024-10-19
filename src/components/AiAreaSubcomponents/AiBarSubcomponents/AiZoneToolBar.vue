<template>
  <div class="toolbar ai-zone-toolbar">
    <div class="left-group">
      <el-tooltip :content="showAiHistory ? '隐藏聊天历史' : '显示聊天历史'" placement="bottom">
        <el-button 
          @click="toggleAiHistory" 
          :class="{ 'is-active': showAiHistory }"
          circle
        >
          <expand-left v-if="showAiHistory" theme="outline" size="18" :strokeWidth="3"/>
          <expand-right v-else theme="outline" size="18" :strokeWidth="3"/>
        </el-button>
      </el-tooltip>
    </div>
    <div class="middle-group">
      <el-select
        v-if="hasChatProfiles"
        v-model="currentProfileId"
        placeholder="选择配置文件"
      >
        <el-option
          v-for="profile in chatProfiles"
          :key="profile.id"
          :label="getProfileLabel(profile)"
          :value="profile.id"
        />
      </el-select>
      <span v-else>没有可用的聊天配置文件</span>
    </div>
    <div class="right-group">
      <el-dropdown @command="handleVectorCommand">
        <el-button type="primary" circle>
          <data-all theme="outline" size="18" fill="#fff" :strokeWidth="3"/>
        </el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="current" :disabled="!currentNoteId">为当前文档生成向量</el-dropdown-item>
            <el-dropdown-item command="all">为所有文档生成向量</el-dropdown-item>
            <el-dropdown-item command="update" :disabled="!currentNoteId">更新当前文档向量</el-dropdown-item>
            <el-dropdown-item command="remove" :disabled="!currentNoteId">删除当前文档向量</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>
  </div>
</template>

<script setup>
import { inject, computed } from 'vue'
import { DataAll, ExpandLeft, ExpandRight } from '@icon-park/vue-next'
import { useSettingsStore } from '@/store/settingsStore'
import { useNoteStore } from '@/store/noteStore'
import { useRagStore } from '@/store/ragStore'
import { useGlobalStore } from '@/store/globalStore'
import { storeToRefs } from 'pinia'
import { ElMessage } from 'element-plus'

const showAiHistory = inject('showAiHistory')
const toggleAiHistory = inject('toggleAiHistory')

const settingsStore = useSettingsStore()
const noteStore = useNoteStore()
const ragStore = useRagStore()
const globalStore = useGlobalStore()
const { aiProfiles } = storeToRefs(settingsStore)

const chatProfiles = computed(() => {
  return aiProfiles.value.filter(profile => 
    profile.status === 'enabled' && profile.type === 'chat'
  )
})

const currentProfileId = computed({
  get: () => settingsStore.currentProfileId,
  set: (id) => {
    const profile = chatProfiles.value.find(p => p.id === id)
    if (profile) {
      settingsStore.setCurrentProfile(id)
    } else {
      console.warn('Attempted to set a disabled or invalid profile')
    }
  }
})

const hasChatProfiles = computed(() => chatProfiles.value.length > 0)

function getProfileLabel(profile) {
  if (profile.interfaceType === 'ollama') {
    return profile.ollama.model
  }
  return profile.model
}

const currentNoteId = computed(() => noteStore.currentNoteId)

const handleVectorCommand = async (command) => {
  try {
    await globalStore.initializeVectorStores();
    
    switch (command) {
      case 'current':
        await generateVectorForCurrentNote();
        break;
      case 'all':
        await generateVectorForAllNotes();
        break;
      case 'update':
        await updateVectorForCurrentNote();
        break;
      case 'remove':
        await removeVectorForCurrentNote();
        break;
    }
  } catch (error) {
    ElMessage.error(`操作失败: ${error.message}`);
  }
}

const generateVectorForCurrentNote = async () => {
  if (currentNoteId.value) {
    await ragStore.addDocumentToVectorStore(currentNoteId.value);
    ElMessage.success('当前文档的向量已生成并添加到数据库');
  } else {
    ElMessage.warning('请先选择一个文档');
  }
}

const generateVectorForAllNotes = async () => {
  console.log('开始串行生成所有文档的向量');
  const noteIds = Object.keys(noteStore.noteTreeMap);
  for (const noteId of noteIds) {
    await ragStore.addDocumentToVectorStore(noteId);
  }
  ElMessage.success('所有文档的向量已生成并添加到数据库');
}

const updateVectorForCurrentNote = async () => {
  if (currentNoteId.value) {
    await ragStore.updateDocumentInVectorStore(currentNoteId.value);
    ElMessage.success('当前文档的向量已更新');
  } else {
    ElMessage.warning('请先选择一个文档');
  }
}

const removeVectorForCurrentNote = async () => {
  if (currentNoteId.value) {
    await ragStore.removeDocumentFromVectorStore(currentNoteId.value);
    ElMessage.success('当前文档的向量已删除');
  } else {
    ElMessage.warning('请先选择一个文档');
  }
}
</script>

<style scoped>
.ai-zone-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  height: 100%;
  padding: 0 10px;
}

.left-group,
.middle-group,
.right-group {
  display: flex;
  align-items: center;
}

.left-group {
  flex-grow: 1;
  margin-right: 10px;
}

.middle-group {
  flex-grow: 2;
  justify-content: center;
}

.right-group {
  flex-shrink: 0;
}

.el-dropdown-link {
  cursor: pointer;
  display: flex;
  align-items: center;
}

.right-group .el-button {
  padding: 8px;
}
</style>
