import test from 'node:test';
import assert from 'node:assert/strict';
import {backtestDividendTemperature, calculateDividendTemperature as calc, dividendTemperatureBand as band, dividendTemperatureTechnicals as technical, advanceDividendTemperatureRound as advance, DIVIDEND_TEMPERATURE_DEFAULTS as defaults, validateDividendTemperatureParameters as validate} from '../src/dividend-temperature.mjs';
import {renderDividendTemperaturePage, renderDividendTemperatureCalculator, renderDividendFinalSignal, dividendConfirmationChecks, renderDividendConfirmation, renderDividendTemperatureParameters, dividendTemperatureMarketModel, renderDividendTemperatureMarket} from '../src/dividend-temperature-view.mjs';
const trend=(current,past,n=1)=>({rsiTrend:{period:14,current,pastByLookback:{[n]:past}}});
const cold={dividendYield:5.2,bondYield:1.7,maDeviation:-18,rsi:28};
const hot={dividendYield:3.8,bondYield:1.9,maDeviation:18,rsi:76};
const neutral={dividendYield:4.3,bondYield:1.7,maDeviation:0,rsi:50};
const series=(values)=>values.map((close,i)=>({date:new Date(Date.UTC(2025,0,1+i)).toISOString().slice(0,10),close}));
test('1-5 scores and raw versus confirmed bands',()=>{
 assert.equal(calc(cold).score,1);assert.equal(calc(cold).band,1);assert.equal(calc(cold,{buyMa:true}).band,0);
 assert.equal(calc(hot).score,5);assert.equal(calc(hot).band,3);assert.equal(calc(hot,{sellMa:true}).band,4);
 assert.equal(calc(neutral).score,3);
});
test('all shared boundaries prefer colder side with endpoint priority',()=>{
 for(const [v,s] of [[5,1],[4.5,2],[4.2,3],[4.1,4],[4,5]]) assert.equal(calc({...cold,dividendYield:v}).components[0].score,s);
 for(const [v,s] of [[3.5,1],[2.8,2],[2.4,3],[2.1,4],[2,5]]) assert.equal(calc({...cold,bondYield:cold.dividendYield-v}).components[1].score,s);
 for(const [v,s] of [[-15,1],[-5,2],[5,3],[14,4],[15,5]]) assert.equal(calc({...cold,maDeviation:v}).components[2].score,s);
 for(const [v,s] of [[30,1],[40,2],[60,3],[69,4],[70,5]]) assert.equal(calc({...cold,rsi:v}).components[3].score,s);
});
test('final boundaries are translated by one point',()=>{
 for(const [v,s] of [[1,0],[1.79,0],[1.8,1],[2.6,1],[2.61,2],[3.4,2],[3.41,3],[4.2,4],[5,4]]) assert.equal(band(v),s);
});
test('parameters reject missing fields, ordering, range and invalid periods',()=>{
 assert.deepEqual(validate(defaults),[]);
 for(const key of ['maPeriod','rsiPeriod']) for(const value of [null,NaN,1,2.5,1001]) assert.ok(validate({...defaults,[key]:value}).length);
 for(const key of Object.keys(defaults.thresholds)) {
  assert.ok(validate({...defaults,thresholds:{...defaults.thresholds,[key]:[1,1,2,3]}}).length);
  assert.ok(validate({...defaults,thresholds:{...defaults.thresholds,[key]:[1,2,3,NaN]}}).length);
 }
 assert.ok(validate({...defaults,thresholds:{...defaults.thresholds,rsi:[-1,40,60,70]}}).length);
 assert.ok(validate({...defaults,thresholds:{...defaults.thresholds,deviation:[-100,-5,5,15]}}).length);
});
test('custom thresholds affect scoring and leave defaults intact',()=>{
 const config=structuredClone(defaults);config.thresholds.dividend=[6,5.8,5.5,5];config.maPeriod=120;config.rsiPeriod=21;
 const result=calc(cold,{},config);
 assert.equal(result.components[0].score,4);assert.equal(result.score,1.9);
 assert.equal(result.components[2].name,'MA120偏离率');assert.equal(result.components[3].name,'RSI(21)');
 assert.equal(defaults.thresholds.dividend[0],5);
});
test('invalid input never produces a signal',()=>{
 for(const key of Object.keys(cold)) for(const value of [null,undefined,NaN,Infinity,'']) assert.equal(calc({...cold,[key]:value}).score,null);
 assert.equal(calc({...cold,maDeviation:-100}).score,null);assert.equal(calc({...cold,rsi:101}).score,null);
});
test('MA deviation and Wilder RSI honor configured periods and warm-up',()=>{
 const config={...defaults,maPeriod:3,rsiPeriod:2};
 const result=technical(series([100,110,120,110]),config);
 assert.ok(Math.abs(result.maDeviation-(110/(340/3)-1)*100)<1e-8);
 assert.equal(result.previousRsi,100);assert.equal(result.rsi,50);assert.equal(result.sellRsi,false);
 assert.equal(technical(series([100,110]),config).maDeviation,null);assert.equal(technical(series([100,110]),config).rsi,null);
 const other=technical(series([100,110,120,110]),{...config,maPeriod:4,rsiPeriod:3});
 assert.ok(Math.abs(other.rsi-66.6666666667)<1e-7);assert.notEqual(other.maDeviation,result.maDeviation);
 assert.equal(technical(series([100,100,100]),config).rsi,50);assert.equal(technical(series([100,100,100]),config).maDeviation,0);
 assert.throws(()=>technical([],{...config,maPeriod:0}));
});
test('one first trade per raw zone, including missing data and confirmation flicker',()=>{
 const ready=calc(cold,{buyMa:true});let state=advance(null,ready,true);assert.equal(state.executedNow,true);
 state=advance(state,calc({...cold,rsi:null}));state=advance(state,calc(cold));state=advance(state,ready,true);assert.equal(state.executedNow,false);
 state=advance(state,calc(neutral));state=advance(state,ready,true);assert.equal(state.executedNow,true);
});
test('5-point pointer spans the entire range and separates raw and final signal',()=>{
 assert.match(renderDividendTemperatureCalculator(calc(cold)),/left:0%/);
 assert.match(renderDividendTemperatureCalculator(calc(hot)),/left:100%/);
 const result=calc({...hot,dividendYield:4.1,bondYield:2.2});assert.equal(result.score,4.7);
 const html=renderDividendTemperatureCalculator(result);
 assert.match(html,/4.70/);assert.match(html,/left:92.5%/);assert.match(html,/data-dt-market-temperature>热/);assert.doesNotMatch(html,/最终信号/);
 assert.doesNotMatch(html,/价格位置|综合评分＜0\.8|综合评分≥3\.2|满分4分/);
});
test('both directions use MA observation and configurable delta RSI lookbacks',()=>{
 const config={...defaults,maPeriod:120,rsiPeriod:21,execution:{...defaults.execution,sell:{...defaults.execution.sell,rsiLookback:3}},thresholds:{...defaults.thresholds,rsi:[25,40,60,75]}};
 const result=calc({...hot,rsi:74},{},config);
 const checks=dividendConfirmationChecks(result,{...trend(74,75,3),recentCold:true});
 assert.deepEqual(checks.buy,[true,false,false]);assert.deepEqual(checks.sell,[true,true,false]);
 const html=renderDividendConfirmation(result,trend(74,75,3));assert.match(html,/MA120偏离率/);assert.match(html,/ΔRSI（回看3日）< 0/);
});
test('MA observation and historical flag cannot bypass the composite score gate',()=>{
 const result=calc({...neutral,maDeviation:-15});
 assert.equal(result.rawBand,1);
 const html=renderDividendConfirmation(result,{buyMa:true,recentHot:true});assert.match(html,/等待综合分进入交易区/);
});
test('missing RSI history and invalid readings do not invent trends',()=>{
 for(const previousRsi of [null,undefined,NaN,101,-1]) {const checks=dividendConfirmationChecks(calc(cold),trend(28,previousRsi));assert.equal(checks.buy[1],false);assert.equal(checks.sell[1],false);}
 const invalid=dividendConfirmationChecks(calc({...cold,rsi:null}),{buyMa:true,recentHot:true});assert.deepEqual(invalid.buy,[false,false,false]);
});
test('parameter form has period inputs, sixteen boundaries and numbered legend',()=>{
 const html=renderDividendTemperatureParameters();assert.equal((html.match(/data-dt-threshold=/g)||[]).length,16);assert.equal((html.match(/data-dt-config=/g)||[]).length,4);
 assert.match(html,/1分/);assert.match(html,/5分/);assert.match(html,/保存参数/);assert.match(html,/修改周期不会重算/);
});
test('thermometer view shows raw temperature without trade actions',()=>{
 const html=renderDividendFinalSignal(calc(hot));
 assert.match(html,/data-dt-market-temperature>热/);
 assert.doesNotMatch(html,/当前操作|当前策略动作|交易执行|等待确认|分批卖出/);
});


