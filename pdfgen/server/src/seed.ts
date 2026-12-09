import bcrypt from 'bcryptjs';
import { config } from './config';
import { q } from './db';
import { Field } from './services/fields';
import { saveFields } from './services/templates';

const f = (name: string, label: string, type: Field['type'] = 'text', columns: string[] = []): Field => ({
  name, label, type, required: true, columns,
});

const SYSTEM_TEMPLATES: { name: string; description: string; orientation: string; content: string; fields: Field[] }[] = [
  {
    name: 'Довідка з місця навчання',
    description: 'Довідка про те, що особа є студентом навчального закладу',
    orientation: 'portrait',
    fields: [f('заклад', 'Назва закладу'), f('номер', 'Номер довідки'), f('ПІБ', 'Прізвище, ім’я, по батькові'),
             f('курс', 'Курс', 'number'), f('група', 'Група'), f('дата', 'Дата видачі', 'date'), f('підписант', 'Посада та ПІБ підписанта')],
    content:
      '<p style="text-align:center"><b>{{заклад}}</b></p><p><br></p>' +
      '<h1 style="text-align:center">ДОВІДКА № {{номер}}</h1>' +
      '<p style="text-align:justify">Видана {{ПІБ}} про те, що він (вона) дійсно навчається на {{курс}} курсі у групі {{група}} денної форми навчання.</p>' +
      '<p style="text-align:justify">Довідка видана для пред’явлення за місцем вимоги.</p><p><br></p>' +
      '<p>Дата видачі: {{дата}}</p><p><br></p><p>{{підписант}} ____________</p>',
  },
  {
    name: 'Сертифікат учасника',
    description: 'Іменний сертифікат учасника заходу, зручний для пакетного формування',
    orientation: 'landscape',
    fields: [f('захід', 'Назва заходу'), f('ПІБ', 'Прізвище та ім’я учасника'), f('дата', 'Дата проведення', 'date'), f('організатор', 'Організатор')],
    content:
      '<p><br></p><h1 style="text-align:center">СЕРТИФІКАТ</h1><p style="text-align:center">цим засвідчується, що</p>' +
      '<h1 style="text-align:center">{{ПІБ}}</h1>' +
      '<p style="text-align:center">взяв(ла) участь у заході</p><h2 style="text-align:center">«{{захід}}»</h2><p><br></p>' +
      '<p style="text-align:center">{{дата}}</p><p><br></p><p style="text-align:right">{{організатор}} ____________</p>',
  },
  {
    name: 'Рахунок на оплату',
    description: 'Рахунок із таблицею товарів або послуг (приклад повторюваного блоку)',
    orientation: 'portrait',
    fields: [f('номер', 'Номер рахунку'), f('дата', 'Дата', 'date'), f('постачальник', 'Постачальник'), f('покупець', 'Покупець'),
             f('позиції', 'Товари та послуги', 'list', ['найменування', 'кількість', 'ціна', 'сума']), f('разом', 'Разом до сплати, грн', 'number')],
    content:
      '<h2>Рахунок на оплату № {{номер}} від {{дата}}</h2>' +
      '<p><b>Постачальник:</b> {{постачальник}}</p><p><b>Покупець:</b> {{покупець}}</p>' +
      '<table><tbody><tr><th>Найменування</th><th>Кількість</th><th>Ціна, грн</th><th>Сума, грн</th></tr>' +
      '<tr data-each="позиції"><td>{{найменування}}</td><td>{{кількість}}</td><td>{{ціна}}</td><td>{{сума}}</td></tr></tbody></table>' +
      '<p style="text-align:right"><b>Разом до сплати: {{разом}} грн</b></p><p><br></p><p>Постачальник ____________</p>',
  },
];

/** Початкове наповнення: обліковий запис адміністратора та системні шаблони. */
export async function seed(): Promise<void> {
  const admins = await q(`SELECT 1 FROM users WHERE role = 'admin' LIMIT 1`);
  if (!admins.length) {
    const hash = await bcrypt.hash(config.adminPassword, 10);
    await q(
      `INSERT INTO users (email, name, password_hash, role) VALUES ($1, 'Адміністратор', $2, 'admin')
       ON CONFLICT (email) DO UPDATE SET role = 'admin'`,
      [config.adminEmail.toLowerCase(), hash],
    );
    console.log(`Створено адміністратора: ${config.adminEmail}`);
  }
  const system = await q('SELECT 1 FROM templates WHERE is_system LIMIT 1');
  if (!system.length) {
    for (const t of SYSTEM_TEMPLATES) {
      const rows = await q(
        `INSERT INTO templates (owner_id, is_system, name, description, orientation, content)
         VALUES (NULL, TRUE, $1, $2, $3, $4) RETURNING id`,
        [t.name, t.description, t.orientation, t.content],
      );
      await saveFields(rows[0].id, t.fields);
    }
    console.log(`Додано системних шаблонів: ${SYSTEM_TEMPLATES.length}`);
  }
}
