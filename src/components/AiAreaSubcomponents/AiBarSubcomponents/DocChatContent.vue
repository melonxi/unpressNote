<template>
  <div class="chat-content">
    <div class="messages" ref="messagesContainer">
      <template v-if="currentMessages.length">
        <div v-for="(message, index) in currentMessages" :key="index" :class="['message', message.role]">
          <div class="message-content">
            <!-- 不渲染「你 / Unpress」角色标签：craft 靠对齐 + 气泡形态区分说话人，
                 每条消息顶一行标签会把长对话撑散。用户气泡的改写按钮悬停浮出；
                 助手的操作在回答末尾成行，不压在正文上方。 -->
            <div v-if="message.role === 'user'" class="message-actions">
              <button
                class="message-action"
                type="button"
                title="编辑并重发"
                aria-label="编辑并重发"
                @click="startEditing(index, message)"
              >
                <Pencil />
              </button>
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
              <!-- 过程区：思考与工具调用共用一条左轨，整体弱于回答本身。
                   两段都默认折叠，展开状态按会话持久化。 -->
              <div
                v-if="message.role === 'assistant' && (message.reasoning || (Array.isArray(message.toolCalls) && message.toolCalls.length))"
                class="turn-process"
              >
              <div
                v-if="message.reasoning"
                class="tool-call-trace reasoning-trace"
              >
                <button
                  class="activity-toggle"
                  type="button"
                  :aria-expanded="isReasoningExpanded(message, index)"
                  @click="toggleReasoningExpanded(message, index)"
                >
                  <span
                    class="activity-toggle__chevron"
                    :class="{ 'is-open': isReasoningExpanded(message, index) }"
                    aria-hidden="true"
                  ><ChevronRight /></span>
                  <span class="activity-toggle__label">{{ reasoningLabel(message) }}</span>
                  <span
                    v-if="!isReasoningExpanded(message, index)"
                    class="activity-toggle__preview"
                  >{{ reasoningPreview(message) }}</span>
                </button>
                <div v-show="isReasoningExpanded(message, index)" class="reasoning-body">{{ message.reasoning }}</div>
              </div>

              <div
                v-if="Array.isArray(message.toolCalls) && message.toolCalls.length"
                class="tool-call-trace"
              >
                <!-- craft TurnCard 的折叠头：chevron + 步数徽标 + 一行摘要。
                     摘要只在折叠时出现，展开后第一行会重复同样的内容。 -->
                <button
                  class="activity-toggle"
                  type="button"
                  :aria-expanded="isActivityExpanded(message, index)"
                  @click="toggleActivityExpanded(message, index)"
                >
                  <span
                    class="activity-toggle__chevron"
                    :class="{ 'is-open': isActivityExpanded(message, index) }"
                    aria-hidden="true"
                  ><ChevronRight /></span>
                  <span class="activity-toggle__count">{{ message.toolCalls.length }}</span>
                  <span
                    v-if="!isActivityExpanded(message, index)"
                    class="activity-toggle__preview"
                  >{{ activityPreview(message) }}</span>
                  <span v-else class="activity-toggle__label">检索活动</span>
                </button>

                <div
                  v-for="(call, callIdx) in message.toolCalls"
                  v-show="isActivityExpanded(message, index)"
                  :key="call.toolCallId || callIdx"
                  class="tool-call-block"
                >
                  <div class="tool-call-row">
                    <!-- craft 的 ActivityStatusIcon：w-3 h-3 的状态图标，
                         而不是一个纯装饰的圆点 —— 完成/进行中要能一眼分辨。 -->
                    <!-- 完成是常态，用中性小圆点标；颜色留给真正的异常。 -->
                    <span class="tool-call-status" :class="`is-${call.status}`">
                      <CircleAlert v-if="call.status === 'error'" />
                      <LoaderCircle v-else-if="call.status === 'running'" class="rotating-icon" />
                      <span v-else class="tool-call-dot" aria-hidden="true"></span>
                    </span>
                    <span class="tool-call-name">{{ formatToolName(call.toolName) }}</span>
                    <span v-if="call.toolName === 'getContext'" class="tool-call-query">《{{ call.noteTitle || call.args?.noteId }}》</span>
                    <span v-else-if="call.args?.query" class="tool-call-query">{{ call.args.query }}</span>
                    <span v-if="call.status === 'error'" class="tool-call-meta is-error">
                      {{ call.errorMessage || '调用失败' }}
                    </span>
                    <span v-if="call.status === 'done'" class="tool-call-meta">
                      {{ call.toolName === 'getContext' ? `已读取 ${call.evidenceCount || 0} 条` : `${call.evidenceCount || 0} 条来源` }}
                    </span>
                    <span v-if="call.resultStatus === 'partial'" class="tool-call-meta">部分结果</span>
                    <span
                      v-if="call.status !== 'running' && call.startedAt && call.endedAt"
                      class="tool-call-meta is-duration"
                    >{{ formatDuration(call.endedAt - call.startedAt) }}</span>
                    <span v-if="call.status === 'running'" class="tool-call-meta is-running">执行中</span>
                    <button
                      v-if="call.trace"
                      class="trace-toggle"
                      @click="toggleTraceExpand(message, callIdx)"
                    >
                      {{ isTraceExpanded(message, callIdx) ? '收起详情' : '查看详情' }}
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
                    <span class="proposal-icon" aria-hidden="true"></span>
                    <div class="proposal-heading">
                      <span class="proposal-eyebrow">写入提案 · {{ formatProposalAction(proposal.action) }}</span>
                      <span class="proposal-title">{{ proposal.title }}</span>
                    </div>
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
                class="answer-body"
                :text="message.content"
                :citations="getRagSources(message)"
                :class="{ 'streaming': isStreaming && index === currentMessages.length - 1 }"
                @citation-click="handleInlineCitationClick(message, $event)"
              />
            </template>

            <section v-if="message.role === 'assistant' && getRagSources(message).length" class="evidence-section">
              <div v-if="message.citationValidation?.invalidCitationIds?.length" class="citation-warning">
                存在无效引用：{{ message.citationValidation.invalidCitationIds.map(id => `[${id}]`).join(' ') }}
              </div>

              <div v-if="getCitedSources(message).length" class="answer-evidence">
                <!-- 默认折叠，但折叠头里直接写出用到的笔记名：证据是可信度的锚点，
                     不能藏到什么都看不见；展开才铺开原文卡片。 -->
                <button
                  class="activity-toggle evidence-toggle"
                  type="button"
                  :aria-expanded="isEvidenceExpanded(message, index)"
                  @click="toggleEvidenceExpanded(message, index)"
                >
                  <span
                    class="activity-toggle__chevron"
                    :class="{ 'is-open': isEvidenceExpanded(message, index) }"
                    aria-hidden="true"
                  ><ChevronRight /></span>
                  <span class="activity-toggle__label">回答依据</span>
                  <span class="activity-toggle__count">{{ getCitedSources(message).length }}</span>
                  <span
                    v-if="!isEvidenceExpanded(message, index)"
                    class="activity-toggle__preview"
                  >{{ evidenceSourceSummary(message) }}</span>
                </button>
                <div v-show="isEvidenceExpanded(message, index)" class="answer-evidence-list">
                  <article
                    v-for="info in getCitedSources(message)"
                    :key="getEvidenceKey(info)"
                    class="answer-evidence-card"
                  >
                    <button class="evidence-card-main" type="button" @click="showRagDetails(info)">
                      <span class="evidence-citation-id">[{{ info.citationId }}]</span>
                      <span class="evidence-card-copy">
                        <span class="evidence-source-line">
                          <strong>{{ info.noteTitle }}</strong>
                          <span v-if="formatEvidenceLocation(info)">{{ formatEvidenceLocation(info) }}</span>
                        </span>
                        <span class="evidence-preview">{{ formatEvidencePreview(info) }}</span>
                      </span>
                    </button>
                    <button
                      class="evidence-open-note"
                      type="button"
                      :aria-label="`打开笔记 ${info.noteTitle}`"
                      @click="openAndNavigateToNote(info.noteId)"
                    >
                      打开笔记 <ArrowRight :size="13" />
                    </button>
                  </article>
                </div>
              </div>

              <div v-else-if="!message.streaming" class="evidence-not-used">
                本次回答没有采用检索片段作为结论依据。
              </div>

              <!-- 「检索候选」已下线：那是检索器捞上来但没被采用的片段，
                   对读答案的人没有意义，只会在每条回答下面多堆一块可展开的噪声。
                   要看完整召回请展开检索活动里的候选表。 -->
            </section>

            <!-- 助手操作行：模式徽标常驻（它是这条回答的属性，不该跟着鼠标闪），
                 动作按钮排在回答末尾，不再压住正文。 -->
            <div
              v-if="message.role === 'assistant' && !message.streaming && message.content"
              class="answer-actions"
            >
              <span v-if="modeLabel(message)" class="message-mode">{{ modeLabel(message) }}</span>
              <button
                class="answer-action"
                type="button"
                data-tip="复制回答"
                aria-label="复制回答"
                @click="copyMessageContent(message.content)"
              >
                <Copy />
              </button>
              <button
                class="answer-action"
                type="button"
                data-tip="存为笔记"
                aria-label="存为笔记"
                @click="createNoteFromMessage(message.content)"
              >
                <FilePlus />
              </button>
              <button
                v-if="canRegenerate(index)"
                class="answer-action"
                type="button"
                data-tip="重新生成"
                aria-label="重新生成"
                :disabled="isGenerating"
                @click="regenerateAnswer(index)"
              >
                <RefreshCw />
              </button>
            </div>
          </div>
        </div>
      </template>
      <!--
        空态只留「一句话 + 三个能直接问出口的问题」。原来这里有品牌图标、
        全大写英文、一句承诺、三张大卡片，最后再用「按需检索 · 引用可追溯 ·
        写入前确认」把那句承诺又说一遍 —— 同一件事讲两遍，卡片还空得发慌。
      -->
      <div v-else class="no-chat-selected">
        <div class="agent-welcome">
          <Heading2>{{ currentDocChat ? currentDocChat.title : '今天想弄清楚什么？' }}</Heading2>
          <p class="welcome-copy">我会检索你的笔记、附上引用，写入前先给你确认。</p>
          <div class="starter-grid">
            <button
              v-for="prompt in starterPrompts"
              :key="prompt.label"
              class="starter-card"
              type="button"
              @click="applyStarterPrompt(prompt.text)"
            >{{ prompt.label }}</button>
          </div>
        </div>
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
      <!-- 命令面板浮在输入框上方，因此不能放进 .composer-shell —— 后者靠
           overflow: hidden 裁圆角，会把浮层一起裁掉。 -->
      <div class="composer-stack">
        <ComposerCommandPalette
          :visible="isPaletteVisible"
          :title="paletteTitle"
          :items="paletteItems"
          :active-index="paletteActiveIndex"
          :empty-text="paletteEmptyText"
          @select="applyPaletteItem"
          @hover="paletteActiveIndex = $event"
        />

        <div class="composer-shell">
        <!-- 被 @ 引用的笔记以 chip 形式挂在输入框上方，替代原来的「检索范围」下拉。 -->
        <div v-if="mentionedNote" class="mention-chips">
          <span class="mention-chip">
            <AtSign aria-hidden="true" />
            {{ mentionedNote.title }}
            <button
              class="mention-chip__remove"
              type="button"
              aria-label="取消引用这篇笔记"
              @click="clearMention"
            >
              <X />
            </button>
          </span>
        </div>

        <div class="input-wrapper">
          <el-input
            ref="composerInput"
            v-model="userInput"
            type="textarea"
            :rows="1"
            :autosize="{ minRows: 1, maxRows: 10 }"
            placeholder="描述目标；输入 / 调用提示词，输入 @ 引用笔记"
            :disabled="isGenerating"
            @keydown="handleComposerKeydown"
            @input="syncTrigger"
            @click="syncTrigger"
            @blur="closePalette"
          />

          <div class="composer-actions">
            <div class="composer-tools">
              <el-button
                class="action-button"
                title="引用笔记（也可直接输入 @）"
                @click="openTriggerPalette('@')"
                :disabled="isGenerating"
              >
                <AtSign />
              </el-button>

              <el-select
                v-if="chatProfiles.length"
                v-model="currentProfileId"
                size="small"
                class="model-select"
                title="选择模型"
              >
                <el-option
                  v-for="profile in chatProfiles"
                  :key="profile.id"
                  :label="getProfileLabel(profile)"
                  :value="profile.id"
                />
              </el-select>
            </div>

            <div class="input-actions">
              <span class="composer-hint">Enter 发送 · Shift Enter 换行</span>
              <el-button :title="isGenerating ? '停止生成' : '发送消息'"
                  class="send-button"
                  :disabled="!userInput.trim() && !isGenerating"
                  @click="handleSendOrStop"
                  circle
                >
                  <LoaderCircle v-if="isLoading || isGenerating" class="rotating-icon" />
                  <ArrowUp v-else />
                </el-button>
            </div>
          </div>
        </div>
        </div>
      </div>
    </div>

    <!-- 新增：RAG 详情对话框 -->
    <el-dialog
      v-model="ragDetailsVisible"
      title="证据详情"
      width="min(680px, 86vw)"
      :before-close="handleCloseRagDetails"
    >
      <div v-if="selectedRagInfo" class="evidence-detail">
        <div class="evidence-detail-source">
          <span v-if="selectedRagInfo.citationId" class="evidence-citation-id">[{{ selectedRagInfo.citationId }}]</span>
          <div>
            <strong>{{ selectedRagInfo.noteTitle }}</strong>
            <p v-if="formatEvidenceLocation(selectedRagInfo)">{{ formatEvidenceLocation(selectedRagInfo) }}</p>
          </div>
        </div>
        <div class="evidence-detail-content">{{ selectedRagInfo.content }}</div>
        <div class="evidence-detail-meta">
          <span v-if="selectedRagInfo.chunkId">Chunk ID：{{ selectedRagInfo.chunkId }}</span>
          <span v-if="selectedRagInfo.score != null && Number.isFinite(selectedRagInfo.score)">检索分数：{{ selectedRagInfo.score.toFixed(3) }}</span>
        </div>
        <div class="evidence-detail-actions">
          <el-button @click="openSelectedEvidenceNote">打开原笔记</el-button>
        </div>
      </div>
    </el-dialog>
  </div>
