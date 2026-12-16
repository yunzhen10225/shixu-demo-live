import { metered } from '../../lib/center.mjs';
import { executeStage } from '../../lib/engine.mjs';

const rateBucket = new Map();
function allowIp(ip) {
  const day = new Date().toISOString().slice(0, 10);
  const key = `${ip}:${day}`;
  const count = rateBucket.get(key) || 0;
  if (count >= 60) return false;
  rateBucket.set(key, count + 1);
  return true;
}

export default metered('stage',handler);
export async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'anon').split(',')[0].trim();
  if (!allowIp(ip)) {
<<<<<<< HEAD
    return res.status(429).json({ localLimit:true,error: '今日体验次数已达上限（20次/天），请明天再试。' });
=======
    return res.status(429).json({ error: '今日体验次数已达上限（20次/天），请明天再试。' });
  }

  const startedAt = Date.now();
  const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  const work = body.work || {};
  const moduleId = String(work.module || 'needs');
  const systemPrompt = STAGE_PROMPTS[moduleId] || STAGE_PROMPTS.needs;

  const prevText = Array.isArray(body.previous_results) && body.previous_results.length
    ? `\n\n【上一阶段已有产出（必须严格承接其中的人群分层、地道原话、购买顾虑、本土实景与 SAB 策略）】\n${body.previous_results.slice(0, 2).map(r => `### ${r.module} (v${r.revision})\n${String(r.report || '').slice(0, 4800)}`).join('\n\n')}`
    : '';

  const reqs = work.creative_requirements || {};
  const market = work.market || '美国 (US)';
  const platform = work.platform || 'TikTok';
  const durationSeconds = Number(reqs.max_duration_seconds) || 15;
  const lang = reqs.language || (market.includes('CN') ? 'zh-CN' : market.includes('JP') ? 'ja-JP' : market.includes('KR') ? 'ko-KR' : 'en-US');
  const useSearch = ['needs', 'breakdown'].includes(moduleId);

function resolveResearchChannels({ productTitle, market, platform }) {
  const text = String(productTitle || '').toLowerCase();
  let category = '综合消费品';
  let verticalSites = ['Amazon 2-3星差评', 'YouTube 实测评论区'];
  let redditSubs = ['r/BuyItForLife', 'r/reviews'];

  if (/(app|saas|ai|软件|工具|插件|助手|记账|识别|翻译|剪辑|生成)/i.test(text)) {
    category = 'AI App / 软件工具';
    verticalSites = ['App Store / Google Play 1-3星差评', 'Product Hunt', 'X (Twitter) 真实吐槽'];
    redditSubs = ['r/apps', 'r/artificial', 'r/SideProject'];
  } else if (/(车|汽配|支架|magsafe|行车|胎压|充电|耳机|键盘|数码|mount|car|charger)/i.test(text)) {
    category = '汽配 / 3C 数码';
    verticalSites = ['Amazon 2-3星差评', 'YouTube 实测评论区', 'RTINGS / 垂直车友论坛'];
    redditSubs = ['r/cars', 'r/gadgets', 'r/MagSafe'];
  } else if (/(登山|露营|帐篷|户外|徒步|运动|野营|hiking|camp|outdoor|pole|lantern)/i.test(text)) {
    category = '户外 / 运动装备';
    verticalSites = ['REI / Backcountry 买家评价', 'Amazon 2-3星差评', 'Wirecutter 评测'];
    redditSubs = ['r/CampingGear', 'r/hiking', 'r/Ultralight'];
  } else if (/(宠|猫|狗|饮水|粮|美妆|护肤|粉底|面霜|家居|厨房|收纳|冰格|pet|dog|cat|skin|beauty|kitchen)/i.test(text)) {
    category = '家居 / 宠物 / 美妆日用';
    verticalSites = ['Home Depot / Chewy / Sephora 评价', 'Amazon 2-3星差评', 'Facebook 垂类兴趣群'];
    redditSubs = ['r/BuyItForLife', 'r/SkincareAddiction', 'r/dogs'];
  }

  let marketChannels = [];
  let useRedditApi = false;
  if (market.includes('日本') || market.includes('JP')) {
    marketChannels = ['Amazon.co.jp', 'X (Twitter JP)', '価格.com / @cosme', 'Yahoo!知恵袋'];
  } else if (market.includes('韩国') || market.includes('KR')) {
    marketChannels = ['Coupang 差评', 'Naver Cafe / Blog', 'Olive Young', 'YouTube KR'];
  } else if (market.includes('东南亚') || market.includes('SEA')) {
    marketChannels = ['Shopee / Lazada 中差评', 'TikTok Shop 评论区', 'Facebook 本地群'];
  } else if (market.includes('中东') || market.includes('MENA')) {
    marketChannels = ['Noon / Amazon.ae', 'TikTok / Snapchat 评论区', 'Instagram'];
  } else if (market.includes('中国大陆') || market.includes('CN')) {
    marketChannels = ['小红书避坑帖', '京东 / 天猫中差评', '抖音评论区', '知乎'];
  } else {
    marketChannels = [...redditSubs.slice(0, 2), ...verticalSites.slice(0, 2)];
    useRedditApi = true;
  }

  const channels = [...new Set([...marketChannels, `${platform} 评论区与爆款互动`])].slice(0, 5);
  return { category, channels, redditSubs, useRedditApi };
}

