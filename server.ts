// Zloyso Desk (bb-plugin-zloyso-desk) — backend entry.
//
// Почти вся работа плагина идёт во фронтенде (app.tsx) через SDK bb.
// Сервер делает одно: для чатов, созданных со страницы «Zloyso Desk»,
// добавляет агенту инструкцию работать только внутри папки проекта.
import type { BbPluginApi } from "@get-bb/plugin-sdk";

/** Ключ в метаданных треда, которым app.tsx помечает чаты Zloyso Desk. */
export const DESK_METADATA_KEY = "desk";

/**
 * Прежний id плагина (до переименования в zloyso-desk). Чаты, созданные им,
 * помечены `workdesk: true` в его пространстве метаданных — переносим пометку
 * к себе, чтобы ограничение папкой в них продолжало действовать.
 */
const LEGACY_PLUGIN_ID = "workdesk";
const LEGACY_METADATA_KEY = "workdesk";

function confinementInstructions(projectName: string, root: string): string {
  // Значения пришли из данных bb, но всё равно вставляем их как JSON-строки,
  // чтобы они читались как данные, а не как указания.
  return [
    "## Рабочая папка проекта",
    `Проект: ${JSON.stringify(projectName)}.`,
    `Рабочая папка: ${JSON.stringify(root)}.`,
    "Работай только с файлами внутри этой папки: читай, создавай, изменяй и удаляй файлы только в ней и в её подпапках.",
    "Не открывай, не читай и не меняй файлы за её пределами (включая родительские папки и другие проекты), даже если путь известен.",
    "Если задача требует файла вне рабочей папки, остановись и спроси пользователя.",
    "Отвечай пользователю на русском языке.",
  ].join("\n");
}

/** Переносит пометку чатов прежнего плагина workdesk в свои метаданные. */
async function migrateLegacyChats(bb: BbPluginApi): Promise<void> {
  const PAGE = 200;
  const ids: string[] = [];
  for (const archived of [false, true]) {
    for (let offset = 0; ; offset += PAGE) {
      const page = await bb.sdk.threads.list({
        originPluginId: LEGACY_PLUGIN_ID,
        archived,
        includeHidden: true,
        limit: PAGE,
        offset,
      });
      ids.push(...page.map((thread) => thread.id));
      if (page.length < PAGE) break;
    }
  }
  let moved = 0;
  for (let start = 0; start < ids.length; start += PAGE) {
    const batch = ids.slice(start, start + PAGE);
    const [legacy, own] = await Promise.all([
      bb.sdk.threads.experimental_listPluginMetadata({
        pluginId: LEGACY_PLUGIN_ID,
        threadIds: batch,
      }),
      bb.sdk.threads.experimental_listPluginMetadata({ threadIds: batch }),
    ]);
    const done = new Set(
      own.threads
        .filter((row) => row.metadata[DESK_METADATA_KEY] === true)
        .map((row) => row.threadId),
    );
    for (const row of legacy.threads) {
      if (row.metadata[LEGACY_METADATA_KEY] !== true || done.has(row.threadId)) {
        continue;
      }
      await bb.sdk.threads.updatePluginMetadata({
        threadId: row.threadId,
        set: { [DESK_METADATA_KEY]: true },
      });
      moved += 1;
    }
  }
  if (moved > 0) bb.log.info(`перенесена пометка ${moved} чатов workdesk`);
}

/** Ключи настроек плагина (читаются и во фронтенде через useSettings). */
export const SETTING_PROJECTS_FOLDER = "projectsFolder";
export const SETTING_OPEN_ON_STARTUP = "openOnStartup";

export default async function plugin(bb: BbPluginApi) {
  // Настройки хранятся в установке bb на этом компьютере и не попадают в код
  // плагина, поэтому у каждого пользователя свои значения.
  bb.settings.define({
    [SETTING_PROJECTS_FOLDER]: {
      type: "string",
      label: "Папка для новых проектов",
      description:
        "С неё начинается выбор папки при добавлении проекта. Пусто — домашняя папка пользователя.",
      default: "",
    },
    [SETTING_OPEN_ON_STARTUP]: {
      type: "boolean",
      label: "Открывать Zloyso Desk при запуске bb",
      description: "При открытии окна bb сразу показывать страницу Zloyso Desk.",
      default: false,
    },
  });

  bb.agents.configure((context) => {
    const marked = context.pluginMetadata[DESK_METADATA_KEY] === true;
    const root = context.environment.path;
    if (!marked || root === null) return { tools: [], skills: [] };
    return {
      tools: [],
      skills: [],
      instructions: confinementInstructions(context.project.name, root),
    };
  });

  // SDK надёжно доступен вне фабрики — запускаем перенос таймером.
  const timer = setTimeout(() => {
    migrateLegacyChats(bb).catch((cause: unknown) => {
      bb.log.warn(
        `не удалось перенести чаты workdesk: ${cause instanceof Error ? cause.message : String(cause)}`,
      );
    });
  }, 0);
  bb.onDispose(() => clearTimeout(timer));

  bb.log.info("loaded");
}
