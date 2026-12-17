// Vercel Serverless Function: Auto-fetch TikTok / Instagram video stats via SandBase (with public oEmbed fallback)
const socialBucket = new Map();
function allowSocialIp(ip) {
  const day = new Date().toISOString().slice(0, 10);
  const key = `${ip}:${day}`;
  const count = socialBucket.get(key) || 0;
  if (count >= 40) return false;
  socialBucket.set(key, count + 1);
  return true;
}

function pickNum(...vals) {
  for (const v of vals) {
    if (v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v))) {
      return Number(v);
    }
  }
  return null;
}

function detectPlatform(url) {
  try {
    const host = new URL(String(url || '').trim()).hostname.toLowerCase();
    if (/(^|\.)tiktok\.com$/i.test(host)) return 'tiktok';
    if (/(^|\.)(instagram\.com|instagr\.am)$/i.test(host)) return 'instagram';
    return null;
  } catch {
    return null;
  }
}

function parsePublishedAt(val) {
  if (val === null || val === undefined || val === '') return null;
  const num = Number(val);
  const dt = Number.isFinite(num)
    ? new Date(num * (num > 1e12 ? 1 : 1000))
    : new Date(String(val));
  return Number.isNaN(dt.getTime()) ? null : dt.toISOString();
}

function extractVideoIdFromUrl(url, platform) {
  const s = String(url || '');
  if (platform === 'tiktok') {
    const m = s.match(/\/(?:video|photo)\/(\d+)/i);
    if (m) return `TT-${m[1].slice(-8)}`;
  } else if (platform === 'instagram') {
    const m = s.match(/\/(?:reel|p|tv)\/([A-Za-z0-9_-]+)/i);
    if (m) return `IG-${m[1]}`;
  }
  return `${platform.toUpperCase()}-${Date.now().toString().slice(-6)}`;
}

async function fetchViaSandbase({ apiKey, url, platform }) {
  const model = platform === 'tiktok'
    ? 'scrapecreators/tiktok-video'
    : 'scrapecreators/instagram-post';
  const input = platform === 'tiktok'
    ? { url, region: 'US' }
    : { url, include_play_count: true };

  const resp = await fetch('https://api.sandbase.ai/v1/runs', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'authorization': `Bearer ${apiKey}`
    },
    body: JSON.stringify({ model, input }),
    signal: AbortSignal.timeout(20000)
  });
  const rawText = await resp.text();
  let raw = {};
  try { raw = JSON.parse(rawText || '{}'); } catch {}
  if (!resp.ok) {
    throw new Error(raw?.error?.message || raw?.message || `SandBase 接口返回 ${resp.status}`);
  }
  const out = raw?.output ?? raw?.data ?? raw;
  const item = out?.aweme_detail || out?.itemInfo?.itemStruct || out?.data?.xdt_shortcode_media || out?.data || out || {};
  const stats = item.statistics || item.stats || {};

  const views = pickNum(
    stats.play_count, stats.playCount, item.play_count, item.video_play_count, item.video_view_count, item.view_count
  );
  const likes = pickNum(
    stats.digg_count, stats.diggCount, item.like_count, item.edge_media_preview_like?.count
  );
  const comments = pickNum(
    stats.comment_count, stats.commentCount, item.comment_count, item.edge_media_to_parent_comment?.count
  );
  const shares = pickNum(
    stats.share_count, stats.shareCount, item.share_count
  );
  const author = item.author?.unique_id || item.author?.nickname || item.owner?.username || '';
  const desc = String(item.desc || item.title || item.edge_media_to_caption?.edges?.[0]?.node?.text || '').replace(/\s+/g, ' ').trim();
  const createdTs = item.create_time || item.createTime || item.taken_at_timestamp || item.taken_at;
  const publishedAt = parsePublishedAt(createdTs);

  return {
    mode: 'sandbase_live',
    model,
    video_id: `${extractVideoIdFromUrl(url, platform)}${author ? `-${author}` : ''}`,
    title: desc.slice(0, 80) || extractVideoIdFromUrl(url, platform),
    author,
    published_at: publishedAt,
    views,
    likes,
    comments,
    shares
  };
}

