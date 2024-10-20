<template>
  <div class="section-card flashcards-section">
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
    <div v-else class="no-flashcards-message">
      当前笔记还没有闪卡。您可以生成新的闪卡或手动添加。
    </div>
    <div class="section-actions">
      <el-input-number
        v-model="flashcardsToGenerate"
        :min="1"
        :max="10"
        size="small"
        style="width: 120px; margin-right: 10px;"
      ></el-input-number>
      <el-button @click="generateFlashcards" :loading="isGeneratingFlashcards" size="small">
        {{ isGeneratingFlashcards ? '生成中...' : '生成闪卡' }}
      </el-button>
      <el-button @click="addNewFlashcard" size="small">添加闪卡</el-button>
    </div>
    <div v-if="generatedFlashcards.length > 0" class="generated-content">
      <h4>新生成的闪卡</h4>
      <el-card v-for="(flashcard, index) in generatedFlashcards" :key="index" class="flashcard-item">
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
          <el-button @click="editGeneratedFlashcard(index)" size="small">编辑</el-button>
        </div>
      </el-card>
      <div class="generated-actions">
        <el-button @click="retryGeneration" size="small" type="info">重新生成</el-button>
        <el-button @click="discardGeneratedFlashcards" size="small" type="warning">放弃候选闪卡</el-button>
      </div>
    </div>
  </div>

  <el-dialog v-model="flashcardDialogVisible" title="编辑闪卡" width="50%">
    <el-form :model="editingFlashcard" label-width="80px">
      <el-form-item label="问题">
        <el-input v-model="editingFlashcard.question" type="textarea" :rows="3"></el-input>
      </el-form-item>
      <el-form-item label="答案">
        <el-input v-model="editingFlashcard.answer" type="textarea" :rows="3"></el-input>
      </el-form-item>
    </el-form>
    <template #footer>
      <span class="dialog-footer">
        <el-button @click="flashcardDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveFlashcard">保存</el-button>
      </span>
    </template>
  </el-dialog>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useNoteOverviewStore } from '@/store/noteOverviewStore'
import { useNoteStore } from '@/store/noteStore'
import { ElMessage } from 'element-plus'

// 初始化 store
const noteOverviewStore = useNoteOverviewStore()
const noteStore = useNoteStore()

// 计算属性：获取当前笔记 ID
const currentNoteId = computed(() => noteStore.currentNoteId)
// 计算属性：获取当前笔记对象
const currentNote = computed(() => noteStore.noteTreeMap[currentNoteId.value])
const currentNoteContent = computed(() => noteStore.noteContents[currentNoteId.value])

// 使用 ref 存储闪卡数据
const flashcardsData = ref([])

// 计算属：获取闪卡数据
const flashcards = computed(() => flashcardsData.value)

// 定义响应式变量
const flashcardsToGenerate = ref(3) // 要生成的闪卡数量
const isGeneratingFlashcards = ref(false) // 是否正在生成闪卡
const activeFlashcards = ref([]) // 当前展开的闪卡
const flashcardDialogVisible = ref(false) // 闪卡编辑对话框是否见
const editingFlashcard = ref({ id: null, question: '', answer: '' }) // 正在编辑的闪卡

// 计算属性：获取生成的闪卡
const generatedFlashcards = computed(() => noteOverviewStore.getGeneratedFlashcards(currentNoteId.value))

// 监听当前笔记 ID 的变化，更新闪卡数据和生成的闪卡
watch(currentNoteId, async (newNoteId) => {
  if (newNoteId) {
    await updateFlashcards(newNoteId)
  }
}, { immediate: true })

/**
 * 更新闪卡数据
 * @param {string} noteId - 笔记 ID
 */
async function updateFlashcards(noteId) {
  const overview = await noteOverviewStore.getNoteOverview(noteId)
  if (overview && overview.flashcards) {
    flashcardsData.value = overview.flashcards.map(flashcard => ({
      ...flashcard,
      isFlipped: false
    }))
  } else {
    flashcardsData.value = []
  }
  console.log('Updated flashcards for note:', noteId, flashcardsData.value)
}

/**
 * 从 Tiptap JSON 结构中递归提取所有文本内容
 * @param {Object|Array} node - Tiptap JSON 结构或节点数组
 * @returns {string} 提取的文本内容
 */
function extractAllTextContent(node) {
  let textContent = '';

  if (Array.isArray(node)) {
    // 如果是数组，递归处理每个元素
    node.forEach(item => {
      textContent += extractAllTextContent(item);
    });
  } else if (typeof node === 'object' && node !== null) {
    if (node.type === 'text' && node.text) {
      // 如果是文本节点，直接添加文本内容
      textContent += node.text + ' ';
    } else if (node.content) {
      // 如果有子内容，递归处理
      textContent += extractAllTextContent(node.content);
    }

    // 对于标题，我们可以添加额外的换行
    if (node.type === 'heading') {
      textContent += '\n';
    }
  }

  return textContent.trim();
}

/**
 * 生成闪卡
 */
