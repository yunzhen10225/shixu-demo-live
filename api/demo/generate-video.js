// Vercel Serverless Function: Cloud Image-to-Video via SandBase (Seedance 2.0 Mini, async submit + status poll)
const videoBucket = new Map();
function allowVideoIp(ip) {
  const day = new Date().toISOString().slice(0, 10);
  const key = `${ip}:${day}`;
  const count = videoBucket.get(key) || 0;
  if (count >= 4) return false;
  videoBucket.set(key, count + 1);
  return true;
}

function extractVideoUrl(obj, allowGenericUrl = false) {
  if (!obj) return '';
  if (typeof obj === 'string') {
    if (!/^https?:\/\//i.test(obj)) return '';
    if (/api\.sandbase\.ai\/v1\/runs\//i.test(obj)) return '';
    return (allowGenericUrl || /\.(?:mp4|mov|webm)(?:\?.*)?$/i.test(obj)) ? obj : '';
  }
  if (Array.isArray(obj)) {
    for (const item of obj) {
      const u = extractVideoUrl(item, allowGenericUrl);
      if (u) return u;
    }
    return '';
  }
  if (typeof obj === 'object') {
    for (const k of ['video_url', 'video', 'output_url', 'mp4_url', 'media_url']) {
      const u = extractVideoUrl(obj[k], true);
      if (u) return u;
    }
    if (allowGenericUrl && typeof obj.url === 'string') {
      const u = extractVideoUrl(obj.url, true);
      if (u) return u;
    }
    for (const [k, v] of Object.entries(obj)) {
      if (['input', 'urls', 'request', 'error'].includes(k)) continue;
      const nested = extractVideoUrl(v, false);
      if (nested) return nested;
    }
  }
  return '';
}

function resolveRunVideoUrl(data, status) {
  if (/^(queued|pending|running|processing|starting|in_progress)$/i.test(String(status || ''))) {
    return '';
  }
  const output = data?.output ?? data?.data?.output;
  if (output !== undefined && output !== null) {
    return extractVideoUrl(output, true);
  }
  return extractVideoUrl(data, false);
}

async function uploadDataUrlToSandbase(apiKey, dataUrl) {
  const m = String(dataUrl || '').match(/^data:(image\/(?:jpeg|jpg|png|webp));base64,([A-Za-z0-9+/=]+)$/i);
  if (!m) return null;
  const mime = m[1].toLowerCase() === 'image/jpg' ? 'image/jpeg' : m[1].toLowerCase();
  const ext = mime.split('/')[1] || 'png';
  const bytes = Buffer.from(m[2], 'base64');
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: mime }), `first-frame.${ext}`);
  const resp = await fetch('https://api.sandbase.ai/v1/files', {
    method: 'POST',
    headers: { 'authorization': `Bearer ${apiKey}` },
    body: form,
    signal: AbortSignal.timeout(15000)
  });
  if (!resp.ok) return null;
  const data = await resp.json();
  return data?.url || data?.data?.url || data?.file_url || null;
}

export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  const apiKey = String(req.headers['x-byok-sandbase-key'] || '').trim() || process.env.SANDBASE_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: '云端图生视频需要 SandBase API Key。请在左侧「API 网关配置」页面填入你的 SandBase Key（或在 Vercel 环境变量配置 SANDBASE_API_KEY）即可调用 Seedance 2.0 Mini 生视频。'
    });
  }

  // GET ?runId=... -> poll async run status
  if (req.method === 'GET') {
    const runId = String(req.query?.runId || '').trim();
    if (!runId) return res.status(400).json({ error: '缺少 runId 参数' });
    try {
      const resp = await fetch(`https://api.sandbase.ai/v1/runs/${encodeURIComponent(runId)}`, {
        headers: { 'authorization': `Bearer ${apiKey}` },
        signal: AbortSignal.timeout(15000)
      });
      const rawText = await resp.text();
      let data = {};
      try { data = JSON.parse(rawText || '{}'); } catch {}
      if (!resp.ok) {
        return res.status(resp.status).json({ error: data?.error?.message || `查询生视频状态失败 (${resp.status})` });
      }
      const status = String(data?.status || data?.data?.status || 'running').toLowerCase();
      const videoUrl = resolveRunVideoUrl(data, status);
      return res.status(200).json({
        ok: true,
        runId,
        status,
        videoUrl,
        error: data?.error?.message || data?.error || ''
      });
    } catch (err) {
      return res.status(500).json({ error: `查询生视频状态失败：${err.message}` });
    }
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

  let body;
  try {
    body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
  } catch {
    return res.status(400).json({ error: '请求体 JSON 格式无效。' });
  }
  const prompt = String(body.prompt || 'Natural handheld smartphone UGC video, smooth subtle camera motion showing the product clearly in authentic daily life lighting.').trim();
  const duration = [4, 5, 6, 8, 10].includes(Number(body.duration)) ? Number(body.duration) : 5;
  const aspectRatio = String(body.aspect_ratio || '9:16');
  let imageUrl = String(body.imageUrl || '').trim();

  if (!imageUrl) {
    return res.status(400).json({ error: '请先合成或提供一张首帧参考图再生成视频。' });
  }

  const byokSandbase = String(req.headers['x-byok-sandbase-key'] || '').trim();
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'anon').split(',')[0].trim();
  if (!byokSandbase && !allowVideoIp(ip)) {
    return res.status(429).json({ error: '今日云端生视频体验次数已达上限（4条/天），可在左侧「API 网关配置」填入自有 SandBase Key 或明天再试。' });
  }

  try {
    if (imageUrl.startsWith('data:image/')) {
      const uploaded = await uploadDataUrlToSandbase(apiKey, imageUrl);
      if (uploaded) {
        imageUrl = uploaded;
      } else if (body.fallbackSceneUrl && /^https?:\/\//i.test(body.fallbackSceneUrl)) {
        imageUrl = body.fallbackSceneUrl;
      }
    }

    const model = process.env.SANDBASE_VIDEO_MODEL || 'bytedance/seedance/2.0/mini/image-to-video';
    const resp = await fetch('https://api.sandbase.ai/v1/runs', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model,
        async: true,
        input: {
          image: imageUrl,
          prompt,
          duration,
          aspect_ratio: aspectRatio,
          generate_audio: true
        }
      }),
      signal: AbortSignal.timeout(25000)
    });
    const rawText = await resp.text();
    let data = {};
    try { data = JSON.parse(rawText || '{}'); } catch {}
    if (!resp.ok) {
      return res.status(resp.status).json({ error: data?.error?.message || data?.message || `Seedance 视频提交失败 (${resp.status})` });
    }
    const runId = data?.id || data?.run_id || data?.data?.id || '';
    const status = String(data?.status || data?.data?.status || 'queued').toLowerCase();
    const videoUrl = resolveRunVideoUrl(data, status);

    return res.status(200).json({
      ok: true,
      model,
      runId,
      status,
      videoUrl
    });
  } catch (err) {
    return res.status(500).json({ error: `云端图生视频提交失败：${err.message}` });
  }
}

export { extractVideoUrl, resolveRunVideoUrl };
