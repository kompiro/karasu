import type { DisplayMode } from "@karasu-tools/core";
import { useTranslation } from "../i18n/index.js";
import type { Locale } from "../i18n/locale.js";
import { useTheme, type ThemePreference } from "../theme/index.js";

interface SettingsPaneProps {
  /**
   * How nodes are drawn. Lives in the app reducer, so it arrives as a prop
   * rather than through a context — the pane stays renderable on its own.
   */
  displayMode: DisplayMode;
  onDisplayModeChange: (mode: DisplayMode) => void;
}

export function SettingsPane({ displayMode, onDisplayModeChange }: SettingsPaneProps) {
  const { t, locale, setLocale } = useTranslation();
  const { theme, setTheme } = useTheme();

  return (
    <div className="settings-pane">
      <section className="settings-section">
        <h2 className="settings-section__title">🌐 {t("languageSelector.label")}</h2>

        <div className="settings-field">
          <select
            id="settings-language"
            className="settings-field__input"
            value={locale}
            onChange={(e) => setLocale(e.target.value as Locale)}
            aria-label={t("languageSelector.label")}
          >
            <option value="en">{t("languageSelector.english")}</option>
            <option value="ja">{t("languageSelector.japanese")}</option>
          </select>
        </div>
      </section>

      <section className="settings-section">
        <h2 className="settings-section__title">🎨 {t("theme.label")}</h2>

        <div className="settings-field">
          <select
            id="settings-theme"
            className="settings-field__input"
            value={theme}
            onChange={(e) => setTheme(e.target.value as ThemePreference)}
            aria-label={t("theme.label")}
          >
            <option value="system">{t("theme.system")}</option>
            <option value="light">{t("theme.light")}</option>
            <option value="dark">{t("theme.dark")}</option>
          </select>
        </div>
      </section>

      {/* Icon mode used to be a toggle button in the drill-path row. The node
          redesign (#2366) removed the reasons it was introduced for, so it
          moved here (#2376) — still fully supported, just no longer in the
          main flow. */}
      <section className="settings-section">
        <h2 className="settings-section__title">{t("settings.display.title")}</h2>

        <div className="settings-field">
          <label className="settings-field__label" htmlFor="settings-display-mode">
            {t("settings.displayMode.label")}
          </label>
          <select
            id="settings-display-mode"
            className="settings-field__input"
            value={displayMode}
            onChange={(e) => onDisplayModeChange(e.target.value as DisplayMode)}
            aria-label={t("settings.displayMode.label")}
          >
            <option value="shape">{t("settings.displayMode.shape")}</option>
            <option value="icon">{t("settings.displayMode.icon")}</option>
          </select>
          <p className="settings-field__hint">{t("settings.displayMode.hint")}</p>
        </div>
      </section>

    </div>
  );
}
