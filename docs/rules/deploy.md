# Выкатка: полный цикл и с Linux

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
   takes the user's Windows Terminal with it. It stops the app with
   `..\windows11-manager\scripts\stop-tray-app.ps1` (the repo next to this one),
   which also removes the tray icon; without that script, or when it fails,
   plain `taskkill /F` is used and the dead icon stays until the mouse hovers it.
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
  приложения. Значок из трея снимает общий
  `..\windows11-manager\scripts\stop-tray-app.ps1`, который `stop-app.js` берёт
  из соседнего репозитория; нет его или он вернул ошибку - `taskkill /F`, и
  мёртвый значок висит до наведения мыши.

- Задаче `windows-mqtt` после `schtasks /create` нужны настройки через
  `Set-ScheduledTask`: `-AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
  -ExecutionTimeLimit ([TimeSpan]::Zero)`. По умолчанию планировщик не стартует
  её от батареи, гасит при переходе на батарею и через 72 часа; ключей для
  этого у `schtasks` нет.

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
