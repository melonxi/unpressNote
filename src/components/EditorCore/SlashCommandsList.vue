<template>
  <el-scrollbar height="200px" class="notion-style-scrollbar">
    <ul
      class="notion-style-list"
      :style="{ '--selected-index': selectedIndex }"
    >
      <li
        v-for="(item, index) in items"
        :key="index"
        :class="{ 'selected': index === selectedIndex }"
        @click="selectItem(String(index))"
      >
        <el-icon><component :is="item.icon" /></el-icon>
        <span class="item-title">{{ item.title }}</span>
        <span class="item-shortcut" v-if="item.shortcut">{{ item.shortcut }}</span>
      </li>
    </ul>
  </el-scrollbar>
</template>

<script>
import { ref, watch } from 'vue'
import { ElScrollbar, ElMenu, ElMenuItem, ElIcon } from 'element-plus'

export default {
  components: {
    ElScrollbar,
    ElMenu,
    ElMenuItem,
    ElIcon,
  },
  props: {
    items: {
      type: Array,
      required: true,
    },
    command: {
      type: Function,
      required: true,
    },
  },
  setup(props) {
    const selectedIndex = ref(0)

    watch(() => props.items, () => {
      selectedIndex.value = 0
    })

    const selectItem = (index) => {
      const item = props.items[Number(index)]
      if (item) {
        props.command(item)
      }
    }

    const onKeyDown = ({ event }) => {
      if (event.key === 'ArrowUp') {
        selectedIndex.value = (selectedIndex.value - 1 + props.items.length) % props.items.length
        return true
      }
      if (event.key === 'ArrowDown') {
        selectedIndex.value = (selectedIndex.value + 1) % props.items.length
        return true
      }
      if (event.key === 'Enter') {
        selectItem(selectedIndex.value)
        return true
      }
      return false
    }

    return {
      selectedIndex,
      selectItem,
      onKeyDown,
    }
  },
}
</script>

<style scoped>
.notion-style-scrollbar {
  --el-scrollbar-opacity: 0.3;
}

.notion-style-list {
  list-style-type: none;
  padding: 4px 0;
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, "Apple Color Emoji", Arial, sans-serif, "Segoe UI Emoji", "Segoe UI Symbol";
}

.notion-style-list li {
  display: flex;
  align-items: center;
  padding: 6px 8px;
  margin: 0 4px;
  border-radius: 3px;
  cursor: pointer;
  transition: background-color 0.2s ease;
}

.notion-style-list li:hover {
  background-color: rgba(55, 53, 47, 0.08);
}

.notion-style-list li.selected {
  background-color: rgba(55, 53, 47, 0.16);
}

.notion-style-list .el-icon {
  margin-right: 8px;
  font-size: 18px;
  color: #37352f;
}

.item-title {
  flex-grow: 1;
  font-size: 14px;
  color: #37352f;
}

.item-shortcut {
  font-size: 12px;
  color: rgba(55, 53, 47, 0.65);
  margin-left: 8px;
}
</style>