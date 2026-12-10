// @vitest-environment jsdom
import * as React from "react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ProfessionalCard } from "./product";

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

describe("ProfessionalCard", () => {
  it("renders identity, verified pill, rating, specialties, city, languages, session types, price, and availability", () => {
    show(
      <ProfessionalCard
        href="/professionals/mahlet-berhanu"
        name="Mahlet Berhanu"
        typeLabel="Counselor"
        canPrescribe={false}
        prescribeLabel="Can prescribe medicine"
        verified
        verifiedLabel="Verified"
        specializations={["Depression", "Trauma and PTSD", "Grief and loss"]}
        specializationsLabel="Specialty"
        city="Addis Ababa"
        languages={["Amharic", "English"]}
        sessionTypes={[
          { type: "VIDEO", label: "Video" },
          { type: "VOICE", label: "Voice" },
          { type: "CHAT", label: "Chat" },
          { type: "PHONE", label: "Phone call" },
        ]}
        sessionTypesLabel="Session types"
        rating={5.0}
        reviewCount={32}
        ratingLabel="Rating 5.0 out of 5"
        reviewCountLabel="(32 reviews)"
        price={10}
        currency="USD"
        fromLabel="From"
        nextAvailableLabel="Free today at 2:00 PM"
      />,
    );

    const text = host.textContent ?? "";
    expect(text).toContain("Mahlet Berhanu");
    expect(text).toContain("Counselor");
    expect(text).toContain("Verified");
    expect(text).toContain("5.0");
    expect(text).toContain("(32 reviews)");
    expect(text).toContain("Depression");
    expect(text).toContain("Trauma and PTSD");
    expect(text).toContain("Grief and loss");
    expect(text).toContain("Addis Ababa");
    expect(text).toContain("Amharic, English");
    expect(text).toContain("Video");
    expect(text).toContain("Voice");
    expect(text).toContain("Chat");
    expect(text).toContain("Phone call");
    expect(text).toContain("From $10");
    expect(text).toContain("Free today at 2:00 PM");
  });

  it("omits verified badge when verified is false and caps specializations at 4", () => {
    show(
      <ProfessionalCard
        href="/professionals/test"
        name="Test Pro"
        typeLabel="Psychiatrist"
        canPrescribe
        prescribeLabel="Can prescribe medicine"
        verified={false}
        verifiedLabel="Verified"
        specializations={["A", "B", "C", "D", "E"]}
        specializationsLabel="Specialty"
        rating={0}
        reviewCount={0}
        ratingLabel="No rating"
        reviewCountLabel=""
        price={1200}
        currency="ETB"
        fromLabel="From"
      />,
    );

    const text = host.textContent ?? "";
    expect(text).not.toContain("Verified");
    expect(text).toContain("Can prescribe medicine");
    expect(text).toContain("+1");
    expect(text).toContain("From 1,200 ETB");
  });
});
