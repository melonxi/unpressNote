<template>
  <node-view-wrapper class="ai-writer-wrapper">
    <div class="ai-writer-container">
      <!-- 输入区域改为提示词容器 -->
      <div class="prompt-container">
        <el-select
          v-model="selectedPromptType"
          placeholder="选择提示类型"
          class="prompt-selector"
        > 
          <el-option
            v-for="item in promptTypes"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
        
        <div class="input-group">
          <!-- 将引用选项移到左侧并垂直排列 -->
          <div class="reference-options">
            <el-checkbox v-model="includeTitle" class="compact-checkbox">引用标题</el-checkbox>
            <el-checkbox v-model="includeContent" class="compact-checkbox">引用内容</el-checkbox>
          </div>
          
          <el-input
            v-model="prompt"
            type="textarea"
            :rows="2"
            :placeholder="getInputPlaceholder"
            :disabled="isGenerating"
            @keydown.enter.exact.prevent="handleEnter"
            @keydown.enter.shift.exact="handleShiftEnter"
            ref="promptInput"
            class="prompt-input"
          />
        </div>
      </div>

      <!-- 修改按钮组，添加关闭按钮 -->
      <div class="button-group">
        <el-tooltip
          :content="prompt.trim() ? '' : '输入框是空的哦，写点想法，让AI帮你生成'"
          placement="top"
          :disabled="!!prompt.trim()"
        >
          <el-button 
            type="primary" 
            @click="generateText(true)"
            :loading="false"
            :disabled="isGenerating"
          >
            <send v-if="!isGenerating && !isInterrupted" theme="outline" />
            <loading
              v-else-if="isGenerating"
              theme="outline"
              :class="{ 'icon-spin': true }"
            />
            <loading
              v-else-if="isInterrupted"
              theme="outline"
              :class="{ 'icon-spin': false }"
            />
          </el-button>
        </el-tooltip>
        <el-button 
          v-if="isGenerating || isInterrupted"
          type="warning" 
          @click="handleStopGeneration"
          :disabled="false"
        >
          <pause-one v-if="isGenerating" theme="outline" />
          <play v-else theme="outline" />
        </el-button>
        <el-tooltip content="插入到原文" placement="top">
          <el-button 
            type="success" 
            @click="insertText" 
            :disabled="isGenerating || !generatedText"
          >
            <edit-one theme="outline"/>
          </el-button>
        </el-tooltip>
        <el-tooltip content="创建为生成内容子文档,并引用" placement="top">
          <el-button 
            type="primary"
            @click="createSubdocumentAndInsert"
            :disabled="isGenerating || !generatedText"
          >
            <file-addition-one theme="outline"/>
          </el-button>
        </el-tooltip>
        <el-tooltip content="关闭" placement="top">
          <el-button 
            type="danger"
            circle 
            @click="remove" 
            :disabled="isGenerating"
          >
            <delete-three theme="outline" />
          </el-button>
        </el-tooltip>
      </div>

      <!-- 生成的文本显示区域 -->
      <div v-if="generatedText" class="generated-text" ref="textContainer">
        <Text :text="generatedText" />
      </div>
    </div>
  </node-view-wrapper>
</template>

<script setup lang="ts">
import { ref, computed, onMounted, nextTick, watch } from 'vue'
import { NodeViewWrapper } from '@tiptap/vue-3'
import type { NodeViewProps } from '@tiptap/core'
import { ElButton, ElInput, ElDropdown, ElDropdownMenu, ElDropdownItem, ElTooltip, ElSelect, ElOption, type InputInstance } from 'element-plus'
import { DeleteThree, EditOne, FileAdditionOne, Send, Loading, PauseOne, Play } from '@icon-park/vue-next'
import Text from '@/components/Text.vue'
import { ElMessage } from 'element-plus'
import TurndownService from 'turndown'

import { useAIStore } from '@/store/aiChatStore'
import { useNoteStore } from '@/store/noteStore'

import { htmlToJson, markdownToHtml } from '@/utils/editor'

// 定义组件的props
const props = defineProps<NodeViewProps>()

type PromptType = 'custom' | 'continue' | 'outline' | 'todo' | 'summarize' | 'optimize' | 'format' | 'table'

function getNodeAttribute(name: string): string {
  const value = props.node.attrs[name]
  return typeof value === 'string' ? value : ''
}

// 使用AI store 和 note store
const aiStore = useAIStore()
const noteStore = useNoteStore()

