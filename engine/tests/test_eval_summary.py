import sys
from pathlib import Path

# scripts/ is not a package: put it on the path to test the pure helpers of the maintainer's eval script
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import eval as eval_script  # noqa: E402

RESPONSE = {
    "usage": [
        {"model": "fast-m", "input_tokens": 100, "output_tokens": 10},
        {"model": "fast-m", "input_tokens": 50, "output_tokens": 5},
        {"model": "strong-m", "input_tokens": 200, "output_tokens": 20},
    ],
}


def test_summarize_groups_calls_by_model():
    assert eval_script.summarize_usage(RESPONSE) == {
        "fast-m": {"calls": 2, "input": 150, "output": 15},
        "strong-m": {"calls": 1, "input": 200, "output": 20},
    }


def test_summarize_tolerates_a_response_without_usage():
    assert eval_script.summarize_usage({}) == {}


def test_format_line_names_models_and_says_calls_not_documents():
    line = eval_script.format_models_line(eval_script.summarize_usage(RESPONSE))
    assert "fast-m 2 calls 150/15 tok" in line
    assert "strong-m 1 call 200/20 tok" in line
    assert "model calls" in line


def test_format_line_empty_for_no_usage():
    assert eval_script.format_models_line({}) == ""
