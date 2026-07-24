<template>
  <div class="section-card flashcards-section">
    <div class="flashcards-container">
      <div class="generated-content">
        <div class="generated-flashcards-grid">
          <!-- 操作卡片始终在第一个位置 -->
          <div class="flashcard-item generated actions-flashcard">
            <div class="flashcard-content">
              <div class="action-row">
                <!-- 只在有候选闪卡时显示重新生成 -->
                <div v-if="generatedFlashcards.length > 0" 
                     class="action-item" 
                     @click="retryGeneration">
                  <magic theme="outline" size="24" fill="#333"/>
                  <div>重新生成</div>
                </div>
                <!-- 没有候选闪卡时，添加卡片占据整行 -->
                <template v-if="generatedFlashcards.length === 0">
                  <div class="action-item" @click="addNewFlashcard">
                    <Add theme="outline" size="24" fill="#333"/>
                    <div>添加卡片</div>
                  </div>
                </template>
                <!-- 有候选闪卡时，显示分隔线和添加卡片 -->
                <template v-else>
                  <div class="action-separator-vertical"></div>
                  <div class="action-item" @click="addNewFlashcard">
                    <Add theme="outline" size="24" fill="#333"/>
                    <div>添加卡片</div>
                  </div>
                </template>
              </div>
              <div class="action-separator"></div>
              <div class="action-row">
                <!-- 生成卡片始终显示 -->
                <div class="action-item" @click="generateFlashcards">
                  <loading v-if="isGeneratingFlashcards" 
                          theme="outline" 
                          size="24"
                          fill="#333"
                          class="loading-icon" />
                  <magic v-else 
                         theme="outline" 
                         size="24" 
                         fill="#333"/>
                  <div>{{ isGeneratingFlashcards ? '生成中...' : '生成卡片' }}</div>
                </div>
                <!-- 只在有候选闪卡时显示分隔线和放弃候选 -->
                <template v-if="generatedFlashcards.length > 0">
                  <div class="action-separator-vertical"></div>
                  <div class="action-item" @click="discardGeneratedFlashcards">
                    <el-icon :size="24"><Close /></el-icon>
                    <div>放弃候选</div>
                  </div>
                </template>
              </div>
            </div>
          </div>
          
          <!-- 候选闪卡列表 -->
          <div v-for="(flashcard, index) in generatedFlashcards" 
               :key="index" 
               class="flashcard-item generated">
            <div class="flashcard-content">
              <div class="flashcard-question">
                <strong>Q:</strong> {{ flashcard.question }}
              </div>
              <div class="flashcard-answer">
                <strong>A:</strong> {{ flashcard.answer }}
              </div>
            </div>
            <div class="flashcard-actions">
              <el-button @click="addGeneratedFlashcard(flashcard)" size="small" type="primary">添加</el-button>
              <el-button @click="discardSingleFlashcard(index)" size="small" type="danger">放弃</el-button>
            </div>
          </div>
        </div>
      </div>
      
      <div class="main-flashcards">
        <div v-if="flashcards && flashcards.length > 0" class="flashcards-grid">
          <div v-for="flashcard in flashcards" :key="flashcard.id" class="flashcard-wrapper">
            <div class="flashcard" :class="{ 'is-flipped': flashcard.isFlipped }" @click="toggleFlashcard(flashcard)">
              <div class="flashcard-front">
                <div class="flashcard-content">
                  <strong>Q:</strong> {{ flashcard.question }}
                </div>
              </div>
              <div class="flashcard-back">
                <div class="flashcard-content">
                  <strong>A:</strong> {{ flashcard.answer }}
                </div>
              </div>
            </div>
            <div class="flashcard-actions">
              <el-button @click.stop="editFlashcard(flashcard)" size="small">编辑</el-button>
              <el-button @click.stop="removeFlashcard(flashcard.id)" size="small" type="danger">删除</el-button>
            </div>
          </div>
        </div>
        
        <div v-else class="empty-state">
          暂无闪卡
        </div>
      </div>
    </div>

    <el-dialog v-model="flashcardDialogVisible" 
               title="编辑闪卡" 
               width="400px"
               class="flashcard-edit-dialog">
      <el-form :model="editingFlashcard" 
               label-position="top" 
               size="small">
        <el-form-item label="问题">
          <el-input v-model="editingFlashcard.question" 
                    type="textarea" 
                    :rows="4"
                    resize="none"
                    class="flashcard-edit-input"></el-input>
        </el-form-item>
        <el-form-item label="答案">
          <el-input v-model="editingFlashcard.answer" 
                    type="textarea" 
                    :rows="4"
                    resize="none"
                    class="flashcard-edit-input"></el-input>
        </el-form-item>
      </el-form>
      <template #footer>
        <span class="dialog-footer">
          <el-button size="small" @click="flashcardDialogVisible = false">取消</el-button>
          <el-button size="small" type="primary" @click="saveFlashcard">保存</el-button>
        </span>
      </template>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import type { JSONContent } from '@tiptap/core'
