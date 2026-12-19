"""Tools the domain agent can call. Each one is a thin wrapper over an existing Linkflow Lab endpoint.

The agent never computes scores itself: every number it reports comes from one of these calls, and each call is
recorded (endpoint and arguments) so the answer can show where its numbers came from.
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from typing import Any, Callable
from urllib.parse import quote

# fetch(method, path, params, body) -> (HTTP status, decoded JSON body)
Fetch = Callable[[str, str, dict[str, Any] | None, dict[str, Any] | None], tuple[int, Any]]

MAX_RESULT_CHARS = 4000
TOP_N = 8

TOOLS: list[dict[str, Any]] = [
    {
        "name": "lookup_domain",
        "description": "Common Crawl's own PageRank and harmonic centrality for one domain: value, rank out of all "
                       "~118 million domains, and percentile. Start here for any question about a domain.",
        "input_schema": {
            "type": "object",
            "properties": {"domain": {"type": "string", "description": "Registered domain, e.g. bbc.co.uk"}},
            "required": ["domain"],
            "additionalProperties": False,
        },
    },
    {
        "name": "own_scores",
        "description": "Linkflow Lab's own algorithm variants for a domain in the top 1 million: PageRank at several "
                       "damping values and dangling strategies, TrustRank, seed distance, topic-sensitive and weighted "
                       "PageRank, with rank and percentile for each, plus spam mass. Use it to compare algorithms.",
        "input_schema": {
            "type": "object",
            "properties": {"domain": {"type": "string"}},
            "required": ["domain"],
            "additionalProperties": False,
        },
    },
    {
        "name": "who_links_here",
        "description": "Explains a domain's PageRank: which linking domains pass it the most score, and how much comes "
                       "from links versus random jumps (teleport) and dangling domains. Use it to answer 'why is X "
                       "ranked high?'.",
        "input_schema": {
            "type": "object",
            "properties": {"domain": {"type": "string"}},
            "required": ["domain"],
            "additionalProperties": False,
        },
    },
    {
        "name": "rank_history",
        "description": "A domain's PageRank and harmonic-centrality rank in each loaded Common Crawl release, oldest "
                       "to newest. Use it for 'is X rising or falling?'.",
        "input_schema": {
            "type": "object",
            "properties": {"domain": {"type": "string"}},
            "required": ["domain"],
            "additionalProperties": False,
        },
    },
    {
        "name": "compare_domains",
        "description": "Common Crawl PageRank and harmonic centrality for 2 to 10 domains side by side.",
        "input_schema": {
            "type": "object",
            "properties": {"domains": {"type": "array", "items": {"type": "string"}, "minItems": 2, "maxItems": 10}},
            "required": ["domains"],
            "additionalProperties": False,
        },
    },
    {
        "name": "what_if_links",
        "description": "Simulates adding hypothetical links and reports PageRank rank before and after, computed live "
                       "on the domain's 2-hop neighbourhood (a local approximation). Every source and target must be "
                       "near the domain.",
        "input_schema": {
            "type": "object",
            "properties": {
                "domain": {"type": "string", "description": "Domain whose neighbourhood is used"},
                "links": {
                    "type": "array",
                    "minItems": 1,
                    "maxItems": 20,
                    "items": {
                        "type": "object",
                        "properties": {"source": {"type": "string"}, "target": {"type": "string"}},
                        "required": ["source", "target"],
                        "additionalProperties": False,
                    },
                },
            },
            "required": ["domain", "links"],
            "additionalProperties": False,
        },
    },
    {
        "name": "hits_from_roots",
        "description": "Runs HITS live from 1 to 10 root domains and returns the top hubs (domains that link to good "
                       "sources) and authorities (domains good hubs link to).",
        "input_schema": {
            "type": "object",
            "properties": {"roots": {"type": "array", "items": {"type": "string"}, "minItems": 1, "maxItems": 10}},
            "required": ["roots"],
            "additionalProperties": False,
        },
    },
    {
        "name": "top_domains",
        "description": "The highest-ranked domains by Common Crawl PageRank or harmonic centrality.",
        "input_schema": {
            "type": "object",
            "properties": {
                "metric": {"type": "string", "enum": ["pagerank", "harmonic"]},
                "limit": {"type": "integer", "minimum": 1, "maximum": 20},
            },
            "required": ["metric"],
            "additionalProperties": False,
        },
    },
]
TOOL_NAMES = {t["name"] for t in TOOLS}


@dataclass
class ToolOutcome:
    ok: bool
    text: str          # what the model reads (compact JSON or an error message)
    source: str        # the endpoint that produced it, shown to the user
    page: str | None   # a site page where the user can check the numbers


def _round(x: Any) -> Any:
    """Keep 6 significant digits so small models are not flooded with long floats (4 would turn the 99.99968th
    percentile into 100)."""
    if isinstance(x, float):
        return float(f"{x:.6g}") if math.isfinite(x) else None
    if isinstance(x, dict):
        return {k: _round(v) for k, v in x.items()}
    if isinstance(x, list):
        return [_round(v) for v in x]
    return x


def _metric(m: dict[str, Any]) -> dict[str, Any]:
    return {"value": m["value"], "rank": m["rank"], "percentile": m["percentile"]}


def _cc(d: dict[str, Any]) -> dict[str, Any]:
    return {
        "domain": d["domain"], "release": d["release"], "out_of_domains": d["total_domains"], "hosts": d["n_hosts"],
        "pagerank": _metric(d["pagerank"]), "harmonic_centrality": _metric(d["harmonic_centrality"]),
        "algorithm": "Common Crawl's own computation (PageRank alpha 0.85; harmonic centrality by HyperBall, approximate)",
    }


def _d(args: dict[str, Any], key: str = "domain") -> str:
    value = str(args.get(key, "")).strip()
    if not value:
        raise ValueError(f"'{key}' is required")
    return value


def _path_domain(domain: str) -> str:
    return quote(domain, safe="")


def run_tool(name: str, args: dict[str, Any], fetch: Fetch) -> ToolOutcome:
    """Call one tool. Errors come back as an outcome (never raised) so the model can recover."""
    if name not in TOOL_NAMES:
        return ToolOutcome(False, f"Unknown tool '{name}'. Available: {', '.join(sorted(TOOL_NAMES))}", "-", None)
    try:
        return _dispatch(name, args or {}, fetch)
    except (ValueError, KeyError, TypeError) as exc:
        return ToolOutcome(False, f"Bad arguments for {name}: {exc}", "-", None)


def _dispatch(name: str, args: dict[str, Any], fetch: Fetch) -> ToolOutcome:
    if name == "lookup_domain":
        d = _d(args)
        path = f"/api/domain/{_path_domain(d)}"
        return _call(fetch, "GET", path, None, None, _cc, f"/domain/{d}")
    if name == "own_scores":
        d = _d(args)
        path = f"/api/domain/{_path_domain(d)}/scores"

        def shape(r: dict[str, Any]) -> dict[str, Any]:
            return {
                "domain": r["domain"], "release": r["release"], "subgraph": f"top {r['subgraph_top']:,} domains",
                "variants": [{"algorithm": s["label"], "rank": s["rank"], "percentile": s["percentile"]} for s in r["scores"]],
                "spam_mass": r["spam_mass"],
                "note": "Ranks are within the top-1M subgraph, not all of Common Crawl.",
            }
        return _call(fetch, "GET", path, None, None, shape, f"/domain/{d}")
    if name == "who_links_here":
        d = _d(args)
        path = f"/api/domain/{_path_domain(d)}/explain"

        def shape(r: dict[str, Any]) -> dict[str, Any]:
            return {
                "domain": r["domain"], "algorithm": r["label"], "alpha": r["alpha"], "score": r["score"],
                "linking_domains": r["in_links"],
                "score_from_links_percent": r["from_links"]["percent"],
                "score_from_teleport_percent": r["from_teleport"]["percent"],
                "score_from_dangling_percent": r["from_dangling"]["percent"],
                "top_contributors": [{"domain": c["domain"], "percent_of_score": c["percent"], "its_out_links": c["out_degree"]}
                                     for c in r["contributors"][:TOP_N]],
            }
        return _call(fetch, "GET", path, None, None, shape, f"/domain/{d}")
    if name == "rank_history":
        d = _d(args)
        path = f"/api/domain/{_path_domain(d)}/history"

        def shape(r: dict[str, Any]) -> dict[str, Any]:
            return {"domain": r["domain"], "releases": r["points"], "not_in_release": r["not_in_release"],
                    "note": "Rank 1 is best. Ranks are Common Crawl's own."}
        return _call(fetch, "GET", path, None, None, shape, f"/domain/{d}")
    if name == "compare_domains":
        ds = [str(x).strip() for x in args.get("domains", []) if str(x).strip()]
        if not 1 <= len(ds) <= 10:
            raise ValueError("give 1 to 10 domains")

        def shape(r: dict[str, Any]) -> dict[str, Any]:
            return {"results": [_cc(x) for x in r["results"]],
                    "not_found": [x["domain"] for x in r["not_found"]], "invalid": [x["query"] for x in r["invalid"]]}
        return _call(fetch, "GET", "/api/compare", {"d": ",".join(ds)}, None, shape, f"/compare?d={','.join(ds)}")
    if name == "what_if_links":
        d = _d(args)
        links = [{"source": str(l["source"]).strip(), "target": str(l["target"]).strip()} for l in args.get("links", [])]
        if not 1 <= len(links) <= 20:
            raise ValueError("give 1 to 20 links")

        def shape(r: dict[str, Any]) -> dict[str, Any]:
            if "results" not in r:  # over the time budget: the endpoint explains why
                return r
            return {"label": r["label"], "neighbourhood_domains": r["nodes"], "alpha": r["alpha"],
                    "already_linked": r["already_linked"], "results": r["results"]}
        return _call(fetch, "POST", "/api/live/whatif", None, {"domain": d, "links": links}, shape, "/live")
    if name == "hits_from_roots":
        roots = [str(x).strip() for x in args.get("roots", []) if str(x).strip()]
        if not 1 <= len(roots) <= 10:
            raise ValueError("give 1 to 10 root domains")

        def shape(r: dict[str, Any]) -> dict[str, Any]:
            if "hubs" not in r:
                return r
            return {"roots": r["roots"], "base_set_domains": r["base_size"], "converged": r["converged"],
                    "top_authorities": r["authorities"][:TOP_N], "top_hubs": r["hubs"][:TOP_N]}
        return _call(fetch, "POST", "/api/live/hits", None, {"roots": roots}, shape, "/live")
    # top_domains
    metric = args.get("metric", "pagerank")
    if metric not in ("pagerank", "harmonic"):
        raise ValueError("metric must be 'pagerank' or 'harmonic'")
    limit = max(1, min(20, int(args.get("limit", 10))))

    def shape(r: dict[str, Any]) -> dict[str, Any]:
        key = "pagerank" if metric == "pagerank" else "harmonic_centrality"
        return {"metric": metric, "release": r["release"],
                "top": [{"rank": x[key]["rank"], "domain": x["domain"]} for x in r["results"]]}
    return _call(fetch, "GET", "/api/top", {"metric": metric, "limit": limit}, None, shape, None)


def _call(fetch: Fetch, method: str, path: str, params: dict[str, Any] | None, body: dict[str, Any] | None,
          shape: Callable[[dict[str, Any]], dict[str, Any]], page: str | None) -> ToolOutcome:
    source = f"{method} {path}" + (f"?{'&'.join(f'{k}={v}' for k, v in params.items())}" if params else "")
    status, data = fetch(method, path, params, body)
    if status != 200:
        detail = data.get("detail") if isinstance(data, dict) else data
        return ToolOutcome(False, f"HTTP {status}: {json.dumps(detail)[:600]}", source, None)
    text = json.dumps(_round(shape(data)), ensure_ascii=False)
    if len(text) > MAX_RESULT_CHARS:
        text = text[:MAX_RESULT_CHARS] + " …(truncated)"
    return ToolOutcome(True, text, source, page)
