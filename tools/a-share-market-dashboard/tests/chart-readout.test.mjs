import test from 'node:test';
import assert from 'node:assert/strict';
import {chartReadoutAttributes,nearestReadoutIndex,initChartReadouts} from '../src/chart-readout.mjs';
test('readouts use actual closest points and clamp to history edges',()=>{
 const points=[{x:5},{x:12},{x:99}];
 assert.equal(nearestReadoutIndex(points,-10),0);
 assert.equal(nearestReadoutIndex(points,15),1);
 assert.equal(nearestReadoutIndex(points,999),2);
});
test('serialized readouts escape source text and exclude invalid geometry',()=>{
 const html=chartReadoutAttributes([{x:1,y:2,label:'<script>"&'},{x:NaN,y:2,label:'invalid'}],1,10);
 assert.match(html,/&lt;script&gt;&quot;|&lt;script&gt;\\&quot;/);
 assert.doesNotMatch(html,/<script>|invalid|NaN/);
 assert.equal(chartReadoutAttributes([]),'');
});

test('touching a signal preserves its date through pointerout and focus; keyboard and dismissal still work',()=>{
 const listeners=new Map();
 const element=()=>({style:{},children:[],setAttribute(){},append(...children){this.children.push(...children);},remove(){},getBoundingClientRect(){return {width:120,height:60};}});
 const tooltip={...element(),dataset:{}};
 const svg={...element(),dataset:{chartReadout:JSON.stringify([{x:10,y:20,label:'signal date'},{x:90,y:30,label:'latest date'}]),readoutTop:0,readoutBottom:100,readoutTheme:'enhancement'},
  getScreenCTM(){return {inverse(){return {};}};},closest(selector){return selector==='svg[data-chart-readout]'?this:null;}};
 const marker={dataset:{chartReadoutIndex:'0'},closest(selector){return selector==='[data-chart-readout-index]'?this:svg;}};
 const document={documentElement:{dataset:{}},body:{append(){}},createElement(){return tooltip;},createElementNS(){return element();},addEventListener(type,handler){listeners.set(type,handler);},
  defaultView:{innerWidth:640,innerHeight:480,addEventListener(){},DOMPoint:class{constructor(x,y){this.x=x;this.y=y;}matrixTransform(){return this;}},MutationObserver:class{observe(){}}}};
 initChartReadouts(document);
 // The wide triangle's edge can be closer to another day; its own index wins.
 listeners.get('pointerdown')({target:marker,clientX:80,clientY:20,pointerType:'touch'});
 assert.equal(tooltip.textContent,'signal date');
 assert.equal(tooltip.dataset.theme,'enhancement');
 listeners.get('pointerout')({target:marker,relatedTarget:null,pointerType:'touch'});
 listeners.get('focusin')({target:svg});
 assert.equal(tooltip.textContent,'signal date');
 assert.equal(tooltip.hidden,false);
 listeners.get('keydown')({target:svg,key:'End',preventDefault(){}});
 assert.equal(tooltip.textContent,'latest date');
 listeners.get('keydown')({target:svg,key:'Home',preventDefault(){}});
 assert.equal(tooltip.textContent,'signal date');
 listeners.get('keydown')({target:svg,key:'Escape'});
 assert.equal(tooltip.hidden,true);
 delete svg.dataset.readoutTheme;
 listeners.get('pointerdown')({target:marker,clientX:10,clientY:20,pointerType:'mouse'});
 assert.equal(tooltip.dataset.theme,'');
 listeners.get('pointerout')({target:marker,relatedTarget:null,pointerType:'mouse'});
 assert.equal(tooltip.hidden,true);
 listeners.get('pointerdown')({target:marker,clientX:10,clientY:20,pointerType:'touch'});
 listeners.get('click')({target:{closest(){return null;}}});
 assert.equal(tooltip.hidden,true);
});
