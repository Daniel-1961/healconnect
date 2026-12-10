// @vitest-environment jsdom
// Rendered with react-dom directly: no extra test library needed.
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type QueryLike, QueryState } from "./query-state";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const labels = {
  loading: "Loading",
  errorTitle: "Something went wrong",
  errorBody: "Try later",
  retry: "Try again",
};
const q = <T,>(over: Partial<QueryLike<T>>): QueryLike<T> => ({
  data: undefined,
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
  ...over,
});

let host: HTMLDivElement;
let root: Root;
const show = (el: React.ReactElement) => act(() => root.render(el));

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("QueryState (plan 0.6)", () => {
  it("announces loading", () => {
    show(
      <QueryState query={q<string[]>({ isLoading: true })} labels={labels}>
        {() => "content"}
      </QueryState>,
    );
    expect(host.querySelector('[role="status"]')?.textContent).toContain("Loading");
  });

  it("shows the error with Try again, never an empty state", () => {
    const query = q<string[]>({ isError: true });
    show(
      <QueryState query={query} labels={labels} empty={{ title: "Nothing here" }}>
        {() => "content"}
      </QueryState>,
    );
    expect(host.querySelector("h2")?.textContent).toBe("Something went wrong");
    expect(host.textContent).not.toContain("Nothing here");
    act(() => host.querySelector("button")!.click());
    expect(query.refetch).toHaveBeenCalled();
  });

  it("keeps the data when only a refresh failed", () => {
    show(
      <QueryState query={q({ data: ["a", "b"], isError: true })} labels={labels}>
        {(d) => d.join(",")}
      </QueryState>,
    );
    expect(host.textContent).toBe("a,b");
  });

  it("shows its own empty text", () => {
    show(
      <QueryState query={q<string[]>({ data: [] })} labels={labels} empty={{ title: "Nothing here" }}>
        {() => "content"}
      </QueryState>,
    );
    expect(host.textContent).toContain("Nothing here");
  });
});
