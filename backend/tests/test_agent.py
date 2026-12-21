"""Domain agent: tools, the loop, both model backends (with fakes, no network) and the /api/agent routes."""

from __future__ import annotations

import io
import json
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from backend import config
from backend.agent import agent as agent_mod
from backend.agent import providers
from backend.agent.providers import AgentUnavailable, ClaudeProvider, OllamaProvider, ToolCall, Turn
from backend.agent.tools import MAX_RESULT_CHARS, TOOLS, run_tool
from backend.api import agent_routes
from backend.api.live import RateLimiter
from backend.jobs import build_subgraph, compute_all
from backend.tests.test_phase2_jobs import RELEASE, env  # noqa: F401  (fixture)


class Scripted:
    """A fake model that plays back a fixed list of turns and records what it was sent."""

    name, model = "fake", "scripted-1"

    def __init__(self, turns: list[Turn]) -> None:
        self.turns, self.results, self.allow = list(turns), [], []
        self.system = self.question = ""

    def start(self, system: str, question: str) -> None:
        self.system, self.question = system, question

    def next(self, allow_tools: bool = True) -> Turn:
        self.allow.append(allow_tools)
        return self.turns.pop(0)

    def add_results(self, results: list[tuple[ToolCall, str, bool]]) -> None:
        self.results.append(results)


def canned(status: int, data: Any):
    calls: list[tuple] = []

    def fetch(method, path, params, body):
        calls.append((method, path, params, body))
        return status, data
    fetch.calls = calls  # type: ignore[attr-defined]
    return fetch


CC_ROW = {"domain": "bbc.co.uk", "domain_key": "uk.co.bbc", "release": RELEASE, "n_hosts": 291,
          "pagerank": {"value": 7.112345e-5, "rank": 374, "percentile": 99.99968},
          "harmonic_centrality": {"value": 1.967e7, "rank": 86, "percentile": 99.99993}, "total_domains": 117963409,
          "matched_from": None}


# ---- tools -----------------------------------------------------------------------------------------------------

def test_tool_schemas_are_valid_for_both_apis() -> None:
    names = [t["name"] for t in TOOLS]
    assert len(names) == len(set(names))
    for t in TOOLS:
        assert t["description"] and t["input_schema"]["type"] == "object"
        assert t["input_schema"]["additionalProperties"] is False
        assert set(t["input_schema"]["required"]) <= set(t["input_schema"]["properties"])


def test_lookup_domain_shapes_and_names_the_algorithm() -> None:
    fetch = canned(200, CC_ROW)
    out = run_tool("lookup_domain", {"domain": "bbc.co.uk"}, fetch)
    assert out.ok and out.source == "GET /api/domain/bbc.co.uk" and out.page == "/domain/bbc.co.uk"
    data = json.loads(out.text)
    assert data["pagerank"] == {"value": 7.11234e-05, "rank": 374, "percentile": 99.9997}  # 6 significant digits
    assert "Common Crawl" in data["algorithm"] and data["out_of_domains"] == 117963409


def test_domain_is_url_escaped_in_the_path() -> None:
    fetch = canned(200, CC_ROW)
    run_tool("lookup_domain", {"domain": "a.com/../meta"}, fetch)
    assert fetch.calls[0][1] == "/api/domain/a.com%2F..%2Fmeta"


def test_http_errors_and_bad_arguments_come_back_as_outcomes() -> None:
    out = run_tool("lookup_domain", {"domain": "nope.example"}, canned(404, {"detail": "Domain not in the graph"}))
    assert not out.ok and out.text.startswith("HTTP 404") and "not in the graph" in out.text
    assert not run_tool("lookup_domain", {}, canned(200, CC_ROW)).ok
    assert not run_tool("compare_domains", {"domains": []}, canned(200, {})).ok
    assert not run_tool("top_domains", {"metric": "traffic"}, canned(200, {})).ok
    unknown = run_tool("delete_everything", {}, canned(200, {}))
    assert not unknown.ok and "Unknown tool" in unknown.text


