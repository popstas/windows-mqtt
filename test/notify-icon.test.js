import { test } from 'node:test';
import assert from 'node:assert';
import path from 'path';
import { messageIcon } from '../src/modules/notify.js';

const existing = path.join(import.meta.dirname, '..', 'assets', 'icons', 'obsidian.png');

test('icon из сообщения берётся, когда файл есть', () => {
  assert.strictEqual(messageIcon(existing), existing);
});

test('нет файла, пусто или не строка — undefined, остаётся иконка по app', () => {
  for (const icon of [existing + '.missing', '', undefined, null, 1, {}]) {
    assert.strictEqual(messageIcon(icon), undefined);
  }
});

test('UNC-путь не проверяется на диске', () => {
  // '//' + абсолютный путь существует на Linux, так что отсеять его может только проверка UNC
  assert.strictEqual(messageIcon('/' + existing), undefined);
  assert.strictEqual(messageIcon('\\\\host\\share\\x.ico'), undefined);
});
