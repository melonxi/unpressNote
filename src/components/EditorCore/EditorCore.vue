<template>
  <div class="editor-core" ref="editorRef">
    <editor-toolbar
      :editor="editor"
      v-if="editor"
      :is-search-active="showSearch"
      :is-outline-active="showOutline"
      @add-image="showImageInput"
      @add-image-from-file="addImageFromFile"
      @undo="undo"
      @redo="redo"
      @export="handleExport"
      @toggle-search="toggleSearch"
      @toggle-outline="toggleOutline"
    />
    <image-resizer
      v-if="editor"
      :selected-image="selectedImage"
      :editor="editor"
      @update:selected-image="selectedImage = $event"
    />
    <bubble-menu
      :editor="editor"
      v-if="editor"
      :options="bubbleMenuOptions"
      :should-show="shouldShowBubbleMenu"
    >
      <bubble-menu-content :editor="editor" ref="bubbleMenuRef" />
    </bubble-menu>
    <div class="editor-content-wrapper">
      <editor-content
        :editor="editor"
        class="editor-core-content"
        ref="editorContentRef"
      />
    </div>
    <div v-if="showImagePrompt" class="image-input-overlay">
      <div class="image-input-container">
        <input v-model="imageUrl" placeholder="输入图片URL" @keyup.enter="addImage" />
        <button @click="addImage">添加</button>
        <button @click="cancelImageInput">取消</button>
      </div>
    </div>
    <table-context-menu
      :editor="editor"
      :show="showContextMenu"
      :x="contextMenuX"
      :y="contextMenuY"
      @close="closeContextMenu"
    />
    <search-panel
      v-if="editor"
      :editor="editor"
      :is-visible="showSearch"
      @close="closeSearch"
    />
    <note-outline
      v-if="editor"
      :editor="editor"
      :is-visible="showOutline"
      @close="closeOutline"
    />
    <!-- AI 改写审阅浮层：reviewing 阶段浮出，Accept 应用 / Reject 放弃 -->
    <div
      v-if="editor && aiRewriteSession.status === 'reviewing'"
      class="ai-rewrite-review-bar"
    >
      <span class="ai-rewrite-review-hint">AI 改写预览 · 红色删除 / 绿色新增</span>
      <button class="ai-rewrite-btn ai-rewrite-btn--accept" @click="acceptAiRewrite">接受</button>
      <button class="ai-rewrite-btn ai-rewrite-btn--reject" @click="rejectAiRewrite">放弃</button>
    </div>
    <!-- streaming 阶段的轻提示 -->
    <div
      v-else-if="editor && aiRewriteSession.status === 'streaming'"
      class="ai-rewrite-review-bar"
    >
      <span class="ai-rewrite-review-hint">AI 改写生成中…</span>
      <button class="ai-rewrite-btn ai-rewrite-btn--reject" @click="rejectAiRewrite">取消</button>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useRouter } from 'vue-router';
import { ref, watch, nextTick, onMounted, onUnmounted } from 'vue';
import { useEditor, EditorContent } from '@tiptap/vue-3';
import { BubbleMenu } from '@tiptap/vue-3/menus';
import type { Editor, JSONContent } from '@tiptap/core'
import type { Node as ProseMirrorNode, Mark as ProseMirrorMark, Slice } from '@tiptap/pm/model'
import type { EditorState } from '@tiptap/pm/state'
import type { EditorView } from '@tiptap/pm/view'
import StarterKit from '@tiptap/starter-kit';
import Highlight from '@tiptap/extension-highlight';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import Color from '@tiptap/extension-color';
import { TextStyle } from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import Image from '@tiptap/extension-image';
import EditorToolbar from './EditorToolbar.vue';
import { Markdown } from 'tiptap-markdown';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import BubbleMenuContent from './BubbleMenuContent.vue';
import Typography from '@tiptap/extension-typography';
import { SlashCommands } from './extensions/SlashCommands';
import { AiWriter } from './extensions/AiWriter/AiWriter';
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { createLowlight } from 'lowlight'
import { Table } from '@tiptap/extension-table'
import TableRow from '@tiptap/extension-table-row'
import TableHeader from '@tiptap/extension-table-header'
import TableCell from '@tiptap/extension-table-cell'
import TableContextMenu from './TableContextMenu.vue';
import Underline from '@tiptap/extension-underline'
import FontFamily from '@tiptap/extension-font-family'
import Superscript from '@tiptap/extension-superscript'
import Subscript from '@tiptap/extension-subscript'
import { NoteLink } from './extensions/NoteLink';
import html2pdf from 'html2pdf.js';
import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import ImageResizer from './ImageResizer.vue';
import { useGlobalStore, useNoteStore, useNoteOverviewStore } from '@/store';
import { Autocomplete } from './extensions/Autocomplete'
import { AiRewrite } from './extensions/AiRewrite/AiRewrite'
import { emptySession, type AiRewriteSession } from './extensions/AiRewrite/session'
import SearchPanel from './SearchPanel.vue'
import { SearchHighlight } from './extensions/SearchHighlight'
import NoteOutline from './NoteOutline.vue'
import CharacterCount from '@tiptap/extension-character-count'
import { ResizableImage } from './extensions/ResizableImage'
import { StableNodeId } from './extensions/StableNodeId'
import emitter from '@/utils/eventBus'
import {
  clearNoteSearchNavigation,
  peekNoteSearchNavigation,
  type NoteSearchNavigationTarget,
} from '@/services/search/searchNavigation'
import { searchHighlightPluginKey } from './extensions/SearchHighlight'

const router = useRouter();
const globalStore = useGlobalStore();
const noteStore = useNoteStore();
const noteOverviewStore = useNoteOverviewStore();
// 设置 worker
if (typeof window !== 'undefined') {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL('/pdf-worker/pdf.worker.min.mjs', import.meta.url).href;
}

// Import languages you want to support
import javascript from 'highlight.js/lib/languages/javascript'
import python from 'highlight.js/lib/languages/python'

// Create a lowlight instance
const lowlight = createLowlight()

