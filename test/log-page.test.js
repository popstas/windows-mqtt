import { test } from 'node:test';
import assert from 'node:assert';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';

// Окно лога создаётся по клику: история берётся из буфера Rust, а новые строки
// идут событиями, которые могут обогнать ответ get_log_lines.
test('log page shows history and live lines once, in order', async () => {
  const html = fs.readFileSync(path.join(import.meta.dirname, '..', 'index.html'), 'utf8');
  const script = html.match(/<script>([\s\S]*?)<\/script>/)[1];
  const line = (seq) => ({ seq, level: 'info', message: `line ${seq}` });

  const elements = { log: { value: '' }, 'enabled-modules': { innerHTML: '' } };
  /** @type {any} */ let emit;
  /** @type {any} */ let onReady;
  /** @type {string[]} */ const invoked = [];
  const invoke = async (/** @type {string} */ command) => {
    invoked.push(command);
    if (command === 'get_log_lines') {
      // строка 2 уже есть в снимке, строка 3 появилась после него
      emit({ payload: line(2) });
      emit({ payload: line(3) });
      return [line(1), line(2)];
    }
    return command === 'get_enabled_modules' ? [] : '1.0.0';
  };
  const context = {
    document: { getElementById: (id) => elements[id], title: '' },
    window: {
      __TAURI__: { core: { invoke }, event: { listen: async (_name, fn) => { emit = fn; } } },
      addEventListener: (_name, fn) => { onReady = fn; },
    },
  };
  vm.runInNewContext(script, context);
  onReady();
  await new Promise(resolve => setImmediate(resolve));
  emit({ payload: line(3) });
  emit({ payload: line(4) });

  assert.equal(elements.log.value, [1, 2, 3, 4].map(n => `[info] line ${n}`).join('\n'));
  assert.ok(!invoked.includes('start_mqtt_server'), 'opening the window must not restart node');
});
