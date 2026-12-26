import {cloudBusiness} from './business.mjs';
import {readSocial} from '../lib/social.mjs';

function historical(data){
  const url=String(data.url||'').trim();
  const tt=url.match(/^https:\/\/(?:www\.)?tiktok\.com\/@([\w.]+)\/video\/(\d{10,25})\/?$/i);
  const ig=url.match(/^https:\/\/(?:www\.)?instagram\.com\/(?:reel|p)\/([\w-]+)\/?$/i);
  if(!tt&&!ig)throw Error('请填写完整的视频链接，去掉末尾的分享参数。');
  return {kind:'reference',body:{url,author:tt?.[1],platform:tt?'TikTok':'Instagram',
    video_id:tt?.[2]||ig[1],mode:'manual_archive',origin:data.origin,title:data.title,
    captured_at:data.captured_at,views:data.views,completion_rate:data.completion_rate,
    avg_watch_seconds:data.avg_watch_seconds}};
}

export async function businessRequest(request,ops,env,respond,lookup=readSocial){
  const id=new URL(request.url).searchParams.get('id');
  const fail=(error,status=400)=>respond({error},status);
  if(!/^work-[\w-]{6,80}$/.test(id||''))return fail('请核对云端作品编号。');
  if(!ops.get('product_run',id))return fail('找不到这件云端作品。',404);
  if(request.method==='GET')return respond(cloudBusiness(ops,id));
  if(request.method!=='POST')return fail('请核对操作。',405);
  const raw=await request.text();
  if(raw.length>6000)return fail('请缩短本次提交的内容。',413);
  const {kind,body}=JSON.parse(raw)||{};
  if(!body||!['business','snapshot','social','archive'].includes(kind))return fail('请从作品的经营页面提交。');
  let command={kind,body};
  if(kind==='social'){
    if(!['publication','reference'].includes(body.use))return fail('请选择历史参考或本次发布。');
    if(body.use==='publication'&&!body.result_id)return fail('请选择实际发布的脚本。');
    try{
      const item=await lookup(body.url,env.SANDBASE_API_KEY);
      if(item.views==null)return fail('没有取得视频播放量，未写入记录。',422);
      command=body.use==='reference'?{kind:'reference',body:item}:{kind:'publication',
        body:{...item,result_id:body.result_id,account:item.author,traffic_source:body.traffic_source}};
    }catch(e){return fail(e.message,502)}
  }
  try{
    if(kind==='archive')command=historical(body);
    return respond(cloudBusiness(ops,id,command));
  }catch(e){return fail(e.message,/已更新|已变更/.test(e.message)?409:400)}
}