</template>

<script setup lang="ts">
import { ArrowRight, ArrowUp, AtSign, ChevronRight, CircleAlert, Copy, FilePlus, LoaderCircle, Pencil, RefreshCw, X } from 'lucide-vue-next'
import { computed, ref, nextTick, onMounted, onBeforeUnmount, watch } from 'vue'
import { useAIStore } from '@/store/aiChatStore'
import { useDocChatStore } from '@/store/docChatStore'
import { useNoteStore } from '@/store/noteStore'
import type {
  ChatMode,
  Citation,
  DocChatMessage,
  DocChatRecord,
  FollowUpQuestion,
  Proposal,
  RetrievalCandidate,
  RetrievalTrace,
  ToolCallTrace,
} from '@/store/docChatStore'
import { useGlobalStore } from '@/store/globalStore'
import { usePromptStore } from '@/store/promptStore'
import { useSettingsStore, type AiProfile } from '@/store/settingsStore'
import { ElInput, ElButton, ElTag } from 'element-plus'
import { toast } from '@/services/feedback'
import Text from '@/components/Text.vue'
import emitter from '@/utils/eventBus'
import { useRouter } from 'vue-router'
import { htmlToJson, markdownToHtml } from '@/utils/editor'
import { diffWords, tokenize, type DiffSegment } from '@/components/EditorCore/extensions/AiRewrite/diffWords'
import {
  citationEvidenceKey,
  collectMessageEvidence,
  normalizeCitationId,
  partitionCitationEvidence,
} from '@/rag/citation/presentation'
import ComposerCommandPalette from './ComposerCommandPalette.vue'
import {
  applyTrigger,
  detectTrigger,
  filterByQuery,
  insertTrigger,
  moveActiveIndex,
  type ComposerTrigger,
  type PaletteItem,
} from './composerCommands'
import {
  type TurnExpansionMap,
  isTurnExpanded,
  parseExpansion,
  toggleTurn,
} from './turnExpansion'
import { storeToRefs } from 'pinia'
import { useLayoutStore } from '@/store'

const layoutStore = useLayoutStore()
const { noteFooterHeight, noteHeaderHeight } = storeToRefs(layoutStore)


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

/**
 * 前台固定走 agentic：检索与否是 Agent 自己的决策，不该做成用户开关。
 * store 仍保留 forced-rag / no-rag 三档，供 src/eval 的对照实验直接调用。
 */
const CHAT_MODE: ChatMode = 'agentic'

/*
 * label 就是用户读到的那句话，text 是真正填进输入框的完整指令。
 * 原来 label 写的是「梳理一个主题」这类能力名，点下去会发生什么全靠猜。
 */
const starterPrompts = [
  {
    label: '梳理我笔记里反复出现的主题',
    text: '请检索我的笔记，梳理最近反复出现的主题、关键观点和仍未解决的问题。',
  },
  {
    label: '找出支持和反驳某个判断的笔记',
    text: '我想验证一个判断。请先询问具体判断，再从笔记中寻找支持与反驳它的证据。',
  },
  {
    label: '把相关笔记整理成一份新笔记草稿',
    text: '请根据相关笔记整理一份结构清晰的新笔记草稿，保留引用，并在写入前让我确认。',
  },
]

function applyStarterPrompt(prompt: string): void {
  userInput.value = prompt
}

