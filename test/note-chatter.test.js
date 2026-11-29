const test=require('node:test'),assert=require('node:assert/strict');
const {createNoteChatter}=require('../electron/note-chatter');
const state=()=>({settings:{petNoteChatter:'local'},notes:[{id:'n',title:'장보기',text:'- [x] 우유\n- [ ] 딸기'}],trash:[{note:{id:'t',text:'휴지통'}}]});
test('메모 말풍선은 본문의 남은 항목을 화자의 말투로 한 번만 언급한다',async()=>{
 const lines=new Set();
 for(const pet of ['mono-cat','coral-otter','basic-memoring','block-dino','vintage-teddy','pastel-octopus']){
  const talk=createNoteChatter(state,()=>assert.fail());const line=await talk(pet);
  assert.match(line,/딸기/);assert.doesNotMatch(line,/우유|휴지통/);lines.add(line);assert.equal(await talk(pet),'');
 }
 assert.equal(lines.size,6);
});
test('끄기와 AI 응답 도중 삭제를 반영하고 연결 실패 시 로컬 대사를 사용한다',async()=>{
 const s=state();s.settings.petNoteChatter='off';const talk=createNoteChatter(()=>s,()=>({}),async()=>{s.notes=[];return '늦은 응답'});
 assert.equal(await talk('mono-cat'),'');s.settings.petNoteChatter='ai';assert.equal(await talk('mono-cat'),'');
 const other=state();other.settings.petNoteChatter='ai';
 assert.match(await createNoteChatter(()=>other,()=>({}),async()=>{throw Error()})('mono-cat'),/딸기/);
});
test('발표 알림 부탁은 메모 본문의 시각과 일정으로 말한다',async()=>{
 const s=state();s.notes=[{id:'n',title:'5시 발표 알림 및 준비',text:'5시 20분 발표 알림 설정해줘'}];
 for(const id of ['mono-cat','vintage-teddy','block-dino','coral-otter','pastel-octopus','basic-memoring']){
  const line=await createNoteChatter(()=>s,()=>assert.fail())(id);
  assert.match(line,/5시 20분(?:에)? 발표/);assert.doesNotMatch(line,/알림|설정해줘/);
 }
});
