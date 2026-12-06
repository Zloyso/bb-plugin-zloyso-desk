// Обозреватель папок для выбора рабочей папки проекта.
// Системный диалог bb (hosts.pickFolder) работает только на macOS, поэтому
// на Windows показываем свой список папок через hosts.directory.
import { useCallback, useEffect, useState } from "react";
import { useSdk } from "@get-bb/plugin-sdk/app";
import { toast } from "sonner";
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
import { cn } from "@/lib/utils";
import { ArrowUp, Folder, FolderPlus, HardDrive, Home } from "./icons";
import { Hint, IconButton, NameDialog, Notice, errorText, joinPath } from "./shared";

interface Listing {
  directory: string;
  parent: string | null;
  roots: string[];
  folders: { name: string; path: string }[];
}

export function FolderPickerDialog({
  open,
  hostId,
  initialPath,
  onPick,
  onOpenChange,
}: {
  open: boolean;
  hostId: string;
  initialPath: string;
  onPick: (path: string) => void;
  onOpenChange: (open: boolean) => void;
}) {
  const sdk = useSdk();
  const [listing, setListing] = useState<Listing | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [address, setAddress] = useState("");
  const [creating, setCreating] = useState(false);
  const [home, setHome] = useState<string | null>(null);

  const load = useCallback(
    async (path: string | undefined): Promise<boolean> => {
      setLoading(true);
      setError(null);
      try {
        const result = await sdk.hosts.directory({
          hostId,
          ...(path === undefined || path.trim() === "" ? {} : { path: path.trim() }),
        });
        const folders = result.entries
          .filter((entry) => entry.kind === "directory")
          .map((entry) => ({ name: entry.name, path: entry.path }))
          .sort((a, b) => a.name.localeCompare(b.name, "ru", { numeric: true }));
        setListing({
          directory: result.directory,
          parent: result.parent,
          roots: result.roots,
          folders,
        });
        setAddress(result.directory);
        if (path === undefined) setHome(result.directory);
        return true;
      } catch (cause) {
        setError(`Не удалось открыть папку: ${errorText(cause)}`);
        return false;
      } finally {
        setLoading(false);
      }
    },
    [sdk, hostId],
  );

  useEffect(() => {
    if (!open) return;
    setListing(null);
    const start = initialPath.trim();
    void load(start === "" ? undefined : start).then(async (ok) => {
      // Папки из настройки нет (удалили или опечатка) — открываем домашнюю.
      if (!ok && start !== "") {
        await load(undefined);
        toast.error(`Папка «${start}» не найдена, открыта домашняя папка.`);
        return;
      }
      if (home === null) {
        sdk.hosts.directory({ hostId }).then(
          (result) => setHome(result.directory),
          () => undefined,
        );
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, hostId]);

  const createFolder = async (name: string) => {
    if (listing === null) return;
    const path = joinPath(listing.directory, name);
    await sdk.files.mkdir({ hostId, path, recursive: false });
    await load(path);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Выбор рабочей папки</DialogTitle>
          <DialogDescription>
            Откройте нужную папку двойным кликом и нажмите «Выбрать эту папку».
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <div className="flex items-center gap-1">
            <IconButton
              icon={ArrowUp}
              label="На уровень выше"
              disabled={listing?.parent == null || loading}
              onClick={() => {
                if (listing?.parent != null) void load(listing.parent);
              }}
            />
            <IconButton
              icon={Home}
              label="Домашняя папка"
              disabled={home === null || loading}
              onClick={() => {
                if (home !== null) void load(home);
              }}
            />
            <form
              className="min-w-0 flex-1"
              onSubmit={(event) => {
                event.preventDefault();
                void load(address);
              }}
            >
              <Input
                value={address}
                onChange={(event) => setAddress(event.target.value)}
                aria-label="Адрес папки"
                placeholder="Введите путь и нажмите Enter"
              />
            </form>
            <IconButton
              icon={FolderPlus}
              label="Создать папку здесь"
              disabled={listing === null || loading}
              onClick={() => setCreating(true)}
            />
          </div>

          {listing !== null && listing.roots.length > 1 ? (
            <div className="flex flex-wrap gap-1">
              {listing.roots.map((root) => (
                <Hint key={root} label={`Открыть диск ${root}`}>
                  <button
                    type="button"
                    onClick={() => void load(root)}
                    className="flex items-center gap-1 rounded-md border border-border px-2 py-0.5 text-xs hover:bg-accent"
                  >
                    <HardDrive className="size-3.5" aria-hidden />
                    {root}
                  </button>
                </Hint>
              ))}
            </div>
          ) : null}

          <div className="h-72 overflow-y-auto rounded-md border border-border p-1">
            {error !== null ? (
              <Notice tone="error">{error}</Notice>
            ) : listing === null ? (
              <Notice>Загружаю…</Notice>
            ) : listing.folders.length === 0 ? (
              <Notice>В этой папке нет вложенных папок.</Notice>
            ) : (
              <ul>
                {listing.folders.map((folder) => (
                  <li key={folder.path}>
                    <button
                      type="button"
                      onDoubleClick={() => void load(folder.path)}
                      onClick={() => setAddress(folder.path)}
                      className={cn(
                        "flex w-full items-center gap-2 rounded-md px-2 py-1 text-left text-sm hover:bg-accent",
                        address === folder.path && "bg-accent",
                      )}
                      title="Клик — выбрать, двойной клик — открыть"
                    >
                      <Folder className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                      <span className="min-w-0 truncate">{folder.name}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          <p className="truncate text-xs text-muted-foreground" title={address}>
            Будет выбрана: {address === "" ? "—" : address}
          </p>
        </div>

        <DialogFooter>
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button
            type="button"
            disabled={address.trim() === "" || loading}
            onClick={() => {
              onPick(address.trim());
              onOpenChange(false);
            }}
          >
            Выбрать эту папку
          </Button>
        </DialogFooter>

        <NameDialog
          open={creating}
          title="Новая папка"
          description={
            listing === null ? undefined : `Папка будет создана в «${listing.directory}».`
          }
          label="Имя папки"
          initialValue=""
          submitLabel="Создать"
          onSubmit={createFolder}
          onOpenChange={setCreating}
        />
      </DialogContent>
    </Dialog>
  );
}
