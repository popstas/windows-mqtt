# Tauri: устройство, связки JS/Rust, грабли

## Tauri Architecture

- **Tauri v2** (not v1, not Electron). Config schema: `https://schema.tauri.app/config/2`

- Rust backend in `src-tauri/src/main.rs` — resolves an "app root" (dev: project root; bundled: `resource_dir/_up_`) via `resolve_app_root`, spawns the Node.js server from `setup()` as a child process via `tauri-plugin-shell`, and kills it gracefully on Quit (sends `app/shutdown` IPC action, then hard-kills after 800ms)

- Permissions defined in `src-tauri/capabilities/default.json` (replaces v1 `allowlist`)

- Tray icon built inside `.setup()` using `TrayIconBuilder`, with `on_menu_event` and `on_tray_icon_event` closures

- Shell commands use `app.shell().command()` (from `ShellExt` trait), NOT `tauri::api::process::Command`

- `CommandEvent::Stdout/Stderr` returns `Vec<u8>`, convert with `String::from_utf8_lossy`

- Build check: `cd src-tauri && cargo check`

- Типы без TypeScript: `jsconfig.json` включает `checkJs`, `npm run typecheck`
  (`tsc --noEmit`) гоняется первым шагом `npm test`. Файлы остаются `.js`, шага
  сборки нет — `bundle.resources`, `deploy-fast.js` и спавн `src/index.js` из
  Rust продолжают работать с россыпью исходников. `strict` намеренно выключен:
  в нём проект даёт ~450 ошибок, из них ~380 — разметка implicit any без
  единого реального дефекта. Формы конфига описаны одним `@typedef Config` в
  `src/config-loader.js` (индексная сигнатура: ключи задаёт пользователь в
  YAML). Нетипизированные зависимости обязаны иметь `@types/*` в
  devDependencies — иначе `allowJs` заставляет `tsc` проверять их собственный
  JS и сыпать сотней чужих ошибок.

- JS tests: `npm test` (`npm run typecheck && node --test test/**/*.test.js`). Pure logic only — never spawn Windows/native binaries in tests. Modules with native addons are covered by `test/native-modules.test.js`, which auto-skips where those addons aren't installed (e.g. Linux).

- JS/Rust config-path coupling: `resolveAppFile`/`resolveConfigPath` in `src/paths.js` must stay in sync with `config_candidates`/`resolve_config_path` in `src-tauri/src/main.rs` (same search order, same `config.example.yml` fallback).

- JS/Rust MQTT-address coupling: `parseBroker`/`connectArgs` in `src/mqtt-broker.js` (headless client) and `parse_broker`/`tls_roots_for` in `src-tauri/src/mqtt_bridge.rs` (Tauri bridge) read the same `mqtt.host`/`mqtt.port`/`mqtt.ca` and must agree: bare `host[:port]` = plain mqtt, `mqtts://` = TLS, port from the address > `port` key (a number or a numeric string) > 1883/8883, anything else is a config error; relative `ca` resolves against the config.yml folder. The rule is shared with ccfzf-picker and windows11-manager. Both test files carry the same case list — change them together. Rust TLS uses `webpki-roots`, not `TlsConfiguration::default()` (it loads the lazily-filled Windows store and panics on failure); `rustls` must stay on the version rumqttc pulls (0.22 for rumqttc 0.24).

- Dev run: `npm run start-tauri` or `cargo tauri dev`. The npm scripts use `scripts/tauri-wrapper.js` to ensure MSVC linker is available when running from Git Bash (vcvars64.bat is invoked before Tauri). If you see `LNK1181: cannot open input file 'kernel32.lib'`, ensure the "Desktop development with C++" workload includes the Windows 10/11 SDK.

### Tauri v2 Gotchas

- **Меню трея на Windows требует `tauri` ≥ 2.11 (`tray-icon` ≥ 0.24).** Не откатывать
  `Cargo.lock` ниже. На `tray-icon` 0.21.x меню открывалось по НАЖАТИЮ
  (`WM_RBUTTONDOWN`), а не по отпусканию. `TrackPopupMenu` — модальный вызов со
  своим циклом сообщений: войдя в него на нажатии, приложение съедает
  последующий `WM_RBUTTONUP`, и explorer, всё ещё отслеживающий жест над своей
  кнопкой области уведомлений, показывает поверх СОБСТВЕННОЕ меню значка — два
  меню разом. Это гонка, поэтому воспроизводится через раз, а не всегда. Там же
  не постился `PostMessageW(hwnd, WM_NULL, 0, 0)` после `TrackPopupMenu` —
  документированный Microsoft приём для меню значков области уведомлений
  (KB «Menus for Notification Icons Do Not Work Correctly»); без него меню не
  гаснет по клику мимо и остаётся висеть поверх панели задач. Оба симптома
  чинятся одним обновлением, правок кода не требуют: `menu_on_right_click` в
  0.24 по умолчанию `true`. Обычный `cargo update -p tauri` версию НЕ поднимет
  (2.11 требует `tauri-build` 2.6, а обновление одного пакета соседний не
  тянет) — нужен `cargo update -p tauri --precise 2.11.5`.