def test_compare_and_what_if_send_the_right_requests() -> None:
    fetch = canned(200, {"results": [CC_ROW], "not_found": [{"domain": "zz.zz"}], "invalid": []})
    out = run_tool("compare_domains", {"domains": ["bbc.co.uk", "zz.zz"]}, fetch)
    assert fetch.calls[0][:3] == ("GET", "/api/compare", {"d": "bbc.co.uk,zz.zz"})
    assert json.loads(out.text)["not_found"] == ["zz.zz"]

    fetch = canned(200, {"label": "Local approximation", "nodes": 4, "alpha": 0.85, "already_linked": [],
                         "results": [{"domain": "b.org", "rank_before": 3, "rank_after": 1}]})
    out = run_tool("what_if_links", {"domain": "a.com", "links": [{"source": "a.com", "target": "b.org"}]}, fetch)
    assert fetch.calls[0][:2] == ("POST", "/api/live/whatif")
    assert fetch.calls[0][3] == {"domain": "a.com", "links": [{"source": "a.com", "target": "b.org"}]}
    assert json.loads(out.text)["results"][0]["rank_after"] == 1


def test_long_results_are_truncated() -> None:
    hits = {"roots": ["a.com"], "base_size": 3, "converged": True,
            "authorities": [{"domain": "x" * 5000 + ".com", "score": 1.0}], "hubs": []}
    out = run_tool("hits_from_roots", {"roots": ["a.com"]}, canned(200, hits))
    assert out.ok and len(out.text) <= MAX_RESULT_CHARS + 20 and out.text.endswith("(truncated)")


# ---- the loop --------------------------------------------------------------------------------------------------

def test_loop_runs_tools_then_answers_and_records_sources() -> None:
    model = Scripted([
        Turn("", [ToolCall("1", "lookup_domain", {"domain": "bbc.co.uk"})]),
        Turn("bbc.co.uk is ranked 374th by Common Crawl PageRank."),
    ])
    fetch = canned(200, CC_ROW)
    ans = agent_mod.run_agent("Why is bbc.co.uk ranked high?", model, fetch)
    assert ans.answer.startswith("bbc.co.uk is ranked 374th") and ans.provider == "fake"
    assert [s.source for s in ans.steps] == ["GET /api/domain/bbc.co.uk"] and ans.steps[0].ok
    assert model.results[0][0][2] is False  # not an error
    assert "Get every number from a tool" in model.system and not ans.step_limit_reached


def test_loop_stops_after_the_step_limit_and_asks_for_a_final_answer() -> None:
    call = Turn("", [ToolCall("1", "lookup_domain", {"domain": "bbc.co.uk"})])
    model = Scripted([call] * 3 + [Turn("Best effort answer.")])
    ans = agent_mod.run_agent("q?", model, canned(200, CC_ROW), max_steps=3)
    assert ans.step_limit_reached and ans.answer == "Best effort answer."
    assert model.allow == [True, True, True, False] and len(ans.steps) == 3


def test_loop_caps_calls_per_turn() -> None:
    many = [ToolCall(str(i), "lookup_domain", {"domain": "bbc.co.uk"}) for i in range(6)]
    model = Scripted([Turn("", many), Turn("done")])
    fetch = canned(200, CC_ROW)
    ans = agent_mod.run_agent("q?", model, fetch)
    assert len(fetch.calls) == agent_mod.MAX_CALLS_PER_TURN and len(ans.steps) == 6
    assert len(model.results[0]) == 6 and model.results[0][-1][2] is True  # every call gets a result


# ---- backends --------------------------------------------------------------------------------------------------

class FakeHTTPResponse(io.BytesIO):
    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False


