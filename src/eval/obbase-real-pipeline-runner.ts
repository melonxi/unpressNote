import { htmlToJson, markdownToHtml } from '@/utils/editor'
import type { useGlobalStore } from '@/store/globalStore'
import type { useNoteStore } from '@/store/noteStore'
import type { useRagStore, RagRebuildSummary } from '@/store/ragStore'
import {
  buildObbaseMetadataCatalog,
  buildStageRetrievalDiagnostics,
  buildRetrievalDiagnostics,
  computeCoverageFromResults,
  deriveObbaseDeterministicQueries,
  deriveObbaseMetadataCatalogQueries,
  deriveObbaseMetadataPrior,
  deriveObbaseQueryOnlyDeterministicQueries,
  makeImportedTitle,
  renderRealPipelineReportMd,
  rerankCandidatesWithObbaseMetadataPrior,
  summarizeStageDiagnostics,
  summarizeKDiagnostics,
  summarizeRealPipelineRecall,
  type ImportedObbaseNote,
  type MetadataCatalogMatch,
  type ObbaseCorpusNote,
  type ObbaseMetadataPrior,
  type PipelineRecord,
  type RealPipelineReport,
  type RetrievalCandidate,
} from './obbase-real-pipeline-lib'

type NoteStore = ReturnType<typeof useNoteStore>
type RagStore = ReturnType<typeof useRagStore>
type GlobalStore = ReturnType<typeof useGlobalStore>

interface Phase1Record {
  query: string
  sourceRel: string
  answerPoints: string[]
}

interface Phase1Report {
  records: Phase1Record[]
  summary: { fullRate: number } | null
}

interface RagTrace {
  retriever?: unknown
  timings?: unknown
  fusion?: unknown
  hybrid?: { fusion?: unknown }
  rerank?: unknown
  expansion?: unknown
}

interface RagEvaluationResponse {
  results: RetrievalCandidate[]
  stages: Record<string, RetrievalCandidate[]>
  trace: RagTrace | null
}

interface ReusedIndexSummary {
  reusedExistingIndex: true
  refreshedIndexMetadata: boolean
  totalNotes: number
  processedNotes: number
  indexedChunks: number | null
  cachedChunks: number | null
  failedNotes: number
  failures: unknown[]
  currentNoteTitle: string
}

type RebuildSummary = RagRebuildSummary | (RagRebuildSummary & { reusedExistingIndex: true; refreshedIndexMetadata: true }) | ReusedIndexSummary | null

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function asPhase1Report(text: string): Phase1Report {
  const parsed: unknown = JSON.parse(text)
  if (!isRecord(parsed) || !Array.isArray(parsed.records)) {
    throw new Error('phase1 report is missing its records array')
  }
  const records = parsed.records.map((record, index): Phase1Record => {
    if (!isRecord(record) || typeof record.query !== 'string' || typeof record.sourceRel !== 'string' || !Array.isArray(record.answerPoints)) {
      throw new Error(`phase1 report record ${index + 1} is invalid`)
    }
    return {
      query: record.query,
      sourceRel: record.sourceRel,
      answerPoints: record.answerPoints.map(String),
    }
  })
  const summary = isRecord(parsed.summary) && typeof parsed.summary.fullRate === 'number'
    ? { fullRate: parsed.summary.fullRate }
    : null
  return { records, summary }
}

function asRagEvaluationResponse(value: unknown): RagEvaluationResponse {
  if (Array.isArray(value)) return { results: value as RetrievalCandidate[], stages: {}, trace: null }
  if (!isRecord(value)) throw new Error('RAG evaluation returned an invalid response')
  return {
    results: Array.isArray(value.results) ? value.results as RetrievalCandidate[] : [],
    stages: isRecord(value.stages)
      ? Object.fromEntries(Object.entries(value.stages)
        .filter((entry): entry is [string, RetrievalCandidate[]] => Array.isArray(entry[1])))
      : {},
    trace: isRecord(value.trace) ? value.trace as RagTrace : null,
  }
}

function serializeMetadataPrior(prior: ObbaseMetadataPrior | null) {
  if (!prior) return null
  return {
    matches: prior.matches || [],
    usedMatches: prior.usedMatches || [],
    notePriors: [...(prior.notePriors?.values?.() || [])].map((item) => ({
      noteId: item.noteId,
      rel: item.rel,
      confidence: item.confidence,
      rawScore: item.rawScore,
      matchedTokens: item.matchedTokens || [],
      terms: item.terms || [],
      matches: item.matches || [],
    })),
  }
}

