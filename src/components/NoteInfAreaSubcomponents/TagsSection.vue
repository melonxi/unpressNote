<template>
  <section class="section-card tags-section" :class="{ editing: isEditing }">
    <template v-if="!isEditing">
      <div class="section-header">
        <div class="section-title-wrapper">
          <span class="section-icon"><Tag /></span>
          <Heading3 class="section-title">标签</Heading3>
        </div>
        <div class="header-actions">
          <UiButton
            variant="ghost"
            @click="generateAndSyncTags"
            :loading="isGenerating"
          >
            生成
          </UiButton>
          <UiButton
            icon-only
            variant="ghost"
            title="管理标签"
            aria-label="管理标签"
            @click="$emit('startEditing')"
          >
            <template #icon><Ellipsis /></template>
          </UiButton>
        </div>
      </div>

      <div class="tags">
        <template v-if="showEmptyContentMessage">
          <div class="empty-content-message">当前笔记内容为空</div>
        </template>
        <template v-else>
          <UiTag
            v-for="tag in noteTags"
            :key="tag.id"
            closable
            interactive
            @close="removeTag(tag.id)"
            @click="handleTagClick(tag, $event)"
          >
            <template v-if="editingTagId === tag.id">
              <input
                v-model="editingTagName"
                class="tag-edit-input"
                ref="tagEditInput"
                @keyup.enter="handleTagEditConfirm"
                @blur="handleTagEditCancel"
                @keyup.esc="handleTagEditCancel"
              >
            </template>
            <template v-else>
              {{ tag.name }}
            </template>
          </UiTag>
          <div class="tag-input-wrapper">
            <UiTag
              class="new-tag"
              :class="{ 'hidden': inputVisible }"
              interactive
              @click="showInput"
            >
              + 新标签
            </UiTag>
            <input
              v-if="inputVisible"
              v-model="inputValue"
              class="tag-input"
              placeholder="搜索或添加标签"
              @keyup.enter="handleInputConfirm"
              @blur="handleInputConfirm"
              ref="saveTagInput"
            >
            <div v-if="inputVisible && inputValue && filteredTags.length" class="search-results">
              <div
                v-for="tag in filteredTags"
                :key="tag.id"
                class="search-tag-item"
                @click="addExistingTag(tag)"
              >
                {{ tag.name }}
              </div>
            </div>
          </div>
        </template>
      </div>
    </template>

    <template v-else>
      <div class="editing-container">
        <div class="tags-columns">
          <div class="current-tags">
            <div class="tags-header">
              <div class="header-left">
                <UiButton icon-only variant="ghost" title="返回" aria-label="结束标签管理" @click="$emit('finishEditing')">
                  <template #icon><ArrowLeft /></template>
                </UiButton>
                <h4>当前标签</h4>
              </div>
            </div>
            <div class="tags-content">
              <UiTag
                v-for="tag in noteTags"
                :key="tag.id"
                closable
                @close="removeTag(tag.id)"
              >
                {{ tag.name }}
              </UiTag>
              <UiTag
                class="new-tag"
                interactive
                @click="showInput"
              >
                + 新标签
              </UiTag>
              <input
                v-if="inputVisible"
                v-model="inputValue"
                class="tag-input"
                @keyup.enter="handleInputConfirm"
                @blur="handleInputConfirm"
                ref="saveTagInput"
              >
            </div>
          </div>

          <div class="suggested-tags">
            <div class="tags-header">
              <div class="header-left">
                <h4>建议标签</h4>
              </div>
              <div class="tags-actions">
                <UiButton
                  variant="secondary"
                  @click="generateSuggestedTags"
                  :loading="isGeneratingSuggestedTags"
                >
                  生成建议
                </UiButton>
              </div>
            </div>
            <div class="tags-content">
              <UiTag
                v-for="tag in suggestedTags"
                :key="tag"
                interactive
                @click="addSuggestedTag(tag)"
                class="suggested-tag"
              >
                {{ tag }}
              </UiTag>
            </div>
          </div>
        </div>
      </div>
    </template>
  </section>
</template>

<script setup lang="ts">
import { ArrowLeft, Ellipsis, Tag } from 'lucide-vue-next'
import { ref, computed, watch, onMounted, nextTick } from 'vue'
import { toast } from '@/services/feedback'
import type { JSONContent } from '@tiptap/core'

