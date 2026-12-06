// Полоса навигации слева (вместо стандартной полосы bb).
//
// Встроенная полоса bb закрепляет «Главную» первой, и переставить её нельзя.
// Здесь та же полоса, но первым идёт Zloyso Desk, затем «Главная» и остальные
// пункты в порядке, который пользователь задал в настройках меню.
import type { MouseEvent } from "react";
import {
  experimental_SidebarNavigationIcon as SidebarNavigationIcon,
  experimental_usePluginId as usePluginId,
  experimental_useSidebarNavigation as useSidebarNavigation,
  experimental_useSidebarNavigationSplit as useSidebarNavigationSplit,
  type ExperimentalSidebarNavigationItem,
} from "@get-bb/plugin-sdk/app";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { Icon } from "@/components/ui/icon";
import { SlidersHorizontal } from "./icons";
import { Hint, HintProvider, PANEL_ID } from "./shared";

const NEW_THREAD_ID = "__bb__/new-thread";

/** Русские подписи встроенных пунктов bb (у плагинов — их собственные). */
const BUILTIN_LABELS: Record<string, string> = {
  [NEW_THREAD_ID]: "Новый диалог",
  "__bb__/search-threads": "Поиск по диалогам",
  "__bb__/extensions": "Плагины",
  "__bb__/skills": "Навыки",
  "__bb__/automations": "Автоматизации",
};

function labelOf(item: ExperimentalSidebarNavigationItem): string {
  return BUILTIN_LABELS[item.id] ?? item.label;
}

function targetOf(event: MouseEvent): "split" | "current" {
  return event.metaKey || event.ctrlKey ? "split" : "current";
}

const RAIL_BUTTON = cn(
  "relative size-(--bb-sidebar-control-size) shrink-0 rounded-md p-0 text-muted-foreground ring-sidebar-ring",
  "hover:bg-state-hover hover:text-sidebar-foreground focus-visible:ring-2",
  "aria-[current=page]:bg-state-active aria-[current=page]:text-sidebar-foreground",
  "data-[state=open]:bg-state-active data-[state=open]:text-sidebar-foreground",
  "[&_[data-icon-root]]:size-(--bb-sidebar-control-icon-size) [&_svg]:size-(--bb-sidebar-control-icon-size)",
);

function BadgeDot({ item }: { item: ExperimentalSidebarNavigationItem }) {
  const badge = item.badge;
  if (badge === null) return null;
  const tone =
    badge.tone === "critical"
      ? "bg-destructive text-destructive-foreground"
      : badge.tone === "warning"
        ? "bg-amber-500 text-white"
        : "bg-primary text-primary-foreground";
  if (badge.count !== undefined) {
    return (
      <span
        className={cn(
          "pointer-events-none absolute -right-1 -top-1 min-w-4 rounded-full px-1 text-[10px] leading-4",
          tone,
        )}
        aria-hidden
      >
        {badge.count > 9 ? "9+" : badge.count}
      </span>
    );
  }
  return (
    <span
      className={cn("pointer-events-none absolute right-0.5 top-0.5 size-2 rounded-full", tone)}
      aria-hidden
    />
  );
}

function RailItem({
  item,
  active,
}: {
  item: ExperimentalSidebarNavigationItem;
  active: boolean;
}) {
  const { actions } = useSidebarNavigation();
  const split = useSidebarNavigationSplit(item.id);
  const label = labelOf(item);
  const hint = item.shortcut ? `${label} (${item.shortcut.label})` : label;
  return (
    <Hint label={hint} side="right">
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={item.badge ? `${label}, ${item.badge.label}` : label}
        aria-current={active ? "page" : undefined}
        aria-busy={item.isLoading || undefined}
        aria-keyshortcuts={item.shortcut?.ariaKeyShortcuts}
        disabled={item.isDisabled}
        className={cn(RAIL_BUTTON, item.isLoading && "opacity-60")}
        {...split.splitProps}
        onClick={(event) => actions.activate(item.id, { target: targetOf(event) })}
      >
        <SidebarNavigationIcon icon={item.icon} />
        <BadgeDot item={item} />
      </Button>
    </Hint>
  );
}