test('custom weights affect contributions; zero weights and decimal totals are supported',()=>{
 const config={...defaults,weights:{dividend:100,spread:0,deviation:0,rsi:0}};
 const result=calc({...cold,dividendYield:4.6},{},config);
 assert.equal(result.score,2);assert.deepEqual(result.components.map(row=>row.contribution),[2,0,0,0]);
 assert.deepEqual(validate({...defaults,weights:{dividend:33.3,spread:33.3,deviation:33.4,rsi:0}}),[]);
 for(const weights of [null,{}, {...defaults.weights,dividend:-1},{...defaults.weights,dividend:31},{...defaults.weights,rsi:NaN}]) {
  assert.ok(validate({...defaults,weights}).some(error=>error.field==='weights'));
  assert.equal(calc(cold,{}, {...defaults,weights}).score,null);
 }
});
test('custom composite boundaries drive temperature, observation and execution together',()=>{
 const config={...defaults,bands:[3.1,3.3,3.5,3.7]};
 const result=calc(neutral,{buyMa:true},config);
 assert.equal(result.rawBand,0);assert.equal(result.band,0);
 assert.equal(dividendConfirmationChecks(result,{buyMa:true}).buy[0],true);
 const html=renderDividendConfirmation(result,{buyMa:true});
 assert.match(html,/综合评分＜3.1/);assert.match(html,/买入确认已完成/);
 assert.equal(band(3.1,config.bands),1);assert.equal(band(3.3,config.bands),1);assert.equal(band(3.5,config.bands),2);assert.equal(band(3.7,config.bands),4);
 const pointer=Number(renderDividendTemperatureCalculator(result).match(/left:([\d.]+)%/)[1]);assert.ok(pointer<20);
 for(const bands of [null,[],[1,2,3,4],[2,3,4,5],[2,2,3,4],[2,2.05,3,4],[2,3,4,NaN]]) assert.ok(validate({...defaults,bands}).some(error=>error.field==='bands'));
});


