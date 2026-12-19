import { Link } from "react-router-dom";
import { PageHeader } from "../components/PageHeader";
import { SearchBox } from "../components/SearchBox";
import { usePageTitle } from "../usePageTitle";

export function NotFoundPage() {
  usePageTitle("Page not found");
  return (
    <>
      <PageHeader eyebrow="404 · dangling node" art="lost" title={<>This page is a <span className="gradient-text">dangling node</span></>}>
        Links point here, but nothing links onward: there is no page at this address. In PageRank, a random surfer stuck
        on a dangling node teleports somewhere random. You can do better: look up a domain, or go to the{" "}
        <Link to="/">home page</Link> or the <Link to="/playground">playground</Link>.
      </PageHeader>
      <SearchBox autoFocus />
    </>
  );
}
