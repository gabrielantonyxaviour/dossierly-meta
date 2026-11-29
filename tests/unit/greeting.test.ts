import "./tax-test-guard";
import { describe, expect, it } from "vitest";
import { greeting } from "@/components/app/format";

describe("greeting in the viewer's local time", () => {
  it.each([
    [0, 0, "Still up"],
    [4, 59, "Still up"],
    [5, 0, "Good morning"],
    [11, 59, "Good morning"],
    [12, 0, "Good afternoon"],
    [17, 59, "Good afternoon"],
    [18, 0, "Good evening"],
    [21, 59, "Good evening"],
    [22, 0, "Still up"],
    [23, 59, "Still up"],
  ] as const)("%i:%i gives %s", (hour, minute, expected) => {
    expect(greeting(new Date(2026, 10, 27, hour, minute))).toBe(expected);
  });
});
