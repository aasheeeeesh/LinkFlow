import DOMPurify from "dompurify";
import { Marked, type Tokens } from "marked";
import { useEffect, useMemo, useState } from "react";
import { PageHeader } from "../components/PageHeader";
import dataDoc from "../../../docs/DATA.md?raw";
import methodology from "../../../docs/METHODOLOGY.md?raw";
import { Disclosures } from "../components/Disclosures";
import { usePageTitle } from "../usePageTitle";

const slug = (text: string) =>
  text
    .toLowerCase()
    .replace(/<[^>]+>/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

/** Rendered inline HTML -> plain text, with entities such as &#39; decoded. */
const plainText = (html: string) => new DOMParser().parseFromString(html, "text/html").body.textContent ?? "";

function render(md: string, idPrefix: string): { html: string; toc: { id: string; text: string }[] } {
  const toc: { id: string; text: string }[] = [];
  const marked = new Marked({
    gfm: true,
    renderer: {
      heading(this: { parser: { parseInline: (t: Tokens.Generic[]) => string } }, { tokens, depth, text }: Tokens.Heading) {
        const id = `${idPrefix}-${slug(text)}`;
        const inner = this.parser.parseInline(tokens);
        if (depth === 2) toc.push({ id, text: plainText(inner) });
        return `<h${depth} id="${id}">${inner}</h${depth}>\n`;
      },
    },
  });
  const html = DOMPurify.sanitize(marked.parse(md, { async: false }) as string);
  return { html, toc };
}

export function About() {
  usePageTitle("About & methodology");
  const method = useMemo(() => render(methodology, "m"), []);
  const data = useMemo(() => render(dataDoc, "d"), []);
  const [active, setActive] = useState<string | null>(null);

  // Highlight the contents entry for the section being read: the last heading scrolled past the header.
  useEffect(() => {
    const ids = [...method.toc.map((t) => t.id), "data-documentation"];
    let frame = 0;
    const update = () => {
      frame = 0;
      let current: string | null = null;
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top < 140) current = id;
      }
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      cancelAnimationFrame(frame);
    };
  }, [method]);

  return (
    <>
      <PageHeader eyebrow="Open methods, every choice documented" art="about" title={<>About &amp; <span className="gradient-text">methodology</span></>}>
        Linkflow Lab is an open, transparent link-analysis site. It is not Google's PageRank and does not claim to be:
        it runs published algorithms on Common Crawl's public web graph and documents every choice below.
      </PageHeader>
      <Disclosures />
      <div className="about-layout">
        <nav aria-label="Methodology contents" className="about-toc">
          <strong className="small muted">CONTENTS</strong>
          <ul>
            {method.toc.map((t) => (
              <li key={t.id}>
                <a href={`#${t.id}`} aria-current={active === t.id ? "location" : undefined}>
                  {t.text}
                </a>
              </li>
            ))}
            <li>
              <a href="#data-documentation" aria-current={active === "data-documentation" ? "location" : undefined}>
                Data documentation
              </a>
            </li>
          </ul>
        </nav>
        <div style={{ minWidth: 0 }}>
          <article className="prose" dangerouslySetInnerHTML={{ __html: method.html }} />
          <hr style={{ margin: "40px 0", border: 0, borderTop: "1px solid var(--border)" }} />
          <article className="prose" id="data-documentation" dangerouslySetInnerHTML={{ __html: data.html }} />
        </div>
      </div>
    </>
  );
}
