<template>
  <el-scrollbar height="200px" class="slash-commands-scrollbar">
    <ul class="slash-commands-list">
      <li
        v-for="(item, index) in items"
        :key="index"
        :class="{ 'selected': index === selectedIndex }"
        @click="selectItem(String(index))"
      >
        <component :is="getIcon(item.name)" theme="outline" class="item-icon" />
        <span class="item-title">{{ item.title }}</span>
        <span class="item-shortcut" v-if="item.shortcut">{{ item.shortcut }}</span>
      </li>
    </ul>
  </el-scrollbar>
</template>

<script>
import { ref, watch } from 'vue'
import { ElScrollbar, ElMenu, ElMenuItem, ElIcon } from 'element-plus'
import { 
  H1, H2, H3, OrderedList, UnorderedList, Code, Quote, 
  Table, Pic, SplitCells, Robot, List, InsertTable
} from '@icon-park/vue-next'

export default {
  components: {
    ElScrollbar,
    ElMenu,
    ElMenuItem,
    ElIcon,
    H1, H2, H3, OrderedList, UnorderedList, Code, Quote, Table, Pic, SplitCells, Robot, List, InsertTable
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

    const getIcon = (name) => {
      switch (name) {
        case 'heading1': return H1
        case 'heading2': return H2
        case 'heading3': return H3
        case 'bulletList': return UnorderedList
        case 'orderedList': return OrderedList
        case 'codeBlock': return Code
        case 'blockquote': return Quote
        case 'table': return Table
        case 'image': return Pic
        case 'horizontalRule': return SplitCells
        case 'aiWriter': return Robot
        case 'taskList': return List  // 使用 List 替代 CheckList
        case 'insertTable': return InsertTable
        default: return null
      }
    }

    return {
      selectedIndex,
      selectItem,
      onKeyDown,
      getIcon,
    }
  },
}
</script>

<style scoped>
.slash-commands-scrollbar {
  background-color: #f5f7fa;
  border-radius: 8px;
  box-shadow: 1px 1px 2px rgba(0, 0, 0, 0.3);
}

.slash-commands-list {
  list-style-type: none;
  padding: 4px 0;
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Helvetica, Arial, sans-serif;
}

.slash-commands-list li {
  display: flex;
  align-items: center;
  padding: 8px 12px;
  margin: 2px 4px;
  cursor: pointer;
  transition: background-color 0.2s ease, border-radius 0.2s ease;
  border-radius: 6px;
}

.slash-commands-list li:hover,
.slash-commands-list li.selected {
  background-color: #e6e8eb;
}

.slash-commands-list .el-icon {
  margin-right: 8px;
  font-size: 18px;
  color: #409EFF;
}

.item-title {
  flex-grow: 1;
  font-size: 14px;
  color: #333;
}

.item-shortcut {
  font-size: 12px;
  color: #909399;
  margin-left: 8px;
}

.item-icon {
  margin-right: 8px;
  font-size: 18px;
  color: #409EFF;
}
</style>
