import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import App from './App.vue'
import router from './router'

import { ElScrollbar } from 'element-plus'

const app = createApp(App)

app.use(ElementPlus)
app.use(createPinia())
app.use(router)

app.component(ElScrollbar.name, ElScrollbar)

app.mount('#app')
