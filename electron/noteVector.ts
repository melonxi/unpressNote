import path from 'node:path'
import { app } from 'electron'
// @lancedb/lancedb 标记了 __esModule 却没有 default 导出，默认导入会得到 undefined，必须用命名空间导入。
import * as lancedb from '@lancedb/lancedb'
import type { Connection, Table, VectorQuery } from '@lancedb/lancedb'
import * as arrow from 'apache-arrow'
import {
  createTransformersEmbeddings,
  type TransformersEmbeddingConfig,
  type TransformersEmbeddings,
} from './embedding/transformersEmbeddings'
import { validateVectorTableDimension } from './embedding/vectorTableSchema'
import { resolveEmbeddingDimension } from './embedding/embeddingDimension'
import modelManifest = require('./inference/modelManifest')
import { assertSafeNoteId, buildNoteIdEqualsWhere } from './rag/noteIdSql'
import { resolveLanceDbLibraryPath } from './runtimePaths'

type NoteVectorRecord = Record<string, unknown> & {
  vector: number[]
  content: string
  noteid: string
}

interface NoteVectorSearchRow {
  content: string
  noteid: string
  _distance: number
}

type NoteSearchResult = [{ pageContent: string; metadata: { noteId: string } }, number]

// LanceDB resolves its native library on import. Keep the existing process-wide
// location setup before the first connection is created.
process.env.LANCEDB_LIBRARY_PATH = resolveLanceDbLibraryPath(app, __dirname)

class NoteVectorStore {
  vectorStore: null = null
  embeddings: TransformersEmbeddings | null = null
  readonly vectorStoreDirectory = path.join(app.getPath('userData'), 'LanceDB', 'noteVectorStore')
  db: Connection | null = null
  table: Table | null = null

  async initialize(embeddingConfig: TransformersEmbeddingConfig | null = null): Promise<void> {
    this.embeddings = this.createEmbeddings(embeddingConfig)

    try {
      console.log('尝试连接LanceDB数据库，路径：', this.vectorStoreDirectory)
      this.db = await lancedb.connect(this.vectorStoreDirectory)
      const embeddingDimension = await this.getEmbeddingDimension()
      let openedExistingTable = false

      try {
        this.table = await this.db.openTable('notes')
        openedExistingTable = true
      } catch {
        console.log('未找到笔记向量存储表，创建新的笔记向量存储表')
        console.log(`嵌入维度为：${embeddingDimension}`)
        const schema = new arrow.Schema([
          new arrow.Field(
            'vector',
            new arrow.FixedSizeList(
              embeddingDimension,
              new arrow.Field('item', new arrow.Float32(), true),
            ),
          ),
          new arrow.Field('content', new arrow.Utf8(), true),
          new arrow.Field('noteid', new arrow.Utf8(), true),
        ])
        this.table = await this.db.createEmptyTable('notes', schema)
      }
      if (openedExistingTable) {
        await validateVectorTableDimension(this.requireTable(), 'notes', embeddingDimension)
        console.log('已加载现有笔记向量存储表')
      }
    } catch (error) {
      console.error('初始化LanceDB时出错：', error)
      throw error
    }
  }

  createEmbeddings(embeddingConfig: TransformersEmbeddingConfig | null = null): TransformersEmbeddings {
    return createTransformersEmbeddings({
      ...(embeddingConfig ?? {}),
      revision: modelManifest.embed.revision,
      dtype: modelManifest.embed.dtype,
    })
  }

  async getEmbeddingDimension({ forceProbe = false }: { forceProbe?: boolean } = {}): Promise<number> {
    return resolveEmbeddingDimension({
      embeddings: this.embeddings,
      vectorStoreDirectory: this.vectorStoreDirectory,
      forceProbe,
    })
  }

  async addNote(noteId: string, summary: string): Promise<void> {
    assertSafeNoteId(noteId)
    console.log(`开始将笔记 ${noteId} 添加到向量存储中`)
    const vector = await this.requireEmbeddings().embedQuery(summary)
    console.log(`笔记摘要嵌入完成，向量长度为：${vector.length}`)
    const record: NoteVectorRecord = {
      vector,
      content: summary,
      noteid: noteId.toString(),
    }
    console.log('准备添加的笔记记录：', record)
    await this.requireTable().add([record])
    console.log('笔记记录添加成功')
  }

  async removeNote(noteId: string): Promise<void> {
    try {
      assertSafeNoteId(noteId)
      await this.requireTable().delete(buildNoteIdEqualsWhere(noteId))
      console.log('笔记向量删除成功')
    } catch (error) {
      console.error('删除笔记向量时出错：', error)
      throw error
    }
  }

  async updateNote(noteId: string, newSummary: string): Promise<void> {
    try {
      assertSafeNoteId(noteId)
      console.log(`开始更新笔记 ${noteId} 的摘要`)
      const newVector = await this.requireEmbeddings().embedQuery(newSummary)
      console.log(`笔记摘要嵌入完成，向量长度为：${newVector.length}`)
      const updateRecord: NoteVectorRecord = {
        vector: newVector,
        content: newSummary,
        noteid: noteId.toString(),
      }
      console.log('准备更新的笔记记录：', updateRecord)
      await this.requireTable().update({
        where: buildNoteIdEqualsWhere(noteId),
        values: { vector: newVector, content: newSummary },
      })
      console.log(`笔记 ${noteId} 更新成功`)
    } catch (error) {
      console.error('更新笔记时出错：', error)
      throw error
    }
  }

  async searchSimilarNotes(query: string, k = 5): Promise<NoteSearchResult[]> {
    console.log(`执行笔记搜索，查询: "${query}", k: ${k}`)
    const queryVector = await this.requireEmbeddings().embedQuery(query)
    const results = await (this.requireTable().search(queryVector) as VectorQuery)
      .distanceType('cosine')
      .limit(k)
      .toArray() as NoteVectorSearchRow[]
    console.log('笔记搜索完成', results.map((item) => item._distance))
    return results.map((item): NoteSearchResult => [
      { pageContent: item.content, metadata: { noteId: item.noteid } },
      item._distance,
    ])
  }

  async hasNote(noteId: string): Promise<boolean> {
    try {
      assertSafeNoteId(noteId)
      const results = await this.requireTable().query()
        .where(buildNoteIdEqualsWhere(noteId))
        .limit(1)
        .toArray()
      return results.length > 0
    } catch (error) {
      console.error('查询笔记是否存在时出错：', error)
      throw error
    }
  }

  async deleteSavedNoteIndex(): Promise<void> {
    await this.requireDatabase().dropTable('notes')
    console.log('已删除notes表')
  }

  private requireEmbeddings(): TransformersEmbeddings {
    if (!this.embeddings) throw new Error('Note vector store is not initialized')
    return this.embeddings
  }

  private requireDatabase(): Connection {
    if (!this.db) throw new Error('Note vector store database is not initialized')
    return this.db
  }

  private requireTable(): Table {
    if (!this.table) throw new Error('Note vector store table is not initialized')
    return this.table
  }
}

export = new NoteVectorStore()
