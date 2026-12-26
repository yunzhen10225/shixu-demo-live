import {detectPlatform,readSocial} from '../../lib/social.mjs';
export {detectPlatform,parsePublishedAt} from '../../lib/social.mjs';

const socialBucket=new Map();
function allowSocialIp(ip){
  const day=new Date().toISOString().slice(0,10);
  const key=ip+':'+day;
  const count=socialBucket.get(key)||0;
  if(count>=40)return false;
  socialBucket.set(key,count+1);
  return true;
}

export default async function handler(req,res){
  res.setHeader('Content-Type','application/json; charset=utf-8');
  res.setHeader('Cache-Control','private, no-store');
  const fail=(status,error)=>res.status(status).json({error});
  if(req.method!=='POST')return fail(405,'请使用 POST 提交链接。');
  let body;
  try{body=typeof req.body==='string'?JSON.parse(req.body):req.body}
  catch{return fail(400,'请求体 JSON 格式无效。')}
  const platform=detectPlatform(body?.url);
  if(!platform)return fail(400,'请粘贴完整的 TikTok 视频或 Instagram 帖子链接，短链接请先在浏览器打开。');
  const byok=String(req.headers['x-byok-sandbase-key']||'').trim();
  const ip=String(req.headers['x-forwarded-for']||req.socket?.remoteAddress||'anon').split(',')[0].trim();
  if(!byok&&!allowSocialIp(ip))return fail(429,'今日链接回流次数已达上限（40 次），请明天再试，或在「模型与用量」中填写自有 SandBase Key。');
  let info;
  try{info=await readSocial(body.url,byok||process.env.SANDBASE_API_KEY)}
  catch(error){return fail(error.status||502,error.message)}
  const {video_id,author,url,published_at,captured_at,views,likes,comments,shares,mode,model}=info;
  const note=[
    author?'作者 @'+author:'',
    likes!=null?'赞 '+likes:'',
    comments!=null?'评 '+comments:'',
    shares!=null?'转 '+shares:'',
    views&&likes!=null?'点赞率 '+(likes/views*100).toFixed(1)+'%':'',
    mode==='sandbase_live'?'SandBase 公开数据':'TikTok 公开页'
  ].filter(Boolean);
  const snapshot={
    video_id,platform:platform==='tiktok'?'TikTok':'Instagram Reels',
    account:author,source_url:url,published_at,captured_at,
    source:mode==='sandbase_live'?'sandbase_'+platform:'tiktok_public',
    traffic_source:info.platform+' 公开回流',
    views,likes,comments,shares,
    retention_3s:null,avg_watch_seconds:null,completion_rate:null,product_clicks:null,
    orders:null,gmv:null,ad_cost:null,calibration_note:note.join(' · ')
  };
  return res.status(200).json({ok:true,mode,model,snapshot});
}
