import {build} from 'esbuild';
import {mkdir,copyFile,cp} from 'node:fs/promises';
await mkdir('public/vendor',{recursive:true});
await build({entryPoints:['src/file-tools.js'],outfile:'public/vendor/file-tools.js',bundle:true,format:'esm',platform:'browser',minify:true,target:'es2022',legalComments:'eof'});
await copyFile('node_modules/pdfjs-dist/build/pdf.worker.mjs','public/vendor/pdf.worker.mjs');
await cp('node_modules/pdfjs-dist/cmaps','public/vendor/cmaps',{recursive:true});
await cp('node_modules/pdfjs-dist/standard_fonts','public/vendor/standard_fonts',{recursive:true});
console.log('Local Excel/PDF tools built. No external browser requests required.');