def test_ollama_parses_tool_calls_and_strips_thinking(monkeypatch: pytest.MonkeyPatch) -> None:
    sent: list[dict] = []
    replies = [
        {"message": {"role": "assistant", "content": "<think>hmm</think>",
                     "tool_calls": [{"function": {"name": "lookup_domain", "arguments": '{"domain": "bbc.co.uk"}'}}]}},
        {"message": {"role": "assistant", "content": "<think>ok</think>Answer."}},
    ]

    def urlopen(req, timeout):
        sent.append(json.loads(req.data))
        return FakeHTTPResponse(json.dumps(replies.pop(0)).encode())

    monkeypatch.setattr(providers.urllib.request, "urlopen", urlopen)
    p = OllamaProvider(model="qwen3:4b-instruct")
    p.start("sys", "question")
    t = p.next()
    assert t.calls[0].name == "lookup_domain" and t.calls[0].args == {"domain": "bbc.co.uk"} and t.text == ""
    p.add_results([(t.calls[0], '{"rank": 374}', False)])
    t2 = p.next(allow_tools=False)
    assert t2.text == "Answer." and not t2.calls
    assert sent[0]["model"] == "qwen3:4b-instruct" and len(sent[0]["tools"]) == len(TOOLS)
    assert "tools" not in sent[1] and sent[1]["messages"][-1] == {"role": "tool", "tool_name": "lookup_domain",
                                                                   "content": '{"rank": 374}'}


def test_ollama_unreachable_is_reported_clearly(monkeypatch: pytest.MonkeyPatch) -> None:
    def urlopen(req, timeout):
        raise providers.urllib.error.URLError("connection refused")

    monkeypatch.setattr(providers.urllib.request, "urlopen", urlopen)
    p = OllamaProvider()
    p.start("sys", "q")
    with pytest.raises(AgentUnavailable, match="Ollama"):
        p.next()


class FakeClaude:
    def __init__(self, responses: list[Any]) -> None:
        self.responses, self.kwargs = list(responses), []
        self.beta = SimpleNamespace(messages=SimpleNamespace(create=self.create))

    def create(self, **kwargs: Any) -> Any:
        self.kwargs.append(kwargs)
        return self.responses.pop(0)


def block(**kw: Any) -> SimpleNamespace:
    return SimpleNamespace(**kw)


def test_claude_request_shape_and_tool_round_trip() -> None:
    first = SimpleNamespace(stop_reason="tool_use", content=[
        block(type="thinking", thinking=""), block(type="text", text="Let me check."),
        block(type="tool_use", id="tu_1", name="lookup_domain", input={"domain": "bbc.co.uk"})])
    second = SimpleNamespace(stop_reason="end_turn", content=[block(type="text", text="Ranked 374th.")])
    client = FakeClaude([first, second])
    p = ClaudeProvider(client=client)
    p.start("sys", "Why?")
    t = p.next()
    assert t.calls == [ToolCall("tu_1", "lookup_domain", {"domain": "bbc.co.uk"})]
    k = client.kwargs[0]
    assert k["model"] == "claude-opus-5-5" and k["fallbacks"] == "default"
    assert k["betas"] == ["server-side-fallback-2026-07-01"] and k["output_config"] == {"effort": "medium"}
    assert "thinking" not in k and "tool_choice" not in k and k["system"] == "sys"
    p.add_results([(t.calls[0], "{}", False)])
    assert p.messages[1]["content"] is first.content  # assistant turn (with thinking) passed back unchanged
    assert p.messages[2]["content"][0] == {"type": "tool_result", "tool_use_id": "tu_1", "content": "{}", "is_error": False}
    assert p.next(allow_tools=False).text == "Ranked 374th."
    assert client.kwargs[1]["tool_choice"] == {"type": "none"}


def test_claude_refusal_raises() -> None:
    p = ClaudeProvider(client=FakeClaude([SimpleNamespace(stop_reason="refusal", content=[])]))
    p.start("sys", "q")
    with pytest.raises(AgentUnavailable, match="declined"):
        p.next()


