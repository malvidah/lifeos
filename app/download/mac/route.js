// Sends a Mac to the newest desktop app attached to a GitHub release.
const API = 'https://api.github.com/repos/malvidah/lifeos/releases/latest';
const OLD = 'https://github.com/malvidah/lifeos/releases/download/v1.0.2/Day.Lab-1.0.2';

async function links() {
  try {
    const r = await fetch(API, { headers: { Accept: 'application/vnd.github+json' }, next: { revalidate: 900 } });
    const dmgs = ((await r.json()).assets || []).map(a => a.browser_download_url).filter(u => /^https:\/\/github\.com\/malvidah\/lifeos\/releases\/download\/[\w./-]+\.dmg$/.test(u));
    const arm = dmgs.find(u => /arm64\.dmg$/.test(u)), intel = dmgs.find(u => !/arm64\.dmg$/.test(u));
    if (arm) return { arm, intel: intel || arm };
  } catch {}
  return { arm: OLD + '-arm64.dmg', intel: OLD + '.dmg' };
}

export async function GET() {
  const { arm, intel } = await links();
  return new Response(`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Quest for Mac</title>
<style>body{margin:0;min-height:100vh;display:grid;place-content:center;gap:12px;text-align:center;padding:24px;background:#0a0a0a;color:#f4f3f1;font:16px/1.5 -apple-system,system-ui,sans-serif}h1{margin:0;font-size:28px;letter-spacing:-.02em}p{margin:0;color:#a3a2a0}a{color:inherit}@media(prefers-color-scheme:light){body{background:#f5f4f2;color:#141414}p{color:#5f5e5b}}</style></head>
<body><h1>Your download is starting</h1><p>Open the file, then drag the app into Applications.</p><p><a href="${arm}">Apple chip (M1 or newer)</a> &nbsp;·&nbsp; <a href="${intel}">Intel Mac</a></p>
<script>(async()=>{let intel=false;try{intel=(await navigator.userAgentData.getHighEntropyValues(['architecture'])).architecture==='x86'}catch(e){}location.href=intel?${JSON.stringify(intel)}:${JSON.stringify(arm)}})()</script></body></html>`, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
}
