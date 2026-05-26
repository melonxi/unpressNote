// electron/inference/modelManifest.js
/**
 * 模型清单：repo + revision (commit sha) 锁定，sha256 校验。
 * 由 scripts/probe-model-manifest.js 探测真实数据后填入。
 * 升级模型 = 重跑脚本 + 改本文件 + 改 schemaVersion → 触发用户索引重建。
 */
module.exports = {
  "embed": {
    "repo": "Xenova/bge-m3",
    "revision": "4de13258303883538bd53b696b452bf8099f0858",
    "dtype": "q8",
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
    "repo": "Xenova/bge-reranker-base",
    "revision": "280bcc27a84e0b898c251e06fddb25171bd9b101",
    "dtype": "q8",
    "files": [
      {
        "name": "tokenizer.json",
        "sha256": "48564c5c7d3fa64d85d95e65414a542385f88b0f128fd8d4163fd7a57f2be05c",
        "bytes": 17098079
      },
      {
        "name": "tokenizer_config.json",
        "sha256": "a1d6bc8734a6f635dc158508bef000f8e2e5a759c7d92f984b2c86e5ff53425b",
        "bytes": 443
      },
      {
        "name": "config.json",
        "sha256": "b6575b9d5be20d6747417c8e20c5a0db1636356e0b6d422d7244c628423c4d4c",
        "bytes": 782
      },
      {
        "name": "special_tokens_map.json",
        "sha256": "d5469a60db23249c7f8945013d78df30b44b6bf686c6bb4740f4223f77b1b535",
        "bytes": 279
      },
      {
        "name": "onnx/model_quantized.onnx",
        "sha256": "dd98f3e67837d23210a6b7550c08cced4f61845b940ac45be3565840a10f3244",
        "bytes": 279301077
      }
    ],
    "totalBytes": 296400660
  }
}
