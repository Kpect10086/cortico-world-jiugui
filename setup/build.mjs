import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { build } from 'esbuild';
const out=await build({stdin:{contents:readFileSync('src/webui/client.ts','utf8'),loader:'ts'},bundle:true,format:'esm',target:'es2022',write:false});
mkdirSync('dist',{recursive:true});
writeFileSync('dist/webui.js',out.outputFiles[0].contents);
