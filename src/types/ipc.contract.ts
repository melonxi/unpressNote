import type {
  ElectronAPI,
  GroundedRetrievalRequest,
  StreamRequest,
  StreamStartResponse,
} from './ipc'

/**
 * Compile-only representative calls for the first IPC contract slice.
 * Runtime channel behavior remains covered by the existing IPC tests.
 */
export function assertCoreIpcContract(api: ElectronAPI) {
  const streamRequest: StreamRequest = {
    requestId: 'ai_example',
    messages: [{ role: 'user', content: 'Summarize my notes.' }],
  }
  const groundedRequest: GroundedRetrievalRequest = {
    requestId: 'grounded_example',
    question: 'What does the project say about evidence?',
    history: [],
    policy: 'adaptive-grounded',
  }

  const stream: Promise<StreamStartResponse> = api.aiGeneration.stream(streamRequest)
  const grounded = api.knowledgeRetrieval.grounded(groundedRequest)

  return { grounded, stream }
}
