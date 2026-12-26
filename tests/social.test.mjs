import test from 'node:test';
import assert from 'node:assert/strict';
import {readSocial,parsePublishedAt} from '../lib/social.mjs';
import handler from '../api/demo/fetch-social-metrics.js';

const video='7696000000012345678';
const link='https://www.tiktok.com/@test_author/video/'+video;
const ig='https://www.instagram.com/reel/Short_Code-A/';
const item={id:video,author:{uniqueId:'test_author'},createTime:'1700000000',stats:{playCount:482,diggCount:0}};
function page(data){
  const payload={__DEFAULT_SCOPE__:{'webapp.video-detail':{itemInfo:{itemStruct:data}}}};
  return new Response('<script type="application/json" id="__UNIVERSAL_DATA_FOR_REHYDRATION__">'+JSON.stringify(payload)+'</script>');
}

test('公开页只读取指定视频，保留完整编号，零互动与未知值分开',async()=>{
  const result=await readSocial(link+'?ref=test#fragment','',async(url,opts)=>{
    assert.equal(url,link);
    assert.equal(opts.redirect,'manual');
    assert.equal(opts.headers,undefined);
    return page(item);
  });
  assert.equal(result.mode,'tiktok_public');
  assert.equal(result.platform,'TikTok');
  assert.equal(result.video_id,video);
  assert.equal(result.author,'test_author');
  assert.equal(result.views,482);
  assert.equal(result.likes,0);
  assert.equal(result.comments,null);
  assert.equal(result.shares,null);
  assert.equal(result.published_at,'2023-11-14T22:13:20.000Z');
  assert.ok(Number.isFinite(Date.parse(result.captured_at)));
  assert.equal(parsePublishedAt(''),null);
  assert.equal(parsePublishedAt(false),null);
  assert.equal(parsePublishedAt(0),null);
});

test('先按 SandBase 的实时接口传入完整的公开视频链接，保留合法的零播放',async()=>{
  const result=await readSocial(link,'test-key',async(url,opts)=>{
    assert.equal(url,'https://api.sandbase.ai/v1/run');
    assert.equal(opts.method,'POST');
    assert.equal(opts.redirect,'manual');
    assert.equal(opts.headers.Authorization,'Bearer test-key');
    assert.deepEqual(JSON.parse(opts.body),{model:'scrapecreators/tiktok-video',url:link,region:'US'});
    return Response.json({output:[{data:{aweme_detail:{aweme_id:video,author:{unique_id:'test_author'},statistics:{play_count:'0',share_count:0}}}}]});
  });
  assert.equal(result.mode,'sandbase_live');
  assert.equal(result.video_id,video);
  assert.equal(result.views,0);
  assert.equal(result.shares,0);
  assert.equal(result.likes,null);
  assert.equal(result.published_at,null);
});

test('服务额度不足时仅向 TikTok 的固定页面地址读取，凭据不转发',async()=>{
  const calls=[];
  const result=await readSocial(link,'test-key',async(url,opts)=>{
    calls.push(url);
    if(calls.length===1)return Response.json({error:'test-key'},{status:402});
    assert.doesNotMatch(JSON.stringify(opts),/test-key/);
    return page(item);
  });
  assert.deepEqual(calls,['https://api.sandbase.ai/v1/run',link]);
  assert.equal(result.mode,'tiktok_public');
  assert.doesNotMatch(JSON.stringify(result),/test-key/);
});

test('账号或完整视频编号不符、仅有标题或无有效播放量都不会落库',async()=>{
  for(const row of [
    {...item,id:'11111111111'+video.slice(-8)},
    {...item,author:{uniqueId:'other'}},
    {...item,author:{nickname:item.author.uniqueId}},
    {id:video,author:item.author,desc:'只有标题'},
    ...[true,NaN,-1,0.7,' ',9007199254740992].map(playCount=>({...item,stats:{playCount}}))
  ]){
    await assert.rejects(readSocial(link,null,async()=>page(row)),/不符|播放量/);
  }
  await assert.rejects(readSocial(link,null,async()=>new Response('<html>无数据</html>')),/未提供/);
  await assert.rejects(readSocial(link,'key',async()=>Response.json({data:{itemInfo:{itemStruct:{...item,id:'1111111111111111111'}}}})),/不符/);
});