test('execution rules validate enabled fields and ignore disabled fields',()=>{
 for(const direction of ['buy','sell']) {
  for(const change of [{rsiEnabled:null},{maEnabled:1},{rsiLookback:0},{rsiLookback:2.5},{rsiLookback:251},{maPeriod:1},{maPeriod:2.5},{maPeriod:251}]) {
   assert.ok(validate({...defaults,execution:{...defaults.execution,[direction]:{...defaults.execution[direction],...change}}}).some(error=>error.field.startsWith(direction+'.')));
  }
 }
 const config={...defaults,execution:{...defaults.execution,buy:{rsiEnabled:false,rsiLookback:null,maEnabled:false,maPeriod:null}}};
 assert.deepEqual(validate(config),[]);assert.equal(calc(cold,{},config).band,0);
 assert.deepEqual(validate({...config,execution:{...config.execution,buy:{...config.execution.buy,rsiLookback:NaN}}}),[]);
 assert.ok(validate({...config,execution:{...config.execution,buy:{...config.execution.buy,rsiLookback:'invalid'}}}).length);
});
test('enabled confirmation rules use OR and cannot be bypassed by disabled evidence',()=>{
 const input={...cold,rsi:31};
 assert.equal(calc(input,trend(31,30)).band,0);
 assert.equal(calc(input,trend(31,31)).band,1);
 assert.equal(calc(input,{buyMa:true}).band,0);
 const config={...defaults,execution:{...defaults.execution,buy:{...defaults.execution.buy,rsiEnabled:false}}};
 assert.equal(calc(input,{...trend(31,30),buy:true},config).band,1);
 assert.equal(calc(input,{buyMa:true},config).band,0);
 const rsiOnly={...defaults,execution:{...defaults.execution,buy:{...defaults.execution.buy,maEnabled:false,rsiLookback:3}}};
 assert.equal(calc(input,{buyMa:true},rsiOnly).band,1);
 assert.equal(calc({...cold,rsi:33},trend(33,32,3),rsiOnly).band,0);
 const direct={...defaults,execution:{buy:{...defaults.execution.buy,rsiEnabled:false,maEnabled:false},sell:{...defaults.execution.sell,rsiEnabled:false,maEnabled:false}}};
 assert.equal(calc(cold,{},direct).band,0);assert.equal(calc(hot,{},direct).band,4);assert.equal(calc(neutral,{},direct).band,2);
 const html=renderDividendConfirmation(calc(cold,{},direct));assert.match(html,/1 \/ 1/);assert.match(html,/已停用 · 不参与确认/);assert.match(html,/买入确认已完成/);
});
test('sell confirmation is independent and needs the hot composite gate',()=>{
 const config={...defaults,execution:{...defaults.execution,sell:{...defaults.execution.sell,maEnabled:false,rsiLookback:3}}};
 assert.equal(calc({...hot,rsi:74},trend(74,75,3),config).band,4);
 assert.equal(calc({...hot,rsi:75},trend(75,75,3),config).band,3);
 assert.equal(calc({...hot,rsi:76},{sellMa:true},config).band,3);
 assert.notEqual(calc({...neutral,rsi:74},trend(74,75,3),config).band,4);
 const result=calc({...hot,rsi:74},trend(74,75,3),config);
 assert.match(renderDividendConfirmation(result,trend(74,75,3)),/卖出确认已完成/);
});
test('execution MA periods and RSI trend warm-up are independent of scoring thresholds',()=>{
 const config={...defaults,maPeriod:3,rsiPeriod:2,thresholds:{...defaults.thresholds,rsi:[10,20,80,90]},execution:{buy:{...defaults.execution.buy,maPeriod:2,rsiLookback:1},sell:{...defaults.execution.sell,maPeriod:2,rsiLookback:1}}};
 assert.equal(technical(series([100,110]),config).buyMa,false);
 const rising=technical(series([100,110,120]),config);assert.equal(rising.buyMa,true);assert.equal(rising.sellMa,false);
 assert.equal(technical(series([120,110,100]),config).sellMa,true);
 const crossing=technical(series([100,110,120,110]),config);assert.equal(crossing.sellRsi,false);
 const disabled={...config,execution:{...config.execution,sell:{...config.execution.sell,rsiEnabled:false}}};
 assert.equal(technical(series([100,110,120,110]),disabled).sellRsi,false);
 assert.equal(technical(series([100,100,100]),config).buyMa,false);
});


