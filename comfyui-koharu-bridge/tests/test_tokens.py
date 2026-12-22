import os
import sys

BRIDGE_DIR = os.path.dirname(os.path.dirname(os.path.realpath(__file__)))
sys.path[:0] = [sys.argv.pop(1), BRIDGE_DIR]

from comfy.cli_args import args  # noqa: E402

args.cpu = True

from comfy.text_encoders.anima import AnimaTokenizer  # noqa: E402
from comfy.text_encoders.moss_image import MOSSImageTokenizer  # noqa: E402

from src.tokens import count_tokens  # noqa: E402

PROMPTS = [
    "1girl",
    "masterpiece, best quality, score_7, 1girl, (silver hair:1.2), red coat",
    "She rests her hands on her lap while soft light falls across the park.",
    '{"summary": {"caption": "A poster"}, "items": [{"bbox": [-512, 0, 40, 9]}]}',
    "夜の庭で少女が笑う。",
]


def test_anima_matches_the_text_encoder_input():
    tokenizer = AnimaTokenizer()
    expected = [
        len(tokenizer.tokenize_with_weights(prompt)["qwen3_06b"][0])
        for prompt in PROMPTS
    ]
    assert count_tokens("anima", PROMPTS) == expected


def test_moss_counts_the_prompt_without_the_chat_template():
    encoder = MOSSImageTokenizer().qwen35_9b.tokenizer
    expected = [len(encoder(prompt)["input_ids"]) for prompt in PROMPTS]
    assert count_tokens("moss", PROMPTS) == expected


def test_blank_prompts_have_no_tokens():
    assert count_tokens("anima", ["", "  \n"]) == [0, 0]
    assert count_tokens("moss", ["", "  \n"]) == [0, 0]


test_anima_matches_the_text_encoder_input()
test_moss_counts_the_prompt_without_the_chat_template()
test_blank_prompts_have_no_tokens()
print("ok")
