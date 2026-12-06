// Список чатов проекта. Все действия — на русском и в одном месте:
// кнопки при наведении (переименовать, удалить), меню «⋯» и правый клик
// (открыть, переименовать, закрепить, в архив, удалить и др.).
import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import {
  experimental_useProviders as useProviders,
  experimental_useSidebarThreads as useSidebarThreads,
  useBbNavigate,
  useSdk,
  type PluginSidebarThread,
} from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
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
  Archive,
  ArchiveRestore,
  Ellipsis,
  MessageSquare,
  MessageSquarePlus,
  Pencil,
  Pin,
  PinOff,
  SquareArrowOutUpRight,
  Trash2,
  type LucideIcon,
} from "./icons";
import {
  ConfirmDialog,
  Hint,
  IconButton,
  Notice,
  SectionHeader,
  errorText,
  type DeskProject,
} from "./shared";

const ACTIVE_ONLY = ["active"] as const;
const WITH_ARCHIVED = ["active", "archived"] as const;
const DANGER_ITEM = "text-destructive focus:text-destructive";

interface ChatAction {
  key: string;
  label: string;
  icon: LucideIcon;
  danger?: boolean;
  separatorBefore?: boolean;
  run: () => void;
}

function StatusDot({ thread }: { thread: PluginSidebarThread }) {
  const busy = thread.status === "active" || thread.status === "starting";
  const label = busy
    ? "Нейросеть работает"
    : thread.hasPendingInteraction
      ? "Нейросеть ждёт вашего ответа"
      : thread.isUnread
        ? "Есть непрочитанные сообщения"
        : null;
  const dot = (
    <span
      className={cn(
        "size-1.5 shrink-0 rounded-full",
        busy
          ? "animate-pulse bg-primary"
          : thread.hasPendingInteraction
            ? "bg-destructive"
            : thread.isUnread
              ? "bg-foreground"
              : "bg-transparent",
      )}
      aria-label={label ?? undefined}
      aria-hidden={label === null}
    />
  );
  return label === null ? dot : <Hint label={label}>{dot}</Hint>;
}

function RenameInput({
  thread,
  onDone,
}: {
  thread: PluginSidebarThread;
  onDone: () => void;
}) {
  const sdk = useSdk();
  const [value, setValue] = useState(thread.title ?? thread.displayTitle);
  const done = useRef(false);

  const save = async () => {
    if (done.current) return;
    done.current = true;
    const title = value.trim();
    if (title !== "" && title !== thread.title) {
      try {
        await sdk.threads.update({ threadId: thread.id, title });
      } catch (cause) {
        toast.error(`Не удалось переименовать: ${errorText(cause)}`);
      }
    }
    onDone();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      event.preventDefault();
      void save();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      done.current = true;
      onDone();
    }
  };

  return (
    <input
      autoFocus
      value={value}
      onChange={(event) => setValue(event.target.value)}
      onFocus={(event) => event.currentTarget.select()}
      onBlur={() => void save()}
      onKeyDown={onKeyDown}
      aria-label="Новое название чата"
      className="my-0.5 h-7 min-w-0 flex-1 rounded-md border border-input bg-background px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
    />
  );
}

function MenuIcon({ icon: IconComponent }: { icon: LucideIcon }) {
  return <IconComponent className="size-4 shrink-0" aria-hidden />;
}

function ContextItems({ items }: { items: readonly ChatAction[] }) {
  return (
    <>
      {items.map((item) => (
        <FragmentWithSeparator key={item.key} separator={item.separatorBefore}>
          <ContextMenuSeparator />
          <ContextMenuItem
            className={item.danger ? DANGER_ITEM : undefined}
            onSelect={item.run}
          >
            <MenuIcon icon={item.icon} />
            {item.label}
          </ContextMenuItem>
        </FragmentWithSeparator>
      ))}
    </>
  );
}

function DropdownItems({ items }: { items: readonly ChatAction[] }) {
  return (
    <>
      {items.map((item) => (
        <FragmentWithSeparator key={item.key} separator={item.separatorBefore}>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            className={item.danger ? DANGER_ITEM : undefined}
            onSelect={item.run}
          >
            <MenuIcon icon={item.icon} />
            {item.label}
          </DropdownMenuItem>
        </FragmentWithSeparator>
      ))}
    </>
  );
}

/** Первый ребёнок — разделитель, показывается только при separator. */
function FragmentWithSeparator({
  separator,
  children,
}: {
  separator?: boolean;
  children: [ReactNode, ReactNode];
}) {
  return (
    <>
      {separator ? children[0] : null}
      {children[1]}
    </>
  );
}

