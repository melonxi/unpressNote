<template>
  <div class="chat-content">
    <!-- 修改总结卡片，添加加载状态 -->
    <div v-show="showSummaryCard" class="summary-card">
      <h4>对话总结</h4>
      <div v-if="isSummarizing" class="summary-loading">
        <el-icon class="is-loading"><loading /></el-icon>
        <span>正在生成总结...</span>
      </div>
      <div v-else>
        <Text :text="currentDocChat?.summary || '暂无总结'" />
      </div>
    </div>

    <!-- 移动到这里：笔记区域 -->
    <div class="notes-area">
      <div v-show="showNotesArea" class="notes-content">
        <div v-if="hasAnyNotes" class="notes-container">
          <div class="notes-section">
            <div class="section-header">
              <h5>笔记列表</h5>
              <el-button 
                v-if="similarNotes.length > initialDisplayCount"
                @click="toggleShowAllSimilarNotes" 
                size="small"
                text
              >
                {{ showAllSimilarNotes ? '收起' : '展开全部' }}
              </el-button>
            </div>
            <div class="tags-container">
              <!-- 关联笔记 -->
              <el-tag
                v-for="note in associatedNotes"
                :key="`associated-${note.id}`"
                @click="openAssociatedNote(note.id)"
                class="note-tag associated-note-tag"
                type="success"
              >
                {{ note.title }}
                <el-button
                  class="link-button"
                  @click.stop="disassociateNote(note.id)"
                  :icon="Unlink"
                  size="small"
                />
              </el-tag>
              
              <!-- 相似笔记 -->
              <el-tag
                v-for="note in displayedSimilarNotes"
                :key="`similar-${note.id}`"
                @click="openAssociatedNote(note.id)"
                class="note-tag similar-note-tag"
                type="info"
              >
                {{ note.title }} ({{ note.score.toFixed(3) }})
                <el-button
                  v-if="!isNoteAssociated(note.id)"
                  class="link-button"
                  @click.stop="associateNote(note.id)"
                  :icon="LinkOne"
                  size="small"
                />
              </el-tag>
            </div>
          </div>
        </div>
        
        <!-- 无内容提示 -->
        <div v-else class="no-notes-message">
          暂无关联或相似笔记
        </div>
      </div>
    </div>

    <div class="messages" ref="messagesContainer">
      <template v-if="currentMessages.length">
        <div v-for="(message, index) in currentMessages" :key="index" :class="['message', message.role]">
          <div class="message-content">
            <div class="message-header">
              <span class="message-role">{{ message.role === 'user' ? '用户' : 'AI' }}</span>
              <div class="message-actions">
                <template v-if="message.role === 'assistant'">
                  <el-tag
                    v-if="message.chatMode === 'agentic'"
                    size="small"
                    type="primary"
                  >🤖 Agent</el-tag>
                  <el-tag
                    v-else-if="message.isRag"
                    size="small"
                    type="success"
                  >RAG</el-tag>
                  <el-button
                    size="small"
                    @click="copyMessageContent(message.content)"
                    :icon="CopyDocument"
                    circle
                  />
                  <el-button
                    size="small"
                    @click="createNoteFromMessage(message.content)"
                    :icon="FileAdditionOne"
                    circle
                  />
                </template>
                <template v-if="message.role === 'user'">
                  <el-button
                    size="small"
                    @click="startEditing(index, message)"
                    :icon="Edit"
                    circle
                  />
                </template>
              </div>
            </div>
            <template v-if="editingIndex === index">
              <div class="edit-message-container">
                <el-input
                  v-model="editingContent"
                  type="textarea"
                  :rows="3"
                  @keyup.enter="handleEditEnter"
                  ref="editInput"
                />
                <div class="edit-actions">
                  <el-button size="small" @click="cancelEditing">取消</el-button>
                  <el-button 
                    size="small" 
                    type="primary" 
                    @click="saveEdit(index)"
                    :loading="isSaving"
                  >保存并发送</el-button>
                </div>
              </div>
            </template>
            <template v-else>
              <div
                v-if="message.role === 'assistant' && Array.isArray(message.toolCalls) && message.toolCalls.length"
                class="tool-call-trace"
              >
                <div
                  v-for="(call, callIdx) in message.toolCalls"
                  :key="call.toolCallId || callIdx"
                  class="tool-call-block"
                >
                  <div class="tool-call-row">
                    <span class="tool-call-icon">{{ call.status === 'done' ? '✅' : (call.toolName === 'readNote' ? '📖' : '🔍') }}</span>
                    <span class="tool-call-name">{{ call.toolName === 'readNote' ? '阅读笔记' : call.toolName }}</span>
                    <span v-if="call.toolName === 'readNote'" class="tool-call-query">《{{ call.noteTitle || call.args?.noteId }}》</span>
                    <span v-else-if="call.args?.query" class="tool-call-query">"{{ call.args.query }}"</span>
                    <span v-if="call.status === 'done'" class="tool-call-meta">
                      → {{ call.toolName === 'readNote' ? `已读取 ${call.evidenceCount} 条` : `${call.evidenceCount} 条证据` }}
                      <span v-if="call.startedAt && call.endedAt">
                        ({{ call.endedAt - call.startedAt }}ms)
                      </span>
                    </span>
                    <span v-else class="tool-call-meta">检索中…</span>
                    <button
                      v-if="call.trace"
                      class="trace-toggle"
                      @click="toggleTraceExpand(message, callIdx)"
                    >
                      {{ isTraceExpanded(message, callIdx) ? '收起 trace ▾' : '展开 trace ▸' }}
                    </button>
                  </div>
                  <div
                    v-if="call.trace && isTraceExpanded(message, callIdx)"
                    class="trace-panel"
                  >
                    <div class="trace-meta-row">
                      <span class="trace-tag">retriever: <b>{{ call.trace.retriever }}</b></span>
                      <span v-if="call.rewrittenQuery && call.rewrittenQuery !== call.args?.query"
                            class="trace-tag">rewritten: "{{ call.rewrittenQuery }}"</span>
                      <span v-if="Array.isArray(call.expandedQueries) && call.expandedQueries.length > 1"
                            class="trace-tag">expansions: {{ call.expandedQueries.length }}</span>
                    </div>
                    <div v-if="call.trace.timings" class="trace-timings">
                      <span v-if="call.trace.timings.embedMs != null">embed {{ call.trace.timings.embedMs }}ms</span>
                      <span v-if="call.trace.timings.vectorSearchMs != null">vector {{ call.trace.timings.vectorSearchMs }}ms</span>
                      <span v-if="call.trace.timings.keywordSearchMs != null">keyword {{ call.trace.timings.keywordSearchMs }}ms</span>
                      <span v-if="call.trace.timings.fuseMs != null">fuse {{ call.trace.timings.fuseMs }}ms</span>
                      <span v-if="call.trace.timings.rerankMs != null">rerank {{ call.trace.timings.rerankMs }}ms</span>
                      <span v-if="call.trace.timings.totalMs != null"><b>total {{ call.trace.timings.totalMs }}ms</b></span>
                    </div>
                    <div v-if="call.trace.fusion" class="trace-fusion">
                      vector {{ call.trace.fusion.vectorCount }} + keyword {{ call.trace.fusion.keywordCount }}
                      → fused {{ call.trace.fusion.fusedUniqueCount }}
                      → rerank top {{ call.trace.fusion.finalK || call.trace.k }}
                    </div>
                    <div v-if="getSubQueryTraces(call.trace).length" class="trace-subqueries">
                      <div class="trace-section-title">multi-query 分支</div>
                      <ul>
                        <li v-for="(sub, sidx) in getSubQueryTraces(call.trace)" :key="sidx">
                          <span class="sub-q">"{{ sub.query }}"</span>
                          <span class="sub-meta">→ {{ sub.totalMs ?? '?' }}ms · {{ (sub.candidates || []).length }} 候选</span>
                        </li>
                      </ul>
                    </div>
                    <div v-if="getFinalCandidates(call).length" class="trace-candidates">
                      <div class="trace-section-title">本次候选（{{ getFinalCandidates(call).length }}）</div>
                      <table class="trace-cand-table">
                        <thead>
                          <tr>
                            <th>#</th>
                            <th v-if="hasRrfScore(call)">RRF</th>
                            <th v-if="hasSourceRanks(call)">vec/kw rank</th>
                            <th>sim</th>
                            <th v-if="hasRerankScoreOnCands(getFinalCandidates(call))">rerank</th>
                            <th>note · heading</th>
                            <th>preview</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr v-for="(cand, ci) in getFinalCandidates(call)" :key="ci"
                              :class="{ 'cand-cited': isCandidateCited(message, cand) }">
                            <td>{{ cand.rank ?? ci + 1 }}</td>
                            <td v-if="hasRrfScore(call)">{{ formatScore(cand.rrfScore) }}</td>
                            <td v-if="hasSourceRanks(call)" class="cand-source">{{ formatSourceRanks(cand.sourceRanks) }}</td>
                            <td>{{ formatScore(cand.displaySimilarity) }}</td>
                            <td v-if="hasRerankScoreOnCands(getFinalCandidates(call))">{{ formatScore(cand.rerankScore) }}</td>
                            <td class="cand-note">{{ formatNoteCell(cand) }}</td>
                            <td class="cand-preview" :title="cand.preview">{{ cand.preview }}</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>
              <!-- AI 创建笔记提案卡片（里程碑 3）：写入默认是提案，用户确认才执行 -->
              <div
                v-if="message.role === 'assistant' && Array.isArray(message.proposals) && message.proposals.length"
                class="note-proposals"
              >
                <div
                  v-for="proposal in message.proposals"
                  :key="proposal.toolCallId"
                  class="note-proposal-card"
                  :class="`is-${proposal.proposalStatus}`"
                >
                  <div class="proposal-header">
                    <span class="proposal-icon">{{ proposal.action === 'appendToNote' ? '➕' : proposal.action === 'editNote' ? '✏️' : '📝' }}</span>
                    <span class="proposal-title">{{ proposal.title }}</span>
                    <span class="proposal-badge" v-if="proposal.proposalStatus === 'accepted'">{{ proposal.action === 'appendToNote' ? '已追加' : proposal.action === 'editNote' ? '已修改' : '已创建' }}</span>
                    <span class="proposal-badge rejected" v-else-if="proposal.proposalStatus === 'rejected'">已放弃</span>
                    <span class="proposal-badge pending" v-else>待确认</span>
                  </div>
                  <div v-if="proposal.reason" class="proposal-reason">{{ proposal.reason }}</div>
                  <!-- 编辑提案：展示前后 diff（复用里程碑 0 的 diffWords）；超长文本降级为前后分栏 -->
                  <div v-if="proposal.action === 'editNote'" class="proposal-content-preview proposal-diff">
                    <template v-if="getEditProposalDiff(proposal)">
                      <span
                        v-for="(seg, segIndex) in getEditProposalDiff(proposal)"
                        :key="segIndex"
                        :class="`diff-${seg.type}`"
                      >{{ seg.text }}</span>
                    </template>
                    <template v-else>
                      <div class="diff-block-old">{{ proposal.originalText }}</div>
                      <div class="diff-block-new">{{ proposal.content }}</div>
                    </template>
                  </div>
                  <div v-else class="proposal-content-preview">{{ proposal.content }}</div>
                  <div v-if="proposal.proposalStatus === 'pending'" class="proposal-actions">
                    <button class="proposal-btn accept" @click="acceptProposal(message, proposal)">{{ proposal.action === 'appendToNote' ? '追加内容' : proposal.action === 'editNote' ? '应用修改' : '创建笔记' }}</button>
                    <button class="proposal-btn reject" @click="rejectProposal(message, proposal)">放弃</button>
                  </div>
                  <div v-else-if="proposal.proposalStatus === 'accepted' && proposal.createdNoteId" class="proposal-created">
                    <button class="proposal-link" @click="openAndNavigateToNote(proposal.createdNoteId)">
                      打开笔记 →
                    </button>
                  </div>
                </div>
              </div>
              <Text
                :text="message.content"
                :class="{ 'streaming': isStreaming && index === currentMessages.length - 1 }"
              />
            </template>
            
            <!-- 直接显示 RAG 信息 -->
            <div v-if="message.role === 'assistant' && getRagSources(message).length" class="rag-info">
              <div v-if="message.citationValidation?.invalidCitationIds?.length" class="citation-warning">
                存在无效引用：{{ message.citationValidation.invalidCitationIds.map(id => `[${id}]`).join(' ') }}
              </div>
              <div v-for="(groupedInfo, noteId) in groupRagInfoByNoteId(getRagSources(message))" :key="noteId" class="rag-group">
                <div class="rag-group-header">
                  <div class="title-section">
                    <h4 class="rag-note-title clickable" @click="openAndNavigateToNote(noteId)">
                      {{ groupedInfo[0].noteTitle }}
                    </h4>
                  </div>
                  <div class="rag-items">
                    <div v-for="(info, infoIndex) in groupedInfo" :key="infoIndex" class="rag-item">
                      <el-tooltip 
                        :content="info.preview" 
                        placement="top"
                        :hide-after="0"
                        :show-after="100"
                        :show-arrow="false"
                      >
                        <span class="rag-score" @click="showRagDetails(info)">
                          <template v-if="info.citationId">[{{ info.citationId }}]</template>
                          {{ info.headingLabel || `Chunk ${info.chunkIndex ?? infoIndex + 1}` }}
                          <span v-if="info.score != null && Number.isFinite(info.score)">({{ info.score.toFixed(3) }})</span>
                        </span>
                      </el-tooltip>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>
      <div v-else class="no-chat-selected">
        <template v-if="currentDocChat">
          <div class="empty-chat-prompt">
            <h3>{{ currentDocChat.title }}</h3>
            <p>在输入框输入内容开始聊天</p>
          </div>
        </template>
        <template v-else>
          <p>在输入框输入内容回车开始一个新聊天</p>
        </template>
      </div>
    </div>

    <!-- 在 input-area 之前添加跟进问题区域 -->
    <div v-if="followUpQuestions.length" class="follow-up-questions">
      <div class="questions-container">
        <el-tag
          v-for="(question, index) in followUpQuestions"
          :key="index"
          class="question-tag"
          @click="selectFollowUpQuestion(question.question)"
        >
          {{ question.question }}
        </el-tag>
      </div>
    </div>

    <div class="input-area">
      <!-- 添加 RAG 区域 -->
      <div class="rag-area">
        <div class="rag-controls">
          <el-tooltip
            placement="top"
            :hide-after="0"
            :show-after="100"
            :show-arrow="false"
          >
            <template #content>
              <div>🤖 Agent：AI 自决是否搜索笔记（推荐）</div>
              <div>📚 强制 RAG：每轮都先做混合检索 + multi-query</div>
              <div>💬 纯聊天：不查笔记，仅用对话上下文</div>
            </template>
            <el-segmented
              v-model="chatMode"
              :options="chatModeOptions"
              size="small"
              class="chat-mode-segmented"
            />
          </el-tooltip>

          <el-tooltip
            content="选择检索范围"
            placement="top"
            :hide-after="0"
            :show-after="100"
            :show-arrow="false"
          >
            <el-select
              v-model="selectedNoteForRag"
              filterable
              clearable
              placeholder="全部笔记"
              size="small"
              class="note-selector"
              :disabled="chatMode === 'no-rag' || isGenerating"
            >
              <el-option
                v-for="note in knowledgeBaseNotes"
                :key="note.id"
                :label="note.title"
                :value="note.id"
              />
            </el-select>
          </el-tooltip>
        </div>
      </div>

      <div class="input-container">
        <!-- 左侧按钮组 -->
        <div class="side-buttons">
          <el-tooltip 
            content="提示词" 
            placement="right"
            :hide-after="0"
            :show-after="100"
            :show-arrow="false"
          >
            <el-dropdown trigger="click" @command="handlePromptSelect">
              <el-button class="action-button" circle>
                <toolkit theme="outline" />
              </el-button>
              <template #dropdown>
                <el-dropdown-menu>
                  <el-dropdown-item 
                    v-for="(command, index) in promptStore.aiCommands" 
                    :key="index"
                    :command="command.prompt"
                  >
                    {{ command.label }}
                  </el-dropdown-item>
                </el-dropdown-menu>
              </template>
            </el-dropdown>
          </el-tooltip>
          <el-tooltip 
            content="生成跟进问题" 
            placement="right"
            :hide-after="0"
            :show-after="100"
            :show-arrow="false"
          >
            <el-button
              class="action-button"
              @click="generateQuestions"
              :disabled="isGenerating || !currentDocChat?.messages.length"
              circle
            >
              <template v-if="isGeneratingQuestions">
                <icon-loading theme="outline" class="rotating-icon" />
              </template>
              <template v-else>
                <thinking-problem theme="outline" />
              </template>
            </el-button>
          </el-tooltip>
        </div>

        <!-- 修改中间输入区域的包装结构 -->
        <div class="main-input-area">
          <div class="input-wrapper">
            <el-input
              v-model="userInput"
              type="textarea"
              :rows="1"
              :autosize="{ minRows: 1, maxRows: 10 }"
              placeholder="输入您的问题"
              @keyup.enter="handleEnterPress"
              :disabled="isGenerating"
            />
            <div class="input-actions">
              <el-tooltip 
                :content="isGenerating ? '停止生成' : '发送消息'" 
                placement="top"
                :hide-after="0"
                :show-after="100"
                :show-arrow="false"
              >
                <el-button
                  class="action-button"
                  :disabled="!userInput.trim() && !isGenerating"
                  @click="handleSendOrStop"
                  circle
                >
                  <template v-if="isLoading || isGenerating">
                    <icon-loading theme="outline" :class="{ 'rotating-icon': !isPaused }" />
                  </template>
                  <template v-else>
                    <icon-send theme="outline" />
                  </template>
                </el-button>
              </el-tooltip>
              <el-tooltip 
                :content="isPaused ? '继续生成' : '暂停生成'" 
                placement="top" 
                :hide-after="0"
                :show-after="100"
                :show-arrow="false"
                v-if="isGenerating"
              >
                <el-button
                  class="action-button"
                  @click="togglePause"
                  circle
                >
                  <template v-if="isPaused">
                    <play theme="outline" />
                  </template>
                  <template v-else>
                    <pause-one theme="outline" />
                  </template>
                </el-button>
              </el-tooltip>
            </div>
          </div>
        </div>

        <!-- 右侧按钮组 -->
        <div class="side-buttons">
          <el-tooltip 
            content="生成总结" 
            placement="left"
            :hide-after="0"
            :show-after="100"
            :show-arrow="false"
          >
            <el-button
              class="action-button"
              @click="handleSummaryToggle"
              :disabled="!currentDocChat || isGenerating"
              circle
            >
              <template v-if="isSummarizing">
                <icon-loading theme="outline" class="rotating-icon" />
              </template>
              <template v-else>
                <icon-compression theme="outline" />
              </template>
            </el-button>
          </el-tooltip>
          <el-tooltip 
            :content="showNotesArea ? '关闭笔记区域' : '查找相似笔记'" 
            placement="left"
            :hide-after="0"
            :show-after="100"
            :show-arrow="false"
          >
            <el-button
              class="action-button"
              @click="handleNotesAreaToggle"
              :disabled="!currentDocChat || isGenerating"
              circle
            >
              <template v-if="isSearchingNotes">
                <icon-loading theme="outline" class="rotating-icon" />
              </template>
              <template v-else>
                <icon-doc-search theme="outline" />
              </template>
            </el-button>
          </el-tooltip>
        </div>
      </div>
    </div>
    
    <!-- 新增：RAG 详情对话框 -->
    <el-dialog
      v-model="ragDetailsVisible"
      title="RAG 详细信息"
      width="50%"
      :before-close="handleCloseRagDetails"
    >
      <div v-if="selectedRagInfo">
        <p><strong>笔记标题：</strong>{{ selectedRagInfo.noteTitle }}</p>
        <p v-if="selectedRagInfo.citationId"><strong>引用编号：</strong>[{{ selectedRagInfo.citationId }}]</p>
        <p v-if="selectedRagInfo.chunkId"><strong>Chunk ID：</strong>{{ selectedRagInfo.chunkId }}</p>
        <p v-if="selectedRagInfo.headingLabel"><strong>标题路径：</strong>{{ selectedRagInfo.headingLabel }}</p>
        <p v-if="selectedRagInfo.score != null && Number.isFinite(selectedRagInfo.score)"><strong>分数：</strong>{{ selectedRagInfo.score.toFixed(3) }}</p>
        <p><strong>完整内容：</strong>{{ selectedRagInfo.content }}</p>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { computed, ref, inject, nextTick, onMounted, onBeforeUnmount, watch, type Ref } from 'vue'
