<template>
    <div class="commands-list">
      <button
        v-for="(item, index) in items"
        :key="index"
        :class="{ 'is-selected': index === selectedIndex }"
        @click="selectItem(index)"
      >
        {{ item.title }}
      </button>
    </div>
  </template>
  
  <script>
  export default {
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
    data() {
      return {
        selectedIndex: 0,
      }
    },
    watch: {
      items() {
        this.selectedIndex = 0
      },
    },
    methods: {
      onKeyDown({ event }) {
        if (event.key === 'ArrowUp') {
          this.upHandler()
          return true
        }
        if (event.key === 'ArrowDown') {
          this.downHandler()
          return true
        }
        if (event.key === 'Enter') {
          this.enterHandler()
          return true
        }
        return false
      },
      upHandler() {
        this.selectedIndex = ((this.selectedIndex + this.items.length) - 1) % this.items.length
      },
      downHandler() {
        this.selectedIndex = (this.selectedIndex + 1) % this.items.length
      },
      enterHandler() {
        this.selectItem(this.selectedIndex)
      },
      selectItem(index) {
        const item = this.items[index]
        if (item) {
          this.command(item)
        }
      },
    },
  }
  </script>
  
  <style lang="scss" scoped>
  .commands-list {
    background: white;
    border-radius: 0.5rem;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.05), 0 10px 20px rgba(0, 0, 0, 0.1);
    padding: 0.5rem;
    
    button {
      display: block;
      width: 100%;
      text-align: left;
      background: none;
      border: none;
      padding: 0.5rem;
      font-size: 0.9rem;
      cursor: pointer;
  
      &:hover, &.is-selected {
        background-color: #f0f0f0;
      }
    }
  }
  </style>