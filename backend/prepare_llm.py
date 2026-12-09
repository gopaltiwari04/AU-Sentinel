"""Download the exact public local copilot checkpoint, without executing remote code."""

from huggingface_hub import snapshot_download

if __name__ == "__main__":
    snapshot_download(
        "google/flan-t5-small",
        revision="0fc9ddf78a1e988dac52e2dac162b0ede4fd74ab",
        allow_patterns=[
            "config.json",
            "generation_config.json",
            "model.safetensors",
            "tokenizer.json",
            "tokenizer_config.json",
            "spiece.model",
            "special_tokens_map.json",
        ],
    )
