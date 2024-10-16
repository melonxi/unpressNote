<template>
  <div class="card flashcards-section">
    <h3>闪卡</h3>
    <div v-if="flashcards && flashcards.length > 0" class="flashcards-list">
      <el-collapse v-model="activeFlashcards">
        <el-collapse-item v-for="(flashcard, index) in flashcards" :key="flashcard.id" :name="index">
          <template #title>
            <div class="flashcard-question"><strong>Q:</strong> {{ flashcard.question }}</div>
          </template>
          <div class="flashcard-answer"><strong>A:</strong> {{ flashcard.answer }}</div>
          <div class="flashcard-actions">
            <el-button @click.stop="editFlashcard(flashcard)" size="small">编辑</el-button>
            <el-button @click.stop="removeFlashcard(flashcard.id)" size="small" type="danger">删除</el-button>
          </div>
        </el-collapse-item>
      </el-collapse>
    </div>
    <div v-else class="no-flashcards-message">
      当前笔记还没有闪卡。您可以生成新的闪卡或手动添加。
    </div>
    <div class="flashcards-actions">
      <el-input-number
        v-model="flashcardsToGenerate"
        :min="1"
        :max="10"
        size="small"
        style="width: 120px; margin-right: 10px;"
      ></el-input-number>
      <el-button @click="retryGeneration" size="small" type="info" v-if="generatedFlashcards.length > 0">
        重新生成
      </el-button>
      <el-button @click="generateFlashcards" :loading="isGeneratingFlashcards" size="small">
        {{ isGeneratingFlashcards ? '生成中...' : '生成闪卡' }}
      </el-button>
      <el-button @click="addNewFlashcard" size="small">添加闪卡</el-button>
    </div>
    <div v-if="generatedFlashcards.length > 0" class="generated-flashcards">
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
      <el-button @click="retryGeneration" size="small" type="info">重新生成</el-button>
      <el-button @click="discardGeneratedFlashcards" size="small" type="warning">放弃候选闪卡</el-button>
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

// 计算属性：获取闪卡数据
const flashcards = computed(() => flashcardsData.value)

// 定义响应式变量
const flashcardsToGenerate = ref(3) // 要生成的闪卡数量
const isGeneratingFlashcards = ref(false) // 是否正在生成闪卡
const activeFlashcards = ref([]) // 当前展开的闪卡
const flashcardDialogVisible = ref(false) // 闪卡编辑对话框是否可见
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
    flashcardsData.value = overview.flashcards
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
 * @param {number} index - 要编辑的闪卡索引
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

// 组件挂载时，如果有当前笔记 ID，则更新闪卡数据
onMounted(async () => {
  if (currentNoteId.value) {
    await updateFlashcards(currentNoteId.value)
  }
})
</script>

<style scoped>
.card {
  background-color: #fff;
  border-radius: 8px;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12), 0 1px 2px rgba(0, 0, 0, 0.24);
  padding: 16px;
  transition: all 0.3s cubic-bezier(.25,.8,.25,1);
}

.card:hover {
  box-shadow: 0 14px 28px rgba(0,0,0,0.25), 0 10px 10px rgba(0,0,0,0.22);
}

.card h3 {
  margin-top: 0;
  margin-bottom: 12px;
  font-size: 1.2em;
  color: #333;
  font-weight: 600;
}

.flashcards-list {
  max-height: 400px;
  overflow-y: auto;
  margin-top: 10px;
}

.flashcard-item {
  margin-bottom: 10px;
}

.flashcard-content {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.flashcard-question, .flashcard-answer {
  font-size: 0.9em;
  line-height: 1.4;
  margin: 0;
}

.flashcard-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 8px;
}

.flashcard-actions .el-button {
  margin-left: 8px;
}

.flashcards-actions {
  display: flex;
  align-items: center;
  margin-bottom: 10px;
}

.generated-flashcards {
  margin-top: 20px;
  margin-bottom: 20px;
}

.generated-flashcards h4 {
  margin-bottom: 10px;
}

/* 添加滚动条样式 */
.flashcards-list::-webkit-scrollbar {
  width: 6px;
}

.flashcards-list::-webkit-scrollbar-track {
  background: #f1f1f1;
}

.flashcards-list::-webkit-scrollbar-thumb {
  background: #888;
  border-radius: 3px;
}

.flashcards-list::-webkit-scrollbar-thumb:hover {
  background: #555;
}

/* 优化折叠面板样式 */
:deep(.el-collapse-item__header) {
  font-size: 0.9em;
  padding: 8px;
}

:deep(.el-collapse-item__content) {
  padding: 8px;
  font-size: 0.9em;
}

.no-flashcards-message {
  text-align: center;
  color: #909399;
  padding: 20px;
  font-size: 14px;
}
</style>
