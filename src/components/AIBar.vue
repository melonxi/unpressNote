<template>
    <div class="ai-bar-content">
      <h2 class="ai-bar-title">AI 助手</h2>
      <div class="welcome-content">
        <el-icon class="welcome-icon"><Service /></el-icon>
        <h3 class="welcome-title">欢迎使用 AI 助手</h3>
        <p class="welcome-description">
          我是您的智能助手，随时为您提供帮助。您可以向我询问任何问题，我会尽力为您解答。
        </p>
        <el-button type="primary" class="start-chat-btn" @click="startChat">
          开始对话
        </el-button>
      </div>
    </div>
  </template>
  
  <script setup>
  import { Service } from '@element-plus/icons-vue'
  
  const startChat = () => {
    // 这里可以添加开始对话的逻辑
    console.log('开始对话')
  }
  </script>
  
  <style scoped>
  .ai-bar-content {
    padding: var(--padding);
    height: 100%;
    display: flex;
    flex-direction: column;
  }
  
  .ai-bar-title {
    font-size: 1.5rem;
    margin-bottom: 1rem;
    color: var(--primary-color);
  }
  
  .welcome-content {
    flex: 1;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    text-align: center;
  }
  
  .welcome-icon {
    font-size: 4rem;
    color: var(--primary-color);
    margin-bottom: 1rem;
  }
  
  .welcome-title {
    font-size: 1.2rem;
    margin-bottom: 0.5rem;
  }
  
  .welcome-description {
    color: var(--text-color-secondary);
    margin-bottom: 1.5rem;
  }
  
  .start-chat-btn {
    font-size: 1rem;
    padding: 10px 20px;
  }
  </style>