// Общие типы, утилиты и мелкие компоненты страницы «Zloyso Desk».
import { forwardRef, useCallback, useEffect, useState } from "react";
import type {
  ButtonHTMLAttributes,
  FormEvent,
  ReactElement,
  ReactNode,
} from "react";
import { useSdk } from "@get-bb/plugin-sdk/app";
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
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import type { LucideIcon } from "./icons";

export const PANEL_ID = "desk";
export const PANEL_PATH = "desk";
export const SKILLS_TAB_ID = "skills";
/** Ключи настроек (объявлены в server.ts). */
export const SETTING_PROJECTS_FOLDER = "projectsFolder";
export const SETTING_OPEN_ON_STARTUP = "openOnStartup";
export const METADATA_KEY = "desk"; // совпадает с DESK_METADATA_KEY в server.ts
const LAST_PROJECT_KEY = "zloyso-desk:last-project";
/** Ключ до переименования плагина — читаем, если нового ещё нет. */
const LEGACY_LAST_PROJECT_KEY = "bb-plugin-workdesk:last-project";
const LAST_CHATS_KEY = "zloyso-desk:last-chats";
/** Адрес страницы «новый чат» (вместо id чата). */
export const NEW_CHAT_SEGMENT = "new";
/** Провайдер и уровень рассуждений по умолчанию для нового чата. */
export const DEFAULT_PROVIDER_ID = "claude-code";
export const DEFAULT_REASONING_LEVEL = "high"; // «Высокий»

export type Sdk = ReturnType<typeof useSdk>;

export interface DeskProject {
  id: string;
  name: string;
  hostId: string;
  root: string;
}

// ---------------------------------------------------------------- utils