import { useTagStore, type TagRecord } from '@/store/tagStore'
import { useNoteStore, type NoteTreeItem } from '@/store/noteStore'
import UiButton from '@/components/ui/UiButton.vue'
import UiTag from '@/components/ui/UiTag.vue'

defineProps<{
  isEditing: boolean
}>()

defineEmits<{
  startEditing: []
  finishEditing: []
}>()

const tagStore = useTagStore()
const noteStore = useNoteStore()

const currentNoteId = computed(() => noteStore.currentNoteId)
const currentNote = computed<NoteTreeItem | null>(() => {
  if (!currentNoteId.value) return null
  return noteStore.noteTreeMap[currentNoteId.value] || null
})
const currentNoteContent = computed<JSONContent | null>(() => {
  if (!currentNoteId.value) return null
  return noteStore.noteContents[currentNoteId.value] || null
})

const inputValue = ref('')
const suggestedTags = ref<string[]>([])
const isGeneratingSuggestedTags = ref(false)
const noteTags = ref<TagRecord[]>([])
const tagsToGenerate = ref(5)

watch(currentNoteId, async (newNoteId) => {
  if (newNoteId) {
    noteTags.value = await tagStore.getTagsForNote(newNoteId)
    suggestedTags.value = await tagStore.currentSuggestedTags(newNoteId)
  }
}, { immediate: true })

onMounted(async () => {
  if (currentNoteId.value) {
    noteTags.value = await tagStore.getTagsForNote(currentNoteId.value);
    //console.log("onMounted: noteTags.value", noteTags.value);
  }
})

async function removeTag(tagId: number) {
  const noteId = currentNoteId.value
  if (!noteId) return

  await tagStore.removeTagFromNote(noteId, tagId)
  noteTags.value = noteTags.value.filter(tag => tag.id !== tagId)
}

async function handleInputConfirm() {
  if (!inputValue.value) {
    inputVisible.value = false
    return
  }

  const normalizedName = inputValue.value.trim()
  const noteId = currentNoteId.value
  if (!noteId) return

  // 检查是否已经添加到当前笔记
  if (noteTags.value.some(tag => tag.name.toLowerCase() === normalizedName.toLowerCase())) {
    toast.warning('该标签已添加到笔记中')
    inputVisible.value = false
    inputValue.value = ''
    return
  }

  try {
    // 尝试添加新标签或获取已存在的标签
    let tag = tagStore.tags.find(t => t.name.toLowerCase() === normalizedName.toLowerCase())
    if (!tag) {
      tag = await tagStore.addTag({ name: normalizedName })
    }

    // 将标签关联到笔记
    await tagStore.addTagToNote(noteId, tag.id)
    noteTags.value = await tagStore.getTagsForNote(noteId)
    inputValue.value = ''
    inputVisible.value = false
    toast.success('标签添加成功')
  } catch (error) {
    console.error('添加标签失败:', error)
    toast.error('添加标签失败')
  }
}

function extractAllTextContent(node: JSONContent | JSONContent[] | null | undefined): string {
  let textContent = '';

  if (Array.isArray(node)) {
    node.forEach(item => {
      textContent += extractAllTextContent(item);
    });
  } else if (typeof node === 'object' && node !== null) {
    if (node.type === 'text' && node.text) {
      textContent += node.text + ' ';
    } else if (node.content) {
      textContent += extractAllTextContent(node.content);
    }

    if (node.type === 'heading') {
      textContent += '\n';
    }
  }

  return textContent.trim();
}

async function generateSuggestedTags() {
  const noteId = currentNoteId.value
  if (!currentNote.value || !noteId) return

  isGeneratingSuggestedTags.value = true
  try {
    const noteContent = currentNoteContent.value
    console.log('原始笔记内容:', noteContent)

    const extractedText = extractAllTextContent(noteContent)
    console.log('提取的文本内容:', extractedText)

    const newSuggestedTags = await tagStore.generateSuggestedTags(noteId, extractedText, noteTags.value)
    console.log('生成的建议标签:', newSuggestedTags)

    suggestedTags.value = newSuggestedTags
    toast.success('标签生成成功')
  } catch (error) {
    console.error('生成标签失败:', error)
    toast.error('生成标签失败')
  } finally {
    isGeneratingSuggestedTags.value = false
  }
}

