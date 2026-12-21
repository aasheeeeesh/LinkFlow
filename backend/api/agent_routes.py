"""/api/agent: the domain agent that explains rankings with the site's own data."""

from __future__ import annotations

import json
import urllib.error
import urllib.parse
import urllib.request
from typing import Any

from fastapi import Depends, FastAPI, Request
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from backend.agent import providers
from backend.agent.agent import run_agent
from backend.agent.tools import Fetch

from .live import RateLimiter

AGENT_RATE_LIMIT = 5   # questions per minute per visitor: each one runs a model and up to ~10 API calls
TOOL_TIMEOUT_S = 60


class AskRequest(BaseModel):
    question: str = Field(..., min_length=3, max_length=500)


def http_fetch(base_url: str) -> Fetch:
    """Call this same server over HTTP, so tools go through the normal endpoints (validation, limits)."""
    base = base_url.rstrip("/")

    def fetch(method: str, path: str, params: dict[str, Any] | None, body: dict[str, Any] | None) -> tuple[int, Any]:
        url = base + path + (f"?{urllib.parse.urlencode(params)}" if params else "")
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(url, data=data, method=method, headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(req, timeout=TOOL_TIMEOUT_S) as resp:
                return resp.status, json.loads(resp.read() or b"null")
        except urllib.error.HTTPError as exc:
            try:
                return exc.code, json.loads(exc.read() or b"null")
            except json.JSONDecodeError:
                return exc.code, {"detail": exc.reason}
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            return 599, {"detail": f"Request failed: {exc}"}

    return fetch


def own_url(request: Request) -> str:
    """This server's own address, taken from the socket and never from the Host header.

    ``request.base_url`` is built from headers the visitor controls: using it here would let anyone make the
    server send requests to an address of their choice.
    """
    host, port = request.scope.get("server") or ("127.0.0.1", 8000)
    return f"http://[{host}]:{port}" if ":" in host else f"http://{host}:{port}"


def register_agent_routes(app: FastAPI, limiter: RateLimiter | None = None) -> None:
    limit = limiter or RateLimiter(limit=AGENT_RATE_LIMIT)

    @app.get("/api/agent/status")
    def agent_status() -> dict[str, Any]:
        return providers.status()

    @app.post("/api/agent/ask", dependencies=[Depends(limit)])
    def agent_ask(req: AskRequest, request: Request) -> Any:
        # Tests swap these through app.state; the server uses the configured model and real HTTP.
        make = getattr(request.app.state, "agent_provider_factory", None) or providers.make_provider
        fetch = getattr(request.app.state, "agent_fetch", None) or http_fetch(own_url(request))
        try:
            answer = run_agent(req.question.strip(), make(), fetch)
        except providers.AgentUnavailable as exc:
            return JSONResponse(status_code=503, content={"detail": str(exc)})
        return answer.to_dict()
