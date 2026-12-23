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