// Register the languages
lowlight.register('javascript', javascript)
lowlight.register('python', python)

const props = withDefaults(defineProps<{
  modelValue?: JSONContent
  editable?: boolean
  noteId: string
}>(), {
  modelValue: () => ({ type: 'doc', content: [] }),
  editable: true,
})

const emit = defineEmits<{ 'update:modelValue': [value: JSONContent] }>()

const showImagePrompt = ref(false);
const imageUrl = ref('');

// AI 改写会话状态（由 AiRewrite 扩展的 onSessionChange 驱动），reviewing 时显示 Accept/Reject 浮层
const aiRewriteSession = ref<AiRewriteSession>(emptySession())

const showImageInput = () => {
  showImagePrompt.value = true;
};

const addImage = () => {
  if (imageUrl.value && editor.value) {
    editor.value.chain().focus().setImage({
      src: imageUrl.value,
      alt: 'Uploaded image',
      title: 'Image uploaded by user',
    }).run();
    cancelImageInput();
  }
};

const cancelImageInput = () => {
  showImagePrompt.value = false;
  imageUrl.value = '';
};

const editorContentRef = ref<HTMLElement | null>(null);

const editor = useEditor({
  content: props.modelValue,
  editable: props.editable,
  autofocus: true,
  extensions: [
    StableNodeId.configure({
      shouldAllocate: () => !noteStore.isStableNodeIdMigrationSuppressed(props.noteId),
    }),
    StarterKit.configure({
      codeBlock: false,
      // v3 StarterKit 默认已含 Link / Underline，此处禁用以让位下方的显式配置版本
      link: false,
      underline: false,
      bold: {
        HTMLAttributes: {
          class: 'font-bold',
        },
      },
      italic: {
        HTMLAttributes: {
          class: 'italic',
        },
      },
    }),
    Placeholder.configure({
      placeholder: '开始你的创作，按Tab键让AI帮你思考，或者按/键呼出菜单...',
    }),
    Highlight,
    Link.configure({
      openOnClick: false,
      HTMLAttributes: {
        class: 'editor-link',
        rel: 'noopener noreferrer nofollow',
        onclick: '(function(e) { e.preventDefault(); window.handleEditorLink(e.target.href); })(event)',
      },
    }),
    Color.configure({
      types: ['textStyle'],
    }),
    TextStyle,
    TextAlign.configure({
      types: ['heading', 'paragraph'],
    }),
    // Image.configure({
    //   inline: true,
    //   allowBase64: true,
    //   HTMLAttributes: {
    //     class: 'editor-image resizable-image',
    //   },
    // }),
    ResizableImage.configure({
      inline: true,
      allowBase64: true,
      HTMLAttributes: {
        class: 'editor-image resizable-image',
      },
    }),
    Markdown.configure({
      bulletListMarker: '-',
      transformPastedText: true,
      transformCopiedText: true,
    }),
    TaskList,
    TaskItem.configure({
      nested: true,
    }),
    Typography,
    SlashCommands,
    AiWriter,
    CodeBlockLowlight.configure({
      lowlight,
    }),
    Table.configure({
      resizable: true,
    }),
    TableRow,
    TableHeader,
    TableCell,
    Underline,
    FontFamily.configure({
      types: ['textStyle']
    }),
    Superscript,
    Subscript,
    NoteLink.configure({
      openNote: (noteId: string) => {
        void noteStore.openNoteById(noteId);
        void router.push(`/note/${noteId}`);
      },
      getSummary: async (noteId: string): Promise<string> => {
        // 只从 noteOverviewStore 获取已保存的摘要
        const summary = await noteOverviewStore.getSummary(noteId);
        return summary || '还未生成摘要';
      },
      getTitle: (noteId: string): string => {
        // 从 noteTreeMap 中获取笔记标题
        const note = noteStore.noteTreeMap[noteId];
        return note ? note.title : '未知';
      },
    }),
    Autocomplete,
    AiRewrite.configure({
      onSessionChange: (session) => {
        aiRewriteSession.value = session
      },
    }),
    SearchHighlight.configure({
      query: '',
      className: 'search-highlight',
      activeClassName: 'search-highlight-active'
    }),
    CharacterCount.configure({
      limit: null,
      mode: 'textSize',
    }),
  ],
  editorProps: {
    attributes: {
      spellcheck: 'false',
    },
    handlePaste: (_view: EditorView, event: ClipboardEvent): boolean => {
      const items = Array.from(event.clipboardData?.items || []);
      const imageItems = items.filter(item => item.type.indexOf('image') === 0);

      if (imageItems.length > 0) {
        event.preventDefault();

        imageItems.forEach(imageItem => {
          const file = imageItem.getAsFile();
          if (file) {
            const reader = new FileReader();
            reader.onload = (e: ProgressEvent<FileReader>) => {
              const result = e.target?.result
              if (typeof result !== 'string') return
              if (editor.value) {
                editor.value.chain().focus().setImage({
                  src: result,
                  alt: file.name,
                  title: file.name,
                }).run();
              }
            };
            reader.readAsDataURL(file);
          }
        });

        return true;
      }
      return false;
    },
    handleDrop: (_view: EditorView, event: DragEvent, _slice: Slice, moved: boolean): boolean => {
      if (!moved && event.dataTransfer && event.dataTransfer.files) {
        const files = Array.from(event.dataTransfer.files);
        const images = files.filter(file => file.type.indexOf('image') === 0);

        if (images.length > 0) {
          event.preventDefault();

          images.forEach(file => {
            const reader = new FileReader();
            reader.onload = (e: ProgressEvent<FileReader>) => {
              const result = e.target?.result
              if (typeof result !== 'string') return
              if (editor.value) {
                editor.value.chain().focus().setImage({
                  src: result,
                  alt: file.name,
                  title: file.name,
                }).run();
              }
            };
            reader.readAsDataURL(file);
          });

          return true;
        }
      }
      return false;
    },
  },
  onUpdate: ({ editor }: { editor: Editor }) => {
    globalStore.updateCharacterCount(editor.storage.characterCount.characters())
    emit('update:modelValue', editor.getJSON())
  },
  onCreate: ({ editor }: { editor: Editor }) => {
    globalStore.updateCharacterCount(editor.storage.characterCount.characters())

    nextTick(async () => {
      // onCreate 后进入异步 tick，editor 可能已在快速切换文章时被销毁
      if (!editor || editor.isDestroyed) return
      // 恢复光标位置并确保其可见
      const savedPosition = globalStore.getCursorPosition(props.noteId)
      if (savedPosition !== null) {
        // v3 的 setTextSelection 对越界位置会抛 RangeError。历史文章内容变化后
        // 旧的字符偏移可能超出当前文档大小，必须钳制到有效范围，否则切文章卡死。
        const maxPos = editor.state.doc.content.size
        const safePos = Math.min(Math.max(0, savedPosition), maxPos)
        editor.commands.setTextSelection(safePos)
        // 等待DOM更新
        await nextTick()
        if (editor.isDestroyed) return
        // 确保光标可见
        ensureCursorVisible()
        globalStore.removeCursorPosition(props.noteId)
      }

      // 恢复其他视图状态
      const viewState = globalStore.getEditorViewState(props.noteId)
      showSearch.value = viewState.showSearch
      showOutline.value = viewState.showOutline

      updateNoteLinkTooltips()
      const pendingSearchTarget = peekNoteSearchNavigation(props.noteId)
      if (pendingSearchTarget) navigateToSearchTarget(pendingSearchTarget)
    })
  },
  onDestroy: () => {
    // 销毁时 editor.value 可能已被 Vue 置空；用可选链避免在卸载路径上再抛错
    if (editor.value && !editor.value.isDestroyed) {
      // 保存光标位置
      const { from } = editor.value.state.selection
      globalStore.saveCursorPosition(props.noteId, from)

      // 保存视图状态
      globalStore.saveEditorViewState(props.noteId, {
        showSearch: showSearch.value,
        showOutline: showOutline.value
      })
    }
  },
})