/** Полоса иконок: Zloyso Desk, Главная, остальные пункты, «Ещё». */
export function Rail() {
  const pluginId = usePluginId();
  const { items, activeItemId, isHomeActive, actions } = useSidebarNavigation();
  const ownId = `${pluginId}/${PANEL_ID}`;
  const own = items.find((item) => item.id === ownId);
  const rest = items.filter(
    (item) => item.id !== ownId && item.action.kind !== "new-thread",
  );
  const visible = rest.filter((item) => item.isVisible);
  const hidden = rest.filter((item) => !item.isVisible);
  const hiddenHasBadge = hidden.some((item) => item.badge !== null);

  return (
    <HintProvider>
      <div className="flex min-h-0 flex-1 flex-col items-center pb-2">
        <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-1.5 overflow-y-auto py-0.5 [scrollbar-width:none]">
          {own === undefined ? null : (
            <RailItem item={own} active={own.id === activeItemId} />
          )}
          <Hint label="Главная" side="right">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label="Главная"
              aria-current={isHomeActive ? "page" : undefined}
              className={RAIL_BUTTON}
              onClick={(event) =>
                actions.goHome({
                  target: event.metaKey || event.ctrlKey ? "tab" : "current",
                })
              }
            >
              <Icon name="Home" aria-hidden />
            </Button>
          </Hint>
          {visible.map((item) => (
            <RailItem key={item.id} item={item} active={item.id === activeItemId} />
          ))}
          <DropdownMenu>
            <Hint
              label={
                hidden.length > 0
                  ? `Ещё: ${hidden.map(labelOf).join(", ")}`
                  : "Ещё"
              }
              side="right"
            >
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Ещё"
                  className={RAIL_BUTTON}
                >
                  <Icon name="MoreHorizontal" aria-hidden />
                  {hiddenHasBadge ? (
                    <span className="pointer-events-none absolute right-0.5 top-0.5 size-2 rounded-full bg-primary" aria-hidden />
                  ) : null}
                </Button>
              </DropdownMenuTrigger>
            </Hint>
            <DropdownMenuContent side="right" align="start" sideOffset={12} className="w-60">
              {hidden.map((item) => (
                <DropdownMenuItem
                  key={item.id}
                  disabled={item.isDisabled}
                  onSelect={() => actions.activate(item.id, { target: "current" })}
                >
                  <SidebarNavigationIcon icon={item.icon} />
                  <span className="min-w-0 flex-1 truncate">{labelOf(item)}</span>
                  {item.badge ? <span className="size-2 rounded-full bg-primary" aria-hidden /> : null}
                </DropdownMenuItem>
              ))}
              {hidden.length > 0 ? <DropdownMenuSeparator /> : null}
              <DropdownMenuItem onSelect={() => actions.openCustomize()}>
                <SlidersHorizontal className="size-4" aria-hidden />
                Настроить меню…
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </HintProvider>
  );
}

/** Шапка над списком диалогов: кнопка «Новый диалог», как у полосы bb. */
export function RailHeader() {
  const { items, actions, isShortcutModifierHeld } = useSidebarNavigation();
  const split = useSidebarNavigationSplit(NEW_THREAD_ID);
  const item = items.find((candidate) => candidate.id === NEW_THREAD_ID);
  if (item === undefined) return null;
  const label = labelOf(item);
  return (
    <Button
      type="button"
      size="sm"
      variant="ghost"
      className="h-(--bb-sidebar-control-size) w-auto min-w-0 flex-1 cursor-pointer justify-start gap-2 overflow-hidden rounded-md px-2 font-normal text-sidebar-foreground ring-sidebar-ring hover:bg-state-hover focus-visible:ring-2 [&_svg]:size-(--bb-sidebar-control-icon-size)"
      disabled={item.isDisabled}
      aria-keyshortcuts={item.shortcut?.ariaKeyShortcuts}
      aria-label={item.shortcut ? `${label} (${item.shortcut.label})` : label}
      {...split.splitProps}
      onClick={(event) => actions.activate(item.id, { target: targetOf(event) })}
    >
      <SidebarNavigationIcon icon={item.icon} />
      <span className="min-w-0 flex-1 truncate text-left">{label}</span>
      {isShortcutModifierHeld && item.shortcut ? (
        <span className="shrink-0 text-xs text-muted-foreground">{item.shortcut.label}</span>
      ) : null}
    </Button>
  );
}
