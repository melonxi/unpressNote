<template>
  <div class="sidebar-tags">
    <el-input
      v-model="newTagName"
      placeholder="Add new tag"
      @keyup.enter="addNewTag"
      size="small"
    >
      <template #append>
        <el-button @click="addNewTag" size="small">Add</el-button>
      </template>
    </el-input>
    <div class="tag-list" v-if="tagStore.tags.length > 0">
      <el-tag
        v-for="tag in tagStore.tags"
        :key="tag.id"
        :closable="true"
        :disable-transitions="false"
        @close="deleteTag(tag.id)"
        @click="startEditing(tag)"
        size="small"
        effect="plain"
      >
        <el-input
          v-if="tag.isEditing"
          v-model="tag.name"
          size="small"
          @blur="updateTag(tag)"
          @keyup.enter="updateTag(tag)"
        />
        <span v-else>{{ tag.name }}</span>
      </el-tag>
    </div>
    <div v-else class="empty-state">No Tag</div>
  </div>
</template>

<script setup>
import { ref, onMounted } from 'vue';
import { useTagStore } from '@/store/tagStore';
import { ElMessage } from 'element-plus';
import { storeToRefs } from 'pinia';

const tagStore = useTagStore();
const { tags } = storeToRefs(tagStore);
const newTagName = ref('');

onMounted(async () => {
  await tagStore.fetchTags();
  console.log('Fetched tags:', tagStore.tags);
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

const startEditing = (tag) => {
  tag.isEditing = true;
  // 使用 nextTick 确保输入框在下一个 DOM 更新周期后获得焦点
  nextTick(() => {
    const input = document.querySelector('.el-tag .el-input__inner');
    if (input) input.focus();
  });
};

const updateTag = async (tag) => {
  try {
    await tagStore.updateTag(tag);
    tag.isEditing = false;
    ElMessage.success('Tag updated successfully');
  } catch (error) {
    ElMessage.error('Failed to update tag');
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
</script>

<style scoped>
.sidebar-tags {
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  height: 100%; // 添加这一行
}

.tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  flex: 1; // 添加这一行
  overflow-y: auto; // 添加这一行
}

.el-tag {
  cursor: pointer;
}

.el-tag .el-input {
  width: 70px;
}

.el-input {
  margin-bottom: 5px;
}

.empty-state {
  display: flex;
  justify-content: center;
  align-items: center;
  flex: 1; // 修改这一行
  color: var(--el-text-color-secondary);
  font-size: 14px;
}
</style>