function formatToolName(toolName: string | null): string {
  const labels: Record<string, string> = {
    searchNotes: '检索笔记',
    searchKnowledge: '检索知识库',
    keywordSearchNotes: '关键词检索',
    searchExact: '精确查找',
    getContext: '读取上下文',
    listDocuments: '浏览文档',
    queryNodes: '定位内容',
    assessEvidence: '评估证据',
    proposeCreateNote: '起草新笔记',
    proposeAppendToNote: '起草追加内容',
    proposeEditNote: '起草修改',
  }
  if (!toolName) return '执行工具'
  return labels[toolName] || toolName
}

function formatDuration(milliseconds: number): string {
  if (milliseconds < 1000) return `${milliseconds}ms`
  return `${(milliseconds / 1000).toFixed(milliseconds < 10_000 ? 1 : 0)}s`
}

function formatProposalAction(action: string | undefined): string {
  if (action === 'appendToNote') return '追加内容'
  if (action === 'editNote') return '修改笔记'
  return '新建笔记'
}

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

/* ===== 活动区展开态 =====
   对齐 craft 的 TurnCard：默认折叠，展开状态按会话持久化。
   逻辑在 ./turnExpansion.ts（纯函数、可单测），这里只负责读写 localStorage。 */
const TURN_EXPANSION_KEY = 'unpressnote.turnCardExpansion'
const turnExpansion = ref<TurnExpansionMap>({})

onMounted(() => {
  try {
    turnExpansion.value = parseExpansion(localStorage.getItem(TURN_EXPANSION_KEY))
  } catch {
    turnExpansion.value = {}
  }
})

function turnId(message: DocChatMessage, index: number): string {
  return message.id || `index-${index}`
}

function isExpanded(id: string): boolean {
  const chatId = currentDocChat.value?.id
  if (!chatId) return false
  return isTurnExpanded(turnExpansion.value, chatId, id)
}

function toggleExpanded(id: string): void {
  const chatId = currentDocChat.value?.id
  if (!chatId) return
  turnExpansion.value = toggleTurn(turnExpansion.value, chatId, id, Date.now())
  try {
    localStorage.setItem(TURN_EXPANSION_KEY, JSON.stringify(turnExpansion.value))
  } catch {
    // 存储写不进去（隐私模式 / 配额满）不该影响本次交互，内存态已经切了。
  }
}

function isActivityExpanded(message: DocChatMessage, index: number): boolean {
  return isExpanded(turnId(message, index))
}

function toggleActivityExpanded(message: DocChatMessage, index: number): void {
  toggleExpanded(turnId(message, index))
}

// 思考、活动、证据三个区各记各的展开态，共用同一份存储。
function isReasoningExpanded(message: DocChatMessage, index: number): boolean {
  return isExpanded(`reasoning:${turnId(message, index)}`)
}

function toggleReasoningExpanded(message: DocChatMessage, index: number): void {
  toggleExpanded(`reasoning:${turnId(message, index)}`)
}

function isEvidenceExpanded(message: DocChatMessage, index: number): boolean {
  return isExpanded(`evidence:${turnId(message, index)}`)
}

function toggleEvidenceExpanded(message: DocChatMessage, index: number): void {
  toggleExpanded(`evidence:${turnId(message, index)}`)
}

/** 折叠时代替卡片列表出现的一行：用到了哪几篇笔记。 */
function evidenceSourceSummary(message: DocChatMessage): string {
  const titles = [...new Set(
    getCitedSources(message)
      .map((info) => String(info.noteTitle || '').trim())
      .filter(Boolean),
  )]
  if (!titles.length) return ''
  return titles.length <= 2 ? titles.join('、') : `${titles.slice(0, 2).join('、')} 等 ${titles.length} 篇`
}

function modeLabel(message: DocChatMessage): string {
  if (message.chatMode === 'agentic') return '自动检索'
  if (message.isRag) return '检索笔记'
  return ''
}

/*
 * 只有最后一条回答能重来。重来会砍掉这条回答再问一次，如果它后面还有对话，
 * 那些轮次会跟着一起没掉 —— 那是删除，不是重新生成。
 */
function canRegenerate(index: number): boolean {
  const messages = currentMessages.value
  return index === messages.length - 1
    && messages[index]?.role === 'assistant'
    && messages[index - 1]?.role === 'user'
}

const regenerateAnswer = async (index: number): Promise<void> => {
  const chat = currentDocChat.value
  if (!chat || isGenerating.value || !canRegenerate(index)) return

  const messages = [...currentMessages.value]
  const answer = messages[index]
  const question = messages[index - 1]
  const mode: ChatMode = answer.chatMode || (answer.isRag ? 'forced-rag' : 'no-rag')

  try {
    // 砍掉旧回答，保留提问，用同一个模式再问一次。
    messages.splice(index)
    await docChatStore.updateChatMessages(chat.id, messages)
    await docChatStore.sendMessage(question.content, mode, true)
  } catch (error) {
    console.error('重新生成失败:', error)
    toast.error('重新生成失败')
  }
}

/** 标题报耗时而不是字数：读者关心「等了多久」，字数只是机器指标。 */
function reasoningLabel(message: DocChatMessage): string {
  if (message.streaming && !message.content) return '思考中'
  const ms = Number(message.reasoningMs)
  if (!Number.isFinite(ms) || ms <= 0) return '已思考'
  return `已思考 ${Math.max(1, Math.round(ms / 1000))} 秒`
}

/** 折叠时的一行摘要：生成中露出最新一句，结束后留开头一句。 */
function reasoningPreview(message: DocChatMessage): string {
  const compact = String(message.reasoning || '').replace(/\s+/g, ' ').trim()
  if (!compact) return ''
  if (message.streaming) return compact.length <= 60 ? compact : `…${compact.slice(-59)}`
  return compact.length <= 60 ? compact : `${compact.slice(0, 59)}…`
}

