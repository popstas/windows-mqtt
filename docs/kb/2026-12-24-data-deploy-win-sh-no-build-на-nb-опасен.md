---
kind: fact
tags: [deploy, nb]
by: a3b66e80-879a-4a84-b68a-10ae048ba0c6
date: 2026-12-24
source: windows-mqtt#25
---
data/deploy-win.sh --no-build на nb опасен: ставит последний собранный NSIS-установщик, а он бывает старее того, что докатил deploy-fast; NSIS-хук стирает _up_, и node-правки откатываются. Перед --no-build сверить даты *-setup.exe и файлов в %LOCALAPPDATA%\windows-mqtt\_up_\src. scripts/ в установщик не входит: правка stop-app.js действует с checkout репозитория на nb, пересборка для неё не нужна.