watch(() => props.editable, (newEditable) => {
  if (editor.value) {
    editor.value.setEditable(newEditable);
  }
});

const getJSON = () => editor.value?.getJSON();
const getHTML = () => editor.value?.getHTML();
const getText = () => editor.value?.getText();
const undo = () => {
  if (editor.value) {
    editor.value.chain().focus().undo().run();
  }
};
const redo = () => {
  if (editor.value) {
    editor.value.chain().focus().redo().run();
  }
};

const addImageFromFile = (file: File): void => {
  const reader = new FileReader();
  reader.onload = (e: ProgressEvent<FileReader>) => {
    const result = e.target?.result
    if (typeof result !== 'string') return
    if (editor.value) {
      editor.value.chain().focus().setImage({
        src: result,
        alt: file.name,
        title: file.name,
      }).run();
    }
  };
  reader.onerror = (error) => {
    console.error('FileReader error:', error);
  };
  reader.readAsDataURL(file);
};

const editorRef = ref<HTMLElement | null>(null);
const bubbleMenuRef = ref<InstanceType<typeof BubbleMenuContent> | null>(null);

const navigateToSearchTarget = (target: NoteSearchNavigationTarget): void => {
  const activeEditor = editor.value
  if (!activeEditor || activeEditor.isDestroyed || target.noteId !== props.noteId) return

  activeEditor.commands.updateSearch(target.query)
  const matches = searchHighlightPluginKey.getState(activeEditor.state)?.matches ?? []
  const targetMatch = target.position === null
    ? matches[0]
    : [...matches].sort((a, b) => (
      Math.abs(a.from - target.position!) - Math.abs(b.from - target.position!)
    ))[0]

  if (targetMatch) {
    activeEditor
      .chain()
      .focus()
      .setTextSelection({ from: targetMatch.from, to: targetMatch.to })
      .scrollIntoView()
      .run()
  }
  clearNoteSearchNavigation(target)
};

const handleSearchNavigation = (target: NoteSearchNavigationTarget): void => {
  navigateToSearchTarget(target)
}

interface BubbleMenuShouldShowProps {
  editor: Editor
  element: HTMLElement
  view: EditorView
  state: EditorState
  oldState?: EditorState
  from: number
  to: number
}

const shouldShowBubbleMenu = ({ state, from, to }: BubbleMenuShouldShowProps): boolean => {
  if (from === to) {
    return false;
  }

  const { doc, selection } = state;
  let hasAiWriterOrImage = false;

  doc.nodesBetween(selection.from, selection.to, (node: ProseMirrorNode) => {
    if (node.type.name === 'aiWriter' || node.type.name === 'image') {
      hasAiWriterOrImage = true;
      return false;
    }
  });

  return !hasAiWriterOrImage;
};

const showContextMenu = ref(false);
const contextMenuX = ref(0);
const contextMenuY = ref(0);

const onContextMenu = (event: MouseEvent): void => {
  if (editor.value && editor.value.isActive('table')) {
    event.preventDefault();
    showContextMenu.value = true;
    contextMenuX.value = event.clientX;
    contextMenuY.value = event.clientY;
  }
};

const closeContextMenu = (): void => {
  showContextMenu.value = false;
};

const handleClickOutside = (event: MouseEvent): void => {
  const target = event.target
  if (showContextMenu.value && target instanceof Element && !target.closest('.table-context-menu')) {
    closeContextMenu();
  }
};

const handleEditorClick = (event: MouseEvent): void => {
  if (!editor.value) return;

  // 检查点击是否发生在实际内容区域外
  const target = event.target;
  if (!(target instanceof Element)) return
  if (target.classList.contains('editor-content-wrapper') ||
      target.classList.contains('editor-core-content')) {
    // 将光标移动到文档末尾
    editor.value.commands.focus('end');
  }
};

