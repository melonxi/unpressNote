<p align="center">
  <img src="resources/icon.png" alt="UnpressNote" width="128" height="128">
</p>

# UnpressNote

Local-first AI notebook for personal knowledge.

UnpressNote is an Electron app I dogfood daily: TipTap notes stay on disk, local retrieval finds evidence, and an agent can search and **propose** writes — nothing lands in the notebook until you accept.

It is not a chat wrapper. The hard problems are Chinese/mixed personal knowledge retrieval and safe agent writes against real notes.

## What works today

- **Local notebook** — Electron, Vue 3, TipTap 3, Dexie; notes, tags, favorites, trash, global search
- **Local RAG** — structure-aware TipTap chunking, LanceDB, `bge-m3` embedding, BM25 + vector + RRF, cross-encoder rerank, neighbor context expansion
- **Agentic knowledge loop** — Vercel AI SDK multi-step tools (default contract **v3**):
  - `searchKnowledge` — primary retrieval
  - `getContext` — pull neighboring / in-note context from hits
  - `searchExact` / `listDocuments` — catalog-scoped exact / listing tools
  - `proposeCreateNote` / `proposeAppendToNote` / `proposeEditNote` — structured proposals only
- **Answer discipline** — step budget by task profile, dynamic `activeTools`, final-answer guard so the model cannot treat inactive tools as available
- **Human-confirmed writes** — proposals preview in-app; edit fails closed if the original span is missing or ambiguous
- **Local MCP (off by default)** — loopback Streamable HTTP with Bearer token: `search_notes`, `read_note`, `propose_create_note`
- **Evidence UX** — citations plus expandable retrieval traces (stages, timings, evidence)
- **Eval harness** — offline retrieval fixtures, agentic judges, holdouts that block weak tools from shipping by default
- **UI shell (v0.2 Craft)** — left rail workspaces (notes / agent / proposals), editor + agent session panels, design tokens, light/dark; Element Plus remains on some settings surfaces and is being phased out

## Demo

[![UnpressNote UI walkthrough: home, editor, agent proposal, search, settings](./docs/portfolio/assets/unpressnote-demo-25s.gif)](./docs/portfolio/assets/unpressnote-demo-ui-walkthrough-1080p.mp4)

Click the GIF for a short UI walkthrough. Stills below are from the **2026-07-29** `design-current` capture (Craft shell). Script for a live agent + MCP re-record: [`docs/portfolio/demo-script.md`](./docs/portfolio/demo-script.md).

| Home | Editor |
| --- | --- |
| ![Home](./docs/portfolio/assets/unpressnote-home-1600x900.png) | ![Editor](./docs/portfolio/assets/unpressnote-editor-workspace-1600x900.png) |

| Agent proposal + evidence | Proposal inbox |
| --- | --- |
| ![Agent](./docs/portfolio/assets/unpressnote-agent-proposal-trace-1600x900.png) | ![Inbox](./docs/portfolio/assets/unpressnote-proposal-inbox-1600x900.png) |

| Search | Settings |
| --- | --- |
| ![Search](./docs/portfolio/assets/unpressnote-search-workspace-1600x900.png) | ![Settings](./docs/portfolio/assets/unpressnote-settings-1600x900.png) |

> The GIF/MP4 above are **current-UI stills montage**, not a live model run. A pre-Craft live 3‑minute capture is archived as `docs/portfolio/assets/legacy-2026-07-18-*` for history only.

## Architecture

```text
User question
  → Vercel AI SDK tool loop (budgeted steps)
      → searchKnowledge / searchExact / listDocuments / getContext
      → evidence ledger + citations + retrieval trace
      → propose create | append | edit  (no direct write)
  → UI proposal inbox / preview
  → user accept → TipTap + Dexie
                 reject → discard

External agent (Claude Code, etc.)
  → MCP on 127.0.0.1 + Bearer
      → search_notes | read_note | propose_create_note
```

Generation models are BYOK (OpenAI-compatible or Anthropic). Embedding and rerank run locally via Transformers.js with revision + sha256 pinned in [`electron/inference/modelManifest.ts`](./electron/inference/modelManifest.ts) (~883 MB first download).

### Key code

