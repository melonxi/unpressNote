<template>
  <div class="sidebar-tags">
    <div class="tags-header">
      <el-input
        v-if="selectedTags.length === 0"
        v-model="newTagName"
        placeholder="Add new tag"
        @keyup.enter="addNewTag"
        size="small"
      >
        <template #prepend>
          <div class="square-prepend" v-if="tagStore.tags.length > 0">
            <el-checkbox
              v-model="selectAll"
              @change="handleSelectAllChange"
              :indeterminate="isIndeterminate"
            />
          </div>
        </template>
        <template #append>
          <div class="square-append">
            <el-button @click="addNewTag" size="small">
              <el-icon><Plus /></el-icon>
            </el-button>
          </div>
        </template>
      </el-input>

      <el-input
        v-else
        :model-value="selectedTags.length + ' selected'"
        size="small"
        readonly
      >
        <template #prepend>
          <div class="square-prepend">
            <el-checkbox
              v-model="selectAll"
              @change="handleSelectAllChange"
              :indeterminate="isIndeterminate"
            />
          </div>
        </template>
        <template #append>
          <div class="square-append">
            <el-button 
              type="danger"
              size="small"
              @click="confirmBatchDelete"
            >
              <el-icon><Delete /></el-icon>
            </el-button>
          </div>
        </template>
      </el-input>
    </div>

    <div class="tag-container">
      <div v-if="tagStore.tags.length > 0" class="tag-list">
        <el-tag
          v-for="tag in tagStore.tags"
          :key="tag.id"
          :disable-transitions="false"
          size="small"
          effect="plain"
          :class="{ 'tag-selected': selectedTags.includes(tag.id) }"
          @click="toggleTagSelection(tag.id)"
        >
          <span>{{ tag.name }}</span>
          <el-icon class="delete-icon" @click.stop="deleteTag(tag.id)"><Delete /></el-icon>
        </el-tag>
      </div>
      <div v-else class="empty-state">
        <el-icon><TagOne theme="outline" /></el-icon>
        <span>没有标签</span>
      </div>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, computed } from 'vue';
import { useTagStore } from '@/store/tagStore';
import { ElMessage, ElMessageBox } from 'element-plus';
import { storeToRefs } from 'pinia';
import { Delete, Plus } from '@element-plus/icons-vue';
import { TagOne } from '@icon-park/vue-next';

const tagStore = useTagStore();
const { tags } = storeToRefs(tagStore);
const newTagName = ref('');
const selectedTags = ref([]);
const selectAll = ref(false);
const isIndeterminate = computed(() => {
  return selectedTags.value.length > 0 && selectedTags.value.length < tagStore.tags.length;
});

onMounted(async () => {
  await tagStore.fetchTags();
});

const addNewTag = async () => {
  if (newTagName.value.trim()) {
    try {
      await tagStore.addTag({ name: newTagName.value.trim() });
      newTagName.value = '';
      ElMessage.success('Tag added successfully');
    } catch (error) {
      ElMessage.error('Failed to add tag');
    }
  }
};

const deleteTag = async (tagId) => {
  try {
    await tagStore.deleteTag(tagId);
    ElMessage.success('Tag deleted successfully');
  } catch (error) {
    ElMessage.error('Failed to delete tag');
  }
};

const toggleTagSelection = (tagId) => {
  const index = selectedTags.value.indexOf(tagId);
  if (index === -1) {
    selectedTags.value.push(tagId);
  } else {
    selectedTags.value.splice(index, 1);
  }
};

const batchDeleteSelectedTags = async () => {
  try {
    await tagStore.batchDeleteTags(selectedTags.value);
    selectedTags.value = [];
    ElMessage.success('Tags deleted successfully');
  } catch (error) {
    ElMessage.error('Failed to delete tags');
  }
};

const handleSelectAllChange = (val) => {
  selectedTags.value = val ? tagStore.tags.map(tag => tag.id) : [];
};

const confirmBatchDelete = () => {
  ElMessageBox.confirm(
    `Are you sure you want to delete ${selectedTags.value.length} tags?`,
    'Warning',
    {
      confirmButtonText: 'Delete',
      cancelButtonText: 'Cancel',
      type: 'warning',
    }
  )
    .then(() => {
      batchDeleteSelectedTags();
    })
    .catch(() => {
      // User cancelled the operation
    });
};
</script>

<style scoped>
.sidebar-tags {
  display: flex;
  flex-direction: column;
  height: 100%;
}

.tags-header {
  padding-left: 16px;
  padding-right: 16px;
}

.tag-container {
  flex: 1;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  padding-top: 8px;
  padding-bottom: 8px;
  padding-left: 16px;
  padding-right: 16px;
}

.tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: flex-start;
  align-content: flex-start;
}

.el-tag {
  margin-bottom: 0;
}

.el-input {
  margin-bottom: 5px;
}

.empty-state {
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  flex: 1;
  color: var(--el-text-color-secondary);
  font-size: 14px;
  height: 100%;
}

.empty-state .el-icon {
  font-size: 32px;
  margin-bottom: 8px;
}

.delete-icon {
  margin-left: 5px;
  cursor: pointer;
  color: var(--el-text-color-secondary);
}

.delete-icon:hover {
  color: var(--el-color-danger);
}

.tag-selected {
  background-color: var(--el-color-danger-light-9);
  border-color: var(--el-color-danger);
  color: var(--el-color-danger);
}



.tags-header :deep(.el-input-group__prepend) {
  padding: 0 8px;
  background-color: var(--el-fill-color-blank);
}

.tags-header :deep(.el-input-group__append) {
  padding: 0;
  display: flex;
}

.tags-header :deep(.el-input-group__append .el-button) {
  border: none;
  border-radius: 0;
  margin: 0;
}

.tags-header :deep(.el-input-group__append .el-button:not(:last-child)) {
  border-right: 1px solid var(--el-border-color);
}

.selection-mode {
  display: flex;
  align-items: center;
  padding: 5px 11px;
  background-color: var(--el-fill-color-blank);
  border: 1px solid var(--el-border-color);
  border-radius: 4px;
}

.selected-count {
  flex: 1;
  margin: 0 10px;
  color: var(--el-text-color-secondary);
  font-size: 14px;
}

.selection-mode .el-button {
  padding: 5px 12px;
}

.square-prepend,
.square-append {
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.tags-header :deep(.el-input-group__prepend),
.tags-header :deep(.el-input-group__append) {
  padding: 0;
  background-color: var(--el-fill-color-blank);
}

.tags-header :deep(.el-input__wrapper) {
  padding: 0 11px;
}

.tags-header :deep(.el-input-group__append .el-button),
.tags-header :deep(.el-input-group__prepend .el-button) {
  border: none;
  height: 32px;
  width: 32px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

.tags-header :deep(.el-checkbox) {
  height: 32px;
  width: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 0;
}

.tag-selected {
  background-color: var(--el-color-danger-light-9);
  border-color: var(--el-color-danger);
  color: var(--el-color-danger);
}
</style>
