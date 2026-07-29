<template>
  <div class="toolbar main-area-toolbar">
    <div class="left-button">
      <!-- 图标表示「点下去会发生什么」：列表开着就显示收起。会话页同一规则。 -->
      <UiButton
        variant="ghost"
        icon-only
        :aria-label="showList ? '收起笔记列表' : '展开笔记列表'"
        :title="showList ? '收起笔记列表' : '展开笔记列表'"
        @click="toggleList"
      >
        <template #icon>
          <PanelLeftClose v-if="showList" />
          <PanelLeftOpen v-else />
        </template>
      </UiButton>
    </div>

    <div class="tab-bar-container">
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
          :label="note.title"
          :name="note.id ? note.id.toString() : ''"
        >
          <template #label>
            <el-tooltip
              :content="notePathMap[note.id]"
              placement="bottom"
              :hide-after="0"
              :show-after="100"
              :show-arrow="false"
            >
              <span class="truncated-title">{{ note.title }}</span>
            </el-tooltip>
          </template>
        </el-tab-pane>
      </el-tabs>
      <div class="tab-actions">
        <el-tooltip
          content="更多操作"
          placement="bottom"
          :hide-after="0"
          :show-after="100"
          :show-arrow="false"
        >
          <el-dropdown @command="handleCommand" trigger="click">
            <UiButton variant="ghost" icon-only aria-label="更多操作">
              <template #icon><Ellipsis /></template>
            </UiButton>
            <template #dropdown>
              <!--
                这个菜单原来同时是命令菜单、设置面板和标签页镜像：中间嵌了一组
                宽度单选按钮，下面还把所有已打开笔记再列一遍（左边标签栏已经有）。
                现在只留命令，宽度改成普通菜单项。
              -->
              <el-dropdown-menu>
                <el-dropdown-item command="createNote">新建笔记</el-dropdown-item>
                <el-dropdown-item command="closeOthers" :disabled="openNotes.length < 2">关闭其他</el-dropdown-item>
                <el-dropdown-item command="closeAll" :disabled="!openNotes.length">关闭所有</el-dropdown-item>
                <el-dropdown-item
                  v-for="option in widthOptions"
                  :key="option.value"
                  :command="`setWidth-${option.value}`"
                  :divided="option.value === 'default'"
                  :class="{ 'is-current': editorWidth === option.value }"
                >{{ option.label }}</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </el-tooltip>
      </div>
    </div>

    <!-- 原先这里有一组右侧按钮（浏览器 / 搜索 / 笔记信息 / 转到会话）。
         浏览器与笔记信息已上提到窗口头 AppTitleBar，搜索并入其搜索胶囊；
         「转到会话」直接撤掉 —— rail 上就有会话模式，不需要第二个入口。 -->
  </div>
</template>

<script setup lang="ts">
import { Ellipsis, PanelLeftClose, PanelLeftOpen } from 'lucide-vue-next'
import { computed, inject, ref, type Ref } from 'vue'
import { useNoteStore } from '@/store'
import { useRouter } from 'vue-router'
import { confirm } from '@/services/feedback'
import { storeToRefs } from 'pinia'
import { useLayoutStore } from '@/store'
import UiButton from '@/components/ui/UiButton.vue'

const layoutStore = useLayoutStore()
const { showList } = storeToRefs(layoutStore)
const toggleList = layoutStore.toggleList

// 先获取注入的值和方法
const editorWidth = inject<Ref<string>>('editorWidth', ref('default'))
const toggleEditorWidth = inject<() => void>('toggleEditorWidth', () => {})

const noteStore = useNoteStore()
const router = useRouter()

const currentNoteId = computed(() => noteStore.currentNoteId)

const openNotes = computed(() => {
  return (noteStore.openNotes || []).map(note => ({
    ...note,
    title: noteStore.noteTreeMap[note.id]?.title || note.title
  }))
})

const notePathMap = computed(() => {
  const pathMap: Record<string, string> = {}

  const buildNotePath = (noteId: string): string | null => {
    const path: string[] = []
    let currentNote = noteStore.noteTreeMap[noteId]

    // 如果笔记不存在或在垃圾箱中，返回空路径
    if (!currentNote || currentNote.is_trash) {
      return null
    }

    // 从当前笔记往上遍历构建路径
    while (currentNote) {
      // 如果遇到已在垃圾箱中的父笔记，中断路径构建
      if (currentNote.is_trash) {
        return null
      }
      path.unshift(currentNote.title)

      // 如果是根笔记（parent_id 为 0 或 '0'），结束遍历
      if (currentNote.parent_id === '0' || currentNote.parent_id === 0) {
        break
      }

      currentNote = noteStore.noteTreeMap[String(currentNote.parent_id)]
      // 如果父笔记不存在，中断路径构建
      if (!currentNote) {
        return null
      }
    }

    return path.join(' > ')
  }

  // 为每个打开的笔记构建路径
  openNotes.value.forEach(note => {
    const path = buildNotePath(note.id)
    if (path) {
      pathMap[note.id] = path
    } else {
      // 如果笔记在垃圾箱中或路径无效，显示特殊标记
      pathMap[note.id] = '(已删除)'
    }
  })

  return pathMap
})

/*
 * 标签栏渲染全部已打开笔记，溢出交给 el-tabs 自己滚动。
 * 原来这里截断到前 10 个，而新打开的笔记追加在末尾 —— 打开第 11 篇时它就是
 * 当前笔记，却没有对应标签，标签栏上一个高亮项都没有。
 */