async function addSuggestedTag(tagName: string) {
  const noteId = currentNoteId.value
  if (!noteId) return

  let tag = tagStore.tags.find(t => t.name === tagName)
  if (!tag) {
    tag = await tagStore.addTag({ name: tagName })
  }
  await tagStore.addTagToNote(noteId, tag.id)

  noteTags.value = await tagStore.getTagsForNote(noteId)

  suggestedTags.value = suggestedTags.value.filter(t => t !== tagName)
}

const retrySuggestedTags = () => {
  generateSuggestedTags()
}
const discardSuggestedTags = () => {
  suggestedTags.value = []
}
const addNewTag = () => {
  // Implement logic to add a new tag manually
}

const inputVisible = ref(false)
const saveTagInput = ref<HTMLInputElement | null>(null)

function showInput() {
  inputVisible.value = true
  nextTick(() => {
    saveTagInput.value?.focus()
  })
}

const isGenerating = ref(false)
const showEmptyContentMessage = ref(false)

async function generateAndSyncTags() {
  const noteId = currentNoteId.value
  if (!noteId) return

  const extractedText = extractAllTextContent(currentNoteContent.value)

  if (!extractedText.trim()) {
    showEmptyContentMessage.value = true
    return
  }

  showEmptyContentMessage.value = false
  isGenerating.value = true

  try {
    const generatedTags = await tagStore.generateSuggestedTags(noteId, extractedText, noteTags.value)

    // 为每个生成的标签创建数据库记录并关联到笔记
    for (const tagName of generatedTags) {
      let tag = tagStore.tags.find(t => t.name === tagName)
      if (!tag) {
        tag = await tagStore.addTag({ name: tagName })
      }
      await tagStore.addTagToNote(noteId, tag.id)
    }

    noteTags.value = await tagStore.getTagsForNote(noteId)
    toast.success('标签已生成并关联到笔记')
  } catch (error) {
    console.error('生成和关联标签失败:', error)
    toast.error('生成和关联标签失败')
  } finally {
    isGenerating.value = false
  }
}

const filteredTags = computed(() => {
  if (!inputValue.value) return []
  const query = inputValue.value.toLowerCase().trim()
  return tagStore.tags.filter(tag =>
    tag.name.toLowerCase().includes(query) &&
    !noteTags.value.some(nt => nt.id === tag.id)
  )
})

async function handleTagAdd() {
  if (!inputValue.value.trim()) return

  const normalizedName = inputValue.value.trim()
  const noteId = currentNoteId.value
  if (!noteId) return

  // 检查是否已经添加到当前笔记
  if (noteTags.value.some(tag => tag.name.toLowerCase() === normalizedName.toLowerCase())) {
    toast.warning('该标签已添加到笔记中')
    return
  }

  try {
    // 尝试添加新标签或获取已存在的标签
    let tag = tagStore.tags.find(t => t.name.toLowerCase() === normalizedName.toLowerCase())
    if (!tag) {
      tag = await tagStore.addTag({ name: normalizedName })
    }

    // 将标签关联到笔记
    await tagStore.addTagToNote(noteId, tag.id)
    noteTags.value = await tagStore.getTagsForNote(noteId)
    inputValue.value = ''
    toast.success('标签添加成功')
  } catch (error) {
    console.error('添加标签失败:', error)
    toast.error('添加标签失败')
  }
}

async function addExistingTag(tag: TagRecord) {
  const noteId = currentNoteId.value
  if (!noteId) return

  try {
    await tagStore.addTagToNote(noteId, tag.id)
    noteTags.value = await tagStore.getTagsForNote(noteId)
    inputValue.value = ''
    toast.success('标签添加成功')
  } catch (error) {
    console.error('添加标签失败:', error)
    toast.error('添加标签失败')
  }
}

const editingTagId = ref<number | null>(null)
const editingTagName = ref('')
const tagEditInput = ref<HTMLInputElement | null>(null)

function handleTagClick(tag: TagRecord, event: MouseEvent) {
  // 防止触发关闭按钮的点击事件
  event.stopPropagation()

  // 如果已经在编辑这个标签，不做任何操作
  if (editingTagId.value === tag.id) return

  // 开始编辑新标签
  editingTagId.value = tag.id
  editingTagName.value = tag.name

  // 等待DOM更新后聚焦输入框
  nextTick(() => {
    if (tagEditInput.value) {
      tagEditInput.value?.focus()
    }
  })
}

