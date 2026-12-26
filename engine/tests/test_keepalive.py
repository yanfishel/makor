"""The Anthropic prompt cache's keep-alive: which TTL a call's system prompt carries
(config.cache_control), that a ping sends a read's exact prefix (backend_anthropic), and
that a round survives a failing prefix (keepalive.warm_once). No API call is made."""

import asyncio
import json
from types import SimpleNamespace

import anthropic
import httpx
import httpx2
import pytest

from app import config, keepalive, main, reading
from app.reading import RunOptions
from app.reading.backend_anthropic import _anthropic_parse, keep_warm
from app.reading.prompts import SEFACH_SYSTEM_PROMPT
from app.reading.schemas_flat import page_with_sefach_schema
from app.schemas import AnthropicPageExtraction, ChequeExtraction, FrameClass, SefachExtraction
from tests.test_anthropic_path import _empty

LONG = {"type": "ephemeral", "ttl": "1h"}
SHORT = {"type": "ephemeral"}


@pytest.fixture
def prod(monkeypatch):
    """A production engine on the Anthropic backend with its own key: the keep-alive is on."""
    monkeypatch.setattr(config, "ENV", "prod")
    monkeypatch.setattr(config, "ENGINE_SECRET", "s3cret")
    monkeypatch.setattr(config, "BACKEND", "anthropic")
    monkeypatch.setattr(config, "MODEL", "claude-opus-5-6")
    monkeypatch.setattr(config, "CLASSIFIER_MODEL", "")
    monkeypatch.setattr(config, "ANTHROPIC_KEEPALIVE_MINUTES", 50)
    monkeypatch.setenv("ANTHROPIC_API_KEY", "sk-ant-test")


def _client(monkeypatch, sink: list, answer=None):
    async def parse(**kwargs):
        sink.append(kwargs)
        if isinstance(answer, Exception):
            raise answer
        return SimpleNamespace(stop_reason="max_tokens", stop_details=None, parsed_output=answer, usage=None)

    client = SimpleNamespace(messages=SimpleNamespace(parse=parse))
    monkeypatch.setattr(reading.backend_anthropic, "get_client", lambda api_key=None: client)


def test_the_long_ttl_is_only_for_what_the_keepalive_refreshes(prod):
    assert config.keepalive_enabled()
    assert config.cache_control("claude-opus-5-6", engine_key=True) == LONG
    # A caller's key is another organisation's cache; a model picked in settings is not pinged.
    assert config.cache_control("claude-opus-5-6", engine_key=False) == SHORT
    assert config.cache_control("claude-sonnet-5-6", engine_key=True) == SHORT


@pytest.mark.parametrize("name, value", [("ENV", "dev"), ("BACKEND", "ollama"), ("ANTHROPIC_KEEPALIVE_MINUTES", 0)])
def test_the_keepalive_is_off_outside_a_production_anthropic_engine(prod, monkeypatch, name, value):
    monkeypatch.setattr(config, name, value)
    assert not config.keepalive_enabled()
    assert config.cache_control("claude-opus-5-6", engine_key=True) == SHORT


def test_the_keepalive_is_off_without_the_engines_own_key(prod, monkeypatch):
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    monkeypatch.delenv("ANTHROPIC_AUTH_TOKEN", raising=False)
    assert not config.keepalive_enabled()


@pytest.mark.parametrize("minutes", [-1, 60, 90])
def test_an_interval_that_outlives_the_cache_entry_fails_the_boot(prod, monkeypatch, minutes):
    monkeypatch.setattr(config, "ANTHROPIC_KEEPALIVE_MINUTES", minutes)
    with pytest.raises(RuntimeError, match="MAKOR_ANTHROPIC_KEEPALIVE_MIN"):
        config.check_startup()


def _wire(monkeypatch, bodies: list, usage: dict | None = None):
    """The real SDK client over a transport that records each request body and answers a
    message cut at its first token, as the API answers a ping."""
    answer = {"id": "msg_1", "type": "message", "role": "assistant", "model": "claude-opus-5-6",
              "content": [{"type": "text", "text": "{"}], "stop_reason": "max_tokens", "stop_sequence": None,
              "usage": usage or {"input_tokens": 8, "output_tokens": 1}}

    def handler(request):
        bodies.append(json.loads(request.content))
        return httpx2.Response(200, json=answer)

    client = anthropic.AsyncAnthropic(api_key="sk-ant-test", http_client=httpx2.AsyncClient(transport=httpx2.MockTransport(handler)))
    monkeypatch.setattr(reading.backend_anthropic, "get_client", lambda api_key=None: client)


