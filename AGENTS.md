# AGENTS Instructions

This repo contains a Node.js project for controlling a PC via MQTT, wrapped in a **Tauri v2** desktop app.

## Environment

Run `source "$HOME/.cargo/env"` before any cargo/rust commands.

## ESM-соглашения

Весь JS в проекте — ES-модули (`"type": "module"` в `package.json`). При правке кода:

- Относительные импорты обязаны нести расширение `.js` (`./foo.js`, не `./foo`).
- CJS-зависимости импортируются дефолтом и деструктурируются
  (`import pkg from 'x'; const { thing } = pkg;`), а не именованными импортами —
  именованные экспорты из CJS зависят от `cjs-module-lexer`, который ненадёжен
  на пакетах с нативными аддонами.
- Если у зависимости в `exports` есть ключ `require`, но нет `import`, голый
  `import` уходит в `default` и может отличаться от того, что отдавал
  `require()` — именно так одна строка молча сменила протокол OBS на
  msgpack вместо JSON (`src/modules/obs.js`, обходится импортом подпути
  `obs-websocket-js/json`). Перед переводом любой зависимости стоит сверить
  `import.meta.resolve('pkg')` с прежним `require.resolve('pkg')`.
- Тот же механизм уже стоил второго модуля: `ws` под ESM резолвится в
  `wrapper.mjs`, чей `default` — класс `WebSocket` БЕЗ статик, поэтому
  `new WebSocket.Server()` из `src/modules/tabs.js` падал с TypeError с самого
  перехода на ESM (глотал `initModules()`). Сервер берётся только именованным
  импортом `import { WebSocketServer } from 'ws'` — `wrapper.mjs` настоящий
  ESM, оговорка про `cjs-module-lexer` к нему не относится.
- `require()` в проекте больше нет.
- Планка рантайма: `import.meta.dirname` требует Node ≥ 20.11 (боевой код),
  `registerHooks` — Node ≥ 22.15 (только тесты, `test/modules-registry.test.js`).
  Поля `engines` в `package.json` намеренно нет.
- `data/` под `.gitignore` и содержит CommonJS-файлы (`data/index.js` и т. п.),
  поэтому там лежит собственный `data/package.json` с `{"type":"commonjs"}` —
  на свежем клоне его надо создать заново.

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

## Deployment

Быстрая выкатка только node (`npm run deploy-fast`), выкатка агентом без просьбы и грабли сетевого логона OpenSSH — `docs/rules/deploy-fast.md`.

`npm run deploy-local` does the whole cycle below (build installer → kill →
silent install → relaunch). The individual steps:

1. **Build** the installer: `npm run build-installer` (`npm run build` with
   `--bundles nsis`; plain `npm run build` also builds every other bundle type).
   Either also builds the `audio-watcher` sidecar and produces the NSIS
   installer at
   `src-tauri/target/release/bundle/nsis/windows-mqtt_0.0.1_x64-setup.exe`.
2. **Stop the running app together with its Node child** — the installer can't
   replace files that are in use, and killing only the parent can leave an
   orphan `node.exe` (the Node child runs `...\windows-mqtt\_up_\src\index.js`).
   Use `scripts/stop-app.js`, never `taskkill /T`: it walks the process tree and
   takes the user's Windows Terminal with it.
3. **Run the installer silently**: `<...>_x64-setup.exe /S` (NSIS `/S` flag).
4. **Launch**: start `C:\Users\popstas\AppData\Local\windows-mqtt\windows-mqtt.exe`.

Steps 2-4 are what `npm run install-local` (`scripts/install-local.js`)
automates against the newest `*-setup.exe` in the nsis bundle dir.