import { useAIStore } from '@/store/aiChatStore'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'
import type { NoteTreeItem } from '@/store/noteStore'
import type {
  ChatMode,
  Citation,
  DocChatMessage,
  DocChatRecord,
  FollowUpQuestion,
  Proposal,
  RetrievalCandidate,
  RetrievalTrace,
  SimilarNoteResult,
  ToolCallTrace,
} from '@/store/docChatStore'
import { useGlobalStore } from '@/store/globalStore'
import { usePromptStore } from '@/store/promptStore'
import { ElMessage, ElInput, ElButton, ElTag, ElTooltip, ElDropdownMenu, ElDropdownItem } from 'element-plus'
import { VideoPlay, ArrowDown, ArrowUp, CopyDocument, Edit, Loading } from '@element-plus/icons-vue'
import { 
  Send as IconSend, 
  Add as IconAdd, 
  Compression as IconCompression, 
  DocSearch as IconDocSearch, 
  LinkOne, 
  Unlink, 
  Toolkit,
  ThinkingProblem,
  Loading as IconLoading,
  PauseOne,
  Play,
  Data,
  FileAdditionOne
} from '@icon-park/vue-next'
import Text from '@/components/Text.vue'
import emitter from '@/utils/eventBus'
import { useRouter } from 'vue-router'
import { htmlToJson, markdownToHtml } from '@/utils/editor'
import { diffWords, tokenize, type DiffSegment } from '@/components/EditorCore/extensions/AiRewrite/diffWords'

