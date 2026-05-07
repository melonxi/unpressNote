# RAG Index Management Design

## Goal

Make RAG indexing visible and operable from the app: notes must load even when vector initialization fails, users can inspect RAG index status, and users can rebuild the RAG index without relying on terminal commands.

## Scope

- Add a RAG index status IPC API that reports index directory, profile, table existence, note count, chunk count, and errors.
- Add a RAG rebuild IPC/API flow that can clear and rebuild the RAG index from notes marked `is_in_knowledge_base`.
- Add a simple chunk cache: unchanged chunks identified by `noteId + contentHash` are kept and not re-embedded.
- Add UI in Storage Settings for status, refresh, rebuild, and delete.
- Ensure app startup loads notes even when vector initialization fails.

## Non-Goals

- No citation UI or answer evaluation.
- No automatic background indexing.
- No complex cache sharing across different notes.

## Architecture

Main process owns LanceDB operations and exposes status/rebuild IPC. Renderer owns reading note content from Dexie, chunking TipTap docs, and sending rebuild docs to main process. Existing worker-based embedding remains the write path, with a new cached add operation that filters unchanged chunks before embedding.

Startup initialization is split: note/tag/chat stores initialize independently from vector stores. A vector initialization failure is stored as a RAG capability error, not treated as an app bootstrap failure.

## UI

`StorageSettings.vue` adds a compact RAG status panel:

- Status rows: index exists, table exists, note count, chunk count, embedding profile, directory.
- Actions: refresh status, rebuild RAG index, delete RAG index.
- Rebuild progress: current note, processed count, indexed count, cached count, failed count.

## Error Handling

- Status API returns structured errors instead of throwing for missing index/table.
- Rebuild validates embedding profile before starting.
- Per-note rebuild failures are collected and shown while allowing other notes to finish.
- Delete index resets the vector initialization flag and refreshes status.

## Testing

- Unit-test status/cache helpers with mocked LanceDB tables.
- Keep existing RAG retrieval tests passing.
- Manually verify app startup still shows notes with a missing or invalid RAG index.
