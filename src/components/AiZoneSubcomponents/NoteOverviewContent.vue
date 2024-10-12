<template>
  <div class="note-overview-content" v-if="currentNote">
    <div class="card overview-section">
      <h3>{{ currentNote.title }}</h3>
      <div class="overview-container">
        <el-input
          v-if="isEditing"
          v-model="editableSummary"
          type="textarea"
          :rows="4"
          placeholder="Note overview"
        />
        <div v-else-if="isGenerating" class="generating-summary">
          <Text :text="generatingOverview" />
        </div>
        <div v-else class="summary-display">{{ editableSummary || 'No overview available' }}</div>
      </div>
      <div class="overview-actions">
        <el-button v-if="isEditing" @click="saveSummary" type="primary" size="small">保存</el-button>
        <el-button v-if="isEditing" @click="cancelEditing" size="small">取消</el-button>
        <el-button v-else @click="startEditing" size="small" class="edit-button">编辑</el-button>
        <el-button class="generate-btn" @click="generateOverview" :loading="isGenerating" size="small">
          {{ isGenerating ? '生成中...' : '生成总结' }}
        </el-button>
        <el-button v-if="isGenerating" @click="stopGeneration" type="warning" size="small">停止</el-button>
      </div>
    </div>

    <div class="card related-chats-section">
      <h3>Related Chats</h3>
      <ul class="related-chats-list">
        <li v-for="chat in relatedChats" :key="chat.id">{{ chat.title }}</li>
      </ul>
    </div>

    <div class="card tags-section">
      <div class="tags">
        <el-input
          ref="InputRef"
          v-model="inputValue"
          class="tag-input"
          size="small"
          placeholder="Add new tag"
          @keyup.enter="handleInputConfirm"
          @blur="handleInputConfirm"
        />
        <el-tag
          v-for="tag in noteTags"
          :key="tag.id"
          closable
          @close="removeTag(tag.id)"
        >
          {{ tag.name }}
        </el-tag>
      </div>
    </div>

    <div class="card keywords-section">
      <h3>Keywords</h3>
      <div class="keywords">
        <el-tag
          v-for="keyword in keywords"
          :key="keyword"
          closable
          @close="removeKeyword(keyword)"
        >
          {{ keyword }}
        </el-tag>
      </div>
      <div class="keyword-actions">
        <el-input
          v-model="newKeyword"
          placeholder="Add new keyword"
          @keyup.enter="addKeyword"
        />
        <el-button @click="generateKeywords" :loading="isGeneratingKeywords">
          {{ isGeneratingKeywords ? 'Generating...' : 'Generate Keywords' }}
        </el-button>
      </div>
    </div>

    <div class="card flashcards-container">
      <h3>闪卡</h3>
      <div class="flashcards-actions">
        <el-input-number
          v-model="flashcardsToGenerate"
          :min="1"
          :max="10"
          size="small"
          style="width: 120px; margin-right: 10px;"
        ></el-input-number>
        <el-button @click="generateFlashcards" :loading="isGeneratingFlashcards">
          {{ isGeneratingFlashcards ? '生成中...' : '生成闪卡' }}
        </el-button>
        <el-button @click="addNewFlashcard">添加闪卡</el-button>
      </div>
      <div class="flashcards-list" v-if="noteOverview && noteOverview.flashcards">
        <el-collapse v-model="activeFlashcards">
          <el-collapse-item v-for="(flashcard, index) in noteOverview.flashcards" :key="flashcard.id" :name="index">
            <template #title>
              <div class="flashcard-question">{{ flashcard.question }}</div>
            </template>
            <div class="flashcard-answer">{{ flashcard.answer }}</div>
            <div class="flashcard-actions">
              <el-button @click.stop="editFlashcard(flashcard)" size="small">编辑</el-button>
              <el-button @click.stop="removeFlashcard(flashcard.id)" size="small" type="danger">删除</el-button>
            </div>
          </el-collapse-item>
        </el-collapse>
      </div>
    </div>
  </div>
  <div v-else class="empty-state">
    <p>No note selected</p>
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
import { ref, computed, onMounted, watch, nextTick, onBeforeMount } from 'vue'
import { useRoute } from 'vue-router'
import { useNoteStore } from '@/store/noteStore'
import { useTagStore } from '@/store/tagStore'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteOverviewStore } from '@/store/noteOverviewStore'
import { useAIStore } from '@/store/aiChatStore'
import { ElInput, ElTag, ElButton, ElMessage } from 'element-plus'
import Text from './Text.vue'

const route = useRoute()
const noteStore = useNoteStore()
const tagStore = useTagStore()
const docChatStore = useDocChatStore()
const noteOverviewStore = useNoteOverviewStore()
const aiStore = useAIStore()

