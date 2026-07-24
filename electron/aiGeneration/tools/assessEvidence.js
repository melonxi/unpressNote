const { assessEvidenceState } = require('./assessmentEngine')

const TOOL_DESCRIPTION = [
  'Reassess the evidence already collected in this request.',
  'This is read-only: it never searches notes, reads documents, changes scope, or creates citations.',
  'Use it only when the current evidenceState is unclear or the task goal has changed.',
].join(' ')

function buildAssessEvidenceTool({ tool, z, session, generate = null, signal = null }) {
  if (typeof tool !== 'function' || !z || !session || typeof session.getSnapshot !== 'function') {
    throw new Error('buildAssessEvidenceTool requires tool, zod and an Evidence Ledger session')
  }

  const inputSchema = z.object({
    goal: z.string().min(1).optional().describe('Optional restatement of the answer goal. It does not change retrieval scope.'),
  })

  return tool({
    description: TOOL_DESCRIPTION,
    inputSchema,
    async execute(args) {
      const snapshot = session.getSnapshot()
      const question = String(args?.goal || snapshot.question || '').trim()
      if (!question) {
        return {
          status: 'invalid_goal',
          instruction: '没有可评估的问题目标。请先执行知识检索，或提供明确 goal。',
          evidenceState: snapshot.latestAssessment || null,
        }
      }
      const evidenceState = await assessEvidenceState({
        question,
        session,
        generate,
        signal,
      })
      return {
        status: 'ok',
        evidenceCount: snapshot.evidence.length,
        evidenceState,
        instruction: '这是已有证据的只读评估；不要把它当作新的检索结果或引用来源。',
      }
    },
  })
}

module.exports = {
  TOOL_DESCRIPTION,
  buildAssessEvidenceTool,
}
