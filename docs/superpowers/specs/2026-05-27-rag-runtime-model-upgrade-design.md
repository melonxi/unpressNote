# RAG 运行时与模型升级：CoreML EP + bge-reranker-v2-m3

> Status: Superseded in part (see Scope Update 2026-05-28)
> Date: 2026-05-27
> Scope: 在不改变 `@huggingface/transformers` v4.x 单 worker 推理架构的前提下，做两件事：(1) 在 macOS 上自动启用 CoreML Execution Provider 加速 embed/rerank，并提供启动期自检 + 失败回退到 CPU；(2) 把 reranker 从 `Xenova/bge-reranker-base` 升级到 `onnx-community/bge-reranker-v2-m3-ONNX`，并在升级后静默清理用户机上旧模型权重。这是 RAG 运行时优化两组中的 **Group A（模型 / 运行时层）**；调度层的微批合并与 query embedding LRU 见同日的 `2026-05-27-rag-inference-scheduling-design.md`。

> **Scope Update 2026-05-28**：Task 8 spike 在 M5 Mac 上实测 `bge-m3 q8` 在 CoreML EP 下比 CPU **慢约 10×**（推测 INT8 算子 CoreML 支持不全 → 部分 op fallback → CPU↔ANE/GPU 内存拷贝吃光收益）。本期 **CoreML EP 集成取消**：worker / client / main 都不接入 `devicePreference`，运行时 100% 走 CPU EP。下方 D1-D5、D9、D10、状态机、Acceptance Criteria #1/#2 涉及 CoreML 启用 / forceCpuInference / getDiagnostics 的描述**已不反映现实代码**。
>
> 本期实际交付：
> - reranker 升级（`Xenova/bge-reranker-base` → `onnx-community/bge-reranker-v2-m3-ONNX`）+ purge 旧 repo（保留）
> - 两个先前生产 bug 修复：`inferenceWorker.handleRerank` tokenize 签名 / `modelManager.modelDirFor` 去 revision 子目录（在 Task 9 一并修）
> - EP 自检基础设施保留作为未来 DirectML / FP16 实验入口：`epSelfCheck.js`、`regen-ep-selfcheck-reference.js`、`inferenceProtocol` 的 `devicePreference` 字段。这些在本期不被 worker/client/main 调用。
>
> 详见 `docs/superpowers/plans/2026-05-27-rag-runtime-model-upgrade.md` 末尾的 "Task 8 spike 备忘" 和 "Task 9 / Task 10 收尾备忘"。

## Goal

完成后，桌面应用在 macOS 上：

- **embed / rerank 走 CoreML EP**：首次启动自动尝试加载 CoreML pipeline；自检通过则一直走 CoreML；自检失败或运行期抛错则 sticky 回退 CPU，用户无感
- **reranker 升级到 bge-reranker-v2-m3**：质量提升（多语言 + 同代 bge-m3 分布对齐），SHA256 + revision 锁定，旧 `bge-reranker-base` 目录在升级后首启时静默删除
- **零索引重建**：因为只动 reranker 模型不动 embedding 模型，`index-profile.json` 保持不变；用户已有 RAG 向量索引不受影响
- **现有 evaluation 门槛仍然满足**：`eval:rerank-batch` 一致性、`eval:perf` 性能基线必须重新校准但不退化

非 macOS 平台（Windows / Linux）本期完全不受影响，CoreML 改动对它们是 no-op。

## Current Context

当前推理栈（参见 `2026-05-26-unified-transformers-inference-design.md`）：

1. **运行时**：`@huggingface/transformers@^4.2.0`，通过 `electron/inference/inferenceWorker.js` 在 `worker_threads` 里加载 ONNX 模型。底层 backend 是 `onnxruntime-node`（CPU EP，默认）。
2. **加载方式**：`pipeline('feature-extraction', repo, { dtype: 'q8', local_files_only: true, revision })` 与 `AutoModelForSequenceClassification.from_pretrained(repo, { dtype: 'q8', local_files_only: true, revision })`。`@huggingface/transformers` v4 在 Node 环境下没有显式 `device` 参数，但其 `pipeline` 接受 `session_options` 透传给 ORT。
3. **当前 reranker**：`Xenova/bge-reranker-base`，revision `280bcc27a84e0b898c251e06fddb25171bd9b101`，约 280MB（INT8 ONNX），定义在 `electron/inference/modelManifest.js`。
4. **模型分发**：`electron/inference/modelManager.js` 走首启按需下载到 `userData/models/transformers/<org>/<repo>/<revision>/`，SHA256 校验后 rename 到位。
5. **索引一致性**：`electron/embedding/indexProfile.js` 校验 `embeddingProvider/embeddingModel/embeddingDim/embeddingDtype/embeddingRevision` —— **不**校验 rerank 模型，所以本次 reranker 升级无须触发索引重建。
6. **evaluation**：`scripts/eval-perf-baseline.js` 用一组打死的中文文本测 `single embed / batch 32 embed / single rerank / batch 20 rerank` 时长；`scripts/eval-rerank-batch-vs-single.js` 要求 batch vs single 分数 `maxDiff < 1e-4`、speedup ≥ 2×（spec 期望 ≥ 3×）。
7. **macOS 测试机**：开发者本人主用 macOS（Apple Silicon），CoreML 路径有第一手验证条件；DirectML 路径无环境，本期不做。

