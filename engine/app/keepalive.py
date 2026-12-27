"""Keeps the Anthropic prompt cache warm on a production engine (config.keepalive_enabled).

A cache entry that expired is written again by the next document at 25x the price of a
read, and with documents minutes or hours apart that was most of a document's cost
(config.py, "Anthropic prompt cache"). One round refreshes every cached prefix a read can
start with; a round costs a cache read per prefix, and the first one after a start pays the
writes so that no document does. No document, image or field is involved: a round sends
the system prompts and the word "ping"."""

import asyncio
import logging

import anthropic

from . import config
from .reading.backend_anthropic import keep_warm
from .reading.prompts import (
    CHEQUE_SYSTEM_PROMPT,
    CLASSIFY_SYSTEM_PROMPT,
    PAGE_SEFACH_SYSTEM_PROMPT,
    SEFACH_SYSTEM_PROMPT,
    SYSTEM_PROMPT,
)
from .reading.schemas_flat import page_with_sefach_schema
from .schemas import AnthropicPageExtraction, ChequeExtraction, FrameClass, SefachExtraction

log = logging.getLogger("makor.keepalive")

# The reader's cached prefixes: (system prompt, schema) as _extract_anthropic sends them.
# ID_REREAD_PROMPT is absent on purpose: it is below the API's minimum cacheable length,
# so it is never cached and there is nothing to keep. LICENSE_SYSTEM_PROMPT is absent because
# licences are rare: a write per licence costs less than keeping its prefix warm around the clock.
READS = (
    (PAGE_SEFACH_SYSTEM_PROMPT, page_with_sefach_schema()),
    (SYSTEM_PROMPT, AnthropicPageExtraction),
    (SEFACH_SYSTEM_PROMPT, SefachExtraction),
    (CHEQUE_SYSTEM_PROMPT, ChequeExtraction),
)


async def warm_once() -> None:
    """One round. A prefix that fails is logged and the round goes on: a refused ping must
    cost the other prefixes nothing, and the next document simply pays its own write."""
    reader, classifier = config.keepalive_models()
    calls = [(system, schema, reader, config.ANTHROPIC_EFFORT or None) for system, schema in READS]
    if config.CLASSIFY:
        calls.append((CLASSIFY_SYSTEM_PROMPT, FrameClass, classifier, config.CLASSIFY_EFFORT or None))
    for system, schema, model, effort in calls:
        try:
            await keep_warm(system, schema, model, effort)
        except anthropic.APIStatusError as exc:
            log.warning("keepalive schema=%s failed: %s (%d)", schema.__name__, type(exc).__name__, exc.status_code)
        except anthropic.APIError as exc:  # connection errors and timeouts carry no status
            log.warning("keepalive schema=%s failed: %s", schema.__name__, type(exc).__name__)


async def run_forever() -> None:
    """main.py's lifespan runs this as a task and cancels it on shutdown."""
    while True:
        await warm_once()
        await asyncio.sleep(config.ANTHROPIC_KEEPALIVE_MINUTES * 60)
