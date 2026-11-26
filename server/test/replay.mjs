// Проверка серверного проигрывания записей задания дня: решатель игры (telegram/solver.js)
// находит победу, запись его ходов должна проигрываться сервером (src/game.js) до победы.
import { createRequire } from 'node:module';
import { dailySetup, replayDaily } from '../src/game.js';

const require = createRequire(import.meta.url);
const Solver = require('../../telegram/solver.js');

let failed = 0;
function check(name, cond, extra) {
  console.log((cond ? 'ok   ' : 'FAIL ') + name + (cond ? '' : ' → ' + JSON.stringify(extra)));
  if (!cond) failed++;
}

const days = [];
for (let i = 0; i < 10; i++) days.push(new Date(Date.UTC(2026, 10, 20 + i)).toISOString().slice(0, 10));

let won = 0;
for (const day of days) {
  const { cells } = dailySetup(day);
  const res = Solver.solve({ cells, budgetMs: 3000 });
  if (!res.won) { console.log('skip ' + day + ': solver found no win'); continue; }
  const log = res.plan.map((m) => (m.type === 'add' ? 'a' : 'p' + m.a + ',' + m.b)).join(' ');
  const rep = replayDaily(day, log);
  if (rep.ok && rep.won) won++;
  else check('replay ' + day, false, rep);
}
check('solver plans replay to a win on the server', won >= 8, { won });

const day = days[0];
check('empty log is valid, not a win', (() => { const r = replayDaily(day, ''); return r.ok && !r.won && r.score === 0; })());
check('illegal pair rejected', replayDaily(day, 'p0,27').ok === false);
check('garbage token rejected', replayDaily(day, 'zz').ok === false);
check('shuffle and add are reproducible', (() => {
  const a = replayDaily(day, 'a s12345 a x'); const b = replayDaily(day, 'a s12345 a x');
  return a.ok && b.ok && a.score === b.score;
})());

process.exitCode = failed ? 1 : 0;
