import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runStage} from '../cloud/stage.mjs';
import {reserveStage,cloudApi} from '../api/agent.js';
import {parseProductRequest} from '../public/product-brief.js';
import {stagePayload} from '../companion/product-workflow.mjs';

test('型号中的 260S-1 不参与时长解析，显式时长依旧生效',()=>{
  for(const duration of ['15 秒','15s','15 seconds']){
    const product=parseProductRequest('新品：后窗百叶板 LYAP-260S-1，美国 TikTok，调研后写 '+duration+' 英文脚本。');
    assert.equal(product.creative_requirements.max_duration_seconds,15);
  }
  assert.equal(parseProductRequest('新品：后窗百叶板，调研后写 260 秒英文脚本。'),null);
});
test('检索失败保留随附的资料，模型明确限额才用备用模型，返回实际用量和来源',async()=>{
  const item={id:'work-budget-unit',...parseProductRequest('新品：收纳箱，调研后写 15 秒英文脚本。\n资料：https://example.com/docs 实物样品有两只把手，装载前要先打开。')};
  const calls=[];
  const out=await runStage(stagePayload(item,'needs'),{SANDBASE_API_KEY:'private'},async(url,init)=>{
    const request=JSON.parse(init.body);
    calls.push(request.model??request.params.arguments.name);
    if(calls.length<3)return Response.json({},{status:402});
    assert.ok(url.endsWith('/mcp'));
    const value=JSON.stringify({pains:[{tag:'搬运'}],real_scenes:[{scene_name:'上下楼'}]});
    return Response.json({result:{structuredContent:{usage:{total_tokens:99},output:[{type:'text',value}]}}});
  });
  assert.deepEqual(calls,['firecrawl/search','google/gemini-3.5-flash-lite','sandbase_deepseek_deepseek_v4_1_flash_free']);
  assert.equal(out.model,'deepseek/deepseek-v4.1-flash:free');assert.equal(out.usageReceipt.tokens,99);
  assert.equal(out.usageReceipt.primary.status,402);assert.equal(out.usageReceipt.search.code,402);
  assert.doesNotMatch(JSON.stringify(out),/private/);
});
test('未登录、跨站和自带密钥的请求都不能使用个人云端模型，经营记录接口要求登录',async()=>{
  const cookie='__Host-shixu-workspace='+'b'.repeat(64);
  const origin='https://shixu-demo-live.vercel.app';
  const headers={origin,cookie,'sec-fetch-site':'same-origin'};
  let n=0;
  const transport=async(url,opts)=>{
    n++;assert.ok(url.endsWith('/stage'));assert.equal(opts.headers['X-Shixu-Session'],'b'.repeat(64));
    return Response.json({model:'backup'});
  };
  for(const patch of [{cookie:''},{origin:'https://example.com'},{'x-byok-llm-key':'private'}]){
    assert.equal(await reserveStage({headers:{...headers,...patch},body:{}},transport),undefined);
  }
  assert.equal(n,0);
  assert.equal((await reserveStage({headers,body:{}},transport)).data.model,'backup');
  const res={setHeader(){},status(c){this.code=c;return this},json(v){return v}};
  await cloudApi(transport)({headers:{'x-shixu':'1'},query:{op:'business',id:'work-123456'},method:'GET'},res);
  assert.equal(res.code,401);assert.equal(n,1);
});