const currentNoteId = computed(() => noteOverviewStore.currentNoteId)
const currentNote = computed(() => noteStore.noteTreeMap[currentNoteId.value])

const noteTags = ref([])
const noteOverview = ref(null)
const relatedChats = ref([])

const inputValue = ref('')
const InputRef = ref(null)

const editableSummary = ref('')
const isEditing = ref(false)

const generatingOverview = ref('')
const isGenerating = ref(false)
const isInterrupted = ref(false)

const keywords = ref([])
const flashcards = ref([])
const newKeyword = ref('')
const newFlashcard = ref({ question: '', answer: '' })

const isGeneratingKeywords = ref(false)
const isGeneratingFlashcards = ref(false)

const activeFlashcards = ref([]) // 用于控制哪些闪卡是展开的

const flashcardDialogVisible = ref(false)
const editingFlashcard = ref({ id: null, question: '', answer: '' })

const flashcardsToGenerate = ref(3) // Default to 3 flashcards

onBeforeMount(async () => {
  await tagStore.fetchTags()
})

async function fetchNoteDetails() {
  if (currentNoteId.value) {
    await tagStore.fetchTags()
    noteTags.value = await tagStore.getTagsForNote(currentNoteId.value)
    noteOverview.value = await noteOverviewStore.getNoteOverview(currentNoteId.value)
    editableSummary.value = noteOverview.value ? noteOverview.value.summary : ''
    relatedChats.value = docChatStore.docChats.filter(chat => chat.noteId === currentNoteId.value)
    keywords.value = noteOverview.value ? noteOverview.value.keywords : []
    flashcards.value = noteOverview.value ? noteOverview.value.flashcards : []
  }
}

onMounted(() => {
  fetchNoteDetails()
})

watch(currentNoteId, () => {
  fetchNoteDetails()
})

async function removeTag(tagId) {
  await tagStore.removeTagFromNote(currentNoteId.value, tagId)
  await fetchNoteDetails()
}

async function handleInputConfirm() {
  if (inputValue.value) {
    let tag = tagStore.tags.find(t => t.name === inputValue.value)
    if (!tag) {
      tag = await tagStore.addTag({ name: inputValue.value })
    }
    await tagStore.addTagToNote(currentNoteId.value, tag.id)
    await fetchNoteDetails()
  }
  inputValue.value = '' // 清空输入框，而不是隐藏它
}

async function generateOverview() {
  if (!currentNote.value) return

  generatingOverview.value = ''
  isGenerating.value = true
  isInterrupted.value = false

  const noteContent = currentNote.value.content
  const prompt = `请总结以下笔记内容，生成一个100字左右的简洁的概述：\n\n${noteContent}`

  try {
    const { response, isComplete } = await aiStore.singleTurnConversation(
      prompt,
      async (chunk) => {
        generatingOverview.value += chunk
        await nextTick()
      }
    )
    
    if (isComplete && !isInterrupted.value) {
      await noteOverviewStore.addOrUpdateNoteOverview(currentNoteId.value, response)
      editableSummary.value = response
      ElMessage.success('概述生成成功')
    } else if (isInterrupted.value) {
      ElMessage.warning('概述生成被中断')
    } else {
      ElMessage.warning('概述生成不完整，请重试')
    }
  } catch (error) {
    console.error('生成概述失败:', error)
    ElMessage.error('生成概述失败')
  } finally {
    isGenerating.value = false
  }
}

function stopGeneration() {
  isInterrupted.value = true
  aiStore.stopGeneration()
}

function startEditing() {
  isEditing.value = true
}

function cancelEditing() {
  isEditing.value = false
  editableSummary.value = noteOverview.value ? noteOverview.value.summary : ''
}

async function saveSummary() {
  try {
    await noteOverviewStore.addOrUpdateNoteOverview(currentNoteId.value, editableSummary.value)
    isEditing.value = false
    ElMessage.success('Summary saved successfully')
    await fetchNoteDetails()
  } catch (error) {
    console.error('Failed to save summary:', error)
    ElMessage.error('Failed to save summary')
  }
}

async function addKeyword() {
  if (newKeyword.value.trim()) {
    await noteOverviewStore.addKeyword(currentNoteId.value, newKeyword.value.trim())
    newKeyword.value = ''
    await fetchNoteDetails()
  }
}

async function removeKeyword(keyword) {
  await noteOverviewStore.removeKeyword(currentNoteId.value, keyword)
  await fetchNoteDetails()
}

async function addFlashcard() {
  if (newFlashcard.value.question.trim() && newFlashcard.value.answer.trim()) {
    await noteOverviewStore.addFlashcard(currentNoteId.value, {
      id: Date.now(), // Simple unique ID generation
      ...newFlashcard.value
    })
    newFlashcard.value = { question: '', answer: '' }
    await fetchNoteDetails()
  }
}

