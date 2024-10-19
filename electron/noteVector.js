const { HNSWLib } = require("@langchain/community/vectorstores/hnswlib");
const { OpenAIEmbeddings } = require("@langchain/openai");
const { OllamaEmbeddings } = require("@langchain/ollama");
const path = require('path');
const { app } = require('electron');

class NoteVectorStore {
  constructor() {
    this.vectorStore = null;
    this.embeddings = null;
    this.vectorStoreDirectory = path.join(app.getPath('userData'), 'noteVectorStore');
  }

  async initialize(embeddingConfig) {
    console.log('Initializing note vector store with config:', JSON.stringify(embeddingConfig));
    this.embeddings = this.createEmbeddings(embeddingConfig);

    try {
      this.vectorStore = await HNSWLib.load(this.vectorStoreDirectory, this.embeddings);
      console.log('Existing note vector store loaded');
    } catch (error) {
      console.log('Initializing new note vector store');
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

  async addNote(noteId, summary) {
    await this.vectorStore.addDocuments([{ pageContent: summary, metadata: { noteId } }]);
  }

  async updateNote(noteId, newSummary) {
    await this.removeNote(noteId);
    await this.addNote(noteId, newSummary);
  }

  async removeNote(noteId) {
    const documents = await this.vectorStore.similaritySearch("", this.vectorStore.index.getCurrentCount());
    const filteredDocuments = documents.filter(doc => doc.metadata.noteId !== noteId);
    this.vectorStore = await HNSWLib.fromDocuments(filteredDocuments, this.embeddings);
  }

  async searchSimilarNotes(query, k = 5) {
    return await this.vectorStore.similaritySearch(query, k);
  }

  async save() {
    await this.vectorStore.save(this.vectorStoreDirectory);
  }
}

module.exports = new NoteVectorStore();

