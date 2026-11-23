// Reuse the dashboard's exchange calendar and strategy math in the daily worker.
import { readFile } from 'node:fs/promises';
import { cnTradingDay } from '../src/cn-trading-calendar.mjs';
import { calculateDividendPlanSignals, dividendPlanToday } from '../src/dividend-plan.mjs';

const [mode, argument, stamp] = process.argv.slice(2);
if (mode === '--calendar') {
  const open = cnTradingDay(argument);
  if (open === null) throw new Error(`交易日历尚未覆盖 ${argument}，请补充交易所休市安排`);
  let previous = new Date(`${argument}T00:00:00Z`), previousTradingDay;
  do {
    previous.setUTCDate(previous.getUTCDate() - 1);
    previousTradingDay = previous.toISOString().slice(0, 10);
    if (cnTradingDay(previousTradingDay) === null) throw new Error(`交易日历尚未覆盖 ${previousTradingDay}`);
  } while (!cnTradingDay(previousTradingDay));
  console.log(JSON.stringify({ date: argument, trading: open, previousTradingDay }));
} else if (mode === '--signals') {
  const etf = JSON.parse(await readFile(argument, 'utf8'));
  const asOf = new Date(stamp);
  if (etf.instrumentId !== '515450' || etf.priceBasis !== 'qfq' || !etf.daily?.length || !Number.isFinite(asOf.getTime())) throw new Error('ETF身份、日线或运行时间无效');
  const data = calculateDividendPlanSignals(etf.daily, { asOf });
  if (!data.priceThrough || data.priceThrough > dividendPlanToday(asOf)) throw new Error('未取得有效已收盘价格');
  console.log(JSON.stringify({ schemaVersion: 1, instrumentId: '515450', generatedAt: stamp, ...data }));
} else throw new Error('请指定 --calendar 日期或 --signals ETF文件 运行时间');