async function fetchSandbaseRedditPosts({ apiKey, productTitle, market }) {
  if (!apiKey || !productTitle) return [];
  const q = `${productTitle} review problem`;
  try {
    const resp = await fetch('https://api.sandbase.ai/v1/runs', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: 'reddit/app/dynamic-search',
        input: {
          query: q,
          search_type: 'post',
          sort: 'RELEVANCE',
          time_range: 'year',
          need_format: true
        }
      }),
      signal: AbortSignal.timeout(8000)
    });
    if (!resp.ok) return [];
    const raw = await resp.json();
    const out = raw?.output ?? raw?.data ?? raw;
    const root = Array.isArray(out) ? out[0] : out;
    const children = root?.data?.children || root?.children || [];
    const posts = [];
    for (const item of children) {
      const p = item?.post || item;
      if (!p) continue;
      const url = p.url && /^https?:\/\//i.test(p.url)
        ? p.url
        : (p.permalink ? `https://www.reddit.com${p.permalink}` : '');
      if (!url) continue;
      const sub = typeof p.subreddit === 'object' ? p.subreddit?.name : p.subreddit;
      const bodyText = String(p.content?.markdown || p.selftext || '').replace(/\s+/g, ' ').trim();
      const imgMatch = bodyText.match(/https?:\/\/i\.redd\.it\/[^\s)"']+\.(?:jpg|jpeg|png|webp)/i);
      const userImage = p.media?.url || p.thumbnail?.url || (imgMatch ? imgMatch[0] : '');
      posts.push({
        title: String(p.postTitle || p.title || 'Reddit Discussion').trim(),
        subreddit: sub ? `r/${sub}` : 'Reddit',
        url,
        comments: Number(p.commentCount || 0),
        score: Number(p.score || 0),
        excerpt: bodyText.slice(0, 320),
        user_image: /^https?:\/\//i.test(String(userImage || '')) ? String(userImage) : ''
      });
      if (posts.length >= 6) break;
    }
    return posts;
  } catch {
    return [];
  }
}

  const routePlan = resolveResearchChannels({ productTitle: work.title || '', market, platform });
  const uc = work.user_choices && typeof work.user_choices === 'object' ? work.user_choices : null;
  const userChoiceBlock = uc && ['script', 'production'].includes(moduleId)
    ? [
        '\n【用户拍板锁定的本条视频方向（最高优先级，必须 100% 严格按此执行，不得擅自偏离）】',
        uc.tier_label ? `- 锁定目标人群分层：${uc.tier_label}${uc.tier_desc ? `（${uc.tier_desc}）` : ''}` : '',
        Array.isArray(uc.selected_pains) && uc.selected_pains.length
          ? `- 锁定本条重点痛点（仅围绕以下痛点展开，不要贪多塞入未勾选的痛点）：\n` +
            uc.selected_pains.map((p, i) => `  ${i + 1}. ${p.tag}：${p.summary_zh}${p.quote_original ? `（原话参考：${p.quote_original}）` : ''}`).join('\n')
          : '',
        uc.selected_scene?.scene_name
          ? `- 锁定主实景底图场景（所有核心镜头必须落在此真实场景中）：${uc.selected_scene.scene_name}｜使用需求：${uc.selected_scene.usage_context || '—'}｜环境细节：${uc.selected_scene.visual_details || '—'}`
          : ''
      ].filter(Boolean).join('\n')
    : '';
  const teamRules = Array.isArray(body.team_rules) ? body.team_rules.filter(r => r?.text).slice(0, 8) : [];
  const teamRulesBlock = teamRules.length && ['script', 'production', 'needs'].includes(moduleId)
    ? `\n【团队历史复盘沉淀的硬经验（必须严格遵守，避免重犯历史 Bad Case）】\n` +
      teamRules.map((r, i) => `${i + 1}. ${String(r.text).trim()}${r.source_title ? `（来源：${r.source_title}）` : ''}`).join('\n')
    : '';
  const userPrompt = [
    `当前任务名称：${work.title || '未命名新品'}`,
    `自动识别产品品类：${routePlan.category}`,
    `目标国家/市场：${market}`,
    `目标发布平台：${platform}`,
    `本轮动态路由调研阵地：${routePlan.channels.join('、')}`,
    `当前阶段：${moduleId}`,
    `目标与补充说明：${work.brief || `面向${market}的${platform}平台，优先从「${routePlan.channels.join(' / ')}」挖掘真实买家痛点、人群特征与本土视觉场景。`}`,
    `硬约束：最长时长 ${durationSeconds} 秒 | 口播/文案目标语言 ${lang}（需符合${market}本土表达与${platform}平台生态） | 语速上限 ${reqs.max_wpm || 180} 词/分`,
    useSearch ? `联网要求：请优先围绕路由阵地（${routePlan.channels.join(' / ')}）调用 Google Search 检索真实买家差评、痛点讨论与反证，再按约定 JSON 格式输出。` : '',
    userChoiceBlock,
    teamRulesBlock,
    prevText
  ].filter(Boolean).join('\n');

  const geminiKey = process.env.GEMINI_API_KEY;
  const llmKey = process.env.LLM_API_KEY;
  const sandbaseKey = process.env.SANDBASE_API_KEY;

  if (!geminiKey && !llmKey) {
    return res.status(503).json({
      error: '尚未配置云端大模型 Key。请在 Vercel 项目 Settings → Environment Variables 中添加 GEMINI_API_KEY（或 LLM_API_KEY）并重新部署即可实时运行。'
    });
  }

  try {
    let redditPosts = [];
    if (moduleId === 'needs' && sandbaseKey && routePlan.useRedditApi) {
      redditPosts = await fetchSandbaseRedditPosts({ apiKey: sandbaseKey, productTitle: work.title || '', market });
    }
    const redditContext = redditPosts.length
      ? `\n\n【已通过 SandBase 实时采集到的真实 Reddit 海外买家原帖（请优先引用以下真实原话并原样填写对应的 source_url）】\n` +
        redditPosts.map((p, i) => `${i + 1}. [${p.subreddit} · ${p.comments}评论] ${p.title}\nURL: ${p.url}\n原文摘要: ${p.excerpt}`).join('\n\n')
      : '';
    const finalUserPrompt = userPrompt + redditContext;

    let out;
    let usedModel = '';
    let searchFallbackReason = '';

    if (geminiKey) {
      const geminiModels = [...new Set([
        process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
        'gemini-2.5-flash-lite',
        'gemini-2.0-flash'
      ])];
      let lastErr = null;
      for (const m of geminiModels) {
        try {
          usedModel = m;
          out = await callGemini({ apiKey: geminiKey, model: m, systemPrompt, userPrompt: finalUserPrompt, useSearch });
          lastErr = null;
          break;
        } catch (e) {
          lastErr = e;
          const msg = String(e.message || '');
          if (useSearch && !/429|quota|rate|exhausted|404|not found/i.test(msg)) {
            try {
              searchFallbackReason = msg || 'google_search_failed';
              out = await callGemini({ apiKey: geminiKey, model: m, systemPrompt, userPrompt: finalUserPrompt, useSearch: false });
              lastErr = null;
              break;
            } catch (e2) {
              lastErr = e2;
            }
          }
        }
      }
      if (!out && llmKey) {
        usedModel = process.env.LLM_MODEL || 'deepseek-chat';
        const baseUrl = process.env.LLM_BASE_URL || 'https://api.deepseek.com/v1';
        out = await callOpenAICompat({ apiKey: llmKey, baseUrl, model: usedModel, systemPrompt, userPrompt: finalUserPrompt });
      } else if (!out) {
        const msg = String(lastErr?.message || '');
        if (/429|quota|rate|exhausted/i.test(msg)) {
          throw new Error('Google Gemini 触发官方频率限制（429），已自动尝试备用模型，请间隔 15 秒重试或在 Vercel 环境变量补充 LLM_API_KEY 作为备用通道。');
        }
        throw lastErr || new Error('云端模型暂不可用');
      }
    } else {
      usedModel = process.env.LLM_MODEL || 'deepseek-chat';
      const baseUrl = process.env.LLM_BASE_URL || 'https://api.deepseek.com/v1';
      out = await callOpenAICompat({ apiKey: llmKey, baseUrl, model: usedModel, systemPrompt, userPrompt: finalUserPrompt });
    }

    const redditGrounded = redditPosts.map(p => ({ title: `${p.subreddit}: ${p.title}`, url: p.url, user_image: p.user_image }));
    const groundedSources = [...redditGrounded, ...(Array.isArray(out.sources) ? out.sources : [])];
    const parsedJson = extractJsonFromText(out.text);

    let structured = null;
async function fetchRealScenePhotos(query) {
  const q = String(query || '').trim();
  if (!q) return [];
  const photos = [];
  const pushUnique = item => {
    if (!item?.thumb || photos.length >= 2) return;
    if (!photos.some(p => p.thumb === item.thumb)) photos.push(item);
  };

  try {
    const r = await fetch(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=4`, {
      headers: { 'User-Agent': 'ShixuWorkspace/1.0' },
      signal: AbortSignal.timeout(3200)
    });
    if (r.ok) {
      const data = await r.json();
      for (const item of (data.results || [])) {
        if (item?.thumbnail && item?.url) {
          pushUnique({ thumb: item.thumbnail, url: item.foreign_landing_url || item.url, title: item.title || q, source: 'Openverse' });
        }
      }
    }
  } catch {}

  if (photos.length < 2) {
    try {
      const r2 = await fetch(`https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(q)}&gsrlimit=4&prop=imageinfo&iiprop=url|mime&iiurlwidth=640&format=json`, {
        headers: { 'User-Agent': 'ShixuWorkspace/1.0' },
        signal: AbortSignal.timeout(3200)
      });
      if (r2.ok) {
        const data2 = await r2.json();
        for (const p of Object.values(data2.query?.pages || {})) {
          const info = p?.imageinfo?.[0];
          if (info?.thumburl && /^image\/(jpeg|png|webp)$/i.test(info.mime || '')) {
            pushUnique({ thumb: info.thumburl, url: info.descriptionurl || info.url || info.thumburl, title: String(p.title || q).replace(/^File:/, ''), source: 'Wikimedia' });
          }
        }
      }
    } catch {}
  }

  return photos;
}

    if (moduleId === 'needs' && parsedJson) {
      structured = normalizeNeedsStructured(parsedJson, {
        market,
        platform,
        productTitle: work.title || '',
        groundedSources
      });
      structured.routing = { category: routePlan.category, channels: routePlan.channels };
      if (Array.isArray(structured.real_scenes) && structured.real_scenes.length) {
        await Promise.all(structured.real_scenes.slice(0, 3).map(async sc => {
          sc.preview_images = await fetchRealScenePhotos(sc.visual_search_query || sc.scene_name);
        }));
      }
    } else if (moduleId === 'script' && parsedJson) {
      structured = normalizeScriptStructured(parsedJson, {
        durationSeconds,
        lang
      });
    } else if (!['needs', 'script'].includes(moduleId)) {
      structured = normalizeGenericStructured(moduleId, parsedJson, out.text, groundedSources);
    }

    const report = renderMarkdownReport(structured, out.text, groundedSources);

    const nextMap = {
      needs: '请审阅上述需求研究与 SAB 交接结论，直接一键推进生成英文分镜脚本。',
      script: '分镜执行稿已生成，可直接送入 7 维防污染盲评或复制纯文本口播稿。',
      breakdown: '爆款拆解完成，可结合拆解结构进入「需求研究」或「脚本创作」。',
      production: '文字制作准备完成，可交由 Cloudflare Seedream/Seedance 管线或实拍执行。',
      review: '复盘诊断完成，建议按上述最小变量开启下一轮开头 A/B 复测。'
    };

    return res.status(200).json({
      mode: 'live_ai',
      model: usedModel,
      grounded_count: groundedSources.length,
      search_queries: out.webSearchQueries || [],
      ...(searchFallbackReason ? { grounding_warning: searchFallbackReason } : {}),
      latency_ms: Date.now() - startedAt,
      summary: `${work.title || '新品'} · ${moduleId} 真实 AI 执行完成（${usedModel}${groundedSources.length ? ` · 联网引用 ${groundedSources.length} 源` : ''}）`,
      structured,
      report,
      next: nextMap[moduleId] || '请核查本轮产出并决定下一步流转。'
    });
  } catch (err) {
    return res.status(500).json({ error: `云端模型调用失败：${err.message}` });
>>>>>>> 0ad8bc6 (feat: add multi-model 429 fallback and closed-loop team rules feedback into script gen & 7D eval)
  }
  return executeStage(req.body, res);
}
