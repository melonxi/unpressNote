import { onBeforeUnmount } from 'vue'

/**
 * `<details>` 下拉菜单的关闭逻辑。
 *
 * 原来用 focusout 关闭，在 macOS 上会把菜单项点没：按下鼠标时按钮不获得焦点，
 * 于是 summary 先触发 focusout，处理函数在微任务里就把 details 关掉了，
 * 菜单内容随即从渲染树消失，mouseup 落空，click 事件永远不会触发 ——
 * 表现就是「点了毫无反应」，整个行内菜单的每一项都点不动。
 * 用 CDP 派发真实鼠标事件实测确认：focusout 触发、click 不触发。
 * 注意合成事件（element.click()）不会复现这个问题，只有真实指针输入会。
 *
 * 改成监听 document 上的 pointerdown：只有真的点在菜单外面才关。
 * 点菜单项时不关，由菜单项自己的处理函数关，click 因此能正常走完。
 */
export function useDetailsMenu() {
  let openMenu: HTMLDetailsElement | null = null

  function close(): void {
    if (openMenu) openMenu.open = false
    detach()
  }

  function handlePointerDown(event: PointerEvent): void {
    const target = event.target
    if (openMenu && target instanceof Node && openMenu.contains(target)) return
    close()
  }

  function handleKeydown(event: KeyboardEvent): void {
    if (event.key !== 'Escape' || !openMenu) return
    const summary = openMenu.querySelector('summary')
    close()
    // 关掉菜单后把焦点还给触发它的按钮，否则键盘用户会掉回文档开头。
    if (summary instanceof HTMLElement) summary.focus()
  }

  function attach(): void {
    document.addEventListener('pointerdown', handlePointerDown, true)
    document.addEventListener('keydown', handleKeydown)
  }

  function detach(): void {
    openMenu = null
    document.removeEventListener('pointerdown', handlePointerDown, true)
    document.removeEventListener('keydown', handleKeydown)
  }

  /** 绑到 `<details>` 的 @toggle 上。 */
  function handleToggle(event: Event): void {
    const details = event.currentTarget
    if (!(details instanceof HTMLDetailsElement)) return

    if (!details.open) {
      if (details === openMenu) detach()
      return
    }

    // 同一时间只允许开一个菜单。
    if (openMenu && openMenu !== details) openMenu.open = false
    openMenu = details
    attach()
  }

  /** 菜单项被选中后调用，关掉菜单。 */
  function closeFrom(event: Event): void {
    const details = (event.currentTarget as HTMLElement | null)?.closest('details')
    if (details instanceof HTMLDetailsElement) details.open = false
    detach()
  }

  onBeforeUnmount(detach)

  return { handleToggle, closeFrom }
}
