import "./tax-test-guard";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { AppShell } from "@/components/app/AppShell";

vi.mock("next/navigation", () => ({ usePathname: () => "/app" }));
vi.mock("@/components/app/people/usePeople", () => ({
  useActivePerson: () => "client",
  usePeople: () => ({
    people: [
      { id: "client", name: "Filip Novak", city: "Gdańsk" },
      { id: "me", name: "Eva Novak", city: "Kraków" },
    ],
  }),
}));

it("keeps the holder's name, initials and city in the sidebar while PersonBar names the selected client", () => {
  const html = renderToStaticMarkup(createElement(AppShell, { children: null }));
  const sidebar = html.match(/<aside\b[^>]*>(.*?)<\/aside>/s)?.[1];
  expect(sidebar).toContain("Eva Novak");
  expect(sidebar).toContain(">EN<");
  expect(sidebar).toContain("Kraków");
  expect(sidebar).not.toContain("Filip Novak");
  expect(html.match(/role="status"(.*?)<\/div>/s)?.[1]).toContain("Filip Novak");
});
