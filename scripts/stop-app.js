import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// Остановка установленного приложения перед деплоем.
//
// Раньше здесь стоял `taskkill /IM windows-mqtt.exe /T /F`. Флаг /T ходит по
// ParentProcessId и уносит всё дерево — а если WindowsTerminal когда-то
// поднялся из-под приложения (`wt.exe -w -1` запускает его, когда терминала
// ещё нет), то он в этом дереве и есть. Деплой закрывал пользователю все
// вкладки терминала, включая открытые руками, к приложению отношения не
// имеющие.
//
// `detached: true` при спавне от этого не спасает: на Windows он заводит новую
// группу процессов, но ParentProcessId остаётся прежним, а /T смотрит именно на
// него.
//
// Поэтому убиваем ровно двоих: само приложение и его node-сайдкар (audio-watcher
// дожидаемся, см. waitWatcherExit). Сайдкар опознаётся по командной строке —
// Tauri запускает его как `node <resourceRoot>\src\index.js`, и путь установки
// отличает его от всех прочих node в системе (их обычно десяток: Cursor,
// языковые серверы, наши собственные вызовы).

// Общий скрипт windows11-manager (репозиторий лежит рядом с этим): снимает значок из трея,
// гасит процесс тоже без /T и ждёт, пока тот пропадёт из списка. Без него убитое приложение
// оставляет значок до наведения мыши.
const STOP_TRAY_SCRIPT = fileURLToPath(
  new URL('../../windows11-manager/scripts/stop-tray-app.ps1', import.meta.url),
);

/** @typedef {(cmd: string, args: string[], opts: object) => any} Run  spawnSync; подменяют тесты. */

/** @param {Run} [run] */
function nodeSidecarPids(resourceRoot, run = spawnSync) {
  return processPids('node.exe', 'CommandLine', resourceRoot, run);
}

// PID процессов `name`, у которых в поле `field` есть `text`.
function processPids(name, field, text, run) {
  // Contains, а не -like: в -like обратный слеш не спецсимвол, зато спецсимволы
  // там `*`, `?` и `[`, так что путь пришлось бы экранировать наполовину.
  // Сравнение в нижнем регистре — букву диска Windows отдаёт то так, то этак.
  // Одинарные кавычки в пути удваиваем: внутри '...' это их экранирование.
  const needle = text.toLowerCase().replace(/'/g, "''");
  const script = `Get-CimInstance Win32_Process -Filter "Name='${name}'" `
    + `| Where-Object { $_.${field} -and $_.${field}.ToLower().Contains('${needle}') } `
    + `| ForEach-Object { $_.ProcessId }`;
  const res = run('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], {
    encoding: 'utf8',
  });
  if (res.status !== 0 || !res.stdout) return [];
  return res.stdout.split(/\r?\n/).map(s => s.trim()).filter(s => /^\d+$/.test(s));
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

// audio-watcher выходит сам по EOF на stdin после смерти node, но не мгновенно: пока он жив,
// deploy-fast и установщик получают EPERM на bin\audio-watcher.exe. Ждём только watcher этой
// установки (по пути exe), не вышедший за waitMs гасим по PID и ждём ещё раз.
function waitWatcherExit(resourceRoot, run, waitMs) {
  let deadline = Date.now() + waitMs;
  let forced = false;
  for (;;) {
    const pids = processPids('audio-watcher.exe', 'ExecutablePath', `${resourceRoot}\\`, run);
    if (!pids.length) return;
    if (Date.now() >= deadline) {
      if (forced) {
        process.stderr.write(`audio-watcher не вышел: PID ${pids.join(', ')}\n`);
        return;
      }
      for (const pid of pids) run('taskkill', ['/PID', pid, '/F'], { encoding: 'utf8' });
      forced = true;
      deadline = Date.now() + waitMs;
      continue;
    }
    sleep(200);
  }
}

/**
 * @param {string} resourceRoot
 * @param {{ run?: Run, waitMs?: number }} [opts]
 */
function stopApp(resourceRoot, { run = spawnSync, waitMs = 5000 } = {}) {
  // Сайдкар ищем до того, как убить родителя: после смерти приложения он
  // осиротеет, но командная строка у него не изменится — просто так надёжнее,
  // если PowerShell окажется медленнее taskkill.
  const pids = nodeSidecarPids(resourceRoot, run);

  // Без /T и там, и тут: только сам процесс приложения.
  const tray = run('powershell', [
    '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass',
    '-File', STOP_TRAY_SCRIPT, 'windows-mqtt.exe',
  ], { stdio: 'inherit', windowsHide: true });
  if (tray.status !== 0) {
    process.stderr.write('stop-tray-app.ps1 не отработал: taskkill /F, значок мог остаться в трее\n');
    run('taskkill', ['/IM', 'windows-mqtt.exe', '/F'], { stdio: 'inherit' });
  }

  // Сайдкар обычно успевает уйти сам следом за родителем, и taskkill по мёртвому
  // PID печатает ошибку — не по делу, деплой при этом в порядке. Поэтому вывод
  // перехватываем и показываем, только если процесс был жив и убить его не
  // вышло: вот это уже помешает установщику заменить файлы.
  let killed = 0;
  for (const pid of pids) {
    const res = run('taskkill', ['/PID', pid, '/F'], { encoding: 'utf8' });
    if (res.status === 0) {
      killed += 1;
      continue;
    }
    const err = `${res.stderr || ''}${res.stdout || ''}`;
    if (!/no running instance|не найден|not found/i.test(err)) {
      process.stderr.write(err);
    }
  }

  waitWatcherExit(resourceRoot, run, waitMs);
  return killed;
}

export { stopApp, nodeSidecarPids };
