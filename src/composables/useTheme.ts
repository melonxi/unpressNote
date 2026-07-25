import { computed, ref, watch } from 'vue'

/**
 * 主题切换。
 *
 * 设计系统的暗色实现方式是给 <html> 加 .dark class，其余全部由 tokens.css 里
 * 基于 var() 的推导公式自动重算（见 docs/next/frontend-design-system.md §2.1）。
 * 所以这里只需要管三件事：解析偏好、切 class、持久化。
 */

export type ThemePreference = 'light' | 'dark' | 'system'

const STORAGE_KEY = 'themePreference'
const DARK_CLASS = 'dark'

function isThemePreference(value: unknown): value is ThemePreference {
  return value === 'light' || value === 'dark' || value === 'system'
}

function loadPreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return isThemePreference(stored) ? stored : 'system'
  } catch {
    return 'system'
  }
}

// 模块级单例：主题是全局唯一的，多处调用 useTheme() 必须共享同一份状态，
// 否则设置页改了主题、别处的开关显示不同步。
const preference = ref<ThemePreference>(loadPreference())
const systemPrefersDark = ref(false)

let initialized = false

function applyToDocument(dark: boolean): void {
  document.documentElement.classList.toggle(DARK_CLASS, dark)
  // 让原生控件（滚动条、表单、右键菜单）跟随主题，否则暗色下会出现白色控件
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
}

/** 解析后的实际外观：system 时取系统偏好。 */
const resolvedDark = computed(() => (
  preference.value === 'system' ? systemPrefersDark.value : preference.value === 'dark'
))

function initialize(): void {
  if (initialized) return
  initialized = true

  const query = window.matchMedia('(prefers-color-scheme: dark)')
  systemPrefersDark.value = query.matches
  query.addEventListener('change', (event) => { systemPrefersDark.value = event.matches })

  watch(resolvedDark, applyToDocument, { immediate: true })

  watch(preference, (value) => {
    try {
      localStorage.setItem(STORAGE_KEY, value)
    } catch {
      // 存储不可用时静默降级为不持久化
    }
  })
}

export function useTheme() {
  initialize()

  function setPreference(value: ThemePreference): void {
    preference.value = value
  }

  /** 在亮/暗之间直接切换，忽略 system。 */
  function toggle(): void {
    preference.value = resolvedDark.value ? 'light' : 'dark'
  }

  return {
    preference,
    isDark: resolvedDark,
    systemPrefersDark: computed(() => systemPrefersDark.value),
    setPreference,
    toggle,
  }
}