test('delta RSI uses fixed RSI(14), independent of scoring period and available trading rows',()=>{
 const values=Array.from({length:15},(_,i)=>100+i).concat([113,112]);
 const history=series(values).map((row,i)=>({...row,date:new Date(Date.UTC(2026,10,2+i+Math.floor(i/5)*2)).toISOString().slice(0,10)}));
 const config={...defaults,rsiPeriod:2,execution:{...defaults.execution,sell:{...defaults.execution.sell,rsiLookback:2}}};
 const result=technical(history,config);
 assert.equal(result.rsiTrend.period,14);assert.equal(result.rsiTrend.pastByLookback[2],100);
 assert.ok(Math.abs(result.rsiTrend.current-86.22448979591837)<1e-9);
 assert.notEqual(result.rsi,result.rsiTrend.current);assert.equal(result.sellRsi,true);
 const scored=calc(hot,result,config);assert.equal(scored.band,4);
 assert.ok(Math.abs(scored.execution.sell.deltaRsi+13.77551020408163)<1e-9);
 const reversed=technical([...history].reverse(),config);assert.deepEqual(reversed.rsiTrend,result.rsiTrend);
 const insufficient=technical(history.slice(0,16),config);assert.equal(insufficient.rsiTrend.pastByLookback[2],null);assert.equal(insufficient.sellRsi,false);
 assert.equal(technical(series(Array(20).fill(100)),config).sellRsi,false);
});
test('trend confirmation requires matching N and period, rejects stale crossing evidence',()=>{
 const config={...defaults,execution:{...defaults.execution,buy:{...defaults.execution.buy,rsiLookback:3,maEnabled:false}}};
 assert.equal(calc(cold,trend(35,30,1),config).confirmed,false);
 assert.equal(calc(cold,trend(35,30,3),config).confirmed,true);
 assert.equal(calc(cold,{previousRsi:20,buy:true},config).confirmed,false);
 assert.equal(calc(cold,{rsiTrend:{period:21,current:35,pastByLookback:{3:30}}},config).confirmed,false);
 assert.equal(calc(cold,trend(30,30,3),config).confirmed,false);
 assert.equal(calc(cold,trend(29,30,3),config).confirmed,false);
 const html=renderDividendConfirmation(calc(cold,trend(35,30,3),config),trend(35,30,3));
 assert.match(html,/3个交易日前 30.00 → 今日 35.00；ΔRSI = \+5.00/);
});


