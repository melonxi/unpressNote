import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import App from './App.vue'
import router from './router'
import { useTheme } from './composables/useTheme'

// 样式引入顺序有意义：token 先定义，随后 EP 原样式，再用主题层覆盖它，
// 最后是应用全局样式。调换顺序会让 EP 的默认值盖回来。
import './styles/tokens.css'
import 'element-plus/dist/index.css'
import './styles/element-plus-theme.css'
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
