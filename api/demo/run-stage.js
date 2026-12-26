import { reserveStage } from '../agent.js';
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
    return res.status(429).json({ localLimit:true,error: '今日体验次数已达上限（60次/天），请明天再试。' });
  }
  const capture={status(code){this.code=code;return this},json(value){return value}};
  const data=await executeStage(req.body,capture,null,req.headers);
  if([429,503].includes(capture.code)&&!req.headers['x-gemini-model']){
    const backup=await reserveStage(req);
    if(backup)return res.status(backup.code).json(backup.data);
  }
  return res.status(capture.code).json(data);
}