test('delta RSI thresholds are independent, signed and strictly compared without rounding',()=>{
 const config={...defaults,execution:{buy:{...defaults.execution.buy,deltaRsiThreshold:2.5,maEnabled:false},sell:{...defaults.execution.sell,deltaRsiThreshold:-3.5,maEnabled:false}}};
 assert.equal(calc(cold,trend(35,32.5),config).confirmed,false);
 assert.equal(calc(cold,trend(35,32.49),config).confirmed,true);
 assert.equal(calc(cold,trend(35,33),config).confirmed,false);
 assert.equal(calc(hot,trend(70,73.5),config).confirmed,false);
 assert.equal(calc(hot,trend(70,73.51),config).confirmed,true);
 assert.equal(calc(hot,trend(70,73),config).confirmed,false);
 const signed={...config,execution:{...config.execution,buy:{...config.execution.buy,deltaRsiThreshold:-2}}};
 assert.equal(calc(cold,trend(30,31),signed).confirmed,true);
 const html=renderDividendConfirmation(calc(hot,trend(70,74),config),trend(70,74));
 assert.match(html,/回看1日）< -3.5/);assert.match(html,/卖出确认已完成/);
 for(const direction of ['buy','sell']) for(const value of [null,NaN,Infinity,-101,101,'2.5']) {
  const invalid={...defaults,execution:{...defaults.execution,[direction]:{...defaults.execution[direction],deltaRsiThreshold:value}}};
  assert.ok(validate(invalid).some(error=>error.field===`${direction}.deltaRsiThreshold`));
 }
 assert.deepEqual(validate({...defaults,execution:{...defaults.execution,buy:{...defaults.execution.buy,rsiEnabled:false,deltaRsiThreshold:NaN}}}),[]);
});

test('ETF daily model recalculates periods and blocks stale or misaligned confirmation',()=>{
 const data=series(Array.from({length:300},(_,i)=>1000*Math.pow(.997,i)));
 const market={instrumentId:'515450',status:'updated',data,basketYield:{value:5.2,date:data.at(-1).date}};
 const signal={dividendYield2:9.9,bond10yYield:1.7,bondDate:data.at(-1).date};
 const direct={...defaults,execution:{...defaults.execution,buy:{...defaults.execution.buy,rsiEnabled:false,maEnabled:false}}};
 const model=dividendTemperatureMarketModel(signal,market,direct);
 assert.equal(model.result.score,1);assert.equal(model.result.blockReason,'');
 assert.equal(model.technical.rsiTrend.current,0);
 assert.equal(model.result.execution.buy.deltaRsi,0);
 assert.match(renderDividendTemperatureMarket(signal,market,direct),/data-dt-market-temperature>冷/);
 assert.notEqual(dividendTemperatureMarketModel(signal,market,{...direct,maPeriod:120}).technical.maDeviation,model.technical.maDeviation);
 for(const [valuation,prices,request] of [[{...signal,bondDate:'2025-01-01'},market,{}],[signal,{...market,status:'cached'},{}],[signal,market,{loading:true}],[signal,market,{error:'网络异常'}]]){
  const html=renderDividendTemperatureMarket(valuation,prices,direct,request);
  assert.match(html,/仅供参考|网络异常/);assert.doesNotMatch(html,/dt-trade-confirmation/);
  assert.doesNotMatch(html,/买入确认已完成|首笔买入25%/);
 }
 assert.match(renderDividendTemperatureMarket(signal,{...market,data:[]},direct),/数据不足/);
 assert.match(renderDividendTemperatureMarket(signal,{...market,basketYield:{...market.basketYield,date:'2025-01-01'}},direct),/缺少同日成分股加权股息率/);
 assert.doesNotMatch(renderDividendTemperatureMarket(null,null,direct),/买入确认已完成/);
});


