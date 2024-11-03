<template>
  <div>
    <div class="sidebar-toolbar">
      <div class="button-group">
        <template v-if="!noteStore.isSelectionMode && !isManagementMode">
          <el-tooltip :content="noteStore.isSelectionMode ? '退出选择模式' : '进入选择模式'" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="noteStore.toggleSelectionMode" circle>
              <Check theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="新建笔记" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="createRootNote" circle>
              <Newlybuild theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="同步笔记" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="syncNotes" circle>
              <Sync theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="管理" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="toggleManagement" circle>
              <AllApplication theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="设置" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="goToSettings" circle>
              <Setting theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="导入" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="showImportDialog" circle>
              <BringForward theme="outline" />
            </el-button>
          </el-tooltip>
        </template>
        <template v-else-if="isManagementMode">
          <el-tooltip content="垃圾箱" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="changeManagementView('trash')" circle :class="{ 'is-active': currentManagementView === 'trash' }">
              <RecycleBin theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="收藏夹" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="changeManagementView('favorites')" circle :class="{ 'is-active': currentManagementView === 'favorites' }">
              <FolderFocus theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="标签" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="changeManagementView('tags')" circle :class="{ 'is-active': currentManagementView === 'tags' }">
              <TagOne theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="关闭管理" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="toggleManagement" circle>
              <Close theme="outline" />
            </el-button>
          </el-tooltip>
        </template>
        <template v-else>
          <el-tooltip :content="isAllSelected ? '取消全选' : '全选'" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="toggleSelectAll" circle :class="{ 'is-active': isAllSelected }">
              <FullSelection theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="移动到垃圾箱" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="batchMoveToTrash" circle>
              <DeleteFour theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="取消选择" placement="bottom" :hide-after="0" :show-after="100" :show-arrow="false">
            <el-button @click="noteStore.toggleSelectionMode" circle>
              <Close theme="outline" />
            </el-button>
          </el-tooltip>
        </template>
      </div>
    </div>
    <ImportView ref="importView" />
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { Check, Newlybuild, Sync, AllApplication, Setting, FullSelection, DeleteFour, Close, RecycleBin, FolderFocus, TagOne, BringForward } from '@icon-park/vue-next'
import { useNoteStore, useSyncStore } from '@/store'
import { computed } from 'vue'
import { ElMessageBox, ElMessage } from 'element-plus'
import { useRouter } from 'vue-router'
import ImportView from '@/components/ImportSubcomponents/ImportView.vue'

const noteStore = useNoteStore() 
const syncStore = useSyncStore()
const router = useRouter()

const props = defineProps({
  isManagementMode: Boolean,
  currentManagementView: String,
})

const emit = defineEmits(['toggle-management', 'change-management-view'])

const hasSelectedNotes = computed(() => noteStore.selectedNotes.length > 0)

const createRootNote = async () => {
  try {
    const newNoteId = await noteStore.createNote('0',"根笔记") 
    noteStore.openNoteById(newNoteId)
    router.push(`/note/${newNoteId}`)
  } catch (error) {
    console.error('Failed to create new note:', error)
  }
}

const syncNotes = async () => {
  try {
    await syncStore.syncWithBackend()
    ElMessage.success('笔记同步成功')
  } catch (error) {
    console.error('Failed to sync notes:', error)
    ElMessage.error('笔记同步失败')
  }
}

const goToSettings = () => {
  router.push('/settings')
}

const toggleManagement = () => {
  emit('toggle-management')
}

const batchMoveToTrash = async () => {
  try {
    await ElMessageBox.confirm(
      `确定要将选中的 ${noteStore.selectedNotes.length} 个笔记移动到垃圾箱吗？`,
      '警告',
      {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        type: 'warning',
      }
    )
    await noteStore.batchMoveToTrash(noteStore.selectedNotes)
    noteStore.setSelectedNotes([])
    noteStore.toggleSelectionMode()
    ElMessage.success('选中的笔记已移动到垃圾箱')
  } catch (error) {
    if (error !== 'cancel') {
      console.error('Failed to move notes to trash:', error)
      ElMessage.error('移动笔记到垃圾箱失败')
    }
  }
}

const isAllSelected = computed(() => {
  const allNoteIds = getAllNoteIds(noteStore.treeData);
  const selectedNotes = new Set(noteStore.selectedNotes);
  return allNoteIds.length > 0 && allNoteIds.every(id => selectedNotes.has(id));
});

const getAllNoteIds = (notes) => {
  let ids = [];
  notes.forEach(note => {
    ids.push(note.id);
    if (note.children && note.children.length > 0) {
      ids = ids.concat(getAllNoteIds(note.children));
    }
  });
  return ids;
};

const toggleSelectAll = () => {
  if (isAllSelected.value) {
    noteStore.setSelectedNotes([]);
    ElMessage.success('已取消全选');
  } else {
    const allNoteIds = getAllNoteIds(noteStore.treeData);
    noteStore.setSelectedNotes(allNoteIds);
    ElMessage.success('已全选所有笔记');
  }
};

const changeManagementView = (view) => {
  emit('change-management-view', view)
}

const importView = ref(null)

const showImportDialog = () => {
  importView.value.showDialog()
}
</script>

<style scoped>
.sidebar-toolbar {
  padding: 0 16px;
  height: 100%;
  width: 100%;
  display: flex;
  align-items: center;
}

.button-group {
  display: flex;
  justify-content: space-evenly;
  width: 100%;
}

.button-group :deep(.el-button.is-active) {
  color: var(--el-color-primary);
  background-color: var(--el-color-primary-light-9);
}
</style>
