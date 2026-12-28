# API reference

The web app serves the public API on your instance's origin; the extraction engine behind it
is never exposed. Every response is JSON. A running instance renders the same reference, with
copyable examples, at `/api-reference`.

This file and that page state the same facts: the page is built from `web/lib/api-reference.ts`
and `messages.docs`, so a change to an endpoint, a limit, an error code or the response
envelope edits both.

- [Authentication](#authentication)
- [Image requirements](#image-requirements)
- [Endpoints](#endpoints)
- [Client keys](#client-keys)
- [Limits](#limits)
- [Examples](#examples)
- [Response shape](#response-shape)
- [Registries check](#registries-check)
- [Errors](#errors)
- [Cost figures](#cost-figures)

## Authentication

Create a key under **API keys** in the app — it is shown once — and send it as a bearer
token. Keys work in both the cloud and the self-hosted variant. An admin or a manager issues a
client's keys on that client's page instead — see [Client keys](#client-keys).

```
Authorization: Bearer ak_…
```

On a self-hosted instance (`AUTH_MODE=none`) a request without a key is the instance's one
local user, unless another site's page sent it (`403 ORIGIN_FORBIDDEN`).

Key management (`/api/keys*`), client management (`/api/clients*`), reports (`/api/reports*`), the settings page's own routes (`/api/settings*`, including the
Anthropic key) and the registries status (`/api/registries`) are UI-only: they accept the
browser session and answer `403 SESSION_REQUIRED` to a bearer key. A key reads and changes
its owner's settings through `/api/v1/settings`.

## Image requirements

- One document per image or PDF page; only a PDF's first page is read. A card with its sefach
  sheet on one A4, or a cheque's front and back on one scan, count as one document.
- JPEG, PNG, WebP or PDF, up to 30 MB. Pages are downscaled to an A4-at-300-dpi long edge
  (3508 px) on ingest.
- 150 dpi or more. Below it a cheque loses the handwritten date and then the amount, and an
  old card its parents, sex and place of birth.
- The whole document in the frame, flat and evenly lit, no glare; a scan beats a photo.
- The response reports each document's estimated resolution in `regions[].dpi` and adds a
  warning below 150 dpi.

## Endpoints

### Extraction

| Method | Path | Description |
|---|---|---|
| `POST` | `/api/v1/extract` | Multipart `file` → the [response](#response-shape) plus `meta`: `document_id`, `mode`, `trial_remaining`, `backend`, `model`. Optional multipart `check_registries` — lower-case `true` / `false` only — runs or skips the [registries check](#registries-check) for this request, whatever the settings say. Optional multipart `model` — one of the cloud model choices (`claude-opus-5-6`, `claude-fable-5-2`, `claude-opus-5-5`, `claude-sonnet-5-6`, `claude-opus-5`, `claude-sonnet-5-5`, `claude-sonnet-5`, `claude-haiku-4-5`, the settings' `model_choices`) — reads this request with that model instead of the settings' one; it applies only on the anthropic backend, so a self-hosted instance on Ollama or with no backend chosen answers `400 INVALID_MODEL`, as does any other value. A client key cannot read the settings, so this is where it picks a model; the signed-in UI's stream takes the same field. |
| `GET` | `/api/v1/documents?limit=&offset=` | `{ items, total }`, newest first: id, timestamp, status, document type, verdict, mode, source, latency. Never document content. |
| `GET` | `/api/v1/documents/:id` | The stored result, decrypted — only if *store results* was on for that request (`404 NOT_STORED` otherwise). |
| `DELETE` | `/api/v1/documents/:id` | Deletes that stored result → `204`. |
| `DELETE` | `/api/v1/documents` | Deletes every stored result → `{ "deleted": n }`. |
| `GET` | `/api/v1/usage` | Mode (`local` / `trial` / `byok`), trial counters (`trial_remaining` is null and `unlimited` true when the server's key pays, with no trial cap), documents this month, lifetime total. With a [client key](#client-keys), that client's documents and `trial_docs` / `trial_used` / `trial_remaining` null. |

### Registries search

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/registries/search?id=&bank=&branch=&account=&name=` | Searches the downloaded registries like the Registries page: filled fields combine (AND), name words match as prefixes. → `groups[]`, sources with results first (`source`, `loaded`, `data_date`, `fetched_at`, `total`, `name_only`, `rows`), and `skipped[]` (`source`, `missing`: the filled fields that source does not carry). `name_only` marks a row of a designation list (NBCTF, WMD) matched by name alone, with no ID — verify it. Not counted as usage. |

### Exchange rates

Reference rates from five sources, each served as its file publishes it: Makor neither converts,
merges nor chooses between them. Not counted as usage.

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/rates` | Every source in order (`boi`, `fixer`, `oxr`, `frankfurter`, `coinmarket`) → `sources[]`: `source`, `base`, `direction`, `last_update`, `fetched_at`, `stale`, `count`, `error`. A source never loaded has nulls and `stale: true`. |
| `GET` | `/api/v1/rates/:source?format=json\|xml&download=1` | One source: the fields above without `count`, plus `rates[]` (`code`, `name` — null for `boi` —, `unit`, `rate`) in file order. `format=xml` returns the source file itself, byte for byte. `download=1` adds `Content-Disposition` (`<source>.json` / `.xml`). A source never loaded → `503 RATES_NOT_LOADED`, with `last_error` naming its last failed fetch (or null); an unknown id → `404 UNKNOWN_SOURCE`. |

- `direction` says how to read a row: `units_per_base` — 1 `base` buys `rate` units of `code`
  (`fixer`, `oxr`, `frankfurter`, base ILS); `base_per_unit` — `unit` units of `code` cost `rate`
  of `base` (`boi`, base ILS, where `unit` can be 100; `coinmarket`, base USD).
- `last_update` is the source's own stamp: an ISO instant in UTC, or for `boi` the rate date
  (`YYYY-MM-DD`). `fetched_at` is when Makor stored the rows. `stale` is true once `last_update`
  is older than the source's cadence allows (30 minutes for `fixer` up to 4 days for `boi`).
- `error` is the last fetch's failure, or null. Rows next to an error are the previous ones, still
  served.
- `format=xml`: `application/xml`, the source's own file format — `<CURRENCIES>`, `<LAST_UPDATE>`
  in Israeli time (`boi`: the rate date), `EXCHANGE` rows (`NAME`, `UNIT`, `CURRENCYCODE`, `RATE`)
  or, for `boi`, `CURRENCY` rows without `NAME`; rates printed as the source printed them.

```json
{ "source": "boi", "base": "ILS", "direction": "base_per_unit",
  "last_update": "2026-12-11", "fetched_at": "2026-12-11T17:20:01Z", "stale": false, "error": null,
  "rates": [ { "code": "JPY", "name": null, "unit": 100, "rate": 2.0657 } ] }
```

### Settings

| Method | Path | Description |
|---|---|---|
| `GET` | `/api/v1/settings` | `store_results`, `check_registries`, `backend`, `model`, `local_model`, plus `model_choices` and `default_model`. The Anthropic key is never shown. |
| `PATCH` | `/api/v1/settings` | JSON with any of those five fields → the same body as GET. In the cloud `model` must be one of `model_choices`; `backend` and `local_model` apply to a self-hosted instance only. A key may turn `store_results` off but not on (`403 SESSION_REQUIRED`, nothing applied): storing results is switched on in the signed-in UI only, so a leaked key cannot start keeping documents. |

## Client keys

An admin or a manager registers **clients** — the people or organisations whose documents they
send — and issues each client its own `ak_` keys on that client's page in the app (at most 20
active per client). A client has no account and never signs in. Its key works like any key,
with these differences:

| Endpoint | Client key | The account's own key |
|---|---|---|
| `POST /api/v1/extract` | Yes; the document is the client's. The client's Anthropic key pays when one is saved, else the key that pays for the account's own documents (the server's, or the owner's own). | Yes; the account's own document. |
| `GET /api/v1/registries/search` | Yes. | Yes. |
| `GET /api/v1/rates`, `GET /api/v1/rates/:source` | Yes. | Yes. |
| `GET /api/v1/documents`, `GET`/`DELETE /api/v1/documents/:id`, `DELETE /api/v1/documents` | Only this client's documents, including their stored results. | Only the account's own documents — never its clients'. |
| `GET /api/v1/usage` | This client's counts; the `trial_*` fields are null, `unlimited` is true when the server's key pays, `byok` when the account owner's or the client's key does. | The account's own counts. |
| `GET`/`PATCH /api/v1/settings` | `403 CLIENT_KEY_FORBIDDEN`. | As above. |
| session-only routes | `403 SESSION_REQUIRED`. | `403 SESSION_REQUIRED`. |

The settings are the account owner's: a client key works under them — `store_results`,
`check_registries`, the model — but never reads or changes them; an extraction picks its model
with the `model` field instead. A client key answers `401 TOKEN_INVALID` everywhere once it is
revoked, once its client is deleted, and while the account that issued it is no longer a manager or the admin
(it works again if that account is made a manager again; a revoked key never does). Each client
key has its own request budget, like any key.

## Limits

- **Requests** — each key gets 30 requests a minute across `/api/v1/*`, a separate 20 a
  minute on the registries search and a separate 60 a minute on the rates. A burst up to the limit passes, then requests come back
  one at a time; over it the answer is `429 RATE_LIMITED` with `Retry-After` in seconds. A
  signed-in browser session counts per user. Requests with neither a key nor a sign-in share
  300 a minute per IP address, the site's pages included. A self-hosted instance sets these with
  `ANON_RATE_LIMIT_PER_MIN`, `API_RATE_LIMIT_PER_MIN`, `API_SEARCH_RATE_LIMIT_PER_MIN` and `API_RATES_RATE_LIMIT_PER_MIN` (`0` = no limit); the counters
  live in the server's memory and start over when it restarts.
- **Waiting** — an extraction can take up to `ENGINE_TIMEOUT_MS` (10 minutes by default)
  including its place in the engine's queue; a full queue answers `503` with `Retry-After`.
- **Trial** — in the cloud a new account reads `TRIAL_DOCS` documents on the service's key,
  then `402 TRIAL_EXHAUSTED`: add your own Anthropic key in settings to go on.
- **Registries search** — up to 50 rows per source with the true `total`; a query needs a
  number, an account or at least two letters of a name.

## Examples

Extract a document and check it against the registries:

```bash
curl -s -X POST https://<your host>/api/v1/extract \
  -H "Authorization: Bearer ak_…" \
  -F "file=@document.jpg" \
  -F "check_registries=true"
```

```python
import requests

with open("document.jpg", "rb") as f:
    r = requests.post(
        "https://<your host>/api/v1/extract",
        headers={"Authorization": "Bearer ak_…"},
        files={"file": f},
        data={"check_registries": "true"},  # lower-case: Python's True is refused
        timeout=600,
    )
r.raise_for_status()
result = r.json()
print(result["document_type"], result["validation"]["overall"], result["registries"])
```

```ts
const form = new FormData();
form.append("file", await fs.openAsBlob("document.jpg"), "document.jpg");
form.append("check_registries", "true");
const res = await fetch("https://<your host>/api/v1/extract", {
  method: "POST",
  headers: { Authorization: "Bearer ak_…" },
  body: form,
});
if (!res.ok) throw new Error((await res.json()).error);
const result = await res.json();
```

Search the registries, and read and change the settings:

```bash
curl -s "https://<your host>/api/v1/registries/search?id=510000003" -H "Authorization: Bearer ak_…"

curl -s -X PATCH https://<your host>/api/v1/settings \
  -H "Authorization: Bearer ak_…" \
  -H "Content-Type: application/json" \
  -d '{"check_registries": true, "store_results": false}'
```

Read the exchange rates: the list, one source, the XML file:

```bash
curl -s https://<your host>/api/v1/rates -H "Authorization: Bearer ak_…"

curl -s https://<your host>/api/v1/rates/boi -H "Authorization: Bearer ak_…"

curl -s "https://<your host>/api/v1/rates/fixer?format=xml" -H "Authorization: Bearer ak_…" -o fixer.xml
```

## Response shape

Once the caller is known, every `/api/v1/*` answer, errors included, carries `X-Makor-Version`:
the release the server runs, such as `1.2.0`, or `dev` for a build made outside a release. A
`401` does not.

An Israeli passport:

```json
{
  "document_type": "israeli_passport",
  "fields": {
    "last_name_he":  { "value": "ישראלי", "confidence": "high" },
    "first_name_he": { "value": "ישראל", "confidence": "high" },
    "last_name_en":  { "value": "ISRAELI", "confidence": "high" },
    "id_number":     { "value": "123456782", "confidence": "high" },
    "date_of_birth": { "value": "1990-01-31", "confidence": "high" },
    "...": {}
  },
  "validation": {
    "mrz_present": true,
    "mrz_checksums_valid": true,
    "id_number_checksum_valid": true,
    "cross_checks": [
      { "field": "date_of_birth", "visual": "1990-01-31", "reference": "1990-01-31", "match": true }
    ],
    "overall": "verified"
  },
  "regions": [
    { "label": "document", "bbox_2d": [62, 71, 938, 604], "document_type": "israeli_passport", "dpi": 300 }
  ],
  "sefach": null,
  "registries": null,
  "warnings": [],
  "model": "anthropic/claude-opus-5-6",
  "usage": [
    { "backend": "anthropic", "model": "claude-opus-5-6", "schema_name": "AnthropicPageExtraction",
      "input_tokens": 1583, "output_tokens": 214, "cache_read_tokens": 1201, "cache_write_tokens": 0 }
  ],
  "meta": { "document_id": "0b1c…", "mode": "byok", "trial_remaining": null, "backend": "anthropic", "model": "claude-opus-5-6" }
}
```

- **`document_type`** — `teudat_zehut`, `teudat_zehut_back`, `teudat_zehut_sefach`,
  `israeli_passport`, `foreign_passport`, `israeli_drivers_license`, `disability_card`,
  `cheque`, `cheque_back`, `financial_service_license`, `unreadable`, `not_a_document`, and two recognised but not tuned
  cards, `senior_citizen_card` and `weapon_license`, read with the generic schema and a
  warning.
- **`not_a_document`** (HTTP 200, `fields: {}`) — no supported document on the page;
  `regions[]` lists what was seen as `skipped`. `other` appears in `regions[]` only.
- **Fields per type** — a `foreign_passport` carries Latin names, passport number,
  nationality, sex and dates, no Hebrew names or Israeli ID. An `israeli_drivers_license`
  carries names in both scripts, `id_number`, the birth, issue and expiry dates, and the
  licence's own three: `license_number` (field 4d), `address` (field 8, one line as printed,
  a plain string — unlike the sefach's structured address) and `categories` (field 9,
  upper-case, comma-separated). A `disability_card` carries names in both scripts,
  `id_number`, `file_number` and `date_of_expiry`.
- **Israeli ID numbers** — `id_number` (also in `sefach`, its `spouse` and `children[]`),
  `drawer_id_number` and `guarantor_id_number` are strings of 9 digits, leading zeros
  included: keep them as strings. A number read with 8 digits gets its leading zero back only
  when the result passes the check digit. An identity document's or sefach's ID that does not
  comes back as it was read, possibly with another length, and fails
  `validation.id_number_checksum_valid` or raises a warning; a cheque's is null.
- **Dates** are ISO everywhere; a `disability_card`'s `date_of_expiry` is an ISO month
  (`2031-03`).
- **`validation.overall`** — `verified` / `partial` / `unverified` / `mismatch`. Documents
  without an MRZ (old laminated cards, the disability card) are `unverified` by design.
  `cross_checks[].reference` is the machine-read value (MRZ, MICR, or the amount in words).
- **Several documents on one page** — one document and its companions (card + sefach, cheque
  front + back) are read, the rest is `skipped`. An identity document wins over a cheque on
  the same page, and the cheque is dropped with a warning. A financial service licence is read
  only when neither is on the page.
- **`regions[]`** — one entry per document found; `bbox_2d` is `[x1, y1, x2, y2]` in 0–1000 of
  the page's width and height (for a PDF, of the engine's own render), beside the region's
  type and estimated `dpi`.
- **`sefach`** — the appendix sheet (address, marital status + `marital_status_code`, spouse,
  children) when the page held one, null otherwise.
- **`usage[]`** — the token counts of every model call, so a caller can price a request.
- **`warnings[]`** — what the engine could not do: documents seen but not read, a low
  resolution, PDF pages beyond the first, a region it could not read, a sefach whose holder
  it could not confirm. A warning never changes the fields; it explains a verdict or a null.

A cheque answers with the same envelope:

```json
{
  "document_type": "cheque",
  "fields": {
    "bank_code":        { "value": "11", "confidence": "high" },
    "branch_number":    { "value": "148", "confidence": "high" },
    "account_number":   { "value": "0000123456", "confidence": "high" },
    "cheque_number":    { "value": "80001234", "confidence": "high" },
    "drawer_name":      { "value": "ישראל ישראלי", "confidence": "high" },
    "drawer_id_number": { "value": "123456782", "confidence": "high" },
    "amount":           { "value": "4500.00", "confidence": "high" },
    "amount_in_words":  { "value": "ארבעת אלפים וחמש מאות ש\"ח", "confidence": "high" },
    "date":             { "value": "2025-04-06", "confidence": "high" },
    "payee_only": true, "signed": true,
    "...": {}
  },
  "validation": {
    "micr_present": true,
    "micr_parsed": true,
    "id_number_checksum_valid": true,
    "guarantor_id_checksum_valid": null,
    "guarantor_is_drawer": null,
    "cross_checks": [
      { "field": "amount", "visual": "4500.00", "reference": "4500.00", "match": true },
      { "field": "branch_number", "visual": "148", "reference": "148", "match": true }
    ],
    "overall": "verified"
  }
}
```

Cheque verdicts: `verified` — the MICR line parsed, every printed field it covers (and the
amount in words, when readable) matches, and no ID failed its check digit; `mismatch` — one of
those disagreed; `partial` — the MICR parsed but some covered fields were not read;
`unverified` — no readable MICR line. Handwritten amounts and dates are never guessed: an
unreadable one comes back null or at most `medium`. The bank's name follows its code, never
the model's read of the logo.

A financial service licence (רישיון למתן שירות בנכס פיננסי) answers with the same envelope:

```json
{
  "document_type": "financial_service_license",
  "fields": {
    "issuing_authority":    { "value": "רשות שוק ההון, ביטוח וחיסכון", "confidence": "high" },
    "date_of_issue":        { "value": "2025-02-03", "confidence": "high" },
    "reference_number":     { "value": "2025-0001", "confidence": "high" },
    "license_title":        { "value": "רישיון למתן שירות בנכס פיננסי - בסיסי", "confidence": "high" },
    "license_number":       { "value": "10001", "confidence": "high" },
    "holder_name":          { "value": "ישראל ישראלי", "confidence": "high" },
    "id_number":            { "value": "123456782", "confidence": "high" },
    "date_of_expiry":       { "value": "2027-12-31", "confidence": "high" },
    "permitted_activities": { "value": "החלפה של נכס פיננסי בנכס פיננסי אחר", "confidence": "high" }
  },
  "validation": { "id_number_checksum_valid": true, "overall": "partial" }
}
```

`holder_name` is one field, a person or a company as printed, and `id_number` is that holder's
ID or company number. `permitted_activities` holds one activity per line (`\n`).
`date_of_expiry` is null on a licence that prints no end date. Licence verdicts: `partial` —
the holder's number passes its check digit, and nothing else on the page can be checked;
`mismatch` — it fails, or the end date is before the issue date; `unverified` — the number was
not read with 9 digits. Whether the licence is still in force is for the caller to compare.

## Registries check

`registries` is null unless the request's `check_registries` field — or, when absent, the
owner's setting — is on. The check looks the document up in the instance's downloaded copies
of the Bank of Israel restricted accounts and severely restricted corporations, the NBCTF
terror and Ministry of Finance WMD designation lists (`nbctf_individuals`, `nbctf_orgs`,
`wmd_individuals`, `wmd_orgs`) and the Registrar of Companies: ID, passport and company numbers
and the cheque's account exactly, the holder's full name as whole words against the designated
individuals only. A designation list's `record` carries `designated` (its earliest date),
`cancelled` with `cancelledOn`, and ISO country codes in `nationality` / `country`.

- `sources[]` — every source: `id`, `loaded`, `data_date`.
- `checked` — the keys looked up in at least one downloaded source (`id_number`,
  `spouse_id_number`, `child_id_number`, `drawer_id_number`, `guarantor_id_number`, `account`,
  `name_he`, `name_en`). **Empty means nothing was looked up — not a clean result.**
- `matches[]` — `level` (`alert` / `info`), `source`, `by` (`id` / `account` / `name`),
  `field`, and the registry's own `record`. A name match needs verifying.
- A check that could not run is `{"error": "REGISTRIES_UNAVAILABLE"}`; it never fails the
  extraction.

The lists are local copies as of their last download. A match may be a false positive, and
"not found" does not mean that a person or entity is not listed: the check is informational
and replaces no screening the law requires.

## Errors

Every error is `{"error": "CODE", "detail": "…"}`; extra fields depend on the code.

| Status | Code | Meaning |
|---|---|---|
| 400 | `NO_FILE` | No `file` part in the request. |
| 400 | `NOT_IMAGE` | The file is not an image or a PDF. |
| 400 | `INVALID_BODY` | A field has the wrong type or value (e.g. `check_registries` is not `true`/`false`). |
| 400 | `INVALID_MODEL` | `model` is not accepted. `PATCH /api/v1/settings` answers the detail `choose a model from model_choices`. An extraction's `model` field answers `choose one of: <ids>` for a value outside the model choices, and `a model can be chosen only on the anthropic backend; choose one of: <ids>` when the request would not run on the anthropic backend — `<ids>` being the choices listed under `POST /api/v1/extract`, comma-separated. |
| 400 | `INVALID_QUERY` | A registries search needs a number, an account or two letters of a name. |
| 400 | `INVALID_FORMAT` | `format` is not `json` or `xml`. |
| 400 | `ANTHROPIC_KEY_INVALID` | Anthropic rejected the key saved in settings (`Anthropic rejected the API key saved in settings`), or a client's key (`Anthropic rejected the client's API key`). A rejected key of the service itself is `502 ENGINE_MISCONFIGURED`. |
| 401 | `TOKEN_INVALID` | Unknown, malformed or revoked key — or a client key whose client was deleted, or whose issuing account is no longer a manager or the admin. |
| 401 | `UNAUTHENTICATED` | No credentials (cloud mode). |
| 402 | `TRIAL_EXHAUSTED` | Free documents used up — add an Anthropic key in settings. |
| 402 | `ANTHROPIC_KEY_REQUIRED` | A manager whose key policy is their own Anthropic key has none saved — add it in settings. Through a client key with no Anthropic key of its own the detail is `The account owner must add an Anthropic key before this client key can be used`. |
| 403 | `SESSION_REQUIRED` | A session-only route was called with an API key. |
| 403 | `CLIENT_KEY_FORBIDDEN` | A client key called `/api/v1/settings`: the settings belong to the admin or manager who issued it. |
| 403 | `INVITE_REQUIRED` | A signed-in account with no invitation (cloud sign-up is invite-only). |
| 403 | `ORIGIN_FORBIDDEN` | A browser-session request that changes something did not come from the site's own pages. Requests with an API key are never checked. |
| 404 | `NOT_FOUND` | No such document for this key: the account's own documents, or with a client key that client's. |
| 404 | `NOT_STORED` | The document exists but its result was not stored. |
| 404 | `UNKNOWN_SOURCE` | No rate source by that id; `GET /api/v1/rates` lists them. |
| 413 | `TOO_LARGE` | Over 30 MB. |
| 429 | `RATE_LIMITED` | Over the key's request budget, or over the IP address's without a key or a sign-in; retry after `Retry-After` seconds (also `retry_after` in the body). |
| 500 | `KEY_DECRYPT_FAILED` | The server's master key changed since the value was stored. |
| 500 | `INTERNAL` | Unexpected server error — retry later. |
| 502 | `ENGINE_MISCONFIGURED` | A deployment error: the engine rejected the web app's secret, or Anthropic rejected the service's own key on a document that runs on it (`The service's Anthropic key was rejected — contact the operator`). |
| 503 | `ENGINE_UNAVAILABLE` | The engine is unreachable. |
| 503 | `RATES_NOT_LOADED` | That rate source has not been loaded yet; `last_error` names its last failed fetch, or is null. |
| 504 | `ENGINE_TIMEOUT` | Extraction did not finish within `ENGINE_TIMEOUT_MS`. |
| — | `ENGINE_ERROR` | The engine's own status and detail passed through — e.g. `503` with `Retry-After` when its queue is full, `422` when the model refused the image. |

## Cost figures

The app's Cost column and dashboard totals are computed locally from the per-call token counts
in `usage[]` at Anthropic list prices (`web/lib/pricing.ts`, dated by `PRICES_DATE`). They are
an estimate — the usage page of your Anthropic account is the bill. An Ollama document costs
nothing.
