# FLAN-T5 Small

The bundled language model is an int8 CTranslate2 conversion of Google's FLAN-T5 Small. The source checkpoint revision is `0fc9ddf78a1e988dac52e2dac162b0ede4fd74ab`. The conversion changes the serialization format and quantizes the weights for CPU inference. See the [upstream model card](https://huggingface.co/google/flan-t5-small) and the accompanying Apache License 2.0 in `LICENSE.txt`.

To rebuild the directory, download the checkpoint with `python -m backend.prepare_llm`, install the optional conversion dependencies in `backend/requirements-local-llm.txt`, then run `ct2-transformers-converter --model <snapshot-directory> --output_dir <new-directory> --quantization int8 --copy_files spiece.model`.