import { useNoteOverviewStore, type Flashcard, type FlashcardInput } from '@/store/noteOverviewStore'
import { useNoteStore } from '@/store/noteStore'
import { ElMessage } from 'element-plus'
import { Close } from '@element-plus/icons-vue'
import { Magic, Add, Loading } from '@icon-park/vue-next'

type FlashcardView = Flashcard & { isFlipped: boolean }
type EditableFlashcard = FlashcardInput & { id: number | null }

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

// 初始化 store
const noteOverviewStore = useNoteOverviewStore()
const noteStore = useNoteStore()

// 计算属性：获取当前笔记 ID
const currentNoteId = computed(() => noteStore.currentNoteId)
// 计算属性：获取当前笔记对象
const currentNote = computed(() => {
  const noteId = currentNoteId.value
  return noteId ? noteStore.noteTreeMap[noteId] : null
})
const currentNoteContent = computed(() => {
  const noteId = currentNoteId.value
  return noteId ? noteStore.noteContents[noteId] || null : null
})

// 使用 ref 存储闪卡数据
const flashcardsData = ref<FlashcardView[]>([])

// 计算属：获取闪卡数据
const flashcards = computed(() => flashcardsData.value)

// 定义响应式变量
const flashcardsToGenerate = ref(3) // 要生成的闪卡数量
const isGeneratingFlashcards = ref(false) // 是否正在生成闪卡
const flashcardDialogVisible = ref(false) // 闪卡编辑对话框是否见
const editingFlashcard = ref<EditableFlashcard>({ id: null, question: '', answer: '' }) // 正在编辑的闪卡

// 计算属性：获取生成的闪卡
const generatedFlashcards = computed(() => noteOverviewStore.getGeneratedFlashcards(currentNoteId.value))

// 监听当前笔记 ID 的变化，更新闪卡数据和生成的闪卡
watch(currentNoteId, async (newNoteId) => {
  if (newNoteId) {
    await updateFlashcards(newNoteId)
  }
}, { immediate: true })

/**
 * 更新闪卡数
 * @param {string} noteId - 笔记 ID
 */
async function updateFlashcards(noteId: string): Promise<void> {
  const overview = await noteOverviewStore.getNoteOverview(noteId)
  if (overview && overview.flashcards) {
    flashcardsData.value = overview.flashcards.map(flashcard => ({
      ...flashcard,
      isFlipped: false
    }))
  } else {
    flashcardsData.value = []
  }
  //console.log('Updated flashcards for note:', noteId, flashcardsData.value)
}

/**
 * 从 Tiptap JSON 结构中递归提取所有文本内容
 * @param {Object|Array} node - Tiptap JSON 结构或节点数组
 * @returns {string} 提取的文本内容
 */
function extractAllTextContent(node: JSONContent | JSONContent[] | null | undefined): string {
  if (!node) return ''

  if (Array.isArray(node)) {
    return node.map((item) => extractAllTextContent(item)).join('').trim()
  }

  let textContent = ''
  if (node.type === 'text' && node.text) {
    textContent += `${node.text} `
  } else if (node.content) {
    textContent += extractAllTextContent(node.content)
  }

  if (node.type === 'heading') {
    textContent += '\n'
  }

  return textContent.trim()
}