## Non-Goals

本次工作**不**做：

- **不**实现 DirectML（Windows）/ CUDA / WebGPU EP。Windows / Linux 用户继续走 CPU。
- **不**让用户在 settings UI 显式开/关 CoreML。只有一个**隐藏** debug 开关 `forceCpuInference` 写在 settings.json，用于排障，不进设置面板。
- **不**做模型热切换（运行期换 reranker）。升级 = 改 manifest + 改 schemaVersion 字段（reranker 这边没用，但保留同型机制） + 发版。
- **不**重做 embedding 模型（仍是 `Xenova/bge-m3` q8）。embedding 模型不变 → 索引不重建。
- **不**保留旧 reranker 作为 fallback。manifest 改了即认定 v2-m3 是唯一版本。
- **不**做远端模型签名 / PKI；保持现有 revision + SHA256 锁。
- **不**做 EP 性能"自动选择"（CoreML vs CPU 比 latency 哪个快）。EP 自检只验**正确性**，不做性能仲裁。
- **不**改 `inferenceClient` / `inferenceProtocol` 对外形态（embed/rerank 调用签名不变）。
- **不**为 EP 自检结果做持久化缓存（每次进程启动重新自检；进程级 sticky，不跨进程）。

## Decisions

| # | 决策 | 选择 | 理由 |
|---|---|---|---|
| D1 | EP 平台覆盖 | 本期仅 macOS CoreML | 本地有测试机；DirectML 等到后续单独立项 |
| D2 | EP 启用方式 | 自动开 + 启动期自检 + sticky 回退 | 用户无感；避免 settings UI 与失败状态耦合 |
| D3 | 自检指标（embed） | CoreML 与 CPU 同输入向量 cosine ≥ 0.999 | INT8 在两种 EP 间存在数值漂移，0.999 是经验门槛 |
| D4 | 自检指标（rerank） | 同输入 logits 绝对差 ≤ 5e-3 | rerank 输出未归一化，cosine 不稳；用绝对差 |
| D5 | 回退粒度 | 单 worker 内整体回退（不区分 embed/rerank 单独回退） | 简化状态机；CoreML 在一个模型上失败通常意味着 ORT EP 整体配置问题 |
| D6 | reranker 模型 | `onnx-community/bge-reranker-v2-m3-ONNX` q8 | 同代 bge-m3 分布对齐；多语言更优；同量级 INT8 大小 |
| D7 | 旧 reranker 权重 | 启动时静默 purge | 节省约 280MB 磁盘；用户无感；不依赖 settings UI |
| D8 | reranker 升级触发索引重建 | 否 | `indexProfile` 不含 rerank 字段；rerank 是后处理，与索引向量解耦 |
| D9 | 隐藏 debug 开关 | `forceCpuInference: true` 写 settings.json | 排障入口；不进入设置面板 UI |
| D10 | EP 选择持久化 | 不持久化 | 每次进程启动重新自检；状态机简单 |
| D11 | manifest 探测脚本 | 复用 `scripts/probe-model-manifest.js`，新增 v2-m3 探测 | 与 unified-transformers 项目一致 |
| D12 | 自检文本 | 打死的固定中英混合短文本（写在常量里） | 保证 cosine 比较可复现 |

## Architecture

### 模块边界

```text
electron/inference/
  modelManifest.js          # 静态清单：embed = bge-m3 不变；rerank 改为 v2-m3
  modelManager.js           # 新增 purgeStaleRepos(knownRepos)
  inferenceProtocol.js      # init 消息 payload 新增 devicePreference 字段
  inferenceWorker.js        # 新增 EP 选择 + 自检 + 回退逻辑
  inferenceClient.js        # 把 devicePreference 透传给 worker init；保持对外 API 不变
  epSelfCheck.js            # 新增：自检参考向量 / 阈值 / 比较函数（纯函数，可单测）

electron/main.js
  - app.whenReady() 内：
    - 调 modelManager.purgeStaleRepos([manifest.embed.repo, manifest.rerank.repo]) 一次
    - 读 settings.forceCpuInference 决定 devicePreference 初值（'cpu' or 'coreml-auto'）
    - 把 devicePreference 注入 createInferenceClient
```

