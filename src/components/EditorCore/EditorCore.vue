<template>
    <div class="editor-core">
        <editor-toolbar :editor="editor" v-if="editor" @add-image="showImageInput" />
        <editor-content :editor="editor" class="editor-core-content" />
        <div v-if="showImagePrompt" class="image-input-overlay">
            <div class="image-input-container">
                <input v-model="imageUrl" placeholder="Enter image URL" @keyup.enter="addImage" />
                <button @click="addImage">Add</button>
                <button @click="cancelImageInput">Cancel</button>
            </div>
        </div>
    </div>
</template>

<script setup>
import { ref, onMounted, onBeforeUnmount, watch } from 'vue';
import { useEditor, EditorContent } from '@tiptap/vue-3';
import StarterKit from '@tiptap/starter-kit';
import Highlight from '@tiptap/extension-highlight';
import Link from '@tiptap/extension-link';
import Placeholder from '@tiptap/extension-placeholder';
import Color from '@tiptap/extension-color';
import TextStyle from '@tiptap/extension-text-style';
import TextAlign from '@tiptap/extension-text-align';
import Image from '@tiptap/extension-image';
import EditorToolbar from './EditorToolbar.vue';
import { Markdown } from 'tiptap-markdown';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';

const props = defineProps({
    content: {
        type: Object,
        default: () => ({ type: 'doc', content: [{ type: 'paragraph' }] }),
    },
    editable: {
        type: Boolean,
        default: true,
    },
    autofocus: {
        type: [Boolean, String],
        default: false,
    },
    placeholder: {
        type: String,
        default: '开始写作...',
    },
});

const emit = defineEmits(['update:content']);

const showImagePrompt = ref(false);
const imageUrl = ref('');

const showImageInput = () => {
    showImagePrompt.value = true;
};

const addImage = () => {
    if (imageUrl.value && editor.value) {
        editor.value.chain().focus().setImage({ src: imageUrl.value }).run();
        cancelImageInput();
    }
};

const cancelImageInput = () => {
    showImagePrompt.value = false;
    imageUrl.value = '';
};

const editor = useEditor({
    content: props.content,
    editable: props.editable,
    autofocus: props.autofocus,
    extensions: [
        StarterKit.configure({
            heading: {
                levels: [1, 2, 3, 4, 5, 6],
            },
        }),
        Highlight,
        Link.configure({
            openOnClick: false,
        }),
        Color,
        TextStyle,
        TextAlign.configure({
            types: ['heading', 'paragraph'],
        }),
        Placeholder.configure({
            placeholder: props.placeholder,
        }),
        Image,
        Markdown.configure({
            transformPastedText: true,
            transformCopiedText: true,
        }),
        TaskList,
        TaskItem.configure({
            nested: true,
        }),
    ],
    editorProps: {
        attributes: {
            spellcheck: 'false',
        },
    },
    onUpdate: ({ editor }) => {
        console.log('EditorCore: Content updated');
        emit('update:content', editor.getJSON());
    },
});

onMounted(() => {
    console.log('EditorCore: Mounting editor');
});

onBeforeUnmount(() => {
    if (editor.value) {
        editor.value.destroy();
    }
});

watch(() => props.content, (newContent) => {
    if (editor.value && JSON.stringify(newContent) !== JSON.stringify(editor.value.getJSON())) {
        editor.value.commands.setContent(newContent);
    }
});

watch(() => props.editable, (newEditable) => {
    if (editor.value) {
        editor.value.setEditable(newEditable);
    }
});

// Helper methods
const getHTML = () => editor.value?.getHTML();
const getText = () => editor.value?.getText();
const undo = () => editor.value?.chain().focus().undo().run();
const redo = () => editor.value?.chain().focus().redo().run();

// Expose methods to parent components
defineExpose({
    getHTML,
    getText,
    undo,
    redo,
    addImage: showImageInput,
});

</script>

<style lang="scss">
.editor-core {
    display: flex;
    flex-direction: column;
    height: 100%;
    border: 1px solid #ccc;
}

.editor-core-content {
    flex-grow: 1;
    overflow-y: auto;
}

/* 基本编辑器样式 */
.ProseMirror {
    outline: none;
    padding: 10px;

    > * + * {
        margin-top: 0.75em;
    }

    /* 标题样式优化 */
    h1, h2, h3, h4, h5, h6 {
        line-height: 1.1;
        margin-top: 2.5rem;
        text-wrap: pretty;
    }

    h1, h2 {
        margin-top: 3.5rem;
        margin-bottom: 1.5rem;
    }

    h1 {
        font-size: 1.4rem;
    }

    h2 {
        font-size: 1.2rem;
    }

    h3 {
        font-size: 1.1rem;
    }

    h4, h5, h6 {
        font-size: 1rem;
    }

    /* 代码和预格式化文本样式 */
    code {
        background-color: var(--purple-light);
        border-radius: 0.4rem;
        color: var(--black);
        font-size: 0.85rem;
        padding: 0.25em 0.3em;
    }

    pre {
        background: var(--black);
        border-radius: 0.5rem;
        color: var(--white);
        font-family: 'JetBrainsMono', monospace;
        margin: 1.5rem 0;
        padding: 0.75rem 1rem;

        code {
            background: none;
            color: inherit;
            font-size: 0.8rem;
            padding: 0;
        }
    }

    /* 其他样式 */
    mark {
        background-color: #FAF594;
    }

    blockquote {
        border-left: 3px solid var(--gray-3);
        margin: 1.5rem 0;
        padding-left: 1rem;
    }

    hr {
        border: none;
        border-top: 1px solid var(--gray-2);
        margin: 2rem 0;
    }

    /* List styles */
    ul, ol {
        padding: 0 1rem;
        margin: 1.25rem 1rem 1.25rem 0.4rem;

        li p {
            margin-top: 0.25em;
            margin-bottom: 0.25em;
        }
    }
}

.image-input-overlay {
    position: fixed;
    top: 0;
    left: 0;
    right: 0;
    bottom: 0;
    background-color: rgba(0, 0, 0, 0.5);
    display: flex;
    justify-content: center;
    align-items: center;
    z-index: 1000;
}

.image-input-container {
    background-color: white;
    padding: 20px;
    border-radius: 8px;
    display: flex;
    gap: 10px;

    input {
        padding: 5px;
        width: 300px;
    }

    button {
        padding: 5px 10px;
        cursor: pointer;
    }
}

// Add these new styles for task lists
.ProseMirror {
    ul[data-type="taskList"] {
        list-style: none;
        padding: 0;

        li {
            display: flex;
            align-items: center;
            margin-bottom: 0.5em;

            > label {
                flex: 0 0 auto;
                margin-right: 0.5rem;
                user-select: none;
            }

            > div {
                flex: 1 1 auto;
            }

            input[type="checkbox"] {
                cursor: pointer;
            }
        }
    }
}
</style>