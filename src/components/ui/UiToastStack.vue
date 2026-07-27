<template>
  <Teleport to="body">
    <div
      v-if="items.length"
      class="ui-toast-stack"
      role="region"
      aria-label="通知"
      @mouseenter="toast.pauseTimers()"
      @mouseleave="toast.resumeTimers()"
      @focusin="toast.pauseTimers()"
      @focusout="toast.resumeTimers()"
    >
      <TransitionGroup name="ui-toast">
        <article
          v-for="item in items"
          :key="item.id"
          class="ui-toast"
          :class="`ui-toast--${item.tone}`"
          :role="item.tone === 'error' ? 'alert' : 'status'"
          aria-atomic="true"
        >
          <span class="ui-toast__icon" aria-hidden="true">
            <component :is="toneIcon[item.tone]" />
          </span>

          <div class="ui-toast__content">
            <p class="ui-toast__message">
              {{ item.message }}
              <span v-if="item.count > 1" class="ui-toast__count">×{{ item.count }}</span>
            </p>

            <p v-if="item.detail" class="ui-toast__detail">{{ item.detail }}</p>

            <div
              v-if="item.progress !== undefined"
              class="ui-toast__progress"
              :class="{ 'ui-toast__progress--indeterminate': item.progress === null }"
              role="progressbar"
              :aria-valuenow="item.progress === null ? undefined : Math.round(item.progress * 100)"
              aria-valuemin="0"
              aria-valuemax="100"
            >
              <span
                class="ui-toast__progress-bar"
                :style="item.progress === null ? undefined : { width: `${clampPercent(item.progress)}%` }"
              />
            </div>

            <UiButton
              v-if="item.action"
              class="ui-toast__action"
              variant="secondary"
              @click="runAction(item)"
            >
              {{ item.action.label }}
            </UiButton>
          </div>

          <button
            type="button"
            class="ui-toast__close"
            aria-label="关闭通知"
            @click="toast.dismiss(item.id)"
          >
            <X />
          </button>
        </article>
      </TransitionGroup>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { CircleAlert, CircleCheck, CircleX, Info, X } from 'lucide-vue-next'
import type { Component } from 'vue'
import UiButton from './UiButton.vue'
import { type FeedbackItem, type FeedbackTone, feedbackItems as items, toast } from '@/services/feedback'

const toneIcon: Record<FeedbackTone, Component> = {
  success: CircleCheck,
  error: CircleX,
  warning: CircleAlert,
  info: Info,
}

function clampPercent(progress: number): number {
  return Math.min(Math.max(progress, 0), 1) * 100
}

/**
 * 先关提示再执行操作：重试本身会产出新的成功或失败反馈，
 * 留着旧的失败提示会让用户以为重试也失败了。
 */
function runAction(item: FeedbackItem): void {
  const action = item.action
  toast.dismiss(item.id)
  void action?.run()
}
</script>

<style scoped>
.ui-toast-stack {
  position: fixed;
  right: 1rem;
  bottom: 1rem;
  z-index: var(--z-overlay);
  display: flex;
  width: min(24rem, calc(100vw - 2rem));
  flex-direction: column;
  align-items: stretch;
  /* 提示栈只在自身范围内接收事件，不挡住底下的编辑区。 */
  pointer-events: none;
  gap: 0.5rem;
}

.ui-toast {
  position: relative;
  display: grid;
  padding: 0.7rem 0.75rem;
  border-radius: var(--radius-overlay);
  background: var(--background);
  box-shadow: var(--shadow-medium);
  grid-template-columns: auto 1fr auto;
  pointer-events: auto;
  gap: 0.55rem;
}

/* 语气只用左侧色条 + 图标表达，不给整块上色：
   提示会盖在正文上，整块彩色底在长文里太吵。 */
.ui-toast::before {
  position: absolute;
  top: 0.55rem;
  bottom: 0.55rem;
  left: 0;
  width: 0.1875rem;
  border-radius: 0 var(--radius-component-sm) var(--radius-component-sm) 0;
  content: "";
}

