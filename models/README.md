# Modelos do leitor de etiquetas

Os dois modelos são o PP-OCRv6 tiny, do projeto [PaddleOCR](https://github.com/PaddlePaddle/PaddleOCR), sob a licença Apache 2.0 (texto em [v6/LICENSE](v6/LICENSE)).

| Arquivo | Origem | Mudança |
| --- | --- | --- |
| `v6/find-text.onnx` | `PP-OCRv6_tiny_det_onnx_infer/inference.onnx` | Só o nome |
| `v6/read-text.onnx` | `PP-OCRv6_tiny_rec_onnx_infer/inference.onnx` | Só o nome |
| `v6/letters.json` | A lista de letras do `inference.yml` do modelo que lê | Passada para JSON |

O aparelho guarda estes arquivos pelo endereço. Um modelo novo entra em outra pasta (`v7/`), nunca por cima.
