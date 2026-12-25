---
kind: fact
tags: [tauri, window]
by: d2da19ed-05e3-4adc-aefe-9232f4f0e4e1
date: 2026-12-25
source: windows-mqtt#26
---
Tauri 2 (2.11): `WebviewWindowBuilder::build` проверяет занятость label задолго до того, как вносит окно в список, поэтому два одновременных `build` из разных потоков оба проходят и второй молча затирает первое окно (ошибки `already exists` нет). Создание окна по требованию закрывать мьютексом вокруг «`get_webview_window` или `build`».