onMounted(() => {
  //console.log('onMounted->挂载编辑器');
  editorRef.value = document.querySelector<HTMLElement>('.editor-core');
  document.addEventListener('click', handleClickOutside);
  document.addEventListener('keydown', handleKeyDown);
  if (editor.value) {
    updateNoteLinkTooltips();
  }
  if (editorRef.value) {
    editorRef.value.addEventListener('click', selectImage);
    document.querySelector<HTMLElement>('.editor-content-wrapper')?.addEventListener('click', handleEditorClick);
    document.querySelector<HTMLElement>('.editor-content-wrapper')?.addEventListener('contextmenu', onContextMenu);
  }

  document.addEventListener('mousemove', updateTooltipPosition);
  document.addEventListener('copy', handleCopy);
  emitter.on('navigate-to-note-match', handleSearchNavigation)
});

onUnmounted(() => {
  document.removeEventListener('click', handleClickOutside);
  document.removeEventListener('keydown', handleKeyDown);
  if (editorRef.value) {
    editorRef.value.removeEventListener('click', selectImage);
    document.querySelector<HTMLElement>('.editor-content-wrapper')?.removeEventListener('click', handleEditorClick);
    document.querySelector<HTMLElement>('.editor-content-wrapper')?.removeEventListener('contextmenu', onContextMenu);
  }

  document.removeEventListener('mousemove', updateTooltipPosition);
  document.removeEventListener('copy', handleCopy);
  emitter.off('navigate-to-note-match', handleSearchNavigation)
});

const setNoteLink = (noteId: string): void => {
  if (editor.value) {
    editor.value.chain().focus().toggleMark('noteLink', { noteId }).run();
  }
};

// AI 改写：接受（单事务替换，可 Ctrl+Z 撤销）/ 放弃（清除 diff，文档不变）
const acceptAiRewrite = (): void => {
  if (editor.value) {
    editor.value.chain().focus().applyAiRewrite().run();
  }
};

const rejectAiRewrite = (): void => {
  if (editor.value) {
    editor.value.chain().focus().cancelAiRewrite().run();
  }
};

interface NoteLinkNode {
  node: ProseMirrorNode
  pos: number
  mark: ProseMirrorMark
}

const updateNoteLinkTooltips = async (): Promise<void> => {
  const activeEditor = editor.value
  if (!activeEditor) return;

  const noteLinkNodes: NoteLinkNode[] = [];
  activeEditor.state.doc.descendants((node, pos) => {
    node.marks.forEach(mark => {
      if (mark.type.name === 'noteLink') {
        noteLinkNodes.push({ node, pos, mark });
      }
    });
  });

  for (const { node, pos, mark } of noteLinkNodes) {
    const noteId = mark.attrs.noteId;
    if (typeof noteId !== 'string') continue
    const extension = activeEditor.options.extensions.find(ext => ext.name === 'noteLink')
    const options = extension?.options as {
      getSummary?: (id: string) => string | Promise<string>
      getTitle?: (id: string) => string
    } | undefined
    const summary = await options?.getSummary?.(noteId) ?? '还未生成摘要'
    const title = options?.getTitle?.(noteId) ?? '未知'

    const tooltipContent = `笔记标题：${title}\n笔记摘要：${summary}`.trim();

    activeEditor.view.dispatch(
      activeEditor.state.tr.addMark(
        pos,
        pos + node.nodeSize,
        activeEditor.schema.marks.noteLink.create({
          ...mark.attrs,
          'data-tooltip': tooltipContent,
        })
      )
    );
  }
};

type ExportFormat = 'json' | 'html' | 'txt' | 'pdf' | 'markdown' | 'image'
type Html2PdfOptions = Parameters<InstanceType<typeof html2pdf.Worker>['set']>[0]

function isExportFormat(format: string): format is ExportFormat {
  return ['json', 'html', 'txt', 'pdf', 'markdown', 'image'].includes(format)
}

const handleExport = async (format: string): Promise<void> => {
  if (!editor.value) return;
  if (!isExportFormat(format)) {
    console.error('Unsupported export format')
    return
  }

  let content = ''
  let filename = ''
  let mimeType = ''

  switch (format) {
    case 'json':
      content = JSON.stringify(editor.value.getJSON(), null, 2);
      filename = 'export.json';
      mimeType = 'application/json';
      break;
    case 'html':
      content = editor.value.getHTML();
      filename = 'export.html';
      mimeType = 'text/html';
      break;
    case 'txt':
      content = editor.value.getText();
      filename = 'export.txt';
      mimeType = 'text/plain';
      break;
    case 'pdf':
      await exportToPDF();
      return;
    case 'markdown':
      // 创建一个新的 ClipboardEvent
      const clipboardData = new DataTransfer();
      const copyEvent = new ClipboardEvent('copy', {
        clipboardData: clipboardData,
        bubbles: true,
        cancelable: true
      });

      // 选中所有内容
      editor.value.commands.selectAll();

      // 让编辑器处理复制事件
      editor.value.view.dom.dispatchEvent(copyEvent);

      // 从剪贴板数据中获取markdown内容
      content = clipboardData.getData('text/markdown') ||
                clipboardData.getData('text/plain');

      // 清除选择
      editor.value.commands.unsetAllMarks();

      filename = 'export.md';
      mimeType = 'text/markdown';
      break;
    case 'image':
      await exportToImage();
      return;
    default:
      console.error('Unsupported export format');
      return;
  }

  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
};

const exportToPDF = async (): Promise<void> => {
  const element = document.querySelector<HTMLElement>('.editor-core-content');
  if (!element) return

  // 临时设置固定宽度以确保 PDF 输出一致性
  const originalWidth = element.style.width;
  const originalMaxWidth = element.style.maxWidth;
  element.style.width = '842px';  // A4 宽度
  element.style.maxWidth = '842px';

  const opt: Html2PdfOptions = {
    margin: [15, 15, 15, 15], // 上右下左边距（毫米）
    filename: 'export.pdf',
    image: { type: 'jpeg', quality: 0.98 },
    html2canvas: {
      scale: 2,
      width: 842, // 固定宽度
    },
    jsPDF: {
      unit: 'mm',
      format: 'a4',
      orientation: 'portrait'
    }
  };

  try {
    await html2pdf().from(element).set(opt).save();
  } finally {
    // 复原始宽度设置
    element.style.width = originalWidth;
    element.style.maxWidth = originalMaxWidth;
  }
};

