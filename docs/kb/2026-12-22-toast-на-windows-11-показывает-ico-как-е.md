---
kind: fact
tags: [notify, toast, nb]
by: ffa77a2a-3e4f-4747-b619-f3cc5532ce1f
date: 2026-12-22
source: windows-mqtt#23
---
Toast на Windows 11 показывает `.ico` как есть (appLogoOverride с file:/// в `notifyPersistent` и обычный путь в node-notifier/SnoreToast) - конвертировать в PNG не нужно.
