// Открытие Zloyso Desk при запуске bb.
//
// Компонент монтируется один раз на окно bb (слот experimental_appOverlay).
// Если в настройках включено «Открывать при запуске», в первые секунды
// после загрузки окна он один раз переходит на страницу плагина.
// Перезагрузка самого плагина (через полминуты и позже) никуда не уводит.
import { useEffect } from "react";
import {
  experimental_usePluginId as usePluginId,
  useBbContext,
  useBbNavigate,
  useSettings,
} from "@get-bb/plugin-sdk/app";
import { PANEL_PATH, SETTING_OPEN_ON_STARTUP } from "./shared";

/** Сколько миллисекунд после загрузки окна считаются «запуском». */
const STARTUP_WINDOW_MS = 30_000;

/** Решение принимаем один раз за жизнь страницы. */
let decided = false;

export function StartupRedirect() {
  const pluginId = usePluginId();
  const navigate = useBbNavigate();
  const context = useBbContext();
  const { values, isLoading } = useSettings();
  const enabled = values?.[SETTING_OPEN_ON_STARTUP] === true;
  const onOwnPage = context.experimental_pluginPanel?.pluginId === pluginId;

  useEffect(() => {
    if (decided || isLoading) return;
    decided = true;
    if (!enabled || onOwnPage) return;
    if (performance.now() > STARTUP_WINDOW_MS) return;
    navigate.toPluginPanel(PANEL_PATH, { replace: true });
  }, [enabled, isLoading, navigate, onOwnPage]);

  return null;
}