.ui-toast--success::before { background: var(--success); }
.ui-toast--error::before { background: var(--destructive); }
.ui-toast--warning::before { background: var(--info); }
.ui-toast--info::before { background: var(--accent); }

.ui-toast__icon {
  display: grid;
  height: 1.15rem;
  place-items: center;
  font-size: var(--app-text-sm);
}

.ui-toast--success .ui-toast__icon { color: var(--success-text); }
.ui-toast--error .ui-toast__icon { color: var(--destructive-text); }
.ui-toast--warning .ui-toast__icon { color: var(--info-text); }
.ui-toast--info .ui-toast__icon { color: var(--foreground-muted); }

.ui-toast__content {
  display: flex;
  min-width: 0;
  flex-direction: column;
  gap: 0.35rem;
}

.ui-toast__message {
  margin: 0;
  color: var(--foreground);
  font-size: var(--app-text-xs);
  font-weight: 550;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.ui-toast__count {
  margin-left: 0.25rem;
  padding: 0 0.3rem;
  border-radius: var(--radius-component-sm);
  background: var(--foreground-10);
  color: var(--foreground-muted);
  font-size: var(--app-text-2xs);
  font-weight: 600;
}

.ui-toast__detail {
  max-height: 5.5rem;
  margin: 0;
  overflow-y: auto;
  color: var(--foreground-subtle);
  font-family: var(--font-mono);
  font-size: var(--app-text-2xs);
  line-height: 1.5;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.ui-toast__action {
  align-self: flex-start;
}

.ui-toast__progress {
  /* 再往上贴就会被读成文字下划线。 */
  margin-top: 0.15rem;
  overflow: hidden;
  height: 0.1875rem;
  border-radius: var(--radius-component-sm);
  background: var(--foreground-10);
}

.ui-toast__progress-bar {
  display: block;
  width: 0;
  height: 100%;
  border-radius: inherit;
  background: var(--accent);
  transition: width var(--duration-base) var(--ease-standard);
}

/* 无法计算百分比的长任务：来回扫动，表示「在动但不知道还剩多少」。 */
.ui-toast__progress--indeterminate .ui-toast__progress-bar {
  width: 40%;
  animation: ui-toast-sweep 1.4s var(--ease-standard) infinite;
}

@keyframes ui-toast-sweep {
  0% { transform: translateX(-100%); }
  100% { transform: translateX(250%); }
}

.ui-toast__close {
  display: grid;
  width: 1.35rem;
  height: 1.35rem;
  padding: 0;
  border: 0;
  border-radius: var(--radius-component-sm);
  background: transparent;
  color: var(--foreground-subtle);
  cursor: pointer;
  place-items: center;
  transition: color var(--duration-fast) var(--ease-standard),
    background-color var(--duration-fast) var(--ease-standard);
}

.ui-toast__close:hover {
  background: var(--foreground-5);
  color: var(--foreground);
}

.ui-toast__close:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}

.ui-toast-enter-active,
.ui-toast-leave-active {
  transition:
    opacity var(--duration-base) var(--ease-standard),
    transform var(--duration-base) var(--ease-standard);
}

.ui-toast-move {
  transition: transform var(--duration-base) var(--ease-standard);
}

.ui-toast-enter-from {
  opacity: 0;
  transform: translateY(0.5rem) scale(0.98);
}

.ui-toast-leave-to {
  opacity: 0;
  transform: translateX(0.75rem);
}

/* 离场时脱离文档流，剩下的提示才能平滑上移而不是瞬跳。 */
.ui-toast-leave-active {
  position: absolute;
  right: 0;
  left: 0;
}

@media (prefers-reduced-motion: reduce) {
  .ui-toast-enter-active,
  .ui-toast-leave-active,
  .ui-toast-move,
  .ui-toast__progress-bar,
  .ui-toast__close {
    transition: none;
  }

  .ui-toast-enter-from,
  .ui-toast-leave-to {
    transform: none;
  }

  .ui-toast__progress--indeterminate .ui-toast__progress-bar {
    width: 100%;
    animation: none;
  }
}
</style>
