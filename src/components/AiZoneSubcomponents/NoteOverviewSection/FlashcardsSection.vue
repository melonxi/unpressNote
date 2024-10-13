<template>
  <div class="card flashcards-section">
    <h3>闪卡</h3>
    <div class="flashcards-list" v-if="noteOverview && noteOverview.flashcards">
      <el-collapse v-model="activeFlashcards">
        <el-collapse-item v-for="(flashcard, index) in noteOverview.flashcards" :key="flashcard.id" :name="index">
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

const props = defineProps({
  currentNoteId: {
    type: String,
    required: true
  },
  noteOverview: {
    type: Object,
    required: true
  },
  currentNote: {  // 添加这个 prop 定义
    type: Object,
    required: true
  },
  noteTags: {  // 添加这个 prop 定义
    type: Array,
    default: () => []
  }
})

const emit = defineEmits(['fetchNoteDetails'])

const noteOverviewStore = useNoteOverviewStore()
const noteStore = useNoteStore()

const flashcardsToGenerate = ref(3)
const isGeneratingFlashcards = ref(false)
const activeFlashcards = ref([])
const flashcardDialogVisible = ref(false)
const editingFlashcard = ref({ id: null, question: '', answer: '' })
const generatedFlashcards = computed(() => noteOverviewStore.getGeneratedFlashcards(props.currentNoteId))

async function generateFlashcards() {
  if (!props.currentNote || !props.currentNote.content) {
    ElMessage.warning('当前没有可用的笔记内容')
    return
  }

  isGeneratingFlashcards.value = true
  try {
    const docContent = props.currentNote.content
    const existingFlashcards = props.noteOverview?.flashcards || []
    const generatedCards = await noteOverviewStore.generateFlashcards(
      props.currentNoteId,
      docContent,
      flashcardsToGenerate.value,
      existingFlashcards
    )
    // 生成后立即保存到 store
    noteOverviewStore.setGeneratedFlashcards(props.currentNoteId, generatedCards)
    ElMessage.success(`成功生成 ${generatedCards.length} 张闪卡`)
  } catch (error) {
    console.error('生成闪卡失败:', error)
    ElMessage.error(`生成闪卡失败: ${error.message}`)
  } finally {
    isGeneratingFlashcards.value = false
  }
}

async function addGeneratedFlashcard(flashcard) {
  await noteOverviewStore.addFlashcard(props.currentNoteId, flashcard)
  await noteOverviewStore.removeGeneratedFlashcard(props.currentNoteId, flashcard.id)
  emit('fetchNoteDetails')
  ElMessage.success('闪卡已添加')
}

function editGeneratedFlashcard(index) {
  editingFlashcard.value = { ...generatedFlashcards.value[index] }
  flashcardDialogVisible.value = true
}

async function retryGeneration() {
  await noteOverviewStore.clearGeneratedFlashcards(props.currentNoteId)
  await generateFlashcards()
}

function discardGeneratedFlashcards() {
  noteOverviewStore.clearGeneratedFlashcards(props.currentNoteId)
  ElMessage.info('已放弃候选闪卡')
}

async function addNewFlashcard() {
  editingFlashcard.value = { id: null, question: '', answer: '' }
  flashcardDialogVisible.value = true
}

async function editFlashcard(flashcard) {
  editingFlashcard.value = { ...flashcard }
  flashcardDialogVisible.value = true
}

async function saveFlashcard() {
  if (editingFlashcard.value.id) {
    await noteOverviewStore.updateFlashcard(props.currentNoteId, editingFlashcard.value.id, editingFlashcard.value)
  } else {
    await noteOverviewStore.addFlashcard(props.currentNoteId, editingFlashcard.value)
  }
  flashcardDialogVisible.value = false
  emit('fetchNoteDetails')
}

async function removeFlashcard(flashcardId) {
  await noteOverviewStore.removeFlashcard(props.currentNoteId, flashcardId)
  emit('fetchNoteDetails')
}

watch(() => props.currentNoteId, (newNoteId) => {
  if (newNoteId) {
    // 切换笔记时，只需要获取新笔记的候选闪卡
    const savedFlashcards = noteOverviewStore.getGeneratedFlashcards(newNoteId)
    noteOverviewStore.setGeneratedFlashcards(newNoteId, savedFlashcards)
  }
})

onMounted(() => {
  noteOverviewStore.clearGeneratedFlashcards(props.currentNoteId)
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
</style>