export function errorText(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function readLastProject(): string | null {
  try {
    return (
      window.localStorage.getItem(LAST_PROJECT_KEY) ??
      window.localStorage.getItem(LEGACY_LAST_PROJECT_KEY)
    );
  } catch {
    return null;
  }
}

/** Когда в Zloyso Desk открывали чат: проект → { id чата → время, мс }. */
type LastChats = Record<string, Record<string, number>>;

function readLastChats(): LastChats {
  try {
    const raw = window.localStorage.getItem(LAST_CHATS_KEY);
    const parsed: unknown = raw === null ? null : JSON.parse(raw);
    return parsed !== null && typeof parsed === "object" ? (parsed as LastChats) : {};
  } catch {
    return {};
  }
}

/** Время последнего открытия чатов проекта на этой странице. */
export function readChatOpenTimes(projectId: string): Record<string, number> {
  return readLastChats()[projectId] ?? {};
}

/** Запоминает, что чат проекта только что открыт (храним 20 последних). */
export function writeChatOpened(projectId: string, threadId: string): void {
  try {
    const all = readLastChats();
    const entries = Object.entries({ ...all[projectId], [threadId]: Date.now() })
      .sort((a, b) => b[1] - a[1])
      .slice(0, 20);
    all[projectId] = Object.fromEntries(entries);
    window.localStorage.setItem(LAST_CHATS_KEY, JSON.stringify(all));
  } catch {
    // localStorage недоступен — просто не запоминаем.
  }
}

/** Минимум полей треда, нужный для выбора последнего чата. */
export interface ChatCandidate {
  id: string;
  projectId: string;
  isHidden: boolean;
  isArchived: boolean;
  parentThreadId: string | null;
  updatedAt: number;
  lastReadAt: number | null;
}

/**
 * Последний использованный чат проекта: самое позднее из «открыт в Zloyso
 * Desk», «прочитан в bb» и «обновлён». Архивные, скрытые и вложенные чаты
 * не рассматриваются. null — чатов нет.
 */
export function pickLastChat(
  threads: readonly ChatCandidate[],
  projectId: string,
  openTimes: Readonly<Record<string, number>>,
): string | null {
  let best: string | null = null;
  let bestAt = -Infinity;
  for (const thread of threads) {
    if (
      thread.projectId !== projectId ||
      thread.isHidden ||
      thread.isArchived ||
      thread.parentThreadId !== null
    ) {
      continue;
    }
    const at = Math.max(
      thread.updatedAt,
      thread.lastReadAt ?? 0,
      openTimes[thread.id] ?? 0,
    );
    if (at > bestAt) {
      bestAt = at;
      best = thread.id;
    }
  }
  return best;
}

export function writeLastProject(projectId: string): void {
  try {
    window.localStorage.setItem(LAST_PROJECT_KEY, projectId);
  } catch {
    // localStorage недоступен — просто не запоминаем.
  }
}

function isWindowsPath(root: string): boolean {
  return /^[a-zA-Z]:[\\/]/.test(root) || root.includes("\\");
}

/** Склеивает корень проекта и относительный путь «a/b» с разделителем хоста. */
export function joinPath(root: string, rel: string): string {
  const sep = isWindowsPath(root) ? "\\" : "/";
  const base = root.replace(/[\\/]+$/, "");
  const tail = rel
    .split(/[\\/]/)
    .filter((part) => part !== "")
    .join(sep);
  return tail === "" ? base : `${base}${sep}${tail}`;
}

/** Склеивает относительные пути «a/b» + «c» → «a/b/c». */
export function joinRel(dir: string, name: string): string {
  return dir === "" ? name : `${dir}/${name}`;
}

export function parentRel(rel: string): string {
  const slash = rel.lastIndexOf("/");
  return slash === -1 ? "" : rel.slice(0, slash);
}

export function baseName(rel: string): string {
  const slash = rel.lastIndexOf("/");
  return slash === -1 ? rel : rel.slice(slash + 1);
}

/** Приводит путь к виду «a/b/c» относительно корня. */
export function toRelative(root: string, path: string): string {
  const norm = (value: string) => value.replace(/\\/g, "/").replace(/\/+$/, "");
  const r = norm(root);
  const p = norm(path);
  if (p.toLowerCase().startsWith(`${r.toLowerCase()}/`)) {
    return p.slice(r.length + 1);
  }
  return p.replace(/^\/+/, "");
}

/** Проверка имени файла или папки. Возвращает текст ошибки или null. */
export function validateName(name: string): string | null {
  const trimmed = name.trim();
  if (trimmed === "") return "Введите имя.";
  if (trimmed === "." || trimmed === "..") return "Недопустимое имя.";
  if (/[\\/]/.test(trimmed)) return "Имя не должно содержать / или \\.";
  if (/[<>:"|?*\u0000-\u001f]/.test(trimmed)) {
    return 'Имя не должно содержать символы < > : " | ? *';
  }
  if (/[. ]$/.test(trimmed)) return "Имя не должно заканчиваться точкой или пробелом.";
  if (trimmed.length > 200) return "Слишком длинное имя.";
  return null;
}

export function decodeSegments(subPath: string): string[] {
  return subPath
    .split("/")
    .filter((segment) => segment !== "")
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });
}

// ---------------------------------------------------------------- data

