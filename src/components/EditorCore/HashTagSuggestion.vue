<template>
  <div class="hashtag-suggestion-list">
    <div
      v-for="(item, index) in items"
      :key="item.id"
      class="hashtag-suggestion-item"
      :class="{ 'is-selected': index === selectedIndex }"
      @click="selectItem(item)"
    >
      #{{ item.label }}
    </div>
  </div>
</template>

<script setup>
import { ref, watch } from 'vue';

const props = defineProps({
  items: {
    type: Array,
    required: true,
  },
  command: {
    type: Function,
    required: true,
  },
});

const selectedIndex = ref(0);

// 监听 items 的变化，重置 selectedIndex
watch(() => props.items, () => {
  selectedIndex.value = 0;
});

const selectItem = (item) => {
  if (item) {
    props.command({ id: item.id, label: item.label });
  }
};

const upHandler = () => {
  selectedIndex.value = (selectedIndex.value - 1 + props.items.length) % props.items.length;
};

const downHandler = () => {
  selectedIndex.value = (selectedIndex.value + 1) % props.items.length;
};

const enterHandler = () => {
  console.log('Items:', props.items);
  console.log('Selected index:', selectedIndex.value);
  if (props.items.length > 0 && selectedIndex.value >= 0 && selectedIndex.value < props.items.length) {
    selectItem(props.items[selectedIndex.value]);
  } else {
    console.log('Invalid state for selection');
  }
};

defineExpose({
  upHandler,
  downHandler,
  enterHandler,
});
</script>

<style scoped>
.hashtag-suggestion-list {
  background-color: white;
  border: 1px solid #ccc;
  border-radius: 4px;
  box-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
  max-height: 200px;
  overflow-y: auto;
}
.hashtag-suggestion-item {
  padding: 5px 10px;
  cursor: pointer;
}
.hashtag-suggestion-item:hover,
.hashtag-suggestion-item.is-selected {
  background-color: #f0f0f0;
}
</style>