const exportToImage = async (): Promise<void> => {
  const element = document.querySelector<HTMLElement>('.editor-core-content');
  if (!element) return
  const opt: Html2PdfOptions = {
    margin: 10,
    filename: 'export.pdf',
    image: { type: 'jpeg', quality: 0.98 },
    html2canvas: { scale: 2 },
    jsPDF: { unit: 'mm', format: 'a4', orientation: 'portrait' }
  };

  const pdf = await html2pdf().from(element).set(opt).outputPdf();
  const images = await convertPdfToImages(pdf);
  const zip = new JSZip();

  images.forEach((image, index) => {
    zip.file(`page_${index + 1}.png`, image.split('base64,')[1], {base64: true});
  });

  const longImage = await createLongImage(images);
  zip.file('full_content.png', longImage.split('base64,')[1], {base64: true});

  zip.generateAsync({type:"blob"}).then(function(content) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(content);
    link.download = 'exported_images.zip';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  });
};

const createLongImage = async (images: readonly string[]): Promise<string> => {
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('无法创建图片导出画布')
  let totalHeight = 0;
  let maxWidth = 0;

  for (const image of images) {
    const img = await loadImage(image);
    totalHeight += img.height;
    maxWidth = Math.max(maxWidth, img.width);
  }

  canvas.width = maxWidth;
  canvas.height = totalHeight;

  let yOffset = 0;
  for (const image of images) {
    const img = await loadImage(image);
    ctx.drawImage(img, 0, yOffset);
    yOffset += img.height;
  }

  return canvas.toDataURL('image/png');
};

const loadImage = (src: string): Promise<HTMLImageElement> => {
  return new Promise((resolve, reject) => {
    const img = document.createElement('img');
    img.onload = () => {
      resolve(img)
    };
    img.onerror = reject;
    img.src = src;
  });
};

const convertPdfToImages = async (pdfData: Uint8Array | ArrayBuffer): Promise<string[]> => {
  const loadingTask = pdfjsLib.getDocument({ data: pdfData });
  const pdf = await loadingTask.promise;
  const scale = 2;
  const images: string[] = [];

  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建 PDF 页面画布')
    canvas.height = viewport.height;
    canvas.width = viewport.width;

    await page.render({
      canvasContext: context,
      viewport: viewport
    }).promise;

    images.push(canvas.toDataURL('image/png'));
  }

  return images;
};

const selectedImage = ref<HTMLImageElement | null>(null);

const selectImage = (event: MouseEvent): void => {
  const target = event.target;
  if (target instanceof HTMLImageElement) {
    selectedImage.value = target;
  } else {
    selectedImage.value = null;
  }
};

// v3 BubbleMenu 使用 Floating UI（替代 v2 的 tippy.js + popper）。
// Floating UI 的配置模型：placement + offset(数字) + middleware(flip/shift 默认已内置)。
const bubbleMenuOptions = {
  placement: 'top',
  offset: 8,
} as const

// Add after other methods
interface OutlineItem {
  level: number
  text: string
  pos: number
}

const getOutline = (): OutlineItem[] => {
  if (!editor.value) return [];

  const outline: OutlineItem[] = [];
  editor.value.state.doc.descendants((node, pos) => {
    if (node.type.name.startsWith('heading')) {
      outline.push({
        level: parseInt(node.type.name.replace('heading', '')),
        text: node.textContent,
        pos
      });
    }
  });

  return outline;
};

// 添加搜索相关的状态
const showSearch = ref(false)

// 添加搜索相关的方法
const toggleSearch = () => {
  showSearch.value = !showSearch.value
  // 实时保存状态
  if (editor.value) {
    globalStore.saveEditorViewState(props.noteId, {
      showSearch: showSearch.value,
      showOutline: showOutline.value
    });
  }
}

const closeSearch = () => {
  showSearch.value = false
}

// 修改状态管理，与搜索框保持一致
const showOutline = ref(false)

// 添加切换和关闭方法
const toggleOutline = () => {
  showOutline.value = !showOutline.value
  // 实时保存状态
  if (editor.value) {
    globalStore.saveEditorViewState(props.noteId, {
      showSearch: showSearch.value,
      showOutline: showOutline.value
    });
  }
}

const closeOutline = () => {
  showOutline.value = false
}

// 修改 defineExpose
defineExpose({
  getJSON,
  getHTML,
  getText,
  undo,
  redo,
  addImageFromFile,
  handleExport,
  setNoteLink,
  toggleSearch,
  toggleOutline,
})

// 添加新的函数
const updateTooltipPosition = (event: MouseEvent): void => {
  document.documentElement.style.setProperty('--mouse-x', `${event.clientX}px`);
  document.documentElement.style.setProperty('--mouse-y', `${event.clientY}px`);
};

// 修改键盘事件处理函数
const handleKeyDown = (event: KeyboardEvent): void => {
  // 检查是否按下 Ctrl+F (Windows) 或 Cmd+F (Mac)
  // 添加 !event.shiftKey 确保 Shift 未被按下
  if ((event.ctrlKey || event.metaKey) &&
      event.key.toLowerCase() === 'f' &&
      !event.shiftKey &&
      !event.altKey) {  // 也排除 Alt 键的组合
    event.preventDefault(); // 阻止浏览器默认的搜索行为
    toggleSearch();
  }
};

// 简化版的确保光标可见方法
const ensureCursorVisible = (): void => {
  if (!editor.value || !editorContentRef.value) return

  try {
    const selection = window.getSelection()
    if (!selection || !selection.rangeCount) return

    // 使用 scrollIntoView 来确保选区可见
    const range = selection.getRangeAt(0)
    range.startContainer.parentElement?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'nearest'
    })
  } catch (error) {
    console.warn('Error ensuring cursor visibility:', error)
  }
}

// 简化后的handleCopy函数
const handledCopyEvents = new WeakSet<ClipboardEvent>()

