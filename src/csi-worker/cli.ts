import {preflight} from './diagnostics.js';
if(process.argv.length!==3 || process.argv[2]!=='preflight') {console.error('Usage: node cli.js preflight (read-only)');process.exitCode=2;}
else console.log(JSON.stringify(await preflight(),null,2));
