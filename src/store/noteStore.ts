import { defineStore } from 'pinia'
import Dexie, { type Table } from 'dexie'
import { ref, computed, toRaw } from 'vue'
import { toast } from '@/services/feedback'
import type { JSONContent } from '@tiptap/core'
import { useNoteOverviewStore } from './noteOverviewStore'
import { useRagStore } from './ragStore'
import { useGlobalStore } from './globalStore'
import { v4 as uuidv4 } from 'uuid'  // 添加这行导入
import { useSearchStore } from './searchStore'  // 添加这行
import {
  applyStableNodeIdPlan,
  cloneWithFreshStableNodeIds,
  planStableNodeIds,
} from '@/rag/nodes/stableNodeIds'
import {
  buildNodeRecords,
  toNodeCatalogSnapshot,
  type NodeIndexRecord,
} from '@/rag/nodes/nodeIndex'
import type { StableNodeIdPlan } from '@/rag/nodes/stableNodeIds'
import {
  KnowledgeIndexSyncCoordinator,
  createLocalStorageKnowledgeIndexSyncPersistence,
  type KnowledgeIndexSyncStatus,
} from '@/services/knowledgeIndexSync/knowledgeIndexSyncCoordinator'
import {
  applyKnowledgeIndexSyncStatus,
  deriveKnowledgeIndexFreshness,
  loadKnowledgeIndexRevisionMap,
  saveKnowledgeIndexRevisionMap,
  type KnowledgeIndexRevisionMap,
} from '@/services/knowledgeIndexSync/knowledgeIndexRevisionState'

type NoteId = string
export type NoteContent = JSONContent
type StoredNoteContent = NoteContent | string | null
type NoteMigrationStatus = 'applied' | 'rolled_back' | 'reenabled'
type NoteEditableField = 'title' | 'parent_id' | 'is_trash' | 'is_in_knowledge_base' | 'is_favorite' | 'content' | 'All'
type NoteUpdateValue = string | boolean | NoteContent | StoredNote

export interface NoteSource {
  kind: 'web_clip' | 'markdown' | 'html' | 'json' | 'pdf' | 'text' | 'image_ocr'
  importedAt: string
  filename?: string
  url?: string
}

export interface CreateNoteOptions {
  content?: NoteContent
  isInKnowledgeBase?: boolean
  source?: NoteSource
}

interface OriginalNoteState {
  parentId: string
}

export interface NoteTreeItem {
  id: NoteId
  title: string
  created_at: string
  updated_at: string
  parent_id: string | number
  is_trash: boolean
  is_in_knowledge_base: boolean
  is_favorite: boolean
  knowledge_revision?: number
  source?: NoteSource
  _originalState?: OriginalNoteState
}

interface StoredNote extends NoteTreeItem {
  content: StoredNoteContent
}

export interface TreeNote extends NoteTreeItem {
  children?: TreeNote[]
}

type NoteTreeMap = Record<NoteId, NoteTreeItem>
type NoteContentMap = Record<NoteId, NoteContent | null | undefined>

type StoredNodeIndexRecord = Omit<NodeIndexRecord, 'isInKnowledgeBase' | 'isTrash'> & {
  taskCheckedIndex: 'checked' | 'unchecked' | 'not_task'
  isInKnowledgeBase: 0 | 1
  isTrash: 0 | 1
}

interface NodeIdMigrationRecord {
  id?: number
  schemaVersion: number
  kind: string
  noteId: NoteId
  status: NoteMigrationStatus
  createdAt: string
  appliedAt?: string
  rolledBackAt?: string
  reenabledAt?: string
  beforeUpdatedAt: string | null
  afterUpdatedAt: string
  backupContent: StoredNoteContent
  missingCount: number
  duplicateCount: number
}

interface NotesDatabase extends Dexie {
  notes: Table<StoredNote, NoteId>
  nodeIndex: Table<StoredNodeIndexRecord, string>
  nodeIdMigrations: Table<NodeIdMigrationRecord, number>
}

interface PersistContentOptions {
  timestamp?: string
  migrationPlan?: StableNodeIdPlan | null
  backupContent?: StoredNoteContent | null
  knowledgeRevision?: number
}

interface StableNodeMigrationSummary {
  scanned: number
  migrated: number
  indexed: number
  skippedRolledBack: number
  failed: Array<{ noteId: NoteId; message: string }>
}

