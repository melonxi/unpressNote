const { HNSWLib } = require("@langchain/community/vectorstores/hnswlib");
const { OpenAIEmbeddings } = require("@langchain/openai");
const { OllamaEmbeddings } = require("@langchain/ollama");
const path = require('path');
const { app } = require('electron');

class ChatVectorStore {
  constructor() {
    this.vectorStore = null;
    this.embeddings = null;
    this.vectorStoreDirectory = path.join(app.getPath('userData'), 'chatVectorStore');
  }

  async initialize(embeddingConfig) {
    console.log('Initializing chat vector store with config:', JSON.stringify(embeddingConfig));
    this.embeddings = this.createEmbeddings(embeddingConfig);

    try {
      this.vectorStore = await HNSWLib.load(this.vectorStoreDirectory, this.embeddings);
      console.log('Existing chat vector store loaded');
    } catch (error) {
      console.log('Initializing new chat vector store');
      this.vectorStore = new HNSWLib(this.embeddings, {
        space: 'cosine',
        numDimensions: this.embeddings.dimensions
      });
    }
  }

  createEmbeddings(embeddingConfig) {
    if (embeddingConfig.interfaceType === 'openai') {
      return new OpenAIEmbeddings({
        openAIApiKey: embeddingConfig.apiKey,
        modelName: embeddingConfig.model,
      });
    } else if (embeddingConfig.interfaceType === 'ollama') {
      return new OllamaEmbeddings({
        baseUrl: embeddingConfig.baseUrl,
        model: embeddingConfig.model,
      });
    } else {
      throw new Error('Unsupported embedding interface type');
    }
  }

  async addChat(chatId, summary) {
    await this.vectorStore.addDocuments([{ pageContent: summary, metadata: { chatId } }]);
  }

  async updateChat(chatId, newSummary) {
    await this.removeChat(chatId);
    await this.addChat(chatId, newSummary);
  }

  async removeChat(chatId) {
    const documents = await this.vectorStore.similaritySearch("", this.vectorStore.index.getCurrentCount());
    const filteredDocuments = documents.filter(doc => doc.metadata.chatId !== chatId);
    this.vectorStore = await HNSWLib.fromDocuments(filteredDocuments, this.embeddings);
  }

  async searchSimilarChats(query, k = 5) {
    return await this.vectorStore.similaritySearch(query, k);
  }

  async save() {
    await this.vectorStore.save(this.vectorStoreDirectory);
  }
}

module.exports = new ChatVectorStore();

