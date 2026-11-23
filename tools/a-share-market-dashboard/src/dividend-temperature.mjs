// V2 temperature rules supplied by the user; independent of the legacy A/B/C strategy.
export const DIVIDEND_TEMPERATURE_BANDS = [
  { name: '冷', action: '确认买入', color: 'cold' },
  { name: '凉', action: '买入观察', color: 'cool' },
  { name: '平', action: '正常持有', color: 'neutral' },
  { name: '温', action: '卖出观察', color: 'warm' },
  { name: '热', action: '确认卖出', color: 'hot' },
];
export const DIVIDEND_TEMPERATURE_DEFAULTS = Object.freeze({
  version: '2.1', scoringTimeframe:'day', maPeriod:250, rsiPeriod:14,
  weights:Object.freeze({dividend:30,spread:30,deviation:20,rsi:20}),
  bands:Object.freeze([1.8,2.6,3.4,4.2]),
  execution:Object.freeze({
    buy:Object.freeze({rsiEnabled:true,rsiLookback:1,deltaRsiThreshold:0,maEnabled:true,maPeriod:5}),
    sell:Object.freeze({rsiEnabled:true,rsiLookback:1,deltaRsiThreshold:0,maEnabled:true,maPeriod:20}),
  }),
  thresholds:Object.freeze({ dividend:Object.freeze([5,4.5,4.2,4]), spread:Object.freeze([3.5,2.8,2.4,2]), deviation:Object.freeze([-15,-5,5,15]), rsi:Object.freeze([30,40,60,70]) }),
});
export const DIVIDEND_TEMPERATURE_CONFIG_KEY = 'dividend-temperature:parameters:v2.1';
const temperatureFinite = value => typeof value === 'number' && Number.isFinite(value);
const temperatureRound = value => Math.round(value * 1e10) / 1e10;
export function validateDividendTemperatureParameters(config) {
  const errors=[];
  if (!['day','week','month'].includes(config?.scoringTimeframe ?? 'day')) errors.push({field:'scoringTimeframe',message:'请选择有效的评分级别'});
  for (const [key,label,max] of [['maPeriod','MA周期',1000],['rsiPeriod','RSI周期',250]]) {
    if (!Number.isInteger(config?.[key]) || config[key]<2 || config[key]>max) errors.push({field:key,message:`${label}需为2～${max}之间的整数`});
  }
  for (const [key,label,descending] of [['dividend','股息率',true],['spread','股债利差',true],['deviation','MA偏离率',false],['rsi','RSI',false]]) {
    const points=config?.thresholds?.[key];
    if (!Array.isArray(points) || points.length!==4 || !points.every(temperatureFinite)) { errors.push({field:key,message:`${label}需填写四个有效分界值`}); continue; }
    if (!points.every((x,i)=>i===0 || (descending ? x<points[i-1] : x>points[i-1]))) errors.push({field:key,message:`${label}分界值需严格${descending?'递减':'递增'}`});
    if (key==='dividend' && points.some(x=>x<0)) errors.push({field:key,message:'股息率分界不能为负数'});
    if (key==='rsi' && points.some(x=>x<0 || x>100)) errors.push({field:key,message:'RSI分界需在0～100之间'});
    if (key==='deviation' && points.some(x=>x<=-100)) errors.push({field:key,message:'MA偏离率分界需大于−100%'});
  }
  const weights=['dividend','spread','deviation','rsi'].map(key=>config?.weights?.[key]);
  if (!weights.every(value=>temperatureFinite(value) && value>=0 && value<=100)) errors.push({field:'weights',message:'各项权重需为0～100之间的有效数值'});
  else if (Math.abs(weights.reduce((sum,value)=>sum+value,0)-100)>1e-8) errors.push({field:'weights',message:'权重合计需为100%'});
  const bands=config?.bands;
  if (!Array.isArray(bands) || bands.length!==4 || !bands.every(value=>temperatureFinite(value) && value>1 && value<5) || !bands.every((value,i)=>i===0 || value-bands[i-1]>=0.1-1e-8)) errors.push({field:'bands',message:'综合温度分界需在1～5分之间递增，相邻至少间隔0.1分'});
  for (const [direction,label] of [['buy','买入'],['sell','卖出']]) {
    const rule=config?.execution?.[direction];
    for(const key of ['rsiEnabled','maEnabled']) if(typeof rule?.[key]!=='boolean') errors.push({field:`${direction}.${key}`,message:`请选择${label}确认开关`});
    for(const [key,enabled] of [['rsiLookback',rule?.rsiEnabled],['deltaRsiThreshold',rule?.rsiEnabled],['maPeriod',rule?.maEnabled]]) {
      if(enabled===false && rule[key]!=null && !temperatureFinite(rule[key]) && !Number.isNaN(rule[key])) errors.push({field:`${direction}.${key}`,message:`${label}停用参数需为有效数值或留空`});
    }
    if(rule?.rsiEnabled && (!Number.isInteger(rule.rsiLookback) || rule.rsiLookback<1 || rule.rsiLookback>250)) errors.push({field:`${direction}.rsiLookback`,message:`${label}RSI回看N需为1～250之间的整数`});
    if(rule?.rsiEnabled && (!temperatureFinite(rule.deltaRsiThreshold) || rule.deltaRsiThreshold<-100 || rule.deltaRsiThreshold>100)) errors.push({field:`${direction}.deltaRsiThreshold`,message:`${label}ΔRSI阈值需为−100～100之间的有效数值`});
    if(rule?.maEnabled && (!Number.isInteger(rule.maPeriod) || rule.maPeriod<2 || rule.maPeriod>250)) errors.push({field:`${direction}.maPeriod`,message:`${label}确认均线周期需为2～250之间的整数`});
  }
  return errors;
}
export function dividendTemperatureBand(score, boundaries = DIVIDEND_TEMPERATURE_DEFAULTS.bands) {
  return score < boundaries[0] ? 0 : score <= boundaries[1] ? 1 : score <= boundaries[2] ? 2 : score < boundaries[3] ? 3 : 4;
}
function dividendTemperatureTier(value, points, descending=false) {
  if (descending ? value>=points[0] : value<=points[0]) return 1;
  if (descending ? value<=points[3] : value>=points[3]) return 5;
  if (descending ? value>=points[1] : value<=points[1]) return 2;
  if (descending ? value>=points[2] : value<=points[2]) return 3;
  return 4;
}
export function dividendExecutionChecks(confirmation = {}, config = DIVIDEND_TEMPERATURE_DEFAULTS) {
  const trend=confirmation.rsiTrend;
  const currentRsi=trend?.current;
  return Object.fromEntries(['buy','sell'].map(direction=>{
    const rule=config.execution[direction], lookback=rule.rsiLookback;
    const referenceRsi=trend?.pastByLookback?.[lookback];
    const rsiReady=trend?.period===14 && Number.isInteger(lookback) && lookback>=1 && lookback<=250 && [currentRsi,referenceRsi].every(value=>temperatureFinite(value) && value>=0 && value<=100);
    const deltaRsi=rsiReady ? currentRsi-referenceRsi : null;
    const rsiMet=rule.rsiEnabled && rsiReady && (direction==='buy' ? deltaRsi>rule.deltaRsiThreshold : deltaRsi<rule.deltaRsiThreshold);
    const maMet=rule.maEnabled && confirmation[`${direction}Ma`]===true;
    const enabledCount=Number(rule.rsiEnabled)+Number(rule.maEnabled);
    return [direction,{rsiMet,maMet,enabledCount,confirmed:enabledCount===0 || rsiMet || maMet,rsiReady,currentRsi,referenceRsi,deltaRsi,lookback}];
  }));
}

