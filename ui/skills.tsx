// Вкладка «Скилы» в правой панели Zloyso Desk: какие скилы видят агенты
// в выбранном проекте, отдельно локальные (из папки проекта) и глобальные.
import { useCallback, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  experimental_FileLink as FileLink,
  experimental_useProviders as useProviders,
  useBbNavigate,
  useSdk,
  type PluginNavPanelProps,
} from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { ChevronDown, ChevronRight, Plus, RefreshCw } from "./icons";
import {
  IconButton,
  NameDialog,
  Notice,
  decodeSegments,
  errorText,
  joinPath,
  resolveProject,
  useDeskProjects,
  type DeskProject,
} from "./shared";

type SkillsResult = Awaited<ReturnType<ReturnType<typeof useSdk>["skills"]["list"]>>;
type Skill = SkillsResult["skills"][number];
type Scope = Skill["scope"];

const LOCAL_SCOPES: readonly Scope[] = [
  "bb-project",
  "shared-project",
  "provider-project",
];

/** Откуда скил: подпись группы. */
const SCOPE_LABELS: Record<Scope, string> = {
  "bb-project": "Папка проекта · .bb/skills (все нейросети)",
  "shared-project": "Папка проекта · .agents/skills",
  "provider-project": "Папка проекта · папка нейросети (.claude, .codex…)",
  "bb-user": "Ваши · ~/.bb/skills (все нейросети)",
  "shared-user": "Ваши · ~/.agents/skills",
  "provider-user": "Ваши · папки нейросетей (~/.claude, ~/.codex…)",
  plugin: "Из плагинов bb",
  "bb-builtin": "Встроенные в bb",
};

const GLOBAL_ORDER: readonly Scope[] = [
  "bb-user",
  "shared-user",
  "provider-user",
  "plugin",
  "bb-builtin",
];

/** Группы, которые по умолчанию свёрнуты: их много и они служебные. */
const COLLAPSED_BY_DEFAULT: ReadonlySet<Scope> = new Set(["plugin", "bb-builtin"]);

const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]{0,62}$/;

function isTrashed(skill: Skill): boolean {
  return /[\\/]\.trash[\\/]/.test(skill.filePath);
}

function skillTemplate(name: string): string {
  return [
    "---",
    `name: ${name}`,
    "description: Опишите одной фразой, когда нейросети применять этот скил.",
    "---",
    "",
    `# ${name}`,
    "",
    "Здесь инструкции для нейросети: что делать, в каком порядке, чего избегать.",
    "",
  ].join("\n");
}

function useSkills(project: DeskProject | null) {
  const sdk = useSdk();
  const [skills, setSkills] = useState<Skill[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    if (project === null) return;
    const controller = new AbortController();
    setError(null);
    sdk.skills
      .list({
        projectId: project.id,
        environmentId: null,
        signal: controller.signal,
      })
      .then(
        (result) => {
          if (controller.signal.aborted) return;
          setSkills(result.skills.filter((skill) => !isTrashed(skill)));
        },
        (cause) => {
          if (controller.signal.aborted) return;
          setError(errorText(cause));
        },
      );
    return () => controller.abort();
  }, [sdk, project, nonce]);

  useEffect(() => setSkills(null), [project?.id]);

  const refresh = useCallback(() => setNonce((value) => value + 1), []);
  return { skills, error, refresh };
}

function SkillRow({
  skill,
  project,
  providerName,
}: {
  skill: Skill;
  project: DeskProject;
  providerName: (id: string) => string;
}) {
  const audience =
    skill.providers.length === 0
      ? "все нейросети"
      : skill.providers.map(providerName).join(", ");
  return (
    <li>
      <FileLink
        target={{ kind: "host", hostId: project.hostId, path: skill.filePath }}
        className="block rounded-md px-2 py-1.5 text-foreground no-underline hover:bg-accent"
        title={skill.filePath}
      >
        <div className="flex items-baseline gap-2">
          <span className="min-w-0 truncate font-mono text-sm">{skill.name}</span>
          {skill.pluginId === null ? null : (
            <span className="shrink-0 text-xs text-muted-foreground">
              {skill.pluginId}
            </span>
          )}
        </div>
        {skill.description === null ? null : (
          <p className="line-clamp-2 text-xs text-muted-foreground">
            {skill.description}
          </p>
        )}
        <p className="mt-0.5 text-[11px] text-muted-foreground/80">
          Видят: {audience}
        </p>
      </FileLink>
    </li>
  );
}

function Group({
  title,
  count,
  defaultOpen,
  children,
}: {
  title: string;
  count: number;
  defaultOpen: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        className="flex w-full items-center gap-1.5 rounded-md px-2 py-1 text-left text-xs text-muted-foreground hover:bg-accent hover:text-foreground"
        aria-expanded={open}
      >
        {open ? (
          <ChevronDown className="size-3.5 shrink-0" aria-hidden />
        ) : (
          <ChevronRight className="size-3.5 shrink-0" aria-hidden />
        )}
        <span className="min-w-0 flex-1 truncate">{title}</span>
        <span className="shrink-0 tabular-nums">{count}</span>
      </button>
      {open ? <ul className="pb-1 pl-3">{children}</ul> : null}
    </div>
  );
}

function Section({
  title,
  hint,
  count,
  children,
}: {
  title: string;
  hint: string;
  count: number;
  children: ReactNode;
}) {
  return (
    <section className="space-y-1">
      <div className="px-2">
        <h3 className="text-sm font-semibold">
          {title} <span className="font-normal text-muted-foreground">· {count}</span>
        </h3>
        <p className="text-xs text-muted-foreground">{hint}</p>
      </div>
      {children}
    </section>
  );
}

