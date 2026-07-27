<template>
  <button
    v-bind="$attrs"
    class="ui-button"
    :class="[`ui-button--${variant}`, `ui-button--${size}`, { 'ui-button--icon': iconOnly }]"
    :type="type"
    :disabled="disabled || loading"
    :aria-busy="loading || undefined"
  >
    <span v-if="loading" class="ui-button__spinner" aria-hidden="true" />
    <slot v-else name="icon" />
    <span v-if="$slots.default" class="ui-button__label"><slot /></span>
  </button>
</template>

<script setup lang="ts">
defineOptions({ inheritAttrs: false })

withDefaults(defineProps<{
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md'
  type?: 'button' | 'submit' | 'reset'
  disabled?: boolean
  loading?: boolean
  iconOnly?: boolean
}>(), {
  variant: 'secondary',
  size: 'sm',
  type: 'button',
  disabled: false,
  loading: false,
  iconOnly: false,
})
</script>

<style scoped>
.ui-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
  height: var(--component-height-sm);
  padding: 0 0.65rem;
  border: 0;
  border-radius: var(--radius-component);
  background: transparent;
  color: var(--foreground);
  font: inherit;
  font-size: var(--app-text-xs);
  font-weight: 550;
  line-height: 1;
  cursor: pointer;
  transition:
    color var(--duration-fast) var(--ease-standard),
    background-color var(--duration-fast) var(--ease-standard),
    box-shadow var(--duration-fast) var(--ease-standard),
    opacity var(--duration-fast) var(--ease-standard);
  gap: 0.4rem;
}

.ui-button:hover:not(:disabled) {
  background: var(--foreground-5);
}

.ui-button:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--ring);
}

.ui-button:disabled {
  cursor: not-allowed;
  opacity: 0.45;
}

.ui-button--md {
  height: var(--component-height);
  padding-inline: 0.8rem;
  font-size: var(--app-text-sm);
}

.ui-button--icon {
  width: var(--component-height-sm);
  padding: 0;
}

.ui-button--md.ui-button--icon {
  width: var(--component-height);
}

.ui-button--secondary {
  background: var(--foreground-5);
  box-shadow: var(--shadow-flat);
}

.ui-button--secondary:hover:not(:disabled) {
  background: var(--foreground-10);
}

.ui-button--primary {
  background: var(--foreground);
  color: var(--background);
}

.ui-button--primary:hover:not(:disabled) {
  background: var(--foreground-90);
}

.ui-button--danger {
  background: color-mix(in oklab, var(--destructive) 12%, var(--background));
  color: var(--destructive-text);
}

.ui-button--danger:hover:not(:disabled) {
  background: color-mix(in oklab, var(--destructive) 18%, var(--background));
}

.ui-button__label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.ui-button__spinner {
  width: 0.8rem;
  height: 0.8rem;
  border: 0.12rem solid currentColor;
  border-right-color: transparent;
  border-radius: 50%;
  animation: ui-button-spin 0.8s linear infinite;
}

@keyframes ui-button-spin {
  to { transform: rotate(1turn); }
}

@media (prefers-reduced-motion: reduce) {
  .ui-button {
    transition: none;
  }

  .ui-button__spinner {
    animation-duration: 1.6s;
  }
}
</style>