function rerankStageCandidatesWithMetadataPrior(
  stages: Record<string, RetrievalCandidate[]>,
  prior: ObbaseMetadataPrior,
): Record<string, RetrievalCandidate[]> {
  return Object.fromEntries(
    Object.entries(stages || {}).map(([stageName, candidates]) => [
      stageName,
      rerankCandidatesWithObbaseMetadataPrior({ candidates: candidates || [], prior }),
    ]),
  )
}

export async function runObbaseRealPipelineEval({
  noteStore,
  ragStore,
  globalStore,
  onStatus = () => {},
}: {
  noteStore: NoteStore
  ragStore: RagStore
  globalStore: GlobalStore
  onStatus?: (next: string) => void
}): Promise<RealPipelineReport> {
  console.log('[obbase-real-eval] runner start')
  const config = await window.electronAPI.eval.getConfig()
  console.log('[obbase-real-eval] config', config)
  const corpus = await window.electronAPI.eval.scanObbaseCorpus()
  console.log('[obbase-real-eval] corpus', corpus.length)
  const phase1 = asPhase1Report(await window.electronAPI.eval.readTextFile(config.phase1ReportPath))
  console.log('[obbase-real-eval] phase1 records', phase1.records?.length)

  let imported: ImportedObbaseNote[] = []
  let rebuild: RebuildSummary = null
  if (config.reuseExistingIndex) {
    onStatus(`reusing isolated stores (${config.userDataDir})`)
    await globalStore.initializeVectorStores()
    console.log('[obbase-real-eval] vector stores initialized from existing index')
    const importedPrefix = makeImportedTitle('')
    const notes = await noteStore.getKnowledgeBaseNotesWithContent()
    imported = notes
      .map((note) => ({
        noteId: String(note.id),
        rel: String(note.title || '').startsWith(importedPrefix)
          ? String(note.title).slice(importedPrefix.length)
          : null,
      }))
      .filter((note): note is ImportedObbaseNote => note.rel !== null)
    if (imported.length === 0) {
      throw new Error('reuse mode found no imported ObBase notes; run without AIDOC_OBBASE_REAL_REUSE_INDEX first')
    }
    if (config.refreshIndexMetadata) {
      onStatus(`refreshing cached rag index metadata for ${imported.length} notes`)
      rebuild = await ragStore.rebuildRagIndex({
        clearFirst: false,
        useCache: true,
        onProgress: (progress) => {
          const message = `refreshing index ${progress.processedNotes}/${progress.totalNotes}: ${progress.currentNoteTitle || ''}`
          onStatus(message)
          console.log(`[obbase-real-eval] ${message}`)
        },
      })
      rebuild = {
        ...rebuild,
        reusedExistingIndex: true,
        refreshedIndexMetadata: true,
      }
      console.log('[obbase-real-eval] refresh summary', rebuild)
    } else {
      rebuild = {
        reusedExistingIndex: true,
        refreshedIndexMetadata: false,
        totalNotes: imported.length,
        processedNotes: imported.length,
        indexedChunks: null,
        cachedChunks: null,
        failedNotes: 0,
        failures: [],
        currentNoteTitle: '',
      }
    }
    console.log('[obbase-real-eval] reused imported notes', imported.length)
  } else {
    onStatus(`resetting isolated stores (${config.userDataDir})`)
    await noteStore.clearAllNotes()
    noteStore.noteContents = {}
    await window.electronAPI.deleteSavedRagIndex()
    globalStore.isVectorStoreInitialized = false
    await window.electronAPI.initializeVectorStores({
      interfaceType: 'transformers',
      model: 'bge-m3',
      dtype: 'q8',
    })
    globalStore.isVectorStoreInitialized = true
    console.log('[obbase-real-eval] vector stores initialized')

    // The normal editor path indexes each membership toggle immediately. That
    // is correct for a user edit, but turns a fixture import into O(notes²)
    // keyword-index rebuilds. Keep the real note writes, then batch the same
    // RagDocument payloads through the production IPC once the corpus exists.
    const originalUpsert = ragStore.updateDocumentInVectorStore
    ragStore.updateDocumentInVectorStore = async () => {}
    try {
      for (const note of corpus) {
        onStatus(`importing ${note.rel}`)
        const title = makeImportedTitle(note.rel)
        const noteId = String(await noteStore.createNote('0', title))
        const tiptapJson = htmlToJson(markdownToHtml(note.rawMarkdown))
        await noteStore.updateNoteInEditor(noteId, 'title', title)
        await noteStore.updateNoteInEditor(noteId, 'content', tiptapJson)
        await noteStore.updateNoteInEditor(noteId, 'is_in_knowledge_base', true)
        imported.push({ noteId, rel: note.rel })
      }
    } finally {
      ragStore.updateDocumentInVectorStore = originalUpsert
    }
    console.log('[obbase-real-eval] imported notes', imported.length)

    onStatus(`batch indexing rag corpus for ${imported.length} notes`)
    const notes = await noteStore.getKnowledgeBaseNotesWithContent()
    const docs = (await Promise.all(notes.map((note) => ragStore.createDocsForNote(note)))).flat()
    const writeResult = await window.electronAPI.addDocumentToVectorStore(docs) as { added?: unknown }
    rebuild = {
      totalNotes: notes.length,
      processedNotes: notes.length,
      indexedChunks: Number(writeResult.added) || docs.length,
      cachedChunks: 0,
      failedNotes: 0,
      failures: [],
      currentNoteTitle: '',
    }
    console.log('[obbase-real-eval] rebuild summary', rebuild)
  }
  const relByNoteId = new Map(imported.map((item) => [item.noteId, item.rel]))
  const usesMetadataCatalog = ['metadata-catalog', 'metadata-prior'].includes(config.deterministicQueryMode)
  const metadataCatalog = usesMetadataCatalog
    ? buildObbaseMetadataCatalog({ corpus: corpus as ObbaseCorpusNote[], imported })
    : null
  if (metadataCatalog) {
    console.log('[obbase-real-eval] metadata catalog', metadataCatalog.stats)
    onStatus(`metadata catalog entries=${metadataCatalog.stats.entryCount}`)
  }
  const diagnosticKValues = [...new Set([
    Number(config.topK || 5),
    ...((Array.isArray(config.diagnosticKValues) ? config.diagnosticKValues : [5, 10, 20])
      .map((value) => Number(value))
      .filter((value) => Number.isInteger(value) && value > 0)),
  ])].sort((a, b) => a - b)
  const retrievalK = Math.max(...diagnosticKValues)
  const stageNames = ['vector', 'keyword', 'hybrid', 'rerank', 'final']

  const records: PipelineRecord[] = []
  for (let i = 0; i < phase1.records.length; i++) {
    const phase1Record = phase1.records[i]
    let metadataCatalogMatches: MetadataCatalogMatch[] = []
    let metadataCatalogUsedMatches: MetadataCatalogMatch[] = []
    let metadataPrior = null
    const queryOrQueries = config.deterministicQueries
      ? (() => {
          if (config.deterministicQueryMode === 'query-only') {
            return deriveObbaseQueryOnlyDeterministicQueries({ query: phase1Record.query })
          }
          if (config.deterministicQueryMode === 'metadata-catalog') {
            const result = deriveObbaseMetadataCatalogQueries({
              query: phase1Record.query,
              catalog: metadataCatalog,
            })
            metadataCatalogMatches = result.matches
            metadataCatalogUsedMatches = result.usedMatches || []
            return result.queries
          }
          if (config.deterministicQueryMode === 'metadata-prior') {
            return phase1Record.query
          }
          return deriveObbaseDeterministicQueries({
            query: phase1Record.query,
            sourceRel: phase1Record.sourceRel,
            answerPoints: phase1Record.answerPoints,
          })
        })()
      : phase1Record.query
    const retrievalQueries = Array.isArray(queryOrQueries) ? queryOrQueries : [queryOrQueries]
    const queryMode = config.deterministicQueries
      ? ` ${config.deterministicQueryMode}Queries=${retrievalQueries.length}`
      : ''
    const message = `retrieving ${i + 1}/${phase1.records.length} k=${retrievalK}${queryMode}: ${phase1Record.query}`
    onStatus(message)
    console.log(`[obbase-real-eval] ${message}`)
    const retrieval = asRagEvaluationResponse(await ragStore.performRAG(
      queryOrQueries,
      retrievalK,
      null,
      { returnTrace: true },
    ))
    if (config.deterministicQueryMode === 'metadata-prior') {
      metadataPrior = deriveObbaseMetadataPrior({
        query: phase1Record.query,
        catalog: metadataCatalog,
      })
      metadataCatalogMatches = metadataPrior.matches || []
      metadataCatalogUsedMatches = metadataPrior.usedMatches || []
    }
    const results: RetrievalCandidate[] = metadataPrior
      ? rerankCandidatesWithObbaseMetadataPrior({
        candidates: retrieval.results || [],
        prior: metadataPrior,
      })
      : retrieval.results || []
    const stages: Record<string, RetrievalCandidate[]> = metadataPrior
      ? rerankStageCandidatesWithMetadataPrior(retrieval.stages || {}, metadataPrior)
      : retrieval.stages || {}
    const diagnostics = buildRetrievalDiagnostics({
      answerPoints: phase1Record.answerPoints,
      results,
      sourceRel: phase1Record.sourceRel,
      relByNoteId,
      kValues: diagnosticKValues,
    })
    const stageDiagnostics = buildStageRetrievalDiagnostics({
      answerPoints: phase1Record.answerPoints,
      stages,
      sourceRel: phase1Record.sourceRel,
      relByNoteId,
      kValues: diagnosticKValues,
    })
    const primaryKey = String(config.topK)
    const coverage = diagnostics.coverageByK[primaryKey]
      || computeCoverageFromResults(phase1Record.answerPoints, results.slice(0, config.topK))
    records.push({
      query: phase1Record.query,
      sourceRel: phase1Record.sourceRel,
      answerPoints: phase1Record.answerPoints,
      cov: coverage.score,
      found: coverage.found,
      missing: coverage.missing,
      retrievalQueries,
      metadataCatalogMatches,
      metadataCatalogUsedMatches,
      metadataPrior: serializeMetadataPrior(metadataPrior),
      topRels: diagnostics.topRelsByK[primaryKey] || [],
      diagnostics,
      stageDiagnostics,
      trace: retrieval.trace ? {
        retriever: retrieval.trace.retriever,
        timings: retrieval.trace.timings,
        fusion: retrieval.trace.hybrid?.fusion || retrieval.trace.fusion || null,
        rerank: retrieval.trace.rerank || null,
        expansion: retrieval.trace.expansion || null,
      } : null,
    })
  }
  console.log('[obbase-real-eval] retrieval records', records.length)

  const summary = summarizeRealPipelineRecall(records, { phase1Summary: phase1.summary })
  const kDiagnostics = summarizeKDiagnostics(records, diagnosticKValues)
  const stageDiagnostics = summarizeStageDiagnostics(records, stageNames, diagnosticKValues)
  const generatedAt = new Date().toISOString()
  const report: RealPipelineReport = {
    generatedAt,
    config: {
      userDataDir: config.userDataDir,
      topK: config.topK,
      diagnosticKValues,
      retrievalK,
      stageNames,
      reuseExistingIndex: config.reuseExistingIndex,
      deterministicQueries: config.deterministicQueries,
      deterministicQueryMode: config.deterministicQueryMode || 'off',
      metadataCatalog: metadataCatalog?.stats || null,
      metadataPrior: config.deterministicQueryMode === 'metadata-prior'
        ? { enabled: true, rerankScope: ['final', ...stageNames] }
        : { enabled: false },
      corpusNotes: corpus.length,
      importedNotes: imported.length,
      phase1ReportPath: config.phase1ReportPath,
      indexCacheMode: 'disabled-for-fresh-eval',
    },
    rebuild,
    summary,
    kDiagnostics,
    stageDiagnostics,
    records,
  }

  await window.electronAPI.eval.writeTextFile(
    config.reportJsonPath,
    `${JSON.stringify(report, null, 2)}\n`,
  )
  await window.electronAPI.eval.writeTextFile(
    config.reportMdPath,
    `${renderRealPipelineReportMd(report)}\n`,
  )
  await window.electronAPI.eval.finish({
    ok: true,
    reportJsonPath: config.reportJsonPath,
    reportMdPath: config.reportMdPath,
  })
  return report
}