const currentNoteId = computed(() => noteStore.currentNoteId)
const currentNote = computed(() => {
  if (!currentNoteId.value) return null
  return noteStore.noteTreeMap[currentNoteId.value] || null
})

const currentNoteTitle = computed(() => currentNote.value?.title || '')

// 确保这些是 ref 对象
const isGenerating = ref(false)
const isInterrupted = ref(false)
const isGenerationComplete = ref(false)

// 其他 ref 对象
const prompt = ref(getNodeAttribute('prompt')) // 用户输入的提示
const generatedText = ref(getNodeAttribute('generatedText')) // 生成的文本
const textContainer = ref<HTMLElement | null>(null) // 生成文本的容器引用
const promptInput = ref<InputInstance | null>(null)

// Add new refs and data
const selectedPromptType = ref<PromptType>('custom')
const promptTypes: Array<{ label: string; value: PromptType }> = [
  { label: '自定义提示', value: 'custom' },
  { label: '续写当前文档', value: 'continue' },
  { label: '生成文档大纲', value: 'outline' },
  { label: '生成待办清单', value: 'todo' },
  { label: '总结当前内容', value: 'summarize' },
  { label: '优化当前表达', value: 'optimize' },
  { label: '优化排版格式', value: 'format' },
  { label: '生成表格', value: 'table' },
]

const includeTitle = ref(true)
const includeContent = ref(true)

// Add new computed property for dynamic placeholder
const getInputPlaceholder = computed(() => {
  if (selectedPromptType.value === 'custom') {
    const referenceText = includeTitle.value && includeContent.value
      ? '（将引用标题和内容）'
      : includeTitle.value
        ? '（将引用标题）'
        : includeContent.value
          ? '（将引用内容）'
          : '';
    return `输入你的写作提示...${referenceText}`;
  }

  const promptTypeMap: Record<Exclude<PromptType, 'custom'>, string> = {
    continue: '补充续写要求或风格建议...',
    outline: '补充大纲的具体要求或关注点...',
    todo: '补充待办清单的具体领域或重点...',
    summarize: '补充总结的侧重点或格式要求...',
    optimize: '补充优化的具体方向或目标读者...',
    format: '补充排版的特殊要求...',
    table: '补充表格的主题、列数或数据类型要求...'
  };

  const referenceText = includeTitle.value && includeContent.value
    ? '（基于标题和内容）'
    : includeTitle.value
      ? '（基于标题）'
      : includeContent.value
        ? '（基于内容）'
        : '（未选择引用内容）';

  const promptType = selectedPromptType.value
  const placeholder = promptTypeMap[promptType]
  return `${placeholder}${referenceText}`;
});

// 添加提示词模板函数
const getPromptTemplate = (type: PromptType, title = '', content = ''): string => {
  // Convert HTML content to Markdown if content exists
  console.log("获取的tiptap的Html内容", content)
  const markdownContent = content ? htmlToMarkdown(content) : ''
  
  const referenceText = title && markdownContent 
    ? `基于标题"${title}"和以下内容：\n${markdownContent}\n`
    : title 
      ? `基于标题"${title}"\n`
      : markdownContent 
        ? `基于以下内容：\n${markdownContent}\n`
        : ''
  console.log("referenceText", referenceText)
  const templates: Record<PromptType, string> = {
    continue: `${referenceText}请继续写下去，保持风格一致。要求：
1. 直接输出markdown格式的内容
2. 不要包含任何形式的代码块标记（如 \`\`\`markdown 或 \`\`\`）
3. 内容要连贯流畅`,
    
    outline: `${referenceText}请生成一个详细的文档大纲。要求：
1. 使用markdown格式的多级列表
2. 不要包含任何形式的代码块标记（如 \`\`\`markdown 或 \`\`\`）
3. 结构要清晰完整`,
    
    todo: `${referenceText}请生成一个待办事项清单。要求：
1. 使用markdown格式的TaskList
2. 不要包含任何形式的代码块标记（如 \`\`\`markdown 或 \`\`\`）
3. 条目要具体可执行，不要多于10条`,
    
    summarize: `${referenceText}请总结核心要点。要求：
1. 使用markdown格式
2. 不要包含任何形式的代码块标记（如 \`\`\`markdown 或 \`\`\`）
3. 突出重点，简明扼要`,
    
    optimize: `${referenceText}请优化当前的表达要求：
1. 保持原意基础上使表达更专业
2. 不要包含任何形式的代码块标记（如 \`\`\`markdown 或 \`\`\`）
3. 输出优化后的完整内容`,
    
    format: `${referenceText}请优化当前内容的排版格式。要求：
1. 使用markdown格式规范化排版
2. 不要包含任何形式的代码块标记（如 \`\`\`markdown 或 \`\`\`）
3. 保持原有内容，优化以下方面：
   - 标题层级使用合理
   - 段落间距统一
   - 列表格式规范
   - 引用格式规范
   - 强调标记合理使用`,
    
    table: `${referenceText}请生成一个markdown格式的表格。要求：
1. 使用标准的markdown表格语法
2. 不要包含任何形式的代码块标记（如 \`\`\`markdown 或 \`\`\`）
3. 表格要求：
   - 表头要清晰
   - 对齐方式合理
   - 内容简明扼要
   - 如果是数据，尽量保持格式统一`,
    
    custom: referenceText
  }

  return templates[type]
}

