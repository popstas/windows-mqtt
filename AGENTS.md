# AGENTS Instructions

This repo contains a Node.js project for controlling a PC via MQTT, wrapped in a **Tauri v2** desktop app.

Подробные правила и факты - `claude-wt kb search <что>`, карта - `claude-wt kb toc`; команды нет - читай `docs/rules/`.

## Environment

Run `source "$HOME/.cargo/env"` before any cargo/rust commands.

## ESM-соглашения

Весь JS в проекте — ES-модули (`"type": "module"` в `package.json`). При правке кода:

- Относительные импорты обязаны нести расширение `.js` (`./foo.js`, не `./foo`).
- CJS-зависимости импортируются дефолтом и деструктурируются
  (`import pkg from 'x'; const { thing } = pkg;`), а не именованными импортами —
  именованные экспорты из CJS зависят от `cjs-module-lexer`, который ненадёжен
  на пакетах с нативными аддонами.

- `require()` в проекте больше нет.

Остальные ESM-грабли (`exports` без `import`, `ws`, планка Node, `data/package.json`) - `docs/rules/esm.md`.

## Сборка и тесты

- Build check: `cd src-tauri && cargo check`

- JS tests: `npm test` (`npm run typecheck && node --test test/**/*.test.js`). Pure logic only — never spawn Windows/native binaries in tests. Modules with native addons are covered by `test/native-modules.test.js`, which auto-skips where those addons aren't installed (e.g. Linux).

- Dev run: `npm run start-tauri` or `cargo tauri dev`. The npm scripts use `scripts/tauri-wrapper.js` to ensure MSVC linker is available when running from Git Bash (vcvars64.bat is invoked before Tauri). If you see `LNK1181: cannot open input file 'kernel32.lib'`, ensure the "Desktop development with C++" workload includes the Windows 10/11 SDK.

Связки JS/Rust (путь конфига, адрес MQTT) и Tauri v2 Gotchas - `docs/rules/tauri.md`.

## Deployment

Быстрая выкатка только node (`npm run deploy-fast`), выкатка агентом без просьбы и грабли сетевого логона OpenSSH — `docs/rules/deploy-fast.md`.

`npm run deploy-local` - полный цикл (сборка установщика, остановка, тихая установка, запуск), по шагам - `docs/rules/deploy.md`. С Linux - `data/deploy-win.sh` (там же). Приложение может стоять и на других машинах: туда без явной просьбы не выкатывать.

## Release

Порядок релиза (версия в ТРЁХ местах, changelog, тег) и проверка, что секреты не уехали в установщик, - `docs/rules/release.md`.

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


## Правила - `docs/rules/`

Здесь ядро. Остальное - по файлу на тему (текст перенесён из этого файла без правок), читать перед правкой своей области:

- `esm.md` - ESM-соглашения целиком: `exports` без `import`, `ws` и `wrapper.mjs`, планка Node, `data/package.json`.
- `tauri.md` - устройство Tauri, типы через `checkJs`, связки JS/Rust (путь конфига, адрес MQTT и TLS), Tauri v2 Gotchas: меню трея, `bundle.resources`, новая страница, версия в UI.
- `deploy.md` - полный цикл `deploy-local` по шагам, выкатка с Linux через `data/deploy-win.sh` и что в нём неочевидно.
- `deploy-fast.md` - быстрая выкатка только node, выкатка агентом без просьбы, сетевой логон OpenSSH.
- `release.md` - порядок релиза, версия в трёх местах, changelog, проверка, что секреты не уехали в установщик.
