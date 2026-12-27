import {goalText,stateText,missionExample,selectionNotes,missionStep,trialSummary,lessonText,decisionSummary,correctionSummary} from '../public/mission.js';
const origin='https://shixu-demo-live.vercel.app/';
const plain=content=>({tag:'plain_text',content});
const block=content=>({tag:'div',text:plain(content)});
const link=(label,query)=>({tag:'markdown',content:'['+label+']('+origin+'?view='+query+')'});
const card=(title,elements,template='blue')=>({schema:'2.0',config:{enable_forward:false},
  header:{title:plain('拾序 · '+title),template},body:{elements}});
export const missionHint=msg=>card('经营目标',[block(msg||'在私聊发送一个自然流量目标。'),block(missionExample),
  block('默认从个人候选表选两款。按本店实验与买家行为分配名额。先用原底稿修复，必要时每款最多重写一次。只生成试拍方案，不代你确认成片、发布或投放。'),
  block('用「复测经营目标」加目标，按更新后的依据重新比较。依据不变时沿用未结束的任务。'),link('管理我的候选商品','assistant&mission=manage')]);
export function missionCard(m){
  if(!m)return missionHint('还没有经营任务。');
  const no=m.id.slice(-6);
  const lines=[block(goalText(m.goal)+'\n'+m.goal.start+' 至 '+m.goal.end+' · 北京时间 · 编号 '+no)];
  if(m.state==='planning')lines.push(block('正在比较 '+m.total+' 款，最多选 '+m.goal.limit+' 款。逐款调研和写稿，记录单变量实验。仅做试拍准备。'));
  if(m.history?.at(-1)?.action==='已同步对照结果')lines.push(block(m.history.at(-1).detail));
  if(m.decisionMethod&&m.jobs.length)lines.push(block([m.tieNote,m.test,decisionSummary(m)].filter(Boolean).join('\n')));
  else if(m.tieNote&&!m.ambiguous)lines.push(block(m.tieNote));
  for(const j of m.jobs){
    const pick=m.decisions.find(c=>c.key===j.key);
    const {why,counter}=selectionNotes(pick,j);
    const note=missionStep(j);
    lines.push(block([pick.key+'  '+j.title,pick.indicator&&pick.provenance+' · '+pick.indicator,
      lessonText(pick.lesson),'要测什么 · '+why,'还要核实 · '+counter,
      j.hypothesis||'',j.actual==='opening'?'A · '+j.a+'\nB · '+j.b:j.actual==='proof'?'B · '+j.b:'',correctionSummary(j),note,j.follow?.newStore?'本店反馈有更新，已锁定的实验保持原样。':'',j.follow?.revised?'有新稿，实验仍对应第 '+j.version+' 版。':''].filter(Boolean).join('\n')));
    if(pick.lesson?.workId)lines.push(link('核对 '+pick.key+' 上轮实验','business&cloud='+pick.lesson.workId));
    if(j.workId)lines.push(link('查看 '+pick.key+' 的调研、分镜与依据','assistant&product='+j.workId));
    if(j.planId)lines.push(link('查看 '+pick.key+' 的 A/B 执行稿与数据','business&cloud='+j.workId));
  }
  if(m.error)lines.push(block(m.error));
  if(m.jobs.length){
    const local=m.jobs.some(j=>m.decisions.find(c=>c.key===j.key)?.shop);
    lines.push(block(trialSummary(m)+(local?'反馈仅作选题线索。':'暂无本店数据，同类反馈仅作选题线索。')+'每款单独对照，发布满 72 小时再比较。'));
  }
  lines.push(link('查看选品理由与全部进度','assistant&mission='+m.id));
  if(m.ambiguous)lines.push(link('更新候选表','assistant&mission=manage'));
  if(m.state==='blocked'&&m.jobs.some(j=>j.repaired&&j.error))lines.push(block('继续任务将对未通过的脚本再修正一次，按实际用量计费。'));
  if(m.state!=='closed'&&!m.ambiguous)lines.push(block('私聊发送「经营进度 '+no+'」或「'+(['blocked','paused'].includes(m.state)?'继续':'暂停')+'经营任务 '+no+'」。'));
  return card(stateText(m.state),lines,m.state==='blocked'?'orange':m.state==='review'?'green':'blue');
}