function isJsonContent(value: unknown): value is NoteContent {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function toPublicNodeIndexRecord(record: StoredNodeIndexRecord): NodeIndexRecord {
  const { taskCheckedIndex: _taskCheckedIndex, isInKnowledgeBase, isTrash, ...nodeRecord } = record
  return {
    ...nodeRecord,
    isInKnowledgeBase: isInKnowledgeBase === 1,
    isTrash: isTrash === 1,
  }
}

function getMigrationId(migration: NodeIdMigrationRecord): number {
  if (migration.id === undefined) {
    throw new Error(`稳定节点迁移记录缺少数据库 ID：${migration.noteId}`)
  }
  return migration.id
}

function normalizeKnowledgeRevision(value: unknown): number {
  const revision = Number(value)
  return Number.isSafeInteger(revision) && revision > 0 ? revision : 1
}

const db = new Dexie('NotesDB') as NotesDatabase
db.version(2).stores({
  notes: '++id, title, content, created_at, updated_at, parent_id, is_trash, is_in_knowledge_base, is_favorite',
})
db.version(3).stores({
  notes: '++id, title, content, created_at, updated_at, parent_id, is_trash, is_in_knowledge_base, is_favorite',
  // NodeIndex is derived data and can always be rebuilt. Migrations retain the
  // exact pre-write document so a failed stable-id rollout is recoverable.
  nodeIndex: '&key,noteId,nodeId,nodeType,taskCheckedIndex,isInKnowledgeBase,isTrash,updatedAt',
  nodeIdMigrations: '++id,noteId,status,createdAt,appliedAt',
})

const NOTE_TREE_KEY = 'note-tree-structure'

export const useNoteStore = defineStore('notes', () => {
  const ragStore = useRagStore()
  const noteOverviewStore = useNoteOverviewStore()
  const globalStore = useGlobalStore()
  const searchStore = useSearchStore()

  const noteTreeMap = ref<NoteTreeMap>({})
  const noteContents = ref<NoteContentMap>({})  // 保留这个，但初始化时不会填充所有内容
  const openNotes = ref<NoteTreeItem[]>([])
  const selectedNotes = ref<NoteId[]>([])
  const processingNotes = ref(new Set<NoteId>())
  const knowledgeIndexSyncStatus = ref<Record<NoteId, KnowledgeIndexSyncStatus>>({})
  const knowledgeIndexRevisions = ref<KnowledgeIndexRevisionMap>(
    loadKnowledgeIndexRevisionMap(localStorage),
  )
  // A rollback is a persistent per-note opt-out, not a one-shot content edit.
  // This in-memory mirror lets the editor extension honor the IndexedDB state
  // synchronously while all writes still use the database as authority.
  const stableNodeIdSuppressedNotes = new Set<NoteId>()

  const currentNoteId = ref<NoteId | null>(null)
  const isInitialized = ref(false)
  const isSelectionMode = ref(false)
  const knowledgeIndexSync = new KnowledgeIndexSyncCoordinator({
    resolveOperation: (noteId) => {
      const note = noteTreeMap.value[noteId]
      return note?.is_in_knowledge_base && !note.is_trash ? 'upsert' : 'remove'
    },
    getSourceRevision: (noteId) => {
      const note = noteTreeMap.value[noteId]
      return note ? String(normalizeKnowledgeRevision(note.knowledge_revision)) : null
    },
    upsert: (noteId) => ragStore.updateDocumentInVectorStore(noteId),
    remove: (noteId) => ragStore.removeDocumentFromVectorStore(noteId),
    persistence: createLocalStorageKnowledgeIndexSyncPersistence(localStorage),
    onStatus: (status) => {
      knowledgeIndexSyncStatus.value = {
        ...knowledgeIndexSyncStatus.value,
        [status.noteId]: status,
      }
      knowledgeIndexRevisions.value = {
        ...knowledgeIndexRevisions.value,
        [status.noteId]: applyKnowledgeIndexSyncStatus(
          knowledgeIndexRevisions.value[status.noteId],
          status,
        ),
      }
      saveKnowledgeIndexRevisionMap(localStorage, knowledgeIndexRevisions.value)
      const isProcessing = (
        status.phase === 'pending'
        || status.phase === 'indexing'
        || status.phase === 'removing'
      )
      if (isProcessing) processingNotes.value.add(status.noteId)
      else processingNotes.value.delete(status.noteId)
    },
  })
  const currentNote = computed(() => {
    if (!currentNoteId.value) return null
    return noteTreeMap.value[currentNoteId.value] || null
  })

  const rootNotes = computed(() => {
    return Object.values(noteTreeMap.value).filter(note => String(note.parent_id) === '0' && !note.is_trash)
  })

  // Add a new computed property for trash notes
  const trashNotes = computed(() => {
    return Object.values(noteTreeMap.value).filter(note => note.is_trash)
  })

  const favoriteNotes = computed(() => {
    return Object.values(noteTreeMap.value).filter(note => note.is_favorite && !note.is_trash)
  })


  const treeData = computed(() => {
    const allNotes = Object.values(noteTreeMap.value);
    const rootNotes: TreeNote[] = [];
    const childrenMap = new Map<string | number, TreeNote[]>();

    // 只处理非垃圾箱的笔记
    allNotes.forEach(note => {
      if (!note.is_trash) {
        if (String(note.parent_id) === '0') {  // 确保使用字符串 '0'
          rootNotes.push({ ...note });
        } else {
          if (!childrenMap.has(note.parent_id)) {
            childrenMap.set(note.parent_id, []);
          }
          childrenMap.get(note.parent_id)!.push({ ...note });
        }
      }
    });

    // 递归构建树结构
    function addChildren(node: TreeNote): TreeNote {
      const children = childrenMap.get(node.id) || [];
      return {
        ...node,
        children: children.map(child => addChildren(child))
      };
    }

    return rootNotes.map(note => addChildren(note));
  });

  async function initializeNoteTree(): Promise<void> {

    try {
      //noteTreeMap.value = {}
      //noteContents.value = {} 
      //openNotes.value = []
      //selectedNotes.value = []
    
      //currentNoteId.value = null
      //isInitialized.value = false
      //isSelectionMode.value = false
      
      const treeStructure = localStorage.getItem(NOTE_TREE_KEY)
      if (treeStructure) {
        noteTreeMap.value = JSON.parse(treeStructure) as NoteTreeMap
        for (const note of Object.values(noteTreeMap.value)) {
          note.knowledge_revision = normalizeKnowledgeRevision(note.knowledge_revision)
        }
        saveNoteTreeToLocalStorage()
      } else {
        await loadNotesFromDB()
      }
    } catch (error) {
      console.error('Error loading note tree, loading from database...', error)
    }
    // This is an idempotent, per-note transaction. Existing notes are backed
    // up before node ids are added; the index is derived in the same commit.
    try {
      await refreshStableNodeIdSuppression()
      await migrateStableNodeIdsAndNodeIndex()
    } catch (error) {
      console.error('Failed to initialize stable node ids:', error)
    }
    isInitialized.value = true
    void reconcileKnowledgeIndex().catch((error) => {
      console.error('Failed to reconcile the knowledge index:', error)
    })
  }

  function scheduleKnowledgeIndexSync(noteId: NoteId, reason: string): void {
    knowledgeIndexSync.schedule(noteId, reason)
  }

  async function syncKnowledgeIndexNow(noteId: NoteId, reason = 'manual'): Promise<void> {
    await knowledgeIndexSync.syncNow(noteId, reason)
  }

  function getKnowledgeIndexFreshness(noteId: NoteId) {
    const note = noteTreeMap.value[noteId]
    return deriveKnowledgeIndexFreshness(
      note?.knowledge_revision,
      knowledgeIndexRevisions.value[noteId],
    )
  }

  async function reconcileKnowledgeIndex(): Promise<void> {
    await knowledgeIndexSync.resumePending()
    const activeKnowledgeNotes = Object.values(noteTreeMap.value)
      .filter((note) => note.is_in_knowledge_base && !note.is_trash)
    for (const note of activeKnowledgeNotes) {
      try {
        await syncKnowledgeIndexNow(note.id, 'startup-reconcile')
      } catch (error) {
        console.error(`Failed to reconcile knowledge note ${note.id}:`, error)
      }
    }
  }

  function parseStoredContent(content: StoredNoteContent | undefined): NoteContent {
    if (!content) return createEmptyContent()
    const parsed: unknown = typeof content === 'string' ? JSON.parse(content) : content
    if (!isJsonContent(parsed)) return createEmptyContent()
    return restoreTableAttributes(parsed)
  }

  function prepareStableContent(content: NoteContent): { content: NoteContent; plan: StableNodeIdPlan } {
    const plan = planStableNodeIds(content)
    return {
      content: plan.requiresMigration ? applyStableNodeIdPlan(content, plan) : content,
      plan,
    }
  }

  function stripStableNodeIds(content: NoteContent): NoteContent {
    const cloned = structuredClone(content)
    const visit = (node: JSONContent): void => {
      if (node.attrs && Object.prototype.hasOwnProperty.call(node.attrs, 'nodeId')) {
        delete node.attrs.nodeId
      }
      for (const child of Array.isArray(node.content) ? node.content : []) visit(child)
    }
    visit(cloned)
    return cloned
  }

  async function latestStableNodeMigration(noteId: NoteId): Promise<NodeIdMigrationRecord | null> {
    const records = await db.nodeIdMigrations.where('noteId').equals(noteId).toArray()
    return records.sort((a, b) => Number(b.id || 0) - Number(a.id || 0))[0] || null
  }

  async function refreshStableNodeIdSuppression(): Promise<void> {
    stableNodeIdSuppressedNotes.clear()
    const records = await db.nodeIdMigrations.toArray()
    const latestByNote = new Map<NoteId, NodeIdMigrationRecord>()
    for (const record of records) {
      const previous = latestByNote.get(record.noteId)
      if (!previous || Number(record.id || 0) > Number(previous.id || 0)) {
        latestByNote.set(record.noteId, record)
      }
    }
    for (const [noteId, record] of latestByNote) {
      if (record.status === 'rolled_back') stableNodeIdSuppressedNotes.add(noteId)
    }
  }

  function isStableNodeIdMigrationSuppressed(noteId: NoteId): boolean {
    return stableNodeIdSuppressedNotes.has(noteId)
  }

  function buildIndexRecords(
    note: NoteTreeItem,
    content: NoteContent,
    updatedAt = note.updated_at,
  ): NodeIndexRecord[] {
    return buildNodeRecords({
      noteId: note.id,
      document: content,
      noteTitle: note.title,
      updatedAt,
      isInKnowledgeBase: Boolean(note.is_in_knowledge_base),
      isTrash: Boolean(note.is_trash),
    })
  }

  async function replaceNodeIndexInTransaction(
    note: NoteTreeItem,
    content: NoteContent,
    updatedAt = note.updated_at,
  ): Promise<NodeIndexRecord[]> {
    const records = buildIndexRecords(note, content, updatedAt)
    const persistentRecords: StoredNodeIndexRecord[] = records.map((record) => ({
      ...record,
      // IndexedDB keys cannot be boolean. Keep the public taskChecked boolean
      // for consumers, and use separate scalar keys only for DB indexing.
      taskCheckedIndex: record.taskChecked === true
        ? 'checked'
        : record.taskChecked === false
          ? 'unchecked'
          : 'not_task',
      isInKnowledgeBase: record.isInKnowledgeBase ? 1 : 0,
      isTrash: record.isTrash ? 1 : 0,
    }))
    await db.nodeIndex.where('noteId').equals(note.id).delete()
    if (persistentRecords.length) await db.nodeIndex.bulkPut(persistentRecords)
    return records
  }

  async function persistContentAndNodeIndex(
    note: StoredNote,
    content: NoteContent,
    {
    timestamp = new Date().toISOString(),
    migrationPlan = null,
    backupContent = null,
    knowledgeRevision = normalizeKnowledgeRevision(note.knowledge_revision),
    }: PersistContentOptions = {},
  ): Promise<{ content: NoteContent; updatedAt: string }> {
    const storedContent = processTableAttributes(content)
    const updatedNote = {
      ...note,
      content: storedContent,
      updated_at: timestamp,
      knowledge_revision: knowledgeRevision,
    }
    await db.transaction('rw', db.notes, db.nodeIndex, db.nodeIdMigrations, async () => {
      await db.notes.put(updatedNote)
      await replaceNodeIndexInTransaction(updatedNote, content, timestamp)
      if (migrationPlan?.requiresMigration) {
        await db.nodeIdMigrations.add({
          schemaVersion: 1,
          kind: 'stable-node-id-v1',
          noteId: note.id,
          status: 'applied',
          createdAt: timestamp,
          appliedAt: timestamp,
          beforeUpdatedAt: note.updated_at || null,
          afterUpdatedAt: timestamp,
          backupContent: structuredClone(backupContent ?? note.content),
          missingCount: migrationPlan.missing.length,
          duplicateCount: migrationPlan.duplicates.length,
        })
      }
    })
    return { content, updatedAt: timestamp }
  }

  async function syncNodeIndexForNote(noteId: NoteId): Promise<NodeIndexRecord[]> {
    const note = await db.notes.get(noteId)
    if (!note) {
      await db.nodeIndex.where('noteId').equals(noteId).delete()
      return []
    }
    const sourceContent = parseStoredContent(note.content)
    if (isStableNodeIdMigrationSuppressed(noteId)) {
      const strippedContent = stripStableNodeIds(sourceContent)
      await db.transaction('rw', db.notes, db.nodeIndex, async () => {
        if (JSON.stringify(strippedContent) !== JSON.stringify(sourceContent)) {
          await db.notes.update(noteId, { content: processTableAttributes(strippedContent) })
        }
        await replaceNodeIndexInTransaction(note, strippedContent, note.updated_at)
      })
      if (noteContents.value[noteId]) noteContents.value[noteId] = strippedContent
      return []
    }
    const prepared = prepareStableContent(sourceContent)
    if (prepared.plan.requiresMigration) {
      const result = await persistContentAndNodeIndex(note, prepared.content, {
        migrationPlan: prepared.plan,
        backupContent: note.content,
      })
      if (noteTreeMap.value[noteId]) noteTreeMap.value[noteId].updated_at = result.updatedAt
      if (noteContents.value[noteId]) noteContents.value[noteId] = result.content
      return buildIndexRecords({ ...note, updated_at: result.updatedAt }, result.content, result.updatedAt)
    }
    await db.transaction('rw', db.nodeIndex, async () => {
      await replaceNodeIndexInTransaction(note, prepared.content, note.updated_at)
    })
    return buildIndexRecords(note, prepared.content)
  }

  async function migrateStableNodeIdsAndNodeIndex(): Promise<StableNodeMigrationSummary> {
    const notes = await db.notes.toArray()
    const summary: StableNodeMigrationSummary = {
      scanned: notes.length,
      migrated: 0,
      indexed: 0,
      skippedRolledBack: 0,
      failed: [],
    }
    for (const note of notes) {
      try {
        const sourceContent = parseStoredContent(note.content)
        if (isStableNodeIdMigrationSuppressed(note.id)) {
          await syncNodeIndexForNote(note.id)
          summary.skippedRolledBack += 1
          continue
        }
        const prepared = prepareStableContent(sourceContent)
        if (prepared.plan.requiresMigration) {
          const result = await persistContentAndNodeIndex(note, prepared.content, {
            migrationPlan: prepared.plan,
            backupContent: note.content,
          })
          if (noteTreeMap.value[note.id]) noteTreeMap.value[note.id].updated_at = result.updatedAt
          if (noteContents.value[note.id]) noteContents.value[note.id] = result.content
          summary.migrated += 1
        } else {
          await db.transaction('rw', db.nodeIndex, async () => {
            await replaceNodeIndexInTransaction(note, sourceContent)
          })
        }
        summary.indexed += 1
      } catch (error) {
        summary.failed.push({ noteId: note.id, message: getErrorMessage(error) })
      }
    }
    if (summary.migrated) saveNoteTreeToLocalStorage()
    return summary
  }

  async function getKnowledgeNodeIndexSnapshot(): Promise<ReturnType<typeof toNodeCatalogSnapshot>> {
    const records = await db.nodeIndex
      .where('isInKnowledgeBase')
      .equals(1)
      .toArray()
    return toNodeCatalogSnapshot(
      records
        .filter((record) => record.isTrash !== 1)
        .map(toPublicNodeIndexRecord),
    )
  }

  async function rollbackStableNodeIdMigration(migrationId: number): Promise<void> {
    const migration = await db.nodeIdMigrations.get(migrationId)
    if (!migration || migration.status !== 'applied') {
      throw new Error('Stable node-id migration record is not available for rollback')
    }
    const note = await db.notes.get(migration.noteId)
    if (!note || note.updated_at !== migration.afterUpdatedAt) {
      throw new Error('The note changed after migration and cannot be rolled back safely')
    }
    const content = parseStoredContent(migration.backupContent)
    await db.transaction('rw', db.notes, db.nodeIndex, db.nodeIdMigrations, async () => {
      await db.notes.update(note.id, {
        content: processTableAttributes(content),
        updated_at: migration.beforeUpdatedAt || note.updated_at,
      })
      await replaceNodeIndexInTransaction({ ...note, updated_at: migration.beforeUpdatedAt || note.updated_at }, content)
      await db.nodeIdMigrations.update(migrationId, {
        status: 'rolled_back',
        rolledBackAt: new Date().toISOString(),
      })
    })
    if (noteContents.value[note.id]) noteContents.value[note.id] = content
    if (noteTreeMap.value[note.id]) noteTreeMap.value[note.id].updated_at = migration.beforeUpdatedAt || note.updated_at
    stableNodeIdSuppressedNotes.add(note.id)
    saveNoteTreeToLocalStorage()
  }

  async function reenableStableNodeIds(noteId: NoteId): Promise<NodeIndexRecord[]> {
    const latest = await latestStableNodeMigration(noteId)
    if (latest?.status === 'rolled_back') {
      await db.nodeIdMigrations.update(getMigrationId(latest), {
        status: 'reenabled',
        reenabledAt: new Date().toISOString(),
      })
    }
    stableNodeIdSuppressedNotes.delete(noteId)
    const records = await syncNodeIndexForNote(noteId)
    saveNoteTreeToLocalStorage()
    return records
  }

  async function loadNotesFromDB(): Promise<void> {
    try {
      const notes = await db.notes.toArray()
      const treeMap: NoteTreeMap = {}
      notes.forEach(note => {
        const { content: _content, ...noteWithoutContent } = note
        treeMap[note.id] = { 
          ...noteWithoutContent, 
          is_trash: note.is_trash || false,
          is_in_knowledge_base: note.is_in_knowledge_base || false,
          is_favorite: note.is_favorite || false,
          knowledge_revision: normalizeKnowledgeRevision(note.knowledge_revision),
        }
      })
      noteTreeMap.value = treeMap
      saveNoteTreeToLocalStorage()
    } catch (error) {
      console.error('Failed to fetch notes:', error)
      toast.error('从数据库读取笔记失败')
    }
  }

  // 功能：将内存中的noteTreeMap保存到localStorage
  // 步骤：
  // 1. 将noteTreeMap深拷贝到plainNoteTreeMap
  // 2. 将plainNoteTreeMap转换为JSON字符串
  // 3. 将JSON字符串保存到localStorage中
  function saveNoteTreeToLocalStorage() {
    try {
      const plainNoteTreeMap = JSON.parse(JSON.stringify(noteTreeMap.value))
      localStorage.setItem(NOTE_TREE_KEY, JSON.stringify(plainNoteTreeMap))
    } catch (error) {
      console.error('Failed to save note tree to local storage:', error)
      toast.error('写入本地存储失败')
    }
  }
  

  // 功能：将内存中的noteTreeMap同步到本地的dexie数据库
  // 步骤：
  // 1. 将noteTreeMap转换为数组notesToSync
  // 2. 遍历notesToSync，根据id判断是否存在，如果存在则更新，不存在则添加
  // 3. 删除数据库中不存在于noteTreeMap中的笔记
  async function syncNotesToDatabase(): Promise<void> {
    try {
      const notesToSync = Object.values(noteTreeMap.value).map(note => {
        // 创建一个新的对象，只包含需要存储的字段
        const sourceContent = toRaw(noteContents.value[note.id])
        const content = sourceContent ? prepareStableContent(sourceContent).content : null
        const noteForDB: StoredNote = {
          id: note.id,
          title: note.title,
          created_at: note.created_at,
          updated_at: note.updated_at,
          parent_id: note.parent_id,
          is_trash: Boolean(note.is_trash),
          is_in_knowledge_base: Boolean(note.is_in_knowledge_base),
          is_favorite: Boolean(note.is_favorite),
          knowledge_revision: normalizeKnowledgeRevision(note.knowledge_revision),
          // 确保内容格式正确
          content
        }
        return noteForDB
      })

      await db.transaction('rw', db.notes, db.nodeIndex, async () => {
        const existingIds = await db.notes.toCollection().primaryKeys()
        const existingIdSet = new Set(existingIds)

        for (const note of notesToSync) {
          if (existingIdSet.has(note.id)) {
            // 更新现有笔记时，保留现有内容（如果新内容不存在）
            const existingNote = await db.notes.get(note.id)
            const updatedNote = {
              ...note,
              content: note.content || existingNote?.content || createEmptyContent()
            }
            await db.notes.update(note.id, updatedNote)
          } else {
            await db.notes.add(note)
          }
          existingIdSet.delete(note.id)
        }

        // 删除不存在的笔记
        for (const idToDelete of existingIdSet) {
          await db.notes.delete(idToDelete)
          await db.nodeIndex.where('noteId').equals(idToDelete).delete()
        }
      })
      // Tree operations can change trash/knowledge-base membership without
      // touching document content, so refresh the derived records afterwards.
      for (const note of notesToSync) await syncNodeIndexForNote(note.id)
    } catch (error) {
      console.error('Failed to sync notes to database:', error)
      toast.error('同步笔记到数据库失败')
      throw error
    }
  }

  // 功能：将内存中的单个笔记noteTreeMap的指定字段或完整笔记结构同步到本地的localStorage
  // 步骤：
  // 1. 从localStorage中获取noteTreeMap
  // 2. 更新noteTreeMap中指定笔记的指定字段或完整笔记结构
  // 3. 将更新后的noteTreeMap保存到localStorage中
  // 注意：由于保存笔记树的localStorage的结构只有一个键值对，所以更新时需要遍历整个noteTreeMap
  function updateNoteToLocalStorage(
    noteId: NoteId,
    field: NoteEditableField,
    updatedData: NoteUpdateValue,
    timestamp: string,
  ): void {
    const storedTreeMap = JSON.parse(localStorage.getItem(NOTE_TREE_KEY) || '{}') as NoteTreeMap
    if (storedTreeMap[noteId]) {
      if (field === 'All') {
        const { content: _content, ...updatedDataWithoutContent } = updatedData as StoredNote
        storedTreeMap[noteId] = {
          ...storedTreeMap[noteId],
          ...updatedDataWithoutContent,
          updated_at: timestamp
        }
      } else if (field === 'content') {
        storedTreeMap[noteId].updated_at = timestamp
      } else {
        updateTreeNoteField(storedTreeMap[noteId], field, updatedData)
        storedTreeMap[noteId].updated_at = timestamp
      }
      storedTreeMap[noteId].knowledge_revision = normalizeKnowledgeRevision(
        noteTreeMap.value[noteId]?.knowledge_revision,
      )
      localStorage.setItem(NOTE_TREE_KEY, JSON.stringify(storedTreeMap))
    }
  }
  

  // 功能：将内存中的单个笔记noteTreeMap的指定字段或完整笔记同步到本地的dexie数据库
  // 步骤：
  // 1. 数据库中获取指定笔记
  // 2. 更新指定字或完整笔记
  // 3. 更新updated_at
  // 4. 更新数据库
  async function updateNoteToDatabase(
    noteId: NoteId,
    field: NoteEditableField,
    updatedData: NoteUpdateValue,
    timestamp: string,
    { migrationPlan = null }: { migrationPlan?: StableNodeIdPlan | null } = {},
  ): Promise<NoteUpdateValue | undefined> {
    try {
      const note = await db.notes.get(noteId)
      
      if (note) {
        let updatedNote = { ...note }
        
        if (field === 'All') {
          // 处理表格的 colwidth 数组
          const fullNote = updatedData as StoredNote
          const fullContent = isStableNodeIdMigrationSuppressed(noteId)
            ? stripStableNodeIds(parseStoredContent(fullNote.content))
            : parseStoredContent(fullNote.content)
          const processedContent = processTableAttributes(fullContent)
          updatedNote = {
            ...fullNote,
            content: processedContent,
            updated_at: timestamp,
            knowledge_revision: normalizeKnowledgeRevision(
              noteTreeMap.value[noteId]?.knowledge_revision,
            ),
          }
        } else if (field === 'content') {
          await persistContentAndNodeIndex(note, updatedData as NoteContent, {
            timestamp,
            migrationPlan,
            backupContent: note.content,
            knowledgeRevision: normalizeKnowledgeRevision(
              noteTreeMap.value[noteId]?.knowledge_revision,
            ),
          })
          return updatedData
        } else {
          updateTreeNoteField(updatedNote, field, updatedData)
          updatedNote.updated_at = timestamp
          updatedNote.knowledge_revision = normalizeKnowledgeRevision(
            noteTreeMap.value[noteId]?.knowledge_revision,
          )
        }
        await db.notes.update(noteId, updatedNote)
        await syncNodeIndexForNote(noteId)
        return updatedData
      }
    } catch (error) {
      console.error('更新数据库失败，详细信息：', error)
      toast.error('保存笔记到数据库失败')
      throw error
    }
  }

  // 新增：处理表格属性的辅助函数
  function processTableAttributes(content: NoteContent): NoteContent {
    
    const processNode = (node: JSONContent): JSONContent => {
      if (node.type === 'table') {
        // 如果存在 colwidth 属性且是数组，转换为字符串
        if (node.attrs && Array.isArray(node.attrs.colwidth)) {
          node.attrs.colwidth = JSON.stringify(node.attrs.colwidth)
        }
      }
      
      // 递归处理子节点
      if (node.content) {
        node.content = node.content.map(processNode)
      }
      
      return node
    }

    return processNode(JSON.parse(JSON.stringify(content)) as JSONContent)
  }

  function updateTreeNoteField(
    note: NoteTreeItem,
    field: Exclude<NoteEditableField, 'content' | 'All'>,
    updatedData: NoteUpdateValue,
  ): void {
    switch (field) {
      case 'title':
        note.title = String(updatedData).trim()
        break
      case 'parent_id':
        note.parent_id = String(updatedData)
        break
      case 'is_trash':
        note.is_trash = Boolean(updatedData)
        break
      case 'is_in_knowledge_base':
        note.is_in_knowledge_base = Boolean(updatedData)
        break
      case 'is_favorite':
        note.is_favorite = Boolean(updatedData)
        break
    }
  }

  // 实时增量更新笔记系统
  // 首先更新内存数据noteTreeMap，然后更新本地存储，最后更新数据库
  // 注意：增量更新不会更新noteTreeMap的children，只会更新noteTreeMap本
  async function updateNoteInEditor(
    noteId: NoteId,
    field: NoteEditableField,
    updatedData: NoteUpdateValue,
  ): Promise<void> {
    try {
      const note = noteTreeMap.value[noteId]
      if (note) {
        const newTimestamp = new Date().toISOString()
        const knowledgeSourceChanged = field === 'content' || field === 'title' || field === 'All'
        const nextKnowledgeRevision = knowledgeSourceChanged
          ? normalizeKnowledgeRevision(note.knowledge_revision) + 1
          : normalizeKnowledgeRevision(note.knowledge_revision)
        
        let dataToPersist: NoteUpdateValue = updatedData
        let migrationPlan: StableNodeIdPlan | null = null
        if (field === 'content') {
          const noteContent = updatedData as NoteContent
          if (isStableNodeIdMigrationSuppressed(noteId)) {
            dataToPersist = stripStableNodeIds(noteContent)
          } else {
            const prepared = prepareStableContent(noteContent)
            dataToPersist = prepared.content
            migrationPlan = prepared.plan
          }
          // Update content and timestamp in memory
          noteContents.value[noteId] = dataToPersist as NoteContent
          note.updated_at = newTimestamp
        } else {
          const oldTitle = note.title
          if (field === 'All') {
            const replacement = updatedData as StoredNote
            Object.assign(note, replacement)
          } else {
            updateTreeNoteField(note, field, updatedData)
          }
          note.updated_at = newTimestamp

          if (field === 'title' && oldTitle !== note.title) {
            noteTreeMap.value = { ...noteTreeMap.value }
          }
        }
        note.knowledge_revision = nextKnowledgeRevision

        // Always pass the new timestamp to storage updates
        updateNoteToLocalStorage(noteId, field, dataToPersist, newTimestamp)
        await updateNoteToDatabase(noteId, field, dataToPersist, newTimestamp, { migrationPlan })

        const currentState = noteTreeMap.value[noteId]
        if (
          (field === 'content' || field === 'title')
          && currentState?.is_in_knowledge_base
          && !currentState.is_trash
        ) {
          scheduleKnowledgeIndexSync(noteId, field)
        } else if (
          field === 'All'
          || field === 'is_in_knowledge_base'
          || field === 'is_trash'
        ) {
          await syncKnowledgeIndexNow(noteId, field)
        }
      }
    } catch (error) {
      console.error('更新笔记失败：', error)
      throw error
    }
  }

  function createEmptyContent(): NoteContent {
    const emptyContent = {
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: []
      }]
    }
    return emptyContent
  }

  // 创建新笔记
  async function createNote(parentId: NoteId | null = null, title = 'New Note', options: CreateNoteOptions = {}): Promise<NoteId> {
    try {
      const timestamp = new Date().toISOString();
      const newNote: NoteTreeItem = {
        id: uuidv4(),
        title: title,
        parent_id: parentId || '0',
        created_at: timestamp,
        updated_at: timestamp,
        is_trash: false,
        is_in_knowledge_base: options.isInKnowledgeBase === true,
        is_favorite: false,
        knowledge_revision: 1,
        ...(options.source ? { source: options.source } : {}),
      };

      const content = prepareStableContent(options.content || createEmptyContent()).content;

      // 更新内存中的数据结构
      noteTreeMap.value[newNote.id] = newNote;
      noteContents.value[newNote.id] = content;

      // 存储到数据库
      const noteForDB: StoredNote = {
        ...newNote,
        content
      };

      await db.transaction('rw', db.notes, db.nodeIndex, async () => {
        await db.notes.add(noteForDB);
        await replaceNodeIndexInTransaction(noteForDB, content, timestamp)
      });

      // 更新 localStorage（移除 children）
      const storedTreeMap = JSON.parse(localStorage.getItem(NOTE_TREE_KEY) || '{}') as NoteTreeMap;
      storedTreeMap[newNote.id] = newNote;
      localStorage.setItem(NOTE_TREE_KEY, JSON.stringify(storedTreeMap));

      if (newNote.is_in_knowledge_base) {
        await syncKnowledgeIndexNow(newNote.id, 'is_in_knowledge_base')
      }

      return newNote.id;
    } catch (error) {
      console.error('Failed to create note:', error);
      toast.error('创建笔记失败');
      throw error;
    }
  }



  async function openNote(note: NoteTreeItem): Promise<void> {
    if (!note || !note.id) return

    // 若该笔记尚未打开：加载内容并新建 tab
    if (!openNotes.value.some(n => n.id === note.id)) {
      // 1. 首先加载笔记内容
      if (!noteContents.value[note.id]) {
        noteContents.value[note.id] = await getNoteContent(note.id)
      }
      // 2. 内容加载完成后，再新增 tab
      openNotes.value.push({ ...note })
    }

    // 无论是新开还是已打开，都要切到该笔记的 tab（修复：已打开时点链接无法跳转）
    setCurrentNote(note.id)
  }

  //打开笔记从id
  async function openNoteById(noteId: NoteId): Promise<void> {
    const note = noteTreeMap.value[noteId]
    if (note) {
      openNote(note)
    }
  }



  async function deleteNote(noteId: NoteId, _deleteChildren = true): Promise<void> {
    try {
      const noteToDelete = noteTreeMap.value[noteId];
      if (!noteToDelete) {
        return;
      }

      if (noteToDelete.is_trash) {
        // 从搜索索引中移除
        await searchStore.handleNoteUpdate(noteId, 'title', '')
        await searchStore.handleNoteUpdate(noteId, 'content', '')
        
        // Permanently delete the note
        delete noteTreeMap.value[noteId];
        noteContents.value[noteId] = null
        // Delete associated noteOverview
        await noteOverviewStore.deleteNoteOverview(noteId)

        // Delete from the RAG index through the durable lifecycle coordinator.
        await syncKnowledgeIndexNow(noteId, 'permanent-delete')

        // Delete from noteVector store
        await window.electronAPI.removeNoteFromVectorStore(noteId)
      } else {
        // Move to trash instead of deleting
        await moveNoteToTrashWithoutChildren(noteId);
        return;
      }
      noteTreeMap.value = { ...noteTreeMap.value };
      
      await new Promise<void>(resolve => setTimeout(resolve, 0));
      
      saveNoteTreeToLocalStorage()
      await syncNotesToDatabase()
      closeNote(noteId);
    } catch (error) {
      console.error(`删除笔记失败，ID: ${noteId}，错误:`, error);
      if (typeof document !== 'undefined') {
        toast.error('删除笔记失败')
      }
    }
  }

  function closeNote(noteId: NoteId): void {
    openNotes.value = openNotes.value.filter(n => n.id !== noteId)
    if (currentNoteId.value === noteId) {
      const nextNote = openNotes.value[0]
      globalStore.removeCursorPosition(noteId)
      setCurrentNote(nextNote ? nextNote.id : null)
    }
  }

  function setCurrentNote(id: NoteId | null): void {
    currentNoteId.value = id
  }

  async function clearAllNotes(): Promise<void> {
    try {
      const noteIds = Object.keys(noteTreeMap.value)
      await db.transaction('rw', db.notes, db.nodeIndex, db.nodeIdMigrations, async () => {
        await db.notes.clear()
        await db.nodeIndex.clear()
        await db.nodeIdMigrations.clear()
      })
      noteTreeMap.value = {}
      openNotes.value = []
      currentNoteId.value = null
      localStorage.removeItem(NOTE_TREE_KEY)
      for (const noteId of noteIds) {
        await syncKnowledgeIndexNow(noteId, 'clear-all')
      }
      toast.success('所有笔记已彻底删除')
    } catch (error) {
      console.error('Failed to clear all notes:', error)
      toast.error('清空笔记失')
    }
  }

  function setSelectedNotes(noteIds: NoteId[]): void {
    selectedNotes.value = noteIds
  }

  async function batchDeleteNotes(noteIds: NoteId[]): Promise<void> {
    for (const noteId of noteIds) {
      await deleteNote(noteId)
    }
    selectedNotes.value = []
  }

  function toggleSelectionMode(): void {
    isSelectionMode.value = !isSelectionMode.value
    if (!isSelectionMode.value) {
      selectedNotes.value = []
    }
  }



  async function closeAllNotes(): Promise<void> {
    openNotes.value = []
    currentNoteId.value = null
  }

  // Add a new function to move a note to trash
  async function moveNoteToTrashWithoutChildren(noteId: NoteId): Promise<void> {
    try {
      const noteToTrash = noteTreeMap.value[noteId];
      if (!noteToTrash) return;

      // 获取所有子笔记
      const childNotes = Object.values(noteTreeMap.value)
        .filter(note => note.parent_id === noteId);

      // 更新子笔记的 parent_id 为原笔记的 parent_id
      childNotes.forEach(childNote => {
        childNote.parent_id = noteToTrash.parent_id;
      });

      // 更新被删除笔记的状态
      noteToTrash.is_trash = true;
      noteToTrash.parent_id = '0';

      // Save changes
      noteTreeMap.value = { ...noteTreeMap.value };
      saveNoteTreeToLocalStorage();
      await syncNotesToDatabase();
      try {
        await syncKnowledgeIndexNow(noteId, 'trash')
      } catch (error) {
        console.error(`Failed to remove trashed note ${noteId} from the knowledge index:`, error)
        toast.warning('笔记已移入垃圾箱，知识库索引将在后台重试清理')
      }
      closeNote(noteId);

      if (typeof document !== 'undefined') {
        toast.success('笔记已移入垃圾箱')
      }
    } catch (error) {
      console.error('移动笔记到垃圾箱失败:', error);
      if (typeof document !== 'undefined') {
        toast.error('移动笔记到垃圾箱失败')
      }
    }
  }


  // 更新 restoreNoteFromTrash 以正确地从垃圾箱恢复笔记
  async function restoreNoteFromTrash(noteId: NoteId): Promise<void> {
    try {
      const noteToRestore = noteTreeMap.value[noteId];
      if (!noteToRestore || !noteToRestore.is_trash) return;

      const originalState = noteToRestore._originalState;
      let targetParentId = '0';

      if (originalState && originalState.parentId !== '0') {
        const originalParent = noteTreeMap.value[originalState.parentId];
        if (originalParent && !originalParent.is_trash) {
          targetParentId = originalState.parentId;
        }
      }

      noteToRestore.is_trash = false;
      noteToRestore.parent_id = targetParentId;
      delete noteToRestore._originalState;

      noteTreeMap.value = { ...noteTreeMap.value };
      saveNoteTreeToLocalStorage();
      await syncNotesToDatabase();
      try {
        await syncKnowledgeIndexNow(noteId, 'restore')
      } catch (error) {
        console.error(`Failed to restore note ${noteId} in the knowledge index:`, error)
        toast.warning('笔记已恢复，知识库索引将在后台重试同步')
      }

      toast.success('笔记已从垃圾箱恢复');
    } catch (error) {
      console.error('从垃圾箱恢复笔记失败:', error);
      toast.error('从垃圾箱恢复笔记失败');
    }
  }

  // 3. 化清空垃圾箱的方法
  async function emptyTrash(): Promise<void> {
    try {
      // 1. 获取所有垃圾箱中的笔记
      const trashNoteIds = Object.values(noteTreeMap.value)
        .filter(note => note.is_trash)
        .map(note => note.id);

      if (trashNoteIds.length === 0) {
        toast.info('垃圾箱已经是空的');
        return;
      }

      // 2. 批量删除操作
      await Promise.all(trashNoteIds.map(async (noteId) => {
        // 2.1 删除笔记内容
        delete noteContents.value[noteId];
        
        // 2.2 删除笔记结构
        delete noteTreeMap.value[noteId];
        
        // 2.3 删除相关联数据
        await noteOverviewStore.deleteNoteOverview(noteId);
        // 2.4 从向量存储中删除
        await syncKnowledgeIndexNow(noteId, 'empty-trash');
        await window.electronAPI.removeNoteFromVectorStore(noteId);
        
        // 2.5 关闭打开的笔记
        closeNote(noteId);
      }));

      // 3. 触发更新并保存
      noteTreeMap.value = { ...noteTreeMap.value };
      saveNoteTreeToLocalStorage();
      await syncNotesToDatabase();

      toast.success(`已清空垃圾箱（${trashNoteIds.length}个笔记）`);
    } catch (error) {
      console.error('清空垃圾箱失败:', error);
      toast.error('清空垃圾箱失败');
    }
  }

  async function toggleFavorite(noteId: NoteId): Promise<void> {
    try {
      const note = noteTreeMap.value[noteId];
      if (note) {
        if (note.is_trash) {
          toast.warning('不能收藏垃圾箱中的笔记');
          return;
        }
        await updateNoteInEditor(noteId, 'is_favorite', !note.is_favorite);
        toast.success(note.is_favorite ? '已添加到收藏夹' : '已从收藏夹移除');
      }
    } catch (error) {
      console.error('切换收藏状态失败:', error);
      toast.error('切换收藏状态失败');
    }
  }

  async function getAllNotes(): Promise<StoredNote[]> {
    try {
      return await db.notes.toArray()
    } catch (error) {
      console.error('Failed to get all notes:', error)
      throw error
    }
  }

  async function getKnowledgeBaseNotesWithContent(): Promise<Array<StoredNote & { content: NoteContent }>> {
    const notes = await getAllNotes()
    const activeNotes = notes.filter(note => note.is_in_knowledge_base && !note.is_trash)
    const result: Array<StoredNote & { content: NoteContent }> = []

    for (const note of activeNotes) {
      result.push({
        ...note,
        content: await getNoteContent(note.id),
      })
    }

    return result
  }

  function selectAllNotes(): void {
    const allNoteIds = Object.keys(noteTreeMap.value).filter(id => !noteTreeMap.value[id].is_trash);
    selectedNotes.value = allNoteIds;
  }

  const expandedNodes = ref<Record<string, boolean>>({})

  function setExpandedNode(nodeId: string, isExpanded: boolean): void {
    expandedNodes.value[nodeId] = isExpanded
  }

  function getExpandedNode(nodeId: string): boolean {
    return expandedNodes.value[nodeId] || false
  }

  function saveExpandedState(): void {
    localStorage.setItem('expanded-nodes', JSON.stringify(expandedNodes.value))
  }

  function loadExpandedState(): void {
    const savedState = localStorage.getItem('expanded-nodes')
    if (savedState) {
      expandedNodes.value = JSON.parse(savedState) as Record<string, boolean>
    }
  }

  async function toggleKnowledgeBaseStatus(noteId: NoteId): Promise<void> {
    const note = noteTreeMap.value[noteId]
    if (!note) return
    const newStatus = !note.is_in_knowledge_base
    processingNotes.value.add(noteId)
    try {
      await updateNoteInEditor(noteId, 'is_in_knowledge_base', newStatus)
      toast.success(newStatus ? '已添加到知识库' : '已从知识库移除')
    } catch (error) {
      console.error('切换知识库状态失败:', error);
      toast.error('知识库状态已保存，索引同步将在后台重试');
    } finally {
      processingNotes.value.delete(noteId)
    }
  }

  async function copyNote(noteId: NoteId): Promise<NoteId> {
    try {
      const originalNote = noteTreeMap.value[noteId];
      if (!originalNote) {
        throw new Error('原始笔记不存在');
      }

      const originalContent = await getNoteContent(noteId);
      if (!originalContent) {
        throw new Error('无法加载原始笔记内容');
      }

      // 创建新笔记结构，移除 children
      const newNote: NoteTreeItem = {
        id: uuidv4(),
        title: `${originalNote.title} (副本)`,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        parent_id: originalNote.parent_id,
        is_trash: originalNote.is_trash,
        is_favorite: originalNote.is_favorite,
        is_in_knowledge_base: originalNote.is_in_knowledge_base,
        knowledge_revision: 1,
      };

      noteTreeMap.value[newNote.id] = newNote;
      noteContents.value[newNote.id] = cloneWithFreshStableNodeIds(originalContent);
      
      saveNoteTreeToLocalStorage();
      await syncNotesToDatabase();
      await syncNodeIndexForNote(newNote.id)
      if (newNote.is_in_knowledge_base && !newNote.is_trash) {
        await syncKnowledgeIndexNow(newNote.id, 'copy')
      }

      const copiedContent = await getNoteContent(newNote.id);
      if (!copiedContent || Object.keys(copiedContent).length === 0) {
        throw new Error('复制的笔记内容为空');
      }

      toast.success('笔记复制成功');
      return newNote.id;
    } catch (error) {
      console.error('复制笔记失败:', error);
      toast.error(`复制笔记失败: ${getErrorMessage(error)}`);
      throw error;
    }
  }

  async function moveNote(noteId: NoteId, targetParentId: NoteId): Promise<void> {
    try {
      if (noteId === targetParentId) {
        throw new Error('不能将笔记移动到自身下');
      }

      const noteToMove = noteTreeMap.value[noteId];
      const targetParent = targetParentId === '0' ? null : noteTreeMap.value[targetParentId];

      if (!noteToMove || (targetParentId !== '0' && !targetParent)) {
        throw new Error('笔记不存在');
      }

      // 检查是否试图将笔记移动到其子笔记下
      let currentParentId = targetParentId;
      while (currentParentId !== '0') {
        if (currentParentId === noteId) {
          throw new Error('不能将笔记移动到其子笔记下');
        }
        currentParentId = String(noteTreeMap.value[currentParentId]?.parent_id || '0');
      }

      // 更新笔记的 parent_id
      noteToMove.parent_id = targetParentId;
      noteTreeMap.value = { ...noteTreeMap.value };
      
      saveNoteTreeToLocalStorage();
      await syncNotesToDatabase();

      toast.success('笔记移动成功');
    } catch (error) {
      console.error('移动笔记失败:', error);
      toast.error(getErrorMessage(error) || '移动笔记失败');
      throw error;
    }
  }

  // 新增：按需获取笔记内容的函数
  async function getNoteContent(noteId: NoteId): Promise<NoteContent> {
    if (!noteContents.value[noteId]) {
      try {
        const note = await db.notes.get(noteId)
        if (note && note.content) {
          const sourceContent = parseStoredContent(note.content)
          if (isStableNodeIdMigrationSuppressed(noteId)) {
            noteContents.value[noteId] = stripStableNodeIds(sourceContent)
            await syncNodeIndexForNote(noteId)
          } else {
            const prepared = prepareStableContent(sourceContent)
            if (prepared.plan.requiresMigration) {
              const result = await persistContentAndNodeIndex(note, prepared.content, {
                migrationPlan: prepared.plan,
                backupContent: note.content,
              })
              if (noteTreeMap.value[noteId]) noteTreeMap.value[noteId].updated_at = result.updatedAt
              noteContents.value[noteId] = result.content
              saveNoteTreeToLocalStorage()
            } else {
              noteContents.value[noteId] = sourceContent
              await syncNodeIndexForNote(noteId)
            }
          }
        } else {
          noteContents.value[noteId] = prepareStableContent(createEmptyContent()).content
        }
      } catch (error) {
        console.error('获取笔记内容失败：', error)
        return createEmptyContent()
      }
    }
    return noteContents.value[noteId] || createEmptyContent()
  }

  // 新增：恢复表格属性的辅助函数
  function restoreTableAttributes(content: NoteContent): NoteContent {
    
    const processNode = (node: JSONContent): JSONContent => {
      if (node.type === 'table') {
        // 如果 colwidth 是字符串，转换回数组
        if (node.attrs && typeof node.attrs.colwidth === 'string') {
          try {
            node.attrs.colwidth = JSON.parse(node.attrs.colwidth)
          } catch (e) {
            console.error('Failed to parse colwidth:', e)
          }
        }
      }
      
      // 递归处理子节点
      if (node.content) {
        node.content = node.content.map(processNode)
      }
      
      return node
    }

    return processNode(JSON.parse(JSON.stringify(content)) as JSONContent)
  }

  // 添加新的批量移动到垃圾箱方法
  async function batchMoveToTrash(noteIds: NoteId[]): Promise<void> {
    try { 
      // 批量处理所有笔记
      for (const noteId of noteIds) {
        const noteToTrash = noteTreeMap.value[noteId];
        if (!noteToTrash) continue;

        // 获取所有子笔记
        const childNotes = Object.values(noteTreeMap.value)
          .filter(note => note.parent_id === noteId);

        // 更新子笔记的 parent_id 为原笔记 parent_id
        childNotes.forEach(childNote => {
          childNote.parent_id = noteToTrash.parent_id;
        });

        // 更新被删除笔记的状态
        noteToTrash.is_trash = true;
        noteToTrash.parent_id = '0';
        
        // 关闭笔记
        closeNote(noteId);
      }

      // 所有笔记处理完成后，只进行一次更新操作
      noteTreeMap.value = { ...noteTreeMap.value };
      saveNoteTreeToLocalStorage();
      await syncNotesToDatabase();
      const results = await Promise.allSettled(
        noteIds.map((noteId) => syncKnowledgeIndexNow(noteId, 'batch-trash')),
      )
      if (results.some((result) => result.status === 'rejected')) {
        toast.warning('笔记已移入垃圾箱，部分知识库索引将在后台重试清理')
      }

    } catch (error) {
      console.error('批量移动笔记到垃圾箱失败:', error);
      throw error;
    }
  }

  return {
    treeData,
    noteTreeMap,
    noteContents,  // 新增：暴露 noteContents
    currentNoteId,
    rootNotes,
    isInitialized,
    initializeNoteTree,
    createNote,
    updateNoteInEditor,
    deleteNote,
    openNotes,
    openNote,
    openNoteById,
    closeNote,
    closeAllNotes,
    setCurrentNote,
    clearAllNotes,
    selectedNotes,
    setSelectedNotes,
    batchDeleteNotes,
    isSelectionMode,
    toggleSelectionMode,
    trashNotes,
    moveNoteToTrashWithoutChildren,
    restoreNoteFromTrash,
    emptyTrash,
    favoriteNotes,
    toggleFavorite,
    getAllNotes,
    getKnowledgeBaseNotesWithContent,
    getKnowledgeNodeIndexSnapshot,
    knowledgeIndexSyncStatus,
    knowledgeIndexRevisions,
    getKnowledgeIndexFreshness,
    syncKnowledgeIndexNow,
    reconcileKnowledgeIndex,
    migrateStableNodeIdsAndNodeIndex,
    rollbackStableNodeIdMigration,
    reenableStableNodeIds,
    isStableNodeIdMigrationSuppressed,
    currentNote,
    selectAllNotes,
    expandedNodes,
    setExpandedNode,
    getExpandedNode,
    saveExpandedState,
    loadExpandedState,
    toggleKnowledgeBaseStatus,  // 添加新方法到返回对象
    copyNote,
    moveNote,
    getNoteContent,
    batchMoveToTrash,
    processingNotes,
  }
})