export function ChatList({
  project,
  activeThreadId,
  onOpen,
  onNew,
  onActiveGone,
}: {
  project: DeskProject;
  activeThreadId: string | null;
  onOpen: (threadId: string) => void;
  onNew: () => void;
  /** Открытый чат удалили или убрали в архив. */
  onActiveGone: () => void;
}) {
  const sdk = useSdk();
  const navigate = useBbNavigate();
  const [showArchived, setShowArchived] = useState(false);
  const state = useSidebarThreads({
    experimental_lifecycles: showArchived ? WITH_ARCHIVED : ACTIVE_ONLY,
  });
  const { providers } = useProviders();
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<PluginSidebarThread | null>(null);

  const providerName = (id: string) =>
    providers.find((provider) => provider.id === id)?.displayName ?? id;

  const threads = useMemo(
    () =>
      state.threads
        .filter(
          (thread) =>
            thread.projectId === project.id &&
            !thread.isHidden &&
            thread.parentThreadId === null &&
            (showArchived || !thread.isArchived),
        )
        .slice()
        .sort((a, b) => {
          if (a.isArchived !== b.isArchived) return a.isArchived ? 1 : -1;
          if (a.isPinned !== b.isPinned) return a.isPinned ? -1 : 1;
          return b.updatedAt - a.updatedAt;
        }),
    [state.threads, project.id, showArchived],
  );

  // Если открытый чат пропал из активных (удалён или в архиве) — уходим
  // к новому чату. Реагируем только на чат, который уже видели в списке,
  // чтобы только что созданный чат не «пропадал» до первой синхронизации.
  const seen = useRef(new Set<string>());
  useEffect(() => {
    if (state.status !== "ready" || activeThreadId === null) return;
    const current = state.threads.find((thread) => thread.id === activeThreadId);
    if (current !== undefined && !current.isArchived) {
      seen.current.add(activeThreadId);
      return;
    }
    if (seen.current.has(activeThreadId)) {
      seen.current.delete(activeThreadId);
      onActiveGone();
    }
  }, [state.status, state.threads, activeThreadId, onActiveGone]);

  const attempt = (work: Promise<unknown>, success: string, failure: string) => {
    work.then(
      () => toast.success(success),
      (cause) => toast.error(`${failure}: ${errorText(cause)}`),
    );
  };

  const actionsFor = (thread: PluginSidebarThread): ChatAction[] => {
    const id = thread.id;
    const list: ChatAction[] = [
      { key: "open", label: "Открыть", icon: MessageSquare, run: () => onOpen(id) },
      {
        key: "open-bb",
        label: "Открыть в основном окне bb",
        icon: SquareArrowOutUpRight,
        run: () => navigate.toThread(id),
      },
      {
        key: "rename",
        label: "Переименовать",
        icon: Pencil,
        separatorBefore: true,
        run: () => setRenamingId(id),
      },
    ];
    if (!thread.isArchived) {
      list.push(
        thread.isPinned
          ? {
              key: "unpin",
              label: "Открепить",
              icon: PinOff,
              run: () =>
                attempt(sdk.threads.unpin({ threadId: id }), "Чат откреплён", "Не удалось открепить"),
            }
          : {
              key: "pin",
              label: "Закрепить наверху",
              icon: Pin,
              run: () =>
                attempt(sdk.threads.pin({ threadId: id }), "Чат закреплён", "Не удалось закрепить"),
            },
        {
          key: "archive",
          label: "Убрать в архив",
          icon: Archive,
          run: () =>
            attempt(sdk.threads.archive({ threadId: id }), "Чат убран в архив", "Не удалось убрать в архив"),
        },
      );
    } else {
      list.push({
        key: "unarchive",
        label: "Вернуть из архива",
        icon: ArchiveRestore,
        run: () =>
          attempt(sdk.threads.unarchive({ threadId: id }), "Чат возвращён из архива", "Не удалось вернуть из архива"),
      });
    }
    list.push({
      key: "delete",
      label: "Удалить чат",
      icon: Trash2,
      danger: true,
      separatorBefore: true,
      run: () => setDeleting(thread),
    });
    return list;
  };

  const archivedCount = threads.filter((thread) => thread.isArchived).length;

  return (
    <section className="flex max-h-[45%] min-h-[140px] flex-col border-t border-border">
      <SectionHeader
        title="Чаты проекта"
        action={
          <div className="flex items-center">
            <IconButton
              icon={Archive}
              label={showArchived ? "Скрыть архив" : "Показать архив"}
              hint={showArchived ? "Скрыть архивные чаты" : "Показать архивные чаты"}
              active={showArchived}
              onClick={() => setShowArchived((value) => !value)}
            />
            <IconButton
              icon={MessageSquarePlus}
              label="Новый чат"
              onClick={onNew}
            />
          </div>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto px-1 pb-2">
        {state.status === "loading" ? (
          <Notice>Загружаю чаты…</Notice>
        ) : state.status === "error" ? (
          <Notice tone="error">Не удалось загрузить чаты.</Notice>
        ) : threads.length === 0 ? (
          <Notice>Чатов пока нет.</Notice>
        ) : (
          <ul>
            {threads.map((thread, index) => {
              const firstArchived =
                thread.isArchived &&
                (index === 0 || !threads[index - 1]!.isArchived);
              const items = actionsFor(thread);
              const renaming = renamingId === thread.id;
              const menuOpen = menuOpenId === thread.id;
              return (
                <li key={thread.id}>
                  {firstArchived ? (
                    <p className="px-2 pb-1 pt-3 text-xs text-muted-foreground">
                      Архив · {archivedCount}
                    </p>
                  ) : null}
                  <ContextMenu>
                    <ContextMenuTrigger asChild disabled={renaming}>
                      <div
                        className={cn(
                          "group flex items-center gap-2 rounded-md px-2 text-sm hover:bg-accent",
                          thread.id === activeThreadId && "bg-accent",
                          thread.isArchived && "text-muted-foreground",
                        )}
                      >
                        <StatusDot thread={thread} />
                        {renaming ? (
                          <RenameInput
                            thread={thread}
                            onDone={() => setRenamingId(null)}
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpen(thread.id)}
                            onDoubleClick={() => setRenamingId(thread.id)}
                            className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-left"
                            title={`${thread.displayTitle}\nДвойной клик — переименовать, правый клик — действия`}
                          >
                            {thread.isPinned ? (
                              <Pin className="size-3 shrink-0 text-muted-foreground" aria-label="Закреплён" />
                            ) : null}
                            <span className="min-w-0 flex-1 truncate">
                              {thread.displayTitle}
                            </span>
                            <span
                              className={cn(
                                "shrink-0 text-xs text-muted-foreground group-focus-within:hidden group-hover:hidden",
                                menuOpen && "hidden",
                              )}
                            >
                              {providerName(thread.providerId)}
                            </span>
                          </button>
                        )}
                        {renaming ? null : (
                          <div
                            className={cn(
                              "hidden shrink-0 items-center group-focus-within:flex group-hover:flex",
                              menuOpen && "flex",
                            )}
                          >
                            <IconButton
                              icon={Pencil}
                              label="Переименовать чат"
                              className="size-6"
                              onClick={() => setRenamingId(thread.id)}
                            />
                            <IconButton
                              icon={Trash2}
                              label="Удалить чат"
                              tone="danger"
                              className="size-6"
                              onClick={() => setDeleting(thread)}
                            />
                            <DropdownMenu
                              onOpenChange={(open) =>
                                setMenuOpenId(open ? thread.id : null)
                              }
                            >
                              <Hint label="Все действия с чатом">
                                <DropdownMenuTrigger asChild>
                                  <button
                                    type="button"
                                    aria-label="Все действия с чатом"
                                    className="flex size-6 items-center justify-center rounded text-muted-foreground hover:bg-background hover:text-foreground"
                                  >
                                    <Ellipsis className="size-4" aria-hidden />
                                  </button>
                                </DropdownMenuTrigger>
                              </Hint>
                              <DropdownMenuContent align="start" side="right" className="w-56">
                                <DropdownItems items={items} />
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        )}
                      </div>
                    </ContextMenuTrigger>
                    <ContextMenuContent className="w-56">
                      <ContextItems items={items} />
                    </ContextMenuContent>
                  </ContextMenu>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      <ConfirmDialog
        open={deleting !== null}
        title="Удалить чат?"
        description={
          deleting === null
            ? ""
            : `Чат «${deleting.displayTitle}» будет удалён вместе с перепиской и вложенными чатами. Файлы проекта не затрагиваются.`
        }
        confirmLabel="Удалить чат"
        onConfirm={async () => {
          if (deleting === null) return;
          await sdk.threads.delete({
            threadId: deleting.id,
            childThreadsConfirmed: true,
          });
          toast.success("Чат удалён");
        }}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      />
    </section>
  );
}