const handleCopy = (event: ClipboardEvent): void => {
  // 不需要特殊处理,使用浏览器默认的复制行为
  if (handledCopyEvents.has(event)) return
  handledCopyEvents.add(event)
};

// 在setup中添加window处理函数
if (typeof window !== 'undefined') {
  window.handleEditorLink = (url: string): void => {
    globalStore.setBrowserUrl(url);
  };
}
</script>
<style lang="scss">
// 样式保持不变
.editor-core {
  display: flex;
  flex-direction: column;
  height: 100%;
  background-color: var(--background);
  position: relative;
}

// AI 改写审阅浮层：固定在编辑器底部中央
.ai-rewrite-review-bar {
  position: absolute;
  bottom: 24px;
  left: 50%;
  transform: translateX(-50%);
  z-index: var(--z-panel);
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px 8px 13px;
  background: var(--background);
  border: 1px solid var(--border);
  border-radius: var(--radius-overlay);
  box-shadow: var(--shadow-medium);

  .ai-rewrite-review-hint {
    font-size: var(--app-text-sm);
    color: var(--foreground-60);
  }

  .ai-rewrite-btn {
    border: none;
    border-radius: var(--radius-component);
    padding: 6px 12px;
    font-size: var(--app-text-sm);
    cursor: pointer;
    transition:
      background-color var(--duration-fast) var(--ease-standard),
      color var(--duration-fast) var(--ease-standard);

    &:focus-visible {
      outline: 2px solid var(--ring);
      outline-offset: 2px;
    }

    &--accept {
      background: var(--foreground);
      color: var(--background);

      &:hover {
        background: var(--foreground-80);
      }
    }

    &--reject {
      background: var(--foreground-5);
      color: var(--foreground-70);

      &:hover {
        background: var(--foreground-10);
        color: var(--foreground);
      }
    }
  }
}

.editor-content-wrapper {
  min-height: 0;
  flex: 1;
  overflow-y: auto;
  scrollbar-gutter: stable;
  overscroll-behavior: contain;
}

.editor-core-content {
  min-height: 100%;
}

.editor-core-content .ProseMirror {
  box-sizing: border-box;
  width: min(100%, 824px);
  min-height: 100%;
  margin: 0 auto;
  padding: 34px 32px 120px;
  outline: none;
  color: var(--foreground);
  caret-color: var(--foreground);
  font-family: var(--font-sans);
  font-size: 1.0667rem;
  line-break: strict;
  line-height: 1.78;
  overflow-wrap: break-word;
  text-rendering: optimizeLegibility;
  word-break: break-word;
}

.editor-core-content .ProseMirror p.is-editor-empty:first-child::before {
  color: var(--foreground-muted);
  content: attr(data-placeholder);
  float: left;
  height: 0;
  pointer-events: none;
}

.editor-core-content .ProseMirror > *:first-child {
  margin-top: 0;
}

.editor-core-content .ProseMirror p {
  margin: 0.72em 0;
}

.editor-core-content .ProseMirror h1,
.editor-core-content .ProseMirror h2,
.editor-core-content .ProseMirror h3,
.editor-core-content .ProseMirror h4,
.editor-core-content .ProseMirror h5,
.editor-core-content .ProseMirror h6 {
  color: var(--foreground);
  font-weight: 700;
  letter-spacing: -0.025em;
  line-height: 1.32;
  text-wrap: balance;
}

.editor-core-content .ProseMirror h1 {
  margin: 1.9em 0 0.65em;
  font-size: var(--app-text-2xl);
}

.editor-core-content .ProseMirror h2 {
  margin: 1.75em 0 0.6em;
  font-size: var(--app-text-xl);
}

.editor-core-content .ProseMirror h3 {
  margin: 1.6em 0 0.55em;
  font-size: var(--app-text-lg);
}

.editor-core-content .ProseMirror h4,
.editor-core-content .ProseMirror h5,
.editor-core-content .ProseMirror h6 {
  margin: 1.45em 0 0.5em;
  font-size: var(--app-text-md);
}

.editor-core-content .ProseMirror strong {
  font-weight: 680;
}

/* 代码和预格式化文本样式 */
.editor-core-content .ProseMirror code:not(pre code) {
  background-color: var(--foreground-5);
  color: var(--foreground);
  padding: 0.15em 0.36em;
  border: 1px solid var(--border);
  border-radius: var(--radius-component-sm);
  font-family: var(--font-mono);
  font-size: 0.88em;
  break-inside: avoid;
  box-decoration-break: clone;
  transition: background-color var(--duration-fast) var(--ease-standard);
}

.editor-core-content .ProseMirror code:not(pre code):hover {
  background-color: var(--foreground-10);
}

.editor-core-content .ProseMirror pre {
  position: relative;
  margin: 1.4em 0;
  padding: 1rem 1.1rem;
  overflow-x: auto;
  border: 1px solid var(--code-border);
  background: var(--code-bg);
  border-radius: var(--radius-component);
  color: var(--code-fg);
  font-family: var(--font-mono);
  line-height: 1.65;
  tab-size: 2;

  code {
    background: none;
    color: inherit;
    font-size: var(--app-text-sm);
    padding: 0;
  }

  .hljs-comment,
  .hljs-quote {
    color: var(--code-comment);
  }

  .hljs-variable,
  .hljs-template-variable,
  .hljs-attribute,
  .hljs-tag,
  .hljs-name,
  .hljs-regexp,
  .hljs-link,
  .hljs-name,
  .hljs-selector-id,
  .hljs-selector-class {
    color: var(--code-keyword);
  }

  .hljs-number,
  .hljs-meta,
  .hljs-built_in,
  .hljs-builtin-name,
  .hljs-literal,
  .hljs-type,
  .hljs-params {
    color: var(--code-number);
  }

  .hljs-string,
  .hljs-symbol,
  .hljs-bullet {
    color: var(--code-string);
  }

  .hljs-title,
  .hljs-section {
    color: var(--code-function);
  }

  .hljs-keyword,
  .hljs-selector-tag {
    color: var(--code-keyword);
  }

  .hljs-emphasis {
    font-style: italic;
  }

  .hljs-strong {
    font-weight: 700;
  }
}

