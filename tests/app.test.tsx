// @vitest-environment jsdom
import { expect, test } from "vitest";
import { loadPluginApp, renderSlot } from "@get-bb/plugin-sdk/testing/app";

test("регистрация интерфейса проходит проверки bb", async () => {
  const app = await loadPluginApp(() => import("../app"));
  expect(app.navPanels.map((panel) => panel.path)).toEqual(["desk"]);
});

test("страница рендерится без падения", async () => {
  const app = await loadPluginApp(() => import("../app"));
  const slot = renderSlot(app.navPanels[0]!, { subPath: "" }, {});
  await new Promise((resolve) => setTimeout(resolve, 200));
  const text = document.body.textContent ?? "";
  console.log("TEXT:", text.slice(0, 300));
  expect(text).toMatch(/Загружаю проекты|Не удалось загрузить проекты|Файлы/);
  slot.lifecycle.unmount();
});

test("вкладка «Скилы» и кнопка в шапке рендерятся", async () => {
  const app = await loadPluginApp(() => import("../app"));
  const registrations = app as unknown as Record<string, unknown>;
  const tabs = (registrations.tabs ?? registrations.experimental_tabs) as
    | Array<{ id: string }>
    | undefined;
  expect(tabs?.map((tab) => tab.id)).toContain("skills");
  const skills = renderSlot(tabs!.find((tab) => tab.id === "skills")! as never, { subPath: "" } as never, {});
  await new Promise((resolve) => setTimeout(resolve, 100));
  skills.lifecycle.unmount();
  const panel = app.navPanels[0]!;
  expect(panel.headerContent).toBeTypeOf("function");
});

const navItem = (
  id: string,
  label: string,
  icon: { kind: "host"; name: "extensions" | "new-thread" | "search" | "skills" } | { kind: "plugin"; pluginId: string; icon: string | null },
  action: Record<string, string>,
  isVisible = true,
) => ({
  id,
  label,
  icon,
  action,
  isDisabled: false,
  isVisible,
  isLoading: false,
  pluginId: icon.kind === "plugin" ? icon.pluginId : null,
  shortcut: null,
  badge: null,
});

test("полоса навигации: Zloyso Desk стоит выше «Главной»", async () => {
  const app = await loadPluginApp(() => import("../app"));
  const nav = app.experimentalSidebarNavigations.find((entry) => entry.id === "rail");
  expect(nav).toBeDefined();
  const items = [
    navItem("__bb__/new-thread", "New thread", { kind: "host", name: "new-thread" }, { kind: "new-thread" }),
    navItem("__bb__/search-threads", "Search", { kind: "host", name: "search" }, { kind: "search-threads" }),
    navItem("test-plugin/desk", "Zloyso Desk", { kind: "plugin", pluginId: "test-plugin", icon: "zloyso-desk/desk" }, { kind: "open-plugin-panel", pluginId: "test-plugin", panelId: "desk" }),
    navItem("__bb__/skills", "Skills", { kind: "host", name: "skills" }, { kind: "open-skills" }, false),
  ];
  const slot = renderSlot(nav! as never, {} as never, {
    sidebarNavigation: { items: items as never, activeItemId: null, isHomeActive: true },
  });
  const labels = slot
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label"));
  expect(labels.slice(0, 3)).toEqual(["Zloyso Desk", "Главная", "Поиск по диалогам"]);
  expect(labels).toContain("Ещё");
  expect(labels).not.toContain("Навыки"); // скрытый пункт — только в меню «Ещё»
  slot.getAllByRole("button")[0]!.click();
  expect(slot.inspection.sidebarNavigationCalls[0]).toMatchObject({ itemId: "test-plugin/desk" });
  slot.lifecycle.unmount();
});

test("при включённой настройке страница открывается при запуске", async () => {
  const app = await loadPluginApp(() => import("../app"));
  const overlay = app.appOverlays.find((entry) => entry.id === "startup");
  expect(overlay).toBeDefined();
  const slot = renderSlot(overlay! as never, {} as never, { settings: { openOnStartup: true } });
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(slot.inspection.navigateCalls).toEqual([
    expect.objectContaining({ method: "toPluginPanel", path: "desk" }),
  ]);
  slot.lifecycle.unmount();
});