- `devUrl` must be a proper URL (e.g. `http://localhost:1420`), not a relative path

- Resource globs: `bundle.resources` enumerates `src/` explicitly — `"../src/*"` plus one `"../src/<subdir>/**/*"` entry per subdirectory (currently only `modules`) — instead of a single `"../src/**/*"` sweep. A recursive `**` under `src/` also matches `src/daemon/`, which is gitignored and holds developer-only logs with absolute local paths; a blanket glob shipped those straight into the installer (see `73c35ec`). Adding a new `src/<subdir>/` needs its own `"../src/<subdir>/**/*"` entry here.

- `package.json` обязан быть в `bundle.resources`: `"type": "module"` живёт
  в нём, а Node ищет ближайший package.json вверх от `_up_/src/index.js`.
  Без него на Node < 22.7 (или при отключённом определении синтаксиса,
  `--no-experimental-detect-module`) установленное приложение читает
  `src/*.js` как CommonJS и падает на первом `import` — молча, потому что
  `initModules()` глотает исключения. На Node ≥ 22.7 эвристика определения
  ESM по синтаксису запускает файл и без package.json, но полагаться на неё
  не стоит — ресурс и тест остаются обязательными. Охраняется тестом в
  `test/tauri-config.test.js`.

- The full `bundle.resources` list (Node source + `node_modules`) lives in the base
  `tauri.conf.json`, so a plain `npx tauri build` (without `scripts/tauri-wrapper.js`)
  still produces a complete bundle. `dev` runs overlay `tauri.dev.conf.json` whose
  empty `resources` array REPLACES the base list (Tauri v2 merges configs per JSON
  Merge Patch / RFC 7396 — arrays are replaced, not appended). `dev` runs from the
  working tree and reads `node_modules` in place, so copying its thousands of files
  into the bundle would only cost time. `scripts/tauri-wrapper.js` injects
  `--config src-tauri/tauri.dev.conf.json` for `dev`. For `build` it injects
  a second, generated overlay — `src-tauri/tauri.build.conf.json` (gitignored,
  written by `scripts/prune-resources.js`) — that replaces `../node_modules/**/*`
  with one `../node_modules/<pkg>/**/*` glob per production package. Tauri v2 has
  no exclusion globs, and the blanket sweep shipped devDependencies
  (`@tauri-apps/cli`, `typescript`, `@types/*` — ~65 of 149 MB) to every user.
  The package list comes from `package-lock.json` (top-level entries without
  `dev: true` that are installed), so a plain `npx tauri build` bypassing the
  wrapper still works but produces the fat bundle. (Until the
  `windows11-manager` dependency was dropped, the dev overlay also kept the globber out
  of a junction to a 5.9 GB sibling repo — that walk was slow and intermittently
  failed when a background git op locked an object.)

- A new frontend page needs three edits, not one: a `copyFileSync` line in
  `scripts/prepare-frontend.js` (the repo root is the source, `frontend/` is the
  build input), a window entry in `app.windows` in `tauri.conf.json` with
  `"create": false`, and that window's label in `capabilities/default.json` — a
  label missing from capabilities gets a webview that cannot `invoke`.

- Окна создаются при открытии (`open_window` в `main.rs`), крестик уничтожает
  окно: на старте webview нет, и `create: false` не снимать. Всё, что окно должно
  показать из прошлого, хранит Rust (лог - `LogBuffer`, пиши через `log_line`).

- The version shown in the UI (main window title, tray header, About window)
  comes from `app.package_info().version`, i.e. from `tauri.conf.json`. That is
  the same source as the installer name, so the three-place version bump above
  is now user-visible; `test/tauri-config.test.js` asserts the three match.

- `emit_all()` → `emit()`, `get_window()` → `get_webview_window()`, `path_resolver()` → `path()`

- `on_window_event` closure signature is `|window, event|` (not `|event|`)
