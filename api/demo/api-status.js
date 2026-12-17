// Vercel Serverless Function: Safe API Gateway status check (never exposes secret keys)
export default async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  if (req.method !== 'GET') return res.status(405).json({ error: 'Method Not Allowed' });

  const byokGemini = Boolean(String(req.headers['x-byok-gemini-key'] || '').trim());
  const byokLlm = Boolean(String(req.headers['x-byok-llm-key'] || '').trim());
  const byokSandbase = Boolean(String(req.headers['x-byok-sandbase-key'] || '').trim());
  const hasGemini = byokGemini || Boolean(process.env.GEMINI_API_KEY);
  const hasLlm = byokLlm || Boolean(process.env.LLM_API_KEY);
  const hasSandbase = byokSandbase || Boolean(process.env.SANDBASE_API_KEY);

  return res.status(200).json({
    ok: true,
    checked_at: new Date().toISOString(),
    channels: {
      gemini: {
        configured: hasGemini,
        source: byokGemini ? 'byok' : (process.env.GEMINI_API_KEY ? 'server' : 'none'),
        env_var: 'GEMINI_API_KEY',
        primary_model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
        fallbacks: ['gemini-2.5-flash-lite', 'gemini-2.0-flash', 'gemini-3.5-flash-lite'],
        image_model: process.env.GEMINI_IMAGE_MODEL || 'gemini-2.5-flash-image',
        daily_cap: { text: 60, image: 20 }
      },
      sandbase: {
        configured: hasSandbase,
        source: byokSandbase ? 'byok' : (process.env.SANDBASE_API_KEY ? 'server' : 'none'),
        env_var: 'SANDBASE_API_KEY',
        video_model: process.env.SANDBASE_VIDEO_MODEL || 'bytedance/seedance/2.0/mini/image-to-video',
        social_models: ['scrapecreators/tiktok-video', 'scrapecreators/instagram-post', 'reddit/app/dynamic-search'],
        daily_cap: { social: 40, video: 4 }
      },
      llm_fallback: {
        configured: hasLlm,
        source: byokLlm ? 'byok' : (process.env.LLM_API_KEY ? 'server' : 'none'),
        env_var: 'LLM_API_KEY',
        model: String(req.headers['x-byok-llm-model'] || '').trim() || process.env.LLM_MODEL || 'deepseek-chat',
        base_url: String(req.headers['x-byok-llm-base-url'] || '').trim() || process.env.LLM_BASE_URL || 'https://api.deepseek.com/v1'
      },
      openverse: {
        configured: true,
        env_var: 'PUBLIC_NO_KEY',
        note: 'Openverse + Wikimedia Commons 公开实景图库'
      }
    }
  });
}
