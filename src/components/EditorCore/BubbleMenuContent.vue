<template>
  <div class="bubble-menu-content">
    <button 
      class="bubble-menu__button"
      :class="{ 'is-active': editor.isActive('bold') }"
      @click="editor.chain().focus().toggleBold().run()"
    >
      <text-bold theme="outline" />
    </button>
    <button 
      class="bubble-menu__button"
      :class="{ 'is-active': editor.isActive('italic') }"
      @click="editor.chain().focus().toggleItalic().run()"
    >
      <text-italic theme="outline" />
    </button>
    <button 
      class="bubble-menu__button"
      :class="{ 'is-active': editor.isActive('strike') }"
      @click="editor.chain().focus().toggleStrike().run()"
    >
      <strikethrough theme="outline" />
    </button>
    <button 
      class="bubble-menu__button"
      :class="{ 'is-active': editor.isActive('highlight') }"
      @click="editor.chain().focus().toggleHighlight().run()"
    >
      <high-light theme="outline" />
    </button>
    <button 
      class="bubble-menu__button"
      @click="addLink"
    >
      <link-one theme="outline" />
    </button>
  </div>
</template>

<script setup>
import { TextBold, TextItalic, Strikethrough, HighLight, LinkOne } from '@icon-park/vue-next'

const props = defineProps({
  editor: {
    type: Object,
    required: true,
  },
})

const addLink = () => {
  const url = window.prompt('URL')
  if (url) {
    props.editor.chain().focus().setLink({ href: url }).run()
  } else {
    props.editor.chain().focus().unsetLink().run()
  }
}
</script>

<style lang="scss" scoped>
.bubble-menu-content {
  display: flex;
  align-items: center;
}

// 按钮样式已经在 EditorCore.vue 中定义
</style>