def test_provider_choice(monkeypatch: pytest.MonkeyPatch) -> None:
    for var in ("ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "LINKFLOW_AGENT_PROVIDER"):
        monkeypatch.delenv(var, raising=False)
    assert providers.configured_provider() == "ollama"
    monkeypatch.setenv("ANTHROPIC_API_KEY", "x")
    assert providers.configured_provider() == "claude"
    monkeypatch.setenv("LINKFLOW_AGENT_PROVIDER", "ollama")
    assert providers.configured_provider() == "ollama"
    monkeypatch.setenv("LINKFLOW_AGENT_PROVIDER", "off")  # wins over credentials
    assert providers.configured_provider() == "off"


# ---- API routes, against the real endpoints on the test graph ---------------------------------------------------

@pytest.fixture()
def client(env: Path) -> TestClient:  # noqa: F811
    build_subgraph.build(5, RELEASE, "1GB")
    compute_all.compute(5, RELEASE, tol=1e-12, max_iter=1000, memory_limit="1GB")
    app = __import__("backend.api.main", fromlist=["create_app"]).create_app(
        db_path=config.DB_PATH, analysis_db_path=config.ANALYSIS_DB_PATH, static_dir=env,
        history_db_path=env / "history.duckdb", limiter=RateLimiter(limit=1000), agent_limiter=RateLimiter(limit=2))
    c = TestClient(app)

    def fetch(method, path, params, body):
        r = c.request(method, path, params=params, json=body)
        return r.status_code, r.json()

    app.state.agent_fetch = fetch
    return c


def test_ask_route_answers_from_real_endpoints(client: TestClient) -> None:
    model = Scripted([
        Turn("", [ToolCall("1", "lookup_domain", {"domain": "alpha.com"}),
                  ToolCall("2", "who_links_here", {"domain": "alpha.com"})]),
        Turn("alpha.com is linked by beta.org, gamma.net and delta.com."),
    ])
    client.app.state.agent_provider_factory = lambda: model
    r = client.post("/api/agent/ask", json={"question": "Why is alpha.com ranked high?"})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["provider"] == "fake" and body["answer"].startswith("alpha.com is linked")
    assert [s["ok"] for s in body["steps"]] == [True, True], body["steps"]
    explain = json.loads(body["steps"][1]["result"])
    assert {c["domain"] for c in explain["top_contributors"]} == {"beta.org", "gamma.net", "delta.com"}


def test_ask_route_validation_unavailable_and_rate_limit(client: TestClient) -> None:
    assert client.post("/api/agent/ask", json={"question": ""}).status_code == 422

    def broken():
        raise AgentUnavailable("Ollama is not running")

    client.app.state.agent_provider_factory = broken
    r = client.post("/api/agent/ask", json={"question": "Why?"})
    assert r.status_code == 503 and "Ollama" in r.json()["detail"]
    # limit=2 per minute, and the invalid request above counted too
    assert client.post("/api/agent/ask", json={"question": "Why?"}).status_code == 429


def test_status_route(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(providers, "status", lambda: {"provider": "ollama", "model": "m", "available": False, "detail": "x"})
    assert client.get("/api/agent/status").json()["provider"] == "ollama"


def test_agent_can_be_turned_off(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    assert client.get("/api/meta").json()["agent"] is True
    monkeypatch.setenv("LINKFLOW_AGENT_PROVIDER", "off")
    assert client.get("/api/meta").json()["agent"] is False
    assert client.get("/api/agent/status").json() == {
        "provider": "off", "model": "none", "available": False, "detail": providers.OFF_MESSAGE}
    r = client.post("/api/agent/ask", json={"question": "Why?"})
    assert r.status_code == 503 and r.json()["detail"] == providers.OFF_MESSAGE


def test_agent_calls_its_own_socket_address_not_the_host_header(client: TestClient, monkeypatch: pytest.MonkeyPatch) -> None:
    seen: list[str] = []
    monkeypatch.setattr(agent_routes, "http_fetch", lambda base: seen.append(base) or (lambda *a: (200, {})))
    client.app.state.agent_fetch = None
    client.app.state.agent_provider_factory = lambda: Scripted([Turn("done")])
    r = client.post("/api/agent/ask", json={"question": "Why?"},
                    headers={"Host": "evil.example", "X-Forwarded-Host": "evil.example"})
    assert r.status_code == 200, r.text
    assert seen == ["http://testserver:80"]
