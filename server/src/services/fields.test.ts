import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  analyzeTemplate, buildFileName, checkFields, checkTemplate, Field, normalizeDate, parseListText,
  preprocessEach, sanitizeHtml, uniqueName, validateData,
} from './fields';

const f = (name: string, type: Field['type'] = 'text', required = true, columns: string[] = []): Field => ({
  name, label: '', type, required, columns,
});

test('checkFields: коректні поля не дають помилок', () => {
  assert.deepEqual(checkFields([f('ПІБ_студента'), f('курс', 'number'), f('товари', 'list', true, ['назва', 'ціна'])]), []);
});

test('checkFields: недопустима назва, дублікат, список без колонок', () => {
  assert.equal(checkFields([f('1поле')]).length, 1);
  assert.equal(checkFields([f('а'), f('а')]).length, 1);
  assert.equal(checkFields([f('товари', 'list')]).length, 1);
});

test('preprocessEach: рядок таблиці з data-each стає блоком each', () => {
  const out = preprocessEach('<table><tr data-each="товари" class="x"><td>{{назва}}</td></tr></table>');
  assert.equal(out, '<table>{{#each товари}}<tr class="x"><td>{{назва}}</td></tr>{{/each}}</table>');
});

test('analyzeTemplate: знаходить змінні та списки', () => {
  const a = analyzeTemplate('<p>{{ ПІБ }} {{дата}}</p><table><tr data-each="товари"><td>{{назва}}</td></tr></table>');
  assert.deepEqual(a.used.sort(), ['ПІБ', 'дата', 'назва'].sort());
  assert.deepEqual(a.lists, ['товари']);
  assert.deepEqual(a.errors, []);
});

test('analyzeTemplate: відхиляє виклики допоміжних функцій і часткові шаблони', () => {
  assert.equal(analyzeTemplate('{{lookup this "constructor"}}').errors.length, 1);
  assert.equal(analyzeTemplate('{{> partial}}').errors.length, 1);
  assert.equal(analyzeTemplate('{{#with x}}{{/with}}').errors.length, 2);
});

test('checkTemplate: неоголошене поле є помилкою', () => {
  assert.deepEqual(checkTemplate('<p>{{ПІБ}}</p>', [f('ПІБ')]), []);
  assert.equal(checkTemplate('<p>{{ПІБ}} {{група}}</p>', [f('ПІБ')]).length, 1);
  assert.equal(checkTemplate('<tr data-each="товари"><td>{{назва}}</td></tr>', [f('товари', 'text')]).length, 2);
});

test('normalizeDate: підтримувані формати та некоректні дати', () => {
  assert.equal(normalizeDate('2026-11-15'), '15.11.2026');
  assert.equal(normalizeDate('5.3.2026'), '05.03.2026');
  assert.equal(normalizeDate('31.02.2026'), null);
  assert.equal(normalizeDate('завтра'), null);
});

test('validateData: обов’язкові поля та типи', () => {
  const fields = [f('ПІБ'), f('курс', 'number'), f('дата', 'date'), f('примітка', 'text', false)];
  const ok = validateData(fields, { ПІБ: 'Крикун Софія', курс: '3', дата: '2026-11-15' });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.values['дата'], '15.11.2026');
  assert.equal(ok.values['примітка'], '');
  const bad = validateData(fields, { ПІБ: ' ', курс: 'три', дата: '32.01.2026' });
  assert.equal(bad.errors.length, 3);
});

test('validateData: нестрогий режим не вимагає обов’язкових полів', () => {
  assert.deepEqual(validateData([f('ПІБ')], {}, false).errors, []);
});

test('validateData: число з комою та пробілами', () => {
  assert.deepEqual(validateData([f('сума', 'number')], { сума: '1 250,50' }).errors, []);
});

test('validateData: зображення', () => {
  const fields = [f('фото', 'image')];
  assert.deepEqual(validateData(fields, { фото: 'data:image/png;base64,iVBORw0KGgo=' }).errors, []);
  assert.equal(validateData(fields, { фото: 'https://example.com/a.png' }).errors.length, 1);
  assert.equal(validateData(fields, { фото: 'data:image/svg+xml;base64,AAAA' }).errors.length, 1);
});

test('validateData: список із масиву, тексту та JSON', () => {
  const fields = [f('товари', 'list', true, ['назва', 'ціна'])];
  const a = validateData(fields, { товари: [{ назва: 'Ручка', ціна: 10, зайве: 1 }] });
  assert.deepEqual(a.values['товари'], [{ назва: 'Ручка', ціна: '10' }]);
  const b = validateData(fields, { товари: 'Ручка;10|Зошит;25' });
  assert.deepEqual(b.values['товари'], [{ назва: 'Ручка', ціна: '10' }, { назва: 'Зошит', ціна: '25' }]);
  const c = validateData(fields, { товари: '[{"назва":"Ручка","ціна":"10"}]' });
  assert.equal((c.values['товари'] as unknown[]).length, 1);
  assert.equal(validateData(fields, { товари: [] }).errors.length, 1);
});

test('parseListText: порожні рядки пропускаються', () => {
  assert.deepEqual(parseListText('а;1| |б', ['x', 'y']), [{ x: 'а', y: '1' }, { x: 'б', y: '' }]);
});

test('buildFileName: підстановка, очищення, запасне ім’я', () => {
  assert.equal(buildFileName('Довідка_{{прізвище}}.pdf', { прізвище: 'Крикун' }, 'x'), 'Довідка_Крикун.pdf');
  assert.equal(buildFileName('{{a}}/{{b}}', { a: 'x:y', b: 'z?' }, 'x'), 'x_y_z_.pdf');
  assert.equal(buildFileName('', {}, 'Сертифікат'), 'Сертифікат.pdf');
  assert.equal(buildFileName('{{фото}}', { фото: 'data:image/png;base64,AAAA' }, 'doc'), 'doc.pdf');
});

test('uniqueName: однакові імена отримують суфікс', () => {
  const used = new Set<string>();
  assert.equal(uniqueName('a.pdf', used), 'a.pdf');
  assert.equal(uniqueName('A.pdf', used), 'A_2.pdf');
  assert.equal(uniqueName('a.pdf', used), 'a_3.pdf');
});

test('sanitizeHtml: прибирає сценарії та обробники подій', () => {
  const out = sanitizeHtml('<p onclick="x()">a</p><script>alert(1)</script><a href="javascript:alert(1)">b</a><img src="data:image/png;base64,AA" onerror=alert(1)>');
  assert.ok(!/script|onclick|onerror|javascript:/i.test(out));
  assert.ok(out.includes('<p>a</p>'));
  assert.ok(out.includes('data:image/png;base64,AA'));
});