export function calculateDividendTemperature(input, confirmation = {}, config = DIVIDEND_TEMPERATURE_DEFAULTS) {
  const { dividendYield, bondYield, maDeviation, rsi } = input;
  const errors = validateDividendTemperatureParameters(config).map(error=>error.message);
  if (!temperatureFinite(dividendYield) || dividendYield < 0) errors.push('股息率需为不小于0的数值');
  if (!temperatureFinite(bondYield)) errors.push('请填写有效的10年国债收益率');
  if (!temperatureFinite(maDeviation) || maDeviation<=-100) errors.push('MA偏离率需为大于−100%的有效数值');
  if (!temperatureFinite(rsi) || rsi < 0 || rsi > 100) errors.push('RSI需在0～100之间');
  if (errors.length) return { errors, score: null, band: null, rawBand: null, components: [], config };
  const spread = temperatureRound(dividendYield - bondYield);
  const components = [
    { key:'D', name:'股息率', value:dividendYield, unit:'%', score:dividendTemperatureTier(dividendYield,config.thresholds.dividend,true), weight:config.weights.dividend/100 },
    { key:'B', name:'股债利差', value:spread, unit:'个百分点', score:dividendTemperatureTier(spread,config.thresholds.spread,true), weight:config.weights.spread/100 },
    { key:'P', name:`MA${config.maPeriod}偏离率`, value:maDeviation, unit:'%', score:dividendTemperatureTier(maDeviation,config.thresholds.deviation), weight:config.weights.deviation/100 },
    { key:'R', name:`RSI(${config.rsiPeriod})`, value:rsi, unit:'', score:dividendTemperatureTier(rsi,config.thresholds.rsi), weight:config.weights.rsi/100 },
  ].map(row=>({...row,contribution:temperatureRound(row.score*row.weight)}));
  const score = temperatureRound(components.reduce((sum,row)=>sum+row.contribution,0));
  const rawBand = dividendTemperatureBand(score,config.bands);
  const execution=dividendExecutionChecks(confirmation,config);
  const band = rawBand === 0 && !execution.buy.confirmed ? 1 : rawBand === 4 && !execution.sell.confirmed ? 3 : rawBand;
  return { errors, score, rawBand, band, spread, components, config, execution, confirmed:band===0 || band===4 };
}

