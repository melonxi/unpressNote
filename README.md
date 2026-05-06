# UnpressNote

UnpressNote 是一个基于 Electron + Vue 3 开发的现代化笔记应用，集成了 AI 辅助写作、向量检索和知识管理功能。

## ✨ 特性

- 📝 强大的富文本编辑器

  - 支持 Markdown 语法
  - LaTeX 数学公式
  - 代码高亮
  - 表格编辑
  - 图片插入与调整
  - AI 辅助写作功能
  - 实时预览
- 🤖 AI 智能辅助

  - 多模型支持
    - OpenAI API 集成
    - Ollama 本地模型
    - Azure OpenAI 服务
    - HuggingFace 模型
  - 智能向量检索
    - 基于 LanceDB 的高性能向量存储
    - 语义相似度搜索
    - 文档块智能分割
  - AI 写作助手
    - 上下文感知补全
    - 智能内容改写
    - 多轮对话优化
  - 文档对话功能
    - RAG (检索增强生成)
    - 智能问答系统
    - 文档相关性分析
- 📚 知识管理

  - 笔记组织
    - 树形结构管理
    - 标签系统
    - 笔记关联
  - 智能检索
    - 全文搜索
    - 语义相似搜索
    - 标签筛选
  - 笔记增强
    - 自动摘要生成
    - 闪卡（Flashcards）生成
    - 知识图谱构建
  - 数据导入导出
    - Markdown 格式支持
    - HTML 导出
    - 批量操作
- 🔄 系统功能

  - 本地数据存储
    - IndexedDB 数据库
    - 向量数据库
  - 自动保存与备份
  - 多主题支持
  - 快捷键支持
  - 插件系统

## 🚀 快速开始

### 环境要求

- Node.js >= 16
- npm >= 8
- 可选：本地 AI 模型支持（如 Ollama）

### 安装

```bash
# 克隆项目
git clone [repository-url]

# 安装依赖
npm install

# 开发模式运行
npm run electron:dev

# 构建应用
npm run electron:build
```

### AI 功能配置

1. OpenAI API 配置

   - 在设置中配置 API Key
   - 选择合适的模型
2. Ollama 本地模型（可选）

   - 安装 Ollama
   - 配置模型和接口地址
3. 向量存储初始化

   - 自动完成向量库初始化
   - 可选择不同的嵌入模型

## 🛠️ 技术栈

- 前端框架

  - Vue 3 + Vite
  - Element Plus UI
  - Tiptap 编辑器
- 桌面框架

  - Electron
- AI 与向量检索

  - LangChain.js
  - LanceDB
  - OpenAI API
  - Ollama
- 数据存储

  - Dexie.js (IndexedDB)
  - LanceDB (向量存储)

## 📦 项目结构

```
unpressnote/
├── electron/          # Electron 主进程
│   ├── main.js        # 主进程入口
│   ├── noteVector.js  # 笔记向量存储
│   ├── ragVector.js   # RAG 向量存储
│   └── chatVector.js  # 对话向量存储
├── src/
│   ├── components/    # Vue 组件
│   ├── store/         # 状态管理
│   ├── utils/         # 工具函数
│   └── views/         # 页面视图
├── resources/         # 静态资源
└── public/           # 公共资源
```

## 🔧 配置说明

主要配置文件：

- `electron/main.js` - Electron 主进程配置
- `vite.config.js` - Vite 构建配置
- `package.json` - 项目依赖配置
- AI 配置文件 - 位于用户数据目录

## 📄 许可证

[MIT License](LICENSE)

## 🤝 贡献指南

1. Fork 项目
2. 创建特性分支
3. 提交改动
4. 发起 Pull Request

欢迎提交 Issue 和 Pull Request 来帮助改进项目。

## 🙏 致谢

感谢所有为这个项目做出贡献的开发者。特别感谢以下开源项目：

- Vue.js
- Electron
- Element Plus
- Tiptap
- LangChain.js
- LanceDB
