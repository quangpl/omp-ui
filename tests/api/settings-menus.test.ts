import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { api, freshEnv, setupAdmin, teardown } from "./helpers";

import * as settingsRoute from "@/app/api/v1/settings/route";
import { getRepo } from "@/lib/db";
import { DASHBOARD_MENU_IDS, type AppSettings } from "@/lib/types";

async function getSettings(): Promise<AppSettings> {
  const res = await api<AppSettings>(settingsRoute, "GET", "/settings");
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

async function patchSettings(body: unknown): Promise<AppSettings> {
  const res = await api<AppSettings>(settingsRoute, "PATCH", "/settings", { body });
  expect(res.status, JSON.stringify(res.body)).toBe(200);
  return res.body;
}

afterAll(teardown);

describe("/settings visibleDashboardMenus", () => {
  beforeAll(async () => {
    await freshEnv();
    await setupAdmin();
  });

  // Every case starts from a fresh install's settings (nothing stored yet).
  beforeEach(async () => {
    await (await getRepo()).deleteSetting("app_settings");
  });

  it("shows every menu on a fresh install", async () => {
    expect((await getSettings()).visibleDashboardMenus).toEqual([...DASHBOARD_MENU_IDS]);
  });

  it("PATCH keeps canonical order without duplicates and persists", async () => {
    const saved = await patchSettings({ visibleDashboardMenus: ["stats", "activity", "stats"] });
    expect(saved.visibleDashboardMenus).toEqual(["activity", "stats"]);
    expect((await getSettings()).visibleDashboardMenus).toEqual(["activity", "stats"]);
  });

  it("an empty list hides every menu instead of resetting to the defaults", async () => {
    const saved = await patchSettings({ visibleDashboardMenus: [] });
    expect(saved.visibleDashboardMenus).toEqual([]);
    expect((await getSettings()).visibleDashboardMenus).toEqual([]);
  });

  it("rejects unknown ids and non-arrays without changing the settings", async () => {
    const before = await patchSettings({ visibleDashboardMenus: ["terminal"] });

    for (const body of [{ visibleDashboardMenus: ["projects"] }, { visibleDashboardMenus: "stats" }]) {
      const res = await api(settingsRoute, "PATCH", "/settings", { body });
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(await getSettings()).toEqual(before);
  });

  it("settings stored before the field existed show every menu", async () => {
    await (await getRepo()).setSetting("app_settings", JSON.stringify({ ompPath: "omp" }));
    expect((await getSettings()).visibleDashboardMenus).toEqual([...DASHBOARD_MENU_IDS]);
  });

  it("menus added since a legacy list was saved show by default", async () => {
    const legacy = ["activity", "terminal", "settings"];
    await (await getRepo()).setSetting("app_settings", JSON.stringify({ ompPath: "omp", visibleDashboardMenus: legacy }));
    expect((await getSettings()).visibleDashboardMenus).toEqual(["activity", "terminal", "files", "artifacts", "env", "mcp", "settings"]);
  });

  it("a choice saved under the old Visualize menu id carries over to Activity", async () => {
    const repo = await getRepo();
    await repo.setSetting(
      "app_settings",
      JSON.stringify({ ompPath: "omp", visibleDashboardMenus: ["visualize", "stats"], knownDashboardMenus: [...DASHBOARD_MENU_IDS.map((id) => (id === "activity" ? "visualize" : id))] }),
    );
    expect((await getSettings()).visibleDashboardMenus).toEqual(["activity", "stats"]);
    await repo.setSetting(
      "app_settings",
      JSON.stringify({ ompPath: "omp", visibleDashboardMenus: ["stats"], knownDashboardMenus: [...DASHBOARD_MENU_IDS.map((id) => (id === "activity" ? "visualize" : id))] }),
    );
    expect((await getSettings()).visibleDashboardMenus).toEqual(["stats"]);
  });

  it("a menu hidden after it existed stays hidden", async () => {
    await (await getRepo()).setSetting(
      "app_settings",
      JSON.stringify({ ompPath: "omp", visibleDashboardMenus: ["activity", "stats"] }),
    );
    expect((await getSettings()).visibleDashboardMenus).toEqual(["activity", "files", "artifacts", "env", "mcp", "stats"]);

    const saved = await patchSettings({ visibleDashboardMenus: ["activity", "stats"] });
    expect(saved.visibleDashboardMenus).toEqual(["activity", "stats"]);
    const settings = await getSettings();
    expect(settings.visibleDashboardMenus).toEqual(["activity", "stats"]);
    // Internal bookkeeping, never part of the API.
    expect(settings).not.toHaveProperty("knownDashboardMenus");
  });

  it("saving another setting keeps a hidden menu hidden", async () => {
    await patchSettings({ visibleDashboardMenus: ["terminal"] });
    await patchSettings({ autoRetry: false });
    expect((await getSettings()).visibleDashboardMenus).toEqual(["terminal"]);
  });

  it("stored ids that are no longer menus are dropped", async () => {
    await (await getRepo()).setSetting(
      "app_settings",
      JSON.stringify({
        visibleDashboardMenus: ["projects", "stats", "files"],
        knownDashboardMenus: [...DASHBOARD_MENU_IDS, "projects"],
      }),
    );
    expect((await getSettings()).visibleDashboardMenus).toEqual(["files", "stats"]);
  });
});
