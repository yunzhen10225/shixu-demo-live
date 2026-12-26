class SocialError extends Error {}
const failure=(message,status=502)=>Object.assign(new SocialError(message),{status});
const invalidLink='请粘贴完整的 TikTok 视频或 Instagram 帖子链接，短链接请先在浏览器打开。';
const unavailable='暂时无法读取公开视频，请核对链接，或从账号后台手动录入。';

function socialLink(input){
  if(typeof input!=='string'||input.length>2048)return null;
  let target;
  try{target=new URL(input.trim())}catch{return null}
  if(target.protocol!=='https:'||target.username||target.password||target.port)return null;
  const {hostname}=target;
  if(/^(?:www\.|m\.)?tiktok\.com$/.test(hostname)){
    const m=target.pathname.match(/^\/@([\w.]{1,64})\/video\/(\d{10,25})\/?$/);
    if(m)return {platform:'TikTok',author:m[1],video_id:m[2],url:'https://www.tiktok.com/@'+m[1]+'/video/'+m[2]};
  }
  if(/^(?:www\.)?(?:instagram\.com|instagr\.am)$/.test(hostname)){
    const m=target.pathname.match(/^\/(p|reel|tv)\/([\w-]{1,64})\/?$/);
    if(m)return {platform:'Instagram',video_id:m[2],url:'https://www.instagram.com/'+m[1]+'/'+m[2]+'/'};
  }
  return null;
}

export function detectPlatform(url){
  return socialLink(url)?.platform.toLowerCase()||null;
}

export function parsePublishedAt(value){
  let time;
  if(typeof value==='number'||(typeof value==='string'&&/^\d+$/.test(value))){
    const n=Number(value);
    if(!Number.isSafeInteger(n)||n<=0)return null;
    time=n<1e12?n*1000:n;
  }else if(typeof value==='string'&&/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:?\d\d)$/i.test(value)){
    time=Date.parse(value);
  }
  return Number.isFinite(time)&&time>0&&time<=Date.now()?new Date(time).toISOString():null;
}

const clean=(x,n)=>typeof x==='string'?x.replace(/\s+/g,' ').trim().slice(0,n):'';
function count(...values){
  for(const v of values){
    if(typeof v!=='number'&&!(typeof v==='string'&&/^\d+$/.test(v)))continue;
    const n=Number(v);
    if(Number.isSafeInteger(n)&&n>=0)return n;
  }
  return null;
}

function observation(link,item,mode,model){
  const tiktok=link.platform==='TikTok';
  const id=tiktok?item?.aweme_id??item?.id:item?.shortcode??item?.code;
  const author=clean(tiktok?item?.author?.unique_id??item?.author?.uniqueId:item?.owner?.username??item?.user?.username,64);
  if(typeof id!=='string'||id!==link.video_id||(tiktok&&author.toLowerCase()!==link.author.toLowerCase())){
    throw failure('平台返回的视频编号或账号与链接不符，未保存数据。');
  }
  const stats=item.statistics??item.stats??item.statsV2??{};
  const views=count(stats.play_count,stats.playCount,item.play_count,item.video_play_count,item.video_view_count,item.view_count);
  if(views===null)throw failure('平台没有提供有效播放量，未保存数据。请从账号后台录入。',422);
  return {...link,author,title:clean(item.desc??item.title??item.edge_media_to_caption?.edges?.[0]?.node?.text??item.caption?.text,80),
    published_at:parsePublishedAt(item.create_time??item.createTime??item.taken_at_timestamp??item.taken_at),
    captured_at:new Date().toISOString(),views,
    likes:count(stats.digg_count,stats.diggCount,item.like_count,item.edge_media_preview_like?.count,item.edge_liked_by?.count),
    comments:count(stats.comment_count,stats.commentCount,item.comment_count,item.edge_media_to_parent_comment?.count,item.edge_media_to_comment?.count),
    shares:count(stats.share_count,stats.shareCount,item.share_count),mode,model};
}

async function sandbase(link,key,request){
  const tiktok=link.platform==='TikTok';
  const model=tiktok?'scrapecreators/tiktok-video':'scrapecreators/instagram-post';
  const payload={model,url:link.url,...(tiktok?{region:'US'}:{include_play_count:true})};
  const response=await request('https://api.sandbase.ai/v1/run',{
    method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
    body:JSON.stringify(payload),redirect:'manual',signal:AbortSignal.timeout(12000)
  });
  const raw=await response.json().catch(()=>null);
  const noQuota=[402,429].includes(response.status)||/insufficient.balance|quota.exceeded|insufficient.credit/i.test(String(raw?.error?.code||raw?.code||''));
  if(noQuota){
    if(tiktok)return null;
    throw failure('Instagram 数据额度暂不可用，请从账号后台录入。',503);
  }
  if(!response.ok||!raw||raw.error||raw.status==='failed')throw failure(unavailable);
  // SandBase wraps ScrapeCreators responses in output or a one-item list.
  let data=raw.output??raw;
  for(let depth=0;depth<5;depth++){
    if(Array.isArray(data)){
      if(data.length!==1)throw failure(unavailable);
      data=data[0];
    }else if(data?.data&&!data.aweme_detail&&!data.itemInfo&&!data.xdt_shortcode_media){
      data=data.data;
    }else break;
  }
  const item=tiktok?data?.aweme_detail??data?.itemInfo?.itemStruct??data:data?.xdt_shortcode_media??data?.shortcode_media??data;
  return observation(link,item,'sandbase_live',model);
}

async function publicTikTok(link,request){
  const response=await request(link.url,{redirect:'manual',signal:AbortSignal.timeout(9000)});
  if(!response.ok||response.redirected)throw failure(unavailable);
  const html=await response.text();
  const script=html.match(/<script\b[^>]*\bid=["']__UNIVERSAL_DATA_FOR_REHYDRATION__["'][^>]*>([\s\S]*?)<\/script\s*>/i);
  if(!script)throw failure('TikTok 公开页未提供视频数据，请从账号后台录入。');
  const item=JSON.parse(script[1])?.__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct;
  return observation(link,item,'tiktok_public','tiktok-public-page');
}

export async function readSocial(url,apiKey,request=fetch){
  const link=socialLink(url);
  if(!link)throw failure(invalidLink,400);
  const key=typeof apiKey==='string'?apiKey.trim():'';
  try{
    if(key){
      const result=await sandbase(link,key,request);
      if(result)return result;
    }
    if(link.platform==='TikTok')return await publicTikTok(link,request);
    throw failure('Instagram 公开数据服务未配置，请在模型与用量中填写 SandBase Key，或从账号后台录入。',503);
  }catch(error){
    if(error instanceof SocialError)throw error;
    throw failure(unavailable);
  }
}
