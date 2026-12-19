"""The domain agent loop: ask the model, run the tools it asks for, feed results back, until it answers."""

from __future__ import annotations

import time
from dataclasses import asdict, dataclass, field
from typing import Any

from .providers import Provider
from .tools import Fetch, run_tool

MAX_STEPS = 6            # model turns that may call tools
MAX_CALLS_PER_TURN = 4

SYSTEM_PROMPT = """You are the Linkflow Lab assistant. Linkflow Lab analyses the public Common Crawl web graph \
(release cc-main-2026-may-jun-jul, about 118 million domains) to show how important domains are by their links.

Answer questions about domains, their ranks and why they rank where they do. Rules:
- Get every number from a tool. Never guess or remember scores, ranks or links. If no tool gives it, say you do not know.
- Use as few tool calls as the question needs. Usually start with lookup_domain.
- For "why is X ranked high/low" questions, always also call who_links_here and name the top linking domains and the \
share of the score that comes from links. That is the reason; do not invent other reasons.
- Only call a domain "trusted" if own_scores shows a high TrustRank. Percentiles like 99.9997 are not 100.
- Name the algorithm behind each number (for example "Common Crawl PageRank" or "our TrustRank on the top 1M \
domains"). Ranks: 1 is best.
- This is not Google's PageRank and not a measure of traffic or popularity. Say so if the user assumes it is.
- If a domain is not found, say so and suggest checking the spelling.
- Reply in plain English for a non-expert, at most about 180 words. No tables."""


@dataclass
class Step:
    tool: str
    args: dict[str, Any]
    source: str
    page: str | None
    ok: bool
    result: str


@dataclass
class AgentAnswer:
    answer: str
    provider: str
    model: str
    seconds: float
    steps: list[Step] = field(default_factory=list)
    step_limit_reached: bool = False

    def to_dict(self) -> dict[str, Any]:
        return asdict(self)


def run_agent(question: str, provider: Provider, fetch: Fetch, max_steps: int = MAX_STEPS) -> AgentAnswer:
    t0 = time.perf_counter()
    provider.start(SYSTEM_PROMPT, question)
    steps: list[Step] = []
    for _ in range(max_steps):
        turn = provider.next(allow_tools=True)
        if not turn.calls:
            return _done(turn.text, provider, t0, steps)
        results = []
        for i, call in enumerate(turn.calls):
            if i >= MAX_CALLS_PER_TURN:
                text, ok = f"Skipped: at most {MAX_CALLS_PER_TURN} tool calls per turn.", False
                steps.append(Step(call.name, call.args, "-", None, False, text))
            else:
                out = run_tool(call.name, call.args, fetch)
                text, ok = out.text, out.ok
                steps.append(Step(call.name, call.args, out.source, out.page, out.ok, out.text))
            results.append((call, text, not ok))
        provider.add_results(results)
    # Out of tool turns: ask for an answer from what was gathered.
    final = provider.next(allow_tools=False)
    answer = _done(final.text, provider, t0, steps)
    answer.step_limit_reached = True
    return answer


def _done(text: str, provider: Provider, t0: float, steps: list[Step]) -> AgentAnswer:
    return AgentAnswer(
        answer=text or "The model returned no answer. Try rephrasing the question.",
        provider=provider.name, model=provider.model, seconds=round(time.perf_counter() - t0, 2), steps=steps,
    )