const widthOptions = [
  { value: 'default', label: '标准宽度' },
  { value: 'medium', label: '中等宽度' },
  { value: 'full', label: '全宽' },
]

const activeTab = computed({
  get: () => noteStore.currentNoteId,
  set: (value: string | null) => noteStore.setCurrentNote(value)
})

const removeTab = async (targetName: string | number) => {
  const targetId = String(targetName)
  const targetIndex = openNotes.value.findIndex(note => note.id === targetId);
  if (targetIndex !== -1) {
    noteStore.closeNote(targetId);

    const newOpenNotes = openNotes.value;

    if (activeTab.value === targetId) {
      let nextTab;
      if (targetIndex < newOpenNotes.length) {
        nextTab = newOpenNotes[targetIndex];
      } else if (targetIndex > 0) {
        nextTab = newOpenNotes[targetIndex - 1];
      }
      if (nextTab) {
        noteStore.setCurrentNote(nextTab.id);
        //router.push(`/note/${nextTab.id}`);
      } else {
        noteStore.setCurrentNote(null);
        //router.push('/');
      }
    }
  }
}

const switchTab = async (tab: { props: { name?: string | number } }) => {
  const tabId = tab.props.name
  if (typeof tabId !== 'string') return
  if (noteStore.currentNoteId !== tabId) {
    noteStore.setCurrentNote(tabId)
    //router.push(`/note/${tabId}`)
  }
}

const handleCommand = async (command: unknown) => {
  if (typeof command === 'string' && command.startsWith('setWidth-')) {
    const width = command.replace('setWidth-', '')
    editorWidth.value = width
  } else if (typeof command === 'string') {
    switch (command) {
      case 'closeAll':
        // 原文案漏了一个字（「确定要闭所有…」），随替换一并修正。
        if (await confirm({
          title: '关闭全部笔记',
          message: '确定要关闭所有打开的笔记吗？',
          confirmText: '全部关闭',
        })) {
          await noteStore.closeAllNotes()
        }
        break
      case 'createNote':
        try {
          const createdNoteId = await noteStore.createNote('0', "根笔记")
          noteStore.openNoteById(createdNoteId)
          //router.push(`/note/${createdNoteId}`)
        } catch (error) {
          console.error('Failed to add root note:', error)
        }
        break
      case 'closeOthers':
        const currentId = noteStore.currentNoteId
        if (currentId) {
          const otherNotes = openNotes.value.filter(note => note.id !== currentId)
          otherNotes.forEach(note => noteStore.closeNote(note.id))
        }
        break
    }
  }
}


</script>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  height: 100%;
  width: 100%;
  position: relative;

}
.left-button {
  position: static; /* Change from absolute to static */
  padding-left: 16px;
  padding-right: 8px;
  flex-shrink: 0;
}

.tab-bar-container {
  flex-grow: 1;
  flex-shrink: 1;
  min-width: 0;
  overflow-x: auto;
  margin: 0; /* Remove margin */
  display: flex;
  align-items: center;
}

.tab-bar {
  flex-grow: 1;
  overflow-x: auto;
}

.new-note-button {
  flex-shrink: 0;
  margin-left: 8px;
}

:deep(.el-tabs__header) {
  margin: 0;
  border: none;
}

:deep(.el-tabs__nav-wrap::after) {
  display: none;
}

:deep(.el-tabs__nav) {
  border: none;
}

:deep(.el-tabs__nav.is-top) {
  border: none;
}

:deep(.el-tabs__item) {
  height: 32px;
  line-height: 32px;
  padding: 8px 12px;
  border: none;
  background-color: transparent;
  color: var(--gray-5);
  transition: all 0.3s;
  border-radius: 4px;
  margin-right: 4px;
  font-size: var(--app-text-sm);
  display: flex;
  align-items: center;
}

:deep(.el-tabs__item.is-active) {
  background-color: var(--gray-3);
  color: var(--gray-5);
}

:deep(.el-tabs__item:hover) {
  background-color: var(--gray-3);
  color: var(--gray-5);
}

:deep(.el-icon-close) {
  width: 14px;
  height: 14px;
  font-size: var(--app-text-xs);
  line-height: 14px;
  border-radius: 50%;
  transition: all 0.3s;
  vertical-align: middle;
  margin-left: 4px;
  opacity: 0;
  display: none;
}

:deep(.el-tabs__item:hover .el-icon-close) {
  opacity: 1;
  display: inline-block;
}

:deep(.el-tabs__nav-wrap) {
  padding-bottom: 0;
}

:deep(.el-tabs__nav-prev),
:deep(.el-tabs__nav-next) {
  line-height: 35px;
}

:deep(.el-tabs__nav-prev i),
:deep(.el-tabs__nav-next i) {
  font-size: var(--app-text-xs);
}


/* 添加新的样式 */

.tab-actions {
  display: flex;
  align-items: center;
  padding-left: 8px;
  padding-right: 8px;
}

.tab-actions .el-button {
  margin-left: 8px;
}

.el-button.is-disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

:deep(.el-dropdown-menu__item) {
  min-width: 11rem;
  padding: 0.45rem 0.85rem;
}

/* 当前生效的宽度用强调色标出来，不然三项看起来都没被选中。 */
:deep(.el-dropdown-menu__item.is-current) {
  color: var(--accent);
  font-weight: 600;
}
.tab-actions {
  margin-left: 8px;
}

.truncated-title {
  display: inline-block;
  max-width: 8em; /* 设置为8个字符的宽度 */
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

:deep(.el-popper.el-tooltip__popper .el-popper__arrow) {
  display: none !important;
}

</style>


