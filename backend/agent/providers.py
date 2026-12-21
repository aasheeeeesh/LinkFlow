"""Language-model backends for the domain agent.

Both keep their own transcript in their API's message format and expose the same three calls:
``start`` (system prompt + question), ``next`` (one model turn) and ``add_results`` (tool results back).

* ``OllamaProvider``: a local model through Ollama's /api/chat (free, private, slower, weaker).
* ``ClaudeProvider``: Claude through the Anthropic SDK (needs credentials; better answers).
"""

from __future__ import annotations

import json
import os
import re
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Protocol

from .tools import TOOLS

OLLAMA_URL = os.environ.get("LINKFLOW_OLLAMA_URL", "http://127.0.0.1:11434")
OLLAMA_MODEL = os.environ.get("LINKFLOW_OLLAMA_MODEL", "qwen3:4b-instruct")
CLAUDE_MODEL = os.environ.get("LINKFLOW_CLAUDE_MODEL", "claude-opus-5-5")
OFF_MESSAGE = "The agent is turned off on this site."
THINK_TAGS = re.compile(r"<think>.*?</think>", re.S)


class AgentUnavailable(RuntimeError):
    """The model backend cannot be reached or refused the request; the message is safe to show to users."""


@dataclass
class ToolCall:
    id: str
    name: str
    args: dict[str, Any]


@dataclass
class Turn:
    text: str
    calls: list[ToolCall] = field(default_factory=list)


class Provider(Protocol):
    name: str
    model: str

    def start(self, system: str, question: str) -> None: ...
    def next(self, allow_tools: bool = True) -> Turn: ...
    def add_results(self, results: list[tuple[ToolCall, str, bool]]) -> None: ...


