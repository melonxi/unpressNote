<template>
  <div class="hashtag-suggestion-list">
    <div
      v-for="(item, index) in items"
      :key="item.id || index"
      class="hashtag-suggestion-item"
      :class="{ 'is-selected': index === selectedIndex }"
      @click="selectItem(item)"
    >
      #{{ item.label }}
    </div>
    <div v-if="!items.length && query" class="hashtag-suggestion-item is-new" @click="selectItem({ label: query })">
      Create new tag: #{{ query }}
    </div>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue';
import { useTagStore } from '@/store/tagStore';

const props = defineProps({
  items: {
    type: Array,
    required: true,
  },
  command: {
    type: Function,
    required: true,
  },
  query: {
    type: String,
    required: true,
  },
});

const tagStore = useTagStore();
const selectedIndex = ref(0);

// 监听 items 的变化，重置 selectedIndex
watch(() => props.items, () => {
  selectedIndex.value = 0;
});

const selectItem = async (item) => {
  if (item) {
    if (!item.id) {
      // 如果是新标签，先添加到 store
      const newTag = await tagStore.addTag({ name: item.label });
      item = { id: newTag.id, label: newTag.name };
    }
    props.command(item);
  }
};

const upHandler = () => {
  selectedIndex.value = (selectedIndex.value - 1 + props.items.length + 1) % (props.items.length + 1);
};

const downHandler = () => {
  selectedIndex.value = (selectedIndex.value + 1) % (props.items.length + 1);
};

const enterHandler = () => {
  if (selectedIndex.value < props.items.length) {
    selectItem(props.items[selectedIndex.value]);
  } else if (props.query) {
    selectItem({ label: props.query });
  }
};

const onKeyDown = ({ event }) => {
  if (event.key === 'ArrowUp') {
    upHandler();
    return true;
  }
  if (event.key === 'ArrowDown') {
    downHandler();
    return true;
  }
  if (event.key === 'Enter') {
    enterHandler();
    return true;
  }
  return false;
};

defineExpose({
  onKeyDown,
});
</script>

<style scoped>
.hashtag-suggestion-list {
  padding: 0.2em;
  border: 1px solid #ddd;
  background: white;
  border-radius: 0.2em;
  box-shadow: 0 0 0.5em rgba(0, 0, 0, 0.1);
}

.hashtag-suggestion-item {
  padding: 0.2em 0.4em;
  cursor: pointer;
}

.hashtag-suggestion-item.is-selected,
.hashtag-suggestion-item:hover {
  background-color: #f0f0f0;
}

.is-new {
  font-style: italic;
  color: #888;
}
</style>