test('model card is named thermometer model and omits transaction confirmation columns',()=>{
 const html=renderDividendTemperaturePage();
 assert.match(html,/id="dt-simulator-title">温度计模型/);
 assert.match(html,/dt-thermometer/);
 assert.doesNotMatch(html,/交易信号确认|dt-trade-confirmation|dt-confirmation-columns|dt-execution-parameters|当前策略动作|策略回测结果/);
});


test('model detail shows actual inputs, configured scores, weights and contributions',()=>{
 const config=structuredClone(defaults);config.weights={dividend:40,spread:20,deviation:20,rsi:20};
 const market={data:series(Array.from({length:300},(_,i)=>100+i/10)),status:'updated'};
 const day=market.data.at(-1).date;
 market.basketYield={value:5.2,date:day,source:'上海证券交易所',listedCount:50,positiveCount:49};
 const signal={dividendYield2:9.9,bond10yYield:1.7,bondDate:day};
 const {result}=dividendTemperatureMarketModel(signal,market,config);
 const html=renderDividendTemperatureMarket(signal,market,config);
 assert.equal(result.errors.length,0);
 for(const component of result.components){
  const row=html.split(`data-dt-component="${component.key}">`)[1].split('</tr>')[0];
  assert.ok(row.includes(component.value.toFixed(2)));assert.ok(row.includes(`${component.score} / 5`));
  assert.ok(row.includes(`${component.weight*100}%`));assert.ok(row.includes(component.contribution.toFixed(2)));
 }
 const dateCell=(markup,key)=>markup.split(`data-dt-component="${key}">`)[1].split('</tr>')[0].split('<td>')[2].split('</td>')[0];
 assert.match(html,/<th scope="col">实际值<\/th><th scope="col">计算日期<\/th>/);
 for(const key of ['D','B','P','R']) assert.equal(dateCell(html,key),day);
 const mixed=renderDividendTemperatureMarket({...signal,bondDate:'2020-01-02'},market,config);
 assert.equal(dateCell(mixed,'B'),`股息率 ${day}<br>国债 2020-01-02`);
 const missing=renderDividendTemperatureMarket(signal,{...market,data:[]},config);
 assert.equal(dateCell(missing,'D'),'—');
 assert.equal(dateCell(missing,'B'),'—');
 for(const key of ['P','R']) assert.equal(dateCell(missing,key),'—');
 const [main,details]=html.split('<details class="dt-disclosure" data-dt-model-details>');
 assert.match(main,/当前综合温度/);
 assert.ok(main.indexOf('当前综合温度') < main.indexOf('指标实际值与评分'));
 assert.doesNotMatch(main,/日线读取成功|读取时间|加权分 =|股息率口径|滑动查看/);
 assert.match(details,/日线读取成功/);
 assert.match(details,/10年国债收益率 1.70%/);
 assert.match(html,/515450 成分股加权股息率（估算）/);
 assert.match(details,/上海证券交易所.*非零权重 49 只/);
 assert.match(html,/股息率（TTM）/);
 assert.doesNotMatch(html,/现金分红率|股息率（515450 ETF）/);
 assert.match(renderDividendTemperaturePage(),/515450 成分股加权股息率/);
 const incomplete=renderDividendTemperatureMarket({...signal,bond10yYield:null},market,config);
 const spread=incomplete.split('data-dt-component="B">')[1].split('</tr>')[0];
 assert.match(spread,/<td>—<\/td><td>—<\/td>/);
 assert.match(incomplete,/数据不足，暂不评分/);
});