export function dividendRsiSeries(prices, period) {
  const values=Array(prices.length).fill(null);
  if(prices.length<=period) return values;
  let gain=0,loss=0;
  for(let i=1;i<=period;i++) {const delta=prices[i]-prices[i-1];gain+=Math.max(delta,0)/period;loss+=Math.max(-delta,0)/period;}
  const value=()=>gain===0 && loss===0 ? 50 : loss===0 ? 100 : 100-100/(1+gain/loss);
  values[period]=value();
  for(let i=period+1;i<prices.length;i++) {const delta=prices[i]-prices[i-1];gain=(gain*(period-1)+Math.max(delta,0))/period;loss=(loss*(period-1)+Math.max(-delta,0))/period;values[i]=value();}
  return values;
}

export function dividendTemperatureScoringRows(rows, timeframe = 'day') {
  if (timeframe === 'day') return rows;
  const periods = new Map();
  for (const row of rows) {
    let key = row.date.slice(0, 7);
    if (timeframe === 'week') {
      const date = new Date(`${row.date}T00:00:00Z`);
      date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
      key = date.toISOString().slice(0, 10);
    }
    periods.set(key, row);
  }
  return [...periods.values()];
}

export function dividendTemperatureTechnicals(history, config = DIVIDEND_TEMPERATURE_DEFAULTS) {
  const errors=validateDividendTemperatureParameters(config);
  if(errors.length) throw new Error(errors.map(error=>error.message).join("；"));
  const period=config.rsiPeriod;
  const byDate = new Map();
  for (const row of history ?? []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(row?.date ?? '') || !temperatureFinite(row.close) || row.close <= 0) continue;
    const date = new Date(`${row.date}T00:00:00Z`);
    if (Number.isFinite(date.getTime()) && date.toISOString().slice(0,10) === row.date) byDate.set(row.date, row);
  }
  const rows = [...byDate.values()].sort((a,b) => a.date.localeCompare(b.date));
  const prices = rows.map(row => row.close);
  const count = prices.length;
  const ma = (end, length) => end + 1 < length ? null : prices.slice(end - length + 1, end + 1).reduce((a,b) => a+b,0) / length;
  const scoringTimeframe = config.scoringTimeframe ?? 'day';
  const scoringRows = dividendTemperatureScoringRows(rows, scoringTimeframe);
  const scoringPrices = scoringRows.map(row => row.close);
  const rsiValues=dividendRsiSeries(scoringPrices,period);
  // Execution confirmation remains daily, independent of the core scoring timeframe.
  const trendValues=scoringTimeframe==='day' && period===14 ? rsiValues : dividendRsiSeries(prices,14);
  const lookbacks=[...new Set(['buy','sell'].map(direction=>config.execution[direction].rsiLookback).filter(n=>Number.isInteger(n) && n>=1 && n<=250))];
  const rsiTrend={period:14,current:trendValues.at(-1) ?? null,pastByLookback:Object.fromEntries(lookbacks.map(n=>[n,trendValues[count-1-n] ?? null]))};
  const rsi = rsiValues.at(-1) ?? null, previousRsi = rsiValues.at(-2) ?? null;
  const baseline=scoringPrices.length < config.maPeriod ? null : scoringPrices.slice(-config.maPeriod).reduce((a,b)=>a+b,0)/config.maPeriod;
  const maDeviation=baseline!==null ? (prices.at(-1)/baseline-1)*100 : null;
  const buyPeriod=config.execution.buy.maPeriod, sellPeriod=config.execution.sell.maPeriod;
  const buyMa = config.execution.buy.maEnabled && count>=buyPeriod+1 && prices.at(-1)>ma(count-1,buyPeriod) && prices.at(-2)>ma(count-2,buyPeriod);
  const sellMa = config.execution.sell.maEnabled && count>=sellPeriod+1 && prices.at(-1)<ma(count-1,sellPeriod) && prices.at(-2)<ma(count-2,sellPeriod);
  const execution=dividendExecutionChecks({rsiTrend,buyMa,sellMa},config);
  return { date: rows.at(-1)?.date ?? null, count: scoringRows.length, dailyCount: count, scoringTimeframe, maDeviation, baseline, rsi, previousRsi, rsiTrend, ma5: ma(count-1,5), ma20: ma(count-1,20),
    buy:execution.buy.confirmed, sell:execution.sell.confirmed, buyRsi:execution.buy.rsiMet, sellRsi:execution.sell.rsiMet, buyMa, sellMa };
}

// A round is a contiguous raw cold/hot zone. Confirmation flickers do not start a new round.
export function advanceDividendTemperatureRound(previous, result, execute = false) {
  const zone = result.rawBand === 0 ? 'buy' : result.rawBand === 4 ? 'sell' : result.rawBand === null ? 'unknown' : 'neutral';
  if (zone === 'unknown') return { ...(previous ?? { zone: 'unknown', executed: false }), eligible: false, executedNow: false };
  const executed = previous?.zone === zone && Boolean(previous.executed);
  const eligible = result.confirmed && !executed;
  return { zone, executed: executed || (execute && eligible), eligible: eligible && !execute, executedNow: execute && eligible };
}