const noteHeaderHeight = inject<Ref<string>>('noteHeaderHeight', ref('50px'))
const noteFooterHeight = inject<Ref<string>>('noteFooterHeight', ref('30px'))
const showAiHistory = inject<Ref<boolean>>('showAiHistory', ref(true))

const docChatStore = useDocChatStore()
const noteStore = useNoteStore()
const globalStore = useGlobalStore()
const aiStore = useAIStore()
const currentDocChat = computed(() => docChatStore.currentDocChat)
const userInput = ref('')
const isLoading = ref(false)
const messagesContainer = ref<HTMLElement | null>(null)
const isGenerating = computed(() => docChatStore.isGenerating)

const currentMessages = computed(() => {
  return currentDocChat.value ? currentDocChat.value.messages : []
})

const chatMode = ref<ChatMode>('agentic')
const chatModeOptions: Array<{ label: string; value: ChatMode }> = [
  { label: '🤖 Agent', value: 'agentic' },
  { label: '📚 RAG', value: 'forced-rag' },
  { label: '💬 纯聊天', value: 'no-rag' },
]

const expandedTraces = ref(new Set<string>())
const traceKey = (message: DocChatMessage, callIdx: number): string => `${message.id || ''}::${callIdx}`
function isTraceExpanded(message: DocChatMessage, callIdx: number): boolean {
  return expandedTraces.value.has(traceKey(message, callIdx))
}
function toggleTraceExpand(message: DocChatMessage, callIdx: number): void {
  const key = traceKey(message, callIdx)
  const next = new Set(expandedTraces.value)
  if (next.has(key)) next.delete(key); else next.add(key)
  expandedTraces.value = next
}

