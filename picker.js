// One anchored list at a time. The select still owns values and change events.
let dismiss = null;
export function closePicker(){ dismiss?.(); }
export function enhancePicker(select){
  if (!select || select.hidden) return;
  const field = select.closest('label');
  const name = select.getAttribute('aria-label') || field?.querySelector('span')?.textContent || '';
  const trigger = document.createElement('button');
  const listID = select.id + '-list';
  trigger.id = select.id + '-trigger';
  trigger.type = 'button';
  trigger.className = 'pickerTrigger';
  trigger.setAttribute('role','combobox');
  trigger.setAttribute('aria-label',name);
  trigger.setAttribute('aria-expanded','false');
  trigger.setAttribute('aria-haspopup','listbox');
  trigger.innerHTML = '<span class="pickerText"></span><svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><path d="m4 6 4 4 4-4" stroke="currentColor" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round"/></svg>';
  const value = trigger.firstElementChild;
  function sync(){
    value.textContent = select.selectedOptions[0]?.textContent || '';
    trigger.disabled = select.disabled;
    trigger.classList.toggle('isPlaceholder', !select.value);
    trigger.title = value.textContent;
  }
  select.hidden = true;
  select.after(trigger);
  if(field) field.htmlFor = trigger.id;
  select.addEventListener('change',sync);
  sync();

  let menu, rows, active, search='', typedAt=0;
  function close(){
    if(!menu)return;
    document.removeEventListener('pointerdown',outside,true);
    document.removeEventListener('scroll',reposition,true);
    window.removeEventListener('resize',place);
    window.removeEventListener('blur',close);
    observer.disconnect();
    trigger.setAttribute('aria-expanded','false');
    trigger.removeAttribute('aria-controls');
    trigger.removeAttribute('aria-activedescendant');
    menu.remove();
    menu = rows = dismiss = null;
    search = '';
  }
  function outside(e){
    if(!trigger.contains(e.target) && !menu.contains(e.target)) close();
  }
  const observer = new ResizeObserver(()=>{if(menu)place()});
  function reposition(e){if(menu && e.target!==menu) place()}
  function place(){
    if(!menu)return;
    const rect = trigger.getBoundingClientRect();
    const bounds = trigger.closest('#body')?.getBoundingClientRect();
    const top = Math.max(0,bounds?.top || 0), bottom = Math.min(innerHeight,bounds?.bottom || innerHeight);
    if(!rect.width || rect.bottom<=top || rect.top>=bottom){close();return}
    const gap=6, margin=8;
    const below=bottom-rect.bottom-gap-margin, above=rect.top-top-gap-margin;
    menu.style.left = rect.left+'px';
    menu.style.width = rect.width+'px';
    const desired = Math.min(menu.scrollHeight+2, 282);
    const up = below<desired && above>below;
    menu.style.maxHeight = Math.max(0,Math.min(282,up?above:below))+'px';
    menu.style.top = (up?rect.top-gap-menu.getBoundingClientRect().height:rect.bottom+gap)+'px';
    menu.dataset.side = up?'above':'below';
  }
  function highlight(index, reveal=true){
    if(!rows?.[index])return;
    rows[active]?.classList.remove('isActive');
    active=index;
    const row=rows[active];
    row.classList.add('isActive');
    trigger.setAttribute('aria-activedescendant',row.id);
    if(reveal){
      const y=row.offsetTop, end=y+row.offsetHeight;
      if(y<menu.scrollTop+5)menu.scrollTop=y-5;
      else if(end>menu.scrollTop+menu.clientHeight-5)menu.scrollTop=end-menu.clientHeight+5;
    }
  }
  function choose(i){
    if(select.options[i]?.disabled)return;
    close();
    if(i===select.selectedIndex)return;
    select.selectedIndex=i;
    select.dispatchEvent(new Event('input',{bubbles:true}));
    select.dispatchEvent(new Event('change',{bubbles:true}));
  }
  function open(){
    if(!select.length || select.disabled || menu)return;
    closePicker();
    dismiss=close;
    menu=document.createElement('div');
    menu.className='pickerMenu'+(trigger.closest('.filters')?' compactPicker':'');
    menu.id=listID;
    menu.setAttribute('role','listbox');
    menu.setAttribute('aria-label',name);
    rows=Array.from(select.options,(opt,i)=>{
      const row=document.createElement('div');
      row.className='pickerRow';
      row.setAttribute('role','option');
      row.setAttribute('aria-selected',String(opt.selected));
      row.id=listID+'-'+i;
      row.dataset.index=i;
      const label=document.createElement('span');
      label.textContent=opt.textContent;
      row.title=opt.textContent;
      row.append(label);
      if(opt.selected)row.insertAdjacentHTML('beforeend','<svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true"><path d="m3 8 3.2 3.2L13 4.5" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round"/></svg>');
      menu.append(row);
      return row;
    });
    menu.onmousedown=e=>{if(e.target.closest('.pickerRow'))e.preventDefault()};
    menu.onpointermove=e=>{
      const row=e.target.closest('.pickerRow');
      if(row && (e.movementY||e.movementX))highlight(Number(row.dataset.index),false);
    };
    menu.onclick=e=>{
      const row=e.target.closest('.pickerRow');
      if(row)choose(Number(row.dataset.index));
    };
    document.body.append(menu);
    trigger.setAttribute('aria-expanded','true');
    trigger.setAttribute('aria-controls',listID);
    trigger.focus({preventScroll:true});
    document.addEventListener('pointerdown',outside,true);
    document.addEventListener('scroll',reposition,true);
    window.addEventListener('resize',place);
    window.addEventListener('blur',close);
    observer.observe(trigger);
    place();
    highlight(Math.max(0,select.selectedIndex));
  }
  trigger.addEventListener('click',()=>menu?close():open());
  trigger.addEventListener('blur',close);
  trigger.addEventListener('keydown',e=>{
    if(e.isComposing || e.metaKey || e.ctrlKey)return;
    if(e.key==='Tab'){close();return}
    if(e.key==='Escape' && !menu)return;
    const initial=!menu;
    const letter=e.key.length===1 && e.key!==' ';
    if(!letter && !['Escape','Enter',' ','ArrowUp','ArrowDown','Home','End'].includes(e.key))return;
    e.preventDefault();
    e.stopPropagation();
    if(e.key==='Escape'){close();return}
    if(initial)open();
    if(!menu)return;
    if(e.key==='Enter'||e.key===' '){if(!initial)choose(active);return}
    if(e.key==='Home')return highlight(0);
    if(e.key==='End')return highlight(rows.length-1);
    if(e.key==='ArrowDown'||e.key==='ArrowUp'){
      if(!initial)highlight(Math.min(rows.length-1, Math.max(0,active+(e.key==='ArrowDown'?1:-1))));
      return;
    }
    const now=performance.now();
    search=(now-typedAt<750?search:'')+e.key.toLowerCase();
    typedAt=now;
    const i=rows.findIndex(r=>r.textContent.toLowerCase().startsWith(search));
    if(i!==-1)highlight(i);
  });
  return sync;
}
