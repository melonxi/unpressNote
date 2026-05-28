// electron/inference/modelManifest.js
/**
 * 模型清单：repo + revision (commit sha) 锁定，sha256 校验。
 * 由 scripts/probe-model-manifest.js 探测真实数据后填入。
 * 升级 embed 模型 = 重跑脚本 + 改本文件 + 改 schemaVersion → 触发用户索引重建。
 * 升级 rerank 模型 = 重跑脚本 + 改本文件（indexProfile 不含 rerank 字段，索引不重建）。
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
    "repo": "onnx-community/bge-reranker-v2-m3-ONNX",
    "revision": "6f5ff65298512715a1e669753bc754d2bc8f367b",
    "dtype": "q8",
    "files": [
      {
        "name": "tokenizer.json",
        "sha256": "8bf8afbfd11306bd872018c53bfdf2e160a56f8edbcf49933324404791c148d3",
        "bytes": 17082900
      },
      {
        "name": "tokenizer_config.json",
        "sha256": "b87c8703482b0300d3da30e201519aa641f6a450f5eb5bf1e624afbf70c74d80",
        "bytes": 1203
      },
      {
        "name": "config.json",
        "sha256": "122e922dcfed6503c8721e6fe1daf090340c3d95ca7f3aa3a72730b321a51cfd",
        "bytes": 848
      },
      {
        "name": "special_tokens_map.json",
        "sha256": "8c785abebea9ae3257b61681b4e6fd8365ceafde980c21970d001e834cf10835",
        "bytes": 964
      },
      {
        "name": "onnx/model_quantized.onnx",
        "sha256": "912fc1215c2dbff6499700534bd8d31253af01573861abbfc43afd1fab6cce5d",
        "bytes": 570727094
      }
    ],
    "totalBytes": 587813009
  }
}
