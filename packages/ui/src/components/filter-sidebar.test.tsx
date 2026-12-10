// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FilterChecklist, FilterSection, FilterSegmentedControl, FilterSidebar } from "./filter-sidebar";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

describe("FilterSidebar", () => {
  it("renders title, active count badge, and clear-all button when active", () => {
    const onClearAll = vi.fn();
    show(
      <FilterSidebar title="Filters" activeCount={3} clearAllLabel="Clear all" onClearAll={onClearAll}>
        <div>body</div>
      </FilterSidebar>,
    );
    expect(host.textContent).toContain("Filters");
    expect(host.textContent).toContain("3");
    const clearBtn = [...host.querySelectorAll("button")].find((b) => b.textContent === "Clear all");
    expect(clearBtn).toBeTruthy();
    act(() => clearBtn!.click());
    expect(onClearAll).toHaveBeenCalledTimes(1);
  });

  it("hides clear-all button when activeCount is 0", () => {
    show(
      <FilterSidebar title="Filters" activeCount={0} clearAllLabel="Clear all" onClearAll={vi.fn()}>
        <div>body</div>
      </FilterSidebar>,
    );
    expect(host.textContent).not.toContain("Clear all");
  });
});

describe("FilterSection", () => {
  it("toggles open/closed and clears only its own section", () => {
    const onClear = vi.fn();
    show(
      <FilterSection title="Type" defaultOpen={false} activeCount={2} clearLabel="Clear" onClear={onClear}>
        <div>Checkbox items</div>
      </FilterSection>,
    );
    expect(host.textContent).not.toContain("Checkbox items");
    const toggle = host.querySelector('button[aria-expanded="false"]') as HTMLButtonElement;
    expect(toggle).toBeTruthy();
    act(() => toggle.click());
    expect(host.textContent).toContain("Checkbox items");

    const clearBtn = host.querySelector('button[aria-label="Clear Type"]') as HTMLButtonElement;
    expect(clearBtn).toBeTruthy();
    act(() => clearBtn.click());
    expect(onClear).toHaveBeenCalledTimes(1);
  });
});

describe("FilterChecklist", () => {
  it("renders checkboxes, toggles selection, and filters long lists via search", () => {
    const onToggle = vi.fn();
    const options = [
      { value: "a", label: "Anxiety" },
      { value: "b", label: "Depression" },
      { value: "c", label: "Trauma" },
      { value: "d", label: "Grief" },
      { value: "e", label: "Stress" },
      { value: "f", label: "Sleep" },
      { value: "g", label: "Family" },
    ];
    show(
      <FilterChecklist
        label="Specialty"
        options={options}
        selected={["a"]}
        onToggle={onToggle}
        searchable
        searchPlaceholder="Filter options"
        emptyLabel="No matching options"
      />,
    );

    const anxietyBtn = host.querySelector(
      'button[role="checkbox"][aria-checked="true"]',
    ) as HTMLButtonElement;
    expect(anxietyBtn.textContent).toContain("Anxiety");
    act(() => anxietyBtn.click());
    expect(onToggle).toHaveBeenCalledWith("a");

    const searchInput = host.querySelector("input[type='text']") as HTMLInputElement;
    expect(searchInput).toBeTruthy();
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
    act(() => {
      setter.call(searchInput, "zzz");
      searchInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    expect(host.textContent).toContain("No matching options");
  });
});

describe("FilterSegmentedControl", () => {
  it("switches selected radio value", () => {
    const onChange = vi.fn();
    show(
      <FilterSegmentedControl
        label="Currency"
        value="ETB"
        onChange={onChange}
        options={[
          { value: "ETB", label: "ETB" },
          { value: "USD", label: "USD" },
        ]}
      />,
    );
    const usdBtn = [...host.querySelectorAll('button[role="radio"]')].find((b) => b.textContent === "USD")!;
    expect(usdBtn.getAttribute("aria-checked")).toBe("false");
    act(() => (usdBtn as HTMLButtonElement).click());
    expect(onChange).toHaveBeenCalledWith("USD");
  });
});