function getSubQueryTraces(trace: RetrievalTrace | null | undefined): NonNullable<RetrievalTrace['perQueryTraces']> {
  if (!trace) return []
  if (Array.isArray(trace.perQueryTraces)) {
    return trace.perQueryTraces.map((q) => ({
      query: q.query,
      totalMs: q.totalMs,
      candidates: q.candidates,
    }))
  }
  return []
}

function getFinalCandidates(call: ToolCallTrace): RetrievalCandidate[] {
  if (Array.isArray(call?.trace?.candidates) && call.trace.candidates.length) {
    return call.trace.candidates
  }
  if (Array.isArray(call?.evidence) && call.evidence.length) {
    return call.evidence.map((e, idx) => ({
      rank: idx + 1,
      noteId: e.noteId,
      chunkId: e.chunkId,
      headingPath: e.headingPath,
      preview: e.preview,
      displaySimilarity: e.score,
    }))
  }
  return []
}

function hasRerankScore(trace: RetrievalTrace | null | undefined): boolean {
  return Array.isArray(trace?.candidates) && trace.candidates.some((c) => c?.rerankScore != null)
}

function hasRerankScoreOnCands(cands: readonly RetrievalCandidate[]): boolean {
  return Array.isArray(cands) && cands.some((c) => c?.rerankScore != null)
}

function hasRrfScore(call: ToolCallTrace): boolean {
  const cands = getFinalCandidates(call)
  return cands.some((c) => c?.rrfScore != null)
}

function hasSourceRanks(call: ToolCallTrace): boolean {
  const cands = getFinalCandidates(call)
  return cands.some((c) => c?.sourceRanks != null)
}

function formatScore(value: unknown): string {
  const score = Number(value)
  if (!Number.isFinite(score)) return '—'
  if (Math.abs(score) < 0.01) return score.toExponential(2)
  return score.toFixed(3)
}

function formatSourceRanks(sourceRanks: unknown): string {
  if (!sourceRanks || typeof sourceRanks !== 'object') return '—'
  const ranks = sourceRanks as Record<string, unknown>
  const v = ranks.vector ?? ranks.vec ?? '—'
  const k = ranks.keyword ?? ranks.kw ?? '—'
  return `${v}/${k}`
}

function formatNoteCell(cand: RetrievalCandidate): string {
  const heading = Array.isArray(cand?.headingPath) ? cand.headingPath.filter(Boolean).join(' / ') : ''
  const noteId = cand?.noteId || ''
  return heading ? `${noteId} · ${heading}` : noteId
}

function isCandidateCited(message: DocChatMessage, cand: RetrievalCandidate): boolean {
  if (!Array.isArray(message?.citations)) return false
  return message.citations.some((c) => c.chunkId && cand.chunkId && c.chunkId === cand.chunkId)
}

// 新增：关联笔记相关的态和方法
const associatedNotes = ref<NoteTreeItem[]>([])

const loadAssociatedNotes = async (): Promise<void> => {
  if (currentDocChat.value) {
    associatedNotes.value = await docChatStore.getAssociatedNotes(currentDocChat.value.id)
  }
}

const openAssociatedNote = (noteId: string): void => {
  void noteStore.openNoteById(noteId)
}

const associateNote = async (noteId: string): Promise<void> => {
  if (currentDocChat.value) {
    await docChatStore.associateChatWithNote(currentDocChat.value.id, noteId)
    await loadAllNotes()
    ElMessage.success('笔记已联')
  }
}

const disassociateNote = async (noteId: string): Promise<void> => {
  if (currentDocChat.value) {
    await docChatStore.disassociateChatFromNote(currentDocChat.value.id, noteId)
    await loadAllNotes()
    ElMessage.success('笔记关联已解除')
  }
}

const isNoteAssociated = (noteId: string): boolean => {
  return associatedNotes.value.some(note => note.id === noteId)
}

// 监听当前聊天的变化，更新关联笔记
watch(currentDocChat, async () => {
  await loadAssociatedNotes()
})

const handleSend = async (): Promise<void> => {
  if (!userInput.value.trim() || isGenerating.value) return
  const content = userInput.value.trim()
  
  try {
    if (!globalStore.isVectorStoreInitialized) {
      await globalStore.initializeVectorStores()
    }

    let currentChat = currentDocChat.value
    if (!currentChat) {
      // 建新聊天并等待完成
      currentChat = await createNewDocChat()
      // 确保新创建的聊天被正确设置为当前聊天
      await nextTick()
    }

    // 保存用户输入并清空输入框
    userInput.value = ''

    // 确保当前聊天存在后再发送消息
    if (currentChat && currentChat.id) {
      await sendMessage(content, chatMode.value, false, selectedNoteForRag.value)
    } else {
      throw new Error('Failed to create or set current chat')
    }
  } catch (error) {
    console.error('发送消息失败:', error)
    ElMessage.error('发送消息失败')
    // 恢复用户输入
    if (error instanceof Error && error.message === 'Failed to create or set current chat') {
      userInput.value = content
    }
  }
}

const createNewDocChat = async (): Promise<DocChatRecord> => {
  try {
    const newDocChat = await docChatStore.createNewDocChat()
    // 等待状态更新完成
    await nextTick()
    // 验证新聊天是否被正确创建和设置
    if (!newDocChat || !newDocChat.id) {
      throw new Error('Failed to create new chat')
    }
    ElMessage.success('新的聊天已创建')
    return newDocChat
  } catch (error) {
    console.error('创建新聊天失败:', error)
    ElMessage.error('创建新聊天失败')
    throw error
  }
}

const sendMessage = async (
  content: string,
  modeOrUseRag: ChatMode = 'no-rag',
  isEdit = false,
  noteId: string | null = null,
): Promise<void> => {
  if (!currentDocChat.value) {
    throw new Error('没有选中的文档聊天')
  }

  isLoading.value = true
  try {
    await docChatStore.sendMessage(
      content,
      modeOrUseRag,
      isEdit,
      noteId
    )
    userInput.value = ''
  } catch (error) {
    console.error('发送消息时出错:', error)
    throw error
  } finally {
    isLoading.value = false
  }
}

