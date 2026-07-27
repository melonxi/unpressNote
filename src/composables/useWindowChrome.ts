import { onScopeDispose, watch } from 'vue'
import { useTheme } from './useTheme'

/**
 * 无系统标题栏之后，渲染层需要接管的三件窗口事务。
 *
 * 由 App.vue 调用一次即可，全部作用在 <html> 上：
 *
 * 1. **data-platform** —— tokens.css 靠它决定为哪一侧系统控件让位
 *    （darwin 让左侧交通灯，win32/linux 让右侧 overlay），顺带激活那条
 *    「非 macOS 收窄面板圆角」的规则。该属性此前只有 CSS 侧存在，没人写过。
 * 2. **is-fullscreen** —— 全屏后系统控件全部移走，让位区必须同步归零。
 * 3. **overlay 符号色** —— Windows/Linux 的窗口控件由系统绘制，不受 CSS
 *    变量影响，主题一变就得回写，否则暗色下会留一组深色符号。
 *
 * web 构建（无 electronAPI）直接短路：没有宿主窗口，两个 inset 保持默认的 0，
 * 窗口头自然降级成一条普通工具条。
 */
export function useWindowChrome(): void {
  if (typeof window.electronAPI === 'undefined') return

  const api = window.electronAPI
  const root = document.documentElement

  root.dataset.platform = api.platform

  const unsubscribe = api.window.onFullScreenChange((fullscreen) => {
    root.classList.toggle('is-fullscreen', fullscreen)
  })
  onScopeDispose(unsubscribe)

  const { isDark } = useTheme()
  watch(isDark, (dark) => {
    void api.window.setOverlayTheme(dark)
  }, { immediate: true })
}