export function SkillsTab({ subPath }: PluginNavPanelProps) {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const { projects, error: projectsError } = useDeskProjects();
  const [routeProjectId] = decodeSegments(subPath);
  const project = useMemo(
    () => resolveProject(projects, routeProjectId),
    [projects, routeProjectId],
  );
  const { skills, error, refresh } = useSkills(project);
  const { providers } = useProviders();
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);

  const providerName = useCallback(
    (id: string) =>
      providers.find((provider) => provider.id === id)?.displayName ?? id,
    [providers],
  );

  const filtered = useMemo(() => {
    if (skills === null) return null;
    const needle = query.trim().toLowerCase();
    if (needle === "") return skills;
    return skills.filter(
      (skill) =>
        skill.name.toLowerCase().includes(needle) ||
        (skill.description ?? "").toLowerCase().includes(needle),
    );
  }, [skills, query]);

  const byScope = useMemo(() => {
    const map = new Map<Scope, Skill[]>();
    for (const skill of filtered ?? []) {
      const list = map.get(skill.scope) ?? [];
      list.push(skill);
      map.set(skill.scope, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.name.localeCompare(b.name));
    }
    return map;
  }, [filtered]);

  const countOf = (scopes: readonly Scope[]) =>
    scopes.reduce((sum, scope) => sum + (byScope.get(scope)?.length ?? 0), 0);

  const renderGroups = (scopes: readonly Scope[]) =>
    scopes.map((scope) => {
      const list = byScope.get(scope);
      if (list === undefined || list.length === 0) return null;
      return (
        <Group
          key={scope}
          title={SCOPE_LABELS[scope]}
          count={list.length}
          defaultOpen={query.trim() !== "" || !COLLAPSED_BY_DEFAULT.has(scope)}
        >
          {list.map((skill) => (
            <SkillRow
              key={skill.id}
              skill={skill}
              project={project!}
              providerName={providerName}
            />
          ))}
        </Group>
      );
    });

  const createLocalSkill = async (name: string) => {
    if (project === null) return;
    const path = joinPath(project.root, `.bb/skills/${name}/SKILL.md`);
    const result = await sdk.files.write({
      hostId: project.hostId,
      rootPath: project.root,
      path,
      content: skillTemplate(name),
      createParents: true,
      expectedSha256: null,
    });
    if (result.outcome === "conflict") {
      throw new Error("Скил с таким именем уже есть в проекте.");
    }
    refresh();
    navigate.experimental_openFilePreview({
      target: { kind: "host", hostId: project.hostId, path },
      location: null,
    });
  };

  if (projectsError !== null) {
    return <Notice tone="error">Не удалось загрузить проекты: {projectsError}</Notice>;
  }
  if (projects === null) return <Notice>Загружаю…</Notice>;
  if (project === null) return <Notice>Сначала добавьте проект.</Notice>;

  const localCount = countOf(LOCAL_SCOPES);
  const globalCount = countOf(GLOBAL_ORDER);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="space-y-2 border-b border-border p-3">
        <div className="flex items-center gap-2">
          <p className="min-w-0 flex-1 truncate text-sm">
            Скилы проекта <span className="font-medium">{project.name}</span>
          </p>
          <IconButton
            icon={RefreshCw}
            label="Обновить список скилов"
            onClick={refresh}
          />
        </div>
        <Input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Поиск по названию и описанию"
          aria-label="Поиск скилов"
        />
      </div>
      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-2 pb-4">
        {error !== null ? (
          <Notice tone="error">Не удалось получить скилы: {error}</Notice>
        ) : filtered === null ? (
          <Notice>Загружаю скилы…</Notice>
        ) : (
          <>
            <Section
              title="Локальные"
              hint="Лежат в папке проекта и работают только в нём. Перекрывают глобальные с тем же именем."
              count={localCount}
            >
              {localCount === 0 ? (
                <p className="px-2 text-xs text-muted-foreground">
                  {query.trim() === ""
                    ? "В проекте пока нет своих скилов."
                    : "Ничего не найдено."}
                </p>
              ) : (
                renderGroups(LOCAL_SCOPES)
              )}
              <div className="px-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setCreating(true)}
                >
                  <Plus className="size-4" aria-hidden />
                  Новый локальный скил
                </Button>
              </div>
            </Section>
            <Section
              title="Глобальные"
              hint="Доступны во всех проектах: ваши скилы и скилы из bb и его плагинов."
              count={globalCount}
            >
              {globalCount === 0 ? (
                <p className="px-2 text-xs text-muted-foreground">
                  Ничего не найдено.
                </p>
              ) : (
                renderGroups(GLOBAL_ORDER)
              )}
            </Section>
          </>
        )}
      </div>
      <NameDialog
        open={creating}
        title="Новый локальный скил"
        description={
          <>
            Будет создан файл{" "}
            <code className={cn("break-all")}>.bb/skills/имя/SKILL.md</code> в
            папке проекта. Его увидят все нейросети в чатах этого проекта.
          </>
        }
        label="Имя: латиница, цифры и дефис, например report-style"
        initialValue=""
        submitLabel="Создать"
        validate={(value) =>
          SKILL_NAME_RE.test(value.trim())
            ? null
            : "Только строчные латинские буквы, цифры и дефис (до 63 символов)."
        }
        onSubmit={createLocalSkill}
        onOpenChange={setCreating}
      />
    </div>
  );
}
