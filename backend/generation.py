"""Ground a quantized FLAN-T5 decoder in a small catalogue of authorized statements."""

from functools import lru_cache
from pathlib import Path


@lru_cache
def local_model():
    import ctranslate2
    import sentencepiece

    folder = Path(__file__).resolve().parents[1] / "models" / "flan-t5-small-int8"
    tokenizer = sentencepiece.SentencePieceProcessor(
        model_file=str(folder / "spiece.model")
    )
    model = ctranslate2.Translator(
        str(folder), device="cpu", compute_type="int8", intra_threads=2
    )
    return tokenizer, model


def lead_sentence(question, statements):
    tokenizer, model = local_model()
    prompt = (
        "Answer the question by quoting one sentence from the context. "
        + question
        + " Context: "
        + " ".join(statements)
    )
    source = tokenizer.encode(prompt, out_type=str)[:510] + ["</s>"]
    generated = model.translate_batch([source], beam_size=2, max_decoding_length=90)[
        0
    ].hypotheses[0]
    answer = tokenizer.decode(generated)
    if answer in statements:
        return statements.index(answer)
    # Choose the most likely admissible complete sentence when free decoding
    # paraphrases the evidence. Length normalization avoids a short-answer bias.
    targets = [tokenizer.encode(sentence, out_type=str) for sentence in statements]
    scores = model.score_batch([source] * len(targets), targets)
    return max(
        range(len(scores)),
        key=lambda i: sum(scores[i].log_probs) / max(len(scores[i].log_probs), 1),
    )