const stopGeneration = (): void => {
  docChatStore.stopGeneration()
  ElMessage.info('生成已停止')
}

const scrollToBottom = (smooth = true): void => {
  if (messagesContainer.value) {
    messagesContainer.value.scrollTo({
      top: messagesContainer.value.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto'
    })
  }
}

const updateChatContentHeight = (): void => {
  const chatContent = document.querySelector<HTMLElement>('.chat-content')
  if (chatContent) {
    const headerHeight = noteHeaderHeight.value || '50px'
    const footerHeight = noteFooterHeight.value || '30px'
    chatContent.style.height = `calc(100vh - ${headerHeight} - ${footerHeight})`
  }
}

watch([noteHeaderHeight, noteFooterHeight, showAiHistory], updateChatContentHeight)

onMounted(() => {
  updateChatContentHeight()
  window.addEventListener('resize', updateChatContentHeight)
  
  // 修改事件监听器将新内容追加到现有内容
  emitter.on('copy-to-doc-chat', (text) => {
    // 如果当前输入框已有内容，添加换行符
    const prefix = userInput.value.trim() ? '\n' : ''
    userInput.value += prefix + text
  })
  promptStore.initializeStore()
})

onBeforeUnmount(() => {
  emitter.off('copy-to-doc-chat')
  docChatStore.saveAllPendingUpdates().catch(error => {
    console.error('Failed to save updates:', error)
  })
})

// 添加总结卡片显示状态
const showSummaryCard = ref(true)

// 添加总结加载状态
const isSummarizing = ref(false)

// 修改总结相关方法
const handleSummaryToggle = async (): Promise<void> => {
  if (!currentDocChat.value || isGenerating.value) return
  
  // 只处理生成总结的逻辑，不再控制显示状态
  await summarizeDocChat(true)
}

// 修改总结方法，添加force参数
const summarizeDocChat = async (force = false): Promise<void> => {
  if (!currentDocChat.value || isGenerating.value) return

  try {
    isSummarizing.value = true
    await docChatStore.summarizeAndUpdateDocChat(currentDocChat.value.id, force)
    ElMessage.success('对总结已更新')
  } catch (error) {
    console.error('总结对话时出错:', error)
    ElMessage.error('总结对话失败')
  } finally {
    isSummarizing.value = false
  }
}

// 新增：将 RAG 信息按 noteId 分组
const groupRagInfoByNoteId = (ragInfo: Citation[]): Record<string, Citation[]> => {
  return ragInfo.reduce<Record<string, Citation[]>>((acc, info) => {
    const noteId = info.noteId || 'unknown'
    if (!acc[noteId]) {
      acc[noteId] = [];
    }
    acc[noteId].push(info);
    return acc;
  }, {});
};

const getRagSources = (message: DocChatMessage): Citation[] => {
  if (Array.isArray(message?.citations) && message.citations.length > 0) {
    return message.citations
  }
  if (Array.isArray(message?.ragInfo)) {
    return message.ragInfo
  }
  return []
}

// 新增：RAG 详情相关的状态和方法
const ragDetailsVisible = ref(false)
const selectedRagInfo = ref<Citation | null>(null)

const showRagDetails = (info: Citation): void => {
  selectedRagInfo.value = info
  ragDetailsVisible.value = true
}

const handleCloseRagDetails = (): void => {
  ragDetailsVisible.value = false
  selectedRagInfo.value = null
}

// 新增：似笔记相关的状态和方法
const similarNotes = ref<SimilarNoteResult[]>([])

const findSimilarNotes = async (): Promise<void> => {
  if (currentDocChat.value) {
    ElMessage.info('正在查找相似笔记...')
    similarNotes.value = await docChatStore.searchSimilarNotes(currentDocChat.value.id)
    
    if (similarNotes.value.length === 0) {
      ElMessage.info('未找到相似笔记')
    }
  }
}

// 修改：合并显示状态
const showNotesArea = ref(false)

// 添加缺失的状态变量
const isSearchingNotes = ref(false)

// 修改处理笔记区域开合的法
const handleNotesAreaToggle = async (): Promise<void> => {
  if (!showNotesArea.value) {
    // 如果当前是关闭状态，则打开并查找相似笔记
    showNotesArea.value = true
    isSearchingNotes.value = true  // 设置搜索状态
    try {
      await findSimilarNotes()
    } finally {
      isSearchingNotes.value = false  // 重置搜索状态
    }
  } else {
    // 如果当前是打开状态，则直接关闭
    showNotesArea.value = false
    // 可选：清空相似笔记列表
    similarNotes.value = []
  }
}

// 修改：将 loadAssociatedNotes 和 findSimilarNotes 合并
const loadAllNotes = async (): Promise<void> => {
  if (currentDocChat.value) {
    associatedNotes.value = await docChatStore.getAssociatedNotes(currentDocChat.value.id)
    // 移除: similarNotes.value = await docChatStore.searchSimilarNotes(currentDocChat.value.id)
  }
}

// 监听当前聊天的变化，只新���联笔记
watch(currentDocChat, async () => {
  await loadAssociatedNotes()
  // 不再调用 loadAllNotes
})

const initialDisplayCount = 3 // 或者您想要的初始显数量
const showAllSimilarNotes = ref(false)

const displayedSimilarNotes = computed(() => {
  if (showAllSimilarNotes.value) {
    return similarNotes.value
  } else {
    return similarNotes.value.slice(0, initialDisplayCount)
  }
})

const toggleShowAllSimilarNotes = (): void => {
  showAllSimilarNotes.value = !showAllSimilarNotes.value
}

// 在 script setup 中添加新的方法
const handleEnterPress = (e: KeyboardEvent): void => {
  // 如果按下 shift + enter，插入换行
  if (e.shiftKey) {
    return
  }
  // 阻止默认的换行行为
  e.preventDefault()
  handleSend()
}

const copyMessageContent = async (content: string): Promise<void> => {
  try {
    await navigator.clipboard.writeText(content)
    ElMessage.success('内容已复制')
  } catch (error) {
    console.error('复制失败:', error)
    ElMessage.error('复制失败')
  }
}

// 添加编辑相关的状态
const editingIndex = ref(-1)
const editingContent = ref('')

// 添加保存状态
const isSaving = ref(false)
const editInput = ref<InstanceType<typeof ElInput> | null>(null)

// 修改开始编辑方法，添加自动聚焦
const startEditing = (index: number, message: DocChatMessage): void => {
  editingIndex.value = index
  editingContent.value = message.content
  // 使用 nextTick 确输入框已渲染
  nextTick(() => {
    editInput.value?.input?.focus()
  })
}

// 修改保存编辑方法
const saveEdit = async (index: number): Promise<void> => {
  if (!editingContent.value.trim()) {
    ElMessage.warning('息内容不能为空')
    return
  }

  try {
    isSaving.value = true
    // 立即重置编辑状态，提供更好的用户体验
    editingIndex.value = -1
    
    // 获取当前聊天的所有消息
    const messages = [...currentMessages.value]
    const editedMessage = messages[index]
    const chat = currentDocChat.value
    if (!editedMessage || !chat) return
    
    // 更新编辑的消息内容
    editedMessage.content = editingContent.value.trim()
    
    // 删除该消息之的所有消息
    messages.splice(index + 1)
    
    // 先更新聊天记录
    await docChatStore.updateChatMessages(chat.id, messages)
    
    // 发送消息获取新的回复
    const editMode = editedMessage.chatMode
      || (editedMessage.isRag ? 'forced-rag' : 'no-rag')
    await docChatStore.sendMessage(editingContent.value, editMode, true)
    
    ElMessage.success('消息已更新')
  } catch (error) {
    console.error('更新消息失败:', error)
    ElMessage.error('更新消息失败')
  } finally {
    isSaving.value = false
    editingContent.value = ''
  }
}