async function handleTagEditConfirm() {
  if (!editingTagName.value.trim()) {
    toast.warning('标签名称不能为空')
    return
  }

  const normalizedName = editingTagName.value.trim()
  const oldTagId = editingTagId.value
  const noteId = currentNoteId.value
  if (oldTagId === null || !noteId) return

  try {
    // 检查新名称的标签是否已存在
    let newTag = tagStore.tags.find(t =>
      t.name.toLowerCase() === normalizedName.toLowerCase()
    )

    // 如果标签不存在，创建新标签
    if (!newTag) {
      newTag = await tagStore.addTag({ name: normalizedName })
    }

    // 如果新标签已经关联到当前笔记，提示错误
    if (noteTags.value.some(t => t.id === newTag.id)) {
      toast.warning('该标签已添加到笔记中')
      return
    }

    // 1. 断开与旧标签的关联
    await tagStore.removeTagFromNote(noteId, oldTagId)

    // 2. 建立与新标签的关联
    await tagStore.addTagToNote(noteId, newTag.id)

    // 3. 刷新笔记的标签列表
    noteTags.value = await tagStore.getTagsForNote(noteId)

    toast.success('标签更新成功')
  } catch (error) {
    console.error('更新标签失败:', error)
    toast.error('更新标签失败')
  } finally {
    editingTagId.value = null
    editingTagName.value = ''
  }
}

function handleTagEditCancel() {
  editingTagId.value = null
  editingTagName.value = ''
}
</script>

<style scoped>
.section-card, .section-card.editing {
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  padding: 16px;

  background-color: var(--el-bg-color);
  box-shadow: var(--el-box-shadow-light);
  font-size: var(--font-size-xxsmall);
  height: 100%;
  display: flex;
  flex-direction: column;
  position: relative;
}

.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
  gap: 12px;
}

.section-title-wrapper {
  display: flex;
  align-items: center;
  cursor: pointer;
}

.section-title {
  font-size: var(--app-text-base);
  font-weight: bold;
  color: var(--el-text-color-primary);
  margin: 0 0 0 8px;
}

.generate-btn {
  font-size: var(--app-text-xs);
  padding: 6px 10px;
}

.tags {
  flex-grow: 1;
  overflow-y: auto;
  margin-bottom: 10px;
}