test('Instagram 短码须与原链接完全一致，未取得的指标保持未知',async()=>{
  const input={shortcode:'Short_Code-A',owner:{username:'test'},video_play_count:123,like_count:1};
  const lookup=async(url,opts)=>{
    assert.deepEqual(JSON.parse(opts.body),{model:'scrapecreators/instagram-post',url:ig,include_play_count:true});
    return Response.json({output:{data:{xdt_shortcode_media:input}}});
  };
  const result=await readSocial(ig+'?igsh=x','key',lookup);
  assert.equal(result.platform,'Instagram');
  assert.equal(result.video_id,input.shortcode);
  assert.equal(result.views,123);
  assert.equal(result.comments,null);
  await assert.rejects(readSocial(ig,'key',async()=>Response.json({data:{...input,shortcode:'short_code-a'}})),/不符/);
  await assert.rejects(readSocial(ig,''),/未配置/);
});

test('不访问来源不明的地址，不跟随跳转，也不透传上游报错',async()=>{
  let count=0;
  for(const bad of [
    'http://www.tiktok.com/@test_author/video/'+video,
    'https://www.tiktok.com.evil.test/@test_author/video/'+video,
    'https://user:pass@www.tiktok.com/@test_author/video/'+video,
    'https://www.tiktok.com:444/@test_author/video/'+video,
    'https://www.tiktok.com/@test_author',
    'https://www.instagram.com/reel/',
    'https://example.com/'+video
  ])await assert.rejects(readSocial(bad,'key',async()=>{count++}),/完整/);
  assert.equal(count,0);
  await assert.rejects(readSocial(link,'',async()=>Response.redirect('https://example.com/')),/无法读取/);
  for(const lookup of [async()=>{throw Error('secret-test')},async()=>Response.json({error:{message:'secret-test'}},{status:500})]){
    await assert.rejects(readSocial(link,'key',lookup),err=>err.status===502&&!err.message.includes('secret-test'));
  }
});

test('公开版保留自有 Key、体验限额、原快照字段和缺失指标',async t=>{
  t.mock.method(globalThis,'fetch',async(url,opts)=>{
    assert.equal(opts.headers.Authorization,'Bearer byok');
    return Response.json({output:{itemInfo:{itemStruct:item}}});
  });
  const req={method:'POST',headers:{'x-byok-sandbase-key':'byok'},body:{url:link}};
  const res={setHeader(){},status(n){this.code=n;return this},json(v){return v}};
  const {snapshot:s}=await handler(req,res);
  assert.equal(res.code,200);
  assert.equal(s.video_id,video);
  assert.equal(s.account,item.author.uniqueId);
  assert.equal(s.source_url,link);
  assert.equal(s.source,'sandbase_tiktok');
  assert.equal(s.views,482);
  for(const k of ['retention_3s','completion_rate','product_clicks','orders','gmv','ad_cost','avg_watch_seconds'])assert.equal(s[k],null);
  t.mock.restoreAll();
  t.mock.method(globalThis,'fetch',async(url)=>url===link?page(item):Response.json({output:{itemInfo:{itemStruct:item}}}));
  req.headers={'x-forwarded-for':'192.0.2.1'};
  for(let i=0;i<40;i++){
    await handler(req,res);
    assert.equal(res.code,200);
  }
  await handler(req,res);
  assert.equal(res.code,429);
  req.headers['x-byok-sandbase-key']='byok';
  await handler(req,res);
  assert.equal(res.code,200);
});
