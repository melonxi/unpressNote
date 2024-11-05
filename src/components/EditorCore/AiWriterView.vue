<template>
  <node-view-wrapper class="ai-writer-wrapper">
    <div class="ai-writer-container">
      <!-- 图标和关闭按钮 -->
      <div class="ai-writer-header">
        <robot theme="outline" class="robot-icon" :class="{ 'bounce': isGenerating }" />
        <el-button class="close-button" circle @click="remove" :disabled="isGenerating">
          <close theme="outline" />
        </el-button>
      </div>

      <!-- 输入区域改为提示词容器 -->
      <div class="prompt-container">
        <el-select
          v-model="selectedReference"
          placeholder="引用内容"
          class="reference-selector"
        >
          <el-option
            v-for="item in referenceTypes"
            :key="item.value"
            :label="item.label"
            :value="item.value"
          />
        </el-select>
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
        <el-input
          v-model="prompt"
          type="textarea"
          :rows="2"
          placeholder="输入你的写作提示..."
          :disabled="isGenerating"
          @keydown.enter.exact.prevent="handleEnter"
          @keydown.enter.shift.exact="handleShiftEnter"
          ref="promptInput"
          class="prompt-input"
        />
      </div>

      <!-- 修改按钮组 -->
      <div class="button-group">
        <el-tooltip
          :content="prompt.trim() ? '' : '输入框是空的哦，写点想法，让AI帮你生成'"
          placement="top"
          :disabled="!!prompt.trim()"
        >
          <el-button 
            type="primary" 
            @click="generateText"
            :loading="isGenerating"
            :disabled="isGenerating"
          >
            {{ buttonText }}
          </el-button>
        </el-tooltip>
        <el-dropdown @command="handleCommand" trigger="hover">
          <el-button type="info">
            更多点子 <el-icon class="el-icon--right"><arrow-down /></el-icon>
          </el-button>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item command="title">根据标思考</el-dropdown-item>
              <el-dropdown-item command="content">根据内容续写</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
        <el-button 
          v-if="isGenerating || isInterrupted"
          type="warning" 
          @click="handleStopGeneration"
          :disabled="!isGenerating"
        >
          {{ isGenerating ? '停止' : '已停止' }}
        </el-button>
        <el-button 
          type="success" 
          @click="insertText" 
          :disabled="isGenerating || !generatedText"
        >
          插入到原文
        </el-button>
        <el-button 
          type="primary"
          @click="createSubdocumentAndInsert"
          :disabled="isGenerating || !generatedText"
        >
          创建子文档
        </el-button>
      </div>

      <!-- 生成的文本显示区域 -->
      <div v-if="generatedText" class="generated-text" ref="textContainer">
        <Text :text="generatedText" />
      </div>
    </div>
  </node-view-wrapper>
</template>

<script setup>
import { ref, computed, onMounted, nextTick, watch } from 'vue'
import { NodeViewWrapper } from '@tiptap/vue-3'
import { ElButton, ElInput, ElDropdown, ElDropdownMenu, ElDropdownItem, ElTooltip, ElSelect, ElOption } from 'element-plus'
import { Robot, Close, ArrowDown } from '@icon-park/vue-next'
import Text from '@/components/Text.vue'
import { ElMessage } from 'element-plus'
import Paragraph from '@tiptap/extension-paragraph'
import { generateJSON } from '@tiptap/html'
import MarkdownIt from 'markdown-it'
import TurndownService from 'turndown'

import { useAIStore } from '@/store/aiChatStore'
import { useNoteStore } from '@/store/noteStore'


// 定义组件的props
const props = defineProps({
  editor: Object,
  node: Object,
  updateAttributes: Function,
  getPos: Function,
})

// 使用AI store 和 note store
const aiStore = useAIStore()
const noteStore = useNoteStore()

const currentNoteId = computed(() => noteStore.currentNoteId)
const currentNote = computed(() => noteStore.noteTreeMap[currentNoteId.value])

const currentNoteTitle = computed(() => currentNote.value.title)

// 确保这些是 ref 对象
const isGenerating = ref(false)
const isInterrupted = ref(false)
const isGenerationComplete = ref(false)

// 其他 ref 对象
const prompt = ref(props.node.attrs.prompt || '') // 用户输入的提示
const generatedText = ref(props.node.attrs.generatedText || '') // 生成的文本
const textContainer = ref(null) // 生成文本的容器引用
const promptInput = ref(null);

// 计算属性：根据当前状态决定按钮文本
const buttonText = computed(() => {
  if (isGenerating.value) {
    return '生成中...'
  } else if (isInterrupted.value && generatedText.value) {
    return '继续生成'
  } else {
    return '根据提示生成文本'
  }
})