.editing-container {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.tags-columns {
  display: flex;
  gap: 16px;
  height: 100%;
  min-width: 800px;
  overflow-x: auto;
  overflow-y: hidden;
  position: relative;
}

.tags-columns::after {
  content: '';
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translateY(-50%);
  width: 1px;
  height: 160px;
  background-color: var(--gray-3);
  opacity: 0.8;
  border-radius: 4px;
}

.current-tags,
.suggested-tags {
  flex: 1;
  min-width: 250px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.tags-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.tags-header h4 {
  font-size: var(--app-text-sm);
  color: var(--el-text-color-primary);
  margin: 0;
  line-height: 1.2;
}

.tags-content {
  flex: 1;
  overflow-y: auto;
  padding: 8px;
  background-color: var(--el-fill-color-blank);
  border-radius: 4px;
}

.tags-actions {
  display: flex;
  gap: 8px;
}

.tag-input {
  margin-top: 10px;
}

.suggested-tag-list {
  margin-top: 10px;
}

.section-actions {
  margin-bottom: 10px;
}

.finish-editing-btn {
  padding: 6px;
  border: none;
  background-color: transparent;
  color: var(--el-color-primary);
  width: 32px;
  height: 32px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.new-tag {
  cursor: pointer;
  height: 24px;
  line-height: 22px;
  padding-top: 0;
  padding-bottom: 0;
  margin-left: 5px;
  background-color: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary-light-5);
  color: var(--el-color-primary);
}

.new-tag:hover {
  background-color: var(--el-color-primary-light-7);
}

.el-tag {
  margin-right: 5px;
  margin-bottom: 5px;
}

.suggested-tag {
  cursor: pointer;
  margin-right: 5px;
  margin-bottom: 5px;
  background-color: var(--el-color-info-light-9);
  border-color: var(--el-color-info-light-5);
  color: var(--el-color-info);
}

.suggested-tag:hover {
  background-color: var(--el-color-info-light-7);
}

.generate-tag {
  cursor: pointer;
  background-color: var(--el-color-success-light-9);
  border-color: var(--el-color-success-light-5);
  color: var(--el-color-success);
}

.generate-tag:hover {
  background-color: var(--el-color-success-light-7);
}

.empty-content-message {
  color: var(--el-text-color-secondary);
  text-align: center;
  padding: 20px 0;
}

.tags-management {
  margin-bottom: 12px;
  position: relative;
}

.tag-search-input {
  width: 100%;
}

.search-results {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 4px;
  max-height: 200px;
  overflow-y: auto;
  z-index: var(--z-dropdown);
  box-shadow: var(--el-box-shadow-light);
}

.search-tag-item {
  padding: 8px 12px;
  cursor: pointer;
  transition: background-color 0.2s;
}

.search-tag-item:hover {
  background-color: var(--el-color-primary-light-9);
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.tag-search-input {
  min-width: 200px;
  max-width: 300px;
}

.search-results-container {
  position: absolute;
  top: 48px;
  right: 16px;
  width: 300px;
  z-index: var(--z-dropdown);
}

.search-results {
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 4px;
  max-height: 200px;
  overflow-y: auto;
  box-shadow: var(--el-box-shadow-light);
}

.search-tag-item {
  padding: 8px 12px;
  cursor: pointer;
  transition: background-color 0.2s;
}

.search-tag-item:hover {
  background-color: var(--el-color-primary-light-9);
}

.generate-btn,
.edit-btn {
  flex-shrink: 0;
}

.tag-edit-input {
  width: 80px;
  margin: -5px;  /* 调整输入框位置以适应标签大小 */
}

.tag-edit-input :deep(.el-input__inner) {
  height: 24px;  /* 匹配标签高度 */
  line-height: 24px;
  padding: 0 4px;
  border: none;
  background: transparent;
}

/* 确保编辑时标签的样式正确 */
.el-tag {
  position: relative;
  display: inline-flex;
  align-items: center;
  max-width: 200px;
  margin-right: 5px;
  margin-bottom: 5px;
}

/* 调整搜索框整体样式 */
.tag-search-input :deep(.el-input__wrapper) {
  height: 28px;
  line-height: 28px;
  padding-right: 0;
}

.tag-search-input :deep(.el-input-group__append) {
  padding: 0;
  height: 28px;
  line-height: 28px;
  border-left: none;
  background-color: var(--el-bg-color);
}

.tag-search-input :deep(.el-input-group__append button) {
  height: 28px;
  width: 28px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  border: none;
  background-color: transparent;
}

/* 可选：调整图标颜色 */
.tag-search-input :deep(.el-input-group__append button .lucide) {
  color: var(--el-text-color-regular);
}

.new-tag {
  cursor: pointer;
  height: 24px;
  line-height: 22px;
  padding-top: 0;
  padding-bottom: 0;
  margin-left: 5px;
  background-color: var(--el-color-primary-light-9);
  border-color: var(--el-color-primary-light-5);
  color: var(--el-color-primary);
}

.new-tag:hover {
  background-color: var(--el-color-primary-light-7);
}

.tag-input {
  width: 100px;
  margin-left: 5px;
  vertical-align: top;
}

.tag-input :deep(.el-input__inner) {
  height: 24px;
  line-height: 24px;
  padding: 0 8px;
}

.tag-input-container {
  display: inline-block;
  position: relative;
  vertical-align: top;
  margin-left: 5px;
}

.tag-input {
  width: 200px;
}

.search-results {
  position: absolute;
  top: 100%;
  left: 0;
  right: 0;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 4px;
  max-height: 200px;
  overflow-y: auto;
  z-index: var(--z-dropdown);
  box-shadow: var(--el-box-shadow-light);
  margin-top: 4px;
}

.search-tag-item {
  padding: 8px 12px;
  cursor: pointer;
  transition: background-color 0.2s;
}

.search-tag-item:hover {
  background-color: var(--el-color-primary-light-9);
}

/* 新增和修改的样式 */
.tag-input-wrapper {
  display: inline-block;
  position: relative;
  vertical-align: top;
}

.tag-input {
  width: 120px;
  display: inline-block;
  vertical-align: top;
  margin: 0 5px 5px 0;  /* 与其他标签保持一致的间距 */
}

.tag-input :deep(.el-input__wrapper) {
  height: 24px;  /* 与标签高度保持一致 */
  line-height: 24px;
  padding: 0 8px;
}

.search-results {
  position: absolute;
  top: 28px;  /* 调整下拉框位置 */
  left: 0;
  min-width: 200px;  /* 确保下拉框有足够宽度 */
  z-index: var(--z-dropdown);
}

/* 修改 tag-input-wrapper 的样式 */
.tag-input-wrapper {
  display: inline-block;
  position: relative;
  vertical-align: top;
}

/* 修改 new-tag 的样式 */
.new-tag {
  position: relative;
  z-index: 1;
}

.new-tag.hidden {
  visibility: hidden;  /* 使用 visibility 而不是 display:none，保持空间占位 */
}

/* 修改 tag-input 的样式 */
.tag-input {
  position: absolute;
  left: 0;
  top: 0;
  z-index: var(--z-local);
  margin: 0;  /* 移除之前的 margin */
  width: 120px;
}
</style>

<style scoped>
.tags-section.section-card {
  height: auto;
  min-height: 0;
  padding: 0.9rem;
  overflow: visible;
  border: 0;
  border-radius: var(--radius-overlay);
  background: var(--foreground-3);
  box-shadow: var(--shadow-flat);
  color: var(--foreground);
  font-size: var(--app-text-xs);
}

.tags-section .section-header {
  margin: 0 0 0.7rem;
}

.section-title-wrapper,
.header-actions,
.header-left,
.tags-actions,
.tags-content {
  display: flex;
  align-items: center;
}

.section-title-wrapper {
  min-width: 0;
  gap: 0.5rem;
}

.section-icon {
  display: grid;
  width: 1.75rem;
  height: 1.75rem;
  flex: 0 0 auto;
  place-items: center;
  border-radius: var(--radius-component);
  background: var(--foreground-5);
  color: var(--foreground);
}

.tags-section .section-title {
  margin: 0;
  color: var(--foreground);
  font-size: var(--app-text-sm);
  font-weight: 650;
}

.header-actions {
  gap: 0.2rem;
}

.tags {
  display: flex;
  align-items: center;
  min-height: 1.75rem;
  gap: 0.35rem;
  flex-wrap: wrap;
}

.tag-input-wrapper {
  position: relative;
  display: inline-flex;
}

.new-tag {
  position: static;
  z-index: auto;
  border: 1px dashed var(--input);
  background: transparent;
  color: var(--foreground-subtle);
}

.new-tag.hidden {
  display: none;
}

.tag-input,
.tag-edit-input {
  width: 8.5rem;
  height: 1.75rem;
  padding: 0 0.5rem;
  border: 0;
  border-radius: var(--radius-component);
  outline: none;
  background: var(--background);
  color: var(--foreground);
  box-shadow: var(--shadow-flat);
  font: inherit;
  font-size: var(--app-text-xs);
}

.tag-input {
  position: static;
  z-index: auto;
  margin: 0;
}

.tag-edit-input {
  width: 6rem;
  height: 1.25rem;
  padding: 0 0.25rem;
}

.tag-input:focus,
.tag-edit-input:focus {
  box-shadow: 0 0 0 2px var(--ring);
}

.search-results {
  top: calc(100% + 0.35rem);
  z-index: var(--z-dropdown);
  width: 12rem;
  padding: 0.3rem;
  border: 0;
  border-radius: var(--radius-overlay);
  background: var(--background);
  box-shadow: var(--shadow-medium);
}

.search-tag-item {
  padding: 0.45rem 0.55rem;
  border-radius: var(--radius-component);
  color: var(--foreground-muted);
}

.search-tag-item:hover {
  background: var(--foreground-5);
  color: var(--foreground);
}

.empty-content-message {
  padding: 0.25rem 0;
  color: var(--foreground-subtle);
  text-align: left;
}

.tags-section.editing {
  padding: 0.9rem;
}

.editing-container {
  height: auto;
  min-height: 0;
  overflow: visible;
}

.tags-columns {
  min-width: 0;
  height: auto;
  overflow: visible;
  flex-direction: column;
  gap: 0.85rem;
}

.current-tags,
.suggested-tags {
  min-width: 0;
  overflow: visible;
}

.suggested-tags {
  padding-top: 0.8rem;
  border-top: 1px solid var(--border);
}

.tags-header {
  margin-bottom: 0.55rem;
}

.tags-header h4 {
  margin: 0;
  color: var(--foreground);
  font-size: var(--app-text-xs);
  font-weight: 650;
}

.header-left {
  gap: 0.4rem;
}

.tags-content {
  min-height: 1.75rem;
  align-content: flex-start;
  gap: 0.35rem;
  flex-wrap: wrap;
}
</style>
