<template>
  <div 
    class="slash-commands-grid" 
    @keydown="onKeyDown"
    tabindex="0"
  >
    <template v-if="items.length === 0">
      <div class="empty-state">
        没有找到匹配的命令<br>请退格输入其他关键词<br>键入Esc或者Space退出
      </div>
    </template>
    <template v-else>
      <div
        v-for="(item, index) in items"
        :key="index"
        :class="{ 'selected': index === selectedIndex }"
        @click="selectItem(String(index))"
        class="grid-item"
      >
        <component :is="getIcon(item.name)" theme="outline" class="item-icon" />
        <span class="item-title">{{ item.title }}</span>
      </div>
    </template>
  </div>
</template>

<script lang="ts">
import { defineComponent, ref, type Component, type PropType } from 'vue'
import { ElScrollbar, ElMenu, ElMenuItem, ElIcon } from 'element-plus'
import { 
  H1, H2, H3, OrderedList, UnorderedList, FileCode, Quote, 
  Table, Pic, DividingLineOne, Robot, List, InsertTable, DocAdd
} from '@icon-park/vue-next'

interface SlashCommandItem {
  name: string
  title: string
}

function debounce(func: () => void, wait: number): () => void {
  let timeout: ReturnType<typeof setTimeout> | undefined
  return () => {
    const later = () => {
      if (timeout) clearTimeout(timeout)
      func()
    }
    if (timeout) clearTimeout(timeout)
    timeout = setTimeout(later, wait)
  }
}

export default defineComponent({
  components: {
    ElScrollbar,
    ElMenu,
    ElMenuItem,
    ElIcon,
    H1, H2, H3, OrderedList, UnorderedList, FileCode, Quote, Table, Pic, DividingLineOne, Robot, List, InsertTable, DocAdd
  },
  props: {
    items: {
      type: Array as PropType<SlashCommandItem[]>,
      required: true,
    },
    command: {
      type: Function as PropType<(item: SlashCommandItem) => void>,
      required: true,
    },
  },
  setup(props) {
    const selectedIndex = ref(0)
    const lastKeyPressTime = ref(0)  // Define lastKeyPressTime as a ref
    const keyPressDelay = 80 // Adjust this value to change the delay

    const selectItem = (index: string | number): void => {
      const item = props.items[Number(index)]
      if (item) {
        props.command(item)
      }
    }

    const onKeyDown = (event: KeyboardEvent): boolean => {
      const gridContainer = document.querySelector<HTMLElement>('.slash-commands-grid')
      const totalItems = props.items.length

      if (!gridContainer || !gridContainer.children.length) {
        // 如果网格容器或子元素不存在，返回 false
        return false;
      }

      const firstItem = gridContainer.children[0];
      if (!firstItem) {
        return false;
      }

      const firstItemStyle = window.getComputedStyle(firstItem)

      const itemWidth = firstItemStyle.width;
      const containerWidth = gridContainer.offsetWidth;
      const columns = Math.floor(containerWidth / parseFloat(itemWidth));

      // 确保列数至少为1
      const safeColumns = Math.max(1, columns);
      const rows = Math.ceil(totalItems / safeColumns);
      const currentRow = Math.floor(selectedIndex.value / safeColumns);
      const currentCol = selectedIndex.value % safeColumns;

      let newIndex = selectedIndex.value;

      if (event.key === 'ArrowUp') {
        if (currentRow > 0) {
          newIndex -= safeColumns;
        } else {
          const newCol = (currentCol - 1 + safeColumns) % safeColumns;
          const newRow = rows - 1;
          newIndex = Math.min(newRow * safeColumns + newCol, totalItems - 1);
        }
      } else if (event.key === 'ArrowDown') {
        if (currentRow < rows - 1 && selectedIndex.value + safeColumns < totalItems) {
          newIndex += safeColumns;
        } else {
          // Move to the first row of the next column
          const newCol = (currentCol + 1) % safeColumns;
          newIndex = newCol;
        }
      } else if (event.key === 'ArrowLeft') {
        if (currentCol > 0) {
          newIndex--;
        } else {
          // Move to the end of the previous row (or last item if in first row)
          if (currentRow > 0) {
            const prevRowLastCol = Math.min(safeColumns - 1, (totalItems - 1) % safeColumns);
            newIndex = (currentRow - 1) * safeColumns + prevRowLastCol;
          } else {
            newIndex = totalItems - 1;
          }
        }
      } else if (event.key === 'ArrowRight') {
        if (currentCol < safeColumns - 1 && selectedIndex.value < totalItems - 1) {
          newIndex++;
        } else {
          // Wrap to the beginning of the next row (or first item if in last row)
          newIndex = selectedIndex.value - currentCol;
          if (newIndex + safeColumns < totalItems) {
            newIndex += safeColumns;
          } else {
            newIndex = 0;
          }
        }
      } else if (event.key === 'Enter') {
        selectItem(selectedIndex.value);
        return true;
      } else {
        return false;
      }

      const currentTime = Date.now()
      if (currentTime - lastKeyPressTime.value > keyPressDelay) {
        selectedIndex.value = newIndex;
        lastKeyPressTime.value = currentTime;
      } else {
        debounce(() => {
          selectedIndex.value = newIndex;
          lastKeyPressTime.value = currentTime;
        }, keyPressDelay)();
      }

      return true;
    }

    const onSuggestionKeyDown = ({ event }: { event: KeyboardEvent }): boolean => onKeyDown(event)

    const getIcon = (name: string): Component | null => {
      switch (name) {
        case 'heading1': return H1
        case 'heading2': return H2
        case 'heading3': return H3
        case 'bulletList': return UnorderedList
        case 'orderedList': return OrderedList
        case 'codeBlock': return FileCode
        case 'blockquote': return Quote
        case 'table': return Table
        case 'image': return Pic
        case 'horizontalRule': return DividingLineOne
        case 'aiWriter': return Robot
        case 'taskList': return List
        case 'insertTable': return InsertTable
        case 'createSubdocument': return DocAdd
        default: return null
      }
    }

    return {
      selectedIndex,
      selectItem,
      onKeyDown,
      onSuggestionKeyDown,
      getIcon,
    }
  },
})
</script>

