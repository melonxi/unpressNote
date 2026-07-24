async function defaultMarkdownToTipTapJson(markdown) {
  const { markdownToHtml, htmlToJson } = await import('@/utils/editor')
  return htmlToJson(markdownToHtml(String(markdown ?? '')))
}

export async function executeNoteProposal({
  proposal,
  noteStore,
  markdownToTipTapJson = defaultMarkdownToTipTapJson,
  findBlockRange,
} = {}) {
  if (!proposal || !noteStore) throw new Error('proposal and noteStore are required')

  if (proposal.action === 'createNote') {
    const noteId = await noteStore.createNote(null, proposal.title || '新笔记')
    if (proposal.content) {
      const content = await markdownToTipTapJson(proposal.content)
      await noteStore.updateNoteInEditor(noteId, 'content', content)
    }
    return noteId
  }

  const targetNoteId = String(proposal.targetNoteId || '')
  if (!targetNoteId || !noteStore.noteTreeMap[targetNoteId]) {
    throw new Error('目标笔记不存在（可能已被删除）')
  }
  const existing = await noteStore.getNoteContent(targetNoteId)
  const fragment = await markdownToTipTapJson(proposal.content)

  if (proposal.action === 'appendToNote') {
    await noteStore.updateNoteInEditor(targetNoteId, 'content', {
      ...(existing || { type: 'doc' }),
      type: 'doc',
      content: [
        ...(existing?.content || []),
        ...(fragment?.content || []),
      ],
    })
    return targetNoteId
  }

  if (proposal.action === 'editNote') {
    const matcher = findBlockRange || (await import('@/rag/editing/blockMatch')).findBlockRange
    const match = matcher(existing, proposal.originalText)
    if (match.status === 'not_found') {
      throw new Error('未能在笔记中定位要修改的原文（内容可能已被编辑过），请手动修改')
    }
    if (match.status === 'ambiguous') {
      throw new Error(`要修改的原文在笔记中出现 ${match.count} 处，无法确定目标位置，请手动修改`)
    }
    const blocks = existing?.content || []
    await noteStore.updateNoteInEditor(targetNoteId, 'content', {
      ...(existing || { type: 'doc' }),
      type: 'doc',
      content: [
        ...blocks.slice(0, match.start),
        ...(fragment?.content || []),
        ...blocks.slice(match.end + 1),
      ],
    })
    return targetNoteId
  }

  throw new Error(`不支持的提案类型：${proposal.action}`)
}