### EP 选择 + 自检状态机

```text
init(payload) →
  if devicePreference === 'cpu':
    load CPU pipelines (现状)
    activeDevice = 'cpu'
  else if devicePreference === 'coreml-auto' and process.platform === 'darwin':
    try:
      load CoreML pipelines
      runEmbedSelfCheck()  → cosine 比对 vs CPU 参考向量
      runRerankSelfCheck() → logits 绝对差比对 vs CPU 参考 logits
      if both pass: activeDevice = 'coreml'
      else: discard CoreML, load CPU, activeDevice = 'cpu' (reason 上报)
    catch (EP not available / load error):
      load CPU pipelines, activeDevice = 'cpu' (reason 上报)
  return { ready: true, activeDevice, fallbackReason? }

runtime:
  embed/rerank 调用如果在 CoreML 路径下抛 ORT 错误 →
    sticky-fallback: 标记 stickyFallback=true，本进程余下生命周期所有调用走 CPU
    丢弃 CoreML pipeline 引用（释放内存），重新 lazy-load CPU pipeline
    回报 progress: { stage: 'ep-runtime-fallback', reason }
```

CoreML 参考向量怎么来？两个方案：

- **A**：在 worker 启动时先用 CPU 跑一次自检文本拿到参考，再 load CoreML 比对。需要瞬时同时持有两套 pipeline（约 1.5GB → 2GB 内存峰值）。
- **B**（采纳）：把 CPU 参考向量 / 参考 logits **预先离线计算好**，写进 `epSelfCheck.js` 常量。开发者升级 embed/rerank 模型时手动跑一次脚本更新常量。优点：内存峰值不变，启动快。缺点：每次模型升级要重跑脚本。

采纳 B。脚本是 `scripts/regen-ep-selfcheck-reference.js`，输出一段可直接粘进 `epSelfCheck.js` 的常量；CI 不强制跑（开发者升级模型时手工跑）。

### reranker 升级实现

1. `scripts/probe-model-manifest.js` 增补对 `onnx-community/bge-reranker-v2-m3-ONNX` 的探测分支；运行一次（手工，与现有流程一致）。
2. `modelManifest.js` 的 `rerank` 整段替换。schemaVersion（如有，目前 `indexProfile` 里有，跟 embedding 强相关 → 不动）。
3. `crossEncoderModel.js`：`DEFAULT_MODEL_ID = 'onnx-community/bge-reranker-v2-m3-ONNX'`（这个常量目前只用于注释/默认值，实际加载从 manifest 走，不影响行为，但保持一致）。
4. `modelManager.purgeStaleRepos(knownRepos)`：扫 `userData/models/transformers/Xenova/`、`userData/models/transformers/BAAI/` 等组织目录，删除不在 `knownRepos` 集合内的 repo 子树。**在 `createInferenceClient` 之前调用，避免与 worker 启动并发**。purge 失败（权限/锁）只记日志，不中断启动。
5. `eval-rerank-batch-vs-single.js`、`eval-perf-baseline.js` 重跑取新基线，把 perf 目标里 `single rerank < 50ms` / `rerank 20 < 200ms` 必要时上调（v2-m3 体积近似，预计变化不大）。

## Data Flow

### 启动期

```text
app.whenReady()
  ├─ modelManager = createModelManager({ userDataDir, manifest, ... })
  ├─ modelManager.purgeStaleRepos([
  │     manifest.embed.repo,    // 'Xenova/bge-m3'
  │     manifest.rerank.repo,   // 'onnx-community/bge-reranker-v2-m3-ONNX'
  │  ])                          // 同步 rm -rf 旧 bge-reranker-base
  ├─ devicePreference = settings.forceCpuInference ? 'cpu' : 'coreml-auto'
  ├─ inferenceClient = createInferenceClient({ modelManager, spawnWorker, manifest, devicePreference })
  └─ first ensureReady() → worker init → 内部跑 EP 自检 → progress 事件回主进程 → 转发到 renderer
```

renderer 看到 progress 时不阻塞 UI，仅在 `inference:progress` 通道里多了 `{ stage: 'ep-selected', activeDevice }` / `{ stage: 'ep-fallback', reason }` 两个事件类型。`InferenceStatusBanner.vue` **不**展示 EP 信息（无关用户决策），只保留现有 ready 状态语义。

### 推理期

CoreML 与 CPU 推理对调用方完全透明。`embed()` / `rerank()` 签名不变，返回 payload 不变。trace 不增加 EP 字段（保持现有 vector trace schema 稳定）；EP 信息只在 inferenceClient 自己的 `getDiagnostics()`（新增，可选）里暴露。

## Error Handling

