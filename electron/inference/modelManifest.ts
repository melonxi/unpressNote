// electron/inference/modelManifest.js
/**
 * 模型清单：repo + revision (commit sha) 锁定，sha256 校验。
 * 由 scripts/probe-model-manifest.js 探测真实数据后填入。
 * 升级 embed 模型 = 重跑脚本 + 改本文件 + 改 schemaVersion → 触发用户索引重建。
 * 升级 rerank 模型 = 重跑脚本 + 改本文件（indexProfile 不含 rerank 字段，索引不重建）。
 */
interface ModelManifestFile {
  name: string
  sha256: string
  bytes: number
}

interface ModelManifestEntry {
  repo: string
  revision: string
  dtype: string
  files: ModelManifestFile[]
  totalBytes: number
  dims?: number
}

interface ModelManifest {
  embed: ModelManifestEntry
  rerank: ModelManifestEntry
}

const modelManifest: ModelManifest = {
  "embed": {
    "repo": "Xenova/bge-m3",
    "revision": "4de13258303883538bd53b696b452bf8099f0858",
    "dtype": "q8",
    "dims": 1024,
    "files": [
      {
        "name": "tokenizer.json",
        "sha256": "6710678b12670bc442b99edc952c4d996ae309a7020c1fa0096dd245c2faf790",
        "bytes": 17082821
      },
      {
        "name": "tokenizer_config.json",
        "sha256": "7e4c1cc848840aeccdd763458c18dd525eb0f795c992e00ebe9c28554e7db2d4",
        "bytes": 1173
      },
      {
        "name": "config.json",
        "sha256": "734a79bf12d388c1467a4e3ab625f45de7f6906cffcfb93a1eca1787504bed95",
        "bytes": 770
      },
      {
        "name": "special_tokens_map.json",
        "sha256": "8c785abebea9ae3257b61681b4e6fd8365ceafde980c21970d001e834cf10835",
        "bytes": 964
      },
      {
        "name": "onnx/model_quantized.onnx",
        "sha256": "0826f8c1ab9edf1801db86c61919d4d108e8bfc0b809ec823ad366882ff0b77d",
        "bytes": 569694530
      }
    ],
    "totalBytes": 586780258
  },
  "rerank": {
    "repo": "onnx-community/bge-reranker-base-ONNX",
    "revision": "f131ae72114cb18333648a2ee6b0942849e8ab95",
    "dtype": "q8",
    "files": [
      {
        "name": "tokenizer.json",
        "sha256": "14917dd757b81bc44d4af6b028367351702656670c1954e055dabdfcf21593cf",
        "bytes": 17082798
      },
      {
        "name": "tokenizer_config.json",
        "sha256": "8f0e65f245d8e127fb2796272e044e0764601b02237f2089b03b24ea317398c4",
        "bytes": 1201
      },
      {
        "name": "config.json",
        "sha256": "e019267cbd01ffff9e3994d735b8b7784b95610c5696e66fe4debab9e3b5ff27",
        "bytes": 845
      },
      {
        "name": "special_tokens_map.json",
        "sha256": "66e573bfc6c3b062381e41274f7fd4143daaf01926888ffbd880c87aa6368443",
        "bytes": 963
      },
      {
        "name": "onnx/model_quantized.onnx",
        "sha256": "46a1bb4cf46ff1e300d27589d620141fbf04fc0eaf8e7bb6dea5e044475ff387",
        "bytes": 279252659
      }
    ],
    "totalBytes": 296338466
  }
}

export = modelManifest
