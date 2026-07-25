import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import App from './App.vue'
import router from './router'
import { useTheme } from './composables/useTheme'

// 样式引入顺序有意义：token 先定义，随后 EP 原样式，再用主题层覆盖它，
// 最后是应用全局样式。调换顺序会让 EP 的默认值盖回来。
import './styles/tokens.css'
// Tailwind 必须在 tokens 之后：其 @theme inline 引用的是 tokens 里的变量名。
// 该文件刻意不含 preflight，理由见文件头注释。
import './styles/tailwind.css'
import 'element-plus/dist/index.css'
import './styles/element-plus-theme.css'
// Markdown 渲染：github-markdown-css 提供排版，随后由 markdown-theme.css
// 把颜色改写为设计系统 token。此前这两份样式是从 CDN @import 的，
// 离线时会整个失效——对本地优先的笔记应用是硬伤，且 KaTeX 的 CDN 版本
// （0.15.6）与本地依赖（0.16.x）也不一致。
import 'katex/dist/katex.min.css'
import 'github-markdown-css/github-markdown-light.css'
import './styles/markdown-theme.css'
import './styles/global.css'

// 主题需在挂载前解析，否则首帧会闪一下浅色再切到深色。
useTheme()

// 面板边缘圆角按平台区分（macOS 原生窗口圆角更大），供 tokens.css 的选择器使用。
document.documentElement.dataset.platform = navigator.userAgent.includes('Mac')
  ? 'darwin'
  : navigator.userAgent.includes('Win')
    ? 'win32'
    : 'linux'

const app = createApp(App)

// EP 浮层默认 z-index 从 2000 起跳，压到设计系统的 --z-dropdown 标度内。
app.use(ElementPlus, { zIndex: 100 })

app.use(createPinia())
app.use(router)

app.mount('#app')

// 在应用挂载后，默认导航到根路由，但不要覆盖深链路由。
if (!window.location.hash || window.location.hash === '#') {
  router.push('/')
}