/**
 * 生成闪卡
 */
async function generateFlashcards() {
  const noteId = currentNoteId.value
  if (!noteId || !currentNote.value || !currentNoteContent.value) {
    ElMessage.warning('当前没有可用的笔记内容')
    return
  }

  isGeneratingFlashcards.value = true
  try {
    const textContent = extractAllTextContent(currentNoteContent.value)
    console.log('提取的文本内容:', textContent)
    const existingFlashcards = flashcards.value || []
    const generatedCards = await noteOverviewStore.generateFlashcards(
      noteId,
      textContent,
      flashcardsToGenerate.value,
      existingFlashcards
    )
    ElMessage.success(`成功生成 ${generatedCards.length} 张闪卡`)
  } catch (error) {
    console.error('生成闪卡失败:', error)
    ElMessage.error(`生成闪卡失败: ${getErrorMessage(error)}`)
  } finally {
    isGeneratingFlashcards.value = false
  }
}

/**
 * 添加生成的闪卡
 * @param {Object} flashcard - 要添加的闪卡对象
 */
async function addGeneratedFlashcard(flashcard: Flashcard): Promise<void> {
  const noteId = currentNoteId.value
  if (!noteId) return

  await noteOverviewStore.addFlashcard(noteId, flashcard)
  noteOverviewStore.removeGeneratedFlashcard(noteId, flashcard.id)
  await updateFlashcards(noteId)
  ElMessage.success('闪卡已添加')
}

/**
 * 重新生成卡
 */
async function retryGeneration() {
  noteOverviewStore.clearGeneratedFlashcards(currentNoteId.value)
  await generateFlashcards()
}

/**
 * 放弃生成的闪卡
 */
function discardGeneratedFlashcards() {
  noteOverviewStore.clearGeneratedFlashcards(currentNoteId.value)
  ElMessage.info('已放弃候选闪卡')
}

/**
 * 添加新闪卡
 * 打开编辑对话框，准备添加新闪卡
 */
function addNewFlashcard(): void {
  editingFlashcard.value = { id: null, question: '', answer: '' }
  flashcardDialogVisible.value = true
}

/**
 * 编辑现有闪卡
 * @param {Object} flashcard - 要编辑的闪卡对象
 */
function editFlashcard(flashcard: FlashcardView): void {
  editingFlashcard.value = { ...flashcard }
  flashcardDialogVisible.value = true
}

/**
 * 保存闪卡
 * 根据闪卡是否有 ID 来决定是更新还是添加新闪卡
 */
async function saveFlashcard() {
  const noteId = currentNoteId.value
  if (!noteId) return

  try {
    if (editingFlashcard.value.id) {
      await noteOverviewStore.updateFlashcard(noteId, editingFlashcard.value.id, editingFlashcard.value)
    } else {
      await noteOverviewStore.addFlashcard(noteId, editingFlashcard.value)
    }
    flashcardDialogVisible.value = false
    // 添加或更新闪卡后，重新获取闪卡表
    await updateFlashcards(noteId)
    ElMessage.success('闪卡已保存')
  } catch (error) {
    console.error('保存闪卡失败:', error)
    ElMessage.error(`保存闪卡失败: ${getErrorMessage(error)}`)
  }
}

/**
 * 删除闪卡
 * @param {string} flashcardId - 要删除的闪卡 ID
 */
async function removeFlashcard(flashcardId: number): Promise<void> {
  const noteId = currentNoteId.value
  if (!noteId) return

  try {
    await noteOverviewStore.removeFlashcard(noteId, flashcardId)
    // 删除闪卡后，重新获取闪卡列
    await updateFlashcards(noteId)
    ElMessage.success('闪卡已删除')
  } catch (error) {
    console.error('删除闪卡失败:', error)
    ElMessage.error(`删除闪卡失败: ${getErrorMessage(error)}`)
  }
}

