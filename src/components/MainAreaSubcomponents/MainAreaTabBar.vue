<template>
  <div class="toolbar main-area-toolbar">
    <el-tabs
      v-model="activeTab"  
      type="card" 
      closable  
      @tab-remove="removeTab" 
      @tab-click="switchTab"  
      class="tab-bar"  
    >
      <el-tab-pane
        v-for="note in openNotes" 
        :key="note.id"  
        :label="getTabLabel(note)"  
        :name="note.id ? note.id.toString() : ''" 
      >
      </el-tab-pane>
    </el-tabs>
    <el-button @click="createNewNote" type="primary">
      <el-icon><Plus /></el-icon>
      New Note  
    </el-button>
  </div>
</template>

<script setup>
import { ref, watch, computed, inject } from 'vue'  // 导入Vue的响应式API
import { useNoteStore } from '../../store'  // 导入笔记状态管理
import { useRouter } from 'vue-router'  // 导入路由管理
import { Plus } from '@element-plus/icons-vue'  // 导入Element Plus的图标

const noteStore = useNoteStore()  // 获取笔记状态管理实例
const router = useRouter()  // 获取路由管理实例
const activeTab = ref(noteStore.activeTab)  // 当前激活的标签页
const openNotes = computed(() => noteStore.openNotes)  // 计算属性，获取打开的笔记列表
const noteHeaderHeight = inject('noteHeaderHeight')  // 注入笔记头部高度

// 获取标签页的显示名称
const getTabLabel = (note) => {
  const parentNote = noteStore.notes.find(n => n.id === note.parent_id)  // 查找父笔记
  return parentNote ? `${parentNote.title} > ${note.title}` : note.title  // 返回标签页名称
}

// 监听笔记状态的activeTab变化
watch(() => noteStore.activeTab, (newActiveTab) => {
  activeTab.value = newActiveTab  // 更新当前激活的标签页
  if (newActiveTab) {
    router.push(`/note/${newActiveTab}`)  // 跳转到对应的笔记页面
  }
}, { immediate: true })  // 立即执行监听

// 监听打开的笔记列表变化
watch(() => openNotes.value, (newOpenNotes) => {
  if (newOpenNotes.length > 0 && !activeTab.value) {
    activeTab.value = newOpenNotes[0].id ? newOpenNotes[0].id.toString() : ''  // 设置第一个打开的笔记为激活标签页
    router.push(`/note/${activeTab.value}`)  // 跳转到对应的笔记页面
  } else if (newOpenNotes.length === 0) {
    activeTab.value = null  // 如果没有打开的笔记，则清空激活标签页
    router.push('/')  // 跳转到首页
  }
}, { immediate: true, deep: true })  // 立即执行监听，深度监听

// 关闭标签页的处理函数
const removeTab = async (targetName) => {
  const targetIndex = openNotes.value.findIndex(note => note.id === parseInt(targetName));  // 查找要关闭的笔记索引
  if (targetIndex !== -1) {
    await noteStore.closeNote(parseInt(targetName));  // 关闭笔记

    const newOpenNotes = openNotes.value;  // 获取更新后的打开笔记列表

    if (activeTab.value === targetName) {  // 如果关闭的是当前激活的标签页
      let nextTab;
      if (targetIndex < newOpenNotes.length) {  // 如果关闭的标签页后面还有标签页
        nextTab = newOpenNotes[targetIndex];  // 设置下一个标签页为激活标签页
      } else if (targetIndex > 0) {  // 如果关闭的标签页后面没有标签页，但前面有标签页
        nextTab = newOpenNotes[targetIndex - 1];  // 设置前一个标签页为激活标签页
      }
      if (nextTab) {
        activeTab.value = nextTab.id ? nextTab.id.toString() : '';  // 更新激活标签页
        router.push(`/note/${nextTab.id}`);  // 跳转到对应的笔记页面
      } else {
        activeTab.value = null;  // 如果没有可激活的标签页，则清空激活标签页
        router.push('/');  // 跳转到首页
      }
    }
  }
}

// 切换标签页的处理函数
const switchTab = async (tab) => {
  if (activeTab.value !== tab.props.name) {  // 如果切换的标签页不是当前激活的标签页
    const currentNote = openNotes.value.find(note => note.id === parseInt(activeTab.value));  // 查找当前激活的笔记
    if (currentNote) {
      await noteStore.updateNote(currentNote);  // 更新当前激活的笔记
    }
    activeTab.value = tab.props.name;  // 更新激活标签页
    router.push(`/note/${tab.props.name}`);  // 跳转到对应的笔记页面
  }
}

// 新建笔记的处理函数
const createNewNote = async () => {
  try {
    const newNote = {
      title: 'New Note',  // 新笔记的标题
      content: '',  // 新笔记的内容
      created_at: new Date().toISOString(),  // 新笔记的创建时间
      updated_at: new Date().toISOString(),  // 新笔记的更新时间
    }
    const addedNote = await noteStore.addNote(newNote)  // 添加新笔记
    noteStore.openNote(addedNote)  // 打开新笔记
    noteStore.setActiveTab(addedNote.id.toString())  // 设置新笔记为激活标签页
    router.push(`/note/${addedNote.id}`)  // 跳转到新笔记页面
  } catch (error) {
    console.error('Error creating new note:', error)  // 捕获并输出错误信息
  }
}

</script>

<style scoped>
.toolbar {
  display: flex;  /* 使用弹性布局 */
  align-items: center;  /* 垂直居中对齐 */
  height: v-bind(noteHeaderHeight);  /* 动态绑定高度 */
}

.tab-bar {
  flex-grow: 1;  /* 占据剩余空间 */
  margin-right: var(--padding);  /* 右侧外边距 */
}

:deep(.el-tabs__header) {
  margin-bottom: 0;  /* 去除底部外边距 */
}

:deep(.el-tabs__item) {
  height: 32px;  /* 标签页高度 */
  line-height: 32px;  /* 行高 */
  border-radius: var(--border-radius) var(--border-radius) 0 0;  /* 圆角 */
}

:deep(.el-tabs__item.is-active) {
  background-color: var(--primary-color);  /* 激活标签页背景色 */
  color: var(--surface-color);  /* 激活标签页文字颜色 */
}

.el-button {
  flex-shrink: 0;  /* 不允许缩小 */
}
</style>
