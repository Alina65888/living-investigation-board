import {projectDriveBinding} from './workspace-store.js?v=104';

export function driveFolderField(project,year){
 const id=projectDriveBinding(project,year)?.folder||'';
 const url=id?'https://drive.google.com/drive/folders/'+encodeURIComponent(id):'';
 return `<div class="field wide" data-drive-field><label class="field"><span>Папка Google Диска</span><input type="url" name="driveFolder" value="${url}" placeholder="https://drive.google.com/drive/folders/…" autocomplete="off"><small>Ссылка на папку проекта за <span data-drive-year>${Number(year)}</span> год внутри общего Диска МАНТ.</small></label><label><input type="checkbox" data-drive-root> Ссылка ведёт в папку проекта со всеми годами</label><small>В этом случае сайт найдёт или создаст внутри папку выбранного года.</small></div>`;
}
export function driveFolderChange(input,project,year){
 const url=input.value.trim(),base=input.defaultValue;
 const root=input.closest('[data-drive-field]')?.querySelector('[data-drive-root]')?.checked;
 if(root&&!url)throw Error('Вставьте ссылку на папку проекта.');
 if(url===base&&!root)return undefined;
 const match=url.match(/^https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/([A-Za-z0-9_-]{10,200})(?:[/?#].*)?$/);
 if(url&&!match)throw new Error('Скопируйте ссылку на папку Google Диска. Ссылка на отдельный документ сюда не подходит.');
 const previous=base.split('/').at(-1);
 if((match?.[1]||'')===previous&&!root)return undefined;
 return {project,year:String(year),folder:match?.[1]||'',previous,...(root?{projectRoot:true}:{})};
}

export const boardDriveYear=project=>String(project.startDate||project.dueDate||new Date().getFullYear()).slice(0,4);
export function boardDocumentFolders(project,data){
 const explicit=data.folders.filter(f=>f.workspaceProjectId===project.id||f.id===project.id);
 if(explicit.length)return explicit;
 const ids=new Set(data.deals.filter(d=>d.projectId===project.id&&d.folderId).map(d=>d.folderId));
 const available=data.folders.filter(f=>!f.workspaceProjectId);
 const linked=available.filter(f=>ids.has(f.id));
 if(linked.length)return linked;
 const key=s=>String(s||'').trim().toLowerCase().replace(/[«»"“”]/g,'').replace(/\s+/g,' ');
 return available.filter(f=>key(f.name)===key(project.name));
}
