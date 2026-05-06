async function validateVectorTableDimension(table, tableName, embeddingDimension) {
  const schema = await table.schema()
  const vectorField = schema.fields.find((field) => field.name === 'vector')
  const actualDimension = vectorField?.type?.listSize

  if (actualDimension !== embeddingDimension) {
    throw new Error(
      `Existing LanceDB table ${tableName} has vector dimension ${actualDimension ?? 'missing'}, but current Ollama embedding dimension is ${embeddingDimension}. Delete and rebuild the saved vector index.`,
    )
  }
}

async function validateVectorTableColumns(table, tableName, requiredColumns, vectorStoreDirectory) {
  const schema = await table.schema()
  const present = new Set(schema.fields.map((field) => field.name))
  const missing = requiredColumns.filter((column) => !present.has(column))

  if (missing.length) {
    throw new Error(
      `LanceDB table ${tableName} is missing required columns: ${missing.join(', ')}.\n` +
      'This table was built with an older schema. Delete the directory below and restart the app to rebuild:\n' +
      `  ${vectorStoreDirectory}`,
    )
  }
}

module.exports = {
  validateVectorTableDimension,
  validateVectorTableColumns,
}
