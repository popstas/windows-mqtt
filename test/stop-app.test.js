import { test } from 'node:test';
import assert from 'node:assert';

import { stopApp } from '../scripts/stop-app.js';

const ROOT = 'C:\\Users\\u\\AppData\\Local\\windows-mqtt\\_up_';

// Подставные powershell и taskkill: watcher с pid 42 виден `alive` опросов или до taskkill по нему.
function fakeRun(alive) {
  const calls = [];
  let left = alive;
  const run = (cmd, args) => {
    const line = [cmd, ...args].join(' ');
    calls.push(line);
    if (line.includes('audio-watcher.exe') && cmd === 'powershell') {
      return { status: 0, stdout: left-- > 0 ? '42\r\n' : '' };
    }
    if (line === 'taskkill /PID 42 /F') left = 0;
    return { status: 0, stdout: '' };
  };
  const queries = () => calls.filter((c) => c.startsWith('powershell') && c.includes('audio-watcher.exe'));
  return { run, calls, queries };
}

test('stopApp ждёт, пока audio-watcher этой установки выйдет сам', () => {
  const f = fakeRun(2);
  stopApp(ROOT, { run: f.run, waitMs: 5000 });
  assert.strictEqual(f.queries().length, 3);
  assert.ok(f.queries()[0].includes(`${ROOT.toLowerCase()}\\`), 'только exe из этой установки');
  assert.ok(!f.calls.some((c) => c.includes('/PID 42')));
});

test('audio-watcher, не вышедший за таймаут, гасится по PID без /T', () => {
  const f = fakeRun(Infinity);
  stopApp(ROOT, { run: f.run, waitMs: 0 });
  assert.ok(f.calls.includes('taskkill /PID 42 /F'));
  assert.ok(f.calls.at(-1).includes('audio-watcher.exe'), 'после taskkill проверяет, что процесса нет');
  assert.ok(!f.calls.some((c) => c.includes('/T')));
});

// Подставной запуск: общий скрипт снятия значка отвечает кодом `status`, остальные процессы пусты.
function fakeTray(status) {
  const calls = [];
  const run = (cmd, args, opts) => {
    const line = [cmd, ...args].join(' ');
    calls.push({ line, opts });
    return { status: line.includes('stop-tray-app.ps1') ? status : 0, stdout: '' };
  };
  const tray = () => calls.find((c) => c.line.includes('stop-tray-app.ps1'));
  const byName = () => calls.filter((c) => c.line.startsWith('taskkill /IM'));
  return { run, calls, tray, byName };
}

test('приложение гасит общий скрипт windows11-manager, без окна и без taskkill', () => {
  const f = fakeTray(0);
  stopApp(ROOT, { run: f.run });
  assert.match(f.tray().line, /[\\/]windows11-manager[\\/]scripts[\\/]stop-tray-app\.ps1 windows-mqtt\.exe$/);
  assert.strictEqual(f.tray().opts.windowsHide, true);
  assert.strictEqual(f.byName().length, 0);
  assert.ok(f.calls[0].line.includes('node.exe'), 'сайдкар найден до гашения родителя');
});

// Ненулевой код даёт и отсутствующий файл, и не умерший процесс; null - не поднялся powershell.
test('общий скрипт не отработал - прежний taskkill без /T', () => {
  for (const status of [1, null]) {
    const f = fakeTray(status);
    stopApp(ROOT, { run: f.run });
    assert.deepStrictEqual(f.byName().map((c) => c.line), ['taskkill /IM windows-mqtt.exe /F']);
  }
});