| 场景 | 行为 |
|---|---|
| `purgeStaleRepos` 删除失败（文件锁 / 权限） | 记日志、继续启动；下次启动再试 |
| CoreML EP 在 ORT 不可用（旧 macOS / Node 版本） | catch，自动回退 CPU + 上报 reason: `'ep-unavailable'` |
| CoreML 自检 cosine 低于阈值 | 丢弃 CoreML pipeline，加载 CPU，上报 reason: `'selfcheck-cosine-low'` + 实测值 |
| CoreML 推理期抛 ORT 错误 | sticky-fallback：本进程后续都走 CPU；当前 in-flight 请求重试一次 CPU 后 resolve；reject 当前请求若重试也失败 |
| 自检参考常量缺失（开发者忘了跑 regen 脚本） | worker 启动直接强制 CPU 模式，上报 reason: `'selfcheck-reference-missing'` |
| forceCpuInference=true | 跳过自检，直接 CPU；不上报 fallback（用户主动选择） |
| reranker 新模型下载失败 | 现有 `modelManager.ensureReady` 已处理；首次启动若下载失败现有 `MirrorUnreachableError` 走原路径 |

## Testing

### 单元测试

- `epSelfCheck.test.js`：`cosineEmbed(actual, ref) >= 0.999` 通过；低于阈值返回明确 reason；rerank 绝对差比较同理。
- `modelManager.test.js`：`purgeStaleRepos` 行为表 —— 给定一棵假目录树和一组 known repos，验证保留 / 删除集合正确；权限错误时返回 false 不抛。
- `inferenceWorker.test.js`：用伪 transformersLoader 注入"会失败的 CoreML 加载器"和"会成功的 CPU 加载器"，验证自动回退路径和 reason 上报；验证 sticky-fallback 在第二次 embed 直接走 CPU。
- `inferenceClient.test.js`：透传 `devicePreference` 给 init payload；activeDevice 通过新 `getDiagnostics()` 可读。

### Evaluation 重跑

- `eval:rag:baseline` / `eval:rag:retrieval`：reranker 升级后召回 / nDCG 基线重测，写入对应 results。允许微调（升级目的就是质量更高），但不能跌破现有水位。
- `eval:rerank-batch`：对新 reranker 保持 `maxDiff < 1e-4` 与 speedup ≥ 2×（spec ≥ 3×）。
- `eval:perf`：CoreML 路径与 CPU 路径分别跑一次（环境变量 `INFERENCE_DEVICE_PREFERENCE=cpu` / `coreml-auto`），都满足现有 perf 门槛。CoreML 预期 embed 提速 1.5–3×，但本期**不**把"必须更快"作为强校验，只记录。

### 手工验证

- M 系列 mac 上启动 app：观察 `inference:progress` 含 `ep-selected: coreml`，RAG 查询正常。
- Intel mac / 在 Apple Silicon 上设 `forceCpuInference: true`：观察 `ep-selected: cpu`，RAG 查询正常。
- 模拟自检失败：临时把 `epSelfCheck.js` 阈值改为 0.99999 → 启动时回退 CPU，无崩溃。

## Migration & Rollout

- 包含一次 `modelManifest.js` 改动（rerank 段替换） → `npm install` 不变 → 用户首启时新 reranker 自动下载（279MB+，与旧版本同级），旧 reranker 被 purge。
- 用户已下载 embed 模型不变 → 已有 LanceDB 索引无需重建。
- 仅 macOS 用户感知 CoreML 启用（如果他们看 log）；Windows / Linux 完全 no-op。
- 失败回退路径全程不抛错给 renderer，已有 `InferenceStatusBanner` 行为不变。

## Open Questions

(无；澄清阶段决定项已全部落入 Decisions)

## Acceptance Criteria

实现完成的判定：

1. macOS 启动 app（Apple Silicon 为主验证目标，Intel mac 同样应能加载 CoreML，但加速效果不保证），进程 `inference:progress` 至少出现一次 `{ stage: 'ep-selected', activeDevice: 'coreml' }`，且后续 RAG 查询全部走 CoreML（通过 `getDiagnostics().activeDevice` 验证）。
2. `forceCpuInference: true` 时 `activeDevice` 始终是 `'cpu'`，无自检事件。
3. `eval:rerank-batch` 用 v2-m3 + CoreML 路径：`maxDiff < 1e-4` 通过；speedup ≥ 2×。
4. `eval:perf` CoreML 与 CPU 两种 mode 都通过现有阈值。
5. 首启时 `userData/models/transformers/Xenova/bge-reranker-base/` 被删除（如果之前存在）；启动日志含一行 `purged stale repo: Xenova/bge-reranker-base`。
6. 全部新单测通过：`test:rag` / `test:rag-retrieval` / `test:embedding` 不退化。
7. Windows / Linux 上 CI（如果有）/ 手测无任何 EP 相关日志或行为变化。