// 计算属性：根据当前状态决定按钮文本
const buttonText = computed(() => {
  if (isGenerating.value) {
    return '生成中...'
  } else if (isInterrupted.value && generatedText.value) {
    return '重新生成'
  } else {
    return '根据提示生成文本'
  }
})

// 处理回车键按下事件
const handleEnter = (event: Event | KeyboardEvent) => {
  event.preventDefault();
  generateText();
}

// 处理Shift+Enter键按下事件
const handleShiftEnter = (event: Event | KeyboardEvent) => {
  event.preventDefault();
  const target = event.target
  if (!(target instanceof HTMLTextAreaElement)) return
  // 在光标位置插入一个换行符
  const cursorPosition = target.selectionStart;
  prompt.value = prompt.value.slice(0, cursorPosition) + '\n' + prompt.value.slice(cursorPosition);
  // 将光标移动到新行
  nextTick(() => {
    target.selectionStart = target.selectionEnd = cursorPosition + 1;
  });
}

// 添加一个用于记录状态的函数
const logState = (action: string) => {
  console.log(`[${action}] isGenerating: ${isGenerating.value}, isInterrupted: ${isInterrupted.value}, isGenerationComplete: ${isGenerationComplete.value}`);
}

// 修改 stopGeneration 函数
const handleStopGeneration = () => {
  logState('Before stopping');
  if (isGenerating.value) {
    // 如果正在生成，则停止生成
    aiStore.stopGeneration();
    isGenerating.value = false;
    isInterrupted.value = true;
    isGenerationComplete.value = false;
    ElMessage.info('生成已停止');
  } else if (isInterrupted.value) {
    // 如果已经中断，则调用 generateText 而不是直接调用 continueGeneration
    generateText();
  }
  logState('After stopping');
}

// 修改 generateText 函数
function scrollGeneratedText(): void {
  const container = textContainer.value
  if (container) container.scrollTop = container.scrollHeight
}

const generateText = async (forceRegenerate = false) => {
  if (!prompt.value.trim() && selectedPromptType.value === 'custom') {
    ElMessage.warning('请先输入一些想法，让AI帮你生成')
    return
  }
  
  if (isGenerating.value) return

  logState('Before generation')
  isGenerating.value = true
  isGenerationComplete.value = false
  
  // 组合最终的提示词
  const title = includeTitle.value ? currentNoteTitle.value : ''
  const content = includeContent.value ? props.editor.getHTML() : ''
  const templatePrompt = getPromptTemplate(selectedPromptType.value, title, content)
  const finalPrompt = templatePrompt 
    ? `${templatePrompt}\n${prompt.value}` 
    : prompt.value

  // 如果是中断状态且不是强制重新生成，则继续生成
  if (isInterrupted.value && !forceRegenerate) {
    continueGeneration(finalPrompt);
    return;
  }
  
  // 清空之前生成的内容
  generatedText.value = '';
  isInterrupted.value = false;
  
  logState('Generation started');
  
  try {
    const result = await aiStore.singleTurnConversation(
      finalPrompt,
      async (chunk) => {
        generatedText.value += chunk
        props.updateAttributes({ 
          prompt: prompt.value,
          generatedText: generatedText.value
        })
        await nextTick()
        scrollGeneratedText()
      }
    )
    
    isGenerationComplete.value = result.isComplete
    logState('Generation completed');
    if (result.error) {
      console.error('生成文本时发生错误:', result.error)
      ElMessage.error(`生成文本失败: ${result.error}`)
    }
  } catch (error) {
    console.error('生成文本失败:', error)
    ElMessage.error('生成文本失败')
    logState('Generation failed');
  } finally {
    isGenerating.value = false
    logState('Generation process ended');
  }
}

