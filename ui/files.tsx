// Дерево файлов проекта с управлением файлами.
//
// - Клик по файлу выделяет и открывает его, клик по папке — выделяет и
//   раскрывает её.
// - Кнопки в заголовке: новый файл, новая папка, загрузить, переименовать,
//   удалить (две последние действуют на выделенный элемент).
// - Правый клик по строке — меню со всеми действиями; по пустому месту —
//   создание и загрузка в корень проекта.
// - Del — удалить выделенное, F2 — переименовать, Enter — открыть.
// - Перетаскивание строк между папками и файлов с компьютера в дерево.
//
// Все изменения идут через bb.sdk.files с rootPath = папка проекта, поэтому
// выйти за пределы папки нельзя даже ошибкой в пути.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DragEvent, KeyboardEvent, MouseEvent, ReactNode } from "react";
import { useBbNavigate, useSdk } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuShortcut,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import {
  ChevronDown,
  ChevronRight,
  ChevronsDownUp,
  Copy,
  Ellipsis,
  ExternalLink,
  Eye,
  EyeOff,
  File,
  FileImage,
  FilePlus,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  FolderPlus,
  FolderSearch,
  Pencil,
  RefreshCw,
  SquareArrowOutUpRight,
  Trash2,
  Upload,
  type LucideIcon,
} from "./icons";
import {
  ConfirmDialog,
  Hint,
  IconButton,
  NameDialog,
  Notice,
  SectionHeader,
  baseName,
  errorText,
  joinPath,
  joinRel,
  parentRel,
  toRelative,
  type DeskProject,
} from "./shared";

const FILE_LIMIT = 5000;
const FILE_REFRESH_MS = 8000;
const UPLOAD_MAX_BYTES = 25 * 1024 * 1024;
const DRAG_TYPE = "application/x-zloyso-desk-path";

interface FileEntry {
  rel: string;
  kind: "file" | "directory";
}

interface TreeNode {
  name: string;
  rel: string;
  kind: "file" | "directory";
  children: TreeNode[];
}

interface Selection {
  rel: string;
  isDir: boolean;
}

type FileDialog =
  | { kind: "new-file"; dir: string }
  | { kind: "new-folder"; dir: string }
  | { kind: "rename"; rel: string; isDir: boolean }
  | { kind: "delete"; rel: string; isDir: boolean }
  | null;

// ---------------------------------------------------------------- data

function useProjectFiles(project: DeskProject, includeHidden: boolean) {
  const sdk = useSdk();
  const [entries, setEntries] = useState<FileEntry[] | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    setEntries(null);
    setError(null);
  }, [project.id]);

  useEffect(() => {
    const controller = new AbortController();
    let timer: number | undefined;
    const load = async () => {
      if (document.visibilityState === "visible") {
        try {
          const result = await sdk.files.listPaths({
            hostId: project.hostId,
            path: project.root,
            includeFiles: true,
            includeDirectories: true,
            includeHidden,
            limit: FILE_LIMIT,
            signal: controller.signal,
          });
          if (controller.signal.aborted) return;
          setEntries(
            result.paths.map((item) => ({
              rel: toRelative(project.root, item.path),
              kind: item.kind,
            })),
          );
          setTruncated(result.truncated);
          setError(null);
        } catch (cause) {
          if (controller.signal.aborted) return;
          setError(errorText(cause));
        }
      }
      if (!controller.signal.aborted) {
        timer = window.setTimeout(load, FILE_REFRESH_MS);
      }
    };
    void load();
    return () => {
      controller.abort();
      if (timer !== undefined) window.clearTimeout(timer);
    };
  }, [sdk, project.hostId, project.root, includeHidden, nonce]);

  const refresh = useCallback(() => setNonce((value) => value + 1), []);
  return { entries, truncated, error, refresh };
}