.editor-core-content {
  mark {
    background-color: color-mix(in oklab, var(--info) 18%, transparent);
    border-radius: 2px;
    color: inherit;
    padding: 0 2px;
  }

  blockquote {
    margin: 1.35em 0;
    padding: 0.75em 1em;
    border-left: 3px solid var(--foreground-30);
    border-radius: 0 var(--radius-component) var(--radius-component) 0;
    background: var(--foreground-3);
    color: var(--foreground-muted);

    p:first-child {
      margin-top: 0;
    }

    p:last-child {
      margin-bottom: 0;
    }
  }

  hr {
    border: none;
    border-top: 1px solid var(--border);
    margin: 2.2em 0;
  }

  ul, ol {
    margin: 0.75em 0 1em;
    padding-left: 1.45em;

    li {
      margin: 0.32em 0;
      padding-left: 0.18em;

      &::marker {
        color: var(--foreground-50);
      }

      p {
        margin: 0.2em 0;
      }
    }
  }

  ul[data-type="taskList"] {
    list-style: none;
    padding: 0;

    li {
      position: relative;
      min-height: 26px;
      margin: 0.38em 0;
      padding-left: 27px;

      > label {
        position: absolute;
        left: 0;
        top: 4px;
        display: grid;
        width: 17px;
        height: 17px;
        place-items: center;
      }

      > div {
        margin: 0;
      }

      input[type="checkbox"] {
        box-sizing: border-box;
        width: 17px;
        height: 17px;
        margin: 0;
        padding: 0;
        border: 1.5px solid var(--foreground-30);
        border-radius: var(--radius-component-sm);
        background-color: transparent;
        appearance: none;
        cursor: pointer;
        transition:
          background-color var(--duration-fast) var(--ease-standard),
          border-color var(--duration-fast) var(--ease-standard),
          transform var(--duration-fast) var(--ease-standard);

        &:checked {
          border-color: var(--foreground);
          background-color: var(--foreground);
          box-shadow: inset 0 0 0 3px var(--background);
        }

        &:active {
          transform: scale(0.88);
        }

        &:focus-visible {
          outline: 2px solid var(--ring);
          outline-offset: 2px;
        }
      }

      p {
        margin: 0;
        line-height: 1.65;
      }
    }

    li[data-checked="true"] > div {
      color: var(--foreground-subtle);
      text-decoration: line-through;
      text-decoration-color: var(--foreground-30);
    }

    ul[data-type="taskList"] {
      margin: 0;
      padding-left: 1.5em;
    }
  }

  .katex-display {
    margin: 1.5em 0;
    padding: 1em;
    overflow-x: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-component);
    background: var(--foreground-2);
  }
}

.image-input-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background-color: var(--overlay);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: var(--z-modal);
}

.image-input-container {
  display: flex;
  padding: 8px;
  border: 1px solid var(--border);
  border-radius: var(--radius-overlay);
  background-color: var(--background);
  box-shadow: var(--shadow-hero);
  position: relative;
  z-index: calc(var(--z-modal) + 1);

  input {
    width: min(360px, 48vw);
    padding: 8px 10px;
    border: 1px solid var(--input);
    border-radius: var(--radius-component);
    outline: none;
    background: transparent;
    color: var(--foreground);
    font-size: var(--app-text-sm);
    transition:
      border-color var(--duration-fast) var(--ease-standard),
      box-shadow var(--duration-fast) var(--ease-standard);

    &:focus {
      border-color: var(--ring);
      box-shadow: 0 0 0 2px var(--foreground-5);
    }
  }


  button {
    min-height: var(--component-height);
    padding: 0 12px;
    cursor: pointer;
    background-color: var(--foreground);
    color: var(--background);
    border: none;
    border-radius: var(--radius-component);
    font-size: var(--app-text-sm);
    font-weight: 500;
    transition:
      background-color var(--duration-fast) var(--ease-standard),
      color var(--duration-fast) var(--ease-standard);
    margin-left: 6px;

    &:hover {
      background-color: var(--foreground-80);
    }

    &:last-child {
      background-color: var(--foreground-5);
      color: var(--foreground);

      &:hover {
        background-color: var(--foreground-10);
      }
    }
  }
}

.editor-image {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 1.4em auto;
  border-radius: var(--radius-component);

  &.ProseMirror-selectednode {
    outline: 2px solid var(--ring);
    outline-offset: 3px;
  }
}

.ProseMirror {
  .tableWrapper {
    margin: 1.4em 0;
    overflow-x: auto;
    border: 1px solid var(--border);
    border-radius: var(--radius-component);
  }

  table {
    border-collapse: separate;
    border-spacing: 0;
    margin: 0;
    overflow: hidden;
    table-layout: fixed;
    width: 100%;

    td, th {
      border: 0;
      border-right: 1px solid var(--border);
      border-bottom: 1px solid var(--border);
      box-sizing: border-box;
      min-width: 7.5rem;
      padding: 8px 10px;
      position: relative;
      vertical-align: middle;
      font-size: var(--app-text-sm);

      > * {
        margin: 0;
      }
    }

    tr:last-child td {
      border-bottom: 0;
    }

    td:last-child,
    th:last-child {
      border-right: 0;
    }

    th {
      background-color: var(--foreground-5);
      color: var(--foreground-muted);
      font-size: var(--app-text-xs);
      font-weight: 680;
      text-align: left;
    }

    .selectedCell:after {
      background: color-mix(in oklab, var(--accent) 14%, transparent);
      content: '';
      left: 0;
      right: 0;
      top: 0;
      bottom: 0;
      pointer-events: none;
      position: absolute;
      z-index: var(--z-local);
    }

    .column-resize-handle {
      background-color: color-mix(in oklab, var(--accent) 30%, var(--background));
      bottom: -2px;
      position: absolute;
      right: -2px;
      pointer-events: auto;
      top: 0;
      width: 4px;
      cursor: col-resize;

      &:hover {
        background-color: color-mix(in oklab, var(--accent) 55%, var(--background));
      }

      &:active {
        background-color: var(--accent);
      }
    }

    &.resize-cursor {
      cursor: col-resize;
    }

    // 添加新的样式用于调整行为
    &.dragging {
      * {
        cursor: col-resize !important;
      }
    }

    p {
      margin: 0;
    }
  }

  .ProseMirror-gapcursor {
    display: inline-block;
    pointer-events: none;
    position: relative;
    width: 0;
    height: 1em;
  }

  .ProseMirror-gapcursor:after {
    content: "";
    display: block;
    position: absolute;
    top: -2px;
    left: -2px;
    width: 4px;
    height: 1em;
    border-left: 4px solid var(--info);
    border-radius: 2px;
    animation: ProseMirror-cursor-blink 0.8s steps(2, start) infinite;
  }

  @keyframes ProseMirror-cursor-blink {
    to {
      visibility: hidden;
    }
  }
}

