async function validateVectorTableDimension(table, tableName, embeddingDimension) {
  const schema = await table.schema();
  const vectorField = schema.fields.find((field) => field.name === 'vector');
  const actualDimension = vectorField?.type?.listSize;

  if (actualDimension !== embeddingDimension) {
    throw new Error(
      `Existing LanceDB table ${tableName} has vector dimension ${actualDimension ?? 'missing'}, but current Ollama embedding dimension is ${embeddingDimension}. Delete and rebuild the saved vector index.`,
    );
  }
}

module.exports = {
  validateVectorTableDimension,
};