def test_a_ping_sends_the_prefix_of_the_read_it_keeps_warm(prod, monkeypatch):
    """The cache matches on everything in front of the user message. A ping whose model,
    effort, system block or schema differed from the read's would refresh an entry no
    document ever reads — so the two are compared as the SDK puts them on the wire: the
    read goes through `parse`, the ping through `create`."""
    bodies: list = []
    _wire(monkeypatch, bodies)
    options = RunOptions.resolve("anthropic", None, None)

    async def read():
        token = reading._options.set(options)
        try:
            await _anthropic_parse("img", SEFACH_SYSTEM_PROMPT, "Extract all fields from this sefach sheet.", SefachExtraction)
        except ValueError:
            pass  # the canned answer is one token; only the request matters here
        finally:
            reading._options.reset(token)

    asyncio.run(read())
    asyncio.run(keep_warm(SEFACH_SYSTEM_PROMPT, SefachExtraction, options.model, config.ANTHROPIC_EFFORT or None))
    sent, ping = bodies
    for key in ("model", "output_config", "system"):
        assert ping[key] == sent[key], key
    assert sent["output_config"]["format"]["type"] == "json_schema"
    assert ping["system"][0]["cache_control"] == LONG
    assert ping["max_tokens"] == 1
    assert ping["messages"] == [{"role": "user", "content": [{"type": "text", "text": "ping"}]}]  # no image, no document


def test_a_callers_key_keeps_the_short_ttl_on_its_reads(prod, monkeypatch):
    sink: list = []
    _client(monkeypatch, sink, _empty(SefachExtraction, document_type="other"))

    async def read():
        token = reading._options.set(RunOptions.resolve("anthropic", None, "sk-ant-caller"))
        try:
            await _anthropic_parse("img", SEFACH_SYSTEM_PROMPT, "user", SefachExtraction)
        finally:
            reading._options.reset(token)

    asyncio.run(read())
    assert sink[0]["system"][0]["cache_control"] == SHORT


def test_a_ping_logs_its_counts_though_its_one_token_is_not_json(prod, monkeypatch, caplog):
    # The counts are how a deployment sees the cache hold: a read on every round after the first.
    bodies: list = []
    _wire(monkeypatch, bodies, {"input_tokens": 8, "output_tokens": 1, "cache_read_input_tokens": 4088, "cache_creation_input_tokens": 0})
    with caplog.at_level("INFO", logger="makor.usage"):
        asyncio.run(keep_warm(SEFACH_SYSTEM_PROMPT, SefachExtraction, "claude-opus-5-6", "medium"))
    assert "schema=SefachExtraction input_tokens=8 output_tokens=1 cache_read_tokens=4088 cache_write_tokens=0" in caplog.text


def _warmed(monkeypatch, fail: type | None = None, error: Exception | None = None) -> list:
    calls: list = []

    async def warm(system, schema, model, effort):
        calls.append((schema, model, effort))
        if schema is fail:
            raise error

    monkeypatch.setattr(keepalive, "keep_warm", warm)
    return calls


def test_a_round_refreshes_every_cached_prefix_with_the_settings_its_read_uses(prod, monkeypatch):
    monkeypatch.setattr(config, "CLASSIFY", True)
    monkeypatch.setattr(config, "ANTHROPIC_EFFORT", "medium")
    monkeypatch.setattr(config, "CLASSIFY_EFFORT", "low")
    calls = _warmed(monkeypatch)
    asyncio.run(keepalive.warm_once())
    assert calls == [
        (page_with_sefach_schema(), "claude-opus-5-6", "medium"),
        (AnthropicPageExtraction, "claude-opus-5-6", "medium"),
        (SefachExtraction, "claude-opus-5-6", "medium"),
        (ChequeExtraction, "claude-opus-5-6", "medium"),
        (FrameClass, "claude-opus-5-6", "low"),
    ]


def test_a_round_skips_the_classifier_when_it_is_off(prod, monkeypatch):
    calls = _warmed(monkeypatch)  # conftest turns CLASSIFY off
    asyncio.run(keepalive.warm_once())
    assert FrameClass not in [schema for schema, _, _ in calls]


def test_a_failing_prefix_does_not_stop_the_round(prod, monkeypatch, caplog):
    request = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    error = anthropic.RateLimitError("rate limited", response=httpx.Response(429, request=request), body=None)
    calls = _warmed(monkeypatch, fail=AnthropicPageExtraction, error=error)
    with caplog.at_level("WARNING", logger="makor.keepalive"):
        asyncio.run(keepalive.warm_once())
    assert [schema for schema, _, _ in calls] == [page_with_sefach_schema(), AnthropicPageExtraction, SefachExtraction, ChequeExtraction]
    assert "RateLimitError (429)" in caplog.text


def test_the_engine_starts_the_keepalive_only_when_enabled_and_stops_it_on_shutdown(prod, monkeypatch):
    state = {"started": 0, "cancelled": 0}

    async def forever():
        state["started"] += 1
        try:
            await asyncio.sleep(3600)
        except asyncio.CancelledError:
            state["cancelled"] += 1
            raise

    monkeypatch.setattr(keepalive, "run_forever", forever)

    async def boot():
        async with main.lifespan(main.app):
            await asyncio.sleep(0)  # let the task start

    asyncio.run(boot())
    assert state == {"started": 1, "cancelled": 1}
    monkeypatch.setattr(config, "ANTHROPIC_KEEPALIVE_MINUTES", 0)
    asyncio.run(boot())
    assert state["started"] == 1