export function useDeskProjects() {
  const sdk = useSdk();
  const [projects, setProjects] = useState<DeskProject[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const reload = useCallback(async () => {
    try {
      const list = await sdk.projects.list();
      const next: DeskProject[] = [];
      for (const project of list) {
        if (project.kind !== "standard") continue;
        const source =
          project.sources.find((candidate) => candidate.isDefault) ??
          project.sources[0];
        if (source === undefined) continue;
        next.push({
          id: project.id,
          name: project.name,
          hostId: source.hostId,
          root: source.path,
        });
      }
      setProjects(next);
      setError(null);
    } catch (cause) {
      setError(errorText(cause));
    }
  }, [sdk]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { projects, error, reload };
}

/** Проект страницы: из адреса, иначе последний открытый, иначе первый. */
export function resolveProject(
  projects: readonly DeskProject[] | null,
  routeProjectId: string | undefined,
): DeskProject | null {
  if (projects === null || projects.length === 0) return null;
  const wanted = routeProjectId ?? readLastProject();
  return projects.find((candidate) => candidate.id === wanted) ?? projects[0]!;
}

// ---------------------------------------------------------------- small UI

export function SectionHeader({
  title,
  action,
}: {
  title: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex h-9 shrink-0 items-center justify-between gap-2 px-3">
      <span className="truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">
        {title}
      </span>
      {action}
    </div>
  );
}

/** Всплывающая подсказка при наведении на элемент. */
export function Hint({
  label,
  side = "bottom",
  children,
}: {
  label: ReactNode;
  side?: "top" | "right" | "bottom" | "left";
  children: ReactElement;
}) {
  return (
    <Tooltip delayDuration={300}>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Провайдер подсказок: оборачивает каждую поверхность плагина. */
export function HintProvider({ children }: { children: ReactNode }) {
  return (
    <TooltipProvider delayDuration={300} skipDelayDuration={150}>
      {children}
    </TooltipProvider>
  );
}

/** Кнопка-иконка с подписью во всплывающей подсказке. */
export const IconButton = forwardRef<
  HTMLButtonElement,
  {
    icon: LucideIcon;
    label: string;
    /** Подсказка, если нужно больше, чем короткое название. */
    hint?: ReactNode;
    onClick?: () => void;
    active?: boolean;
    disabled?: boolean;
    tone?: "default" | "danger";
    className?: string;
  } & Omit<ButtonHTMLAttributes<HTMLButtonElement>, "title" | "onClick">
>(function IconButton(
  {
    icon: IconComponent,
    label,
    hint,
    onClick,
    active = false,
    disabled = false,
    tone = "default",
    className,
    ...rest
  },
  ref,
) {
  const button = (
    <Button
      {...rest}
      ref={ref}
      type="button"
      variant="ghost"
      size="icon"
      className={cn(
        "size-7 text-muted-foreground hover:text-foreground",
        tone === "danger" && "hover:text-destructive",
        active && "bg-accent text-foreground",
        className,
      )}
      aria-label={label}
      aria-pressed={active || undefined}
      disabled={disabled}
      onClick={onClick}
    >
      <IconComponent className="size-4" aria-hidden />
    </Button>
  );
  // У отключённой кнопки нет событий мыши — подсказку вешаем на обёртку.
  return (
    <Hint label={hint ?? label}>
      {disabled ? <span className="inline-flex">{button}</span> : button}
    </Hint>
  );
});

export function Notice({
  children,
  tone = "muted",
}: {
  children: ReactNode;
  tone?: "muted" | "error";
}) {
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "px-2 py-3 text-sm",
        tone === "error" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {children}
    </p>
  );
}

/** Диалог с одним полем: создание файла/папки, переименование. */
export function NameDialog({
  open,
  title,
  description,
  label,
  initialValue,
  submitLabel,
  selectStem = false,
  validate = validateName,
  onSubmit,
  onOpenChange,
}: {
  open: boolean;
  title: string;
  description?: ReactNode;
  label: string;
  initialValue: string;
  submitLabel: string;
  /** Выделить имя без расширения (для переименования файла). */
  selectStem?: boolean;
  validate?: (value: string) => string | null;
  onSubmit: (value: string) => Promise<void>;
  onOpenChange: (open: boolean) => void;
}) {
  const [value, setValue] = useState(initialValue);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setValue(initialValue);
    setError(null);
    setBusy(false);
  }, [open, initialValue]);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const problem = validate(value);
    if (problem !== null) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onSubmit(value.trim());
      onOpenChange(false);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            {description === undefined ? null : (
              <DialogDescription>{description}</DialogDescription>
            )}
          </DialogHeader>
          <Input
            autoFocus
            value={value}
            onChange={(event) => setValue(event.target.value)}
            onFocus={(event) => {
              const input = event.currentTarget;
              const dot = input.value.lastIndexOf(".");
              if (selectStem && dot > 0) input.setSelectionRange(0, dot);
              else input.select();
            }}
            aria-label={label}
            placeholder={label}
          />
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
            <Button type="submit" disabled={busy || value.trim() === ""}>
              {busy ? "Подождите…" : submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Подтверждение опасного действия. */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  onConfirm,
  onOpenChange,
}: {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  onConfirm: () => Promise<void>;
  onOpenChange: (open: boolean) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setBusy(false);
    setError(null);
  }, [open]);

  const confirm = async () => {
    setBusy(true);
    setError(null);
    try {
      await onConfirm();
      onOpenChange(false);
    } catch (cause) {
      setError(errorText(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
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
            type="button"
            variant="destructive"
            disabled={busy}
            onClick={() => void confirm()}
          >
            {busy ? "Подождите…" : confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
