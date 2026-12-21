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
