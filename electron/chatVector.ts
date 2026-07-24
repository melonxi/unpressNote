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
import { assertSafeChatId, buildChatIdEqualsWhere } from './rag/noteIdSql'
import { resolveLanceDbLibraryPath } from './runtimePaths'

type ChatVectorRecord = Record<string, unknown> & {
  vector: number[]
  content: string
  chatid: string
}

interface ChatVectorSearchRow {
  content: string
  chatid: string
  _distance: number
}

type ChatSearchResult = [{ pageContent: string; metadata: { chatId: string } }, number]

// LanceDB resolves its native library on import. Keep the existing process-wide
// location setup before the first connection is created.
process.env.LANCEDB_LIBRARY_PATH = resolveLanceDbLibraryPath(app, __dirname)

class ChatVectorStore {
  vectorStore: null = null
  embeddings: TransformersEmbeddings | null = null
  readonly vectorStoreDirectory = path.join(app.getPath('userData'), 'LanceDB', 'chatVectorStore')
  db: Connection | null = null
  table: Table | null = null

  async initialize(embeddingConfig: TransformersEmbeddingConfig | null = null): Promise<void> {
    this.embeddings = this.createEmbeddings(embeddingConfig)
    console.log('embeddings', this.embeddings)
    try {
      console.log('尝试连接LanceDB数据库，路径：', this.vectorStoreDirectory)
      this.db = await lancedb.connect(this.vectorStoreDirectory)
      const embeddingDimension = await this.getEmbeddingDimension()
      console.log(`嵌入维度为：${embeddingDimension}`)
      let openedExistingTable = false

      try {
        this.table = await this.db.openTable('chat_vectors')
        openedExistingTable = true
      } catch {
        console.log('未找到聊天向量存储表，创建新的聊天向量存储表')
        const schema = new arrow.Schema([
          new arrow.Field(
            'vector',
            new arrow.FixedSizeList(
              embeddingDimension,
              new arrow.Field('item', new arrow.Float32(), true),
            ),
          ),
          new arrow.Field('content', new arrow.Utf8(), true),
          new arrow.Field('chatid', new arrow.Utf8(), true),
        ])
        this.table = await this.db.createEmptyTable('chat_vectors', schema)
      }
      if (openedExistingTable) {
        await validateVectorTableDimension(this.requireTable(), 'chat_vectors', embeddingDimension)
        console.log('已加载现有聊天向量存储表')
      }
      console.log('chat_vectors表初始化完成')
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

  async addChat(chatId: string, summary: string): Promise<void> {
    assertSafeChatId(chatId)
    console.log(`开始将聊天 ${chatId} 添加到向量存储中`)
    const vector = await this.requireEmbeddings().embedQuery(summary)
    console.log(`聊天摘要嵌入完成，向量长度为：${vector.length}`)
    const record: ChatVectorRecord = {
      vector,
      content: summary,
      chatid: chatId.toString(),
    }
    console.log('准备添加的聊天记录：', record)
    await this.requireTable().add([record])
    console.log('聊天记录添加成功')
  }

  async removeChat(chatId: string): Promise<void> {
    console.log(`开始从向量存储中移除chatId为 ${chatId} 的聊天记录`)
    try {
      assertSafeChatId(chatId)
      await this.requireTable().delete(buildChatIdEqualsWhere(chatId))
      console.log('已执行删除操作')
    } catch (error) {
      console.error('删除聊天记录时出错：', error)
      throw error
    }
  }

  async updateChat(chatId: string, newSummary: string): Promise<void> {
    try {
      assertSafeChatId(chatId)
      console.log(`开始更新聊天 ${chatId} 的摘要`)
      const newVector = await this.requireEmbeddings().embedQuery(newSummary)
      console.log(`聊天摘要嵌入完成，向量长度为：${newVector.length}`)
      const newRecord: ChatVectorRecord = {
        vector: newVector,
        content: newSummary,
        chatid: chatId.toString(),
      }
      console.log('准备更新的聊天记录：', newRecord)
      await this.requireTable().update({
        where: buildChatIdEqualsWhere(chatId),
        values: { vector: newVector, content: newSummary },
      })
      console.log('聊天记录更新成功')
    } catch (error) {
      console.error('Error updating chat:', error)
      throw error
    }
  }

  async searchSimilarChats(query: string, k = 5): Promise<ChatSearchResult[]> {
    const queryVector = await this.requireEmbeddings().embedQuery(query)
    const results = await (this.requireTable().search(queryVector) as VectorQuery)
      .distanceType('cosine')
      .limit(k)
      .toArray() as ChatVectorSearchRow[]
    console.log('聊天搜索完成', results.map((item) => item._distance))
    return results.map((item): ChatSearchResult => [
      { pageContent: item.content, metadata: { chatId: item.chatid } },
      item._distance,
    ])
  }

  async hasChat(chatId: string): Promise<boolean> {
    try {
      assertSafeChatId(chatId)
      const results = await this.requireTable().query()
        .where(buildChatIdEqualsWhere(chatId))
        .limit(1)
        .toArray()
      return results.length > 0
    } catch (error) {
      console.error('查询聊天记录时出错：', error)
      throw error
    }
  }

  async deleteSavedChatIndex(): Promise<void> {
    await this.requireDatabase().dropTable('chat_vectors')
    console.log('已删除chat_vectors表')
  }

  private requireEmbeddings(): TransformersEmbeddings {
    if (!this.embeddings) throw new Error('Chat vector store is not initialized')
    return this.embeddings
  }

  private requireDatabase(): Connection {
    if (!this.db) throw new Error('Chat vector store database is not initialized')
    return this.db
  }

  private requireTable(): Table {
    if (!this.table) throw new Error('Chat vector store table is not initialized')
    return this.table
  }
}

export = new ChatVectorStore()
