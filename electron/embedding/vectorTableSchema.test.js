const test = require('node:test')
const assert = require('node:assert/strict')

const {
  validateVectorTableColumns,
  validateVectorTableDimension,
} = require('./vectorTableSchema')

function stubTable(fields) {
  return { schema: async () => ({ fields }) }
}

function vectorField(listSize) {
  return { name: 'vector', type: { listSize } }
}

test('vectorTableSchema validateVectorTableColumns passes when all required columns are present', async () => {
  await validateVectorTableColumns(
    stubTable([
      vectorField(1024),
      { name: 'id' },
      { name: 'text' },
      { name: 'sourcePath' },
    ]),
    'chunks',
    ['id', 'text', 'sourcePath', 'vector'],
    '/tmp/aidoc-vectors',
  )
})

test('vectorTableSchema validateVectorTableColumns throws when one column is missing and includes path', async () => {
  await assert.rejects(
    () => validateVectorTableColumns(
      stubTable([
        vectorField(1024),
        { name: 'id' },
        { name: 'text' },
      ]),
      'chunks',
      ['id', 'text', 'sourcePath', 'vector'],
      '/tmp/aidoc-vectors',
    ),
    /missing required columns: sourcePath[\s\S]*\/tmp\/aidoc-vectors/,
  )
})

test('vectorTableSchema validateVectorTableColumns throws and lists every missing column', async () => {
  await assert.rejects(
    () => validateVectorTableColumns(
      stubTable([
        vectorField(1024),
        { name: 'id' },
      ]),
      'chunks',
      ['id', 'text', 'sourcePath', 'updatedAt', 'vector'],
      '/tmp/aidoc-vectors',
    ),
    /missing required columns: text, sourcePath, updatedAt/,
  )
})

test('vectorTableSchema validateVectorTableDimension passes when dimensions match', async () => {
  await validateVectorTableDimension(stubTable([vectorField(1024)]), 'chunks', 1024)
})

test('vectorTableSchema validateVectorTableDimension throws when dimensions differ', async () => {
  await assert.rejects(
    () => validateVectorTableDimension(stubTable([vectorField(768)]), 'chunks', 1024),
    /Existing LanceDB table chunks has vector dimension 768, but current Ollama embedding dimension is 1024/,
  )
})