async function fetchTikTokOembed(url) {
  const resp = await fetch(`https://www.tiktok.com/oembed?url=${encodeURIComponent(url)}`, {
    signal: AbortSignal.timeout(8000)
  });
  if (!resp.ok) throw new Error(`TikTok 公开接口返回 ${resp.status}`);
  const data = await resp.json();
  return {
    mode: 'public_oembed',
    model: 'tiktok-oembed',
    video_id: `${extractVideoIdFromUrl(url, 'tiktok')}${data.author_unique_id ? `-${data.author_unique_id}` : ''}`,
    title: String(data.title || '').slice(0, 80),
    author: data.author_name || data.author_unique_id || '',
    published_at: null,
    views: null,
    likes: null,
    comments: null,
    shares: null
  };
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

  const byokSandbase = String(req.headers['x-byok-sandbase-key'] || '').trim();
  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  } catch {
    return res.status(400).json({ error: '请求体 JSON 格式无效。' });
  }
  const url = String(body.url || '').trim();
  if (!/^https?:\/\/\S+/i.test(url)) {
    return res.status(400).json({ error: '请输入有效的 TikTok 或 Instagram 视频链接（以 https:// 开头）。' });
  }
  const platform = detectPlatform(url);
  if (!platform) {
    return res.status(400).json({ error: '目前仅支持 TikTok（tiktok.com）与 Instagram（instagram.com）公开视频链接。' });
  }

  const sandbaseKey = byokSandbase || process.env.SANDBASE_API_KEY;
  if (!sandbaseKey && platform === 'instagram') {
    return res.status(503).json({
      error: 'Instagram 数据自动回流需要 SandBase Key（$0.002/次），请在左侧「API 网关配置」填入 SandBase Key（或在 Vercel 环境变量配置 SANDBASE_API_KEY）。'
    });
  }

  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'anon').split(',')[0].trim();
  if (!byokSandbase && !allowSocialIp(ip)) {
    return res.status(429).json({ error: '今日链接回流次数已达上限（40次/天），可在左侧「API 网关配置」填入自有 SandBase Key 或明天再试。' });
  }
  try {
    let info = null;
    if (sandbaseKey) {
      info = await fetchViaSandbase({ apiKey: sandbaseKey, url, platform });
    } else if (platform === 'tiktok') {
      info = await fetchTikTokOembed(url);
    } else {
      return res.status(503).json({
        error: 'Instagram 数据自动回流需要 SandBase Key（$0.002/次），请在左侧「API 网关配置」填入 SandBase Key（或在 Vercel 环境变量配置 SANDBASE_API_KEY）。'
      });
    }

    const engRate = info.views && info.likes != null
      ? `${((info.likes / Math.max(1, info.views)) * 100).toFixed(1)}%`
      : null;

    const noteParts = [
      info.author ? `作者 @${info.author}` : '',
      info.likes != null ? `赞 ${info.likes}` : '',
      info.comments != null ? `评 ${info.comments}` : '',
      info.shares != null ? `转 ${info.shares}` : '',
      engRate ? `点赞率 ${engRate}` : '',
      info.mode === 'public_oembed' ? '（未配 SANDBASE_API_KEY，仅拉取公开标题/作者；配后可自动拉取播放/点赞/评论）' : '（SandBase 实时回流）'
    ].filter(Boolean);

    const snapshot = {
      video_id: info.video_id,
      source_url: url,
      published_at: info.published_at,
      captured_at: new Date().toISOString(),
      source: info.mode === 'sandbase_live' ? `sandbase_${platform}` : 'tiktok_oembed',
      traffic_source: platform === 'tiktok' ? 'TikTok 公开回流' : 'Instagram 公开回流',
      views: info.views,
      likes: info.likes,
      comments: info.comments,
      shares: info.shares,
      retention_3s: null,
      avg_watch_seconds: null,
      completion_rate: null,
      product_clicks: null,
      orders: null,
      gmv: null,
      ad_cost: null,
      calibration_note: noteParts.join(' · ')
    };

    return res.status(200).json({ ok: true, mode: info.mode, model: info.model, snapshot });
  } catch (err) {
    return res.status(500).json({ error: `链接数据回流失败：${err.message}` });
  }
}

export { detectPlatform, parsePublishedAt };