| Area | Path |
| --- | --- |
| Agent loop / tool surface | [`electron/aiGeneration/ipcHandlers.ts`](./electron/aiGeneration/ipcHandlers.ts) |
| Knowledge retrieval tool | [`electron/aiGeneration/tools/searchKnowledge.ts`](./electron/aiGeneration/tools/searchKnowledge.ts) |
| Proposal tools | [`electron/aiGeneration/tools/propose*.ts`](./electron/aiGeneration/tools/) |
| Hybrid retrieval | [`electron/rag/retrieval/`](./electron/rag/retrieval/) |
| Chunking | [`src/rag/chunking/tiptapChunker.ts`](./src/rag/chunking/tiptapChunker.ts) |
| Proposal accept / write | [`src/store/docChatStore.ts`](./src/store/docChatStore.ts), [`src/store/agentProposalStore.ts`](./src/store/agentProposalStore.ts) |
| MCP server | [`electron/mcp/server.ts`](./electron/mcp/server.ts) |
| Layout shell | [`src/store/layoutStore.ts`](./src/store/layoutStore.ts) |
| Design tokens | [`src/styles/tokens.css`](./src/styles/tokens.css) |
| Retrieval eval | [`scripts/rag-eval-retrieval.ts`](./scripts/rag-eval-retrieval.ts) |

## Offline retrieval numbers

From fixture run `2026-06-03` (72 questions, **55 scored**). Full table: [`docs/rag/eval/latest-summary.md`](./docs/rag/eval/latest-summary.md).

| Retriever | Hit@5 | Recall@5 | MRR | p50 |
| --- | ---: | ---: | ---: | ---: |
| vector | 0.91 | 0.80 | 0.77 | 2 ms |
| hybrid | 1.00 | 0.95 | 0.91 | 2 ms |
| hybrid + cross-encoder | 1.00 | 0.95 | 0.95 | 377 ms |

These are offline fixture metrics on my corpus domain, not production accuracy or SLA.

### Eval that blocked a ship

`readNote` / `keywordSearchNotes` repair holdout: the model never actually used the new tools; both stay **off by default**. Report: [`docs/rag/eval/agentic-corpus-access-repair-holdout-report.md`](./docs/rag/eval/agentic-corpus-access-repair-holdout-report.md).

## Quick start

Requires **Node.js 20+** and **npm 10+**.

```bash
git clone https://github.com/melonxi/UnpressNote.git
cd UnpressNote
npm install
npm run electron:dev
```

1. Configure an OpenAI-compatible or Anthropic API key in **Settings** (generation).
2. Enable local embedding/rerank when prompted; first run downloads ~883 MB of pinned models, then works offline for that path.
3. Index notes you want the agent to search.

### Local MCP

**Settings → Local MCP** → enable → **Copy Claude Code config**. The config embeds a machine-local Bearer token — do not commit or share it. MCP search/read does not need a generation API key; create only enqueues a pending proposal in the app.

## Tests

```bash
npm run test:ci
npm run mcp:smoke
npm run typecheck
npm run lint:css
npm run build
```

Core suites are offline (no live LLM / API keys). `mcp:smoke` spins a real MCP client/server on a random loopback port.

## Honest boundaries

- Single-user dogfooding; no external production traffic
- Generation leaves the machine via your BYOK endpoint; only embed/rerank are local by default
- RAG covers notes you have indexed, not the entire disk
- `queryNodes`, and several experimental retrieval tools, are **not** on the default agent surface
- Agent writes are proposals only — no silent auto-write path
- MCP is off by default, binds `127.0.0.1` only; rotating the token kills old listeners
- Craft UI shell is current; some Element Plus settings surfaces remain
- README demo GIF is a stills montage of the current shell — not a live agent run; re-record when you need live MCP proof
- Long-horizon “maintenance agent” work is roadmap, not shipped

Portfolio notes: [`docs/portfolio/interview-one-pager.md`](./docs/portfolio/interview-one-pager.md) · Roadmap: [`docs/roadmap/2026-07-16-agent-native-north-star.md`](./docs/roadmap/2026-07-16-agent-native-north-star.md) · Full UI capture set: [`docs/design-current/`](./docs/design-current/)

## License

[MIT](./LICENSE)