// 组件挂载时的操作
onMounted(() => {
  if (props.node.attrs.prompt) {
    prompt.value = props.node.attrs.prompt
    if (!props.node.attrs.generatedText) {
      generateText()
    }
  }
  
  // Focus on the input field after component is mounted
  nextTick(() => {
    promptInput.value.focus();
  });
})

// 处理回车键按下事件
const handleEnter = (event) => {
  event.preventDefault();
  generateText();
}

// 处理Shift+Enter键按下事件
const handleShiftEnter = (event) => {
  event.preventDefault();
  // 在光标位置插入一个换行符
  const cursorPosition = event.target.selectionStart;
  prompt.value = prompt.value.slice(0, cursorPosition) + '\n' + prompt.value.slice(cursorPosition);
  // 将光标移动到新行
  nextTick(() => {
    event.target.selectionStart = event.target.selectionEnd = cursorPosition + 1;
  });
}

// 添加一个用于记录状态的函数
const logState = (action) => {
  console.log(`[${action}] isGenerating: ${isGenerating.value}, isInterrupted: ${isInterrupted.value}, isGenerationComplete: ${isGenerationComplete.value}`);
}

// 修改 stopGeneration 函数
const handleStopGeneration = () => {
  logState('Before stopping');
  aiStore.stopGeneration()
  isGenerating.value = false
  isInterrupted.value = true
  isGenerationComplete.value = false
  ElMessage.info('生成已停止')
  logState('After stopping');
}