For a quick module-only test without rebuilding, the installed bundle can be
hot-patched: copy the changed file into `...\windows-mqtt\_up_\src\...` (and
`bin\audio-watcher.exe` into `...\_up_\bin\`), then restart the app. An official
rebuild+install overwrites such patches.

### Выкатка на Windows-машину с Linux

Разработка идёт и с Linux, где собрать Windows-установщик нельзя (MSVC, NSIS,
`LOCALAPPDATA`) и где не установлены нативные аддоны. Выкатка оттуда — через
`data/deploy-win.sh`: он гоняет по ssh на основной Windows-ПК тот же цикл,
что `npm run deploy-local` делает локально. Хост и путь репозитория на нём — в
самом скрипте (`TARGET_HOST`, `REPO`). Приложение может стоять и на других
машинах: туда без явной просьбы не выкатывать.

```bash
./data/deploy-win.sh                          # master: pull + сборка + установка + запуск
BRANCH=task/foo ./data/deploy-win.sh          # обкатать ветку до мержа
./data/deploy-win.sh --install                # + npm install (обязательно, если менялись зависимости)
./data/deploy-win.sh --no-pull --no-build     # поставить уже собранное
./data/deploy-win.sh --no-launch              # поставить, но не запускать
```

Скрипт лежит вне git (`data/` в `.gitignore`) — он знает имена хостов и пути
конкретной установки. Если его нет на машине, восстанавливать по этому
описанию. Что в нём неочевидно и повторить придётся:

- Гасить надо ДВОИХ — приложение и его node-сайдкар, иначе установщик не
  заменит файлы в `_up_`. Только через `scripts/stop-app.js`: там `taskkill`
  намеренно без `/T`, потому что `/T` ходит по ParentProcessId и уносит заодно
  пользовательский WindowsTerminal, если тот когда-то поднялся из-под
  приложения.
- Запуск — только через `schtasks /ru <user> /it`. Служба OpenSSH сажает сессию
  в session 0, а рабочий стол человека — в session 1; запущенный напрямую трей
  попадёт туда, где нет ни трея, ни рабочего стола: процесс есть, на экране
  пусто.
- Установщик зовётся `start /wait`: NSIS — GUI-приложение, и `cmd` его не
  ждёт, а возвращает управление сразу.
- Установщик ищется как самый свежий по ВРЕМЕНИ (`dir /o-d`), а не по имени:
  между релизами версия в имени не меняется.
- Чем проверять, что выкатилось: первый пункт меню трея показывает время
  сборки. Старое время означает, что установщик бинарь не заменил — почти
  всегда потому, что кто-то из двух процессов не был убит.

## Release

Order matters: the version must be bumped BEFORE the changelog (it reads
`package.json`) and BEFORE the build (the installer name and the exe metadata
are baked in at build time).

1. **Merge to master and run the tests there** — `npm test` and
   `cd src-tauri && TAURI_CONFIG='{"bundle":{"resources":[]}}' cargo test`.
   Run them after the merge, not only on the branch.
2. **Bump the version in THREE places — all must match:**
   - `package.json` (+ `package-lock.json`) — `npm version X.Y.Z --no-git-tag-version`
   - `src-tauri/tauri.conf.json` — drives the **installer filename**
   - `src-tauri/Cargo.toml` — drives the exe's **VERSIONINFO**
     (FileVersion/ProductVersion shown in Windows file properties).
     `Cargo.lock` updates itself on the next build; commit it too.

   Miss `Cargo.toml` and you ship `windows-mqtt_1.0.0_x64-setup.exe` whose
   binary reports `0.0.1` — the installer name and the exe disagree, and
   nothing warns you. This happened in v1.0.0.
3. **Changelog**: `npm run changelog` (conventional-changelog via `npx`, pinned
   `conventional-changelog-cli@5.0.0` — nothing to install globally; angular preset,
   `-r 0` = regenerate all). It titles the section from `package.json`. Then
   hand-write a short highlights section on top — the raw commit list alone is
   poor release notes.
4. **Commit**: `chore(release): X.Y.Z` (never `feat:`/`fix:` — see PR naming).
5. **Tag**: `git tag -a vX.Y.Z -m "Release X.Y.Z"`.
6. **Build**: `npm run build-installer`.
7. **Verify no secrets shipped** (see below), then
   `gh release create vX.Y.Z "<path-to-setup.exe>" --title ... --notes-file ...`
8. **Push**: `git push origin master && git push origin vX.Y.Z`.

### Never ship secrets in the installer

`config.yml`, `commands.yml` and `data/` are gitignored and hold real
credentials. They are NOT in `bundle.resources` and must stay out — installers
before v1.0.0 bundled `"../config.yml"` and `"../data/**"` directly and shipped
the developer's secrets to every user.

Verify the built installer rather than trusting the config:

```bash
7z x -y windows-mqtt_X.Y.Z_x64-setup.exe -o<tmpdir>
find <tmpdir> -iname 'config.yml' -o -iname 'commands.yml' -o -type d -iname data
# then grep the tree AND the raw .exe for the real values from
# %APPDATA%\windows-mqtt\config.yml (mqtt.password, obs.password, api keys)
```

This used to have a known and accepted leak: `mqtt.host` appeared in the bundle
via `node_modules/windows11-manager/config.example.cjs`, which hardcodes it.
That dependency is gone (see `obs-helpers.js`), so the leak is gone with it —
if the host shows up in a bundle again, it is a new one, not this old one.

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
  build input), a window entry in `app.windows` in `tauri.conf.json`, and that
  window's label in `capabilities/default.json` — a label missing from
  capabilities gets a webview that cannot `invoke`.
- The version shown in the UI (main window title, tray header, About window)
  comes from `app.package_info().version`, i.e. from `tauri.conf.json`. That is
  the same source as the installer name, so the three-place version bump above
  is now user-visible; `test/tauri-config.test.js` asserts the three match.
- `emit_all()` → `emit()`, `get_window()` → `get_webview_window()`, `path_resolver()` → `path()`
- `on_window_event` closure signature is `|window, event|` (not `|event|`)

# Pull request naming
Create name using angular commit message format.
`feat:` and `fix:` are using in CHANGELOG.md. It's a release notes for developers. Name your PRs in a way that it's easy to understand what was changed. Forbidden to use `feat:` and `fix:` prefixes for chore tasks that don't add new features or fix bugs.
Include module name in (module-name) if it's a module-related change.

Name examples:
- feat: Add 480p small preset option
- fix(compare-source): Switch to static-ffmpeg for bundled ffprobe
Look at the commit history to get more examples.

## Overview of the Code
- `src/server.js` starts the MQTT client, loads modules and subscribes to topics.
- `src/index.js` launches the server headless. Tauri spawns this as a child process from `src-tauri/src/main.rs`.
- Modules live in `src/modules`. Each module exports an async function that sets up MQTT topic subscriptions and returns `{subscriptions, ...}`.
- Configuration is loaded from `config.yml` using `src/config.js`.
- Scripts in `scripts/` install or remove the project as a Windows service.
- `index.html` and assets provide the web UI rendered in the Tauri webview.
- Example custom commands are in `commands.example.yml`.

## Getting Started
1. Run `npm install` to install dependencies.
2. Copy a `config.yml` and run `npm start` for headless mode or `npm run start-tauri` for the Tauri dev UI.
3. Explore `src/modules` to learn how features are implemented. Use `src/modules/_module.js` as a template for new modules.

## Commit Style
Use short commit messages following the Angular style (e.g. `feat(module): description`, `fix: description`). Recent history shows examples like:
```
feat(windows): reload configs
feat(tauri): add tray menu actions and hotkeys
```

## Further Tips
- Read `README.md` for details on each module and available MQTT topics.
- Review `package.json` for useful scripts such as `start-tauri` and Windows service helpers.

## Module Structure
Modules are kept in `src/modules`. Each module exports an async function with
the signature `(mqtt, config, log)`. Inside it you usually build MQTT topic
names using `config.base`, start any watchers or timers and return an object
containing:

```js
{
  subscriptions: [
    { topics: [config.base + '/status'], handler: onStatus }
  ],
  onStart,      // optional
  onStop        // optional
}
```

Handlers receive `(topic, message)` and can publish or perform actions.

## Creating a New Module
1. Copy `src/modules/_module.js` to `src/modules/yourModule.js`.
2. Add configuration for `modules.yourModule` in `config.yml` so it loads on
   start.
3. Implement your subscriptions and callbacks. Refer to the `Extend` section in
   `README.md` for a minimal example.