<style scoped>
.slash-commands-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(80px, 1fr));
  gap: 4px;
  padding: 8px;
  background-color: var(--foreground-3);
  border-radius: 8px;
  box-shadow: 1px 1px 2px color-mix(in oklch, var(--foreground) 30%, transparent);
  width: auto;
  max-width: 400px;
}

.grid-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  padding: 6px;
  cursor: pointer;
  transition: all 0.3s;
  border-radius: 6px;
  text-align: center;
  background-color: transparent;
}

.grid-item:hover,
.grid-item.selected {
  background-color: var(--foreground-5);
  transform: translateY(-1px);
  box-shadow: 0 1px 4px color-mix(in oklch, var(--foreground) 10%, transparent);
}

.item-icon {
  font-size: 16px;
  color: var(--foreground-60);
  margin-bottom: 2px;
  transition: all 0.3s;
}

.grid-item:hover .item-icon {
  color: var(--accent);
  transform: scale(1.05);
}

.item-title {
  font-size: 12px;
  color: var(--foreground);
  font-weight: 500;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif;
}

@media (max-width: 480px) {
  .slash-commands-grid {
    grid-template-columns: repeat(auto-fill, minmax(70px, 1fr));
    gap: 4px;
    padding: 6px;
  }

  .grid-item {
    padding: 4px;
  }

  .item-icon {
    font-size: 14px;
  }

  .item-title {
    font-size: 11px;
  }
}

.empty-state {
  grid-column: 1 / -1;
  padding: 12px;
  text-align: center;
  color: var(--foreground);
  font-size: 12px;
  width: 100%;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', 'Roboto', 'Oxygen', 'Ubuntu', 'Cantarell', 'Fira Sans', 'Droid Sans', 'Helvetica Neue', sans-serif;
}
</style>
