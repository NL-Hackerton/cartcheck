#!/usr/bin/env bash
# Mirror the browser model files for local testing or self-hosting.
# usage: eval/fetch_model.sh <dest dir>   (e.g. app/public/models)
# The app loads from this mirror when opened with ?model=local; otherwise it uses the Hugging Face Hub.
set -euo pipefail
DEST="${1:-app/public/models}"
fetch() {  # repo, files...
  local repo="$1"; shift
  mkdir -p "$DEST/$repo/onnx"
  for f in "$@"; do
    curl -sSL --retry 5 --retry-delay 3 -C - -o "$DEST/$repo/$f" "https://huggingface.co/$repo/resolve/main/$f"
    echo "ok $repo/$f $(wc -c < "$DEST/$repo/$f")"
  done
}
fetch onnx-community/owlv2-base-patch16-ensemble-ONNX config.json preprocessor_config.json special_tokens_map.json \
  tokenizer.json tokenizer_config.json vocab.json merges.txt onnx/model_q4f16.onnx onnx/model_quantized.onnx
fetch onnx-community/siglip2-base-patch16-224-ONNX config.json preprocessor_config.json onnx/vision_model_q4.onnx
