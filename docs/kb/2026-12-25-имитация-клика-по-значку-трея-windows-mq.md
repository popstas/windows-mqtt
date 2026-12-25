---
kind: fact
tags: [tray, tauri, nb, verify]
by: d2da19ed-05e3-4adc-aefe-9232f4f0e4e1
date: 2026-12-25
source: windows-mqtt#26
---
Имитация клика по значку трея (windows-mqtt, проверка на nb): сообщение 6002 окну класса `tray_icon_app` (lParam 0x201/0x202 - левый клик, 0x205 - меню). Пока значок в переполнении, `Shell_NotifyIconGetRect` отвечает `S_FALSE` и tray-icon 0.24 молча бросает сообщение, хотя `PostMessage` вернул true: сначала раскрыть переполнение (`BM_CLICK` по `Shell_TrayWnd\TrayNotifyWnd\Button`).