// 修改 generateText 函数
const generateText = async () => {
  if (!prompt.value.trim()) {
    ElMessage.warning('请先输入一些想法，让AI帮你生成')
    return
  }
  
  if (isGenerating.value) return

  logState('Before generation');
  isGenerating.value = true
  isGenerationComplete.value = false
  
  // Only clear the text if not in interrupted state
  if (!isInterrupted.value) {
    generatedText.value = ''
  } else {
    // Reset interrupted state if continuing generation
    isInterrupted.value = false
  }
  
  logState('Generation started');
  
  try {
    const result = await aiStore.singleTurnConversation(
      prompt.value,
      async (chunk) => {
        generatedText.value += chunk
        // Update the node attributes
        props.updateAttributes({ 
          prompt: prompt.value,
          generatedText: generatedText.value 
        })
        await nextTick()
        if (textContainer.value) {
          textContainer.value.scrollTop = textContainer.value.scrollHeight
        }
      },
      isInterrupted.value ? generatedText.value : ''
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

// 处下拉菜单的选择
const handleCommand = (command) => {
  switch (command) {
    case 'title':
      generateFromTitle();
      break;
    case 'content':
      generateFromContent();
      break;
  }
}

// 根据标题生成内容
const generateFromTitle = async () => {
  try {
    const title = currentNoteTitle.value;
    const titlePrompt = `你是一个精通写作的专家。请根据标题"${title}"，为我生成一篇合适的文档。

要求：
1. 直接输出markdown格式的内容
2. 不要包含任何形式的代码块标记（如 \`\`\`markdown 或 \`\`\`）`;

    prompt.value = titlePrompt;
    await generateText();
  } catch (error) {
    console.error('根据标题生成内容失败:', error);
    ElMessage.error('根据标题生成内容失败');
  }
}

// 根据内容续写
const generateFromContent = async () => {
  try {
    const title = currentNoteTitle.value;
    const content = props.editor.getHTML();
    console.log("content", content)
    const prefix = htmlToMarkdown(content);
    console.log("prefix", prefix)
    const contentPrompt = `你是一个精通写作的专家。请基于当前文档的标题和已有的内容进行续写：

文档标题：${title}
文档内容：${prefix}

要求：
1. 直接输出markdown格式的内容
2. 不要包含任何形式的代码块标记（如 \`\`\`markdown 或 \`\`\`）`;

    prompt.value = contentPrompt;
    await generateText();
  } catch (error) {
    console.error('根据内容续写失败:', error);
    ElMessage.error('根据内容续写失败');
  }
}

//使用markdown-it库将markdown转换为html
const markdownToHtml = (markdown) => {
  const md = new MarkdownIt();
  return md.render(markdown);
}

//使用turndown库将html转换为markdown
const htmlToMarkdown = (html) => {
  const turndownService = new TurndownService();
  return turndownService.turndown(html);
}

// Add this helper function to detect if text is markdown
const isMarkdown = (text) => {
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
    contentToInsert = markdownToHtml(contentToInsert)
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
      console.warn('AI 写作助手节点删除失败')
    }
    
    console.debug('删除后的编辑器状态:', props.editor.getJSON())
  } catch (error) {
    console.error('删除 AI 写作助手节点时发生错误:', error)
  }
}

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

// Add a watch for prompt changes
watch(prompt, (newPrompt) => {
  props.updateAttributes({ prompt: newPrompt })
})

const createSubdocumentAndInsert = async () => {
  try {
    // 1. 生成文档内容
    const contentPrompt = `你是tiptap编辑器的AI助手，请根据以下提示生成内容：${prompt.value}
要求：
1. 生成符合tiptap格式的JSON字符串
2. 必须包含type: 'doc'和至少一个paragraph节点
3. 内容要简明扼要，重点突出
4. 不要包含任何的code代码块标志

格式示例：
{
  "type": "doc",
  "content": [
    {
      "type": "paragraph",
      "content": [{ "type": "text", "text": "内容" }]
    }
  ]
}`

    prompt.value = contentPrompt;
    await generateText();

    if (!generatedText.value) {
      ElMessage.warning('没有生成的内容可插入')
      return
    }

    // 2. 验证生成的JSON格式
    let parsedContent;
    console.log("generatedText.value", generatedText.value)
    try {
      // 处理可能包含的代码块标记
      let contentToProcess = generatedText.value;
      if (contentToProcess.startsWith('```json')) {
        contentToProcess = contentToProcess
          .replace(/^```json\n/, '')  // 移除开头的 ```json
          .replace(/\n```$/, '');     // 移除结尾的 ```
      }
      
      parsedContent = JSON.parse(contentToProcess)
      // 验证是否符合tiptap格式
      if (!parsedContent.type || parsedContent.type !== 'doc') {
        // 如果不符合格式，将内容转换为标准的tiptap格式
        parsedContent = {
          type: 'doc',
          content: [{
            type: 'paragraph',
            content: [{ 
              type: 'text', 
              text: typeof parsedContent === 'string' ? parsedContent : JSON.stringify(parsedContent) 
            }]
          }]
        }
      }
    } catch (e) {
      // 如果JSON解析失败，将原始内容作为文本插入
      console.warn('JSON parsing failed, falling back to text content:', e)
      parsedContent = {
        type: 'doc',
        content: [{
          type: 'paragraph',
          content: [{ 
            type: 'text', 
            text: contentToProcess 
          }]
        }]
      }
    }

    // 3. 生成标题
    const titlePrompt = `请为以下内容生成一个简短的标题：
- 不超过10个字符
- 突出核心主题
- 避免特殊字符
内容：${generatedText.value}`
    
    const { response: generatedTitle } = await aiStore.singleTurnConversation(titlePrompt, () => {})
    const title = generatedTitle?.slice(0, 10) || '新子文档'

    // 4. 创建和插入文档
    const parentNoteId = noteStore.currentNoteId
    const newNoteId = await noteStore.createNote(parentNoteId, title)
    await noteStore.updateNoteInEditor(newNoteId, 'content', parsedContent)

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

// Add new refs and data
const selectedPromptType = ref('custom')
const promptTypes = [
  { label: '自定义提示', value: 'custom' },
  { label: '续写内容', value: 'continue' },
  { label: '总结内容', value: 'summarize' },
  { label: '优化表达', value: 'optimize' },
]

// 添加引用选择相关的响应式变量
const selectedReference = ref('')
const referenceTypes = [
  { label: '不引用', value: '' },
  { label: '引用标题', value: 'title' },
  { label: '引用内容', value: 'content' },
  { label: '标题和内容', value: 'both' }
]

// 监听引用选择的变化
watch(selectedReference, (newValue) => {
  let referenceText = ''
  
  switch(newValue) {
    case 'title':
      referenceText = `参考标题："${currentNoteTitle.value}"\n`
      break
    case 'content':
      referenceText = `参考内容：${props.editor.getHTML()}\n`
      break
    case 'both':
      referenceText = `参考标题："${currentNoteTitle.value}"\n参考内容：${props.editor.getHTML()}\n`
      break
  }
  
  prompt.value = referenceText + (prompt.value.replace(/参考标题：.*\n|参考内容：.*\n/g, '') || '')
})

</script>

<style scoped>
.ai-writer-wrapper {
  margin: 0.5em 0;
}

.ai-writer-container {
  background-color: #f5f7fa;
  border-radius: 8px;
  box-shadow: 1px 1px 2px rgba(0, 0, 0, 0.3);
  padding: 12px;
}

.ai-writer-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.robot-icon {
  font-size: 24px;
  color: #409EFF;
  transition: transform 0.3s ease;
}

.close-button {
  padding: 6px;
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

.generated-text {
  max-height: calc(100vh - 440px); /* 调整这个值以适应您的布局 */
  overflow-y: auto;
  border: 1px solid #e0e0e0;
  border-radius: 4px;
  padding: 12px;
  background-color: #ffffff;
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
  gap: 12px;
  margin-bottom: 12px;
}

.prompt-selector {
  width: 120px;
  flex-shrink: 0;
}

.prompt-input {
  flex-grow: 1;
}

.reference-selector {
  width: 100px;
  flex-shrink: 0;
}
</style>

