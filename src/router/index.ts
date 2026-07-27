// 该文件定义了一个Vue Router实例，用于管理应用程序的路由。
// 它导入了必要的Vue Router函数和视图组件，并配置了三个路由路径：
// 1. 根路径'/'，对应NoteView组件。
// 2. 带有动态参数的路径'/note/:id'，也对应NoteView组件，并传递参数作为props。
// 3. '/settings'，对应SettingsView组件。
import { createRouter, createWebHashHistory } from 'vue-router' // 导入Vue Router的创建函数和哈希历史模式
import NoteView from '../views/NoteView.vue' // 导入NoteView组件
import ObbaseRealEvalView from '../views/ObbaseRealEvalView.vue'
import AgentWorkspaceEvalView from '../views/AgentWorkspaceEvalView.vue'
import EditorWorkspaceEvalView from '../views/EditorWorkspaceEvalView.vue'
import SearchWorkspaceEvalView from '../views/SearchWorkspaceEvalView.vue'
import SidebarInfoWorkspaceEvalView from '../views/SidebarInfoWorkspaceEvalView.vue'
import FeedbackLayerEvalView from '../views/FeedbackLayerEvalView.vue'
import ManagementWorkspaceEvalView from '../views/ManagementWorkspaceEvalView.vue'

const routes = [
  { path: '/', name: 'home', component: NoteView }, // 定义根路径'/'，对应NoteView组件
  { path: '/note/:id', name: 'note', component: NoteView, props: true }, // 定义带有动态参数的路径'/note/:id'，对应NoteView组件，并传递参数作为props
  { path: '/eval/obbase-real', name: 'obbase-real-eval', component: ObbaseRealEvalView },
  { path: '/eval/agent-workspace', name: 'agent-workspace-eval', component: AgentWorkspaceEvalView },
  { path: '/eval/editor-workspace', name: 'editor-workspace-eval', component: EditorWorkspaceEvalView },
  { path: '/eval/search-workspace', name: 'search-workspace-eval', component: SearchWorkspaceEvalView },
  { path: '/eval/sidebar-info-workspace', name: 'sidebar-info-workspace-eval', component: SidebarInfoWorkspaceEvalView },
  { path: '/eval/feedback-layer', name: 'feedback-layer-eval', component: FeedbackLayerEvalView },
  { path: '/eval/management-workspace', name: 'management-workspace-eval', component: ManagementWorkspaceEvalView },
]

const router = createRouter({
  history: createWebHashHistory(), // 使用哈希历史模式
  routes // 使用定义的路由配置
})

export default router // 导出路由实例，供应用程序使用