async function generateFlashcards() {
  if (!currentNote.value || !currentNoteContent.value) {
    ElMessage.warning('当前没有可用的笔记内容')
    return
  }

  isGeneratingFlashcards.value = true
  try {
    const docContent = currentNoteContent.value
    const textContent = extractAllTextContent(docContent)
    console.log('提取的文本内容:', textContent)
    const existingFlashcards = flashcards.value || []
    const generatedCards = await noteOverviewStore.generateFlashcards(
      currentNoteId.value,
      textContent,
      flashcardsToGenerate.value,
      existingFlashcards
    )
    ElMessage.success(`成功生成 ${generatedCards.length} 张闪卡`)
  } catch (error) {
    console.error('生成闪卡失败:', error)
    ElMessage.error(`生成闪卡失败: ${error.message}`)
  } finally {
    isGeneratingFlashcards.value = false
  }
}

/**
 * 添加生成的闪卡
 * @param {Object} flashcard - 要添加的闪卡对象
 */
async function addGeneratedFlashcard(flashcard) {
  await noteOverviewStore.addFlashcard(currentNoteId.value, flashcard)
  await noteOverviewStore.removeGeneratedFlashcard(currentNoteId.value, flashcard.id)
  await updateFlashcards(currentNoteId.value)
  ElMessage.success('闪卡已添加')
}

/**
 * 编辑生成的闪卡
 * @param {number} index - 要编��的闪卡索引
 */
function editGeneratedFlashcard(index) {
  editingFlashcard.value = { ...generatedFlashcards.value[index] }
  flashcardDialogVisible.value = true
}

/**
 * 重新生成闪卡
 */
async function retryGeneration() {
  await noteOverviewStore.clearGeneratedFlashcards(currentNoteId.value)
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
async function addNewFlashcard() {
  editingFlashcard.value = { id: null, question: '', answer: '' }
  flashcardDialogVisible.value = true
}

/**
 * 编辑现有闪卡
 * @param {Object} flashcard - 要编辑的闪卡对象
 */
async function editFlashcard(flashcard) {
  editingFlashcard.value = { ...flashcard }
  flashcardDialogVisible.value = true
}

/**
 * 保存闪卡
 * 根据闪卡是否有 ID 来决定是更新还是添加新闪卡
 */
async function saveFlashcard() {
  try {
    if (editingFlashcard.value.id) {
      await noteOverviewStore.updateFlashcard(currentNoteId.value, editingFlashcard.value.id, editingFlashcard.value)
    } else {
      await noteOverviewStore.addFlashcard(currentNoteId.value, editingFlashcard.value)
    }
    flashcardDialogVisible.value = false
    // 添加或更新闪卡后，重新获取闪卡列表
    await updateFlashcards(currentNoteId.value)
    ElMessage.success('闪卡已保存')
  } catch (error) {
    console.error('保存闪卡失败:', error)
    ElMessage.error(`保存闪卡失败: ${error.message}`)
  }
}

/**
 * 删除闪卡
 * @param {string} flashcardId - 要删除的闪卡 ID
 */
async function removeFlashcard(flashcardId) {
  try {
    await noteOverviewStore.removeFlashcard(currentNoteId.value, flashcardId)
    // 删除闪卡后，重新获取闪卡列表
    await updateFlashcards(currentNoteId.value)
    ElMessage.success('闪卡已删除')
  } catch (error) {
    console.error('删除闪卡失败:', error)
    ElMessage.error(`删除闪卡失败: ${error.message}`)
  }
}

// 添加一个新的函数来切换闪卡的翻转状态
function toggleFlashcard(flashcard) {
  flashcard.isFlipped = !flashcard.isFlipped
}

// 组件挂载时，如果有当前记 ID，则更新闪卡数据
onMounted(async () => {
  if (currentNoteId.value) {
    await updateFlashcards(currentNoteId.value)
  }
})
</script>

<style scoped>
.section-card {
  border-radius: 8px;
  padding: 16px;
  margin-bottom: 16px;
  background-color: transparent;
  box-shadow: none;
  font-size: 12px;
  height: 100%;
  display: flex;
  flex-direction: column;
}

.flashcards-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  margin-top: 16px;
}

.flashcard-wrapper {
  width: calc(25% - 12px); 
  perspective: 1000px;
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
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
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
}

.flashcard-actions {
  display: flex;
  justify-content: center;
  margin-top: 8px;
}

.flashcard-actions .el-button {
  margin: 0 4px;
}

.section-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
  margin-bottom: 16px;
}

.generated-content {
  margin-top: 20px;
  border-top: 1px solid var(--el-border-color-light);
  padding-top: 20px;
}

.generated-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 16px;
}

/* 添加滚动条样式 */
.flashcards-grid::-webkit-scrollbar {
  width: 6px;
}

.flashcards-grid::-webkit-scrollbar-track {
  background: #f1f1f1;
}

.flashcards-grid::-webkit-scrollbar-thumb {
  background: #888;
  border-radius: 3px;
}

.flashcards-grid::-webkit-scrollbar-thumb:hover {
  background: #555;
}

/* 响应式布局 */
@media (max-width: 1200px) {
  .flashcard-wrapper {
    width: calc(33.33% - 11px); 
  }
}

@media (max-width: 992px) { 
  .flashcard-wrapper {
    width: calc(50% - 8px);
  }
}

@media (max-width: 768px) {
  .flashcard-wrapper {
    width: 100%;
  }
}

.no-flashcards-message {
  text-align: center;
  color: #909399;
  padding: 20px;
  font-size: 12px;
}

.el-button {
  font-size: 12px;
}
</style>