// 修改 continueGeneration 函数，添加 finalPrompt 参数
const continueGeneration = async (finalPrompt: string) => {
  isInterrupted.value = false;
  isGenerating.value = true;
  
  try {
    const result = await aiStore.singleTurnConversation(
      finalPrompt, // 使用传入的完整提示词
      async (chunk) => {
        generatedText.value += chunk;
        props.updateAttributes({ 
          prompt: prompt.value,
          generatedText: generatedText.value 
        });
        await nextTick();
        scrollGeneratedText()
      },
      generatedText.value // 传入已生成的文本作为上下文
    );
    
    isGenerationComplete.value = result.isComplete;
    if (result.error) {
      console.error('继续生成文本时发生错误:', result.error);
      ElMessage.error(`继续生成文本失败: ${result.error}`);
    }
  } catch (error) {
    console.error('继续生成文本失败:', error);
    ElMessage.error('继续生成文本失败');
  } finally {
    isGenerating.value = false;
  }
}

//使用turndown库将html转换为markdown
const htmlToMarkdown = (html: string): string => {
  const turndownService = new TurndownService();
  return turndownService.turndown(html);
}

// Add this helper function to detect if text is markdown
const isMarkdown = (text: string): boolean => {
  // Basic markdown indicators
  const markdownPatterns = [
    /^#\s/m,           // Headers
    /\*\*(.*?)\*\*/,   // Bold
    /\*(.*?)\*/,       // Italic
    /\[(.*?)\]\((.*?)\)/, // Links
    /^\s*[-*+]\s/m,    // Lists
    /^\s*\d+\.\s/m,    // Numbered lists
    /^>\s/m,           // Blockquotes
    /`(.*?)`/,         // Inline code
  ];

  return markdownPatterns.some(pattern => pattern.test(text));
}

// Modify insertText function
const insertText = () => {
  if (!props.editor || !generatedText.value) {
    console.warn('编辑器实例不可用或没有生成的文本')
    ElMessage.warning('没有可插入的文本')
    return
  }

  let contentToInsert = generatedText.value
  
  // Convert to HTML if content appears to be markdown
  if (isMarkdown(contentToInsert)) {
    console.info('检测到Markdown格式，转换为HTML')
    //contentToInsert = markdownToHtml(contentToInsert)
  }

  const { from, to } = props.editor.state.selection
  console.log("from", from, "to", to)
  
  props.editor
    .chain()
    .focus()
    .insertContent(contentToInsert)
    .run()
  
  console.info('AI 写作助手内容已插入')
  ElMessage.success('文本已插入')
}

// 移除AI写作助手节点
const remove = () => {
  if (isGenerating.value) return

  console.info('开始删除 AI 写作助手节点')
  console.debug('当前编辑器状态:', props.editor.getJSON())
  
  try {
    const result = props.editor
      .chain()
      .focus()
      .deleteAiWriter()
      .run()
    
    console.info('deleteAiWriter 命令执行结果:', result)
    
    if (result) {
      console.info('AI 写作助手节点删除成功')
    } else {
      console.warn('AI 写作助手节删除失败')
    }
    
    console.debug('删除后的编辑器状态:', props.editor.getJSON())
  } catch (error) {
    console.error('删除 AI 写作助手节点时发生错误:', error)
  }
}

const createSubdocumentAndInsert = async () => {
  try {
    if (!generatedText.value) {
      ElMessage.warning('没有生成内容可插入')
      return
    }
    // 1. 根据生成内容生成标题
    const titlePrompt = `请为以下内容生成一个简短的标题：
                        - 不超过10个字符
                        - 突出核心主题
                        - 避免特殊字符
                        内容：${generatedText.value}`
    
    const { response: generatedTitle } = await aiStore.singleTurnConversation(titlePrompt, () => {})
    const title = generatedTitle?.slice(0, 10) || '新子文档'
    let htmlContent = generatedText.value
  
    // 2.子文档从markdown转换为html
    console.log("markdown格式的插入文本", htmlContent)
    if (isMarkdown(htmlContent)) {
      console.info('检测到Markdown格式，转换为HTML')
      htmlContent = markdownToHtml(htmlContent)
    }
    console.log("html格式的插入文本", htmlContent)
    // 3.子文档从html转换为tiptap的JSON格式
    const contentToInsert = htmlToJson(htmlContent)
    console.log("tiptap的JSON格式的插入文本", contentToInsert)
    // 4. 创建和插入文档
    const parentNoteId = noteStore.currentNoteId
    const newNoteId = await noteStore.createNote(parentNoteId, title)
    await noteStore.updateNoteInEditor(newNoteId, 'content', contentToInsert)

    // 5. 插入链接
    const start = props.editor.state.selection.from
    props.editor
      .chain()
      .focus()
      .insertContent(generatedTitle)
      .setTextSelection({ from: start-1, to: start + generatedTitle.length+1 })
      .setNoteLink({ noteId: newNoteId, title: generatedTitle })
      .setTextSelection(start + generatedTitle.length)
      .unsetAllMarks()
      .run()

    ElMessage.success('子文档已创建并插入链接')
  } catch (error) {
    console.error('创建子文档失败:', error)
    ElMessage.error('创建子文档失败，请重试')
  }
}

