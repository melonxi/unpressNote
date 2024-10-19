const { HNSWLib } = require("@langchain/community/vectorstores/hnswlib");
const { OpenAIEmbeddings } = require("@langchain/openai");
const { OllamaEmbeddings } = require("@langchain/ollama");
const path = require('path');
const { app } = require('electron');

class RagVector {
  constructor() {
    this.vectorStore = null;
    this.embeddings = null;
    this.vectorStoreDirectory = path.join(app.getPath('userData'), 'vectorstore');
  }

  async initialize(embeddingConfig) {
    console.log('Initializing RAG vector store with config:', JSON.stringify(embeddingConfig));
    this.embeddings = this.createEmbeddings(embeddingConfig);
    
    try {
      this.vectorStore = await HNSWLib.load(this.vectorStoreDirectory, this.embeddings);
      console.log('Existing vector store loaded');
    } catch (error) {
      console.log('Initializing new vector store');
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
        requestOptions: {
          useMmap: embeddingConfig.useMmap,
          numThread: embeddingConfig.numThread,
          numGpu: embeddingConfig.numGpu,
        },
      });
    } else {
      throw new Error('Unsupported embedding interface type');
    }
  }

  async addDocuments(docs) {
    console.log(`Adding ${docs.length} documents to vector store`);
    await this.vectorStore.addDocuments(docs);
    console.log('Documents added successfully');
    await this.save();
  }

  async performRAG(query, k) {
    console.log(`Performing RAG search with query: "${query}", k: ${k}`);
    const results = await this.vectorStore.similaritySearchWithScore(query, k);
    console.log(`RAG search completed, found ${results.length} results`);
    return results;
  }

  async save() {
    await this.vectorStore.save(this.vectorStoreDirectory);
    console.log('Vector store saved', "保存路径：", this.vectorStoreDirectory);
  }

  async load(embeddingConfig) {
    if (!this.embeddings) {
      await this.initialize(embeddingConfig);
    }
    this.vectorStore = await HNSWLib.load(this.vectorStoreDirectory, this.embeddings);
    console.log('Vector store loaded successfully');
  }

  async deleteSavedIndex() {
    await HNSWLib.delete({ directory: this.vectorStoreDirectory });
    console.log('Saved index deleted');
  }

  async removeDocuments(noteId) {
    console.log(`Removing documents for noteId: ${noteId} from vector store`);
    const documents = await this.vectorStore.similaritySearch("", this.vectorStore.index.getCurrentCount());
    const filteredDocuments = documents.filter(doc => doc.metadata.noteId !== noteId);
    this.vectorStore = await HNSWLib.fromDocuments(filteredDocuments, this.embeddings);
    console.log(`Documents for noteId ${noteId} removed successfully`);
    await this.save();
  }
}

module.exports = new RagVector();
