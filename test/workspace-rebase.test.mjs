import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeWorkspaceState} from '../docs/workspace-rebase.js';
const base=()=>({projects:[{id:'p',name:'Проект',description:'Цель'}],tasks:[],events:[],archive:[]});
test('a remote project survives typing while an earlier save response is in flight',()=>{
  const sent=base(),live=base(),remote=base();live.projects[0].name='Мой новый заголовок';remote.projects.push({id:'remote',name:'Чужой новый проект'});
  const merged=mergeWorkspaceState(sent,live,remote);assert.equal(merged.projects[0].name,live.projects[0].name);assert.equal(merged.projects[1].id,'remote');
});
test('independent fields combine, simultaneous same-field edits stop for review',()=>{
  const sent=base(),live=base(),remote=base();live.projects[0].name='Мое';remote.projects[0].description='Другая цель';
  assert.deepEqual(mergeWorkspaceState(sent,live,remote).projects[0],{id:'p',name:'Мое',description:'Другая цель'});
  remote.projects[0].name='Чужое';assert.throws(()=>mergeWorkspaceState(sent,live,remote),error=>error.status===409);
});
test('deletion cannot silently discard newer edits; server metadata does not cause a false conflict',()=>{
  const sent=base(),live=base(),remote=base();live.projects=[];remote.projects[0].name='Изменено';
  assert.throws(()=>mergeWorkspaceState(sent,live,remote),error=>error.status===409);
  const local=base(),server=base();local.projects[0].name='Мое';local.projects[0].updatedAt='local';server.projects[0]._rev=3;server.projects[0].updatedAt='server';
  assert.equal(mergeWorkspaceState(base(),local,server).projects[0].name,'Мое');
});