// 组件挂载时的操作
onMounted(() => {
  const nodePrompt = getNodeAttribute('prompt')
  if (nodePrompt) {
    prompt.value = nodePrompt
    if (!getNodeAttribute('generatedText')) {
      generateText()
    }
  }
  
  // Focus on the input field after component is mounted
  nextTick(() => {
    promptInput.value?.focus()
  });
})

// 添加监听器来跟踪状态变化
watch([isGenerating, isInterrupted, isGenerationComplete], 
  ([newGenerating, newInterrupted, newComplete], 
   [oldGenerating, oldInterrupted, oldComplete]) => {
  console.log('State changed:',
    `isGenerating: ${oldGenerating} -> ${newGenerating},`,
    `isInterrupted: ${oldInterrupted} -> ${newInterrupted},`,
    `isGenerationComplete: ${oldComplete} -> ${newComplete}`
  );
});

// 监听prompt的变化
watch(prompt, (newPrompt) => {
  props.updateAttributes({ prompt: newPrompt })
})

</script>

<style scoped>
.ai-writer-wrapper {
  margin: 0.5em auto;
  width: 60%;
}

.ai-writer-container {
  background-color: var(--foreground-3);
  border-radius: 8px;
  box-shadow: 1px 1px 2px color-mix(in oklch, var(--foreground) 30%, transparent);
  padding: 12px;
}

.el-input {
  margin-bottom: 12px;
}

.button-group {
  display: flex;
  gap: 8px;
  margin-top: 8px;
  margin-bottom: 8px;
}

.button-group .el-button {
  flex: 1;
}

.button-group .el-button.el-button--circle {
  flex: 0 0 auto;
}

.generated-text {
  max-height: calc(100vh - 440px); /* 调整这个值以适应您的布局 */
  overflow-y: auto;
  border: 1px solid var(--foreground-10);
  border-radius: 4px;
  padding: 12px;
  background-color: var(--background);
  font-size: 14px;
}

/* 响应式设计 */
@media (max-width: 768px) {
  .ai-writer-container {
    padding: 8px;
  }

  .button-group {
    flex-wrap: wrap;
  }

  .button-group .el-button {
    flex-basis: calc(50% - 4px);
  }
}

.robot-icon.bounce {
  animation: bounce 0.5s infinite alternate;
}

@keyframes bounce {
  from {
    transform: translateY(0);
  }
  to {
    transform: translateY(-5px);
  }
}

.el-dropdown {
  display: inline-block;
}

.prompt-container {
  display: flex;
  flex-direction: column;
  gap: 12px;
  margin-bottom: 12px;
}

.input-group {
  display: flex;
  gap: 8px;
  align-items: stretch;
  min-height: 60px;
}

.reference-options {
  width: 120px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding-top: 0;
  padding-bottom: 0;
  padding-left: 6px;
  padding-right: 6px;
  background-color: var(--background);
  border-radius: 4px;
  border: 1px solid var(--foreground-10);
}

.compact-checkbox {
  :deep(.el-checkbox__label) {
    font-size: 13px;
    line-height: 1;
  }
  margin-bottom: 0;
  padding: 2px 0;
}

.prompt-selector {
  width: 120px;
}

.prompt-input {
  flex-grow: 1;
  display: flex;
  
  :deep(.el-textarea) {
    flex-grow: 1;
    display: flex;
  }
  
  :deep(.el-textarea__inner) {
    height: 100% !important;
    min-height: 100% !important;
    flex-grow: 1;
    resize: none;
  }
}

/* 添加旋转动画样式 */
.icon-spin {
  animation: spin 1s linear infinite;
}

@keyframes spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
}
</style>