class OllamaProvider:
    name = "ollama"

    def __init__(self, model: str = OLLAMA_MODEL, url: str = OLLAMA_URL, timeout: float = 240.0, num_ctx: int = 8192) -> None:
        self.model, self.url, self.timeout, self.num_ctx = model, url.rstrip("/"), timeout, num_ctx
        self.messages: list[dict[str, Any]] = []

    def start(self, system: str, question: str) -> None:
        self.messages = [{"role": "system", "content": system}, {"role": "user", "content": question}]

    def next(self, allow_tools: bool = True) -> Turn:
        body: dict[str, Any] = {
            "model": self.model, "messages": self.messages, "stream": False, "keep_alive": "10m",
            "options": {"temperature": 0.2, "num_ctx": self.num_ctx},
        }
        if allow_tools:
            body["tools"] = [{"type": "function", "function": {"name": t["name"], "description": t["description"],
                                                               "parameters": t["input_schema"]}} for t in TOOLS]
        req = urllib.request.Request(f"{self.url}/api/chat", data=json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json"}, method="POST")
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                data = json.loads(resp.read())
        except urllib.error.HTTPError as exc:
            raise AgentUnavailable(f"Ollama returned HTTP {exc.code}: {exc.read()[:300].decode(errors='replace')}") from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise AgentUnavailable(f"Could not reach Ollama at {self.url} ({exc}). Is the Ollama app running?") from exc
        msg = data.get("message") or {}
        self.messages.append({k: v for k, v in msg.items() if k in ("role", "content", "tool_calls")})
        calls = []
        for i, tc in enumerate(msg.get("tool_calls") or []):
            fn = tc.get("function") or {}
            args = fn.get("arguments") or {}
            if isinstance(args, str):
                try:
                    args = json.loads(args)
                except json.JSONDecodeError:
                    args = {}
            calls.append(ToolCall(id=str(i), name=str(fn.get("name", "")), args=args if isinstance(args, dict) else {}))
        return Turn(text=THINK_TAGS.sub("", msg.get("content") or "").strip(), calls=calls)

    def add_results(self, results: list[tuple[ToolCall, str, bool]]) -> None:
        for call, text, _ in results:
            self.messages.append({"role": "tool", "tool_name": call.name, "content": text})


class ClaudeProvider:
    """Manual tool loop on the Messages API: we need every call recorded for the answer's sources."""

    name = "claude"

    def __init__(self, model: str = CLAUDE_MODEL, effort: str = "medium", client: Any = None) -> None:
        self.model, self.effort = model, effort
        if client is None:
            try:
                import anthropic
            except ImportError as exc:  # optional dependency
                raise AgentUnavailable("The anthropic package is not installed (pip install anthropic).") from exc
            client = anthropic.Anthropic()
        self.client = client
        self.system = ""
        self.messages: list[dict[str, Any]] = []

    def start(self, system: str, question: str) -> None:
        self.system = system
        self.messages = [{"role": "user", "content": question}]

    def next(self, allow_tools: bool = True) -> Turn:
        import anthropic

        kwargs: dict[str, Any] = {
            "model": self.model, "max_tokens": 16000, "system": self.system, "messages": self.messages,
            # Not strict: strict schemas reject minItems > 1 and numeric bounds; run_tool validates arguments itself.
            "tools": TOOLS,
            "output_config": {"effort": self.effort},
            # On a policy decline the API re-runs the turn on a fallback model inside the same call.
            "betas": ["server-side-fallback-2026-07-01"], "fallbacks": "default",
        }
        if not allow_tools:
            kwargs["tool_choice"] = {"type": "none"}
        try:
            response = self.client.beta.messages.create(**kwargs)
        except anthropic.AuthenticationError as exc:
            raise AgentUnavailable("Claude credentials were rejected. Run `ant auth login` or set ANTHROPIC_API_KEY.") from exc
        except anthropic.RateLimitError as exc:
            raise AgentUnavailable("Claude rate limit reached; try again in a minute.") from exc
        except anthropic.APIStatusError as exc:
            raise AgentUnavailable(f"Claude API error {exc.status_code}: {exc.message}") from exc
        except anthropic.APIConnectionError as exc:
            raise AgentUnavailable("Could not reach the Claude API. Check the internet connection.") from exc
        if response.stop_reason == "refusal":
            raise AgentUnavailable("Claude declined to answer this question.")
        self.messages.append({"role": "assistant", "content": response.content})  # thinking blocks passed back unchanged
        calls = [ToolCall(b.id, b.name, dict(b.input)) for b in response.content if b.type == "tool_use"]
        text = "".join(b.text for b in response.content if b.type == "text").strip()
        return Turn(text=text, calls=calls)

    def add_results(self, results: list[tuple[ToolCall, str, bool]]) -> None:
        self.messages.append({"role": "user", "content": [
            {"type": "tool_result", "tool_use_id": c.id, "content": text, "is_error": err} for c, text, err in results
        ]})


def has_claude_credentials() -> bool:
    return bool(os.environ.get("ANTHROPIC_API_KEY") or os.environ.get("ANTHROPIC_AUTH_TOKEN"))


def configured_provider() -> str:
    """'claude', 'ollama' or 'off'. LINKFLOW_AGENT_PROVIDER forces one; 'auto' picks Claude when credentials are set."""
    choice = os.environ.get("LINKFLOW_AGENT_PROVIDER", "auto").lower()
    if choice in ("claude", "ollama", "off"):
        return choice
    return "claude" if has_claude_credentials() else "ollama"


def make_provider() -> Provider:
    which = configured_provider()
    if which == "off":
        raise AgentUnavailable(OFF_MESSAGE)
    return ClaudeProvider() if which == "claude" else OllamaProvider()


def status() -> dict[str, Any]:
    """What the agent would use right now, and whether it looks reachable (cheap checks only)."""
    which = configured_provider()
    if which == "off":
        return {"provider": "off", "model": "none", "available": False, "detail": OFF_MESSAGE}
    if which == "claude":
        try:
            import anthropic  # noqa: F401
        except ImportError:
            return {"provider": "claude", "model": CLAUDE_MODEL, "available": False,
                    "detail": "The anthropic package is not installed."}
        return {"provider": "claude", "model": CLAUDE_MODEL, "available": True, "detail": "Claude API"}
    try:
        with urllib.request.urlopen(f"{OLLAMA_URL.rstrip('/')}/api/tags", timeout=3) as resp:
            names = {m.get("name") for m in json.loads(resp.read()).get("models", [])}
    except (urllib.error.URLError, TimeoutError, OSError, json.JSONDecodeError):
        return {"provider": "ollama", "model": OLLAMA_MODEL, "available": False,
                "detail": f"Ollama is not running at {OLLAMA_URL}. Start the Ollama app."}
    if OLLAMA_MODEL not in names:
        return {"provider": "ollama", "model": OLLAMA_MODEL, "available": False,
                "detail": f"Model {OLLAMA_MODEL} is not installed. Run: ollama pull {OLLAMA_MODEL}"}
    return {"provider": "ollama", "model": OLLAMA_MODEL, "available": True, "detail": "Local model via Ollama"}
