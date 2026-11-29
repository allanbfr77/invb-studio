#!/usr/bin/env node
// yt-dlp de mentira para os testes (sem internet): responde ao --version, ao "--print duração|título" e ao "-x"
// (baixar só o áudio), gerando um MP3 curto com o ffmpeg no caminho pedido em -o.
const { spawnSync } = require('node:child_process');
const a = process.argv.slice(2);
if (a.includes('--version')) {
  console.log('2099.01.01');
  process.exit(0);
}
const url = a[a.length - 1] || '';
if (/LONGOLONGO1/.test(url)) {
  if (a.includes('--print')) console.log('3600|Pregação inteira');
  process.exit(0);
}
if (a.includes('--print')) {
  console.log('95|Louvor de fundo (instrumental)');
  process.exit(0);
}
if (a.includes('-x')) {
  const out = a[a.indexOf('-o') + 1].replace('%(ext)s', 'mp3');
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=3', out]);
  process.exit(r.status || 0);
}
process.exit(1);