/** 折叠时显示的一行摘要：最后一个活动的名称，对齐 craft 的 previewText。 */
function activityPreview(message: DocChatMessage): string {
  const calls = Array.isArray(message.toolCalls) ? message.toolCalls : []
  // 有正在跑的就报它；否则报失败的那条；都没有才报最后一条。
  const target = calls.find(call => call.status === 'running')
    ?? calls.find(call => call.status === 'error')
    ?? calls[calls.length - 1]
  if (!target) return ''
  const name = formatToolName(target.toolName)
  const detail = target.toolName === 'getContext'
    ? (target.noteTitle || target.args?.noteId || '')
    : (target.args?.query || '')
  return detail ? `${name} · ${detail}` : name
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

const handleSend = async (): Promise<void> => {
  if (!userInput.value.trim() || isGenerating.value) return
  const content = userInput.value.trim()
  // 上一轮的跟进问题属于上一轮，发新消息就该消失。
  followUpQuestions.value = []
  closePalette()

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
      await sendMessage(content, CHAT_MODE, false, mentionedNoteId.value)
    } else {
      throw new Error('Failed to create or set current chat')
    }
  } catch (error) {
    console.error('发送消息失败:', error)
    toast.error('发送消息失败')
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
    toast.success('新的聊天已创建')
    return newDocChat
  } catch (error) {
    console.error('创建新聊天失败:', error)
    toast.error('创建新聊天失败')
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
  toast.info('生成已停止')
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

watch([noteHeaderHeight, noteFooterHeight], updateChatContentHeight)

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

// 会话总结不再有手动入口：docChatStore.setCurrentDocChat 切换会话时会自动总结，
// 而总结的真实用途是喂给标题生成和相似笔记检索，不是给用户读的。

const getRagSources = (message: DocChatMessage): Citation[] => {
  return collectMessageEvidence(message)
}

const getEvidenceKey = (info: Citation): string => citationEvidenceKey(info)

/*
 * 回答依据只取正文实际出现的 citationId，避免把“被检索到”误呈现成
 * “支撑了最终回答”。没被引用的召回片段不再单独列出。
 */
const getCitedSources = (message: DocChatMessage): Citation[] => {
  return partitionCitationEvidence(message.content, getRagSources(message)).cited
}

const formatEvidenceLocation = (info: Citation): string => {
  if (info.headingLabel) return info.headingLabel
  if (Array.isArray(info.headingPath)) return info.headingPath.filter(Boolean).join(' / ')
  return ''
}

const formatEvidencePreview = (info: Citation): string => {
  const compact = String(info.preview || info.content || '').replace(/\s+/g, ' ').trim()
  return compact.length <= 220 ? compact : `${compact.slice(0, 219)}…`
}

const handleInlineCitationClick = (
  message: DocChatMessage,
  citationId: number,
): void => {
  const info = getRagSources(message).find(
    (source) => normalizeCitationId(source.citationId) === citationId,
  )
  if (!info) {
    toast.warning(`引用 [${citationId}] 没有对应的证据`)
    return
  }
  showRagDetails(info)
}

const openSelectedEvidenceNote = async (): Promise<void> => {
  const noteId = selectedRagInfo.value?.noteId
  if (!noteId) return
  handleCloseRagDetails()
  await openAndNavigateToNote(noteId)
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

// 「查找关联笔记」按钮已下线：Agent 回答里的引用来源才是「这次用到了哪些笔记」
// 的可信答案，再并排放一份基于会话总结的向量检索结果只会让人不知道该信哪个。

// 切换会话时清掉上一场的跟进问题。
watch(currentDocChat, () => {
  followUpQuestions.value = []
  closePalette()
})

const copyMessageContent = async (content: string): Promise<void> => {
  try {
    await navigator.clipboard.writeText(content)
    toast.success('内容已复制')
  } catch (error) {
    console.error('复制失败:', error)
    toast.error('复制失败')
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
    toast.warning('息内容不能为空')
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
    
    toast.success('消息已更新')
  } catch (error) {
    console.error('更新消息失败:', error)
    toast.error('更新消息失败')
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

const promptStore = usePromptStore()

const followUpQuestions = ref<FollowUpQuestion[]>([])
const isGeneratingQuestions = ref(false)

/**
 * 短回答不生成跟进问题。跟进问题是额外一次模型调用，一句话的答复上面挂三个
 * 「继续深入」既没内容可挖，也不值这份延迟和成本。
 */
const FOLLOW_UP_MIN_ANSWER_LENGTH = 200

/** 回答收尾后自动生成跟进问题 —— 原来要用户点一下脑子按钮，那时候他早就想好下一句了。 */
const maybeGenerateFollowUps = async (): Promise<void> => {
  if (!currentDocChat.value || isGeneratingQuestions.value) return

  const last = currentMessages.value[currentMessages.value.length - 1]
  if (!last || last.role !== 'assistant') return
  if (last.content.trim().length < FOLLOW_UP_MIN_ANSWER_LENGTH) return

  try {
    isGeneratingQuestions.value = true
    followUpQuestions.value = await docChatStore.generateFollowUpQuestions()
  } catch (error) {
    // 跟进问题是锦上添花，失败了不该弹错误打断用户。
    console.error('生成跟进问题失败:', error)
  } finally {
    isGeneratingQuestions.value = false
  }
}

watch(isGenerating, (now, before) => {
  if (before && !now) void maybeGenerateFollowUps()
})

// 添加选择问题的方法
const selectFollowUpQuestion = (question: string): void => {
  userInput.value = question
}

// 添加新的合并处理方法
const handleSendOrStop = (): void => {
  if (isGenerating.value) {
    stopGeneration()
  } else {
    handleSend()
  }
}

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
    toast.error('打开笔记失败')
  }
}

// AI 写入提案（里程碑 3）：接受 -> 按 action 执行创建或追加；放弃 -> 仅标记状态
const acceptProposal = async (message: DocChatMessage, proposal: Proposal): Promise<void> => {
  if (!message.id) return
  try {
    const noteId = await docChatStore.acceptNoteProposal(message.id, proposal.toolCallId)
    if (noteId) {
      toast.success(
        proposal.action === 'appendToNote' ? '内容已追加到笔记'
          : proposal.action === 'editNote' ? '笔记已修改'
            : `笔记「${proposal.title}」已创建`,
      )
    }
  } catch (error) {
    console.error('执行提案失败:', error)
    toast.error(error instanceof Error ? error.message : '执行失败，请重试')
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

// 获取知识库中的笔记
const knowledgeBaseNotes = computed(() => {
  return Object.values(noteStore.noteTreeMap)
    .filter(note => note.is_in_knowledge_base && !note.is_trash)
    .sort((a, b) => a.title.localeCompare(b.title))
})

/* ===== 输入框内的 / 与 @ =====
   替代原来的「提示词」下拉和「检索范围」下拉。触发判定与文本改写在
   ./composerCommands.ts（纯函数、可单测），这里只负责光标、焦点和数据源。 */

const composerInput = ref<InstanceType<typeof ElInput> | null>(null)
const activeTrigger = ref<ComposerTrigger | null>(null)
const paletteActiveIndex = ref(0)

/** 当前被 @ 引用的笔记。目前只支持一篇 —— store 的 sendMessage 也只收单个 noteId。 */
const mentionedNoteId = ref<string | null>(null)
const mentionedNote = computed(() =>
  mentionedNoteId.value ? noteStore.noteTreeMap[mentionedNoteId.value] ?? null : null,
)

function clearMention(): void {
  mentionedNoteId.value = null
}

function textareaEl(): HTMLTextAreaElement | null {
  return composerInput.value?.textarea ?? null
}

const paletteItems = computed<PaletteItem[]>(() => {
  const trigger = activeTrigger.value
  if (!trigger) return []

  if (trigger.type === 'slash') {
    return filterByQuery(promptStore.aiCommands, trigger.query, command => command.label)
      .map(command => ({ key: command.label, label: command.label, description: command.prompt }))
  }
  return filterByQuery(knowledgeBaseNotes.value, trigger.query, note => note.title)
    .map(note => ({ key: note.id, label: note.title }))
})

const isPaletteVisible = computed(() => activeTrigger.value !== null)
const paletteTitle = computed(() => (activeTrigger.value?.type === 'slash' ? '提示词' : '引用笔记'))
const paletteEmptyText = computed(() =>
  activeTrigger.value?.type === 'slash' ? '没有匹配的提示词' : '没有匹配的笔记',
)

function closePalette(): void {
  activeTrigger.value = null
  paletteActiveIndex.value = 0
}

/** 每次输入或移动光标后重算触发态。 */
function syncTrigger(): void {
  const el = textareaEl()
  if (!el) return
  const next = detectTrigger(userInput.value, el.selectionStart ?? 0)
  // 触发词变了就把高亮拉回第一项，否则筛完之后高亮会停在越界的下标上。
  if (next?.start !== activeTrigger.value?.start || next?.query !== activeTrigger.value?.query) {
    paletteActiveIndex.value = 0
  }
  activeTrigger.value = next
}

function setComposerText(text: string, caret: number): void {
  userInput.value = text
  nextTick(() => {
    const el = textareaEl()
    if (!el) return
    el.focus()
    el.setSelectionRange(caret, caret)
    syncTrigger()
  })
}

/** 点按钮唤出面板：在光标处插入触发符，剩下的交给正常的输入流程。 */
function openTriggerPalette(char: string): void {
  const el = textareaEl()
  const caret = el?.selectionStart ?? userInput.value.length
  const patch = insertTrigger(userInput.value, caret, char)
  setComposerText(patch.text, patch.caret)
}

function applyPaletteItem(index: number): void {
  const trigger = activeTrigger.value
  const item = paletteItems.value[index]
  const el = textareaEl()
  if (!trigger || !item || !el) return

  const caret = el.selectionStart ?? userInput.value.length
  if (trigger.type === 'slash') {
    const command = promptStore.aiCommands.find(entry => entry.label === item.key)
    if (!command) return
    const patch = applyTrigger(userInput.value, trigger, caret, command.prompt)
    closePalette()
    setComposerText(patch.text, patch.caret)
    return
  }

  // @ 选中后把触发词从文本里抹掉，笔记以 chip 的形式单独存在。
  mentionedNoteId.value = item.key
  const patch = applyTrigger(userInput.value, trigger, caret, '')
  closePalette()
  setComposerText(patch.text, patch.caret)
}

// el-input 的 keydown 声明是 Event | KeyboardEvent，这里收宽类型再收窄。
function handleComposerKeydown(evt: Event | KeyboardEvent): void {
  if (!(evt instanceof KeyboardEvent)) return
  const event = evt

  if (isPaletteVisible.value) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      paletteActiveIndex.value = moveActiveIndex(
        paletteActiveIndex.value,
        event.key === 'ArrowDown' ? 1 : -1,
        paletteItems.value.length,
      )
      return
    }
    if (event.key === 'Escape') {
      event.preventDefault()
      closePalette()
      return
    }
    if ((event.key === 'Enter' || event.key === 'Tab') && paletteItems.value.length) {
      event.preventDefault()
      applyPaletteItem(paletteActiveIndex.value)
      return
    }
  }

  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault()
    void handleSend()
  }
}

/* ===== 模型选择 =====
   从底部状态栏搬进输入框：换模型是「发这条消息之前」的决定，
   该和输入框待在一起，而不是在屏幕最下沿的状态条里。 */
const settingsStore = useSettingsStore()
const { aiProfiles } = storeToRefs(settingsStore)

const chatProfiles = computed(() =>
  aiProfiles.value.filter(profile => profile.status === 'enabled' && profile.type === 'chat'),
)

const currentProfileId = computed({
  get: () => settingsStore.currentChatProfileId,
  set: (id: string | null) => {
    if (id && chatProfiles.value.some(profile => profile.id === id)) {
      settingsStore.setCurrentChatProfile(id)
    }
  },
})

function getProfileLabel(profile: AiProfile): string {
  switch (profile.interfaceType) {
    case 'openaiCompatible':
      return profile.openaiCompatible?.model || '未设置'
    case 'anthropic':
      return profile.anthropic?.model || '未设置'
    default:
      return profile.id
  }
}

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
    
    toast.success('笔记创建成功')
  } catch (error) {
    console.error('创建笔记失败:', error)
    toast.error('创建笔记失败，请重试')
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
/* AI 创建笔记提案卡片（里程碑 3） */
.note-proposals {
  margin: 8px 0;
}

.note-proposal-card {
  border: 1px solid var(--foreground-10);
  border-radius: 8px;
  padding: 10px 12px;
  margin-bottom: 8px;
  background: var(--foreground-2);

  &.is-accepted { border-color: color-mix(in oklab, var(--success) 35%, var(--background)); background: color-mix(in oklab, var(--success) 10%, var(--background)); }
  &.is-rejected { opacity: 0.55; }
}

.proposal-header {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  font-size: var(--app-text-sm);
}

.proposal-badge {
  margin-left: auto;
  font-size: var(--app-text-2xs);
  font-weight: normal;
  padding: 1px 8px;
  border-radius: 10px;
  background: var(--success);
  color: var(--background);

  &.pending { background: var(--info); }
  &.rejected { background: var(--foreground-40); }
}

.proposal-reason {
  font-size: var(--app-text-xs);
  color: var(--foreground-muted);
  margin-top: 4px;
}

.proposal-content-preview {
  margin-top: 6px;
  font-size: var(--app-text-xs);
  color: var(--foreground-60);
  white-space: pre-wrap;
  max-height: 120px;
  overflow-y: auto;
  background: var(--background);
  border: 1px solid var(--foreground-10);
  border-radius: 4px;
  padding: 6px 8px;
}

/* 编辑提案的前后 diff 预览（里程碑 6 切片 A） */
.proposal-diff {
  max-height: 180px;

  .diff-del {
    background: color-mix(in oklab, var(--destructive) 16%, var(--background));
    color: var(--destructive-text);
    text-decoration: line-through;
  }
  .diff-ins {
    background: color-mix(in oklab, var(--success) 20%, var(--background));
    color: var(--success-text);
  }
  .diff-block-old {
    background: color-mix(in oklab, var(--destructive) 16%, var(--background));
    color: var(--destructive-text);
    text-decoration: line-through;
    border-radius: 3px;
    padding: 2px 4px;
    margin-bottom: 6px;
  }
  .diff-block-new {
    background: color-mix(in oklab, var(--success) 20%, var(--background));
    color: var(--success-text);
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
  font-size: var(--app-text-xs);
  cursor: pointer;

  &.accept { background: var(--accent); color: var(--background); }
  &.accept:hover { opacity: 0.85; }
  &.reject { background: var(--foreground-3); color: var(--foreground-60); }
}

.proposal-created {
  margin-top: 6px;
}

.proposal-link {
  border: none;
  background: none;
  color: var(--accent);
  font-size: var(--app-text-xs);
  cursor: pointer;
  padding: 0;
}

.tool-call-trace {
  margin: 6px 0 8px;
  padding: 6px 10px;
  background: var(--bg-secondary, var(--foreground-3));
  border-left: 3px solid var(--primary, var(--accent));
  border-radius: 4px;
  font-size: var(--app-text-xs);
  color: var(--text-secondary, var(--foreground-60));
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
  color: var(--primary, var(--accent));
}

.tool-call-query {
  font-style: italic;
  color: var(--text-primary, var(--foreground));
}

.tool-call-meta {
  color: var(--text-secondary, var(--foreground-40));
  font-size: var(--app-text-2xs);
}

.trace-toggle {
  background: transparent;
  border: 1px solid var(--border, var(--foreground-10));
  color: var(--primary, var(--accent));
  font-size: var(--app-text-2xs);
  padding: 2px 8px;
  border-radius: 4px;
  cursor: pointer;
  margin-left: auto;
}

.trace-toggle:hover {
  background: var(--bg-hover, color-mix(in oklab, var(--accent) 10%, var(--background)));
}

.trace-panel {
  margin-top: 6px;
  padding: 8px 10px;
  background: var(--bg-primary, var(--background));
  border: 1px dashed var(--border, var(--foreground-10));
  border-radius: 4px;
  font-size: var(--app-text-2xs);
  color: var(--text-primary, var(--foreground));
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
  background: var(--bg-secondary, var(--foreground-3));
  border-radius: 3px;
}

.trace-timings span {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  color: var(--text-secondary, var(--foreground-60));
}

.trace-fusion {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  color: var(--text-secondary, var(--foreground-60));
}

.trace-section-title {
  font-weight: 600;
  margin-top: 6px;
  margin-bottom: 4px;
  color: var(--text-primary, var(--foreground));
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
  color: var(--text-secondary, var(--foreground-40));
}

.trace-cand-table {
  width: 100%;
  border-collapse: collapse;
  font-size: var(--app-text-2xs);
}

.trace-cand-table th,
.trace-cand-table td {
  border-bottom: 1px solid var(--border-light, var(--foreground-10));
  padding: 3px 6px;
  text-align: left;
  vertical-align: top;
}

.trace-cand-table th {
  font-weight: 600;
  color: var(--text-secondary, var(--foreground-60));
  background: var(--bg-secondary, var(--foreground-2));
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
  background: var(--bg-success-light, color-mix(in oklab, var(--accent) 8%, var(--background)));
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
  font-size: var(--app-text-md);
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

.messages {
  flex-grow: 1;
  overflow-y: auto;
  padding-left: 16px;
  padding-right: 16px;
  display: flex;
  flex-direction: column;
}

/* 旧的 .message / .message.user / .message.assistant / .message-header /
   .message-role / .message-content 定义已删除：它们与文件末尾「Agent workspace
   visual language」那组作用在同一批元素上，只是被后者部分覆盖，剩下的
   background-color / align-self 会漏出来（曾导致用户气泡被画成通栏灰条）。
   角色标签随 craft 对齐一并移除，.message-header / .message-role 不再存在。 */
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
  font-size: var(--app-text-sm);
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

/* 添加旋转动画样式 */
.rotating-icon {
  animation: rotate 1s linear infinite;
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
  box-shadow: 0 2px 4px color-mix(in oklch, var(--foreground) 10%, transparent);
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

/* 调整下拉菜单样式 */
:deep(.el-select-dropdown__item) {
  font-size: var(--app-text-sm);
  padding: 6px 12px;
}

:deep(.el-select__tags) {
  max-width: calc(100% - 30px);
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

/* 助手消息的入场动画。`transition: all` 已去掉 —— 它会把新加的 background 与
   box-shadow 也一起过渡，气泡在首帧会有一次可见的底色渐变。 */
.message.assistant {
  animation: fadeIn var(--duration-base) var(--ease-standard);
}

@keyframes fadeIn {
  from { opacity: 0; transform: translateY(0.625rem); }
  to { opacity: 1; transform: translateY(0); }
}

@media (prefers-reduced-motion: reduce) {
  .message.assistant {
    animation: none;
  }
}

/* ===== Agent workspace visual language =====
   会话面的最终规格，对齐 craft 的 ChatDisplay / UserMessageBubble / CHAT_LAYOUT。
   前面的历史规则只覆盖次级面板与对话框，不再插手这批元素。 */
/* 用 flex 分配高度，而不是 height: 100%。
   实测 height: 100% 在这条父链下解出 820px 塞进 752px 的 el-main，父级
   overflow: hidden 把底部 68px 裁掉 —— 那正好是输入区的工具条，发送按钮
   因此一直不可点。flex: 1 1 0 + min-height: 0 让它精确等于可用空间。 */
.chat-content {
  min-height: 0;
  height: auto;
  flex: 1 1 0;
  overflow: hidden;
  background: var(--background);
}

/* 会话面几何对齐 craft 的 CHAT_LAYOUT（packages/ui/src/lib/layout.ts）：
   maxWidth max-w-[840px] / containerPadding px-5 py-8 / messageSpacing space-y-2.5。
   840px 恰好是 56rem @15px 根字号，与此前的取值一致，这里只改内边距与行距。 */
/* min-height: 0 是必须的：只有 flex-grow + overflow-y 时，flex item 不会收缩到
   内容高度以下，长对话会把下方的输入区整个挤出可视区 —— 发送键因此一直看不见。 */
.messages {
  min-height: 0;
  gap: 0.625rem;
  padding: 2rem 1.25rem;
  /* craft SessionViewer 的上下渐隐遮罩：滚动内容在两端淡出，
     而不是被容器边界硬切一刀。 */
  mask-image: linear-gradient(
    to bottom,
    transparent 0,
    black 2rem,
    black calc(100% - 2rem),
    transparent 100%
  );
}

.message {
  position: relative;
  display: flex;
  width: min(100%, 56rem);
  margin: 0 auto;
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  transition:
    opacity var(--duration-base) var(--ease-standard),
    transform var(--duration-base) var(--ease-standard);
}

/* craft 用「对齐 + 气泡形态」区分说话人，不用角色标签：
   用户在右、16px 大圆角、无阴影；助手在左、8px 圆角、背景色 + 描边阴影。
   两侧最大宽度也不同（80% / 90%），让长回答比提问更靠近通栏。 */
.message.user {
  justify-content: flex-end;
  /* craft 的 userMessagePadding: pt-4 pb-2，把提问与上一轮回答拉开。 */
  padding: 1rem 0 0.5rem;
}

.message.user > .message-content {
  max-width: 80%;
  padding: 0.5rem 1rem 0.625rem;
  border-radius: var(--radius-bubble);
  background: var(--user-message-bubble);
}

.message.assistant {
  justify-content: flex-start;
}

.message.assistant > .message-content {
  max-width: 90%;
  min-width: 0;
  padding: 0.75rem 1rem 0.75rem 1.5rem;
  border-radius: var(--radius-overlay);
  background: var(--background);
  box-shadow: var(--shadow-minimal);
}

.message-content {
  position: relative;
  display: flex;
  flex-direction: column;
  word-break: break-word;
}

/* craft 的做法是把操作按钮绝对定位到气泡右上角、悬停才浮现，
   而不是常驻占一行。 */
.message-actions {
  position: absolute;
  top: 0.375rem;
  right: 0.5rem;
  z-index: var(--z-local);
  display: flex;
  align-items: center;
  opacity: 0;
  gap: 0.25rem;
  transition: opacity var(--duration-fast) var(--ease-standard);
}

.message:hover .message-actions,
.message:focus-within .message-actions {
  opacity: 1;
}

.message-action {
  display: inline-grid;
  width: 1.6rem;
  height: 1.6rem;
  padding: 0;
  border: 0;
  border-radius: var(--radius-component-sm);
  background: transparent;
  color: var(--foreground-subtle);
  cursor: pointer;
  place-items: center;
}

.message-action:hover {
  background: var(--foreground-5);
  color: var(--foreground);
}

.message-action:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}

/* 模式徽标去掉底色和阴影：它只是一句注解，之前那个实心方块比它承载的
   信息重得多，反而盖过了旁边真正可点的按钮。 */
.message-mode {
  display: inline-flex;
  height: 1.6rem;
  align-items: center;
  padding-right: 0.375rem;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-weight: 500;
}

@media (prefers-reduced-motion: reduce) {
  .message,
  .message-actions {
    transition: none;
  }
}

.tool-call-trace {
  margin: 0.5rem 0 0.75rem;
  padding: 0.25rem 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  color: var(--foreground-muted);
}

/* 工具活动区对齐 craft 的 TurnCard 活动行：
   行是 flex items-center gap-2 py-0.5，状态图标 w-3 h-3 内联在行首，
   不再用「绝对定位圆点 + 竖向连接线」的时间轴形态 —— craft 的连接线只在
   子任务树（TreeViewConnector）里出现，平铺的工具调用不画线。 */
/* craft 的折叠头：pl-2.5 pr-1.5 py-1.5 rounded-[8px]，hover 淡底。 */
.activity-toggle {
  display: flex;
  width: 100%;
  align-items: center;
  padding: 0.375rem 0.375rem 0.375rem 0.625rem;
  border: 0;
  border-radius: var(--radius-overlay);
  background: transparent;
  color: var(--foreground-muted);
  cursor: pointer;
  font: inherit;
  font-size: var(--app-text-xs);
  gap: 0.4rem;
  line-height: 1.15rem;
  text-align: left;
}

.activity-toggle:hover {
  background: var(--foreground-3);
  color: var(--foreground);
}

.activity-toggle:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}

/* 图标要和文字一样高才对得齐：全局的 .lucide 是 18px，塞进这个 12.8px 的
   盒子会上下溢出，视觉上比 12px 的标签大一圈，看起来就是「没对齐、偏下」。
   这里把盒子拉到一行文字的高度，并把图标压到字号大小。 */
.activity-toggle__chevron {
  display: grid;
  width: 1.15rem;
  height: 1.15rem;
  flex-shrink: 0;
  place-items: center;
  transition: transform var(--duration-fast) var(--ease-standard);
}

.activity-toggle__chevron .lucide {
  width: var(--app-text-xs);
  height: var(--app-text-xs);
  stroke-width: 3;
}

.activity-toggle__chevron.is-open {
  transform: rotate(90deg);
}

/* 步数徽标与工具行的状态徽标同规格。 */
.activity-toggle__count {
  display: inline-flex;
  height: 1.1rem;
  flex-shrink: 0;
  align-items: center;
  padding: 0 0.375rem;
  border-radius: var(--radius-component-sm);
  background: var(--background);
  box-shadow: var(--shadow-minimal);
  color: var(--foreground-muted);
  font-size: var(--app-text-2xs);
  font-variant-numeric: tabular-nums;
  font-weight: 500;
}

.activity-toggle__preview {
  min-width: 0;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tool-call-block {
  position: relative;
  padding: 0;
}

/* 过程区：思考 + 检索活动共用一条左轨，整体缩进并压暗，
   让它读起来是回答的旁注，而不是与回答并列的另一段正文。 */
.turn-process {
  margin: 0 0 0.75rem;
  padding-left: 0.75rem;
  border-left: 2px solid var(--foreground-10);
}

.turn-process .tool-call-trace {
  margin: 0;
}

.turn-process .tool-call-trace + .tool-call-trace {
  margin-top: 0.125rem;
}

/* 思考正文比工具行还要弱一档：它是模型的自言自语，不该和结论抢注意力。 */
.reasoning-body {
  max-height: 14rem;
  overflow-y: auto;
  padding: 0.125rem 0 0.5rem 1.85rem;
  color: var(--foreground-subtle);
  font-size: var(--app-text-xs);
  line-height: 1.65;
  white-space: pre-wrap;
}

/* 折叠头的文字标签。与活动区的数字徽标区分：思考没有可数的步数，
   给它徽标只会让两个头看起来是同一种东西。 */
.activity-toggle__label {
  flex-shrink: 0;
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
  font-weight: 500;
}

/* 回答与过程区之间留一档呼吸，避免正文首句被读成工具的输出。 */
.answer-body {
  margin-top: 0.25rem;
}

.evidence-toggle {
  padding-left: 0;
}

/* 助手操作行。常驻但压得很淡，鼠标碰到才提亮 —— 悬停才出现的按钮
   在触摸屏上等于不存在。 */
.answer-actions {
  display: flex;
  align-items: center;
  margin-top: 0.5rem;
  gap: 0.25rem;
}

.answer-action {
  position: relative;
  display: inline-grid;
  width: 1.6rem;
  height: 1.6rem;
  padding: 0;
  border: 0;
  border-radius: var(--radius-component-sm);
  background: transparent;
  color: var(--foreground-subtle);
  cursor: pointer;
  place-items: center;
}

.answer-action:hover:not(:disabled) {
  background: var(--foreground-5);
  color: var(--foreground);
}

.answer-action:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}

.answer-action:disabled {
  cursor: default;
  opacity: 0.4;
}

/* 自绘提示气泡：系统原生 title 要悬停快一秒才出来，图标又没有文字，
   第一次用的人只能干等或者靠猜。 */
.answer-action::after {
  position: absolute;
  bottom: calc(100% + 0.3rem);
  left: 50%;
  padding: 0.15rem 0.4rem;
  border-radius: var(--radius-component-sm);
  background: var(--foreground);
  color: var(--background);
  content: attr(data-tip);
  font-size: var(--app-text-2xs);
  opacity: 0;
  pointer-events: none;
  transform: translateX(-50%);
  transition: opacity var(--duration-fast) var(--ease-standard);
  white-space: nowrap;
}

.answer-action:hover:not(:disabled)::after,
.answer-action:focus-visible::after {
  opacity: 1;
}

@media (prefers-reduced-motion: reduce) {
  .answer-action::after {
    transition: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .activity-toggle__chevron {
    transition: none;
  }
}

.tool-call-row {
  min-height: 1.5rem;
  align-items: center;
  padding: 0.125rem 0;
  gap: 0.5rem;
  line-height: 1.45;
}

/* 行首状态位。完成态是常态，用一个中性小圆点占位就够；
   成功色留给真正需要被看见的东西，否则出错时反而没有对比可用。 */
.tool-call-status {
  display: inline-grid;
  width: 1.15rem;
  height: 1.15rem;
  flex-shrink: 0;
  place-items: center;
  color: var(--foreground-subtle);
}

.tool-call-status .lucide {
  width: var(--app-text-xs);
  height: var(--app-text-xs);
}

.tool-call-status.is-error {
  color: var(--destructive-text);
}

.tool-call-dot {
  width: 0.3rem;
  height: 0.3rem;
  border-radius: 50%;
  background: var(--foreground-30);
}

.tool-call-name {
  flex-shrink: 0;
  color: var(--foreground);
  font-family: var(--font-sans);
  font-size: var(--app-text-xs);
  font-weight: 550;
}

/* 不占满剩余宽度：撑满会把「N 条来源 / 耗时」推到行尾，
   读一行要横跨整个面板。让它们紧跟在查询词后面。 */
.tool-call-query {
  min-width: 0;
  max-width: 22rem;
  flex: 0 1 auto;
  overflow: hidden;
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
  font-style: normal;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* craft 的状态徽标：px-1.5 py-0.5 rounded-[4px] bg-background shadow-minimal
   text-[10px]。用阴影 ring 而非 1px 边框，与全局阴影体系一致。 */
.tool-call-meta {
  display: inline-flex;
  height: 1.1rem;
  flex-shrink: 0;
  align-items: center;
  padding: 0 0.375rem;
  border-radius: var(--radius-component-sm);
  background: var(--background);
  box-shadow: var(--shadow-minimal);
  color: var(--foreground-muted);
  font-size: var(--app-text-2xs);
  font-variant-numeric: tabular-nums;
}

.tool-call-meta.is-duration {
  color: var(--foreground-subtle);
}

/* 进行中与失败用 color-mix 淡底 + 同色描边阴影，对齐 craft 的 shadow-tinted 用法。 */
.tool-call-meta.is-running {
  --shadow-color: var(--accent-rgb);
  background: color-mix(in oklab, var(--accent) 5%, var(--background));
  box-shadow: var(--shadow-tinted);
  color: var(--accent);
}

.tool-call-meta.is-error {
  --shadow-color: var(--destructive-rgb);
  background: color-mix(in oklab, var(--destructive) 5%, var(--background));
  box-shadow: var(--shadow-tinted);
  color: var(--destructive-text);
  font-weight: 500;
}

.trace-toggle {
  margin-left: auto;
  padding: 0.15rem 0.45rem;
  border-color: transparent;
  border-radius: var(--radius-component-sm);
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
}

.trace-toggle:hover {
  border-color: transparent;
  background: var(--foreground-5);
  color: var(--foreground);
}

.trace-panel {
  margin-top: 0.45rem;
  padding: 0.75rem;
  border: 1px solid var(--foreground-10);
  border-radius: var(--radius-overlay);
  background: var(--foreground-2);
  box-shadow: inset 0 1px 0 oklch(from var(--foreground) l c h / 0.025);
}

.note-proposals {
  margin: 0.75rem 0;
}

.note-proposal-card {
  padding: 0.9rem;
  border: 1px solid var(--foreground-10);
  border-radius: var(--radius-overlay);
  background: var(--background);
  box-shadow: var(--shadow-minimal);
}

.note-proposal-card.is-accepted {
  border-color: color-mix(in oklab, var(--success) 32%, var(--background));
  background: color-mix(in oklab, var(--success) 6%, var(--background));
}

.proposal-header {
  align-items: flex-start;
  gap: 0.65rem;
}

.proposal-icon {
  position: relative;
  flex: 0 0 auto;
  width: 1.8rem;
  height: 1.8rem;
  border-radius: var(--radius-component);
  background: var(--foreground-5);
}

.proposal-icon::before,
.proposal-icon::after {
  position: absolute;
  content: '';
}

.proposal-icon::before {
  top: 0.45rem;
  left: 0.55rem;
  width: 0.65rem;
  height: 0.8rem;
  border: 1px solid var(--foreground-50);
  border-radius: 0.1rem;
}

.proposal-icon::after {
  right: 0.35rem;
  bottom: 0.4rem;
  width: 0.45rem;
  height: 1px;
  background: var(--foreground);
  transform: rotate(-45deg);
}

.proposal-heading {
  display: flex;
  flex: 1;
  min-width: 0;
  flex-direction: column;
  gap: 0.15rem;
}

.proposal-eyebrow {
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  font-weight: 550;
}

.proposal-title {
  overflow: hidden;
  color: var(--foreground);
  font-size: var(--app-text-sm);
  font-weight: 650;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.proposal-badge {
  margin-left: 0;
  padding: 0.2rem 0.5rem;
  border-radius: 999px;
  background: color-mix(in oklab, var(--success) 13%, var(--background));
  color: var(--success-text);
  font-size: var(--app-text-2xs);
  font-weight: 600;
}

.proposal-badge.pending {
  background: color-mix(in oklab, var(--info) 14%, var(--background));
  color: var(--info-text);
}

.proposal-badge.rejected {
  background: var(--foreground-5);
  color: var(--foreground-muted);
}

.proposal-reason {
  margin: 0.6rem 0 0 2.45rem;
  color: var(--foreground-muted);
}

.proposal-content-preview {
  margin: 0.75rem 0 0 2.45rem;
  padding: 0.65rem 0.75rem;
  border-color: var(--foreground-10);
  border-radius: var(--radius-component);
  background: var(--foreground-2);
  color: var(--foreground-muted);
  line-height: 1.55;
}

.proposal-actions,
.proposal-created {
  margin-left: 2.45rem;
}

.proposal-btn {
  min-height: var(--component-height-sm);
  padding: 0 0.75rem;
  border: 1px solid var(--foreground-10);
  border-radius: var(--radius-component);
  background: transparent;
  color: var(--foreground);
  font-weight: 600;
  transition:
    background-color var(--duration-fast) var(--ease-standard),
    color var(--duration-fast) var(--ease-standard),
    border-color var(--duration-fast) var(--ease-standard);
}

.proposal-btn.accept {
  border-color: var(--foreground);
  background: var(--foreground);
  color: var(--background);
}

.proposal-btn.accept:hover {
  opacity: 0.9;
}

.proposal-btn.reject:hover {
  background: var(--foreground-5);
}

.rag-info {
  display: flex;
  margin-top: 1rem;
  flex-direction: column;
  gap: 0.4rem;
  border-radius: 0;
  background: transparent;
}

.rag-info::before {
  color: var(--foreground-subtle);
  content: '来源';
  font-size: var(--app-text-2xs);
  font-weight: 700;
  letter-spacing: 0.08em;
}

.rag-group {
  margin: 0;
  padding: 0.55rem 0.65rem;
  border: 1px solid var(--foreground-10);
  border-radius: var(--radius-component);
  background: var(--foreground-2);
}

.rag-group-header {
  justify-content: flex-start;
  gap: 0.75rem;
  padding: 0;
}

.rag-note-title {
  padding: 0;
  color: var(--foreground);
  font-size: var(--app-text-xs);
  font-weight: 600;
}

.rag-note-title:hover {
  background: transparent;
  color: var(--accent);
}

.rag-items {
  margin-left: auto;
  justify-content: flex-end;
}

.rag-score {
  padding: 0.15rem 0.35rem;
  border: 1px solid var(--foreground-10);
  border-radius: var(--radius-component-sm);
  color: var(--foreground-muted);
  font-size: var(--app-text-2xs);
}

.rag-score:hover {
  background: var(--foreground-5);
  color: var(--foreground);
}

.no-chat-selected {
  padding: 2rem;
  color: var(--foreground);
}

.agent-welcome {
  display: flex;
  width: min(100%, 44rem);
  flex-direction: column;
  align-items: center;
}

.agent-welcome h2 {
  margin: 0;
  color: var(--foreground);
  font-size: var(--app-text-xl);
  font-weight: 680;
  letter-spacing: -0.025em;
}

.welcome-copy {
  margin: 0.5rem 0 1.25rem;
  color: var(--foreground-muted);
  font-size: var(--app-text-sm);
  line-height: 1.65;
  text-align: center;
}

/* 三张卡片，一张一句能直接问出口的话。卡片高度跟着内容走，不再用
   min-height 撑出一片空。 */
.starter-grid {
  display: grid;
  width: 100%;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 0.5rem;
}

.starter-card {
  padding: 0.7rem 0.8rem;
  border: 1px solid var(--foreground-10);
  border-radius: var(--radius-overlay);
  background: var(--foreground-2);
  color: var(--foreground);
  cursor: pointer;
  font: inherit;
  font-size: var(--app-text-xs);
  line-height: 1.55;
  text-align: left;
  transition:
    background-color var(--duration-fast) var(--ease-standard),
    border-color var(--duration-fast) var(--ease-standard),
    box-shadow var(--duration-fast) var(--ease-standard);
}

.starter-card:hover {
  border-color: var(--foreground-20);
  background: var(--background);
  box-shadow: var(--shadow-minimal);
}

.starter-card:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}

/* craft 的 ChatInputZone 外层：mt-1 px-4 pb-4。flex-shrink: 0 与上面 .messages
   的 min-height: 0 是一对，缺一个输入区都会被长对话挤走。 */
.input-area {
  flex-shrink: 0;
  padding: 0.25rem 1rem 1rem;
  border-top: 0;
  background: var(--background);
}

/* 输入区对齐 craft 的 InputContainer：
   rounded-[12px] + bg-background + shadow-minimal，聚焦时切 shadow-middle。
   刻意不画 1px 边框 —— craft 的边界由阴影第一层的 ring 承担（设计系统 §5），
   叠边框会出现双线。宽度收到 56rem，与消息栏同宽（此前是 58rem，两栏不对齐）。 */
/* 命令面板的定位上下文，同时接管原来由 .composer-shell 承担的宽度收敛。 */
.composer-stack {
  position: relative;
  width: min(100%, 56rem);
  margin: 0 auto;
}

.composer-shell {
  width: 100%;
  padding: 0;
  overflow: hidden;
  border: 0;
  border-radius: 0.8rem;
  background: var(--background);
  box-shadow: var(--shadow-minimal);
  transition: box-shadow var(--duration-fast) var(--ease-standard);
}

.composer-shell:focus-within {
  box-shadow: var(--shadow-middle);
}

@media (prefers-reduced-motion: reduce) {
  .composer-shell {
    transition: none;
  }
}

/* 被 @ 引用的笔记。放在文本域上方而不是塞进工具条：
   它属于「这条消息的一部分」，不是一个持久设置。 */
.mention-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  padding: 0.5rem 0.75rem 0;
}

.mention-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.25rem;
  padding: 0.15rem 0.3rem 0.15rem 0.4rem;
  border-radius: var(--radius-component);
  background: var(--foreground-5);
  color: var(--foreground);
  font-size: var(--app-text-2xs);
  font-weight: 600;
}

.mention-chip__remove {
  display: inline-flex;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--foreground-muted);
  cursor: pointer;
}

.mention-chip__remove:hover {
  color: var(--foreground);
}

.model-select {
  width: 9.5rem;
}

.model-select :deep(.el-select__wrapper) {
  border: 0;
  background: transparent;
  box-shadow: none;
}

.model-select :deep(.el-select__selected-item) {
  color: var(--foreground-muted);
  font-size: var(--app-text-2xs);
}

/* 命令面板绝对定位在文本域上方，这里给它一个定位上下文。 */
.input-wrapper {
  position: relative;
  min-width: 0;
  padding: 0;
  gap: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
}

.input-wrapper :deep(.el-textarea__inner) {
  min-height: 3rem !important;
  padding: 0.75rem 0.75rem 0.5rem;
  color: var(--foreground);
  font-size: var(--app-text-sm);
  line-height: 1.55;
}

.input-wrapper :deep(.el-textarea__inner::placeholder) {
  color: var(--foreground-subtle);
}

/* craft 的工具条：flex items-center gap-1 px-2 py-2，并用一条 border-t
   把它与文本域分开，而不是靠留白。 */
.composer-actions {
  display: flex;
  min-height: var(--component-height-sm);
  align-items: center;
  justify-content: space-between;
  padding: 0.5rem;
  border-top: 1px solid var(--border);
  gap: 0.75rem;
}

.composer-tools,
.input-actions {
  display: flex;
  align-items: center;
  gap: 0.25rem;
}

.composer-hint {
  margin-right: 0.35rem;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
}

/* craft 的工具条按钮是 h-7 rounded-[6px] 的方角键，只有发送键是圆的 ——
   这个形状差异本身就是「这颗是主操作」的信号。 */
.action-button {
  width: 1.75rem;
  height: 1.75rem;
  margin: 0;
  padding: 0;
  border-color: transparent;
  border-radius: var(--radius-component);
  background: transparent;
  color: var(--foreground-muted);
}

.action-button:hover {
  border-color: transparent;
  background: var(--foreground-5);
  color: var(--foreground);
}

.send-button {
  width: 1.75rem;
  height: 1.75rem;
  margin: 0;
  padding: 0;
  border-color: var(--foreground);
  border-radius: 999rem;
  background: var(--foreground);
  color: var(--background);
}

.send-button:hover,
.send-button:focus-visible {
  border-color: var(--foreground-90);
  background: var(--foreground-90);
  color: var(--background);
}

.send-button.is-disabled,
.send-button:disabled {
  border-color: transparent;
  background: var(--foreground-10);
  color: var(--foreground-subtle);
}

.follow-up-questions {
  width: min(100%, 56rem);
  flex-shrink: 0;
  margin: 0 auto;
}

.questions-container {
  padding: 0.5rem 1rem 0;
}

.evidence-section {
  display: flex;
  margin-top: 1rem;
  flex-direction: column;
  gap: 0.65rem;
}

.evidence-section .citation-warning {
  padding: 0.55rem 0.7rem;
  border: 1px solid var(--danger-text);
  border-radius: var(--radius-component);
  background: color-mix(in oklab, var(--danger-text) 6%, var(--background));
  color: var(--danger-text);
  font-size: var(--app-text-xs);
}

.answer-evidence {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.answer-evidence-list {
  display: flex;
  flex-direction: column;
  gap: 0.4rem;
}

.answer-evidence-card {
  display: flex;
  align-items: stretch;
  border: 1px solid var(--foreground-10);
  border-radius: var(--radius-component);
  background: var(--foreground-2);
  transition:
    background-color var(--duration-fast) var(--ease-standard),
    border-color var(--duration-fast) var(--ease-standard);
}

.answer-evidence-card:hover {
  border-color: color-mix(in oklab, var(--accent) 35%, var(--foreground-10));
  background: color-mix(in oklab, var(--accent) 4%, var(--background));
}

.evidence-card-main {
  display: flex;
  min-width: 0;
  flex: 1;
  align-items: flex-start;
  gap: 0.65rem;
  padding: 0.7rem 0.75rem;
  border: 0;
  background: transparent;
  color: var(--foreground);
  cursor: pointer;
  font: inherit;
  text-align: left;
}

.evidence-citation-id {
  flex: 0 0 auto;
  color: var(--accent);
  font-size: var(--app-text-xs);
  font-weight: 700;
}

.evidence-card-copy {
  display: flex;
  min-width: 0;
  flex: 1;
  flex-direction: column;
  gap: 0.25rem;
}

.evidence-source-line {
  display: flex;
  min-width: 0;
  align-items: baseline;
  gap: 0.45rem;
  font-size: var(--app-text-xs);
}

.evidence-source-line strong {
  overflow: hidden;
  flex: 0 1 auto;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.evidence-source-line > span {
  overflow: hidden;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
  text-overflow: ellipsis;
  white-space: nowrap;
}

.evidence-preview {
  display: -webkit-box;
  overflow: hidden;
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
  line-height: 1.5;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}

.evidence-open-note {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  align-self: center;
  gap: 0.2rem;
  margin-right: 0.65rem;
  padding: 0.3rem 0.4rem;
  border: 0;
  border-radius: var(--radius-component-sm);
  background: transparent;
  color: var(--foreground-subtle);
  cursor: pointer;
  font: inherit;
  font-size: var(--app-text-2xs);
}

.evidence-open-note:hover,
.evidence-open-note:focus-visible {
  background: var(--foreground-5);
  color: var(--accent);
  outline: none;
}

.evidence-not-used {
  padding: 0.65rem 0.75rem;
  border: 1px dashed var(--foreground-10);
  border-radius: var(--radius-component);
  color: var(--foreground-muted);
  font-size: var(--app-text-xs);
}

.evidence-detail {
  display: flex;
  flex-direction: column;
  gap: 1rem;
}

.evidence-detail-source {
  display: flex;
  align-items: flex-start;
  gap: 0.65rem;
}

.evidence-detail-source > div {
  min-width: 0;
}

.evidence-detail-source strong {
  color: var(--foreground);
}

.evidence-detail-source p {
  margin: 0.15rem 0 0;
  color: var(--foreground-subtle);
  font-size: var(--app-text-xs);
}

.evidence-detail-content {
  max-height: min(46vh, 26rem);
  overflow: auto;
  padding: 0.85rem;
  border: 1px solid var(--foreground-10);
  border-radius: var(--radius-component);
  background: var(--foreground-2);
  color: var(--foreground);
  font-size: var(--app-text-sm);
  line-height: 1.65;
  overflow-wrap: anywhere;
  white-space: pre-wrap;
}

.evidence-detail-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4rem 1rem;
  color: var(--foreground-subtle);
  font-size: var(--app-text-2xs);
}

.evidence-detail-actions {
  display: flex;
  justify-content: flex-end;
}

@keyframes agent-pulse {
  0%,
  100% {
    box-shadow:
      0 0 0 0.2rem var(--background),
      0 0 0 0 oklch(from var(--accent) l c h / 0.22);
  }
  50% {
    box-shadow:
      0 0 0 0.2rem var(--background),
      0 0 0 0.35rem transparent;
  }
}

@media (max-width: 900px) {
  .starter-grid {
    grid-template-columns: 1fr;
  }

  .composer-hint {
    display: none;
  }

  .message.user {
    width: min(90%, 48rem);
  }

  .evidence-open-note {
    font-size: 0;
  }
}

@media (prefers-reduced-motion: reduce) {
  .tool-call-icon:not(.is-done),
  .rotating-icon,
  .streaming::after {
    animation: none;
  }

  .message,
  .message.assistant,
  .starter-card {
    animation: none;
    transition: none;
  }
}
</style>
