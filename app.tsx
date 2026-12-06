// Zloyso Desk (bb-plugin-zloyso-desk) — страница «Zloyso Desk».
//
// Слева: переключатель проектов, дерево файлов папки проекта (с созданием,
// загрузкой, переименованием, перемещением и удалением) и список чатов.
// Справа: чат bb (ThreadChat) или окно нового чата с выбором нейросети.
// При переключении проекта открывается последний использованный в нём чат.
// В правой панели bb — вкладка «Скилы» с локальными и глобальными скилами.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  ThreadChat,
  definePluginApp,
  experimental_NewThreadComposer as NewThreadComposer,
  experimental_useAppPanel as useAppPanel,
  experimental_useSidebarThreads as useSidebarThreads,
  useBbNavigate,
  useSdk,
  useSettings,
  type PluginNavPanelProps,
} from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { ChatList } from "./ui/chats";
import { FileTree } from "./ui/files";
import { FolderPickerDialog } from "./ui/folder-picker";
import { FolderOpen, FolderPlus, Sparkles } from "./ui/icons";
import {
  DEFAULT_PROVIDER_ID,
  DEFAULT_REASONING_LEVEL,
  Hint,
  HintProvider,
  IconButton,
  METADATA_KEY,
  NEW_CHAT_SEGMENT,
  Notice,
  PANEL_ID,
  PANEL_PATH,
  SETTING_PROJECTS_FOLDER,
  SKILLS_TAB_ID,
  decodeSegments,
  errorText,
  pickLastChat,
  readChatOpenTimes,
  resolveProject,
  useDeskProjects,
  writeChatOpened,
  writeLastProject,
  type DeskProject,
  type Sdk,
} from "./ui/shared";
import { Rail, RailHeader } from "./ui/rail";
import { SkillsTab } from "./ui/skills";
import { StartupRedirect } from "./ui/startup";

const NAV_ICON = "zloyso-desk/desk";
const SKILLS_ICON = "zloyso-desk/skills";
const ACTIVE_ONLY = ["active"] as const;

const SKILLS_TAB = {
  id: SKILLS_TAB_ID,
  context: { kind: "nav-panel", panelId: PANEL_ID },
  availability: "fixed",
} as const;

// ---------------------------------------------------------------- add project

function AddProjectDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (projectId: string) => void;
}) {
  const sdk = useSdk();
  const [name, setName] = useState("");
  const [path, setPath] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [hostId, setHostId] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [autoPick, setAutoPick] = useState(false);
  const { values: settings, isLoading: settingsLoading } = useSettings();
  const folderSetting = settings?.[SETTING_PROJECTS_FOLDER];
  const projectsFolder = typeof folderSetting === "string" ? folderSetting.trim() : "";

  useEffect(() => {
    if (!open) return;
    setName("");
    setPath("");
    setError(null);
    setPicking(false);
    setAutoPick(true);
    sdk.system.config().then(
      (config) => setHostId(config.primaryHostId),
      (cause) => setError(errorText(cause)),
    );
  }, [open, sdk]);

  // Сразу открываем обзор — в папке для новых проектов из настроек.
  // Ждём настройки, иначе обзор откроется в домашней папке.
  useEffect(() => {
    if (!open || !autoPick || hostId === null || settingsLoading) return;
    setAutoPick(false);
    setPicking(true);
  }, [open, autoPick, hostId, settingsLoading]);

  const onPicked = (picked: string) => {
    setPath(picked);
    if (name.trim() === "") {
      const parts = picked.split(/[\\/]/).filter(Boolean);
      setName(parts[parts.length - 1] ?? "");
    }
  };

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (hostId === null || busy) return;
    const trimmedName = name.trim();
    const trimmedPath = path.trim();
    if (trimmedName === "" || trimmedPath === "") return;
    setBusy(true);
    setError(null);
    try {
      const created = await sdk.projects.create({
        name: trimmedName,
        source: { hostId, path: trimmedPath, type: "local_path" },
      });
      onCreated(created.id);
      onOpenChange(false);
    } catch (cause) {
      setError(`Не удалось создать проект: ${errorText(cause)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Новый проект</DialogTitle>
            <DialogDescription>
              Выберите рабочую папку. Нейросеть в чатах этого проекта будет
              работать только с файлами внутри неё.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5 text-sm">
            <span className="text-muted-foreground">Папка</span>
            <div className="flex gap-2">
              <Input
                value={path}
                onChange={(event) => setPath(event.target.value)}
                placeholder="C:\Users\…\Мой проект"
                aria-label="Путь к папке"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => setPicking(true)}
                disabled={hostId === null}
              >
                <FolderOpen className="size-4" aria-hidden />
                Обзор…
              </Button>
            </div>
          </div>
          <div className="space-y-1.5 text-sm">
            <span className="text-muted-foreground">Название</span>
            <Input
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="Например: Стратегия"
              aria-label="Название проекта"
            />
          </div>
          {error === null ? null : (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="ghost"
              onClick={() => onOpenChange(false)}
            >
              Отмена
            </Button>
            <Button
              type="submit"
              disabled={
                busy || hostId === null || name.trim() === "" || path.trim() === ""
              }
            >
              {busy ? "Создаю…" : "Создать проект"}
            </Button>
          </DialogFooter>
        </form>
        {hostId === null ? null : (
          <FolderPickerDialog
            open={picking}
            hostId={hostId}
            initialPath={path.trim() === "" ? projectsFolder : path}
            onPick={onPicked}
            onOpenChange={setPicking}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- page

function NewChat({
  project,
  sdk,
  onCreated,
}: {
  project: DeskProject;
  sdk: Sdk;
  onCreated: (threadId: string) => void;
}) {
  return (
    <div className="h-full min-h-0 overflow-y-auto">
      <div className="mx-auto flex min-h-full w-full max-w-3xl flex-col justify-center gap-4 px-4 py-6">
        <div className="space-y-1">
          <h2 className="text-lg font-semibold">Новый чат · {project.name}</h2>
          <p className="text-sm text-muted-foreground">
            По умолчанию — Claude Code с уровнем «Высокий»; другую нейросеть
            (Codex, Gemini…) можно выбрать в панели под полем ввода. Она будет
            работать только в папке{" "}
            <code className="break-all">{project.root}</code>.
          </p>
        </div>
        <NewThreadComposer
          key={project.id}
          defaultProjectId={project.id}
          defaultProviderId={DEFAULT_PROVIDER_ID}
          defaultReasoningLevel={DEFAULT_REASONING_LEVEL}
          defaultEnvironment={{
            type: "host",
            hostId: project.hostId,
            workspace: { type: "unmanaged", path: null },
          }}
          draftKey={`zloyso-desk:${project.id}`}
          placeholder="Что нужно сделать в этом проекте?"
          layout="document"
          onSubmit={async (request) => {
            const thread = await sdk.threads.spawn({
              ...request,
              pluginMetadata: { [METADATA_KEY]: true },
            });
            onCreated(thread.id);
          }}
        />
      </div>
    </div>
  );
}

function DeskPage({ subPath }: PluginNavPanelProps) {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const { projects, error, reload } = useDeskProjects();
  const [addOpen, setAddOpen] = useState(false);

  const threadsState = useSidebarThreads({ experimental_lifecycles: ACTIVE_ONLY });

  const [routeProjectId, routeThreadId] = decodeSegments(subPath);
  const project = useMemo(
    () => resolveProject(projects, routeProjectId),
    [projects, routeProjectId],
  );
  const threadId =
    routeThreadId !== undefined && routeThreadId !== NEW_CHAT_SEGMENT
      ? routeThreadId
      : null;
  // В адресе только проект (переключили проект или открыли страницу) —
  // нужно выбрать последний использованный чат этого проекта.
  const choosingChat = project !== null && routeThreadId === undefined;

  useEffect(() => {
    if (project !== null) writeLastProject(project.id);
  }, [project]);

  const openedProjectId = project?.id ?? null;
  useEffect(() => {
    if (openedProjectId !== null && threadId !== null) {
      writeChatOpened(openedProjectId, threadId);
    }
  }, [openedProjectId, threadId]);

  const go = useCallback(
    (projectId: string, nextThreadId: string | null, replace = false) => {
      navigate.toPluginPanel(PANEL_PATH, {
        subPath:
          nextThreadId === null ? projectId : `${projectId}/${nextThreadId}`,
        replace,
      });
    },
    [navigate],
  );

  useEffect(() => {
    if (!choosingChat || project === null) return;
    if (threadsState.status === "loading") return;
    const last =
      threadsState.status === "ready"
        ? pickLastChat(threadsState.threads, project.id, readChatOpenTimes(project.id))
        : null;
    go(project.id, last ?? NEW_CHAT_SEGMENT, true);
  }, [choosingChat, project, threadsState.status, threadsState.threads, go]);

  const projectId = project?.id ?? null;
  const onActiveGone = useCallback(() => {
    if (projectId !== null) go(projectId, NEW_CHAT_SEGMENT, true);
  }, [go, projectId]);

  if (error !== null) {
    return <Notice tone="error">Не удалось загрузить проекты: {error}</Notice>;
  }
  if (projects === null) return <Notice>Загружаю проекты…</Notice>;

  return (
    <HintProvider>
      <div className="flex h-full min-h-0 w-full">
        <aside className="flex w-80 shrink-0 flex-col border-r border-border">
          <div className="space-y-1.5 border-b border-border p-3">
            <div className="flex items-center gap-1.5">
              <Hint label="Выбрать проект">
                <select
                  value={project?.id ?? ""}
                  onChange={(event) => go(event.target.value, null)}
                  className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  aria-label="Проект"
                  disabled={projects.length === 0}
                >
                  {projects.length === 0 ? (
                    <option value="">Нет проектов</option>
                  ) : null}
                  {projects.map((candidate) => (
                    <option key={candidate.id} value={candidate.id}>
                      {candidate.name}
                    </option>
                  ))}
                </select>
              </Hint>
              <IconButton
                icon={FolderPlus}
                label="Добавить проект"
                hint="Добавить проект: выбрать папку и дать название"
                onClick={() => setAddOpen(true)}
              />
            </div>
            {project !== null ? (
              <p
                className="truncate text-xs text-muted-foreground"
                title={project.root}
              >
                {project.root}
              </p>
            ) : null}
          </div>
          {project === null ? (
            <div className="p-3">
              <Notice>
                Добавьте первый проект кнопкой со значком папки: выберите
                рабочую папку и дайте ей название.
              </Notice>
            </div>
          ) : (
            <>
              <FileTree project={project} />
              <ChatList
                project={project}
                activeThreadId={threadId}
                onOpen={(id) => go(project.id, id)}
                onNew={() => go(project.id, NEW_CHAT_SEGMENT)}
                onActiveGone={onActiveGone}
              />
            </>
          )}
        </aside>

        <main className="flex min-h-0 min-w-0 flex-1 flex-col">
          {project === null ? null : choosingChat ? (
            <Notice>Открываю последний чат проекта…</Notice>
          ) : threadId === null ? (
            <NewChat
              project={project}
              sdk={sdk}
              onCreated={(id) => go(project.id, id, true)}
            />
          ) : (
            <ThreadChat key={threadId} threadId={threadId} variant="full" />
          )}
        </main>

        <AddProjectDialog
          open={addOpen}
          onOpenChange={setAddOpen}
          onCreated={(createdId) => {
            void reload().then(() => go(createdId, null));
          }}
        />
      </div>
    </HintProvider>
  );
}

/** Кнопка «Скилы» в шапке страницы: открывает/закрывает вкладку справа. */
function HeaderActions() {
  const panel = useAppPanel();
  return (
    <HintProvider>
      <Hint label="Показать или скрыть скилы проекта (локальные и глобальные)">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => panel.toggleTab({ tab: SKILLS_TAB })}
        >
          <Sparkles className="size-4" aria-hidden />
          Скилы
        </Button>
      </Hint>
    </HintProvider>
  );
}

function SkillsTabWithHints(props: PluginNavPanelProps) {
  return (
    <HintProvider>
      <SkillsTab {...props} />
    </HintProvider>
  );
}

// bb принимает для иконок только обычные функции-компоненты, а иконки lucide —
// объекты forwardRef. Без обёрток регистрация падает и bb отбрасывает весь
// интерфейс плагина (пункт пропадает из меню).
/** Логотип Zloyso Desk — буква «Z» (та же форма, что в assets/icon.svg). */
function NavIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={className}
      fill="currentColor"
      stroke="currentColor"
      strokeWidth={1}
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M5 4H19V7L9.2 17H19V20H5V17L14.8 7H5Z" />
    </svg>
  );
}

function SkillsIcon({ className }: { className?: string }) {
  return <Sparkles className={className} aria-hidden />;
}

export default definePluginApp((app) => {
  app.experimental_icons.register({ name: NAV_ICON, component: NavIcon });
  app.experimental_icons.register({ name: SKILLS_ICON, component: SkillsIcon });
  app.slots.navPanel({
    id: PANEL_ID,
    title: "Zloyso Desk",
    icon: NAV_ICON,
    path: PANEL_PATH,
    component: DeskPage,
    headerContent: HeaderActions,
  });
  // Своя полоса навигации: Zloyso Desk первым, выше «Главной».
  app.slots.experimental_sidebarNavigation({
    id: "rail",
    title: "Zloyso Desk: полоса иконок",
    description: "Стандартная полоса иконок, но Zloyso Desk стоит первым",
    placement: "rail",
    component: Rail,
    headerComponent: RailHeader,
  });
  // Открытие страницы при запуске bb (если включено в настройках).
  app.slots.experimental_appOverlay({ id: "startup", component: StartupRedirect });
  app.slots.experimental_tab({
    context: { kind: "nav-panel", panelId: PANEL_ID },
    availability: "fixed",
    id: SKILLS_TAB_ID,
    title: "Скилы",
    tooltip: "Скилы проекта: локальные и глобальные",
    icon: SKILLS_ICON,
    layout: "flush",
    component: SkillsTabWithHints,
  });
});