// 修改取消编辑方法
const cancelEditing = (): void => {
  editingIndex.value = -1
  editingContent.value = ''
  isSaving.value = false
}

// 修改回车处理方法
const handleEditEnter = (e: KeyboardEvent): void => {
  if (e.shiftKey) return
  e.preventDefault()
  if (!isSaving.value) {
    saveEdit(editingIndex.value)
  }
}

// 添加 promptStore
const promptStore = usePromptStore()

// 修改处理 prompt 选择的方法
const handlePromptSelect = (prompt: string): void => {
  // 将提示词插入到输入框的前面
  userInput.value = prompt + (userInput.value.trim() ? '\n' + userInput.value : '')
}

// 添加跟进问题相关的状态
const followUpQuestions = ref<FollowUpQuestion[]>([])

// 添加生成跟进问题的方法
const isGeneratingQuestions = ref(false)

// 修改生成问题的方法
const generateQuestions = async (): Promise<void> => {
  if (!currentDocChat.value || isGenerating.value) return
  
  try {
    isGeneratingQuestions.value = true
    ElMessage.info('正在生成跟进问题...')
    const questions = await docChatStore.generateFollowUpQuestions()
    followUpQuestions.value = questions
  } catch (error) {
    console.error('生成跟进问题失败:', error)
    ElMessage.error('生成跟进问题失败')
  } finally {
    isGeneratingQuestions.value = false
  }
}

// 添加选择问题的方法
const selectFollowUpQuestion = (question: string): void => {
  userInput.value = question
}

// 添加计算属性判断是否有任何笔记
const hasAnyNotes = computed(() => {
  return associatedNotes.value.length > 0 || similarNotes.value.length > 0
})

// 添加新的合并处理方法
const handleSendOrStop = (): void => {
  if (isGenerating.value) {
    stopGeneration()
  } else {
    handleSend()
  }
}

// 添加暂停相关的状态
const isPaused = ref(false)

// 添加切换暂停状态的方法
const togglePause = (): void => {
  isPaused.value = !isPaused.value
  if (isPaused.value) {
    docChatStore.pauseGeneration()
  } else {
    docChatStore.resumeGeneration()
  }
}

// 修改现有的监听器，在生成完成时重置暂停状态
watch(isGenerating, (newValue) => {
  if (!newValue) {
    isPaused.value = false
  }
})

const router = useRouter()

// 添加新方法
const openAndNavigateToNote = async (noteId: string): Promise<void> => {
  try {
    await noteStore.openNoteById(noteId)
    router.push({
      name: 'note',
      params: { id: noteId }
    })
  } catch (error) {
    console.error('打开笔记失败:', error)
    ElMessage.error('打开笔记失败')
  }
}

// AI 写入提案（里程碑 3）：接受 -> 按 action 执行创建或追加；放弃 -> 仅标记状态
const acceptProposal = async (message: DocChatMessage, proposal: Proposal): Promise<void> => {
  if (!message.id) return
  try {
    const noteId = await docChatStore.acceptNoteProposal(message.id, proposal.toolCallId)
    if (noteId) {
      ElMessage.success(
        proposal.action === 'appendToNote' ? '内容已追加到笔记'
          : proposal.action === 'editNote' ? '笔记已修改'
            : `笔记「${proposal.title}」已创建`,
      )
    }
  } catch (error) {
    console.error('执行提案失败:', error)
    ElMessage.error(error instanceof Error ? error.message : '执行失败，请重试')
  }
}

// 编辑提案的 diff 预览（里程碑 6 切片 A）：word-level diff 是 O(n²) LCS，
// 超长文本不做 diff（返回 null，模板降级为前后分栏），并按 toolCallId 缓存避免重渲染重算。
const MAX_DIFF_TOKEN_PRODUCT = 250000
const editProposalDiffCache = new Map<string, DiffSegment[] | null>()
const getEditProposalDiff = (proposal: Proposal): DiffSegment[] | null => {
  if (proposal.action !== 'editNote') return null
  const cacheKey = proposal.toolCallId
  if (editProposalDiffCache.has(cacheKey)) {
    return editProposalDiffCache.get(cacheKey) ?? null
  }
  let segments = null
  try {
    const originalTokens = tokenize(proposal.originalText)
    const newTokens = tokenize(proposal.content)
    if (originalTokens.length * newTokens.length <= MAX_DIFF_TOKEN_PRODUCT) {
      segments = diffWords(proposal.originalText, proposal.content)
    }
  } catch (error) {
    console.error('计算编辑提案 diff 失败:', error)
    segments = null
  }
  editProposalDiffCache.set(cacheKey, segments)
  return segments
}

const rejectProposal = async (message: DocChatMessage, proposal: Proposal): Promise<void> => {
  if (!message.id) return
  await docChatStore.rejectCreateNoteProposal(message.id, proposal.toolCallId)
}

// 添加新的状态
const selectedNoteForRag = ref<string | null>(null)

// 获取知识库中的笔记
const knowledgeBaseNotes = computed(() => {
  return Object.values(noteStore.noteTreeMap)
    .filter(note => note.is_in_knowledge_base && !note.is_trash)
    .sort((a, b) => a.title.localeCompare(b.title))
})

// 添加流式输出相关的状态
const isStreaming = computed(() => docChatStore.isGenerating)

// 添加监听消息变化的 watch
watch(() => currentMessages.value.length, () => {
  nextTick(() => scrollToBottom())
})

// 添加监听最后一条消息内容变化的 watch
watch(
  () => currentMessages.value[currentMessages.value.length - 1]?.content,
  () => {
    if (isStreaming.value) {
      nextTick(() => scrollToBottom(false)) // 流式响应时使用即时滚动
    }
  }
)

// 添加创建笔记的方法
const createNoteFromMessage = async (content: string): Promise<void> => {
  try {
    // 1. 使用AI生成标题
    const titlePrompt = `请为以下内容生成一个简短的标题：
                      - 不超过10个字符
                      - 突出核心主题
                      - 避免特殊字符
                      内容：${content}`
    
    const { response: generatedTitle } = await aiStore.singleTurnConversation(titlePrompt, () => {})
    const title = generatedTitle?.slice(0, 10) || '新笔记'
    
    // 2. 处理内容格式
    const htmlContent = isMarkdown(content)
      ? (() => {
      console.info('检测到Markdown格式，转换为HTML')
          return markdownToHtml(content)
        })()
      : content
    const noteContent = htmlToJson(htmlContent)
    
    // 3. 创建新笔记
    const parentNoteId = '0' // 创建在根目录下
    const newNoteId = await noteStore.createNote(parentNoteId, title)
    await noteStore.updateNoteInEditor(newNoteId, 'content', noteContent)
    
    // 4. 打开新创建的笔记
    await noteStore.openNoteById(newNoteId)
    
    ElMessage.success('笔记创建成功')
  } catch (error) {
    console.error('创建笔记失败:', error)
    ElMessage.error('创建笔记失败，请重试')
  }
}

// 添加检测Markdown格式的辅助函数
const isMarkdown = (text: string): boolean => {
  const markdownPatterns = [
    /^#\s/m,           // Headers
    /\*\*(.*?)\*\*/,   // Bold
    /\*(.*?)\*/,       // Italic
    /\[(.*?)\]\((.*?)\)/, // Links
    /^\s*[-*+]\s/m,    // Lists
    /^\s*\d+\.\s/m,    // Numbered lists
    /^>\s/m,           // Blockquotes
    /`(.*?)`/,         // Inline code
  ]
  return markdownPatterns.some(pattern => pattern.test(text))
}
</script>

