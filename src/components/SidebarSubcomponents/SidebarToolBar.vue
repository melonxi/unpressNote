<template>
  <div>
    <div class="sidebar-toolbar">
      <div class="button-group">
        <template v-if="!noteStore.isSelectionMode && !isManagementMode">
          <el-tooltip :content="noteStore.isSelectionMode ? '退出选择模式' : '进入选择模式'" placement="bottom">
            <el-button @click="noteStore.toggleSelectionMode" circle>
              <Check theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="新建笔记" placement="bottom">
            <el-button @click="createNewNote" circle>
              <Newlybuild theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="同步笔记" placement="bottom">
            <el-button @click="syncNotes" circle>
              <Sync theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="管理" placement="bottom">
            <el-button @click="toggleManagement" circle>
              <AllApplication theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="设置" placement="bottom">
            <el-button @click="goToSettings" circle>
              <Setting theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="导入" placement="bottom">
            <el-button @click="showImportDialog" circle>
              <BringForward theme="outline" />
            </el-button>
          </el-tooltip>
        </template>
        <template v-else-if="isManagementMode">
          <el-tooltip content="垃圾箱" placement="bottom">
            <el-button @click="changeManagementView('trash')" circle :class="{ 'is-active': currentManagementView === 'trash' }">
              <RecycleBin theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="收藏夹" placement="bottom">
            <el-button @click="changeManagementView('favorites')" circle :class="{ 'is-active': currentManagementView === 'favorites' }">
              <FolderFocus theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="标签" placement="bottom">
            <el-button @click="changeManagementView('tags')" circle :class="{ 'is-active': currentManagementView === 'tags' }">
              <TagOne theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="关闭管理" placement="bottom">
            <el-button @click="toggleManagement" circle>
              <Close theme="outline" />
            </el-button>
          </el-tooltip>
        </template>
        <template v-else>
          <el-tooltip content="全选" placement="bottom">
            <el-button @click="selectAll" circle>
              <FullSelection theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="移动到垃圾箱" placement="bottom">
            <el-button @click="batchMoveToTrash" circle>
              <DeleteFour theme="outline" />
            </el-button>
          </el-tooltip>
          <el-tooltip content="取消选择" placement="bottom">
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

const createNewNote = () => {
  try {
    const newNoteId = noteStore.createNote('0') // '0' 作为根笔记的 ID
    ElMessage.success('根笔记创建成功')
    noteStore.openNoteById(newNoteId)
    router.push(`/note/${newNoteId}`)
  } catch (error) {
    console.error('Failed to create new note:', error)
    ElMessage.error('创建根笔记失败')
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
    for (const noteId of noteStore.selectedNotes) {
      await noteStore.moveNoteToTrashAndChildren(noteId)
    }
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

const selectAll = () => {
  noteStore.selectAllNotes()
  ElMessage.success('已全选所有笔记')
}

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
  justify-content: space-between;
  width: 100%;
}

.button-group :deep(.el-button:first-child) {
  margin-left: 0;
}

.button-group :deep(.el-button:last-child) {
  margin-right: 0;
}

.button-group :deep(.el-button.is-active) {
  color: var(--el-color-primary);
}
</style>
