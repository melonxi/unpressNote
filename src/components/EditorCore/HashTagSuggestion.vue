<template>
  <div class="hashtag-suggestion-list">
    <div
      v-for="(item, index) in items"
      :key="item.id || index"
      class="hashtag-suggestion-item"
      :class="{ 'is-selected': index === selectedIndex }"
      @click="selectItem(item)"
      @mouseenter="selectedIndex = index"
    >
      #{{ item.label }}
    </div>
    <div v-if="!items.length && query" class="hashtag-suggestion-item is-new" @click="selectItem({ label: query })">
      Create new tag: #{{ query }}
    </div>
  </div>
</template>

<script setup lang="ts">
import { ref, watch } from 'vue'
import { useTagStore } from '@/store/tagStore'

interface TagSuggestion {
  id?: string | number
  label: string
}

const props = defineProps<{
  items: TagSuggestion[]
  command: (item: TagSuggestion) => void
  query: string
  range: unknown
}>()

const tagStore = useTagStore()
const selectedIndex = ref(0)
const emit = defineEmits<{ 'update:query': [label: string] }>()

// 监听 items 的变化，重置 selectedIndex
watch(() => props.items, () => {
  selectedIndex.value = 0
})

const selectItem = (item: TagSuggestion): void => {
  if (item) {
    emit('update:query', item.label)
  }
}

const upHandler = (): void => {
  if (!props.items.length) return
  selectedIndex.value = (selectedIndex.value - 1 + props.items.length) % props.items.length
  if (props.items[selectedIndex.value]) {
    emit('update:query', props.items[selectedIndex.value].label)
  }
}

const downHandler = (): void => {
  if (!props.items.length) return
  selectedIndex.value = (selectedIndex.value + 1) % props.items.length
  if (props.items[selectedIndex.value]) {
    emit('update:query', props.items[selectedIndex.value].label)
  }
}

const enterHandler = async (): Promise<void> => {
  let selectedItem: TagSuggestion | undefined
  if (props.items.length > 0) {
    selectedItem = props.items[selectedIndex.value];
  } else if (props.query) {
    const newTag = await tagStore.addTag({ name: props.query });
    selectedItem = { id: newTag.id, label: newTag.name };
  }

  if (selectedItem) {
    props.command(selectedItem);
  }
}

const onKeyDown = ({ event }: { event: KeyboardEvent }): boolean => {
  if (event.key === 'ArrowUp') {
    upHandler()
    return true;
  }
  if (event.key === 'ArrowDown') {
    downHandler()
    return true;
  }
  if (event.key === 'Enter') {
    void enterHandler()
    return true;
  }
  return false;
}

defineExpose({
  onKeyDown,
});
</script>

<style scoped>
.hashtag-suggestion-list {
  padding: 0.2em;
  border: 1px solid var(--foreground-10);
  background: white;
  border-radius: 0.2em;
  box-shadow: 0 0 0.5em color-mix(in oklch, var(--foreground) 10%, transparent);
}

.hashtag-suggestion-item {
  padding: 0.2em 0.4em;
  cursor: pointer;
}

.hashtag-suggestion-item.is-selected,
.hashtag-suggestion-item:hover {
  background-color: var(--foreground-5);
}

.is-new {
  font-style: italic;
  color: var(--foreground-50);
}
</style>
