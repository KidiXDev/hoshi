import threading
from functools import lru_cache

import folder_paths

PROFILES = ("anima", "moss")
tokenizer_lock = threading.Lock()


@lru_cache(maxsize=len(PROFILES))
def load_tokenizer(profile):
    embeddings = folder_paths.get_folder_paths("embeddings")
    if profile == "moss":
        from comfy.text_encoders.moss_image import MOSSImageTokenizer

        return MOSSImageTokenizer(embedding_directory=embeddings)

    from comfy.text_encoders.anima import Qwen3Tokenizer

    return Qwen3Tokenizer(embedding_directory=embeddings)


def encoded_length(tokenizer, text):
    encoded = tokenizer.tokenize_with_weights(text)
    batches = next(iter(encoded.values())) if isinstance(encoded, dict) else encoded
    return sum(len(batch) for batch in batches)


def count_tokens(profile, texts):
    with tokenizer_lock:
        tokenizer = load_tokenizer(profile)
        template_length = encoded_length(tokenizer, "") if profile == "moss" else 0
        return [
            encoded_length(tokenizer, text) - template_length if text.strip() else 0
            for text in texts
        ]
