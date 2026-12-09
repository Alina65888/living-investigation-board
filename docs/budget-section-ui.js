import {SUBSIDY_SECTIONS,budgetFormat,prepareBudgetSectionUpgrade} from './project-budget.js?v=107';
import {money,sumItems} from './docgen.js?v=107';

const esc=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));

// Review a detached copy. Opening or canceling never modifies a saved estimate.
export function renderBudgetSectionReview(container,{estimate,onApply,onCancel}){
 const original=structuredClone(estimate),draft=prepareBudgetSectionUpgrade(original),oldSections=budgetFormat(original).sections;
 let busy=false;
 container.hidden=false;
 container.innerHTML=`<section class="budget-import-panel" aria-label="Перенос позиций в новые разделы"><h3>Проверьте разделы каждой позиции</h3><p>Позиций: ${draft.items.length}. Общая сумма: ${money(sumItems(draft.items))} ₽. Для общих прежних статей выберите подходящий новый раздел.</p><div class="budget-items">${draft.items.map((item,index)=>`<article class="budget-item" data-upgrade-row="${index}"><div><b>${esc(item.name||'Позиция '+(index+1))}</b><p>${esc(oldSections[Number(original.items[index].section)]||original.items[index].previousSection||'Раздел не указан')} · ${money(sumItems([item]))} ₽</p></div><div class="docs-grid"><label class="field wide"><span>Новый раздел</span><select data-upgrade-section="${index}" aria-label="Новый раздел позиции ${index+1}"><option value="-1">Выберите раздел</option>${SUBSIDY_SECTIONS.map((title,section)=>`<option value="${section}" ${item.section===section?'selected':''}>${section+1}. ${esc(title)}</option>`).join('')}</select></label></div></article>`).join('')}</div><p data-upgrade-status role="status"></p><p data-upgrade-error class="docs-warn" role="alert" hidden></p><div class="docs-buttons"><button type="button" class="btn primary" data-upgrade-apply>Применить 13 разделов</button><button type="button" class="btn ghost" data-upgrade-cancel>Отмена</button></div></section>`;
 const apply=container.querySelector('[data-upgrade-apply]'),cancel=container.querySelector('[data-upgrade-cancel]'),status=container.querySelector('[data-upgrade-status]'),error=container.querySelector('[data-upgrade-error]');
 const missing=()=>draft.items.filter(item=>!Number.isInteger(item.section)||item.section<0||item.section>=SUBSIDY_SECTIONS.length).length;
 const ready=()=>{const count=missing();apply.disabled=busy||!!count;status.textContent=count?`Осталось выбрать разделы: ${count}.`:'Все позиции распределены. Можно сохранить новую структуру.';};
 container.querySelectorAll('[data-upgrade-section]').forEach(select=>select.onchange=()=>{draft.items[Number(select.dataset.upgradeSection)].section=Number(select.value);ready();});
 cancel.onclick=()=>{if(busy)return;container.hidden=true;container.innerHTML='';onCancel?.();};
 apply.onclick=async()=>{
  if(busy||missing())return;
  busy=true;error.hidden=true;cancel.disabled=true;apply.textContent='Сохраняем разделы…';container.querySelectorAll('select').forEach(select=>select.disabled=true);ready();
  try{
   // The former title is needed only while a category has not been chosen.
   for(const item of draft.items)delete item.previousSection;
   await onApply(draft,original);
  }catch(cause){error.textContent=cause.message;error.hidden=false;}
  finally{busy=false;cancel.disabled=false;apply.textContent='Применить 13 разделов';container.querySelectorAll('select').forEach(select=>select.disabled=false);ready();}
 };
 ready();container.scrollIntoView({block:'start',behavior:'smooth'});
}
