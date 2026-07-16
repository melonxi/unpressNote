<template>
  <div class="obbase-real-eval-view">
    <h1>ObBase Real Pipeline Eval</h1>
    <p>{{ status }}</p>
    <pre v-if="result">{{ result }}</pre>
    <pre v-if="error">{{ error }}</pre>
  </div>
</template>

<script setup>
import { onMounted, ref } from 'vue'
import { useGlobalStore, useNoteStore, useRagStore } from '@/store'
import { runObbaseRealPipelineEval } from '@/eval/obbase-real-pipeline-runner'

const globalStore = useGlobalStore()
const noteStore = useNoteStore()
const ragStore = useRagStore()

const status = ref('booting...')
const result = ref('')
const error = ref('')

onMounted(async () => {
  try {
    const report = await runObbaseRealPipelineEval({
      noteStore,
      ragStore,
      globalStore,
      onStatus: (next) => { status.value = next },
    })
    status.value = 'done'
    result.value = JSON.stringify(report.summary, null, 2)
  } catch (err) {
    status.value = 'failed'
    error.value = err.stack || err.message
    await window.electronAPI.eval.finish({ ok: false, error: err.message || String(err) })
  }
})
</script>

<style scoped>
.obbase-real-eval-view {
  box-sizing: border-box;
  min-height: 100vh;
  padding: 24px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
}

pre {
  white-space: pre-wrap;
}
</style>
