import type {IncomingMessage} from 'node:http';

export async function readJson(req: IncomingMessage, max: number) {
  if (Number(req.headers['content-length']) > max) throw Error('size');
  let n = 0; const chunks: Buffer[] = [];
  for await (const part of req) { const b = Buffer.from(part); n += b.length; if (n > max) throw Error('size'); chunks.push(b); }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
export const sameOriginLoopback = (req: IncomingMessage) => {
  const host = req.headers.host;
  return !!host && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host) && req.headers.origin === `http://${host}` && req.headers['sec-fetch-site'] === 'same-origin' && req.headers['content-type'] === 'application/json';
};