.ProseMirror {
  span[data-note-id] {
    color: var(--foreground);
    cursor: pointer;
    position: relative;
    border-radius: var(--radius-component-sm);
    background-color: var(--foreground-5);
    box-shadow: inset 0 -1px 0 var(--foreground-20);


    &:hover::after {
      content: attr(data-tooltip);
      position: fixed;
      left: var(--tooltip-x, 50%);
      top: var(--tooltip-y, 0);
      transform: translate(-50%, -100%);
      margin-top: -8px;
      background-color: var(--foreground);
      color: var(--background);
      padding: 8px 12px;
      border-radius: 4px;
      font-size: var(--app-text-xs);
      z-index: var(--z-tooltip);

      white-space: pre-wrap;
      word-wrap: break-word;
      max-width: 300px;
      width: max-content;
      max-height: 150px;
      overflow-y: auto;

      box-shadow: var(--shadow-minimal);
      transition: opacity 0.3s;
    }

    &:hover {
      --tooltip-x: calc(var(--mouse-x, 50%));
      --tooltip-y: calc(var(--mouse-y, 0));
    }
  }
}

.ProseMirror {
  .editor-link {
    color: var(--accent);
    text-decoration: underline;
    text-decoration-color: color-mix(in oklab, var(--accent) 45%, transparent);
    text-decoration-thickness: 1px;
    text-underline-offset: 3px;
    cursor: pointer;
    position: relative;

    &:hover {
      color: var(--accent);

      &::after {
        content: attr(href);
        position: fixed;
        left: var(--tooltip-x, 50%);
        top: var(--tooltip-y, 0);
        transform: translate(-50%, -100%);
        margin-top: -8px;
        background-color: var(--foreground);
        color: var(--background);
        padding: 5px 10px;
        border-radius: 4px;
        font-size: var(--app-text-xs);
        white-space: nowrap;
        z-index: var(--z-tooltip);
      }
    }

    &:hover {
      --tooltip-x: calc(var(--mouse-x, 50%));
      --tooltip-y: calc(var(--mouse-y, 0));
    }
  }
}

.ProseMirror {
  // AI 改写 diff 预览（reviewing 阶段）：红色删除线标将被删的原文，绿色高亮标新增
  .ai-rewrite-del {
    background-color: color-mix(in oklab, var(--destructive) 18%, transparent);
    color: var(--destructive-text);
    text-decoration: line-through;
    text-decoration-color: var(--destructive-text);
  }

  .ai-rewrite-ins {
    background-color: color-mix(in oklab, var(--success) 22%, transparent);
    color: var(--success-text);
    border-radius: 2px;
    padding: 0 1px;
  }

  .tiptap-completion-placeholder {
    display: inline-block;
    color: var(--foreground-60);
    background-color: color-mix(in oklch, var(--foreground) 5%, transparent);
    padding: 0 4px;
    border-radius: 2px;
    user-select: none;
    cursor: pointer;
    margin: 0 2px;

    &:hover {
      background-color: var(--foreground-5);
      opacity: 0.8;
    }

    &::before {
      content: 'Tab';
      font-size: var(--app-text-xs);
      margin-right: 4px;
      opacity: 0.5;
    }

    &::after {
      content: '按 Tab 接受建议';
      position: absolute;
      top: -20px;
      left: 50%;
      transform: translateX(-50%);
      font-size: var(--app-text-xs);
      background-color: var(--foreground);
      color: var(--background);
      padding: 2px 6px;
      border-radius: 4px;
      opacity: 0;
      transition: opacity 0.2s;
      pointer-events: none;
      z-index: var(--z-tooltip);
    }

    &:hover::after {
      opacity: 1;
    }
  }
}

.ProseMirror {
  .search-highlight {
    background-color: color-mix(in oklab, var(--info) 40%, transparent);
    border-radius: 2px;
    transition: background-color 0.2s;

    &:hover {
      background-color: color-mix(in oklab, var(--info) 60%, transparent);
    }
  }

  .search-highlight-active {
    background-color: color-mix(in oklab, var(--info) 80%, transparent);
  }
}

.tippy-box[data-theme~='aidoc-editor'] {
  border: 0;
  background: transparent;
  box-shadow: none;
}

.tippy-box[data-theme~='aidoc-editor'] > .tippy-content {
  padding: 0;
}

.tippy-box[data-theme~='aidoc-editor'] > .tippy-arrow {
  display: none;
}

@media (max-width: 720px) {
  .editor-core-content .ProseMirror {
    padding: 26px 24px 100px;
    font-size: var(--app-text-base);
  }

  .ai-rewrite-review-bar {
    right: 16px;
    bottom: 16px;
    left: 16px;
    justify-content: flex-end;
    transform: none;
  }

  .ai-rewrite-review-hint {
    margin-right: auto;
  }
}

@media (prefers-reduced-motion: reduce) {
  .editor-core-content .ProseMirror code,
  .editor-core-content input[type="checkbox"],
  .ai-rewrite-btn,
  .image-input-container input,
  .image-input-container button {
    transition: none;
  }

  .ProseMirror .ProseMirror-gapcursor::after {
    animation: none;
  }
}
</style>



