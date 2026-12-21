import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { agentApi, ApiError, type AgentAnswer, type AgentStatus } from "../api";
import { describeArgs, EXAMPLE_QUESTIONS, paragraphs, toolLabel } from "../analysis/agent";
import { usePageTitle } from "../usePageTitle";

const MAX_LEN = 500;

function modelName(s: { provider: string; model: string }): string {
  return s.provider === "ollama" ? `${s.model} (local, via Ollama)` : s.provider === "claude" ? `${s.model} (Claude API)` : s.model;
}

export function Ask() {
  usePageTitle("Ask the agent");
  const [status, setStatus] = useState<AgentStatus | null>(null);
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<AgentAnswer | null>(null);
  const [asked, setAsked] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const ctrl = useRef<AbortController | null>(null);
  const [params, setParams] = useSearchParams();
  const fromPalette = useRef(params.get("q"));

  useEffect(() => {
    const c = new AbortController();
    agentApi
      .status(c.signal)
      .then(setStatus)
      .catch(() => undefined);
    return () => {
      c.abort();
      ctrl.current?.abort();
    };
  }, []);

  useEffect(() => {
    if (!loading) return;
    const start = Date.now();
    const id = window.setInterval(() => setElapsed(Math.round((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(id);
  }, [loading]);

  const ask = (q: string) => {
    const text = q.trim();
    if (text.length < 3 || text.length > MAX_LEN || loading) return;
    ctrl.current?.abort();
    const c = new AbortController();
    ctrl.current = c;
    setQuestion(text);
    setAsked(text);
    setAnswer(null);
    setError(null);
    setElapsed(0);
    setLoading(true);
    agentApi
      .ask(text, c.signal)
      .then(setAnswer)
      .catch((e: unknown) => {
        if ((e as Error).name !== "AbortError") setError(e instanceof ApiError ? e.message : String(e));
      })
      .finally(() => setLoading(false));
  };

  // A question passed as ?q= (from the quick-search palette) is asked straight away, once.
  useEffect(() => {
    const q = fromPalette.current;
    if (!q) return;
    // Deferred so React's development double-mount cancels the first attempt instead of sending two requests.
    const id = window.setTimeout(() => {
      fromPalette.current = null;
      setParams({}, { replace: true });
      ask(q);
    }, 0);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    ask(question);
  };

  if (status?.provider === "off") {
    return (
      <PageHeader eyebrow="AI agent" art="ask" title="The agent is not available here">
        This copy of the site runs without a language model. Every number the agent would use is on the other pages:
        try <Link to="/">a domain lookup</Link> or <Link to="/live">live analysis</Link>.
      </PageHeader>
    );
  }

  return (
    <>
      <PageHeader eyebrow="AI agent · every number from a tool call" art="ask" title={<>Ask the <span className="gradient-text">agent</span></>}>
        Ask in plain English why a domain ranks where it does. An AI agent answers by calling Linkflow Lab's own data
        (the same endpoints behind every page) and lists each call it made, so you can check every number.
      </PageHeader>

      {status && (
        <p className={status.available ? "small muted model-status" : "warn"}>
          {status.available && <span className="live-dot" aria-hidden="true" />}
          Model: <strong>{modelName(status)}</strong>
          {!status.available && <> · {status.detail}</>}
        </p>
      )}

      <form onSubmit={submit} className="card" style={{ maxWidth: 760 }}>
        <label htmlFor="agent-question">Your question</label>
        <textarea
          id="agent-question"
          rows={2}
          value={question}
          maxLength={MAX_LEN}
          onChange={(e) => setQuestion(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              ask(question);
            }
          }}
          placeholder="Why is bbc.co.uk ranked so high?"
        />
        <div className="row" style={{ justifyContent: "space-between", marginTop: 8, flexWrap: "wrap", gap: 8 }}>
          <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
            {EXAMPLE_QUESTIONS.map((q) => (
              <button key={q} type="button" className="chip" onClick={() => ask(q)} disabled={loading}>
                {q}
              </button>
            ))}
          </div>
          <button type="submit" className="primary" disabled={loading || question.trim().length < 3}>
            {loading ? "Thinking…" : "Ask"}
          </button>
        </div>
      </form>

      <div aria-live="polite">
        {loading && (
          <div className="thinking card">
            <span className="thinking-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            <span className="muted">
              Reading the link graph… {elapsed} s.{" "}
              {status?.provider === "ollama" && "The local model can take a minute or two."}
            </span>
          </div>
        )}
        {error && <p className="error">{error}</p>}
      </div>

      {answer && (
        <>
          <h2>Answer</h2>
          <div className="chat">
            <p className="bubble bubble-user">{asked}</p>
          </div>
          <section className="card agent-answer bubble-agent" style={{ maxWidth: 760 }} aria-label={`Answer to: ${asked}`}>
            <span className="agent-avatar" aria-hidden="true">✦</span>
            {paragraphs(answer.answer).map((p, i) => (
              <p key={i}>{p}</p>
            ))}
            <p className="small muted" style={{ marginBottom: 0 }}>
              Written by {modelName(answer)} in {answer.seconds.toFixed(1)} s from {answer.steps.length} data{" "}
              {answer.steps.length === 1 ? "call" : "calls"}. The wording comes from a language model and can be wrong;
              the numbers come from the calls below.
            </p>
          </section>
          {answer.step_limit_reached && (
            <p className="note">The agent hit its limit on data calls, so this answer may be incomplete.</p>
          )}

          <h2>How the agent got this</h2>
          {answer.steps.length === 0 ? (
            <p className="warn">The agent made no data calls, so nothing in this answer is backed by the site's data.</p>
          ) : (
            <ol className="agent-steps">
              {answer.steps.map((s, i) => (
                <li key={i} className="card">
                  <div className="row" style={{ justifyContent: "space-between", flexWrap: "wrap", gap: 8 }}>
                    <span>
                      <strong>{toolLabel(s.tool)}</strong>
                      {Object.keys(s.args).length > 0 && <span className="muted">: {describeArgs(s.args)}</span>}
                    </span>
                    <span className={s.ok ? "small muted" : "small error"}>{s.ok ? "OK" : "Failed"}</span>
                  </div>
                  <div className="small muted">
                    <code>{s.source}</code>
                    {s.page && (
                      <>
                        {" "}
                        · <Link to={s.page}>open on the site</Link>
                      </>
                    )}
                  </div>
                  <details>
                    <summary className="small">Data the agent read</summary>
                    <pre className="agent-result">{s.result}</pre>
                  </details>
                </li>
              ))}
            </ol>
          )}
        </>
      )}

      <h2>About this agent</h2>
      <ul className="small">
        <li>It can look up Common Crawl's scores, Linkflow Lab's own algorithm scores, who links to a domain, rank
          history, comparisons, and run live what-if and HITS analyses.</li>
        <li>It is told to take every number from those calls, never from memory, and to name the algorithm behind it.</li>
        <li>It runs on a local model by default (free and private, but slower and less reliable) or on Claude when an
          API key is configured. Limit: 5 questions per minute.</li>
        <li>Like the rest of the site, this is not Google's PageRank and does not measure traffic.</li>
      </ul>
    </>
  );
}
