export type RecordValue = Record<string, unknown>

export interface ZodStringSchema {
  min(length: number): ZodStringSchema
  optional(): ZodStringSchema
  describe(description: string): ZodStringSchema
}

export interface ZodLike {
  object(shape: Record<string, unknown>): unknown
  string(): ZodStringSchema
}

export interface ProposalToolDefinition<TResult = unknown> {
  description: string
  inputSchema: unknown
  execute(args: RecordValue): Promise<TResult>
}

export type ProposalToolFactory<TResult = unknown> = (
  definition: ProposalToolDefinition<TResult>,
) => ProposalToolDefinition<TResult>

export function asRecord(value: unknown): RecordValue {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as RecordValue
    : {}
}