async function removeFlashcard(flashcardId) {
  await noteOverviewStore.removeFlashcard(currentNoteId.value, flashcardId)
  await fetchNoteDetails()
}

async function updateFlashcard(flashcardId, updatedFlashcard) {
  await noteOverviewStore.updateFlashcard(currentNoteId.value, flashcardId, updatedFlashcard)
  await fetchNoteDetails()
}

async function generateKeywords() {
  if (!currentNote.value) return

  isGeneratingKeywords.value = true
  const noteContent = currentNote.value.content
  const prompt = `Based on the following note content, generate a list of 5-10 relevant keywords or key phrases. Separate each keyword or phrase with a comma:\n\n${noteContent}`

  try {
    const { response } = await aiStore.singleTurnConversation(prompt)
    const generatedKeywords = response.split(',').map(k => k.trim())
    await noteOverviewStore.updateKeywords(currentNoteId.value, generatedKeywords)
    await fetchNoteDetails()
    ElMessage.success('Keywords generated successfully')
  } catch (error) {
    console.error('Failed to generate keywords:', error)
    ElMessage.error('Failed to generate keywords')
  } finally {
    isGeneratingKeywords.value = false
  }
}

async function generateFlashcards() {
  if (!noteOverview.value || !noteOverview.value.summary) {
    ElMessage.warning('请先生成笔记概述')
    return
  }

  isGeneratingFlashcards.value = true
  try {
    const generatedFlashcards = await noteOverviewStore.generateFlashcards(
      currentNoteId.value,
      noteOverview.value.summary,
      flashcardsToGenerate.value
    )
    await noteOverviewStore.setFlashcards(currentNoteId.value, generatedFlashcards)
    await fetchNoteDetails()
    ElMessage.success(`成功生成 ${generatedFlashcards.length} 张闪卡`)
  } catch (error) {
    console.error('生成闪卡失败:', error)
    ElMessage.error(`生成闪卡失败: ${error.message}`)
  } finally {
    isGeneratingFlashcards.value = false
  }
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
    await noteOverviewStore.updateFlashcard(currentNoteId.value, editingFlashcard.value.id, editingFlashcard.value)
  } else {
    await noteOverviewStore.addFlashcard(currentNoteId.value, editingFlashcard.value)
  }
  flashcardDialogVisible.value = false
  await fetchNoteDetails()
}
</script>

<style scoped>
.note-overview-content {
  padding: 20px;
  height: 100%;
  display: flex;
  flex-direction: column;
  gap: 20px;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Oxygen, Ubuntu, Cantarell, 'Open Sans', 'Helvetica Neue', sans-serif;
  overflow-y: auto; /* 添加这一行 */
}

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
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tags-section {
  padding-top: 12px;
  padding-bottom: 12px;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}

.tag-input {
  width: 120px;
}

.overview-container {
  margin-bottom: 12px;
}

.summary-display {
  min-height: 60px;
  line-height: 1.5;
  color: #333;
}

.generating-summary {
  min-height: 60px;
  padding: 8px;
  background-color: #f5f5f5;
  border-radius: 4px;
}

.overview-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}

.overview-actions .el-button {
  padding: 8px 12px;
}

.edit-button {
  opacity: 0.7;
  transition: opacity 0.3s;
}

.edit-button:hover {
  opacity: 1;
}

.related-chats-list {
  list-style-type: none;
  padding: 0;
  margin: 0;
}

.related-chats-list li {
  padding: 8px 0;
  border-bottom: 1px solid #eee;
}

.related-chats-list li:last-child {
  border-bottom: none;
}

.empty-state {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  font-size: 16px;
  color: #999;
}

.keywords-section {
  padding-top: 12px;
  padding-bottom: 12px;
}

.keywords {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.keyword-actions {
  display: flex;
  gap: 8px;
  margin-top: 12px;
}

.keyword-actions .el-input {
  flex-grow: 1;
}

.flashcards-container {
  margin-top: 20px;
  margin-bottom: 20px; /* 添加这一行，为底部留出一些空间 */
}

.flashcards-list {
  max-height: 400px; /* 设置最大高度 */
  overflow-y: auto; /* 添加垂直滚动条 */
  margin-top: 10px;
}

.flashcard-question {
  font-weight: bold;
}

.flashcard-answer {
  padding: 10px;
  background-color: #f5f7fa;
  border-radius: 4px;
  margin-top: 5px;
}

/* 自定义滚动条样式 */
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

.flashcards-actions {
  display: flex;
  align-items: center;
  margin-bottom: 10px;
}

.flashcard-actions {
  display: flex;
  justify-content: flex-end;
  margin-top: 10px;
}

.flashcard-actions .el-button {
  margin-left: 10px;
}
</style>