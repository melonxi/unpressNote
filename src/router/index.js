import { createRouter, createWebHashHistory } from 'vue-router'
import NoteView from '../views/NoteView.vue'

const routes = [
  { path: '/', component: NoteView },
  { path: '/note/:id', component: NoteView, props: true }
]

const router = createRouter({
  history: createWebHashHistory(),
  routes
})

export default router