function buildTree(entries: readonly FileEntry[]): TreeNode[] {
  const root: TreeNode = { name: "", rel: "", kind: "directory", children: [] };
  const index = new Map<string, TreeNode>([["", root]]);
  const ensureDir = (rel: string): TreeNode => {
    const existing = index.get(rel);
    if (existing !== undefined) return existing;
    const parent = ensureDir(parentRel(rel));
    const node: TreeNode = {
      name: baseName(rel),
      rel,
      kind: "directory",
      children: [],
    };
    parent.children.push(node);
    index.set(rel, node);
    return node;
  };
  for (const entry of entries) {
    if (entry.rel === "") continue;
    if (entry.kind === "directory") {
      ensureDir(entry.rel);
      continue;
    }
    ensureDir(parentRel(entry.rel)).children.push({
      name: baseName(entry.rel),
      rel: entry.rel,
      kind: "file",
      children: [],
    });
  }
  const sort = (node: TreeNode) => {
    node.children.sort((a, b) => {
      if (a.kind !== b.kind) return a.kind === "directory" ? -1 : 1;
      return a.name.localeCompare(b.name, "ru", { numeric: true });
    });
    node.children.forEach(sort);
  };
  sort(root);
  return root.children;
}

function fileIcon(name: string): LucideIcon {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"].includes(ext)) {
    return FileImage;
  }
  if (["md", "txt", "doc", "docx", "pdf", "rtf", "odt"].includes(ext)) {
    return FileText;
  }
  if (["xlsx", "xls", "csv", "ods"].includes(ext)) return FileSpreadsheet;
  return File;
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunk = 0x8000;
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk));
  }
  return btoa(binary);
}

/** Можно ли перенести source в папку target (не в себя и не в потомка). */
function canMoveInto(source: string, targetDir: string): boolean {
  if (parentRel(source) === targetDir) return false;
  return targetDir !== source && !targetDir.startsWith(`${source}/`);
}

// ---------------------------------------------------------------- actions

/** Все действия дерева; строки и меню только вызывают их. */
interface TreeActions {
  project: DeskProject;
  expanded: ReadonlySet<string>;
  selected: Selection | null;
  dropTarget: string | null;
  select: (selection: Selection) => void;
  toggle: (rel: string) => void;
  open: (rel: string) => void;
  newFile: (dir: string) => void;
  newFolder: (dir: string) => void;
  upload: (dir: string) => void;
  rename: (rel: string, isDir: boolean) => void;
  remove: (rel: string, isDir: boolean) => void;
  openExternally: (rel: string) => void;
  copyPath: (rel: string, relative: boolean) => void;
  dragStart: (event: DragEvent, rel: string) => void;
  dragOverDir: (event: DragEvent, dir: string) => void;
  dropDir: (event: DragEvent, dir: string) => void;
}

function MenuIcon({ icon: IconComponent }: { icon: LucideIcon }) {
  return <IconComponent className="size-4 shrink-0" aria-hidden />;
}

const DANGER_ITEM = "text-destructive focus:text-destructive";