// 添加一个新的函数来换闪卡的翻转状态
function toggleFlashcard(flashcard: FlashcardView): void {
  flashcard.isFlipped = !flashcard.isFlipped
}

/**
 * 放弃单张候选闪卡
 * @param {number} index - 要放弃的闪卡索引
 */
function discardSingleFlashcard(index: number): void {
  const flashcard = generatedFlashcards.value[index]
  if (!flashcard) return

  noteOverviewStore.removeGeneratedFlashcard(currentNoteId.value, flashcard.id)
  ElMessage.info('已放弃该候选闪卡')
}

// 组件挂载时，如果当前记 ID，则更新闪卡数据
onMounted(async () => {
  if (currentNoteId.value) {
    await updateFlashcards(currentNoteId.value)
  }
})
</script>

<style scoped>
.section-card {
  background-color: transparent;
  font-size: 12px;
  height: 100vh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.flashcards-container {
  height: 100%;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 20px;
  overflow-y: auto;
}

.main-flashcards,
.generated-content {
  width: 100%;
}

/* 修改网格布局为单列 */
.flashcards-grid,
.generated-flashcards-grid {
  display: grid;
  grid-template-columns: 1fr;
  gap: 16px;
}

.flashcard-wrapper {
  width: 100%;
}

.flashcard {
  height: 120px; /* 增加高度以适应更多内容 */
}

/* 调整生成的闪卡部分样式 */
.generated-content {
  border-bottom: 1px solid var(--el-border-color-light);
  padding-bottom: 20px;
  padding-left: 0;
  order: -1;
}

.main-flashcards {
  padding-top: 20px;
}

/* 移除响应式媒体查询，因为现在始终是单列布局 */
@media (max-width: 1200px) {
  .flashcards-container {
    flex-direction: column;
  }

  .main-flashcards,
  .generated-content {
    width: 100%;
  }
}

/* 其他样式保持不变 */
.generated-content .el-card {
  margin-bottom: 16px;
}

.generated-flashcards-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 16px;
}

.flashcard-item {
  margin-bottom: 0;
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.flashcard-item .flashcard-content {
  flex-grow: 1;
  padding: 8px;
  background-color: var(--el-bg-color);
}

.flashcard-item .flashcard-question,
.flashcard-item .flashcard-answer {
  font-size: 12px;
  line-height: 1.3;
  margin-bottom: 8px;
}

.flashcard-item .flashcard-actions {
  display: flex;
  justify-content: flex-end;
  padding: 8px;
  background-color: var(--el-bg-color-secondary);
}

.flashcard-item .flashcard-actions .el-button {
  margin-left: 8px;
}

.flashcards-container.with-generated .flashcards-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 16px;
}

.flashcards-container.with-generated .flashcard-wrapper {
  width: 100%;
}

.flashcards-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 16px;
}

.flashcard-wrapper {
  width: 100%;
  perspective: 1000px;
  border-radius: 8px;

}

.flashcard {
  position: relative;
  width: 100%;
  height: 100px; 
  cursor: pointer;
  transform-style: preserve-3d;
  transition: transform 0.6s;
}

.flashcard.is-flipped {
  transform: rotateY(180deg);
}

.flashcard-front,
.flashcard-back {
  position: absolute;
  width: 100%;
  height: 100%;
  backface-visibility: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 8px; /* 添加这一行，让前后面都有圆角 */
  padding: 8px; 
  background-color: var(--el-bg-color);
}

.flashcard-back {
  transform: rotateY(180deg);
}

.flashcard-content {
  text-align: center;
  font-size: 12px; 
  line-height: 1.3; 
  overflow-y: auto;  /* 添加垂直滚动 */
  max-height: 100%;  /* 限制最大高度 */
  padding: 8px;
  word-break: break-word;  /* 确保长单词会换行 */
}

.flashcard-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 8px;
  padding: 8px;
  background-color: var(--el-bg-color-secondary);
}

