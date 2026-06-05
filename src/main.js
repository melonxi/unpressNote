import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import App from './App.vue'
import router from './router'
import './styles/global.css'

const app = createApp(App)

app.use(ElementPlus)

app.use(createPinia())
app.use(router)

app.mount('#app')

// 在应用挂载后，默认导航到根路由，但不要覆盖深链路由。
if (!window.location.hash || window.location.hash === '#') {
  router.push('/')
}