test('lower dividend yield is hotter; ascending thresholds migrate without losing other settings',async()=>{
 const {normalizeDividendTemperatureParameters:normalize}=await import('../src/dividend-temperature.mjs');
 const scores=[3.9,4,4.1,4.2,4.4,4.5,4.8,5,5.2].map(dividendYield=>calc({...cold,dividendYield}).components[0].score);
 assert.deepEqual(scores,[5,5,4,3,3,2,2,1,1]);
 const legacy=structuredClone(defaults);legacy.dividendDirection='ascending';legacy.thresholds.dividend=[4,4.2,4.5,5.5];legacy.rsiPeriod=6;
 const migrated=normalize(legacy);
 assert.deepEqual(migrated.thresholds.dividend,[5.5,4.5,4.2,4]);assert.equal(migrated.rsiPeriod,6);
 assert.deepEqual(migrated.thresholds.spread,legacy.thresholds.spread);assert.deepEqual(validate(migrated),[]);
 assert.equal(migrated.dividendDirection,'descending');
 assert.deepEqual(normalize(migrated),migrated);
 assert.deepEqual(legacy.thresholds.dividend,[4,4.2,4.5,5.5]);
 const unmarked=structuredClone(migrated);delete unmarked.dividendDirection;
 assert.deepEqual(normalize(unmarked),migrated);
 const malformed={...legacy,thresholds:{...legacy.thresholds,dividend:[4,4.5,4.2,5.5]}};
 assert.ok(validate(normalize(malformed)).length);
 assert.match(renderDividendTemperatureParameters(migrated),/TTM · % · 越低越热/);
 assert.ok(validate({...defaults,thresholds:{...defaults.thresholds,dividend:[4,4.2,4.5,5]}}).some(x=>x.field==='dividend'));
});

test('历史回测按交易日匹配股息率和国债，评分与当日模型一致',()=>{
 const dates=['2026-11-02','2026-11-03','2026-11-04','2026-11-05','2026-11-06'];
 const history=dates.map((date,i)=>({date,close:[1,1.1,1.05,1.12,1.09][i]}));
 const config={...defaults,maPeriod:2,rsiPeriod:2};
 const dividends=[{date:dates[3],value:5.2},{date:dates[4],value:5.1}];
 const bonds=[{date:dates[1],value:1.8},{date:dates[3],value:1.7}];
 const result=backtestDividendTemperature(history,{dividends,bonds},config);
 const expected=calc({...technical(history.slice(0,4),config),dividendYield:5.2,bondYield:1.7},{},config);
 assert.equal(typeof expected.score,'number');
 assert.deepEqual(result.map(p=>p.score),[null,null,null,expected.score,null]);
 assert.deepEqual(result.map(p=>p.dividendYield),[null,null,null,5.2,5.1]);
 assert.deepEqual(result.map(p=>p.bondYield),[null,1.8,null,1.7,null]);
 assert.equal(result[3].band,expected.rawBand);
});
test('仅技术指标有权重时可在历史估值缺失的日期评分，周线按当日收盘重算',()=>{
 const days=['2026-11-02','2026-11-06','2026-11-09','2026-11-13','2026-11-16','2026-11-17'];
 const prices=days.map((date,i)=>({date,close:[8,10,20,15,12,18][i]}));
 const config={...defaults,weights:{dividend:0,spread:0,deviation:50,rsi:50},maTimeframe:'week',rsiTimeframe:'week',maPeriod:2,rsiPeriod:2};
 const points=backtestDividendTemperature(prices,{},config);
 for (const [i,p] of points.entries()) {
   const expected=calc({...technical(prices.slice(0,i+1),config),dividendYield:5,bondYield:2},{},config);
   assert.equal(p.score,expected.score);
 }
 assert.ok(points.at(-1).score!==null);
});
