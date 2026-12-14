import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { controls, html, session } from './lab.mjs';
import { browserSlots, browserOmCard, maxInputBytes, omCardLimits } from './card.mjs';
import { menuControls, menuLimit } from './scenarios.mjs';

// Only the jobs and screenshots from this run can be requested. The HTTP
// client cannot select a file, command, firmware address or emulator module.
export async function serve(report, jobs, directory, port) {
  const assets = new Map();
  for (const record of report.records) {
    for (const step of record.steps) {
      if (step.frame?.file) {
        const file = record.id + '/' + step.frame.file;
        assets.set('/' + file, join(directory, file));
      }
    }
  }
  const page = html({...report,omCardLimits}, true);
  let instance, current, busy = false, keyCount = 0;
  const server = createServer(async (req,res) => {
    const host = '127.0.0.1:' + server.address().port;
    function send(code, body, type='text/plain; charset=utf-8') {
      res.writeHead(code, {'Content-Type': type, 'Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff', 'Cross-Origin-Resource-Policy':'same-origin',
        'Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'"});
      res.end(body);
    }
    if (req.headers.host !== host) return send(403,'Local requests only');
    if (req.method === 'GET' && req.url === '/') return send(200, page, 'text/html; charset=utf-8');
    if (req.method === 'GET' && assets.has(req.url)) {
      try { return send(200, readFileSync(assets.get(req.url)), 'image/png') }
      catch { return send(404,'No such frame') }
    }
    if (req.url === '/favicon.ico') return send(204,'');
    if (req.method !== 'POST' || req.headers.origin !== 'http://' + host ||
        req.headers['x-om-lab'] !== '1') return send(403,'Invalid request');
    const [,prefix,id,key,extra] = req.url.split('/');
    const job = jobs.find(j => j.id === id && (j.mode === 'ui' ||
      j.mode === 'app' && j.model === 'E068' &&
      report.records.some(r => r.id === id && r.version === '2.6')));
    const physical = job?.mode === 'app';
    if (extra !== undefined || prefix !== 'step' || !job ||
        (key !== 'start' && !(physical ? menuControls : controls[job.model]).includes(key))) return send(400,'Unknown input');
    if (busy) return send(409,'Session is busy');
    if (key !== 'start' && (instance?.closed || current !== id || keyCount >= 96)) return send(409,'请重新启动会话');
    busy = true;
    try {
      if (key === 'start') {
        let overrides, luma, omCard;
        if (req.headers['transfer-encoding']) return send(400,'Expected a fixed-size input');
        if (req.headers['content-length'] !== '0' && req.headers['content-length'] !== undefined) {
          if (physical || job.model !== 'E068' || Number(req.headers['content-length']) > maxInputBytes) return send(400,'Invalid virtual card or frame');
          let body = '';
          for await (const chunk of req) body += chunk.toString();
          try {
            const inputs = JSON.parse(body);
            if (!inputs || typeof inputs!=='object' || Array.isArray(inputs) ||
                Object.keys(inputs).some(k=>!['slots','luma','omCard'].includes(k))) throw Error('Invalid inputs');
            if (inputs.slots!==undefined) overrides = browserSlots(inputs.slots);
            omCard = browserOmCard(inputs.omCard);
            if (inputs.luma != null) {
              if (typeof inputs.luma !== 'string' || inputs.luma.length !== 102400) throw Error('Invalid frame');
              luma = Buffer.from(inputs.luma, 'base64');
              if (luma.length !== 76800 || luma.toString('base64') !== inputs.luma) throw Error('Invalid frame');
            }
          } catch { return send(400,'Invalid virtual card or frame') }
        }
        instance?.close();
        instance = session({...job, physical, overrides, luma, omCard});
        current = id;
        keyCount = 0;
      }
      const next = await instance.step(key);
      keyCount++;
      if (physical && (!next.physical?.complete || key === 'ok' || keyCount > menuLimit)) {
        instance.close();
        if (next.physical) next.physical.ended = true;
      }
      if (next.frame) {
        next.frame.src = 'data:image/png;base64,' + next.frame.png.toString('base64');
        delete next.frame.png;
      }
      send(200,JSON.stringify({...next,key}),'application/json');
    } catch (e) {
      instance?.close();
      send(500,e.message);
    } finally {busy=false}
  });
  server.requestTimeout = 10000;
  server.on('close', () => instance?.close());
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return server;
}