.flashcard-actions .el-button {
  margin-left: 8px;
}

.section-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
  margin-bottom: 16px;
}

.generated-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

/* 添加滚动条样式 */
.flashcards-container {
  scrollbar-width: thin;
  scrollbar-color: var(--el-border-color-darker) transparent;
}

.flashcards-container::-webkit-scrollbar {
  width: 6px;
}

.flashcards-container::-webkit-scrollbar-track {
  background: transparent;
}

.flashcards-container::-webkit-scrollbar-thumb {
  background-color: var(--el-border-color-darker);
  border-radius: 3px;
}

.flashcards-container::-webkit-scrollbar-thumb:hover {
  background-color: var(--el-border-color-dark);
}

/* 候选闪卡的样式 */
.flashcard-item.generated {
  border: 1px dashed var(--el-color-primary-light-5);
  background-color: var(--el-color-primary-light-9);
  position: relative;
}

/* 添加"候选"标记 */
.flashcard-item.generated::before {
  content: '候选';
  position: absolute;
  top: 8px;
  right: 8px;
  font-size: 12px;
  padding: 2px 6px;
  background-color: var(--el-color-primary-light-5);
  color: var(--el-color-primary);
  border-radius: 4px;
  opacity: 0.8;
}

/* 调整候选闪卡的内容区域，为标记留出空间 */
.flashcard-item.generated .flashcard-content {
  padding-top: 32px;
}

/* 候选闪卡的操作按区域 */
.flashcard-item.generated .flashcard-actions {
  background-color: var(--el-color-primary-light-8);
  border-top: 1px dashed var(--el-color-primary-light-5);
}

/* 操作卡片的样式（重新生成和放弃候选的卡片） */
.flashcard-item.generated.actions-flashcard {
  border-style: solid;
  background-color: var(--el-bg-color);
}

.flashcard-item.generated.actions-flashcard::before {
  display: none;
}

/* 通用的操作卡片样式 */
.actions-flashcard {
  border: 1px solid var(--el-border-color-light) !important;
  background-color: var(--el-bg-color) !important;
}

.actions-flashcard .flashcard-content {
  height: 100%;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 12px;
  padding: 16px !important;
}

.action-item {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  padding: 8px;
  border-radius: 4px;
  transition: background-color 0.3s;
}

.action-item:hover {
  background-color: var(--el-color-primary-light-9);
}

.action-separator {
  height: 1px;
  background-color: var(--el-border-color-light);
  margin: 4px 0;
}

/* 生成闪卡的输入框和按钮组合 */
.action-item.generate-flashcards {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.action-item.generate-flashcards .el-input-number {
  width: 120px;
}

/* 移除候选闪卡操作卡片的特殊标记 */
.flashcard-item.generated.actions-flashcard::before,
.actions-flashcard::before {
  display: none;
}

/* 操作行样式 */
.action-row {
  display: flex;
  align-items: center;
  width: 100%;
}

/* 垂直分隔线 */
.action-separator-vertical {
  width: 1px;
  height: 24px;
  background-color: var(--el-border-color-light);
  margin: 0 8px;
}

/* 调整操作项样 */
.action-item {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
  padding: 8px;
  border-radius: 4px;
  transition: background-color 0.3s;
}

/* 确保操作卡片始终显示 */
.flashcard-item.generated.actions-flashcard {
  display: flex !important;
}

/* 调整操作卡片内容布局 */
.actions-flashcard .flashcard-content {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 16px;
}

/* 添加加载图标的动画 */
.loading-icon {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

/* 编辑对话框样式优化 */

/* 为闪卡内容添加滚动条样式 */
.flashcard-content::-webkit-scrollbar {
  width: 4px;
}

.flashcard-content::-webkit-scrollbar-track {
  background: transparent;
}

.flashcard-content::-webkit-scrollbar-thumb {
  background-color: var(--el-border-color-darker);
  border-radius: 2px;
}

.flashcard-content::-webkit-scrollbar-thumb:hover {
  background-color: var(--el-border-color-dark);
}

</style>
