import { getInferenceClient, type InferenceClient } from '../../inference/inferenceClient'

export const DEFAULT_MODEL_ID = 'onnx-community/bge-reranker-base-ONNX'

type RerankClient = Pick<InferenceClient, 'rerank'>

export interface CrossEncoderScoreInput {
  query: string
  passage?: string
  passages?: string[]
}

function createCrossEncoderScoreFn({ inferenceClient = null }: { inferenceClient?: RerankClient | null } = {}): (input: CrossEncoderScoreInput) => Promise<number | number[]> {
  let client = inferenceClient
  const getClient = (): RerankClient => {
    if (!client) client = getInferenceClient()
    return client
  }
  return async ({ query, passage, passages }) => {
    const list = Array.isArray(passages) ? passages : [passage ?? '']
    const { scores } = await getClient().rerank({ query, passages: list })
    return Array.isArray(passages) ? scores : Number.isFinite(scores[0]) ? scores[0] : 0
  }
}

export { createCrossEncoderScoreFn }