/** Меню по правому клику на файле или папке. */
function RowContextMenu({ node, actions }: { node: TreeNode; actions: TreeActions }) {
  const isDir = node.kind === "directory";
  const open = actions.expanded.has(node.rel);
  return (
    <ContextMenuContent className="w-60">
      {isDir ? (
        <>
          <ContextMenuItem onSelect={() => actions.toggle(node.rel)}>
            <MenuIcon icon={open ? Folder : FolderOpen} />
            {open ? "Свернуть папку" : "Развернуть папку"}
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => actions.newFile(node.rel)}>
            <MenuIcon icon={FilePlus} />
            Новый файл в этой папке
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => actions.newFolder(node.rel)}>
            <MenuIcon icon={FolderPlus} />
            Новая папка внутри
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => actions.upload(node.rel)}>
            <MenuIcon icon={Upload} />
            Загрузить файлы в эту папку…
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => actions.openExternally(node.rel)}>
            <MenuIcon icon={FolderSearch} />
            Открыть в проводнике
          </ContextMenuItem>
        </>
      ) : (
        <>
          <ContextMenuItem onSelect={() => actions.open(node.rel)}>
            <MenuIcon icon={FileText} />
            Открыть
            <ContextMenuShortcut>Enter</ContextMenuShortcut>
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => actions.openExternally(node.rel)}>
            <MenuIcon icon={SquareArrowOutUpRight} />
            Открыть в программе по умолчанию
          </ContextMenuItem>
          <ContextMenuItem
            onSelect={() => actions.openExternally(parentRel(node.rel))}
          >
            <MenuIcon icon={FolderSearch} />
            Показать в проводнике
          </ContextMenuItem>
        </>
      )}
      <ContextMenuSeparator />
      <ContextMenuItem onSelect={() => actions.rename(node.rel, isDir)}>
        <MenuIcon icon={Pencil} />
        Переименовать
        <ContextMenuShortcut>F2</ContextMenuShortcut>
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => actions.copyPath(node.rel, false)}>
        <MenuIcon icon={Copy} />
        Копировать полный путь
      </ContextMenuItem>
      <ContextMenuItem onSelect={() => actions.copyPath(node.rel, true)}>
        <MenuIcon icon={Copy} />
        Копировать путь от папки проекта
      </ContextMenuItem>
      <ContextMenuSeparator />
      <ContextMenuItem
        className={DANGER_ITEM}
        onSelect={() => actions.remove(node.rel, isDir)}
      >
        <MenuIcon icon={Trash2} />
        {isDir ? "Удалить папку" : "Удалить файл"}
        <ContextMenuShortcut>Del</ContextMenuShortcut>
      </ContextMenuItem>
    </ContextMenuContent>
  );
}

/** Кнопки, которые появляются на строке при наведении. */
function RowButtons({ node, actions }: { node: TreeNode; actions: TreeActions }) {
  const isDir = node.kind === "directory";
  return (
    <div className="mr-1 hidden shrink-0 items-center group-focus-within:flex group-hover:flex">
      <IconButton
        icon={Pencil}
        label={isDir ? "Переименовать папку" : "Переименовать файл"}
        className="size-6"
        onClick={() => actions.rename(node.rel, isDir)}
      />
      <IconButton
        icon={Trash2}
        label={isDir ? "Удалить папку" : "Удалить файл"}
        tone="danger"
        className="size-6"
        onClick={() => actions.remove(node.rel, isDir)}
      />
    </div>
  );
}