<style scoped>
.chat-mode-segmented {
  font-size: 12px;
}

/* AI 创建笔记提案卡片（里程碑 3） */
.note-proposals {
  margin: 8px 0;
}

.note-proposal-card {
  border: 1px solid #dcdfe6;
  border-radius: 8px;
  padding: 10px 12px;
  margin-bottom: 8px;
  background: #fafbfc;

  &.is-accepted { border-color: #b3e19d; background: #f0f9eb; }
  &.is-rejected { opacity: 0.55; }
}

.proposal-header {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  font-size: 13px;
}

.proposal-badge {
  margin-left: auto;
  font-size: 11px;
  font-weight: normal;
  padding: 1px 8px;
  border-radius: 10px;
  background: #67c23a;
  color: #fff;

  &.pending { background: #e6a23c; }
  &.rejected { background: #909399; }
}

.proposal-reason {
  font-size: 12px;
  color: #909399;
  margin-top: 4px;
}

.proposal-content-preview {
  margin-top: 6px;
  font-size: 12px;
  color: #606266;
  white-space: pre-wrap;
  max-height: 120px;
  overflow-y: auto;
  background: #fff;
  border: 1px solid #ebeef5;
  border-radius: 4px;
  padding: 6px 8px;
}

/* 编辑提案的前后 diff 预览（里程碑 6 切片 A） */
.proposal-diff {
  max-height: 180px;

  .diff-del {
    background: #fde2e2;
    color: #c45656;
    text-decoration: line-through;
  }
  .diff-ins {
    background: #e1f3d8;
    color: #529b2e;
  }
  .diff-block-old {
    background: #fde2e2;
    color: #c45656;
    text-decoration: line-through;
    border-radius: 3px;
    padding: 2px 4px;
    margin-bottom: 6px;
  }
  .diff-block-new {
    background: #e1f3d8;
    color: #529b2e;
    border-radius: 3px;
    padding: 2px 4px;
  }
}

.proposal-actions {
  display: flex;
  gap: 8px;
  margin-top: 8px;
}

.proposal-btn {
  border: none;
  border-radius: 4px;
  padding: 4px 14px;
  font-size: 12px;
  cursor: pointer;

  &.accept { background: #409eff; color: #fff; }
  &.accept:hover { opacity: 0.85; }
  &.reject { background: #f0f2f5; color: #606266; }
}

.proposal-created {
  margin-top: 6px;
}

.proposal-link {
  border: none;
  background: none;
  color: #409eff;
  font-size: 12px;
  cursor: pointer;
  padding: 0;
}

.tool-call-trace {
  margin: 6px 0 8px;
  padding: 6px 10px;
  background: var(--bg-secondary, #f5f7fa);
  border-left: 3px solid var(--primary, #409eff);
  border-radius: 4px;
  font-size: 12px;
  color: var(--text-secondary, #606266);
}

.tool-call-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: baseline;
  line-height: 1.6;
}

.tool-call-icon {
  flex-shrink: 0;
}

.tool-call-name {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  color: var(--primary, #409eff);
}

.tool-call-query {
  font-style: italic;
  color: var(--text-primary, #303133);
}

.tool-call-meta {
  color: var(--text-secondary, #909399);
  font-size: 11px;
}

.trace-toggle {
  background: transparent;
  border: 1px solid var(--border, #dcdfe6);
  color: var(--primary, #409eff);
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 4px;
  cursor: pointer;
  margin-left: auto;
}

.trace-toggle:hover {
  background: var(--bg-hover, #ecf5ff);
}

.trace-panel {
  margin-top: 6px;
  padding: 8px 10px;
  background: var(--bg-primary, #fff);
  border: 1px dashed var(--border, #dcdfe6);
  border-radius: 4px;
  font-size: 11px;
  color: var(--text-primary, #303133);
}

.trace-meta-row,
.trace-timings,
.trace-fusion {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 6px;
}

.trace-tag {
  padding: 1px 6px;
  background: var(--bg-secondary, #f5f7fa);
  border-radius: 3px;
}

.trace-timings span {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  color: var(--text-secondary, #606266);
}

.trace-fusion {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  color: var(--text-secondary, #606266);
}

.trace-section-title {
  font-weight: 600;
  margin-top: 6px;
  margin-bottom: 4px;
  color: var(--text-primary, #303133);
}

.trace-subqueries ul {
  margin: 0;
  padding-left: 16px;
}

.trace-subqueries .sub-q {
  font-style: italic;
}

.trace-subqueries .sub-meta {
  margin-left: 6px;
  color: var(--text-secondary, #909399);
}

.trace-cand-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
}

.trace-cand-table th,
.trace-cand-table td {
  border-bottom: 1px solid var(--border-light, #ebeef5);
  padding: 3px 6px;
  text-align: left;
  vertical-align: top;
}

.trace-cand-table th {
  font-weight: 600;
  color: var(--text-secondary, #606266);
  background: var(--bg-secondary, #fafafa);
}

.trace-cand-table .cand-source,
.trace-cand-table .cand-note {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  white-space: nowrap;
}

.trace-cand-table .cand-preview {
  max-width: 320px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.trace-cand-table .cand-cited {
  background: var(--bg-success-light, #f0f9ff);
  font-weight: 500;
}

.no-chat-selected {
  display: flex;
  justify-content: center;
  align-items: center;
  height: 100%;
  color: var(--text-secondary);
  text-align: center;
}

.empty-chat-prompt {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
}

.empty-chat-prompt h3 {
  color: var(--text-primary);
  margin: 0;
  font-size: 18px;
}

.empty-chat-prompt p {
  margin: 0;
  color: var(--text-secondary);
}

.chat-content {
  display: flex;
  height: 100%;
  width: 100%;
  flex-direction: column;
  background-color: var(--background-light);
}

.summary-card {
  background-color: var(--background-color);
  border-radius: 8px;
  padding: 16px;
  margin: 16px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
  transition: all 0.3s ease;

}

.summary-card h4 {
  margin-top: 0;
  margin-bottom: 8px;
  color: var(--text-primary);
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 14px;
}

.summary-card p {
  margin: 0;
  color: var(--text-secondary);
  font-size: 14px;
  line-height: 1.5;
}

.messages {
  flex-grow: 1;
  overflow-y: auto;
  padding-left: 16px;
  padding-right: 16px;
  display: flex;
  flex-direction: column;
}

.message {
  max-width: 100%;
  margin-bottom: 15px;
  padding: 12px 16px;
  border-radius: 8px; 
  word-wrap: break-word;
  box-shadow: 0 1px 3px var(--shadow-light);
}

.message.user {
  align-self: flex-end;
  background-color: var(--surface-dark);
  color: var(--text-primary);
}

.message.assistant {
  align-self: flex-start;
  background-color: var(--surface-dark);
  color: var(--text-primary);
}

.message-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.message-role {
  font-weight: bold;
  font-size: 14px;
}

.message-content {
  display: flex;
  flex-direction: column;
}
.questions-container {
  padding-left: 16px;
  padding-right: 16px;
  padding-top: 10px;
  padding-bottom: 10px;
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.rag-info {
  margin-top: 8px;
  font-size: 0.85em;
  background-color: var(--background-light);
  border-radius: 6px;
}

.rag-info h4 {
  margin-top: 0;
  margin-bottom: 4px;
  color: var(--text-primary);
}

.citation-warning {
  color: var(--el-color-warning);
  padding: 4px 6px;
}

.rag-group {
  margin-bottom: 8px;
  padding: 6px;
  background-color: var(--background-color);
  border-radius: 6px;
}

.rag-group-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 4px 0;
}

.title-section {
  display: flex;
  align-items: center;
  min-width: 0;
}

.rag-note-title {
  color: var(--gray-5);
  padding: 2px 4px;
  border-radius: 3px;
  cursor: pointer;
  transition: background-color 0.2s;
  font-size: 0.9em;
}

.rag-note-title:hover {
  background-color: var(--gray-3);
}

h4.rag-note-title {
  margin: 0;
}

.rag-items {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-left: 12px;
}

.rag-item {
  display: inline-block;
}

.rag-score  {
  color: var(--gray-5);
  padding: 2px 4px;
  border-radius: 3px;
  cursor: pointer;
  transition: background-color 0.2s;
  font-size: 0.9em;
  white-space: nowrap;
}

.rag-score:hover {
  background-color: var(--gray-3);
}

.input-area {
  padding: 8px;
  border-top: 1px solid var(--border-color);
  position: relative; /* 添加相对定位 */
}

.input-container {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}

/* 统一按钮样式 */
.action-button {
  margin: 0;
  --el-button-hover-bg-color: var(--primary-color);
  --el-button-hover-text-color: var(--text-inverted);
  --el-button-hover-border-color: var(--primary-color);
  width: 32px;
  height: 32px;
  padding: 0;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* 侧边按钮组样式优化 */
.side-buttons {
  display: flex;
  flex-direction: column;
  gap: 8px;
  flex-shrink: 0;
}

/* 主输入区域样式优化 */
.main-input-area {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* 输入框下方的操作按钮式优化 */
.input-actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 8px;
  margin-left: 0;
}

/* RAG开关样式优化 */
.rag-switch {
  --el-switch-on-color: var(--primary-color);
  --el-switch-off-color: var(--border-color);
}

.rag-switch :deep(.el-switch__label) {
  display: none; /* 隐藏文字标签 */
}

/* 调整图标大小和位置 */
.rag-switch :deep(.el-switch__icon) {
  font-size: 14px;
  height: 14px;
  width: 14px;
}

/* 响应式布局 */
@media (max-width: 768px) {
  .input-container {
    flex-direction: column;
    align-items: stretch;
  }

  .side-buttons {
    flex-direction: row;
    justify-content: center;
    width: 100%;
  }

  .main-input-area {
    order: -1; /* 确保输入框在移动端显示在最上方 */
  }
}

/* 添加输入框相关样式 */
.main-input-area :deep(.el-textarea__inner) {
  resize: none; /* 禁用手动调整大 */
  transition: all 0.3s; /* 添加平滑过渡效果 */
  overflow-y: auto; /* 当内容超过大行数时显示滚动条 */
}

/* 修改输入区域相关样式 */
.input-wrapper {
  min-width: 100px;
  background-color: var(--background-color);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* 修改输入框样式 */
.input-wrapper :deep(.el-textarea__inner) {
  border: none;
  background: transparent;
  padding: 0;
  box-shadow: none;
}

.input-wrapper :deep(.el-textarea__inner:focus) {
  box-shadow: none;
}

/* 修改操作按钮区域样式 */
.input-actions {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 8px;
  padding-top: 4px;
  /* 移除框线 */
  /* border-top: 1px solid var(--border-color); */
}

.notes-content {
  background-color: var(--background-color);
  border-radius: 8px;
  padding: 16px;
  margin-left: 16px;
  margin-right: 16px;
  margin-bottom: 16px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
  font-size: 14px;
}

.notes-container {
  display: flex;
  flex-direction: column;
}

.notes-section {
  width: 100%;
}

.no-notes-message {
  text-align: center;
  color: var(--text-secondary);
  padding: 16px;
}

.tags-container {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-top: 8px;
}

.note-tag {
  display: flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
  transition: all 0.3s;
  margin: 4px;
}

.associated-note-tag {
  --el-tag-bg-color: var(--el-color-success-light-9);
  --el-tag-border-color: var(--el-color-success);
  --el-tag-hover-color: var(--el-color-success);
}

.similar-note-tag {
  --el-tag-bg-color: var(--el-color-info-light-9);
  --el-tag-border-color: var(--el-color-info);
  --el-tag-hover-color: var(--el-color-info);
}

.note-tag:hover {
  filter: brightness(0.95);
}

.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.section-header h5 {
  margin: 0;
  color: var(--text-primary);
  font-size: 14px;
}

/* 添加总结加载状态样式 */
.summary-loading {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--text-secondary);
}

.summary-loading .el-icon {
  font-size: 16px;
}

/* 添加旋转动画样式 */
.rotating-icon {
  animation: rotate 1s linear infinite;
}

.rotating-icon.paused {
  animation-play-state: paused;
}

@keyframes rotate {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}

.question-tag {
  cursor: pointer;
  transition: all 0.3s ease;
  background-color: var(--background-color);
  border: 1px solid var(--border-color);
  color: var(--text-secondary);
  padding: 6px 12px;
  border-radius: 4px;
}

.question-tag:hover {
  background-color: var(--primary-color-light);
  border-color: var(--primary-color);
  color: var(--primary-color);
  transform: translateY(-1px);
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
}

.question-tag:active {
  transform: translateY(0);
  box-shadow: none;
}

/* 优化按钮样式 */
.title-section :deep(.el-button--small) {
  display: none;
}

.rag-note-title.clickable {
  cursor: pointer;
  transition: color 0.2s;
}

.rag-note-title.clickable:hover {
  color: var(--primary-color);
}

.note-selector {
  width: 200px;
  margin-left: 8px;
}

/* 调整下拉菜单样式 */
:deep(.el-select-dropdown__item) {
  font-size: 14px;
  padding: 6px 12px;
}

:deep(.el-select__tags) {
  max-width: calc(100% - 30px);
}

/* 添加 RAG 区域样式 */
.rag-area {
  padding-left: 8px;
  padding-right: 8px;
  
}

.rag-controls {
  display: flex;
  align-items: center;
  gap: 12px;
}

/* 修改 RAG 开关样式 */
.rag-switch {
  --el-switch-on-color: var(--primary-color);
  --el-switch-off-color: var(--border-color);
}

/* 修改笔记选择器样式 */
.note-selector {
  width: 240px;
}

/* 调整输入区域上边距 */
.input-container {
  margin-top: 8px;
}

/* 响应式布局调整 */
@media (max-width: 768px) {
  .rag-controls {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }

  .note-selector {
    width: 100%;
  }
}

/* 添加打字机效果的样式 */
.streaming {
  position: relative;
}

.streaming::after {
  content: '▋';
  position: relative;
  display: inline-block;
  animation: blink 1s step-start infinite;
  margin-left: 2px;
  vertical-align: baseline;
}

@keyframes blink {
  50% { opacity: 0; }
}

/* 优化消息显示的过渡效果 */
.message {
  transition: all 0.3s ease;
  opacity: 1;
}

.message.assistant {
  animation: fadeIn 0.3s ease;
}

@keyframes fadeIn {
  from { opacity: 0; transform: translateY(10px); }
  to { opacity: 1; transform: translateY(0); }
}

.message-actions {
  display: flex;
  gap: 0px;  /* 只使用 gap 来控制按钮间距 */
  align-items: center;
}

/* 确保按钮本身没有额外的 margin */
.message-actions :deep(.el-button) {
  margin: 0;
}
</style>