function TreeRows({
  nodes,
  depth,
  actions,
}: {
  nodes: TreeNode[];
  depth: number;
  actions: TreeActions;
}) {
  const { expanded, selected, dropTarget } = actions;
  return (
    <>
      {nodes.map((node) => {
        const isDir = node.kind === "directory";
        const open = isDir && expanded.has(node.rel);
        const isSelected = selected?.rel === node.rel;
        const dropDir = isDir ? node.rel : parentRel(node.rel);
        const RowIcon = isDir ? (open ? FolderOpen : Folder) : fileIcon(node.name);
        const onContextMenu = (event: MouseEvent) => {
          // Не даём меню пустого места открыться поверх меню строки.
          event.stopPropagation();
          actions.select({ rel: node.rel, isDir });
        };
        return (
          <li key={node.rel}>
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <div
                  className={cn(
                    "group flex items-center rounded-md hover:bg-accent",
                    isSelected && "bg-accent",
                    isDir && dropTarget === node.rel && "bg-accent ring-1 ring-ring",
                  )}
                  draggable
                  onDragStart={(event) => actions.dragStart(event, node.rel)}
                  onDragOver={(event) => actions.dragOverDir(event, dropDir)}
                  onDrop={(event) => actions.dropDir(event, dropDir)}
                  onContextMenu={onContextMenu}
                >
                  <button
                    type="button"
                    onClick={() => {
                      actions.select({ rel: node.rel, isDir });
                      if (isDir) actions.toggle(node.rel);
                      else actions.open(node.rel);
                    }}
                    className="flex min-w-0 flex-1 items-center gap-1.5 py-1 pr-1 text-left text-sm"
                    style={{ paddingLeft: `${depth * 12 + (isDir ? 8 : 28)}px` }}
                    aria-expanded={isDir ? open : undefined}
                    title={node.rel}
                  >
                    {isDir ? (
                      open ? (
                        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      ) : (
                        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                      )
                    ) : null}
                    <RowIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                    <span className="min-w-0 truncate">{node.name}</span>
                  </button>
                  <RowButtons node={node} actions={actions} />
                </div>
              </ContextMenuTrigger>
              <RowContextMenu node={node} actions={actions} />
            </ContextMenu>
            {open && node.children.length > 0 ? (
              <ul>
                <TreeRows nodes={node.children} depth={depth + 1} actions={actions} />
              </ul>
            ) : null}
          </li>
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------- tree

export function FileTree({ project }: { project: DeskProject }) {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const [showHidden, setShowHidden] = useState(false);
  const { entries, truncated, error, refresh } = useProjectFiles(
    project,
    showHidden,
  );
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [selected, setSelected] = useState<Selection | null>(null);
  const [dialog, setDialog] = useState<FileDialog>(null);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploadDir = useRef("");
  const uploadInput = useRef<HTMLInputElement>(null);
  const dragSource = useRef<string | null>(null);

  const tree = useMemo(
    () => (entries === null ? null : buildTree(entries)),
    [entries],
  );
  const kinds = useMemo(
    () => new Map(entries?.map((entry) => [entry.rel, entry.kind]) ?? []),
    [entries],
  );

  useEffect(() => {
    setExpanded(new Set());
    setSelected(null);
  }, [project.id]);

  // Выделенный элемент удалили или переименовали снаружи — снимаем выделение.
  useEffect(() => {
    if (selected !== null && entries !== null && !kinds.has(selected.rel)) {
      setSelected(null);
    }
  }, [entries, kinds, selected]);

  const expand = useCallback((dir: string) => {
    if (dir === "") return;
    setExpanded((current) => {
      const next = new Set(current);
      let cursor = dir;
      while (cursor !== "") {
        next.add(cursor);
        cursor = parentRel(cursor);
      }
      return next;
    });
  }, []);

  const toggle = useCallback((rel: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(rel)) next.delete(rel);
      else next.add(rel);
      return next;
    });
  }, []);

  const abs = useCallback(
    (rel: string) => joinPath(project.root, rel),
    [project.root],
  );
  const target = (rel: string) =>
    ({ kind: "host", hostId: project.hostId, path: abs(rel) }) as const;
  const scope = { hostId: project.hostId, rootPath: project.root };

  /** Куда создавать новое: выделенная папка или папка выделенного файла. */
  const targetDir =
    selected === null ? "" : selected.isDir ? selected.rel : parentRel(selected.rel);
  const whereLabel = (dir: string) =>
    dir === "" ? "в корне проекта" : `в папке «${dir}»`;

  // ------------------------------------------------------------ operations

  const openFile = (rel: string) => {
    navigate.experimental_openFilePreview({ target: target(rel), location: null });
  };

  const createFile = async (dir: string, name: string) => {
    const rel = joinRel(dir, name);
    const result = await sdk.files.write({
      ...scope,
      path: abs(rel),
      content: "",
      expectedSha256: null,
    });
    if (result.outcome === "conflict") {
      throw new Error("Файл или папка с таким именем уже есть.");
    }
    expand(dir);
    setSelected({ rel, isDir: false });
    refresh();
    openFile(rel);
  };

  const createFolder = async (dir: string, name: string) => {
    const rel = joinRel(dir, name);
    if (kinds.has(rel)) throw new Error("Файл или папка с таким именем уже есть.");
    await sdk.files.mkdir({ ...scope, path: abs(rel), recursive: false });
    expand(rel);
    setSelected({ rel, isDir: true });
    refresh();
  };

  const moveTo = async (source: string, destination: string) => {
    if (source === destination) return;
    if (kinds.has(destination)) {
      throw new Error(`«${baseName(destination)}» уже есть в этой папке.`);
    }
    const isDir = kinds.get(source) === "directory";
    await sdk.files.move({
      ...scope,
      sourcePath: abs(source),
      destinationPath: abs(destination),
    });
    expand(parentRel(destination));
    setSelected({ rel: destination, isDir });
    refresh();
  };

  const removeEntry = async (rel: string, isDir: boolean) => {
    await sdk.files.remove({ ...scope, path: abs(rel), recursive: isDir });
    setSelected(null);
    toast.success(isDir ? `Папка «${baseName(rel)}» удалена` : `Файл «${baseName(rel)}» удалён`);
    refresh();
  };

  const upload = async (dir: string, files: readonly File[]) => {
    if (files.length === 0) return;
    setUploading(true);
    const skipped: string[] = [];
    const tooBig: string[] = [];
    let done = 0;
    try {
      for (const file of files) {
        if (file.size > UPLOAD_MAX_BYTES) {
          tooBig.push(file.name);
          continue;
        }
        const result = await sdk.files.write({
          ...scope,
          path: abs(joinRel(dir, file.name)),
          content: toBase64(await file.arrayBuffer()),
          contentEncoding: "base64",
          expectedSha256: null,
        });
        if (result.outcome === "conflict") skipped.push(file.name);
        else done += 1;
      }
      if (done > 0) toast.success(`Загружено файлов: ${done}`);
      if (skipped.length > 0) {
        toast.error(`Уже существуют, не перезаписаны: ${skipped.join(", ")}`);
      }
      if (tooBig.length > 0) {
        toast.error(`Больше 25 МБ, пропущены: ${tooBig.join(", ")}`);
      }
    } catch (cause) {
      toast.error(`Не удалось загрузить: ${errorText(cause)}`);
    } finally {
      setUploading(false);
      expand(dir);
      refresh();
    }
  };

  const startUpload = (dir: string) => {
    uploadDir.current = dir;
    uploadInput.current?.click();
  };

  const actions: TreeActions = {
    project,
    expanded,
    selected,
    dropTarget,
    select: setSelected,
    toggle,
    open: openFile,
    newFile: (dir) => setDialog({ kind: "new-file", dir }),
    newFolder: (dir) => setDialog({ kind: "new-folder", dir }),
    upload: startUpload,
    rename: (rel, isDir) => setDialog({ kind: "rename", rel, isDir }),
    remove: (rel, isDir) => setDialog({ kind: "delete", rel, isDir }),
    openExternally: (rel) => {
      const opened = navigate.experimental_openFileExternally({
        target: target(rel),
        location: null,
      });
      if (!opened) toast.error("Не удалось открыть во внешней программе.");
    },
    copyPath: (rel, relative) => {
      const text = relative ? rel : abs(rel);
      navigator.clipboard.writeText(text).then(
        () => toast.success("Путь скопирован"),
        () => toast.error("Не удалось скопировать путь"),
      );
    },
    dragStart: (event, rel) => {
      dragSource.current = rel;
      event.dataTransfer.setData(DRAG_TYPE, rel);
      event.dataTransfer.effectAllowed = "move";
    },
    dragOverDir: (event, dir) => {
      const types = event.dataTransfer.types;
      const internal = types.includes(DRAG_TYPE);
      const external = types.includes("Files");
      if (!internal && !external) return;
      if (internal) {
        const source = dragSource.current;
        if (source === null || !canMoveInto(source, dir)) return;
      }
      event.preventDefault();
      event.stopPropagation();
      event.dataTransfer.dropEffect = internal ? "move" : "copy";
      setDropTarget(dir);
    },
    dropDir: (event, dir) => {
      const source = event.dataTransfer.getData(DRAG_TYPE);
      // Сюда нельзя — пусть событие всплывёт к родителю (обычно к корню).
      if (source !== "" && !canMoveInto(source, dir)) return;
      event.preventDefault();
      event.stopPropagation();
      setDropTarget(null);
      dragSource.current = null;
      if (source !== "") {
        moveTo(source, joinRel(dir, baseName(source))).catch((cause) =>
          toast.error(`Не удалось переместить: ${errorText(cause)}`),
        );
        return;
      }
      void upload(dir, Array.from(event.dataTransfer.files));
    },
  };

  const onTreeKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (selected === null || dialog !== null) return;
    if (event.target instanceof HTMLInputElement) return;
    if (event.key === "Delete") {
      event.preventDefault();
      actions.remove(selected.rel, selected.isDir);
    } else if (event.key === "F2") {
      event.preventDefault();
      actions.rename(selected.rel, selected.isDir);
    } else if (event.key === "Escape") {
      setSelected(null);
    }
  };

  // ------------------------------------------------------------ dialogs

  function renderDialog(): ReactNode {
    if (dialog === null) return null;
    const close = (open: boolean) => {
      if (!open) setDialog(null);
    };
    switch (dialog.kind) {
      case "new-file":
        return (
          <NameDialog
            open
            title="Новый файл"
            description={`Файл будет создан ${whereLabel(dialog.dir)}.`}
            label="Имя файла, например заметки.md"
            initialValue=""
            submitLabel="Создать"
            onSubmit={(name) => createFile(dialog.dir, name)}
            onOpenChange={close}
          />
        );
      case "new-folder":
        return (
          <NameDialog
            open
            title="Новая папка"
            description={`Папка будет создана ${whereLabel(dialog.dir)}.`}
            label="Имя папки"
            initialValue=""
            submitLabel="Создать"
            onSubmit={(name) => createFolder(dialog.dir, name)}
            onOpenChange={close}
          />
        );
      case "rename":
        return (
          <NameDialog
            open
            title={dialog.isDir ? "Переименовать папку" : "Переименовать файл"}
            label="Новое имя"
            initialValue={baseName(dialog.rel)}
            selectStem={!dialog.isDir}
            submitLabel="Переименовать"
            onSubmit={(name) =>
              moveTo(dialog.rel, joinRel(parentRel(dialog.rel), name))
            }
            onOpenChange={close}
          />
        );
      case "delete":
        return (
          <ConfirmDialog
            open
            title={dialog.isDir ? "Удалить папку?" : "Удалить файл?"}
            description={
              dialog.isDir
                ? `Папка «${dialog.rel}» будет удалена вместе со всем содержимым. Отменить это нельзя.`
                : `Файл «${dialog.rel}» будет удалён. Отменить это нельзя.`
            }
            confirmLabel="Удалить"
            onConfirm={() => removeEntry(dialog.rel, dialog.isDir)}
            onOpenChange={close}
          />
        );
    }
  }

  const selectedLabel =
    selected === null
      ? null
      : `${selected.isDir ? "папку" : "файл"} «${baseName(selected.rel)}»`;

  return (
    <section className="flex min-h-0 flex-1 flex-col">
      <SectionHeader
        title="Файлы"
        action={
          <div className="flex items-center">
            <IconButton
              icon={FilePlus}
              label="Новый файл"
              hint={`Новый файл ${whereLabel(targetDir)}`}
              onClick={() => actions.newFile(targetDir)}
            />
            <IconButton
              icon={FolderPlus}
              label="Новая папка"
              hint={`Новая папка ${whereLabel(targetDir)}`}
              onClick={() => actions.newFolder(targetDir)}
            />
            <IconButton
              icon={Upload}
              label="Загрузить файлы"
              hint={`Загрузить файлы с компьютера ${whereLabel(targetDir)}`}
              onClick={() => startUpload(targetDir)}
            />
            <IconButton
              icon={Pencil}
              label="Переименовать"
              hint={
                selectedLabel === null
                  ? "Переименовать — сначала выберите файл или папку"
                  : `Переименовать ${selectedLabel} (F2)`
              }
              disabled={selected === null}
              onClick={() => {
                if (selected !== null) actions.rename(selected.rel, selected.isDir);
              }}
            />
            <IconButton
              icon={Trash2}
              label="Удалить"
              hint={
                selectedLabel === null
                  ? "Удалить — сначала выберите файл или папку"
                  : `Удалить ${selectedLabel} (Del)`
              }
              tone="danger"
              disabled={selected === null}
              onClick={() => {
                if (selected !== null) actions.remove(selected.rel, selected.isDir);
              }}
            />
            <DropdownMenu>
              <Hint label="Другие действия">
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Другие действия"
                    className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                  >
                    <Ellipsis className="size-4" aria-hidden />
                  </button>
                </DropdownMenuTrigger>
              </Hint>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuItem onSelect={refresh}>
                  <MenuIcon icon={RefreshCw} />
                  Обновить список файлов
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setExpanded(new Set())}>
                  <MenuIcon icon={ChevronsDownUp} />
                  Свернуть все папки
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => setShowHidden((v) => !v)}>
                  <MenuIcon icon={showHidden ? EyeOff : Eye} />
                  {showHidden ? "Не показывать скрытые файлы" : "Показать скрытые файлы"}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => actions.openExternally("")}>
                  <MenuIcon icon={ExternalLink} />
                  Открыть папку проекта в проводнике
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        }
      />
      <ContextMenu>
        <ContextMenuTrigger asChild>
          <div
            tabIndex={0}
            className={cn(
              "min-h-0 flex-1 overflow-y-auto px-1 pb-2 outline-none",
              dropTarget === "" && "bg-accent/50",
            )}
            onKeyDown={onTreeKeyDown}
            onClick={(event) => {
              if (event.target === event.currentTarget) setSelected(null);
            }}
            onContextMenu={() => setSelected(null)}
            onDragOver={(event) => actions.dragOverDir(event, "")}
            onDragLeave={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
                setDropTarget(null);
              }
            }}
            onDrop={(event) => actions.dropDir(event, "")}
            onDragEnd={() => {
              dragSource.current = null;
              setDropTarget(null);
            }}
          >
            {uploading ? <Notice>Загружаю файлы…</Notice> : null}
            {error !== null ? (
              <Notice tone="error">Не удалось прочитать папку: {error}</Notice>
            ) : tree === null ? (
              <Notice>Загружаю файлы…</Notice>
            ) : tree.length === 0 ? (
              <Notice>
                Папка пуста. Создайте файл, перетащите файлы сюда или попросите
                нейросеть.
              </Notice>
            ) : (
              <ul>
                <TreeRows nodes={tree} depth={0} actions={actions} />
              </ul>
            )}
            {truncated ? (
              <p className="px-2 pt-2 text-xs text-muted-foreground">
                Показаны первые {FILE_LIMIT} элементов.
              </p>
            ) : null}
          </div>
        </ContextMenuTrigger>
        <ContextMenuContent className="w-60">
          <ContextMenuItem onSelect={() => actions.newFile("")}>
            <MenuIcon icon={FilePlus} />
            Новый файл в корне проекта
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => actions.newFolder("")}>
            <MenuIcon icon={FolderPlus} />
            Новая папка в корне проекта
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => startUpload("")}>
            <MenuIcon icon={Upload} />
            Загрузить файлы…
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem onSelect={refresh}>
            <MenuIcon icon={RefreshCw} />
            Обновить список файлов
          </ContextMenuItem>
          <ContextMenuItem onSelect={() => actions.openExternally("")}>
            <MenuIcon icon={ExternalLink} />
            Открыть папку проекта в проводнике
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      <p className="shrink-0 truncate border-t border-border px-3 py-1 text-[11px] text-muted-foreground">
        {selectedLabel === null
          ? "Правый клик — все действия с файлом"
          : `Выбрано: ${selected!.rel} · Del — удалить, F2 — переименовать`}
      </p>
      <input
        ref={uploadInput}
        type="file"
        multiple
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files ?? []);
          event.target.value = "";
          void upload(uploadDir.current, files);
        }}
      />
      {renderDialog()}
    </section>
  );
}
